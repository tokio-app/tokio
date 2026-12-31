import type { Alert, MediaFile } from "../schemas/profile";
import {
  AlertTrigger,
  AppEvents,
  EMOTE_TRIGGER,
  TOKIO_EVENTS,
  TokioEventMap,
} from "../types/connector";
import type { CustomGift } from "../types/overlay";

const USER = ["username", "handle"];
// The windows offer {translation} only while Chat translation is on
// (useVariables)
const CHAT = [...USER, "comment", "translation"];

export const AUDIO_EXTENSIONS = ["mp3", "wav", "ogg"];

// Also the Minecraft pictures', which are images only
export const IMAGE_EXTENSIONS = ["png", "jpg", "jpeg", "gif", "webp"];
const VIDEO_EXTENSIONS = ["mp4", "webm"];
// No SVG: opened from the overlay server, its scripts would run there.
export const MEDIA_EXTENSIONS = [...IMAGE_EXTENSIONS, ...VIDEO_EXTENSIONS];

// Whether a media library file is an image or a video, by its extension
export function mediaKind(file: string): "image" | "video" | null {
  const dot = file.lastIndexOf(".");
  const ext = dot === -1 ? "" : file.slice(dot + 1).toLowerCase();
  if (VIDEO_EXTENSIONS.includes(ext)) return "video";
  return IMAGE_EXTENSIONS.includes(ext) ? "image" : null;
}

// The window loads media library files through this scheme, for thumbnails,
// and sound library files, for their lengths. main serves it in
// src/main/index.ts, and the CSP allows it.
export const MEDIA_SCHEME = "tokio-media";

export const getMediaPreviewURL = (file: string) =>
  `${MEDIA_SCHEME}:///${encodeURIComponent(file)}`;

export const getSoundPreviewURL = (file: string) =>
  `${MEDIA_SCHEME}:///sounds/${encodeURIComponent(file)}`;

// A Minecraft picture's, by its folder's path in the app folder
export const getPicturePreviewURL = (file: string) =>
  `${MEDIA_SCHEME}:///games/minecraft/${encodeURIComponent(file)}`;

// Every trigger an alert, or a Studio element or group, reacts to, its first
// first
export const triggersOf = <T>(item: {
  trigger: T;
  also_triggers: T[];
}): T[] => [item.trigger, ...item.also_triggers];

// Triggers a role can narrow: only these events carry the viewer's roles
// (emotes the chat's). A new trigger offers none until its event has them.
const ROLE_TRIGGERS: AlertTrigger[] = [
  TOKIO_EVENTS.CHAT,
  EMOTE_TRIGGER,
  TOKIO_EVENTS.GIFT,
];

export const takesRoles = (trigger: AlertTrigger) =>
  ROLE_TRIGGERS.includes(trigger);

// What a TTS alert's message can say, by trigger. Typed as a Record so a new
// trigger can't be left out.
export const ALERT_MESSAGE_VARIABLES: Record<AlertTrigger, string[]> = {
  [TOKIO_EVENTS.CHAT]: CHAT,
  [EMOTE_TRIGGER]: CHAT,
  [TOKIO_EVENTS.SHARE]: USER,
  [TOKIO_EVENTS.FOLLOW]: USER,
  [TOKIO_EVENTS.GIFT]: [...USER, "gift", "count"],
  // A Like alert plays each viewer's batch, the likes in it
  [TOKIO_EVENTS.LIKE]: [...USER, "count"],
  [TOKIO_EVENTS.ENVELOPE]: [],
  [TOKIO_EVENTS.SUPER_FAN]: USER,
  [TOKIO_EVENTS.SUPER_FAN_BOX]: [],
  [TOKIO_EVENTS.SUPER_FAN_JOIN]: USER,
  [TOKIO_EVENTS.MEMBER_JOIN]: USER,
  // The months so far, and what the viewer wrote with it
  [TOKIO_EVENTS.SUBSCRIBE]: [...USER, "count", "comment"],
  [TOKIO_EVENTS.GIFT_SUB]: [...USER, "count"],
  [TOKIO_EVENTS.CHEER]: [...USER, "count", "comment"],
  // The raiders, and the raiding streamer as the user
  [TOKIO_EVENTS.RAID]: [...USER, "count"],
  // The reward, and what the viewer typed for it
  [TOKIO_EVENTS.REDEEM]: [...USER, "reward", "comment"],
  // What it cost as YouTube shows it, and what the viewer wrote
  [TOKIO_EVENTS.SUPER_CHAT]: [...USER, "amount", "comment"],
  // The Kicks, as a cheer's Bits, and the message pinned with them
  [TOKIO_EVENTS.KICKS]: [...USER, "count", "comment"],
  [TOKIO_EVENTS.MUSIC_CHANGE]: ["song"],
};
const MESSAGE_VARIABLES = new Set(
  Object.values(ALERT_MESSAGE_VARIABLES).flat(),
);

/**
 * What a game action or an Overlay Studio text can say, by trigger: an
 * alert's variables, but none on Like (the user's call). They count likes
 * from every viewer, so no one viewer or count is theirs. A text that
 * already has them still gets the last batch's (messageValues).
 */
export const countedVariables = (trigger: AlertTrigger): string[] =>
  trigger === TOKIO_EVENTS.LIKE ? [] : ALERT_MESSAGE_VARIABLES[trigger];

