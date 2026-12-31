import { APP_EVENTS, APP_EVENTS_RESPONSE } from "@/common/types";
import { failure } from "@test/fixtures";
import { listeners, send, sent } from "@test/ipc";
import { providers } from "@test/render";
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useAlertTest } from "./useAlertTest";

const { TEST_ALERT } = APP_EVENTS_RESPONSE;

const airhorn = { id: "alert-1", file: "airhorn.mp3", volume: 80 };
const bell = { id: "alert-2", file: "bell.mp3", volume: 100 };
const data = new Uint8Array([1, 2, 3]);
const party = {
  name: "Party",
  file: "party.gif",
  duration: 5,
  volume: 60,
  start: 0,
  end: null,
};

// The number of the nth request this test sent: they go on across tests
const numbered = (n: number) => sent(APP_EVENTS.TEST_ALERT)[n - 1].request;

function setup() {
  const { wrapper, audio } = providers();
  const hook = renderHook(() => useAlertTest(), { wrapper });
  return { ...hook, queue: audio.queue("alert-test") };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("useAlertTest", () => {
  it("loads a test until its sound is queued", async () => {
    const { result, queue } = setup();

    act(() => result.current.toggle(airhorn));
    expect(result.current.testing).toEqual({ id: "alert-1", loading: true });
    expect(sent(APP_EVENTS.TEST_ALERT)).toEqual([
      { ...airhorn, request: expect.any(Number) },
    ]);

    await send(TEST_ALERT, {
      success: true,
      id: "alert-1",
      request: numbered(1),
      data,
      volume: 80,
      filters: { speed: 1.2, pitch: 0.9 },
    });

    expect(queue.enqueue).toHaveBeenCalledWith(data, {
      gain: 0.8,
      key: "alert-1",
      onEnded: expect.any(Function),
      onScheduled: expect.any(Function),
      onFailed: expect.any(Function),
      speed: 1.2,
      pitch: 0.9,
    });
    expect(result.current.testing).toEqual({ id: "alert-1", loading: false });
  });

  it("ends the test when its sound ends", async () => {
    const { result, queue } = setup();
    act(() => result.current.toggle(airhorn));
    await send(TEST_ALERT, {
      success: true,
      id: "alert-1",
      request: numbered(1),
      data,
      volume: 80,
    });

    const [, options] = queue.enqueue.mock.calls[0];
    act(() => options?.onEnded?.());

    expect(result.current.testing).toBeNull();
  });

  it("keeps each tested sound's length", async () => {
    const { result, queue } = setup();
    act(() => result.current.toggle(airhorn));
    await send(TEST_ALERT, {
      success: true,
      id: "alert-1",
      request: numbered(1),
      data,
      volume: 80,
    });
    expect(result.current.lengths).toEqual({});

    const [, options] = queue.enqueue.mock.calls[0];
    act(() => options?.onScheduled?.(0.1, 2.5));

    expect(result.current.lengths).toEqual({ "alert-1": 2.5 });
  });

  it("stops the test when it's toggled again", async () => {
    const { result, queue } = setup();

    act(() => result.current.toggle(airhorn));
    act(() => result.current.toggle(airhorn));
    await send(TEST_ALERT, {
      success: true,
      id: "alert-1",
      request: numbered(1),
      data,
      volume: 80,
    });

    expect(result.current.testing).toBeNull();
    expect(queue.stop).toHaveBeenCalled();
    expect(queue.enqueue).not.toHaveBeenCalled();
  });

  it("replaces a test that's still loading", async () => {
    const { result, queue } = setup();

    act(() => result.current.toggle(airhorn));
    act(() => result.current.toggle(bell));
    await send(TEST_ALERT, {
      success: true,
      id: "alert-1",
      request: numbered(1),
      data,
      volume: 80,
    });

    expect(result.current.testing).toEqual({ id: "alert-2", loading: true });
    expect(queue.enqueue).not.toHaveBeenCalled();

    await send(TEST_ALERT, {
      success: true,
      id: "alert-2",
      request: numbered(2),
      data,
      volume: 100,
    });
    expect(queue.enqueue).toHaveBeenCalledOnce();
  });

  it("ignores a late reply to a test toggled off and on again", async () => {
    const { result, queue } = setup();
    const reply = (request: number) =>
      send(TEST_ALERT, {
        success: true,
        id: "alert-1",
        request,
        data,
        volume: 80,
      });

    act(() => result.current.toggle(airhorn));
    act(() => result.current.toggle(airhorn));
    act(() => result.current.toggle(airhorn));
    expect(sent(APP_EVENTS.TEST_ALERT)).toEqual([
      { ...airhorn, request: numbered(1) },
      { ...airhorn, request: numbered(1) + 1 },
    ]);

    await reply(numbered(1));
    expect(queue.enqueue).not.toHaveBeenCalled();
    expect(result.current.testing).toEqual({ id: "alert-1", loading: true });

    await reply(numbered(2));
    await reply(numbered(1));
    expect(queue.enqueue).toHaveBeenCalledOnce();
    expect(result.current.testing).toEqual({ id: "alert-1", loading: false });
  });

  it("doesn't end the newer test on a late failure", async () => {
    const { result } = setup();

    act(() => result.current.toggle(airhorn));
    act(() => result.current.toggle(airhorn));
    act(() => result.current.toggle(airhorn));
    await send(TEST_ALERT, {
      ...failure(),
      id: "alert-1",
      request: numbered(1),
      volume: 80,
    });

    expect(result.current.testing).toEqual({ id: "alert-1", loading: true });
  });

  it("doesn't end the newer test when the stopped one's sound finishes decoding", async () => {
    const { result, queue } = setup();
    let decoded!: (queued: boolean) => void;
    queue.enqueue.mockImplementationOnce(
      () => new Promise((resolve) => (decoded = resolve)),
    );
    act(() => result.current.toggle(airhorn));
    await send(TEST_ALERT, {
      success: true,
      id: "alert-1",
      request: numbered(1),
      data,
      volume: 80,
    });

    act(() => result.current.toggle(airhorn));
    act(() => result.current.toggle(airhorn));
    // Stopped, the first sound's decode ends without a place
    await act(async () => decoded(false));

    expect(result.current.testing).toEqual({ id: "alert-1", loading: true });
    await send(TEST_ALERT, {
      success: true,
      id: "alert-1",
      request: numbered(2),
      data,
      volume: 80,
    });
    expect(queue.enqueue).toHaveBeenCalledTimes(2);
    expect(result.current.testing).toEqual({ id: "alert-1", loading: false });
  });

  it("ends a test whose sound failed or couldn't be queued", async () => {
    const { result, queue } = setup();

    act(() => result.current.toggle(airhorn));
    await send(TEST_ALERT, {
      ...failure(),
      id: "alert-1",
      request: numbered(1),
      volume: 80,
    });
    expect(result.current.testing).toBeNull();
    expect(queue.enqueue).not.toHaveBeenCalled();

    queue.enqueue.mockResolvedValueOnce(false);
    act(() => result.current.toggle(bell));
    await send(TEST_ALERT, {
      success: true,
      id: "alert-2",
      request: numbered(2),
      data,
      volume: 100,
    });
    expect(result.current.testing).toBeNull();
  });

  it("tests media alone without main, showing it on the alert's overlay", async () => {
    const { result, queue } = setup();

    await act(async () =>
      result.current.toggle({ id: "alert-1", volume: 80, media: party }),
    );

    expect(sent(APP_EVENTS.TEST_ALERT)).toEqual([]);
    expect(queue.wait).toHaveBeenCalledWith(
      5,
      expect.objectContaining({ gain: 0.8, key: "alert-1", minDuration: 5 }),
    );
    expect(result.current.testing).toEqual({ id: "alert-1", loading: false });

    const [, options] = queue.wait.mock.calls[0];
    options?.onScheduled?.(0.25, 5);
    expect(sent(APP_EVENTS.SHOW_ALERT_MEDIA)).toEqual([
      {
        id: "alert-1",
        file: "party.gif",
        delay: 0.25,
        duration: 5,
        volume: 60,
        start: 0,
        end: null,
        test: true,
      },
    ]);
    // The media's place isn't a sound's length.
    expect(result.current.lengths).toEqual({});
  });

  it("ends a test with media once its place is over, not when its sound ends", async () => {
    vi.useFakeTimers();
    const { result, queue } = setup();
    const test = { id: "alert-1", volume: 80, media: party };
    const play = async () => {
      await act(async () => result.current.toggle(test));
      const [, options] = queue.wait.mock.lastCall!;
      options?.onScheduled?.(0.25, 5);
      act(() => options?.onEnded?.());
    };
    const playing = { id: "alert-1", loading: false };

    await play();
    expect(result.current.testing).toEqual(playing);
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(result.current.testing).toEqual(playing);
    await act(() => vi.advanceTimersByTimeAsync(250));
    expect(result.current.testing).toBeNull();

    // Stopped meanwhile, its picture is hidden, and the test started after
    // it lasts its own time
    await play();
    await act(() => vi.advanceTimersByTimeAsync(3000));
    act(() => result.current.stop());
    expect(sent(APP_EVENTS.HIDE_ALERT_MEDIA)).toEqual([{ id: "alert-1" }]);
    await play();
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(result.current.testing).toEqual(playing);
    await act(() => vi.advanceTimersByTimeAsync(250));
    expect(result.current.testing).toBeNull();
  });

  it("shows a test's media with its sound", async () => {
    const { result, queue } = setup();

    act(() => result.current.toggle({ ...airhorn, media: party }));
    await send(TEST_ALERT, {
      success: true,
      id: "alert-1",
      request: numbered(1),
      data,
      volume: 80,
    });

    expect(queue.enqueue).toHaveBeenCalledWith(
      data,
      expect.objectContaining({
        minDuration: 5,
        onScheduled: expect.any(Function),
      }),
    );
  });

  it("ignores a reply from before the page left, once it's back", async () => {
    const left = setup();
    act(() => left.result.current.toggle(airhorn));
    left.unmount();
    const { result, queue } = setup();
    act(() => result.current.toggle(airhorn));

    await send(TEST_ALERT, {
      success: true,
      id: "alert-1",
      request: numbered(1),
      data,
      volume: 80,
    });

    expect(queue.enqueue).not.toHaveBeenCalled();
    expect(result.current.testing).toEqual({ id: "alert-1", loading: true });
  });

  it("stop() cuts the test", () => {
    const { result, queue } = setup();
    act(() => result.current.toggle(airhorn));

    act(() => result.current.stop());

    expect(result.current.testing).toBeNull();
    expect(queue.stop).toHaveBeenCalled();
  });

  it("hides an alert's picture on stream when its test is stopped", async () => {
    const { result } = setup();
    const media = {
      name: "Party",
      file: "party.mp4",
      duration: 30,
      volume: 100,
      start: 0,
      end: null,
    };
    act(() => result.current.toggle(airhorn));
    act(() => result.current.stop());
    expect(sent(APP_EVENTS.HIDE_ALERT_MEDIA)).toEqual([]);

    await act(async () =>
      result.current.toggle({ id: "alert-2", volume: 100, media }),
    );
    act(() => result.current.stop());
    expect(sent(APP_EVENTS.HIDE_ALERT_MEDIA)).toEqual([{ id: "alert-2" }]);
  });

  it("hides it too when another alert's test starts, or the page goes", async () => {
    const { result, unmount } = setup();
    const media = {
      name: "Party",
      file: "party.mp4",
      duration: 30,
      volume: 100,
      start: 0,
      end: null,
    };
    const play = (id: string) =>
      act(async () => result.current.toggle({ id, volume: 100, media }));
    await play("alert-1");
    await play("alert-2");
    expect(sent(APP_EVENTS.HIDE_ALERT_MEDIA)).toEqual([{ id: "alert-1" }]);

    unmount();
    expect(sent(APP_EVENTS.HIDE_ALERT_MEDIA)).toEqual([
      { id: "alert-1" },
      { id: "alert-2" },
    ]);
  });

  it("stops its sound and stops listening when it unmounts", () => {
    const { unmount, queue } = setup();
    queue.stop.mockClear();
    expect(listeners(TEST_ALERT)).toBe(1);

    unmount();

    expect(queue.stop).toHaveBeenCalled();
    expect(listeners(TEST_ALERT)).toBe(0);
  });
});
