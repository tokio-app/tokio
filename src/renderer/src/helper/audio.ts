import { cutPart } from "@/common/util";
import * as Tone from "tone";

interface AudioQueueOptions {
  maxQueueLength?: number;
  gapTime?: number;
}

export interface EnqueueOptions {
  // Per item volume, applied on top of the queue volume
  gain?: number;
  // Lets the volume of this item be changed while it plays
  key?: string;
  // Names the sound, so its copies are decoded once and share the buffer
  cacheKey?: string;
  // Called when the item finishes playing, not when it's dropped
  onEnded?: () => void;
  // Per item speed and pitch, used instead of the queue's filters
  speed?: number;
  pitch?: number;
  // Seconds the item holds its place at least, like an alert's image
  minDuration?: number;
  // The part of the sound that plays, in seconds of the sound: from its
  // start and to its end when missing
  start?: number;
  end?: number;
  // Called shortly before the item starts: seconds until then, and how long
  // its place lasts
  onScheduled?: (delay: number, duration: number) => void;
  // Called when the sound can't be decoded. With a minDuration the item
  // keeps its place, silent.
  onFailed?: (error: unknown) => void;
}

interface ActiveItem {
  // Decoded, or the bytes of one that came as them, which would take many
  // times the memory decoded: they're decoded again when its time comes
  audio: AudioBuffer | Uint8Array | ArrayBuffer;
  // The part that plays, in seconds of the sound
  start: number;
  end: number;
  // When it starts, on Tone.now()'s clock
  startAt: number;
  // Seconds it's heard
  heard: number;
  // Seconds of its place
  length: number;
  gain: number;
  key?: string;
  // Its own speed and pitch, which setFilters leaves alone
  ownFilters?: { speed: number; pitch: number };
  onEnded?: () => void;
  onScheduled?: (delay: number, duration: number) => void;
  onFailed?: (error: unknown) => void;
  // Missing until it's about to start
  nodes?: {
    player: Tone.GrainPlayer;
    gainNode: Tone.Gain;
    // Fades out a sound cut before its end
    fade?: Tone.Gain;
  };
}

// Bytes of decoded sounds kept for their next copies, by every queue
export const DECODED_CACHE_BYTES = 200 * 1024 * 1024;

// Seconds a sound cut before its end fades out, so it doesn't click
export const CUT_FADE = 0.05;

// Seconds before its start an item's player is built. Not when it's queued,
// since the audio thread processes silent players too, and not just in time,
// since a timer can run late while the window is busy.
export const BUILD_AHEAD = 2;

// Seconds between two looks at the audio clock at least, which can stand
// still just short of the next build
const BUILD_CHECK = 0.5;

// By cache key, least recently used first. A player keeps its own reference
// to the buffer, so one dropped here still plays to its end.
// The buffer is set once decoded.
type Decoded = {
  audio: Promise<AudioBuffer>;
  bytes: number;
  buffer?: AudioBuffer;
};
const decoded = new Map<string, Decoded>();
let decodedBytes = 0;
// Sounds pushed out of the cache, found again while a player still holds them
const evicted = new Map<string, WeakRef<AudioBuffer>>();

// A sound's bytes, or what fetches them when it isn't decoded yet
type Source = ArrayBuffer | (() => Promise<ArrayBuffer>);

function decode(source: Source, cacheKey?: string): Promise<AudioBuffer> {
  const context = Tone.getContext();
  const load = async () =>
    context.decodeAudioData(
      typeof source === "function" ? await source() : source,
    );
  if (cacheKey === undefined) return load();

  const cached = decoded.get(cacheKey);
  if (cached) {
    decoded.delete(cacheKey);
    decoded.set(cacheKey, cached);
    return cached.audio;
  }

  const alive = evicted.get(cacheKey)?.deref();
  evicted.delete(cacheKey);
  // Kept while fetching and decoding, so copies that come meanwhile wait for
  // this one
  const entry: Decoded = {
    audio: alive ? Promise.resolve(alive) : load(),
    bytes: 0,
  };
  decoded.set(cacheKey, entry);
  entry.audio.then(
    (audio) => {
      if (decoded.get(cacheKey) !== entry) return;
      entry.buffer = audio;
      // 32-bit samples
      entry.bytes = audio.length * audio.numberOfChannels * 4;
      decodedBytes += entry.bytes;
      for (const [key, oldest] of decoded) {
        if (decodedBytes <= DECODED_CACHE_BYTES) break;
        // The sound just decoded, and the ones still decoding, stay
        if (key === cacheKey || !oldest.buffer) continue;
        decoded.delete(key);
        decodedBytes -= oldest.bytes;
        evicted.set(key, new WeakRef(oldest.buffer));
      }
    },
    () => {
      if (decoded.get(cacheKey) === entry) decoded.delete(cacheKey);
    },
  );
  return entry.audio;
}