// Read from the payload's shape, so emote alerts get the chat's values.
export function messageValues(payload: TokioEventMap[AppEvents]) {
  const values = new Map<string, string>();
  if (typeof payload !== "object" || payload === null) return values;

  if (Array.isArray(payload)) {
    // Music change sends the whole queue
    values.set("song", payload.find((song) => song.playing)?.title ?? "");
    return values;
  }
  if ("user" in payload) {
    values.set("username", payload.user.username);
    values.set("handle", payload.user.handle);
  }
  if ("comment" in payload) {
    values.set("comment", payload.comment.content);
    // What the viewer typed when there's none, like with translation off
    values.set(
      "translation",
      payload.comment.translation?.text ?? payload.comment.content,
    );
  }
  if ("gift" in payload) {
    values.set("gift", payload.gift.name);
    values.set("count", String(payload.gift.comboCount));
  }
  if ("likeCount" in payload) values.set("count", String(payload.likeCount));
  // Subscribe, Cheer, Kicks and Super Chat write a message, Redeem an input
  if ("message" in payload) values.set("comment", payload.message);
  if ("amount" in payload) values.set("amount", payload.amount);
  if ("months" in payload) values.set("count", String(payload.months));
  if ("bits" in payload) values.set("count", String(payload.bits));
  if ("kicks" in payload) values.set("count", String(payload.kicks));
  if ("tier" in payload && "count" in payload) {
    values.set("count", String(payload.count));
  }
  if ("user" in payload && "viewers" in payload) {
    values.set("count", String(payload.viewers));
  }
  if ("reward" in payload) {
    values.set("reward", payload.reward.title);
    values.set("comment", payload.input);
  }
  return values;
}

/**
 * Fills a TTS alert's message, or a game action's text, with the live
 * event's values. Variables the event doesn't have stay as written.
 * `spoken` leaves out the ones another event would fill: an alert that also
 * plays on a follow would say "{gift}".
 */
export function formatAlertMessage(
  message: string,
  payload: TokioEventMap[AppEvents],
  // Applied to each value, so viewer text can't break a game command
  escape: (value: string) => string = (value) => value,
  spoken = false,
): string {
  const values = messageValues(payload);
  return message.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = values.get(name);
    if (value !== undefined) return escape(value);
    return spoken && MESSAGE_VARIABLES.has(name) ? "" : match;
  });
}

// The name an alert gets from its place in the list, counted from 1
export const defaultAlertName = (index: number) => `alert-${index + 1}`;

// A new alert, named by its place in the list
// type: the event it starts on, newRowTrigger's for the profile
export function createAlert(
  index = 0,
  type: AlertTrigger = TOKIO_EVENTS.FOLLOW,
): Alert {
  return {
    id: crypto.randomUUID(),
    name: defaultAlertName(index),
    group: "",
    enabled: true,
    trigger: {
      type,
      gifts: [],
      every_gift: false,
      emotes: [],
      keyword: "",
      user: "",
      min_coins: 0,
      roles: [],
    },
    also_triggers: [],
    sound: null,
    tts: null,
    media: null,
    volume: 100,
  };
}

// The name an alert shows, its default while it has none
export const alertName = (name: string, index: number) =>
  name.trim() || defaultAlertName(index);

/**
 * The seconds a cut plays of a sound or video `duration` long. A cut that
 * doesn't fit plays it whole, as the queue and the overlay do.
 */
export function cutPart(
  cut: { start: number; end: number | null },
  duration: number,
): { start: number; stop: number } {
  const start = Math.min(Math.max(0, cut.start), duration);
  const stop = Math.min(cut.end ?? duration, duration);
  return stop > start ? { start, stop } : { start: 0, stop: duration };
}

/** The groups the alerts are in, each once, in the list's order. */
export const alertGroups = (items: Pick<Alert, "group">[]) => [
  ...new Set(items.map((alert) => alert.group).filter(Boolean)),
];

/**
 * A group's name as typed, or as one of `groups` has it when it only differs
 * by case, so "gifts" joins "Gifts".
 */
export const groupNamed = (typed: string, groups: string[]) => {
  const name = typed.trim();
  return groups.find((g) => g.toLowerCase() === name.toLowerCase()) ?? name;
};

/**
 * TikTok's gifts, then the ones seen in LIVEs that it doesn't list: TikTok's
 * entry is the one for a gift on both.
 */
export function mergeGifts(
  gifts: CustomGift[],
  custom: CustomGift[],
): CustomGift[] {
  const listed = new Set(gifts.map((gift) => gift.value));
  return [...gifts, ...custom.filter((gift) => !listed.has(gift.value))];
}

/** The gifts to pick from, both lists', cheapest first. */
export const giftOptions = (gifts: CustomGift[], custom: CustomGift[]) =>
  mergeGifts(gifts, custom).sort(
    (a, b) => a.coins - b.coins || a.label.localeCompare(b.label),
  );

// Seconds an alert's image or video shows at least, until changed
const MEDIA_DURATION = 5;

/**
 * An image or video picked for an alert. Another file keeps the volume, and
 * the duration unless one is a video, whose length no image should take. It
 * plays whole.
 */
export function mediaClip(
  file: MediaFile,
  current: Alert["media"],
): NonNullable<Alert["media"]> {
  const cut = current?.file === file.file ? current : null;
  const image = [file, current].every(
    (f) => f && mediaKind(f.file) === "image",
  );
  return {
    ...file,
    duration: ((cut || image) && current?.duration) || MEDIA_DURATION,
    volume: current?.volume ?? 100,
    start: cut?.start ?? 0,
    end: cut?.end ?? null,
  };
}
