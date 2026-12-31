import {
  Alert,
  AlertMedia,
  AlertSound,
  AlertTts,
  MediaFile,
  Profile,
  Trigger,
} from "@/common/schemas";
import {
  APP_EVENTS,
  APP_EVENTS_RESPONSE,
  AlertMediaShow,
  AppEvents,
  AppEventsMap,
  AppEventsResponseMap,
  MyInstantsSound,
  TOKIO_EVENTS,
  TokioEventMap,
} from "@/common/types";
import {
  alertMediaPath,
  AUDIO_EXTENSIONS,
  formatAlertMessage,
  formatError,
  isWebPageURL,
  MEDIA_EXTENSIONS,
  mediaKind,
  messageValues,
  TaskQueue,
  triggersOf,
} from "@/common/util";
import { isBlank } from "@/helper/chat";
import { writeFileAtomic } from "@/helper/fs";
import { hash, importFile, isSaved, saveLibraryFile } from "@/helper/library";
import { GiftStreaks } from "@/helper/streaks";
import { isBlocked } from "@/helper/permissions";
import { eventUser, matchesTrigger, streakOf } from "@/helper/triggers";
import Logger from "@/logger";
import type { ServerService } from "@/services/server";
import type { TTSService } from "@/services/tts";
import { access, readFile, unlink } from "node:fs/promises";
import { basename, join } from "node:path";
import { Service, type ServiceResult } from "../shared";

export interface MyInstantsPage {
  sounds: MyInstantsSound[];
  hasNextPage: boolean;
}

export type AlertAudio = AppEventsResponseMap[APP_EVENTS_RESPONSE.ALERT_AUDIO];

// What TTS alerts speak with, the TTS service.
type Speaker = Pick<TTSService, "prepareText" | "generateBuffer">;

// Sends alert media to the overlays connected with the alert's id.
type Server = Pick<ServerService, "sendToClient">;

// Media is streamed from disk to the overlays, never kept in memory.
export const MEDIA_MAX_BYTES = 50 * 1024 * 1024;

// What the alert overlay page (services/server/alert.html) reads
const SHOW_MEDIA = "tokio:alert:media";
const CLEAR_MEDIA = "tokio:alert:clear";

// Node fires timeouts longer than 2^31 ms at once.
const MAX_SECONDS = 24 * 60 * 60;

const clamp = (value: number, max: number) => Math.min(Math.max(value, 0), max);

/**
 * What an alert's overlay page shows for an image or video, or null when it
 * can't be shown: a file outside the media folder, one that's neither an
 * image nor a video, or a number that isn't one. Overlay Studio's Test shows
 * an embedded alert's with it too.
 */
export function mediaShow({
  file,
  duration,
  volume,
  start,
  end,
}: Pick<
  AlertMedia,
  "file" | "duration" | "volume" | "start" | "end"
>): AlertMediaShow | null {
  const kind = mediaKind(file);
  if (
    basename(file) !== file ||
    !kind ||
    ![duration, volume, start, end ?? 0].every(Number.isFinite)
  ) {
    return null;
  }
  return {
    src: alertMediaPath(file),
    kind,
    duration: clamp(duration, MAX_SECONDS),
    volume: clamp(volume, 100),
    start: clamp(start, MAX_SECONDS),
    end: end === null ? null : clamp(end, MAX_SECONDS),
  };
}

// Why a link's file wasn't added, for the user's message
export type MediaRefusal = "link" | "download" | "format" | "size";

class MediaRefused extends Error {
  public readonly reason: MediaRefusal;

  constructor(reason: MediaRefusal, message: string) {
    super(message);
    this.reason = reason;
  }
}

// ISO media brands that aren't video: AVIF and HEIF images, M4A and M4B audio
const NOT_VIDEO_BRANDS = new Set([
  "avif",
  "avis",
  "heic",
  "heix",
  "hevc",
  "mif1",
  "msf1",
  "M4A ",
  "M4B ",
]);

