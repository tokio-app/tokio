import { MusicInfo, SongInfo, TOKIO_EVENTS } from "@/common/types";
import { cleanText } from "@/helper/chat";
import { TokioEmitter } from "../../shared/emitter";

type PlayAction = () => void | Promise<void>;

// Requests are compared like chat keywords
const requestKey = (text: string) => cleanText(text, { asciiOnly: true });

interface QueueItem {
  id: string;
  song: SongInfo;
  action: PlayAction;
  startTimeMs?: number;
  // Who asked for it (SongRequest's by)
  by?: string;
}

interface QueueHooks {
  // A song failed to start.
  onError?: (error: unknown) => void;
  // A song started, with the songs as they are then.
  onStart?: (songs: MusicInfo[]) => void;
  // The ms the player still has to play of a song: 0 once another song
  // plays, null when it can't tell, like while the song is paused.
  remaining?: (song: SongInfo) => Promise<number | null>;
}

// The player is asked what's left this long before a song's listed end,
// which is rounded, and late after an ad.
const END_CHECK_MS = 5000;
// The next song starts this early, so a song's last moment, often silent,
// covers part of the time the player takes to switch.
const START_LEAD_MS = 300;
// Until then the player is asked this often whether it moved on to another
// song, so a request doesn't wait out the whole listed length.
const MOVED_CHECK_MS = 60_000;
// Taken as the length of a song whose length didn't parse, so the player is
// first asked once it has loaded the song.
// shortcut: when the player can't tell either, such a song plays 15 s, or
// 10 s when it reports no length; parse more formats if songs get cut.
const UNKNOWN_LENGTH_MS = 3 * END_CHECK_MS;

const delayWithAbort = (ms: number, signal?: AbortSignal) => {
  return new Promise<void>((resolve) => {
    if (signal?.aborted) return resolve();

    const timeoutId = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);

    const onAbort = () => {
      clearTimeout(timeoutId);
      resolve();
    };

    signal?.addEventListener("abort", onAbort, { once: true });
  });
};

export class MusicQueue extends TokioEmitter {
  private _queue: QueueItem[];
  private _currentIndex: number;
  private _isPlaying: boolean;
  private _abortController: AbortController | null;
  private _maxSize: number;
  private _hooks: QueueHooks;

  constructor(hooks: QueueHooks = {}) {
    super();
    this._queue = [];
    this._currentIndex = 0;
    this._isPlaying = false;
    this._abortController = null;
    this._maxSize = Infinity;
    this._hooks = hooks;
  }

  /**
   * Configures the maximum size of the queue dynamically.
   * If the queue is already larger than the new size, it will immediately trim it.
   */
  public setMaxSize(size: number) {
    this._maxSize = Math.max(1, size); // Ensure size is at least 1
    const length = this._queue.length;
    this._trimQueue();
    if (this._queue.length < length) {
      this.emit(TOKIO_EVENTS.MUSIC_CHANGE, this.getSongs());
    }
  }

  /**
   * Enforces the maximum queue size by removing history first.
   * If there is no history, it removes from the end of the queue.
   */
  private _trimQueue() {
    while (this._queue.length > this._maxSize) {
      if (this._currentIndex > 0) {
        this._queue.shift();
        this._currentIndex--;
      } else {
        this._queue.pop();
      }
    }
  }

  public enqueue(id: string, song: SongInfo, action: PlayAction, by?: string) {
    this._queue.push({ id, song, action, by });
    this._trimQueue();
    this.play();
  }

  // The song the player is playing. Its action plays it when the queue
  // comes back to it.
  public addCurrentlyPlaying(
    id: string,
    song: SongInfo,
    currentTimeMs: number,
    action: PlayAction,
  ) {
    // It would take the only place, and the request would be trimmed away
    if (this._maxSize <= 1) return;
    this._queue.push({ id, song, action, startTimeMs: currentTimeMs });
    this._trimQueue();
    this.play();
  }

  public play() {
    // The loop emits when it starts a song.
    if (!this._isPlaying && this._currentIndex < this._queue.length) {
      this.processQueue();
    } else {
      this.emit(TOKIO_EVENTS.MUSIC_CHANGE, this.getSongs());
    }
  }

  public pause() {
    this._isPlaying = false;
    this._abortController?.abort();
  }

  public clear() {
    this.pause();
    // It runs on every chat while music is off, so only a change is sent
    const had = this._queue.length > 0;
    this._queue = [];
    this._currentIndex = 0;
    if (had) this.emit(TOKIO_EVENTS.MUSIC_CHANGE, this.getSongs());
  }

  // Removes every request for the song that's still waiting, by its request
  // or its title, whatever its case, spaces and accents. Songs that played
  // or are playing stay, and with `by` so do other viewers' requests. False
  // when none was.
  public revoke(id: string, by?: string): boolean {
    const key = requestKey(id);
    if (!key) return false;
    const kept = this._queue.filter(
      (item, index) =>
        index <= this._currentIndex ||
        (by !== undefined && by !== item.by) ||
        (requestKey(item.id) !== key && requestKey(item.song.title) !== key),
    );
    if (kept.length === this._queue.length) return false;

    this._queue = kept;
    this.emit(TOKIO_EVENTS.MUSIC_CHANGE, this.getSongs());
    return true;
  }

  // The track is playing or waiting
  public has(track: string) {
    return this._queue.some(
      (item, index) => index >= this._currentIndex && item.song.track === track,
    );
  }

