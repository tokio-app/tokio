import { AlertMedia } from "@/common/schemas";
import { APP_EVENTS, APP_EVENTS_RESPONSE } from "@/common/types";
import { mediaKind } from "@/common/util";
import { AudioQueue, EnqueueOptions } from "./audio";

// Seconds a video's place lasts past it: it loads and seeks to its cut only
// once its turn comes, and the next alert would cut its end off
const VIDEO_START = 0.5;

type QueuedAlert = {
  // The alert, whose overlay shows its media at the media's volume
  id: string;
  // A message's audio
  data?: Uint8Array;
  // A library sound's file, fetched only when it isn't decoded yet. Without
  // it or data, the alert only shows media.
  key?: string;
  media?: AlertMedia;
  test?: boolean;
};

/**
 * Asks main for a library sound's bytes, rejecting when it can't read them.
 */
export function soundData(file: string): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const off = window.api.on(APP_EVENTS_RESPONSE.SOUND_DATA, (res) => {
      if (!res || res.file !== file) return;
      off();
      if (res.success && res.data) resolve(res.data);
      else reject(new Error(res.error?.message ?? `Unable to read ${file}.`));
    });
    window.api.emit(APP_EVENTS.GET_SOUND_DATA, { file });
  });
}

/**
 * Queues an alert's sound, or a silent place when it only shows media. Its
 * media goes to main shortly before its turn, and main shows it on the
 * alert's overlay when that comes, with a sound that can't play too.
 */
export function queueAlert(
  queue: AudioQueue,
  { id, data, key, media, test }: QueuedAlert,
  options: EnqueueOptions = {},
): Promise<boolean> {
  const sound = data ?? (key ? () => soundData(key) : undefined);
  const heard: EnqueueOptions = {
    ...options,
    onFailed: () =>
      window.api.emit(APP_EVENTS.ALERT_PROBLEM, { problem: "sound", id }),
  };
  if (!media) {
    return sound ? queue.enqueue(sound, heard) : Promise.resolve(false);
  }

  const extra = mediaKind(media.file) === "video" ? VIDEO_START : 0;
  const place = media.duration + extra;
  const item: EnqueueOptions = {
    ...heard,
    minDuration: place,
    onScheduled: (delay, duration) => {
      options.onScheduled?.(delay, duration);
      window.api.emit(APP_EVENTS.SHOW_ALERT_MEDIA, {
        id,
        file: media.file,
        delay,
        duration: duration - extra,
        volume: media.volume,
        start: media.start,
        end: media.end,
        test,
      });
    },
  };
  return sound ? queue.enqueue(sound, item) : queue.wait(place, item);
}