/**
 * The library's extension for an image or video, read from its first bytes:
 * a link's extension or content type can say anything. Anything else (HTML,
 * SVG, scripts, AVIF or HEIC photos, M4A audio) is undefined.
 */
function sniffMedia(data: Uint8Array) {
  // latin1 keeps each byte as one character
  const head = Buffer.from(data.subarray(0, 16)).toString("latin1");
  if (head.startsWith("\x89PNG\r\n\x1a\n")) return "png";
  if (head.startsWith("\xff\xd8\xff")) return "jpg";
  if (head.startsWith("GIF87a") || head.startsWith("GIF89a")) return "gif";
  if (head.startsWith("RIFF") && head.slice(8, 12) === "WEBP") return "webp";
  if (head.slice(4, 8) === "ftyp") {
    // Saved as .mp4, they'd show nothing
    return NOT_VIDEO_BRANDS.has(head.slice(8, 12)) ? undefined : "mp4";
  }
  // EBML, which Matroska shares: Chromium plays what it can of either
  if (head.startsWith("\x1a\x45\xdf\xa3")) return "webm";
  return undefined;
}

// How an HEVC track is named in an MP4, then the six zero bytes every
// track's entry has, so nothing else in the file passes for one
const HEVC = ["hvc1", "hev1"].map((name) =>
  Buffer.concat([Buffer.from(name), Buffer.alloc(6)]),
);

// A link's file name without its extension, else its host
function linkName(link: URL) {
  const last = link.pathname.split("/").pop() ?? "";
  let name = last;
  try {
    name = decodeURIComponent(last);
  } catch {
    // A stray % keeps the name as typed
  }
  return name.replace(/\.[^.]*$/, "").trim() || link.hostname;
}

// A link a web page could load: http or https, no user or password
function mediaLink(url: string) {
  if (!isWebPageURL(url.trim())) {
    // Not the link itself: one can carry a key
    throw new MediaRefused("link", "Not an http or https link.");
  }
  return new URL(url.trim());
}

// Bytes of sounds kept in memory. Bigger sounds are refused, and ones saved
// before that are read from disk.
export const CACHE_MAX_BYTES = 32 * 1024 * 1024;
export const CACHE_MAX_FILE_BYTES = 8 * 1024 * 1024;

const classes = (tag: string) =>
  /\bclass="([^"]*)"/i.exec(tag)?.[1].split(/\s+/) ?? [];

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
};