  // Every place holds a song still to play, so a new one would be dropped
  public full() {
    return this._queue.length - this._currentIndex >= this._maxSize;
  }

  // The song playing, with who asked for it
  public playing(): QueueItem | undefined {
    return this._queue[this._currentIndex];
  }

  // One of the viewer's requests is waiting
  public waits(by: string) {
    return this._queue.some(
      (item, index) => index > this._currentIndex && item.by === by,
    );
  }

  // A request waits after the song playing
  public hasNext() {
    return this._currentIndex < this._queue.length - 1;
  }

  // A song played before the one playing
  public hasPrevious() {
    return this._currentIndex > 0;
  }

  // Skips `from` only while it still plays, so a Next that waited skips
  // nothing once another song started
  public async triggerNext(from = this.playing()) {
    if (this.playing() !== from || !this.hasNext()) return;
    await this.endCurrent(from);
  }

  // Ends `from` while it still plays, the last song too, so a song the
  // player skipped leaves the queue at once instead of within MOVED_CHECK_MS
  public async endCurrent(from = this.playing()) {
    if (!from || this.playing() !== from) return;
    this.pause();
    this._currentIndex++;

    await Promise.resolve();
    // Plays a request that came meanwhile, else sends the change
    this.play();
  }

  public async triggerPrevious() {
    if (this.hasPrevious()) {
      this.pause();
      this._currentIndex--;

      await Promise.resolve();
      this.play();
    }
  }

  // Playing, or stopped at a song the player couldn't start
  public getQueueState() {
    return {
      isPlaying: this._isPlaying || this._currentIndex < this._queue.length,
    };
  }

  public getSongs(): MusicInfo[] {
    return this._queue.map((m, i) => ({
      title: m.song.title,
      thumbnail: m.song.thumbnail,
      playing: this._currentIndex === i,
      played: this._currentIndex > i,
    }));
  }

  private async processQueue() {
    this._isPlaying = true;
    // A loop stopped while awaiting can wake up after a new one started.
    const controller = (this._abortController = new AbortController());
    const active = () => !controller.signal.aborted;
    let failures = 0;

    while (this._currentIndex < this._queue.length && active()) {
      const item = this._queue[this._currentIndex];

      this.emit(TOKIO_EVENTS.MUSIC_CHANGE, this.getSongs());

      // A song that fails to start is skipped right away. Two in a row mean
      // the player is gone: the loop goes back to the first and stops there,
      // so a new request tries both again and no song is lost.
      let waitTime = 0;
      try {
        // Playing the player's own song again would restart it
        if (item.startTimeMs === undefined) {
          await item.action();
          // Not for a song skipped while it loaded
          if (active()) this._hooks.onStart?.(this.getSongs());
        }
        failures = 0;
        waitTime =
          item.startTimeMs !== undefined
            ? Math.max(0, item.song.duration - item.startTimeMs)
            : item.song.duration;
        if (item.song.duration <= 0) waitTime = UNKNOWN_LENGTH_MS;
      } catch (error) {
        // Not for a song skipped while it loaded
        if (active()) this._hooks.onError?.(error);
        if (++failures === 2 && active()) {
          // The first is gone when the queue was full: stop at the second
          this._currentIndex = Math.max(0, this._currentIndex - 1);
          this.emit(TOKIO_EVENTS.MUSIC_CHANGE, this.getSongs());
          break;
        }
      }

      item.startTimeMs = undefined;

      if (active() && waitTime > 0) {
        await this._waitForEnd(item.song, waitTime, controller.signal);
      }

      if (!active()) break;

      this._currentIndex++;
    }

    if (this._abortController === controller) this._isPlaying = false;
    // The last song ended: overlays see none playing. A stopped loop's caller
    // sends its own change.
    if (active() && this._currentIndex >= this._queue.length) {
      this.emit(TOKIO_EVENTS.MUSIC_CHANGE, this.getSongs());
    }
  }

  // Until the song ends, by what the player says is left near its listed
  // end, and by the listed time when the player can't tell.
  private async _waitForEnd(
    song: SongInfo,
    waitTime: number,
    signal: AbortSignal,
  ) {
    const listedEnd = performance.now() + waitTime;
    const { remaining } = this._hooks;
    if (!remaining) return delayWithAbort(waitTime, signal);

    // Waits ms, or less once the player moved on, like after its Next
    const wait = async (ms: number) => {
      let left = ms;
      do {
        const step = Math.min(left, MOVED_CHECK_MS);
        await delayWithAbort(step, signal);
        left -= step;
        if (left > 0 && (await remaining(song).catch(() => null)) === 0) {
          return;
        }
      } while (left > 0 && !signal.aborted);
    };

    await wait(Math.max(0, waitTime - END_CHECK_MS));
    while (!signal.aborted) {
      const left = await remaining(song).catch(() => null);
      if (left === null) {
        // shortcut: a song paused past its listed end is cut, which also
        // restarts music after YouTube's "Continue watching?"; wait out
        // pauses if streamers ask
        await delayWithAbort(
          Math.max(0, listedEnd - performance.now()),
          signal,
        );
        return;
      }
      // Still far from the end, like after an ad: asked again near it
      if (left > END_CHECK_MS) {
        await wait(left - END_CHECK_MS);
        continue;
      }
      // One timer from here: asked again this close to the end, a slow
      // player like Spotify's API would answer after it
      if (left > START_LEAD_MS) {
        await delayWithAbort(left - START_LEAD_MS, signal);
      }
      return;
    }
  }
}
