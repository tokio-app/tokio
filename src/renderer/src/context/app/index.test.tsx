import { MESSAGES } from "@/common/i18n";
import { APP_EVENTS, APP_EVENTS_RESPONSE } from "@/common/types";
import { forgetDecoded } from "@/helper/audio";
import { useFlush } from "@/hooks/useEditableSettings";
import { defaultProfile } from "@/common/util";
import { createAudio } from "@test/audio";
import { settingsReply } from "@test/fixtures";
import { send, sent, sentEvents } from "@test/ipc";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { AppProvider } from ".";
import { AudioContext } from "../audio";

vi.mock("@/helper/audio", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/helper/audio")>()),
  forgetDecoded: vi.fn(),
}));

const data = new Uint8Array([1, 2, 3]);
const ttsSave = { settings: defaultProfile.tts };

function setup() {
  const audio = createAudio();
  render(
    <AudioContext.Provider value={audio.value}>
      <AppProvider>
        <p>Loaded</p>
      </AppProvider>
    </AudioContext.Provider>,
  );
  return audio;
}

describe("AppProvider", () => {
  it("waits for main to load, then asks to show the window", async () => {
    setup();

    expect(screen.queryByText("Loaded")).not.toBeInTheDocument();
    expect(sent(APP_EVENTS.LOAD_APP)).toHaveLength(1);
    expect(sentEvents()).not.toContain(APP_EVENTS.SHOW_WINDOW);

    await send(APP_EVENTS_RESPONSE.LOAD_APP, { success: true });

    expect(screen.getByText("Loaded")).toBeInTheDocument();
    expect(sent(APP_EVENTS.SHOW_WINDOW)).toHaveLength(1);
  });

  it("opens What's new when main says Tokio was updated, until it's closed", async () => {
    const notes = `releases.${__APP_VERSION__}`;
    MESSAGES.en[notes] = "Build your own overlays.";
    onTestFinished(() => {
      delete MESSAGES.en[notes];
    });
    const user = userEvent.setup();
    setup();

    await send(APP_EVENTS_RESPONSE.LOAD_APP, {
      success: true,
      updatedFrom: "0.0.1",
    });
    expect(
      screen.getByRole("dialog", { name: "What's new" }),
    ).toBeInTheDocument();

    // A later load's reply doesn't say it, like StrictMode's second load
    await send(APP_EVENTS_RESPONSE.LOAD_APP, { success: true });
    expect(
      screen.getByRole("dialog", { name: "What's new" }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByText("Loaded")).toBeInTheDocument();
  });

  it("opens the tour when main says the store is new, until it's closed", async () => {
    const user = userEvent.setup();
    setup();

    await send(APP_EVENTS_RESPONSE.LOAD_APP, { success: true, newStore: true });
    const tour = screen.getByRole("dialog", { name: "Welcome to Tokio" });
    expect(tour).toBeInTheDocument();
    // Only the tour, without the first-start dialog
    expect(screen.getAllByRole("dialog")).toHaveLength(1);

    // A later load's reply doesn't say it, like StrictMode's second load
    await send(APP_EVENTS_RESPONSE.LOAD_APP, { success: true });
    expect(tour).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("asks a new user's platform first, then opens the tour", async () => {
    const user = userEvent.setup();
    setup();

    await send(APP_EVENTS_RESPONSE.LOAD_APP, {
      success: true,
      newStore: true,
      welcome: true,
    });
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    const welcome = screen.getByRole("dialog", { name: "Set up your stream" });

    await send(APP_EVENTS_RESPONSE.GET_SETTINGS, settingsReply());
    await user.click(within(welcome).getByRole("radio", { name: "Twitch" }));
    await send(APP_EVENTS_RESPONSE.TWITCH_ACCOUNT, {
      success: true,
      login: "streamer_tv",
    });
    await user.click(within(welcome).getByRole("button", { name: "Save" }));

    expect(welcome).not.toBeInTheDocument();
    expect(
      screen.getByRole("dialog", { name: "Welcome to Tokio" }),
    ).toBeVisible();
  });

  it("opens the tour after the first-start dialog is skipped", async () => {
    const user = userEvent.setup();
    setup();
    await send(APP_EVENTS_RESPONSE.LOAD_APP, {
      success: true,
      newStore: true,
      welcome: true,
    });

    await user.click(screen.getByRole("button", { name: "Skip" }));

    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(
      screen.getByRole("dialog", { name: "Welcome to Tokio" }),
    ).toBeVisible();
  });

  it("opens no tour for a store that was already there", async () => {
    setup();

    await send(APP_EVENTS_RESPONSE.LOAD_APP, { success: true });

    expect(screen.getByText("Loaded")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("shows only the title bar and a message when main couldn't start", async () => {
    setup();

    await send(APP_EVENTS_RESPONSE.LOAD_APP, { success: false });

    expect(screen.queryByText("Loaded")).not.toBeInTheDocument();
    expect(
      screen.getByText(
        "Tokio couldn't start. Close it and open it again. Its logs are in the .tokio folder in your user folder.",
      ),
    ).toBeInTheDocument();
    for (const name of ["Minimize", "Maximize", "Close"]) {
      expect(screen.getByRole("button", { name })).toBeInTheDocument();
    }
    expect(sent(APP_EVENTS.SHOW_WINDOW)).toHaveLength(1);
  });

  it("plays TTS on its queue, with the volume as a fraction and its own speed", async () => {
    const audio = setup();

    await send(APP_EVENTS_RESPONSE.TTS_AUDIO, {
      id: 1,
      data,
      filters: { speed: 1.2, pitch: 0.9, volume: 50 },
      queueOptions: { gapTime: 1, maxQueueLength: 5 },
    });

    const queue = audio.queue("tts_data");
    expect(queue.setQueueOptions).toHaveBeenCalledWith({
      gapTime: 1,
      maxQueueLength: 5,
    });
    expect(queue.setFilters).toHaveBeenCalledExactlyOnceWith({ volume: 0.5 });
    expect(queue.enqueue).toHaveBeenCalledWith(data, {
      speed: 1.2,
      pitch: 0.9,
      onEnded: expect.any(Function),
    });
  });

  describe("tells main when a TTS message is done", () => {
    const tts = {
      id: 7,
      data,
      filters: { speed: 1, pitch: 1, volume: 100 },
      queueOptions: { gapTime: 0, maxQueueLength: 5 },
    };

    it("once it has played", async () => {
      const audio = setup();
      await send(APP_EVENTS_RESPONSE.TTS_AUDIO, tts);

      expect(sent(APP_EVENTS.TTS_PLAYED)).toEqual([]);

      const [, options] = audio.queue("tts_data").enqueue.mock.calls[0];
      options?.onEnded?.();

      expect(sent(APP_EVENTS.TTS_PLAYED)).toEqual([{ id: 7 }]);
    });

    it("when the queue drops it", async () => {
      const audio = setup();
      audio.queue("tts_data").enqueue.mockResolvedValue(false);

      await send(APP_EVENTS_RESPONSE.TTS_AUDIO, tts);

      await vi.waitFor(() =>
        expect(sent(APP_EVENTS.TTS_PLAYED)).toEqual([{ id: 7 }]),
      );
    });
  });

  it("plays alerts on their channel, with their own volume and filters", async () => {
    const audio = setup();

    await send(APP_EVENTS_RESPONSE.ALERT_AUDIO, {
      data,
      volume: 40,
      channel: "alerts:gift",
      maxQueueLength: 3,
      id: "alert-1",
      key: "airhorn.mp3",
      filters: { speed: 1.5, pitch: 0.8 },
    });

    const queue = audio.queue("alerts:gift");
    expect(queue.setQueueOptions).toHaveBeenCalledWith({
      maxQueueLength: 3,
      gapTime: 0.2,
    });
    // Copies of the sound share one decoded buffer
    expect(queue.enqueue).toHaveBeenCalledWith(data, {
      gain: 0.4,
      key: "alert-1",
      cacheKey: "airhorn.mp3",
      speed: 1.5,
      pitch: 0.8,
      onFailed: expect.any(Function),
    });
  });

  it("tells main once the alerts run a minute behind the LIVE", async () => {
    const audio = setup();
    const queue = audio.queue("alerts");
    const play = (at?: number) =>
      send(APP_EVENTS_RESPONSE.ALERT_AUDIO, {
        data,
        volume: 100,
        channel: "alerts",
        maxQueueLength: 20,
        at,
        id: "alert-1",
      });

    // Before it's in line: one a minute long isn't late by itself
    queue.behind.mockReturnValueOnce(0).mockReturnValue(61);
    await play(Date.now());
    expect(sent(APP_EVENTS.ALERT_PROBLEM)).toEqual([]);
    queue.behind.mockReturnValue(59);
    await play();
    expect(sent(APP_EVENTS.ALERT_PROBLEM)).toEqual([]);
    queue.behind.mockReturnValue(75.4);
    await play();
    expect(sent(APP_EVENTS.ALERT_PROBLEM)).toEqual([
      { problem: "late", id: "alert-1", seconds: 75 },
    ]);
    // Its message took a while to be made
    queue.behind.mockReturnValue(10);
    queue.busiest.mockReturnValue("alert-9");
    await play(Date.now() - 80_000);
    expect(sent(APP_EVENTS.ALERT_PROBLEM).at(-1)).toEqual({
      problem: "late",
      id: "alert-9",
      seconds: expect.closeTo(90, -1),
    });
  });

  it("takes an AI's test for a Test: never late, and marked for the notices", async () => {
    const audio = setup();
    const queue = audio.queue("alert-test");
    queue.behind.mockReturnValue(75);

    await send(APP_EVENTS_RESPONSE.ALERT_AUDIO, {
      volume: 100,
      channel: "alert-test",
      maxQueueLength: 20,
      id: "alert-1",
      media: {
        name: "Party",
        file: "party.gif",
        duration: 5,
        volume: 100,
        start: 0,
        end: null,
      },
    });
    queue.wait.mock.calls[0][1]?.onScheduled?.(1, 5);

    expect(sent(APP_EVENTS.ALERT_PROBLEM)).toEqual([]);
    expect(sent(APP_EVENTS.SHOW_ALERT_MEDIA)).toEqual([
      expect.objectContaining({ id: "alert-1", test: true }),
    ]);
  });

  it("plays a library sound by key", async () => {
    const audio = setup();

    await send(APP_EVENTS_RESPONSE.ALERT_AUDIO, {
      volume: 100,
      channel: "alerts",
      maxQueueLength: 3,
      id: "alert-1",
      key: "airhorn.mp3",
    });

    // The queue fetches the bytes only when it hasn't decoded the sound
    const [[fetch, options]] = audio.queue("alerts").enqueue.mock.calls;
    expect(options).toMatchObject({ cacheKey: "airhorn.mp3" });
    if (typeof fetch !== "function") throw new Error("No fetch was passed");
    expect(sent(APP_EVENTS.GET_SOUND_DATA)).toEqual([]);

    const bytes = fetch();
    expect(sent(APP_EVENTS.GET_SOUND_DATA)).toEqual([{ file: "airhorn.mp3" }]);
    await send(APP_EVENTS_RESPONSE.SOUND_DATA, {
      success: true,
      file: "airhorn.mp3",
      data,
    });
    expect(await bytes).toBe(data);
  });

  it("plays the part of an alert's sound its cut keeps", async () => {
    const audio = setup();

    await send(APP_EVENTS_RESPONSE.ALERT_AUDIO, {
      data,
      volume: 100,
      channel: "alerts",
      maxQueueLength: 3,
      id: "alert-1",
      key: "airhorn.mp3",
      start: 0.5,
      end: 1.5,
    });

    expect(audio.queue("alerts").enqueue).toHaveBeenCalledWith(
      data,
      expect.objectContaining({ start: 0.5, end: 1.5 }),
    );
  });

  it("queues the copies main asks for, sharing one decode", async () => {
    const audio = setup();
    vi.mocked(forgetDecoded).mockClear();

    await send(APP_EVENTS_RESPONSE.ALERT_AUDIO, {
      data,
      volume: 40,
      channel: "alerts",
      maxQueueLength: 5,
      id: "alert-1",
      key: "airhorn.mp3",
      repeat: 3,
    });

    const { calls } = audio.queue("alerts").enqueue.mock;
    expect(calls).toHaveLength(3);
    for (const [bytes, options] of calls) {
      expect(bytes).toBe(data);
      expect(options).toMatchObject({ cacheKey: "airhorn.mp3" });
    }
    // Sounds stay decoded for their next alerts
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(forgetDecoded).not.toHaveBeenCalled();
  });

  it("forgets a message's decode once its copies have their places", async () => {
    const audio = setup();
    const queue = audio.queue("alerts");
    let placed!: (queued: boolean) => void;
    queue.enqueue.mockReturnValueOnce(
      new Promise((resolve) => {
        placed = resolve;
      }),
    );
    vi.mocked(forgetDecoded).mockClear();

    await send(APP_EVENTS_RESPONSE.ALERT_AUDIO, {
      data,
      volume: 40,
      channel: "alerts",
      maxQueueLength: 5,
      id: "alert-1",
      key: "tts:thanks",
      repeat: 2,
    });

    expect(queue.enqueue).toHaveBeenCalledTimes(2);
    expect(forgetDecoded).not.toHaveBeenCalled();

    placed(true);
    await vi.waitFor(() =>
      expect(forgetDecoded).toHaveBeenCalledExactlyOnceWith("tts:thanks"),
    );
  });

  it("shows an alert's media on its overlay when the alert's turn comes, at its own volume and cut", async () => {
    const audio = setup();
    const media = {
      name: "Party",
      file: "party.webm",
      duration: 5,
      volume: 70,
      start: 2,
      end: 4.5,
    };

    await send(APP_EVENTS_RESPONSE.ALERT_AUDIO, {
      data,
      volume: 40,
      channel: "alerts",
      maxQueueLength: 3,
      id: "alert-1",
      key: "ding.mp3",
      media,
    });

    // The sound holds its place for the video's duration at least, and the
    // moment it takes to start.
    const [, options] = audio.queue("alerts").enqueue.mock.calls[0];
    expect(options).toMatchObject({ key: "alert-1", minDuration: 5.5 });
    expect(sent(APP_EVENTS.SHOW_ALERT_MEDIA)).toEqual([]);

    options?.onScheduled?.(1.5, 6.5);
    expect(sent(APP_EVENTS.SHOW_ALERT_MEDIA)).toEqual([
      {
        id: "alert-1",
        file: "party.webm",
        delay: 1.5,
        duration: 6,
        volume: 70,
        start: 2,
        end: 4.5,
        test: false,
      },
    ]);
  });

  it("holds a silent place for an alert that only shows media", async () => {
    const audio = setup();

    await send(APP_EVENTS_RESPONSE.ALERT_AUDIO, {
      volume: 40,
      channel: "alerts",
      maxQueueLength: 3,
      id: "alert-1",
      media: {
        name: "Party",
        file: "party.gif",
        duration: 5,
        volume: 100,
        start: 0,
        end: null,
      },
    });

    const queue = audio.queue("alerts");
    expect(queue.enqueue).not.toHaveBeenCalled();
    expect(queue.wait).toHaveBeenCalledWith(
      5,
      expect.objectContaining({ key: "alert-1", minDuration: 5 }),
    );
  });

  it("stops the TTS queue when main clears it", async () => {
    const audio = setup();

    await send(APP_EVENTS_RESPONSE.TTS_CLEAR);

    expect(audio.value.stopQueues).toHaveBeenCalledExactlyOnceWith("tts_data");
  });

  it("stops every alert queue when main clears them", async () => {
    const audio = setup();

    await send(APP_EVENTS_RESPONSE.ALERT_CLEAR);

    expect(audio.value.stopQueues).toHaveBeenCalledWith("alerts");
  });

  it("drops only what waits in an alert's own queue when main names it", async () => {
    const audio = setup();

    await send(APP_EVENTS_RESPONSE.ALERT_CLEAR, { id: "alert-1" });

    expect(audio.queue("alerts:alert-1").dropWaiting).toHaveBeenCalledOnce();
    expect(audio.queue("alerts:alert-1").stop).not.toHaveBeenCalled();
    expect(audio.value.stopQueues).not.toHaveBeenCalled();
  });

  it("sends the saves still waiting before it answers a flush", async () => {
    const audio = createAudio();
    // A page with a change still waiting to be saved
    function Page() {
      useFlush(() => window.api.emit(APP_EVENTS.UPDATE_TTS_SETTINGS, ttsSave));
      return null;
    }
    render(
      <AudioContext.Provider value={audio.value}>
        <AppProvider>
          <Page />
        </AppProvider>
      </AudioContext.Provider>,
    );
    await send(APP_EVENTS_RESPONSE.LOAD_APP, { success: true });

    await send(APP_EVENTS_RESPONSE.FLUSH_SETTINGS, { id: "f1" });

    const events = sentEvents();
    expect(
      events.slice(events.indexOf(APP_EVENTS.UPDATE_TTS_SETTINGS)),
    ).toEqual([APP_EVENTS.UPDATE_TTS_SETTINGS, APP_EVENTS.SETTINGS_FLUSHED]);
    expect(sent(APP_EVENTS.SETTINGS_FLUSHED)).toEqual([{ id: "f1" }]);
  });
});
