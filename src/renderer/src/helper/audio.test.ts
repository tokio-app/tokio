import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AudioQueue,
  BUILD_AHEAD,
  CUT_FADE,
  DECODED_CACHE_BYTES,
  EnqueueOptions,
  decodeSound,
  forgetDecoded,
} from "./audio";

type FakeAudio = { duration: number; length: number; numberOfChannels: number };

// A Tone.js stand-in that records what the queue builds and schedules
const tone = vi.hoisted(() => {
  class FakeParam {
    // Values set ahead, as [value, time]
    scheduled: [number, number][] = [];
    constructor(public value: number) {}
    rampTo(value: number) {
      this.value = value;
    }
    setValueAtTime(value: number, time: number) {
      this.scheduled.push([value, time]);
    }
    linearRampToValueAtTime(value: number, time: number) {
      this.scheduled.push([value, time]);
    }
  }

  class FakeGain {
    gain: FakeParam;
    disposed = false;
    constructor(value = 1) {
      this.gain = new FakeParam(value);
      gains.push(this);
    }
    toDestination() {
      return this;
    }
    connect() {
      return this;
    }
    dispose() {
      this.disposed = true;
    }
  }

  class FakePlayer {
    url: FakeAudio;
    playbackRate: number;
    detune: number;
    startedAt: number | null = null;
    // The seconds of the sound it starts from, and plays for
    offset?: number;
    length?: number;
    stopped = false;
    disposed = false;
    onstop = () => {};
    constructor(options: {
      url: FakeAudio;
      playbackRate: number;
      detune: number;
    }) {
      this.url = options.url;
      this.playbackRate = options.playbackRate;
      this.detune = options.detune;
      players.push(this);
    }
    connect() {
      return this;
    }
    start(time: number, offset?: number, length?: number) {
      this.startedAt = time;
      this.offset = offset;
      this.length = length;
    }
    stop() {
      this.stopped = true;
    }
    dispose() {
      this.disposed = true;
    }
    // The audio played to its end
    finish() {
      this.onstop();
    }
  }

  const players: FakePlayer[] = [];
  const gains: FakeGain[] = [];
  const clock = { now: 10 };
  const decode = vi.fn<(data: ArrayBuffer) => Promise<FakeAudio>>();

  return { FakeGain, FakePlayer, players, gains, clock, decode };
});

vi.mock("tone", () => ({
  Gain: tone.FakeGain,
  GrainPlayer: tone.FakePlayer,
  getContext: () => ({
    lookAhead: 0.1,
    decodeAudioData: tone.decode,
    createBuffer: (channels: number, length: number, rate: number) => ({
      duration: length / rate,
      length,
      numberOfChannels: channels,
    }),
  }),
  now: () => tone.clock.now,
  // What's heard, behind now() by Tone's look ahead
  immediate: () => tone.clock.now - 0.25,
}));

const bytes = () => new Uint8Array([1, 2, 3, 4]);

// A sound of 2 seconds that takes this many bytes decoded
const audio = (size = 4): FakeAudio => ({
  duration: 2,
  length: size / 4,
  numberOfChannels: 1,
});

// The next decode finishes when the test calls what this returns.
const held = () => {
  let done!: () => void;
  tone.decode.mockReturnValueOnce(
    new Promise((resolve) => {
      done = () => resolve(audio());
    }),
  );
  return () => done();
};

// Lets the decodes that end at once, end
const settle = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

// The audio clock and the timers go on together, with fake timers
const play = async (seconds: number) => {
  const from = tone.clock.now;
  for (let step = 1; step <= seconds * 20; step++) {
    tone.clock.now = from + step / 20;
    vi.advanceTimersByTime(50);
    await settle();
  }
};

// Each decode makes a new buffer
beforeEach(() => {
  tone.players.length = 0;
  tone.gains.length = 0;
  tone.clock.now = 10;
  tone.decode.mockReset();
  tone.decode.mockImplementation(async () => audio());
});

afterEach(() => {
  vi.useRealTimers();
});