// IPC hands over a view of its own buffer, decoded without a copy then.
function bytesOf(input: Uint8Array | ArrayBuffer): ArrayBuffer {
  if (!(input instanceof Uint8Array)) return input;
  if (
    input.byteOffset === 0 &&
    input.byteLength === input.buffer.byteLength &&
    input.buffer instanceof ArrayBuffer
  ) {
    return input.buffer;
  }
  return input.slice().buffer;
}

// Decoding takes the bytes it's given, so what's decoded again is copied
async function copyOf(input: Uint8Array | ArrayBuffer): Promise<ArrayBuffer> {
  return bytesOf(input.slice(0));
}

/**
 * Decodes a sound, sharing the decode with the queues' copies of it that
 * have the same cache key.
 */
export function decodeSound(
  input: Uint8Array | ArrayBuffer,
  cacheKey: string,
): Promise<AudioBuffer> {
  return decode(bytesOf(input), cacheKey);
}

/**
 * Drops a sound's decoded copy, for one that won't come again soon, like an
 * alert's message. Players that have it still play it to the end.
 */
export function forgetDecoded(cacheKey: string) {
  evicted.delete(cacheKey);
  const entry = decoded.get(cacheKey);
  if (!entry) return;
  decoded.delete(cacheKey);
  decodedBytes -= entry.bytes;
}

// Speed and pitch, as rates of the sound's own
const clampRate = (value: number) => Math.max(0.5, Math.min(value, 2));

// Silent places for wait(), by length, shared by every queue. 8 kHz, the
// lowest rate browsers must take, keeps a minute under 2 MB. At most 16
// lengths are kept, then they start over.
const SILENCE_RATE = 8000;
const silences = new Map<number, AudioBuffer>();

function silence(seconds: number): AudioBuffer {
  const length = Math.max(1, Math.round(seconds * SILENCE_RATE));
  let buffer = silences.get(length);
  if (!buffer) {
    if (silences.size >= 16) silences.clear();
    buffer = Tone.getContext().createBuffer(1, length, SILENCE_RATE);
    silences.set(length, buffer);
  }
  return buffer;
}

export class AudioQueue {
  private gainNode: Tone.Gain;
  // Scheduled or playing
  private active: ActiveItem[] = [];
  // The ones in `active` without a player yet, first to start first
  private unbuilt: ActiveItem[] = [];
  // Set while `unbuilt` holds any, for the first one
  private buildTimer?: ReturnType<typeof setTimeout>;
  // Items waiting for their place, while decoding or behind one that is
  private decoding: number = 0;
  // The last item to get its place: each one waits for the one before, so
  // they play in the order they came, however long each takes to decode
  private tail: Promise<unknown> = Promise.resolve();
  // Bumped by drop(), so audio still decoding from before is dropped
  private generation: number = 0;
  private nextPlayTime: number = 0;
  private maxQueueLength: number;
  private gapTime: number;

  private currentFilters = {
    speed: 1.0,
    pitch: 1.0,
    volume: 1.0,
  };

  constructor() {
    this.gainNode = new Tone.Gain(1.0).toDestination();
    this.maxQueueLength = Infinity;
    this.gapTime = 0;
  }

  setFilters(
    filters: Partial<{ speed: number; pitch: number; volume: number }>,
  ) {
    if (filters.volume !== undefined) {
      this.currentFilters.volume = Math.max(0, Math.min(filters.volume, 4.0));
      this.gainNode.gain.rampTo(this.currentFilters.volume, 0.1);
    }

    if (filters.speed !== undefined) {
      this.currentFilters.speed = clampRate(filters.speed);
    }

    if (filters.pitch !== undefined) {
      this.currentFilters.pitch = clampRate(filters.pitch);
    }

    this.active.forEach(({ nodes, ownFilters }) => {
      if (ownFilters || !nodes) return;
      if (filters.speed !== undefined) {
        nodes.player.playbackRate = this.currentFilters.speed;
      }
      if (filters.pitch !== undefined) {
        nodes.player.detune = Math.log2(this.currentFilters.pitch) * 1200;
      }
    });
  }

  public setQueueOptions(options: AudioQueueOptions) {
    this.maxQueueLength = options.maxQueueLength ?? Infinity;
    this.gapTime = options.gapTime ?? 0;
  }