// The entities MyInstants' pages use; &#39; and &#x27; are numeric.
const decodeEntities = (text: string) =>
  text.replace(
    /&(?:#(\d+)|#x([0-9a-f]+)|(amp|lt|gt|quot));/gi,
    (entity, dec?: string, hex?: string, name?: string) => {
      if (name) return ENTITIES[name.toLowerCase()];
      const code = dec ? Number(dec) : parseInt(hex!, 16);
      return code <= 0x10ffff ? String.fromCodePoint(code) : entity;
    },
  );

/**
 * The HTML of each `#instants_container > div.instants.result-page > .instant`,
 * so the trending sounds after the result list stay out. Only div tags are
 * counted, which is all the list nests.
 */
function resultInstants(html: string): string[] {
  const id = html.indexOf('id="instants_container"');
  if (id === -1) return [];
  const page = html.slice(html.lastIndexOf("<", id));
  const blocks: string[] = [];
  let depth = 0;
  // The depth inside the result list, 0 before it
  let list = 0;
  let from = -1;
  for (const tag of page.matchAll(/<(\/?)div\b[^>]*>/gi)) {
    if (tag[1]) {
      depth--;
      if (from !== -1 && depth === list) {
        blocks.push(page.slice(from, tag.index));
        from = -1;
      } else if (depth < Math.max(list, 1)) break;
      continue;
    }
    depth++;
    const names = classes(tag[0]);
    if (!list && depth === 2) {
      if (names.includes("instants") && names.includes("result-page")) {
        list = depth;
      }
    } else if (list && depth === list + 1) {
      if (names.includes("instant")) from = tag.index;
    }
  }
  return blocks;
}

export class AlertsService extends Service {
  private readonly BASE_URL = "https://www.myinstants.com";
  private readonly MAX_PER_PAGE = 36;
  // A slow MyInstants would otherwise keep the picker loading for minutes
  private readonly REQUEST_TIMEOUT_MS = 15_000;
  // A 50 MB video on a slow connection
  private readonly MEDIA_TIMEOUT_MS = 120_000;
  private _soundsFolder = "";
  private _mediaFolder = "";
  private _server: Server | null = null;
  // Media waiting for its turn, see showMedia, with its alert
  private _shows = new Map<NodeJS.Timeout, { id: string; test: boolean }>();
  // Alerts whose overlay showed media since the last clear
  private _shown = new Set<string>();
  private _onMedia?: (alertId: string, media: AlertMediaShow) => void;
  private _onUnseen?: (alertId: string, test: boolean) => void;
  // Keyed by sound file name, in least recently used order
  private _cache = new Map<string, Uint8Array>();
  private _cacheBytes = 0;
  // Reads in flight by file name, shared by the events that need the sound
  private _reading = new Map<string, Promise<Uint8Array>>();
  private _speaker: Speaker | null = null;
  // Alert messages waiting for the voice engine, see _queueSpeech
  private _speech = new Map<string, TaskQueue>();
  // Bumped by clear, so a sound checked after it is dropped
  private _run = 0;
  // Each viewer's streak of a gift, see GiftStreaks
  private _streaks = new GiftStreaks();

  public setSoundsFolder(folder: string): void {
    this._soundsFolder = folder;
  }

  public setMediaFolder(folder: string): void {
    this._mediaFolder = folder;
  }

  public setSpeaker(speaker: Speaker): void {
    this._speaker = speaker;
  }

  public setServer(server: Server): void {
    this._server = server;
  }

  // One listener, init.ts: Overlay Studio's embeds of the alert come in
  // with its media
  public onMediaShow(
    listener: (alertId: string, media: AlertMediaShow) => void,
  ): void {
    this._onMedia = listener;
  }

  // One listener, init.ts, which warns: no page got an alert's media, from
  // the LIVE or a Test
  public onMediaUnseen(
    listener: (alertId: string, test: boolean) => void,
  ): void {
    this._onUnseen = listener;
  }

  /**
   * Gets trending/latest sounds from the homepage.
   */
  public async getTrending(
    page: number = 1,
  ): Promise<ServiceResult<MyInstantsPage>> {
    const url = new URL(this.BASE_URL);
    if (page > 1) url.searchParams.append("page", page.toString());
    return this._fetchPage(url, page);
  }

  /**
   * Searches MyInstants for sounds matching the query.
   */
  public async search(
    query: string,
    page: number = 1,
  ): Promise<ServiceResult<MyInstantsPage>> {
    const url = new URL(`${this.BASE_URL}/search/`);
    url.searchParams.append("name", query);
    url.searchParams.append("page", page.toString());
    return this._fetchPage(url, page);
  }

  /**
   * Gets a MyInstants sound without saving it, e.g. for previews.
   * Uses memory or the downloaded file before going to the network.
   */
  public async fetchSound(url: string): Promise<ServiceResult<Uint8Array>> {
    try {
      if (!this._isMyInstantsUrl(url)) {
        throw new Error(`Refusing to fetch non MyInstants url: ${url}`);
      }

      const file = this._fileForUrl(url);
      const local = await this.readSound(file, false);
      if (local.success) return local;

      const data = new Uint8Array(
        await this._download(url, this.REQUEST_TIMEOUT_MS, (bytes) =>
          this._checkSize(bytes),
        ),
      );
      this._remember(file, data);
      return { success: true, data };
    } catch (error) {
      return this._fail("Unable to fetch sound", error);
    }
  }

  /**
   * Downloads a MyInstants sound into the sounds folder.
   * A sound is only written once, however many alerts use it.
   */
  public async downloadSound(
    url: string,
    name: string,
  ): Promise<ServiceResult<AlertSound>> {
    const file = this._fileForUrl(url);
    if (await isSaved(join(this._soundsFolder, file))) {
      return { success: true, data: { name, file } };
    }

    const res = await this.fetchSound(url);
    if (!res.success || !res.data) return { success: false, error: res.error };

    try {
      await this._save(file, res.data);
      return { success: true, data: { name, file } };
    } catch (error) {
      return this._fail("Unable to save sound", error);
    }
  }

  /**
   * Copies a local audio file into the sounds folder.
   */
  public async importSound(
    srcPath: string,
  ): Promise<ServiceResult<AlertSound>> {
    try {
      const { data, entry } = await importFile(
        srcPath,
        this._soundsFolder,
        AUDIO_EXTENSIONS,
        CACHE_MAX_FILE_BYTES,
      );
      this._remember(entry.file, data);
      return { success: true, data: entry };
    } catch (error) {
      return this._fail("Unable to import sound", error);
    }
  }

  /**
   * Copies a local image or video into the media folder.
   */
  public async importMedia(srcPath: string): Promise<ServiceResult<MediaFile>> {
    try {
      const { entry } = await importFile(
        srcPath,
        this._mediaFolder,
        MEDIA_EXTENSIONS,
        MEDIA_MAX_BYTES,
      );
      return { success: true, data: entry };
    } catch (error) {
      return this._fail("Unable to import media", error);
    }
  }

  /**
   * Downloads an image or video from a link into the media folder, checked by
   * its bytes, never run. `refused` says why one wasn't added.
   */
  public async downloadMedia(
    url: string,
  ): Promise<ServiceResult<MediaFile> & { refused?: MediaRefusal }> {
    let fetched;
    try {
      fetched = await this._fetchMedia(url);
    } catch (error) {
      const refused = error instanceof MediaRefused ? error.reason : "download";
      return { ...this._fail("Unable to download media", error), refused };
    }
    try {
      const { data, ext, name } = fetched;
      const file = await saveLibraryFile(this._mediaFolder, data, ext);
      return { success: true, data: { name, file } };
    } catch (error) {
      return this._fail("Unable to save media", error);
    }
  }

  /**
   * The ones of the media library's files that are HEVC (H.265) videos, as
   * phones record: a streaming app's browser can play only their sound, with
   * no error, while Tokio's shows them.
   */
  public async hevcOf(files: MediaFile[]): Promise<MediaFile[]> {
    const found: MediaFile[] = [];
    // One at a time: each is held whole, up to MEDIA_MAX_BYTES
    for (const media of files) {
      if (!media.file.endsWith(".mp4")) continue;
      const path = join(this._mediaFolder, basename(media.file));
      const data = await readFile(path).catch(() => null);
      if (data && HEVC.some((entry) => data.includes(entry))) found.push(media);
    }
    return found;
  }

  public async deleteMedia(file: string): Promise<ServiceResult<void>> {
    try {
      await unlink(join(this._mediaFolder, basename(file)));
      return { success: true };
    } catch (error) {
      return this._fail("Unable to delete media", error);
    }
  }

  public async deleteSound(file: string): Promise<ServiceResult<void>> {
    const name = basename(file);
    this._forget(name);
    this._reading.delete(name);
    try {
      await unlink(join(this._soundsFolder, name));
      return { success: true };
    } catch (error) {
      return this._fail("Unable to delete sound", error);
    }
  }

  public async readSound(
    file: string,
    logMissing: boolean = true,
  ): Promise<ServiceResult<Uint8Array>> {
    // basename keeps a stored value from pointing outside the sounds folder
    const name = basename(file);
    const cached = this._cache.get(name);
    if (cached) {
      this._remember(name, cached);
      return { success: true, data: cached };
    }

    try {
      return { success: true, data: await this._read(name) };
    } catch (error) {
      if (!logMissing) return { success: false, error: formatError(error) };
      return this._fail("Unable to read sound", error);
    }
  }

  /**
   * Speaks a TTS alert's message, filled with the live event's values. The
   * TTS settings' banned words and replacements apply: skipped is set when
   * there's nothing to say. `live` (Overlay Studio's messages) speaks as a
   * live alert does: not logged here, and failed at once by a paused engine.
   */
  public async speak(
    tts: AlertTts,
    payload: TokioEventMap[AppEvents],
    settings: Profile["tts"],
    { live = false }: { live?: boolean } = {},
  ): Promise<ServiceResult<Uint8Array> & { skipped?: boolean }> {
    const text = this._message(tts, payload, settings);
    if (!text) return { success: false, skipped: true };
    return this._generate(tts, text, !live);
  }

  /**
   * Shows an alert's media on the alert's overlay in `delay` seconds, when its
   * turn in the window's queue comes. The window times the queue, main sends,
   * so clear() can drop the media still waiting.
   */
  public showMedia({
    id,
    file,
    delay,
    duration,
    volume,
    start,
    end,
    test = false,
  }: AppEventsMap[APP_EVENTS.SHOW_ALERT_MEDIA]) {
    const data = mediaShow({ file, duration, volume, start, end });
    if (!data || !Number.isFinite(delay)) {
      Logger.warn(
        `<Alerts> Refused to show "${file}" on the overlay of alert ${id}.`,
        this._logFile,
      );
      return;
    }

    const timer = setTimeout(
      () => {
        this._shows.delete(timer);
        const sent = this._server?.sendToClient(id, {
          type: SHOW_MEDIA,
          data,
        });
        if (sent) this._shown.add(id);
        else this._onUnseen?.(id, test);
        this._onMedia?.(id, data);
      },
      clamp(delay, MAX_SECONDS) * 1000,
    );
    this._shows.set(timer, { id, test });
  }

  /** Hides an alert's media, and a Test's still to come, as it's stopped. */
  public hideMedia(id: string) {
    this._unshow(id, true);
    if (!this._shown.delete(id)) return;
    this._server?.sendToClient(id, { type: CLEAR_MEDIA });
  }

  // Drops an alert's media waiting for its turn, a Test's or the LIVE's
  private _unshow(id: string, test: boolean) {
    for (const [timer, show] of this._shows) {
      if (show.id !== id || show.test !== test) continue;
      clearTimeout(timer);
      this._shows.delete(timer);
    }
  }

  /**
   * Stops the alert messages waiting to be spoken, drops the one being made,
   * the sounds being read and the media waiting for its turn, hides the media
   * on the overlays and forgets the gift streaks, as their ends may be missed.
   * A pause, or Home's Alerts switch turned off, keeps the streaks, which
   * skip goes on counting.
   */
  public clear({ streaks = true }: { streaks?: boolean } = {}) {
    this._run++;
    for (const speech of this._speech.values()) speech.stop();
    this._speech.clear();
    if (streaks) this._streaks.clear();
    for (const timer of this._shows.keys()) clearTimeout(timer);
    this._shows.clear();
    for (const id of this._shown) {
      this._server?.sendToClient(id, { type: CLEAR_MEDIA });
    }
    this._shown.clear();
  }

  /**
   * Drops what the LIVE left waiting for an alert with a queue of its own,
   * as it's turned off or deleted: its messages, the one being made too, and
   * its media still to come. What it shows now stays for its time.
   */
  public drop(id: string) {
    const channel = `alerts:${id}`;
    this._speech.get(channel)?.stop();
    this._speech.delete(channel);
    this._unshow(id, false);
  }

  // Counts a live event that a pause or the Alerts switch holds back, so
  // the gifts of a streak sent meanwhile don't play once alerts are back
  public skip<K extends AppEvents>(type: K, payload: TokioEventMap[K]) {
    streakOf(this._streaks, type, payload);
  }

  /**
   * Plays every enabled alert that matches the live event.
   */
  public async handle<K extends AppEvents>(
    type: K,
    payload: TokioEventMap[K],
    profile: Pick<Profile, "alerts" | "tts">,
    send: (audio: AlertAudio) => void,
    // Called for an alert whose sound can't be read or spoken
    onError?: (alert: Alert, error: string | undefined, row: Trigger) => void,
  ) {
    const settings = profile.alerts;
    const run = this._run;
    const at = Date.now();
    // Once per event, whichever alerts it plays
    const {
      added,
      total,
      values: speech,
    } = streakOf(this._streaks, type, payload);
    for (const alert of settings.items) {
      if (!alert.enabled || (!alert.sound && !alert.tts && !alert.media)) {
        continue;
      }
      // The first row that takes the event decides the repeat
      const row = triggersOf(alert).find((trigger) =>
        matchesTrigger(trigger, type, payload, added, total),
      );
      if (!row) continue;

      // An alert on every gift plays once for each, as many as the queue takes
      const times =
        row.type === TOKIO_EVENTS.GIFT && row.every_gift
          ? Math.min(added, settings.queue_length)
          : 1;
      // Each on its own, so a gift's streak holds up only its own alert, or
      // its group's, which take turns
      const queue = alert.group ? `group:${alert.group}` : alert.id;
      const channel = settings.simultaneous ? `alerts:${queue}` : "alerts";
      const { tts, sound, media } = alert;
      // A viewer on the TTS block list loses only the message
      const speak =
        tts && !isBlocked(profile.tts.permissions, eventUser(payload))
          ? tts
          : null;
      // Sent once, and the window queues its copies
      const play = (
        data?: Uint8Array,
        key?: string,
        cut?: Pick<AlertAudio, "start" | "end">,
      ) =>
        send({
          data,
          volume: alert.volume,
          channel,
          maxQueueLength: settings.queue_length,
          at,
          id: alert.id,
          key,
          filters: speak
            ? { speed: speak.speed, pitch: speak.pitch }
            : undefined,
          media: media ?? undefined,
          repeat: times,
          ...cut,
        });

      // Media alone still takes its turn in the window's queue. It doesn't
      // go with a sound or a voice that can't play.
      const showAlone = () => {
        if (media) play();
      };

      // A message is spoken instead of the sound.
      if (speak) {
        this._queueSpeech(speak, speech, profile, channel, play, (error) => {
          if (error !== undefined) onError?.(alert, error, row);
          showAlone();
        });
        continue;
      }
      if (!sound) {
        showAlone();
        continue;
      }

      // The caller reports it, once per notice
      const missing = await this._missing(sound.file);
      // Cleared while it was checked
      if (run !== this._run) return;
      if (missing) {
        onError?.(alert, missing, row);
        showAlone();
        continue;
      }
      // By key: the window asks for the bytes only when it hasn't decoded them
      play(undefined, basename(sound.file), {
        start: sound.start,
        end: sound.end ?? undefined,
      });
    }
  }

  // Why a library sound can't be played, if it can't
  private async _missing(file: string): Promise<string | undefined> {
    // basename keeps a stored value from pointing outside the sounds folder
    const name = basename(file);
    if (this._cache.has(name)) return undefined;
    try {
      await access(join(this._soundsFolder, name));
      return undefined;
    } catch (error) {
      return formatError(error);
    }
  }

  /**
   * Like chat TTS: the messages of one of the window's queues are made one at
   * a time, with the TTS cooldown between them. Past the alerts' own queue
   * length they're dropped, as the window drops the other alerts. onUnspoken
   * gets one with nothing to say, and one that failed with its error, never
   * one the TTS settings block.
   */
  private _queueSpeech(
    tts: AlertTts,
    payload: TokioEventMap[AppEvents],
    { tts: settings, alerts }: Pick<Profile, "alerts" | "tts">,
    channel: string,
    play: (data: Uint8Array, key: string) => void,
    onUnspoken: (error?: string) => void,
  ) {
    const queue = this._speech.get(channel) ?? new TaskQueue();
    this._speech.set(channel, queue);
    queue.setQueueOptions({
      gapTime: settings.protection.cooldown,
      maxQueueLength: alerts.queue_length,
    });
    // It would be dropped, so its message isn't filled in
    if (queue.full()) return;
    // Checked before queueing, so blocked messages don't take a place.
    const text = this._message(tts, payload, settings);
    if (text === null) return;
    if (!text) return onUnspoken();
    queue.enqueue(async () => {
      // init.ts logs it with its notice, so a failing engine can't flood the log
      const res = await this._generate(tts, text, false);
      // Cleared or dropped while it was being made
      if (this._speech.get(channel) !== queue) return;
      if (res.success && res.data) play(res.data, this._ttsKey(tts, text));
      else onUnspoken(res.error ?? "");
    });
  }

  // The message filled with the event, null when the TTS settings block it.
  // Empty when it has nothing to say, or only what the alert's other triggers
  // send.
  private _message(
    tts: AlertTts,
    payload: TokioEventMap[AppEvents],
    settings: Profile["tts"],
  ): string | null {
    const text = formatAlertMessage(tts.message, payload, undefined, true);
    if (isBlank(text)) return "";
    if (!this._speaker) return text;
    // A comment or translation over Max message length isn't read, as in chat
    const read = messageValues(payload);
    const long = ["comment", "translation"].some(
      (name) =>
        tts.message.includes(`{${name}}`) &&
        (read.get(name)?.length ?? 0) > settings.protection.comment_length,
    );
    if (long) return null;
    // Like chat TTS, banned words are checked in the event's values only.
    const used = (tts.message.match(/\{\w+\}/g) ?? []).join("\n");
    const values = formatAlertMessage(used, payload);
    return this._speaker.prepareText(text, settings, values);
  }

  private async _generate(
    tts: AlertTts,
    text: string,
    log = true,
  ): Promise<ServiceResult<Uint8Array>> {
    try {
      if (!this._speaker) throw new Error("No TTS to speak with.");

      // Fixed messages, like a thanks for following, are only made once.
      const key = this._ttsKey(tts, text);
      const cached = this._cache.get(key);
      if (cached) {
        this._remember(key, cached);
        return { success: true, data: cached };
      }

      // Live alerts aren't logged here; a paused engine fails them at once
      const res = await this._speaker.generateBuffer(text, tts.voice, {
        live: !log,
      });
      if (!res.success || !res.buffer) {
        throw res.error ?? new Error("The engine returned no audio.");
      }
      const data = new Uint8Array(res.buffer);
      this._remember(key, data);
      return { success: true, data };
    } catch (error) {
      if (!log) return { success: false, error: formatError(error) };
      return this._fail("Unable to speak alert", error);
    }
  }

  private _ttsKey({ voice }: AlertTts, text: string) {
    return `tts:${hash(`${voice.engine}|${voice.lang}|${voice.id || voice.name}|${text}`)}`;
  }

  private async _fetchPage(
    url: URL,
    page: number,
  ): Promise<ServiceResult<MyInstantsPage>> {
    try {
      if (page < 1) throw new Error("Page must be a positive integer.");

      const response = await this._fetch(url.toString());

      if (!response.ok) {
        if (response.status === 404) {
          return { success: true, data: { sounds: [], hasNextPage: false } };
        }
        throw new Error(`MyInstants responded with status: ${response.status}`);
      }

      const sounds = this._parseSoundsFromHtml(await response.text());

      return {
        success: true,
        data: { sounds, hasNextPage: sounds.length === this.MAX_PER_PAGE },
      };
    } catch (error) {
      return this._fail("Unable to fetch MyInstants page", error);
    }
  }

  /**
   * Parses the HTML to extract sound buttons.
   */
  private _parseSoundsFromHtml(html: string): MyInstantsSound[] {
    const sounds: MyInstantsSound[] = [];
    for (const block of resultInstants(html)) {
      const link = [...block.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)].find(
        (a) => classes(a[1]).includes("instant-link"),
      );
      const name = decodeEntities(
        link?.[2].replace(/<[^>]*>/g, "") ?? "",
      ).trim();
      // Matched decoded, as the attribute reads
      const path = /play\('([^']+)'/.exec(decodeEntities(block))?.[1];
      if (name && path) {
        const url = `${this.BASE_URL}${path}`;
        sounds.push({ name, url, file: this._fileForUrl(url) });
      }
    }
    return sounds;
  }

  // The signal also covers reading the body.
  private _fetch(url: string, timeoutMs = this.REQUEST_TIMEOUT_MS) {
    return fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  }

  // The link's whole body. `check` throws on a size too big, first the one
  // the server says, then the bytes as they come, so a server that lies
  // about it can't fill the memory.
  private async _download(
    url: string,
    timeoutMs: number,
    check: (bytes: number) => void,
  ) {
    const response = await this._fetch(url, timeoutMs);
    try {
      if (!response.ok) {
        throw new Error(`The link responded with status: ${response.status}`);
      }
      check(Number(response.headers.get("content-length")));
      const chunks: Uint8Array[] = [];
      let size = 0;
      for await (const chunk of response.body ?? []) {
        size += chunk.byteLength;
        check(size);
        chunks.push(chunk);
      }
      if (size === 0) throw new Error("The link sent an empty file.");
      return Buffer.concat(chunks);
    } catch (error) {
      // An open body holds its connection until the timeout
      response.body?.cancel().catch(() => {});
      throw error;
    }
  }

  private async _fetchMedia(url: string) {
    const link = mediaLink(url);
    const data = await this._download(
      link.href,
      this.MEDIA_TIMEOUT_MS,
      (bytes) => {
        if (bytes > MEDIA_MAX_BYTES) {
          throw new MediaRefused(
            "size",
            `The file is over ${MEDIA_MAX_BYTES} bytes.`,
          );
        }
      },
    );
    const ext = sniffMedia(data);
    if (!ext) {
      throw new MediaRefused("format", "The link isn't an image or video.");
    }
    return { data, ext, name: linkName(link) };
  }

  private _fileForUrl(url: string) {
    return `${hash(url)}.mp3`;
  }

  // Whole or not at all: names are hashes, so a half-written file would pass
  // for the sound forever
  private _save(file: string, data: Uint8Array) {
    return writeFileAtomic(join(this._soundsFolder, file), data);
  }

  private _read(name: string): Promise<Uint8Array> {
    const pending = this._reading.get(name);
    if (pending) return pending;
    const read = readFile(join(this._soundsFolder, name))
      .then((buf) => {
        const data = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
        // Not when the sound was deleted while it was read
        if (this._reading.get(name) === read) this._remember(name, data);
        return data;
      })
      .finally(() => {
        if (this._reading.get(name) === read) this._reading.delete(name);
      });
    this._reading.set(name, read);
    return read;
  }

  private _checkSize(bytes: number) {
    if (bytes > CACHE_MAX_FILE_BYTES) {
      throw new Error(`The sound is over ${CACHE_MAX_FILE_BYTES} bytes.`);
    }
  }

  private _remember(file: string, data: Uint8Array) {
    this._forget(file);
    if (data.byteLength > CACHE_MAX_FILE_BYTES) return;
    this._cache.set(file, data);
    this._cacheBytes += data.byteLength;
    // Maps keep insertion order, so the first key is the least recently used.
    for (const oldest of this._cache.keys()) {
      if (this._cacheBytes <= CACHE_MAX_BYTES) break;
      this._forget(oldest);
    }
  }

  private _forget(file: string) {
    const data = this._cache.get(file);
    if (!data) return;
    this._cache.delete(file);
    this._cacheBytes -= data.byteLength;
  }

  private _isMyInstantsUrl(url: string) {
    try {
      return new URL(url).origin === this.BASE_URL;
    } catch {
      return false;
    }
  }

  private _fail(action: string, error: unknown) {
    const message = formatError(error);
    Logger.error(`<Alerts> ${action} -- ${message}`, this._logFile, error);
    return { success: false, error: message };
  }
}