describe("AudioQueue", () => {
  it("plays sounds back to back, with the gap between them", async () => {
    vi.useFakeTimers();
    const queue = new AudioQueue();
    queue.setQueueOptions({ gapTime: 0.5 });

    await queue.enqueue(bytes());
    await queue.enqueue(bytes(), { speed: 2 });
    await queue.enqueue(bytes());

    await play(4);
    expect(tone.players.map((p) => p.startedAt)).toEqual([10, 12.5, 14]);
  });

  it("ignores sounds once playing ones reach the limit", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const queue = new AudioQueue();
    queue.setQueueOptions({ maxQueueLength: 2 });

    expect(await queue.enqueue(bytes())).toBe(true);
    expect(await queue.enqueue(bytes())).toBe(true);
    expect(await queue.enqueue(bytes())).toBe(false);
    expect(tone.decode).toHaveBeenCalledTimes(2);
    // A full queue on a busy LIVE would warn for every alert
    expect(warn).not.toHaveBeenCalled();

    // One finished, so there's room again
    tone.players[0].finish();
    expect(await queue.enqueue(bytes())).toBe(true);
  });

  it("holds a sound's place at least minDuration, and says when it's heard", async () => {
    vi.useFakeTimers();
    const queue = new AudioQueue();
    queue.setQueueOptions({ gapTime: 0.5 });
    const onScheduled = vi.fn();

    await queue.enqueue(bytes(), { minDuration: 5, onScheduled });
    await queue.enqueue(bytes(), { minDuration: 1, onScheduled });
    expect(onScheduled.mock.calls).toEqual([[0.25, 5]]);

    // The next one's only shortly before its turn
    await play(3.4);
    expect(onScheduled).toHaveBeenCalledOnce();
    await play(1.6);
    expect(tone.players.map((p) => p.startedAt)).toEqual([10, 15.5]);
    expect(onScheduled.mock.calls[1]).toEqual([
      expect.closeTo(BUILD_AHEAD + 0.25, 1),
      2,
    ]);
  });

  it("holds silent places, which count toward the limit", async () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const queue = new AudioQueue();
    queue.setQueueOptions({ maxQueueLength: 2, gapTime: 0.5 });
    queue.setFilters({ speed: 2 });

    expect(await queue.wait(3)).toBe(true);
    expect(await queue.enqueue(bytes())).toBe(true);
    expect(await queue.wait(3)).toBe(false);
    expect(warn).not.toHaveBeenCalled();

    await play(3);
    // The queue's speed doesn't shorten a wait.
    expect(tone.players.map((p) => p.startedAt)).toEqual([10, 13.5]);
    expect(tone.players[0].playbackRate).toBe(1);

    // Silent places of the same length share one buffer.
    tone.players[0].finish();
    expect(await queue.wait(3)).toBe(true);
    await play(3);
    expect(tone.players[2].url).toBe(tone.players[0].url);
  });

  it("starts over once it holds 16 silent buffers", async () => {
    // Lengths no other test uses: the buffers are kept for every queue
    const waits = Array.from({ length: 17 }, (_, i) => 101 + i);
    for (const seconds of waits) await new AudioQueue().wait(seconds);
    const first = tone.players[0].url;

    await new AudioQueue().wait(waits[0]);

    expect(tone.players.at(-1)?.url).not.toBe(first);
    expect(tone.players.at(-1)?.url).toEqual(first);
  });

  it("keeps a silent place behind a sound still decoding", async () => {
    vi.useFakeTimers();
    const queue = new AudioQueue();
    queue.setQueueOptions({ gapTime: 0.5 });
    const decoded = held();

    const sound = queue.enqueue(bytes());
    const silent = queue.wait(3);
    await Promise.resolve();
    expect(tone.players).toHaveLength(0);

    decoded();
    expect(await Promise.all([sound, silent])).toEqual([true, true]);
    await play(2);
    // The sound, then the silence
    expect(tone.players.map((p) => p.startedAt)).toEqual([10, 12.5]);
    expect(tone.players[1].playbackRate).toBe(1);
  });

  it("plays sounds in the order they came, however long each decodes", async () => {
    const queue = new AudioQueue();
    const first = audio();
    let decoded!: () => void;
    tone.decode.mockReturnValueOnce(
      new Promise((resolve) => {
        decoded = () => resolve(first);
      }),
    );

    const slow = queue.enqueue(bytes());
    const quick = queue.enqueue(bytes());
    // The quick one waits for its turn
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(tone.players).toHaveLength(0);

    decoded();
    await Promise.all([slow, quick]);
    expect(tone.players.map((p) => [p.url === first, p.startedAt])).toEqual([
      [true, 10],
      [false, 12],
    ]);
  });

  it("says what fills most of the queue, by seconds", async () => {
    const queue = new AudioQueue();
    expect(queue.busiest()).toBeUndefined();

    // Three sounds of 2 s, and a picture of 5
    for (const key of ["gift", "gift", "gift"]) {
      await queue.enqueue(bytes(), { key });
    }
    await queue.wait(5, { key: "follow", minDuration: 5 });
    expect(queue.busiest()).toBe("gift");
    await queue.wait(5, { key: "follow", minDuration: 5 });
    expect(queue.busiest()).toBe("follow");
  });

  it("handles a failed decode behind one still decoding", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const queue = new AudioQueue();
    const decoded = held();
    tone.decode.mockRejectedValueOnce(new Error("Unable to decode"));

    const first = queue.enqueue(bytes());
    const failed = queue.enqueue(bytes());
    await new Promise((resolve) => setTimeout(resolve, 0));
    decoded();

    expect(await failed).toBe(false);
    expect(await first).toBe(true);
    expect(error).toHaveBeenCalledOnce();
    // The chain goes on
    expect(await queue.enqueue(bytes())).toBe(true);
    expect(tone.players).toHaveLength(2);
  });

  it("keeps the place of a sound it can't decode, silent, for the picture shown with it", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const queue = new AudioQueue();
    const [onFailed, onScheduled] = [vi.fn(), vi.fn()];
    tone.decode.mockRejectedValueOnce(new Error("Unable to decode"));

    expect(
      await queue.enqueue(bytes(), { minDuration: 5, onFailed, onScheduled }),
    ).toBe(true);
    expect(onFailed).toHaveBeenCalledOnce();
    expect(onScheduled).toHaveBeenCalledWith(expect.any(Number), 5);
    expect(queue.behind()).toBeCloseTo(5, 1);

    // One with nothing to show leaves no gap
    tone.decode.mockRejectedValueOnce(new Error("Unable to decode"));
    expect(await queue.enqueue(bytes(), { onFailed })).toBe(false);
    expect(queue.behind()).toBeCloseTo(5, 1);
  });

  it("doesn't keep later sounds waiting for ones dropped on stop", async () => {
    const queue = new AudioQueue();
    held();

    // Its decode never finishes
    void queue.enqueue(bytes());
    queue.stop();

    expect(await queue.enqueue(bytes())).toBe(true);
    expect(tone.players).toHaveLength(1);
  });

  it("counts sounds still decoding, so it never decodes one that doesn't fit", async () => {
    const queue = new AudioQueue();
    queue.setQueueOptions({ maxQueueLength: 1 });
    const decoded = held();

    const first = queue.enqueue(bytes());
    expect(await queue.enqueue(bytes())).toBe(false);
    expect(tone.decode).toHaveBeenCalledOnce();

    decoded();
    expect(await first).toBe(true);
    expect(tone.players).toHaveLength(1);
  });

  it("gives the place back when a sound can't be decoded", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    tone.decode.mockRejectedValueOnce(new Error("Unable to decode"));
    const queue = new AudioQueue();
    queue.setQueueOptions({ maxQueueLength: 1 });

    expect(await queue.enqueue(bytes())).toBe(false);
    expect(await queue.enqueue(bytes())).toBe(true);
  });

  it("drops sounds still decoding when it's stopped, and their places", async () => {
    const queue = new AudioQueue();
    queue.setQueueOptions({ maxQueueLength: 1 });
    const decoded = held();

    const pending = queue.enqueue(bytes());
    queue.stop();
    decoded();

    expect(await pending).toBe(false);
    expect(tone.players).toHaveLength(0);
    expect(await queue.enqueue(bytes())).toBe(true);
  });

  it("calls onEnded when a sound ends, not when it's stopped", async () => {
    const ended = vi.fn();
    const cut = vi.fn();
    const queue = new AudioQueue();

    await queue.enqueue(bytes(), { onEnded: ended });
    tone.players[0].finish();
    expect(ended).toHaveBeenCalledOnce();

    await queue.enqueue(bytes(), { onEnded: cut });
    const player = tone.players[1];
    queue.stop();
    player.finish();

    expect(player.stopped).toBe(true);
    expect(player.disposed).toBe(true);
    expect(cut).not.toHaveBeenCalled();
  });

  it("starts over with a fresh output at the same volume", async () => {
    const queue = new AudioQueue();
    queue.setFilters({ volume: 0.5 });
    const [output] = tone.gains;

    queue.stop();

    expect(output.disposed).toBe(true);
    expect(tone.gains.at(-1)?.gain.value).toBe(0.5);
    expect(await queue.enqueue(bytes())).toBe(true);
  });

  it("keeps filters in range", async () => {
    const queue = new AudioQueue();
    queue.setFilters({ volume: 9, speed: 5, pitch: 0.1 });
    await queue.enqueue(bytes());

    expect(tone.gains[0].gain.value).toBe(4);
    expect(tone.players[0].playbackRate).toBe(2);
    expect(tone.players[0].detune).toBe(-1200);

    queue.setFilters({ volume: -1 });
    expect(tone.gains[0].gain.value).toBe(0);
  });

  it("keeps a sound's own speed and pitch in range", async () => {
    vi.useFakeTimers();
    const queue = new AudioQueue();
    queue.setQueueOptions({ gapTime: 0 });

    await queue.enqueue(bytes(), { speed: 0, pitch: 9 });
    await queue.enqueue(bytes());

    expect(tone.players[0].playbackRate).toBe(0.5);
    expect(tone.players[0].detune).toBe(1200);
    await play(4);
    // Its place lasts the slowed down sound
    expect(tone.players[1].startedAt).toBe(14);
  });

  it("changes playing sounds, except the ones with their own speed and pitch", async () => {
    const queue = new AudioQueue();
    await queue.enqueue(bytes());
    await queue.enqueue(bytes(), { speed: 1.5 });
    const [shared, own] = tone.players;

    queue.setFilters({ speed: 0.8, pitch: 2 });

    expect(shared.playbackRate).toBe(0.8);
    expect(shared.detune).toBe(1200);
    expect(own.playbackRate).toBe(1.5);
    expect(own.detune).toBe(0);
  });

  it("sets the volume of playing sounds by key", async () => {
    const queue = new AudioQueue();
    await queue.enqueue(bytes(), { key: "one" });
    const one = tone.gains.at(-1)!;
    await queue.enqueue(bytes(), { key: "two", gain: 0.5 });
    const two = tone.gains.at(-1)!;

    queue.setItemGain("one", 0.2);
    queue.setItemGain("other", 0.9);

    expect(one.gain.value).toBe(0.2);
    expect(two.gain.value).toBe(0.5);
  });

  it("decodes a sound once for all its copies, on every queue", async () => {
    vi.useFakeTimers();
    const alerts = new AudioQueue();
    const other = new AudioQueue();
    const decoded = held();

    const copies = [
      alerts.enqueue(bytes(), { cacheKey: "once.mp3" }),
      alerts.enqueue(bytes(), { cacheKey: "once.mp3" }),
    ];
    decoded();
    await Promise.all(copies);
    await other.enqueue(bytes(), { cacheKey: "once.mp3" });

    expect(tone.decode).toHaveBeenCalledOnce();
    await play(4);
    expect(tone.players).toHaveLength(3);
    expect(new Set(tone.players.map((p) => p.url)).size).toBe(1);

    // Another sound, or one without a key, is decoded
    await alerts.enqueue(bytes(), { cacheKey: "twice.mp3" });
    await alerts.enqueue(bytes());
    await alerts.enqueue(bytes());
    expect(tone.decode).toHaveBeenCalledTimes(4);
  });

  it("decodes a sound again after a failed decode", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    tone.decode.mockRejectedValueOnce(new Error("Unable to decode"));
    const queue = new AudioQueue();

    expect(await queue.enqueue(bytes(), { cacheKey: "retry.mp3" })).toBe(false);
    expect(await queue.enqueue(bytes(), { cacheKey: "retry.mp3" })).toBe(true);
    expect(tone.decode).toHaveBeenCalledTimes(2);
  });

  it("decodes a forgotten sound again, and plays the copies it gave", async () => {
    const queue = new AudioQueue();

    await queue.enqueue(bytes(), { cacheKey: "tts:forget" });
    forgetDecoded("tts:forget");
    forgetDecoded("tts:never-decoded");
    await queue.enqueue(bytes(), { cacheKey: "tts:forget" });

    expect(tone.decode).toHaveBeenCalledTimes(2);
    expect(tone.players.every((p) => !p.disposed)).toBe(true);
  });

  it("forgets a sound still decoding, without counting its bytes", async () => {
    // Two of them don't fit, so a forgotten one counted would push out the next
    const big = () => audio(DECODED_CACHE_BYTES * 0.6);
    tone.decode.mockImplementation(async () => big());
    let decoded!: () => void;
    tone.decode.mockReturnValueOnce(
      new Promise((resolve) => {
        decoded = () => resolve(big());
      }),
    );
    const queue = new AudioQueue();

    const pending = queue.enqueue(bytes(), { cacheKey: "tts:held" });
    forgetDecoded("tts:held");
    decoded();
    await pending;
    await queue.enqueue(bytes(), { cacheKey: "forget-a" });
    await queue.enqueue(bytes(), { cacheKey: "forget-a" });

    expect(tone.decode).toHaveBeenCalledTimes(2);
    // Leaves the shared cache to the other tests
    forgetDecoded("forget-a");
  });

  it("keeps the most recently used decoded sounds that fit", async () => {
    // The players hold every buffer, so pushed out ones count as collected
    vi.stubGlobal(
      "WeakRef",
      class {
        deref() {
          return undefined;
        }
      },
    );
    // Two fit, so a third pushes out the least recently used one.
    tone.decode.mockImplementation(async () =>
      audio(DECODED_CACHE_BYTES * 0.4),
    );
    const queue = new AudioQueue();
    const play = (cacheKey: string) => queue.enqueue(bytes(), { cacheKey });

    await play("lru-a");
    await play("lru-b");
    await play("lru-a");
    await play("lru-c");
    expect(tone.decode).toHaveBeenCalledTimes(3);

    await play("lru-a");
    await play("lru-c");
    expect(tone.decode).toHaveBeenCalledTimes(3);
    await play("lru-b");
    expect(tone.decode).toHaveBeenCalledTimes(4);
  });

  it("keeps a sound bigger than the cache for its next copies", async () => {
    tone.decode.mockImplementation(async () =>
      audio(DECODED_CACHE_BYTES * 1.5),
    );
    const queue = new AudioQueue();

    await queue.enqueue(bytes(), { cacheKey: "huge" });
    await queue.enqueue(bytes(), { cacheKey: "huge" });

    expect(tone.decode).toHaveBeenCalledOnce();
    forgetDecoded("huge");
  });

  it("reuses an evicted sound a player still holds", async () => {
    vi.useFakeTimers();
    // Two don't fit, so each pushes out the other
    tone.decode.mockImplementation(async () =>
      audio(DECODED_CACHE_BYTES * 0.6),
    );
    const queue = new AudioQueue();

    const fetch = async () => bytes();
    await queue.enqueue(fetch, { cacheKey: "held-a" });
    await queue.enqueue(fetch, { cacheKey: "held-b" });
    await queue.enqueue(fetch, { cacheKey: "held-a" });

    expect(tone.decode).toHaveBeenCalledTimes(2);
    await play(4);
    expect(tone.players[2].url).toBe(tone.players[0].url);
    forgetDecoded("held-a");
    forgetDecoded("held-b");
  });

  it("doesn't evict sounds still decoding", async () => {
    const decoded = held();
    tone.decode.mockImplementation(async () =>
      audio(DECODED_CACHE_BYTES * 1.2),
    );
    const queue = new AudioQueue();

    const first = queue.enqueue(bytes(), { cacheKey: "decoding-slow" });
    await settle();
    // Over the cache while the first one still decodes
    await decodeSound(bytes(), "decoding-big");
    const copy = queue.enqueue(bytes(), { cacheKey: "decoding-slow" });
    decoded();

    expect(await Promise.all([first, copy])).toEqual([true, true]);
    expect(tone.decode).toHaveBeenCalledTimes(2);
    forgetDecoded("decoding-slow");
    forgetDecoded("decoding-big");
  });

  it("fetches a sound sent by key once for its copies, and not again once decoded", async () => {
    vi.useFakeTimers();
    const queue = new AudioQueue();
    const fetch = vi.fn(async () => bytes());

    const copies = [
      queue.enqueue(fetch, { cacheKey: "fetch-once" }),
      queue.enqueue(fetch, { cacheKey: "fetch-once" }),
    ];
    expect(await Promise.all(copies)).toEqual([true, true]);
    expect(await queue.enqueue(fetch, { cacheKey: "fetch-once" })).toBe(true);

    expect(fetch).toHaveBeenCalledOnce();
    expect(tone.decode).toHaveBeenCalledOnce();
    await play(4);
    expect(tone.players).toHaveLength(3);
    forgetDecoded("fetch-once");
  });

  it("never fetches for a full queue", async () => {
    const queue = new AudioQueue();
    queue.setQueueOptions({ maxQueueLength: 1 });
    const fetch = vi.fn(async () => bytes());

    expect(await queue.enqueue(bytes())).toBe(true);
    expect(await queue.enqueue(fetch, { cacheKey: "fetch-full" })).toBe(false);

    expect(fetch).not.toHaveBeenCalled();
  });

  it("keeps the order behind a sound still fetching", async () => {
    const queue = new AudioQueue();
    const fetchedBytes = bytes();
    let fetched!: () => void;
    const fetch = () =>
      new Promise<Uint8Array>((resolve) => {
        fetched = () => resolve(fetchedBytes);
      });
    // The quick one decodes first, as its bytes are already there
    const first = audio();
    tone.decode.mockImplementation(async (data) =>
      data === fetchedBytes.buffer ? first : audio(),
    );

    const slow = queue.enqueue(fetch, { cacheKey: "fetch-slow" });
    const quick = queue.enqueue(bytes());
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(tone.players).toHaveLength(0);

    fetched();
    expect(await Promise.all([slow, quick])).toEqual([true, true]);
    expect(tone.players.map((p) => [p.url === first, p.startedAt])).toEqual([
      [true, 10],
      [false, 12],
    ]);
    forgetDecoded("fetch-slow");
  });

  it("gives the place back when the fetch fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const queue = new AudioQueue();
    queue.setQueueOptions({ maxQueueLength: 1 });
    const fetch = vi
      .fn<() => Promise<Uint8Array>>()
      .mockRejectedValueOnce(new Error("Unable to read ding.mp3."))
      .mockResolvedValue(bytes());

    expect(await queue.enqueue(fetch, { cacheKey: "fetch-fails" })).toBe(false);
    // And fetches again for the next one
    expect(await queue.enqueue(fetch, { cacheKey: "fetch-fails" })).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(2);
    forgetDecoded("fetch-fails");
  });

  it("decodes fetched bytes without copying them, and copies a view", async () => {
    const queue = new AudioQueue();
    const whole = bytes();
    const view = new Uint8Array(new ArrayBuffer(16), 4, 3);

    await queue.enqueue(async () => whole);
    await queue.enqueue(async () => view);

    expect(tone.decode.mock.calls[0][0]).toBe(whole.buffer);
    const copied = tone.decode.mock.calls[1][0];
    expect(copied).not.toBe(view.buffer);
    expect(copied.byteLength).toBe(3);
  });

  it("plays a cut's part, faded out at its end, for as long as it lasts", async () => {
    vi.useFakeTimers();
    const queue = new AudioQueue();
    queue.setQueueOptions({ gapTime: 0.5 });
    const onScheduled = vi.fn();

    await queue.enqueue(bytes(), { start: 0.5, end: 1.5, onScheduled });
    await queue.enqueue(bytes(), { start: 0.5, speed: 2 });
    await queue.enqueue(bytes());

    await play(2);
    const [cut, toEnd] = tone.players;
    expect([cut.offset, cut.length]).toEqual([0.5, 1]);
    // To the sound's end at twice the speed, from the offset in played seconds
    expect([toEnd.offset, toEnd.length]).toEqual([0.25, undefined]);
    expect(tone.players.map((p) => p.startedAt)).toEqual([10, 11.5, 12.75]);
    expect(onScheduled).toHaveBeenCalledWith(0.25, 1);

    // Only the cut end fades, on its own node
    const fades = tone.gains.filter((g) => g.gain.scheduled.length > 0);
    expect(fades).toHaveLength(1);
    expect(fades[0].gain.scheduled).toEqual([
      [1, 11 - CUT_FADE],
      [0, 11],
    ]);
    cut.finish();
    vi.advanceTimersByTime((0.1 + CUT_FADE) * 1000);
    expect(fades[0].disposed).toBe(true);
  });

  it("plays a cut's part at another speed", async () => {
    const queue = new AudioQueue();
    tone.decode.mockResolvedValueOnce({ ...audio(), duration: 4 });

    await queue.enqueue(bytes(), { start: 1, end: 3, speed: 2 });

    // GrainPlayer starts at the offset times the speed
    const [cut] = tone.players;
    expect([cut.offset, cut.length]).toEqual([0.5, 1]);
  });

  it("keeps a sound's nodes until it's heard", async () => {
    vi.useFakeTimers();
    const ended = vi.fn();
    const queue = new AudioQueue();
    await queue.enqueue(bytes(), { end: 1, onEnded: ended });
    const [player] = tone.players;
    // Its own gain and the cut's fade, after the queue's output
    const nodes = tone.gains.slice(1);

    player.finish();
    // Tone emits stop up to its look ahead early, while the fade still runs
    expect(ended).toHaveBeenCalledOnce();
    vi.advanceTimersByTime((0.1 + CUT_FADE) * 1000 - 1);
    expect([player, ...nodes].some((node) => node.disposed)).toBe(false);

    vi.advanceTimersByTime(1);
    expect([player, ...nodes].every((node) => node.disposed)).toBe(true);
  });

  it("disposes nothing twice when stopped while a sound is heard ending", async () => {
    vi.useFakeTimers();
    const queue = new AudioQueue();
    await queue.enqueue(bytes());
    const [player] = tone.players;
    const dispose = vi.spyOn(player, "dispose");

    player.finish();
    queue.stop();
    vi.runAllTimers();

    expect(player.stopped).toBe(false);
    expect(dispose).toHaveBeenCalledOnce();
  });

  it("plays a cut that doesn't fit the sound whole", async () => {
    vi.useFakeTimers();
    const queue = new AudioQueue();

    await queue.enqueue(bytes(), { start: 3, end: 5 });
    await queue.enqueue(bytes(), { start: 1.5, end: 1 });
    await queue.enqueue(bytes(), { end: 9 });

    await play(4);
    expect(tone.players.map((p) => [p.offset, p.length])).toEqual([
      [0, undefined],
      [0, undefined],
      [0, undefined],
    ]);
  });

  it("resolves false when the audio can't be decoded", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    tone.decode.mockRejectedValueOnce(new Error("Unable to decode"));
    const queue = new AudioQueue();

    expect(await queue.enqueue(bytes())).toBe(false);
    expect(error).toHaveBeenCalled();
    expect(tone.players).toHaveLength(0);
  });

  describe("with sounds waiting", () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    // Sounds of 2 s each
    const enqueue = async (
      queue: AudioQueue,
      count: number,
      options: EnqueueOptions = {},
    ) => {
      for (let i = 0; i < count; i++) await queue.enqueue(bytes(), options);
    };

    it("builds each player shortly before its time, and starts it on time", async () => {
      const queue = new AudioQueue();
      // When each is heard, as its picture is timed
      const heard: number[] = [];
      const onScheduled = (delay: number) =>
        heard.push(tone.clock.now - 0.25 + delay);

      await enqueue(queue, 1000, { onScheduled });
      expect(tone.players).toHaveLength(2);
      // One timer for all of them
      expect(vi.getTimerCount()).toBe(1);

      const early: number[] = [];
      for (let i = 0; i < 2000 * 4; i++) {
        const built = tone.players.length;
        await play(0.25);
        for (const { startedAt } of tone.players.slice(built)) {
          early.push(startedAt! - tone.clock.now);
        }
      }
      expect(early).toHaveLength(998);
      expect(Math.min(...early)).toBeGreaterThan(BUILD_AHEAD / 2);
      const starts = tone.players.map((p) => p.startedAt);
      expect(starts).toEqual(heard.map((at) => expect.closeTo(at, 5)));
      expect(vi.getTimerCount()).toBe(0);
    });

    it("plays a waiting sound at the volume set meanwhile", async () => {
      const queue = new AudioQueue();
      await enqueue(queue, 2);
      await queue.enqueue(bytes(), { key: "one", gain: 0.5 });
      await queue.enqueue(bytes(), { key: "two", gain: 0.5 });

      expect(tone.players).toHaveLength(2);

      queue.setItemGain("one", 0.2);
      await play(4);

      expect(tone.gains.slice(-2).map((g) => g.gain.value)).toEqual([0.2, 0.5]);
    });

    it("plays a waiting sound at the speed and pitch set meanwhile, unless it has its own", async () => {
      const queue = new AudioQueue();
      await enqueue(queue, 2);
      await queue.enqueue(bytes(), { start: 1 });
      await queue.enqueue(bytes(), { speed: 1.5 });
      await queue.enqueue(bytes(), { pitch: 0.5 });
      expect(tone.players).toHaveLength(2);

      queue.setFilters({ speed: 2, pitch: 2 });
      await play(6);

      const [shared, speed, pitch] = tone.players.slice(2);
      expect([shared.playbackRate, shared.detune]).toEqual([2, 1200]);
      // Still from its cut, in seconds played at the new speed
      expect([shared.startedAt, shared.offset]).toEqual([14, 0.5]);
      expect([speed.playbackRate, speed.detune]).toEqual([1.5, 0]);
      expect([pitch.playbackRate, pitch.detune]).toEqual([1, -1200]);
    });

    describe("given as bytes, like messages", () => {
      // Each decode's sound, in the order they were made
      let made: FakeAudio[];
      beforeEach(() => {
        made = [];
        // Decoding takes the bytes, as a browser's does
        tone.decode.mockImplementation(async (data) => {
          expect(data.byteLength).toBe(4);
          structuredClone(data, { transfer: [data] });
          made.push(audio());
          return made.at(-1)!;
        });
      });

      it("keeps a waiting one's bytes, and decodes it again for its turn", async () => {
        const queue = new AudioQueue();
        // The copies of one message share its bytes and its decode
        const message = bytes();
        const options = { cacheKey: "tts:again", start: 0.5, end: 1.5 };
        const copies = Array.from({ length: 4 }, () =>
          queue.enqueue(message, { ...options, speed: 0.5, pitch: 2 }),
        );
        await Promise.all(copies);
        forgetDecoded("tts:again");
        expect(tone.decode).toHaveBeenCalledOnce();

        await play(8);

        // The two that came as their turn did, then each its own
        expect(tone.players.map((p) => made.indexOf(p.url))).toEqual([
          0, 0, 1, 2,
        ]);
        expect(tone.players.map((p) => p.startedAt)).toEqual([10, 12, 14, 16]);
        for (const p of tone.players) {
          expect([p.offset, p.length, p.playbackRate, p.detune]).toEqual([
            1, 2, 0.5, 1200,
          ]);
        }
        // Nor does the cache keep it
        await queue.enqueue(bytes(), { cacheKey: "tts:again" });
        expect(tone.decode).toHaveBeenCalledTimes(4);
        forgetDecoded("tts:again");
      });

      it("decodes a waiting library sound once", async () => {
        const queue = new AudioQueue();
        const fetch = vi.fn(async () => bytes());
        for (let i = 0; i < 4; i++) {
          await queue.enqueue(fetch, { cacheKey: "library.mp3" });
        }

        await play(8);

        expect(tone.players.map((p) => p.url)).toEqual(Array(4).fill(made[0]));
        expect(tone.decode).toHaveBeenCalledOnce();
        forgetDecoded("library.mp3");
      });

      it("plays the ones after one that can't be decoded again, on time", async () => {
        const error = vi.spyOn(console, "error").mockImplementation(() => {});
        const queue = new AudioQueue();
        const [onFailed, onEnded, onScheduled] = [vi.fn(), vi.fn(), vi.fn()];
        await enqueue(queue, 2);
        await queue.enqueue(bytes(), { onFailed, onEnded, onScheduled });
        await enqueue(queue, 2);
        tone.decode.mockRejectedValueOnce(new Error("Unable to decode"));

        await play(8);

        expect(onFailed).toHaveBeenCalledOnce();
        expect(onEnded).toHaveBeenCalledOnce();
        expect(error).toHaveBeenCalledOnce();
        // Its picture shows all the same
        expect(onScheduled).toHaveBeenCalledOnce();
        expect(tone.players.map((p) => p.startedAt)).toEqual([10, 12, 16, 18]);
      });

      it("drops one stopped while it's decoded again", async () => {
        const queue = new AudioQueue();
        const onFailed = vi.fn();
        await enqueue(queue, 2);
        await enqueue(queue, 2, { onFailed });
        const decoded = held();
        let fail!: () => void;
        tone.decode.mockReturnValueOnce(
          new Promise((_, reject) => {
            fail = () => reject(new Error("Unable to decode"));
          }),
        );
        await play(4);
        expect(tone.players).toHaveLength(2);

        queue.stop();
        decoded();
        fail();
        await settle();

        expect(tone.players).toHaveLength(2);
        expect(onFailed).not.toHaveBeenCalled();
      });
    });

    it("drops waiting sounds on stop, and plays the ones after it", async () => {
      const queue = new AudioQueue();
      const [onEnded, onScheduled] = [vi.fn(), vi.fn()];
      await enqueue(queue, 5, { onEnded, onScheduled });

      queue.stop();
      expect(vi.getTimerCount()).toBe(0);
      await play(20);
      expect(tone.players).toHaveLength(2);
      expect(onEnded).not.toHaveBeenCalled();
      expect(onScheduled).toHaveBeenCalledTimes(2);

      await enqueue(queue, 3);
      await play(4);
      expect(tone.players.slice(2).map((p) => p.startedAt)).toEqual([
        30, 32, 34,
      ]);
    });

    it("drops only the waiting ones on dropWaiting, and plays the next after what's on", async () => {
      const queue = new AudioQueue();
      queue.setQueueOptions({ maxQueueLength: 6, gapTime: 0.5 });
      const [onEnded, onScheduled] = [vi.fn(), vi.fn()];
      await queue.enqueue(bytes(), { onEnded, minDuration: 3 });
      // Its player is built, for 13.5
      await play(1.5);
      await enqueue(queue, 4, { onEnded, onScheduled });
      expect(tone.players).toHaveLength(2);
      const decoded = held();
      const decoding = queue.enqueue(bytes());

      queue.dropWaiting();
      decoded();
      expect(await decoding).toBe(false);
      await play(1);

      const [playing, built] = tone.players;
      expect([playing.stopped, playing.disposed]).toEqual([false, false]);
      expect([built.stopped, built.disposed]).toEqual([true, true]);
      playing.finish();
      expect(onEnded).toHaveBeenCalledOnce();
      await play(1);
      expect(tone.players).toHaveLength(2);
      expect(onScheduled).toHaveBeenCalledOnce();

      // Its picture's place ends first, and every place is free again
      tone.clock.now = 12.6;
      await enqueue(queue, 6);
      expect(tone.players[2].startedAt).toBe(13.5);
      expect(await queue.enqueue(bytes())).toBe(false);
    });

    it("drops everything on dropWaiting with nothing heard yet", async () => {
      const queue = new AudioQueue();
      await enqueue(queue, 2);

      // The fake is heard 0.25 s after it starts
      queue.dropWaiting();

      expect(tone.players.every((p) => p.disposed)).toBe(true);
      expect(queue.behind()).toBe(0);
    });

    it("waits for an audio clock that stands still, without spinning", async () => {
      const queue = new AudioQueue();
      await enqueue(queue, 3);
      const timers = vi.spyOn(globalThis, "setTimeout");

      // Stops just short of the third one's build
      await play(1.95);
      timers.mockClear();
      vi.advanceTimersByTime(60_000);
      expect(tone.players).toHaveLength(2);
      expect(timers.mock.calls.length).toBeGreaterThan(0);
      expect(timers.mock.calls.length).toBeLessThanOrEqual(120);

      await play(2);
      expect(tone.players.map((p) => p.startedAt)).toEqual([10, 12, 14]);
    });

    it("starts a sound built late from its beginning, and the next on time", async () => {
      const queue = new AudioQueue();
      await enqueue(queue, 4);

      // The window was busy past the third one's start
      tone.clock.now = 14.5;
      vi.advanceTimersByTime(4500);
      await settle();

      expect(tone.players.map((p) => [p.startedAt, p.offset])).toEqual([
        [10, 0],
        [12, 0],
        [14.5, 0],
        [16, 0],
      ]);
    });

    it("counts sounds as played that a long freeze ran past, not all at once", async () => {
      const queue = new AudioQueue();
      const onEnded = vi.fn();
      await enqueue(queue, 2);
      await enqueue(queue, 4, { onEnded });

      // Past the third's and the fourth's places, and into the fifth's
      tone.clock.now = 18.5;
      vi.advanceTimersByTime(8500);
      await settle();

      expect(tone.players.map((p) => p.startedAt)).toEqual([10, 12, 18.5, 20]);
      expect(onEnded).toHaveBeenCalledTimes(2);
      expect(queue.behind()).toBe(3.5);
    });

    it("goes on after a player that can't be built", async () => {
      const error = vi.spyOn(console, "error").mockImplementation(() => {});
      const queue = new AudioQueue();
      queue.setQueueOptions({ maxQueueLength: 4 });
      const onFailed = vi.fn();
      const onEnded = vi.fn();
      await enqueue(queue, 2);
      await queue.enqueue(bytes(), { onFailed, onEnded });
      await enqueue(queue, 1);

      vi.spyOn(tone.FakePlayer.prototype, "start").mockImplementationOnce(
        () => {
          throw new Error("Unable to start");
        },
      );
      await play(4);

      expect(onFailed).toHaveBeenCalledOnce();
      // As when it plays, or main would wait for a message's end for good
      expect(onEnded).toHaveBeenCalledOnce();
      expect(error).toHaveBeenCalledOnce();
      expect(tone.players.at(-1)?.startedAt).toBe(16);
      // It gave its place in the queue back
      expect(await queue.enqueue(bytes())).toBe(true);
      expect(await queue.enqueue(bytes())).toBe(false);
    });

    it("counts waiting sounds toward the limit, and in what fills the queue", async () => {
      const queue = new AudioQueue();
      queue.setQueueOptions({ maxQueueLength: 5 });
      await enqueue(queue, 2, { key: "gift" });
      await enqueue(queue, 3, { key: "follow" });
      expect(tone.players).toHaveLength(2);

      expect(await queue.enqueue(bytes())).toBe(false);
      expect(queue.behind()).toBe(10);
      expect(queue.busiest()).toBe("follow");

      tone.players[0].finish();
      expect(await queue.enqueue(bytes())).toBe(true);
    });
  });
});