  /**
   * Queues a sound, given as its bytes or as what fetches them: that runs
   * only when the sound under cacheKey isn't decoded yet.
   */
  enqueue(
    input: Uint8Array | ArrayBuffer | (() => Promise<Uint8Array | ArrayBuffer>),
    { cacheKey, ...item }: EnqueueOptions = {},
  ): Promise<boolean> {
    // Before fetching, so a full queue never fetches
    if (this.pending() >= this.maxQueueLength) {
      return Promise.resolve(false);
    }

    // Started at once, so copies that come next share the cache entry, and
    // while earlier items still wait for theirs
    const decoding = decode(
      typeof input === "function"
        ? () => input().then(bytesOf)
        : () => copyOf(input),
      cacheKey,
    );
    // Reported when its turn comes, not as unhandled while it waits
    decoding.catch(() => {});
    return this.place(
      () => decoding,
      item,
      typeof input === "function" ? undefined : input,
    );
  }

  /**
   * Holds a silent place in the queue, like an alert that only shows an
   * image. Speed changes don't stretch it.
   */
  wait(seconds: number, options: EnqueueOptions = {}): Promise<boolean> {
    if (this.pending() >= this.maxQueueLength) {
      return Promise.resolve(false);
    }
    return this.place(() => silence(seconds), {
      ...options,
      speed: 1,
      pitch: 1,
    });
  }

  // Gives the item its place after the items that came before it. Never
  // rejects, so the chain goes on.
  private place(
    audio: () => AudioBuffer | Promise<AudioBuffer>,
    item: EnqueueOptions,
    bytes?: Uint8Array | ArrayBuffer,
  ): Promise<boolean> {
    const generation = this.generation;
    // Held while waiting, so a full queue never decodes
    this.decoding++;
    const placed = this.tail.then(async () => {
      try {
        const buffer = await audio();
        if (generation !== this.generation) return false;
        this.schedule(buffer, item, bytes);
        return true;
      } catch (error) {
        console.error("Failed to decode Tone audio:", error);
        if (generation !== this.generation) return false;
        item.onFailed?.(error);
        if (!item.minDuration) return false;
        this.schedule(silence(item.minDuration), {
          ...item,
          speed: 1,
          pitch: 1,
          start: undefined,
          end: undefined,
        });
        return true;
      } finally {
        // drop() already gave the places back
        if (generation === this.generation) this.decoding--;
      }
    });
    this.tail = placed;
    return placed;
  }

  /** Seconds until the next item would start: what's scheduled before it. */
  behind() {
    return Math.max(0, this.nextPlayTime - Tone.now());
  }

  /** The key that fills most of what's scheduled, none when nothing is. */
  busiest() {
    const seconds = new Map<string, number>();
    for (const { key, length } of this.active) {
      if (key) seconds.set(key, (seconds.get(key) ?? 0) + length);
    }
    const [most] = Array.from(seconds).sort(([, a], [, b]) => b - a);
    return most?.[0];
  }

  /**
   * Changes the volume of every scheduled or playing item with this key.
   */
  setItemGain(key: string, gain: number) {
    this.active.forEach((item) => {
      if (item.key !== key) return;
      item.gain = gain;
      item.nodes?.gainNode.gain.rampTo(gain, 0.05);
    });
  }

  stop() {
    this.drop(() => true);
    this.nextPlayTime = 0;

    // Start over with a fresh output, so later audio never goes through
    // nodes that were torn down above.
    const output = this.gainNode;
    this.gainNode = new Tone.Gain(this.currentFilters.volume).toDestination();
    try {
      output.dispose();
    } catch {}
  }

  /** Drops what hasn't started, and lets what's heard now play to its end. */
  dropWaiting() {
    const heard = Tone.immediate();
    this.drop(({ nodes, startAt }) => !nodes || startAt > heard);
  }

  private drop(isDropped: (item: ActiveItem) => boolean) {
    this.generation++;
    this.decoding = 0;
    // Later items don't wait for the dropped ones
    this.tail = Promise.resolve();
    clearTimeout(this.buildTimer);
    this.buildTimer = undefined;
    this.unbuilt = [];

    const dropped = this.active.filter(isDropped);
    this.active = this.active.filter((item) => !isDropped(item));
    // The next one takes the place of the first one dropped
    this.nextPlayTime = dropped[0]?.startAt ?? this.nextPlayTime;
    for (const { nodes } of dropped) {
      if (!nodes) continue;
      const { player, gainNode, fade } = nodes;
      player.onstop = () => {};
      try {
        player.stop();
      } catch {}
      try {
        player.dispose();
      } catch {}
      try {
        gainNode.dispose();
        fade?.dispose();
      } catch {}
    }
  }

  private pending() {
    return this.active.length + this.decoding;
  }

  // Plays the sound after the ones already scheduled. One that waits keeps
  // its bytes, when it has them, in place of the buffer.
  private schedule(
    buffer: AudioBuffer,
    next: EnqueueOptions,
    bytes?: Uint8Array | ArrayBuffer,
  ) {
    const { gain = 1, key, minDuration = 0 } = next;
    const { onEnded, onScheduled, onFailed } = next;
    const speed = clampRate(next.speed ?? this.currentFilters.speed);
    const pitch = clampRate(next.pitch ?? this.currentFilters.pitch);

    if (this.nextPlayTime < Tone.now()) {
      this.nextPlayTime = Tone.now();
    }

    // A part that isn't in the sound plays it whole.
    const { start, stop: end } = cutPart(
      { start: next.start ?? 0, end: next.end ?? null },
      buffer.duration,
    );
    const heard = (end - start) / speed;
    // shortcut: a place longer than its sound leaves `active` (and calls
    // onEnded) when the sound ends, so the queue length counts it short; the
    // next item still waits for the place. Upgrade if that undercount matters.
    const place = Math.max(heard, minDuration);
    const item: ActiveItem = {
      audio: bytes ?? buffer,
      start,
      end,
      startAt: this.nextPlayTime,
      heard,
      length: place,
      gain,
      key,
      ownFilters:
        next.speed !== undefined || next.pitch !== undefined
          ? { speed, pitch }
          : undefined,
      onEnded,
      onScheduled,
      onFailed,
    };
    if (item.startAt - Tone.now() <= BUILD_AHEAD) {
      this.build(item, buffer);
      this.announce(item);
    } else {
      this.unbuilt.push(item);
    }
    this.active.push(item);
    if (this.buildTimer === undefined) this.buildDue();

    this.nextPlayTime += place + this.gapTime;
  }

  // Builds the waiting items about to start, and comes back for the next.
  private buildDue() {
    this.buildTimer = undefined;
    while (this.unbuilt.length > 0) {
      const [item] = this.unbuilt;
      const now = Tone.now();
      const early = item.startAt - now - BUILD_AHEAD;
      if (early > 0) {
        this.buildTimer = setTimeout(
          () => this.buildDue(),
          Math.max(early, BUILD_CHECK) * 1000,
        );
        return;
      }

      this.unbuilt.shift();
      // The window froze past its whole place: after a long freeze, every
      // sound it missed would play at once
      if (item.startAt + item.length <= now) {
        this.finish(item);
        continue;
      }
      // Started in the past, a late one would lose its beginning
      item.startAt = Math.max(item.startAt, now);
      // Before its player, which can fail: its picture shows then too
      this.announce(item);
      void this.buildWaiting(item);
    }
  }

  // Never rejects. Builds at once when the sound is still decoded.
  private async buildWaiting(item: ActiveItem) {
    try {
      const { audio } = item;
      // Not through the cache: what's played wouldn't leave it
      const buffer =
        "duration" in audio ? audio : await decode(() => copyOf(audio));
      // Stopped while it was decoded
      if (!this.active.includes(item)) return;
      item.startAt = Math.max(item.startAt, Tone.now());
      this.build(item, buffer);
    } catch (error) {
      if (!this.active.includes(item)) return;
      console.error("Failed to build a Tone player:", error);
      item.onFailed?.(error);
      // Its caller was told it had a place, so it waits for the end
      this.finish(item);
    }
  }

  // Tone.now() is ahead of what's heard by the look ahead.
  private announce({ startAt, length, onScheduled }: ActiveItem) {
    onScheduled?.(startAt - Tone.immediate(), length);
  }

  private finish(item: ActiveItem) {
    this.active = this.active.filter((other) => other !== item);
    item.onEnded?.();
  }

  private build(item: ActiveItem, buffer: AudioBuffer) {
    const { start, end, startAt, heard } = item;
    const { speed, pitch } = item.ownFilters ?? this.currentFilters;

    // Players only read the buffer, which the sound's copies share.
    const player = new Tone.GrainPlayer({
      url: buffer,
      playbackRate: speed,
      detune: Math.log2(pitch) * 1200,
      grainSize: 0.1,
      overlap: 0.05,
    });
    // GrainPlayer reads the offset in played seconds too: it starts at the
    // offset times the speed
    const offset = start / speed;

    const gainNode = new Tone.Gain(item.gain).connect(this.gainNode);
    // Its own node, so setItemGain's ramps can't cancel the fade
    const fade =
      end < buffer.duration ? new Tone.Gain(1).connect(gainNode) : undefined;
    player.connect(fade ?? gainNode);
    if (fade) {
      const stopAt = startAt + heard;
      fade.gain.setValueAtTime(1, Math.max(startAt, stopAt - CUT_FADE));
      fade.gain.linearRampToValueAtTime(0, stopAt);
      player.start(startAt, offset, heard);
    } else {
      player.start(startAt, offset);
    }
    item.nodes = { player, gainNode, fade };

    player.onstop = () => {
      this.finish(item);
      // Tone emits stop up to its look ahead before the sound is heard ending
      setTimeout(
        () => {
          player.dispose();
          gainNode.dispose();
          fade?.dispose();
        },
        (Tone.getContext().lookAhead + CUT_FADE) * 1000,
      );
    };
  }
}
