import {
  GOAL_TRIGGER,
  STUDIO_MAX_LIST_ROWS,
  STUDIO_SIZES,
  StudioAlertSource,
  StudioCounter,
  StudioCrop,
  StudioElement,
  StudioElementKind,
  StudioElementOf,
  StudioElementSchema,
  StudioGroup,
  StudioGroupOther,
  StudioGroupSchema,
  StudioItem,
  StudioListSource,
  StudioOtherBox,
  StudioOverlay,
  StudioPictureKind,
  StudioSize,
  StudioSource,
  StudioTrigger,
  StudioWhen,
} from "../schemas/studio";
import type { OverlaySize } from "../schemas/store";
import { embedSize, extent, unionBox } from "../studio/stage";
import {
  EMOTE_TRIGGER,
  TOKIO_EVENTS,
  type AlertTrigger,
  type AppEvents,
  type Platform,
  type TokioEventMap,
  type UserData,
} from "../types/connector";
import type { CustomGift } from "../types/overlay";
import type {
  StudioElementView,
  StudioGradientView,
  StudioListEntry,
  StudioListRow,
  StudioNumbers,
  StudioReact,
  StudioView,
} from "../types/studio";
import {
  ALERT_MESSAGE_VARIABLES,
  countedVariables,
  mediaKind,
  messageValues,
  triggersOf,
} from "./alerts";
import { formatDuration, formatMoney, formatStat, NO_MONEY } from "./format";
import {
  giftCurrencies,
  newRowTrigger,
  PLATFORM_CURRENCY,
  rowPlatforms,
  triggersFor,
} from "./platforms";
import { rowVariables } from "./rows";
import {
  generateEventSample,
  generateTriggerSample,
  samplePlatform,
} from "./samples";

// The live numbers any text can show, as {likes}
export const STUDIO_NUMBERS: (keyof StudioNumbers)[] = [
  "likes",
  "viewers",
  "followers",
  "shares",
  "coins",
  "kicks",
  "bits",
  "superchats",
  "gifts",
  "giftsubs",
  "uptime",
];

/**
 * The LIVE numbers a profile's platforms fill, as Home's tiles: likes and
 * shares are TikTok's, each currency its platform's, viewers and uptime
 * every platform's. The editor offers only these; a text keeps any it has.
 */
export function studioNumbersFor(
  platforms: readonly Platform[],
): (keyof StudioNumbers)[] {
  const sent = triggersFor(platforms);
  const currencies = giftCurrencies(platforms);
  const fills: Record<keyof StudioNumbers, boolean> = {
    likes: sent.includes(TOKIO_EVENTS.LIKE),
    viewers: true,
    followers: sent.includes(TOKIO_EVENTS.FOLLOW),
    shares: sent.includes(TOKIO_EVENTS.SHARE),
    coins: currencies.includes("coins"),
    kicks: sent.includes(TOKIO_EVENTS.KICKS),
    bits: sent.includes(TOKIO_EVENTS.CHEER),
    superchats: sent.includes(TOKIO_EVENTS.SUPER_CHAT),
    gifts: sent.includes(TOKIO_EVENTS.GIFT),
    giftsubs: sent.includes(TOKIO_EVENTS.GIFT_SUB),
    uptime: true,
  };
  return STUDIO_NUMBERS.filter((name) => fills[name]);
}

// Made up, for the editor, which shows samples instead of the LIVE's
export const SAMPLE_NUMBERS: StudioNumbers = {
  likes: 12_840,
  viewers: 236,
  followers: 58,
  shares: 17,
  coins: 4_210,
  kicks: 1_850,
  bits: 2_500,
  superchats: 86.5,
  gifts: 342,
  giftsubs: 25,
  // 01:23:00
  uptime: 4_980,
};

// Made up too: each counter's sample count
const SAMPLE_COUNT = 12;

// How full the editor and MCP's preview show a goal bar, whatever its
// number: the sample numbers would fill most bars, hiding the track
export const SAMPLE_FILL = 0.6;

// Whether a text shows a live number, so main sends it again as they change
export const usesNumbers = (text: string) =>
  STUDIO_NUMBERS.some((name) => text.includes(`{${name}}`));

// An embedded alert: it has no trigger of its own, it shows always or as
// its alert's image or video shows, and its Test shows that media whatever
// its When (the user's call)
export const isAlertEmbed = (item: StudioItem) =>
  item.kind === "overlay" && item.source?.type === "alert";
// The alert an embedded alert shows in a profile, by the profile's file. One
// the profile doesn't have shows nothing.
export const pickedAlert = (source: StudioAlertSource, profile: string) =>
  source.profiles[profile] ?? source.id;
// The installed overlay an element frames, null for the rest: a page of its
// own, which plays the events a Test sends it
export const installedId = (item: StudioItem) =>
  item.kind === "overlay" && item.source?.type === "installed"
    ? item.source.id
    : null;
// Whether an element or a group reacts to its triggers: one that's always on
// screen or moves all the time has none, and an embedded alert follows its
// alert
export const reactsToEvents = (item: StudioItem) =>
  (item.when === "event" || item.when === "animate") && !isAlertEmbed(item);
// What its When does: an embedded alert saved moving, before it followed
// its alert, shows always
export const whenOf = (item: StudioItem): StudioWhen =>
  isAlertEmbed(item) && item.when !== "event" ? "always" : item.when;

type Size = { width: number; height: number };

// The installed overlays, with the size each one's info.yaml gives
export type InstalledSizes = readonly { id: string; size?: OverlaySize }[];

// The official overlays released before info.yaml had a size, for the
// versions without one. Don't add to it: a new overlay's info.yaml has its
// own.
const OFFICIAL_SIZES = new Map<string, OverlaySize>([
  ["last-gift", { width: 440, height: 340 }],
  ["biggest-gift", { width: 440, height: 340 }],
  ["top-likes", { width: 480, height: 410 }],
  ["social-links", { width: 440, height: 90 }],
  ["now-playing", { width: 440, height: 260 }],
  ["fan-level", { width: 520, height: 90 }],
  ["gift-jar", "fill"],
  ["glow-jar", "fill"],
  ["magic-jar", "fill"],
  ["like-fountain", "fill"],
]);

// The room an installed overlay needs with its own settings and a long name
// in it, "fill" for one that fills any page, on a canvas a zoom would blur
const installedSize = (
  source: StudioSource | null,
  installed: InstalledSizes,
) =>
  source?.type === "installed"
    ? (installed.find((o) => o.id === source.id)?.size ??
      OFFICIAL_SIZES.get(source.id))
    : undefined;

// Whether a box zooms what the embed shows. The countdown, the polls, a
// game's overlay and an alert's image fill their page too.
export const zoomsEmbed = (
  source: StudioSource | null,
  installed: InstalledSizes,
) =>
  source?.type === "url" ||
  (source?.type === "installed" && installedSize(source, installed) !== "fill");

// The room an overlay with a size needs where the box cuts it off, null for
// one that has it and for the rest
const roomier = (
  source: StudioSource | null,
  { width, height }: Size,
  installed: InstalledSizes,
) => {
  const least = installedSize(source, installed);
  if (!least || least === "fill") return null;
  if (width >= least.width && height >= least.height) return null;
  return {
    width: Math.max(width, least.width),
    height: Math.max(height, least.height),
  };
};

/**
 * The element in another box. An embed's page keeps the room it had, so
 * another size zooms it, as it does a picture, and cuts nothing off. An
 * overlay with a size its box was cutting off gets the room it needs.
 */
export function resized(
  element: StudioElement,
  box: Partial<Pick<StudioElement, "x" | "y" | "width" | "height">>,
  installed: InstalledSizes,
): StudioElement {
  const next = { ...element, ...box };
  const same = next.width === element.width && next.height === element.height;
  if (element.kind !== "overlay" || element.viewport || same) return next;
  // Its own crop, not `next`'s: MCP changes both at once
  const had = embedSize(element, element.crop);
  const viewport = roomier(element.source, had, installed) ?? had;
  return { ...element, ...box, viewport };
}

// A crop that keeps all of the picture
export const WHOLE: StudioCrop = { left: 0, top: 0, right: 0, bottom: 0 };

/** An embed showing another source, uncropped and whole in the boxes it had. */
export const withSource = (
  element: StudioElementOf<"overlay">,
  source: StudioSource,
  installed: InstalledSizes,
): StudioElementOf<"overlay"> => ({
  ...element,
  source,
  crop: WHOLE,
  viewport: roomier(source, element, installed),
  other: element.other && {
    ...element.other,
    viewport: roomier(source, element.other, installed),
  },
});

// Every group and element of the overlay, a group just before its elements,
// so the stage gets its reacts in the order the overlay holds them
export const studioItems = (
  overlay: Pick<StudioOverlay, "items">,
): StudioItem[] =>
  overlay.items.flatMap((item) =>
    item.kind === "group" ? [item, ...item.elements] : [item],
  );

/**
 * Every trigger of the overlay's, its counters' too, but the goals, which
 * name no gifts or emotes.
 */
export const studioTriggers = (overlay: StudioOverlay) => [
  ...overlay.counters.map((counter) => counter.trigger),
  ...studioItems(overlay)
    .flatMap((item) => triggersOf(item))
    .flatMap((trigger) => ("gifts" in trigger ? [trigger] : [])),
];

/**
 * The seconds an item waits once it's set off: its own delay, after its
 * group's when that comes in with it, since the group hides it until then.
 */
export const studioDelay = (item: StudioItem, group?: StudioGroup) =>
  item.delay + (group?.when === "event" ? group.delay : 0);

/** A group or element by its id, with its group when it is in one. */
export function findStudioItem(
  overlay: Pick<StudioOverlay, "items">,
  id: string,
): { item: StudioItem; group?: StudioGroup } | null {
  for (const item of overlay.items) {
    if (item.id === id) return { item };
    if (item.kind !== "group") continue;
    const element = item.elements.find((e) => e.id === id);
    if (element) return { item: element, group: item };
  }
  return null;
}

/**
 * What a Test plays before the reacting filter: every item, or with an id
 * that group with its elements, an element alone, or with its group when
 * that waits for an event (on stream the group hides it until it reacts).
 * None for an id the overlay doesn't hold.
 */
export function testedItems(overlay: StudioOverlay, id?: string): StudioItem[] {
  if (id === undefined) return studioItems(overlay);
  const found = findStudioItem(overlay, id);
  if (!found) return [];
  const { item, group } = found;
  if (item.kind === "group") return [item, ...item.elements];
  return group?.when === "event" ? [group, item] : [item];
}

// What a Test shows of an element on any When: an embedded alert's media, or
// an installed overlay playing its events
const showsOnTest = (e: StudioElement) =>
  reactsToEvents(e) || isAlertEmbed(e) || installedId(e) !== null;

/**
 * Whether the Test of one group or element would show something: it isn't
 * hidden, nor is its group, and it reacts to events or is an embedded alert
 * or an installed overlay, or a group has a shown element that does or is. A
 * sound plays its own Test whatever its When, once it has a sound or a
 * message (which only an event fills).
 */
export const testable = (item: StudioItem, group?: StudioGroup | null) =>
  !item.hidden &&
  !group?.hidden &&
  (item.kind === "sound"
    ? item.tts
      ? reactsToEvents(item)
      : !!item.sound
    : item.kind === "group"
      ? reactsToEvents(item) ||
        item.elements.some((e) => !e.hidden && showsOnTest(e))
      : showsOnTest(item));

/**
 * Whether a Test plays the item: what reacts to events, an embedded alert,
 * and the sound whose own Test it is (only), which plays whatever its When.
 */
export const testPlays = (item: StudioItem, only?: string) =>
  reactsToEvents(item) ||
  isAlertEmbed(item) ||
  (item.kind === "sound" && item.id === only);

// The variables a text element gets from its triggers, all of theirs, none
// while it doesn't react. A goal sends none. The live numbers
// (STUDIO_NUMBERS) go in any text.
export const studioEventVariables = (
  element: StudioElement,
  // The editor's offer: only what each row's platforms fill (rowVariables).
  // Without them, every one, which the texts are filled with.
  profilePlatforms?: readonly Platform[],
): string[] =>
  reactsToEvents(element)
    ? [
        ...new Set(
          triggersOf(element).flatMap((trigger) => {
            if (trigger.type === GOAL_TRIGGER) return [];
            const all = countedVariables(trigger.type);
            return profilePlatforms
              ? rowVariables(all, trigger, profilePlatforms)
              : all;
          }),
        ),
      ]
    : [];

// The overlay's counters as sample counts, for the editor and MCP's preview
export const sampleCounts = (
  overlay: Pick<StudioOverlay, "counters">,
): Record<string, number> =>
  Object.fromEntries(overlay.counters.map((c) => [c.name, SAMPLE_COUNT]));

// Every element of the overlay, its layers' in order
export const studioElements = (overlay: StudioOverlay): StudioElement[] =>
  overlay.items.flatMap((item) =>
    item.kind === "group" ? item.elements : [item],
  );

// Own keys only, so {constructor} isn't a number
const isNumber = (
  numbers: StudioNumbers,
  name: string,
): name is keyof StudioNumbers => Object.hasOwn(numbers, name);

/**
 * What a goal or a goal bar watches, now: the LIVE number of that name but
 * uptime, which only grows, else the overlay's counter of that name, else 0.
 */
export const goalValue = (
  name: string,
  numbers: StudioNumbers,
  counters: Record<string, number>,
) =>
  name !== "uptime" && isNumber(numbers, name)
    ? (numbers[name] ?? 0)
    : Object.hasOwn(counters, name)
      ? counters[name]
      : 0;

type FillOptions = {
  numbers: StudioNumbers;
  // The overlay's counters by name, after the live numbers
  counters: Record<string, number>;
  // The event that set the element off, null before the first
  values: TokioEventMap[AppEvents] | null;
  // Its triggers' variables, which read "" where the event has none
  variables: string[];
  language: string;
};

/**
 * A studio text with its variables filled in one pass, so a viewer's
 * comment that says {likes} stays as typed: the live numbers, compact (1.2K),
 * the Super Chats' dollars and the LIVE's length as 01:02:03, then the
 * counters by name, then the event's values. A variable of its triggers this
 * event lacks reads "", and any other stays as written.
 */
export function fillStudioText(
  template: string,
  { numbers, counters, values, variables, language }: FillOptions,
): string {
  const sent = values === null ? null : messageValues(values);
  return template.replace(/\{(\w+)\}/g, (match, name: string) => {
    if (isNumber(numbers, name)) {
      if (name === "uptime") return formatDuration(numbers.uptime * 1000);
      if (name === "superchats") {
        return numbers.superchats === null
          ? NO_MONEY
          : formatMoney(numbers.superchats, language).short;
      }
      return formatStat(numbers[name], language).short;
    }
    if (Object.hasOwn(counters, name)) {
      return formatStat(counters[name], language).short;
    }
    const value = sent?.get(name);
    if (value !== undefined) return value;
    return variables.includes(name) ? "" : match;
  });
}

// What studioView needs from main or the editor
export type StudioViewDeps = {
  // TikTok's gifts then the custom ones: the first match wins
  gifts: CustomGift[];
  // The installed overlays, which the overlay server serves
  installed: InstalledSizes;
  // Where a media library file loads from; the editor gives each element
  // its own player URL
  mediaURL: (file: string, elementId: string) => string;
  // Where a sound library file loads from, as mediaURL
  soundURL: (file: string, elementId: string) => string;
  // Where an embed loads from
  embedPath: (source: StudioSource) => string;
  // Where a camera element's stream loads from, null for nowhere
  camera: (element: StudioElementOf<"camera">) => string | null;
  // A text element's text, filled (fillStudioText)
  text: (element: StudioElementOf<"text">) => string;
  // The viewer's picture ("" for none) and name a viewer element shows
  viewer: (element: StudioElementOf<"viewer">) => {
    src: string;
    name: string;
  };
  // The picture of the gift or emote a gift or emote element's last event
  // sent, "" for none (sentPicture)
  sent: (element: StudioElementOf<"gift" | "emote">) => string;
  // How far a goal bar's number has come to its goal (goalValue over goal),
  // clamped to 0 to 1 by studioView
  fill: (element: StudioElementOf<"bar">) => number;
  // A list's rows, its source's newest or biggest first, up to
  // STUDIO_MAX_LIST_ROWS: studioView keeps its rows and turns chat's over
  rows: (element: StudioElementOf<"list">) => StudioListRow[];
  // An embed's name, for the editor
  label: (source: StudioSource) => string;
};

// A text's, a shape's or a bar's fade, null with it off
const gradientOf = (
  element: StudioElementOf<"text" | "shape" | "bar">,
): StudioGradientView =>
  element.gradient
    ? { color: element.gradient_color, angle: element.gradient_angle }
    : null;

function elementView(
  element: StudioElement,
  z: number,
  deps: StudioViewDeps,
  sound: boolean,
): StudioElementView {
  const base = {
    id: element.id,
    x: element.x,
    y: element.y,
    width: element.width,
    height: element.height,
    rotation: element.rotation,
    flip_x: element.flip_x,
    flip_y: element.flip_y,
    z,
    opacity: element.opacity,
    shadow: element.shadow
      ? {
          color: element.shadow_color,
          blur: element.shadow_blur,
          x: element.shadow_x,
          y: element.shadow_y,
        }
      : null,
    blur: element.blur,
    when: whenOf(element),
    seconds: element.seconds,
    queue_length: element.queue_length,
    entrance: element.entrance,
    exit: element.exit,
    animation: element.animation,
    idle: element.idle,
  };
  // A picture's crop, null when it keeps all of itself, and its rounding
  const picture = (shown: StudioElementOf<StudioPictureKind>) => {
    const { left, top, right, bottom } = shown.crop;
    return {
      crop:
        left || top || right || bottom ? { left, top, right, bottom } : null,
      rounding: shown.rounding,
    };
  };
  switch (element.kind) {
    case "text": {
      const { font, size, color, align, bold, halo } = element;
      const { letter_spacing, line_height, italic, caps } = element;
      return {
        ...base,
        kind: element.kind,
        text: deps.text(element),
        font,
        size,
        color,
        align,
        bold,
        halo,
        gradient: gradientOf(element),
        outline: element.outline
          ? { color: element.outline_color, width: element.outline_width }
          : null,
        letter_spacing,
        line_height,
        italic,
        caps,
      };
    }
    case "media": {
      const kind = element.file ? mediaKind(element.file) : null;
      return {
        ...base,
        ...picture(element),
        kind: element.kind,
        src: kind ? deps.mediaURL(element.file, element.id) : null,
        video: kind === "video",
        start: element.start,
        end: element.end,
        loop: element.loop,
        volume: element.volume,
      };
    }
    case "camera":
      return {
        ...base,
        ...picture(element),
        kind: element.kind,
        src: deps.camera(element),
      };
    case "gift": {
      // No gift picked: the one its event sent
      if (element.gift === null) {
        return {
          ...base,
          ...picture(element),
          kind: element.kind,
          src: deps.sent(element) || null,
        };
      }
      const gift = deps.gifts.find((g) => g.value === element.gift);
      return {
        ...base,
        ...picture(element),
        kind: element.kind,
        src: gift?.img || null,
      };
    }
    case "emote":
      return {
        ...base,
        ...picture(element),
        kind: element.kind,
        // No emote picked: the one its event sent
        src: element.emote ? element.emote.image : deps.sent(element) || null,
      };
    case "shape":
      return {
        ...base,
        kind: element.kind,
        shape: element.shape,
        sides: element.sides,
        points: element.points,
        color: element.fill ? element.color : null,
        gradient: element.fill ? gradientOf(element) : null,
        radius: element.radius,
        border: element.border
          ? { color: element.border_color, width: element.border_width }
          : null,
      };
    case "viewer":
      return {
        ...base,
        ...picture(element),
        kind: element.kind,
        ...deps.viewer(element),
      };
    case "bar":
      return {
        ...base,
        kind: element.kind,
        fill: Math.min(1, Math.max(0, deps.fill(element) || 0)),
        color: element.color,
        gradient: gradientOf(element),
        track: element.track,
        rounding: element.rounding,
        vertical: element.vertical,
      };
    case "list": {
      const rows = deps.rows(element).slice(0, element.rows);
      const { font, size, color, value_color, pictures, gap } = element;
      return {
        ...base,
        kind: element.kind,
        source: element.source,
        // Chat reads down to its newest
        rows: element.source === "chat" ? rows.reverse() : rows,
        font,
        size,
        color,
        value_color,
        pictures,
        gap,
      };
    }
    case "sound": {
      // A message wins over a library sound, as in alerts
      const { sound, tts } = element;
      return {
        ...base,
        kind: element.kind,
        src: !tts && sound ? deps.soundURL(sound.file, element.id) : null,
        start: sound?.start ?? 0,
        end: sound?.end ?? null,
        loop: element.loop,
        volume: element.volume,
        speech: tts ? { speed: tts.speed, pitch: tts.pitch } : null,
      };
    }
    // overlay
    default: {
      const { source } = element;
      const loads =
        source !== null &&
        (source.type !== "installed" ||
          deps.installed.some((o) => o.id === source.id)) &&
        (source.type !== "url" || source.url !== "");
      return {
        ...base,
        ...picture(element),
        kind: element.kind,
        source,
        // An alert's page plays its video's sound itself
        src: loads
          ? deps.embedPath(source) +
            (sound || !isAlertEmbed(element) ? "" : "?muted")
          : null,
        label: source ? deps.label(source) : "",
        viewport: zoomsEmbed(source, deps.installed) ? element.viewport : null,
      };
    }
  }
}

/** Whether the page of the view the overlay is on plays its sound. */
export const playsSound = (overlay: StudioOverlay) =>
  !overlay.both_views ||
  overlay.sound_view === "both" ||
  overlay.sound_view === overlay.size;

/**
 * The overlay as its page draws it, for main to send and the editor to show:
 * the canvas, and one stage layer per group or standalone element that isn't
 * hidden, with the elements that aren't, resolved, back to front. A z is the
 * place among all of them, hidden ones included, so hiding one doesn't
 * renumber the rest.
 */
export function studioView(
  overlay: StudioOverlay,
  deps: StudioViewDeps,
): StudioView {
  const sound = playsSound(overlay);
  return {
    ...STUDIO_SIZES[overlay.size],
    sound,
    layers: overlay.items.flatMap((item, z) => {
      if (item.hidden) return [];
      // An element on its own is a stage layer of its own
      const elements = item.kind === "group" ? item.elements : [item];
      return [
        {
          id: item.id,
          z,
          opacity: item.kind === "group" ? item.opacity : 1,
          group:
            item.kind === "group"
              ? {
                  when: item.when,
                  seconds: item.seconds,
                  queue_length: item.queue_length,
                  entrance: item.entrance,
                  exit: item.exit,
                  animation: item.animation,
                  idle: item.idle,
                }
              : null,
          elements: elements.flatMap((element, at) =>
            element.hidden ? [] : [elementView(element, at, deps, sound)],
          ),
        },
      ];
    }),
  };
}

// The canvas an overlay's second view (both_views) is on
export const OTHER_SIZE: Record<StudioSize, StudioSize> = {
  portrait: "landscape",
  landscape: "portrait",
};

// What an element keeps per view, every key named: the swap must give back
// exactly what it took, or main's echo never deep-equals the editor's save
const boxOf = (e: StudioElement): StudioOtherBox => ({
  x: e.x,
  y: e.y,
  width: e.width,
  height: e.height,
  rotation: e.rotation,
  flip_x: e.flip_x,
  flip_y: e.flip_y,
  hidden: e.hidden,
  ...(e.kind === "overlay" && { viewport: e.viewport }),
});

// What a group keeps per view
const groupOtherOf = (g: StudioGroupOther): StudioGroupOther => ({
  rotation: g.rotation,
  flip_x: g.flip_x,
  flip_y: g.flip_y,
  hidden: g.hidden,
});

// Whole px, never -0
const whole = (n: number) => Math.round(n) || 0;

// Where a frame starts on the other canvas, along one side: in the first
// third it keeps its gap to the start, in the last its gap to the end, in
// the middle its center's share of the side
const placed = (
  start: number,
  length: number,
  newLength: number,
  from: number,
  to: number,
) => {
  const center = start + length / 2;
  if (center < from / 3) return start;
  if (center > (from * 2) / 3) return to - (from - start - length) - newLength;
  return (center / from) * to - newLength / 2;
};

// The elements' boxes on the other canvas, laid out as one unit: kept at
// their size (shrunk to fit, keeping its shape), placed by placed() above
const layoutUnit = (
  elements: StudioElement[],
  from: StudioSize,
): StudioOtherBox[] => {
  const frame = unionBox(elements.map(extent));
  if (!frame) return [];
  const a = STUDIO_SIZES[from];
  const b = STUDIO_SIZES[OTHER_SIZE[from]];
  const scale = Math.min(1, b.width / frame.width, b.height / frame.height);
  const x = placed(frame.x, frame.width, frame.width * scale, a.width, b.width);
  const y = placed(
    frame.y,
    frame.height,
    frame.height * scale,
    a.height,
    b.height,
  );
  return elements.map((e) =>
    boxOf(
      resized(
        e,
        {
          x: whole(x + (e.x - frame.x) * scale),
          y: whole(y + (e.y - frame.y) * scale),
          width: Math.max(1, whole(e.width * scale)),
          height: Math.max(1, whole(e.height * scale)),
        },
        // Main and the editor must lay it out alike, whatever each has loaded
        [],
      ),
    ),
  );
};

/**
 * The item with an other box for each element that has none, laid out on
 * the other canvas from its box on `from`'s by Tokio's rule: an element on
 * its own, or a group's elements without one together, keep their size
 * (shrunk to fit, keeping its shape) and their place by the third their
 * center is in (the first keeps its gap to the left or top edge, the last to
 * the right or bottom, the middle its center's share). Turns, flips and
 * hiding are copied, a group's too.
 */
export function layoutOther(item: StudioItem, from: StudioSize): StudioItem {
  if (item.kind !== "group") {
    return item.other ? item : { ...item, other: layoutUnit([item], from)[0] };
  }
  const missing = item.elements.filter((e) => !e.other);
  if (missing.length === 0 && item.other) return item;
  const boxes = new Map(
    layoutUnit(missing, from).map((box, i) => [missing[i], box]),
  );
  return {
    ...item,
    other: item.other ?? groupOtherOf(item),
    elements: item.elements.map((e) =>
      e.other ? e : { ...e, other: boxes.get(e) ?? null },
    ),
  };
}

const swapElement = (e: StudioElement): StudioElement => {
  if (!e.other) return e;
  const { viewport = null, ...box } = e.other;
  const other = boxOf(e);
  // Only an overlay element has a viewport, in both views
  return e.kind === "overlay"
    ? { ...e, ...box, viewport, other }
    : { ...e, ...box, other };
};

/**
 * The item as `from`'s other canvas shows it: its other boxes and its own
 * swapped, the missing ones laid out first (layoutOther). Its own inverse
 * from the other side: swapItem(swapItem(item, from), OTHER_SIZE[from]).
 */
export function swapItem(item: StudioItem, from: StudioSize): StudioItem {
  const laid = layoutOther(item, from);
  if (laid.kind !== "group") return swapElement(laid);
  return {
    ...laid,
    ...(laid.other ?? groupOtherOf(laid)),
    other: groupOtherOf(laid),
    elements: laid.elements.map(swapElement),
  };
}

/**
 * The overlay as its other view shows it, a plain overlay on the other
 * canvas: every box and guide swapped with its other. Its own inverse, so
 * a change made to it is saved by swapping it back.
 */
export const otherView = (overlay: StudioOverlay): StudioOverlay => ({
  ...overlay,
  size: OTHER_SIZE[overlay.size],
  guides: overlay.other_guides,
  other_guides: overlay.guides,
  items: overlay.items.map((item) => swapItem(item, overlay.size)),
});

/** The overlay as the view on `size` shows it: its first view in one-view overlays. */
export const inView = (overlay: StudioOverlay, size: StudioSize) =>
  overlay.both_views && size !== overlay.size ? otherView(overlay) : overlay;

/**
 * The overlay with its other boxes in order: laid out where missing with
 * both views, all null with one, so a box pasted or left over never stands
 * for the wrong canvas. Running it again changes nothing.
 */
export const settleViews = (overlay: StudioOverlay): StudioOverlay => ({
  ...overlay,
  items: overlay.items.map((item) =>
    overlay.both_views ? layoutOther(item, overlay.size) : withoutOther(item),
  ),
});

const withoutOther = (item: StudioItem): StudioItem =>
  item.kind !== "group"
    ? item.other
      ? { ...item, other: null }
      : item
    : {
        ...item,
        other: null,
        elements: item.elements.map((e) =>
          e.other ? { ...e, other: null } : e,
        ),
      };

// The box a new element of each kind starts with, in px of the canvas
const NEW_BOXES: Record<StudioElementKind, { width: number; height: number }> =
  {
    text: { width: 720, height: 160 },
    media: { width: 480, height: 480 },
    // Only the editor draws it: a speaker
    sound: { width: 160, height: 160 },
    // A webcam's 16:9
    camera: { width: 640, height: 360 },
    gift: { width: 240, height: 240 },
    emote: { width: 200, height: 200 },
    shape: { width: 640, height: 320 },
    viewer: { width: 240, height: 240 },
    bar: { width: 720, height: 56 },
    // Five rows at the default size and gap
    list: { width: 640, height: 360 },
    overlay: { width: 720, height: 720 },
  };

/**
 * A new element of the kind, centered on the canvas, with the defaults. A
 * viewer's picture shows on an event, since it needs one, a gift or an
 * emote shows the one a viewer sends, and a sound plays on an event. An
 * installed overlay with a size starts in it, zoomed to fit on a smaller
 * canvas.
 */
export function newStudioElement(
  kind: StudioElementKind,
  size: StudioSize,
  // The profile's: what it reacts to and whose gifters a list ranks start
  // on one of them
  platforms: readonly Platform[] = ["tiktok"],
  source: StudioSource | null = null,
  installed: InstalledSizes = [],
): StudioElement {
  const own = installedSize(source, installed);
  const room = own && own !== "fill" ? own : NEW_BOXES[kind];
  const canvas = STUDIO_SIZES[size];
  const scale = Math.min(
    1,
    canvas.width / room.width,
    canvas.height / room.height,
  );
  const box = {
    width: Math.max(1, whole(room.width * scale)),
    height: Math.max(1, whole(room.height * scale)),
  };
  return StudioElementSchema.parse({
    id: crypto.randomUUID(),
    kind,
    ...box,
    x: Math.round((canvas.width - box.width) / 2),
    y: Math.round((canvas.height - box.height) / 2),
    trigger: { type: newRowTrigger(platforms), gifts: [] },
    ...(kind === "overlay" && { source, viewport: scale < 1 ? room : null }),
    ...(kind === "list" && {
      platform: platforms[0] ?? "tiktok",
    }),
    ...((kind === "viewer" || kind === "sound") && { when: "event" }),
    ...(kind === "gift" && {
      when: "event",
      trigger: { type: TOKIO_EVENTS.GIFT, gifts: [] },
    }),
    ...(kind === "emote" && {
      when: "event",
      trigger: { type: EMOTE_TRIGGER, gifts: [] },
    }),
  });
}

/**
 * The picture of what an event sent for a gift or emote element: the gift,
 * or the message's emote its trigger names (the first, for any emote). ""
 * for none.
 */
export function sentPicture(
  element: StudioElement,
  values: TokioEventMap[AppEvents] | null,
): string {
  if (typeof values !== "object" || values === null) return "";
  if (element.kind === "gift" && "gift" in values) return values.gift.image;
  if (element.kind !== "emote" || !("comment" in values)) return "";
  const { emotes } = values.comment;
  const named = "emotes" in element.trigger ? element.trigger.emotes : [];
  // A sample's emotes aren't the ones named: it shows its first
  const emote = emotes.find((e) => named.includes(e.emoteID)) ?? emotes[0];
  return emote?.images[0] ?? "";
}

/** A new, empty group with the name, shown and unlocked. */
export const newStudioGroup = (name: string): StudioGroup =>
  StudioGroupSchema.parse({ kind: "group", id: crypto.randomUUID(), name });

type Sample = TokioEventMap[AppEvents];

/**
 * A list's row with its value written in the language, compact as {coins}
 * is: a gift's count as ×12, and US dollars (YouTube's gifters) as $57.40.
 */
export const listRow = (
  { value, ...entry }: StudioListEntry,
  language: string,
  usd = false,
): StudioListRow => ({
  ...entry,
  value:
    value === null
      ? ""
      : `${entry.icon ? "×" : ""}${(usd ? formatMoney : formatStat)(value, language).short}`,
});

// Whether a list's values are US dollars: YouTube's top gifters
export const listInUsd = ({
  source,
  platform,
}: Pick<StudioElementOf<"list">, "source" | "platform">) =>
  source === "gifters" && PLATFORM_CURRENCY[platform] === "usd";

// What a platform's gifters spend, whose senders a gifters list ranks
const SPENT = {
  tiktok: TOKIO_EVENTS.GIFT,
  twitch: TOKIO_EVENTS.CHEER,
  youtube: TOKIO_EVENTS.SUPER_CHAT,
  kick: TOKIO_EVENTS.KICKS,
} as const satisfies Record<Platform, AppEvents>;

// The event each of the other sources lists
const LISTED = {
  followers: TOKIO_EVENTS.FOLLOW,
  gifts: TOKIO_EVENTS.GIFT,
  chat: TOKIO_EVENTS.CHAT,
} as const;

// A made-up row of the source from the platform, the index-th from the top
function sampleEntry(
  source: StudioListSource,
  index: number,
  platform?: Platform,
): StudioListEntry {
  const row = (
    { profilePictures, username, handle }: UserData,
    fields: Partial<StudioListEntry> = {},
  ): StudioListEntry => ({
    picture: profilePictures[0] ?? "",
    name: username || handle,
    text: "",
    icon: "",
    value: null,
    ...fields,
  });
  if (source === "gifts") {
    const { user, gift } = generateEventSample(LISTED.gifts, platform).data;
    return row(user, { icon: gift.image, value: gift.comboCount });
  }
  if (source === "chat") {
    const { user, comment } = generateEventSample(LISTED.chat, platform).data;
    return row(user, { text: comment.content });
  }
  if (source === "followers") {
    return row(generateEventSample(LISTED.followers, platform).data.user);
  }
  if (source === "giftsubs") {
    const { user } = generateEventSample(TOKIO_EVENTS.GIFT_SUB, platform).data;
    // A leaderboard's falling counts: 25, 9, 5…
    return row(user, {
      value: Math.max(1, Math.round(25 / (index + 1) ** 1.5)),
    });
  }
  const spends = platform ?? "tiktok";
  const { user } = generateEventSample(SPENT[spends], spends).data;
  // A leaderboard's falling amounts: 12.4K, 4.4K, 2.4K…, or $124, $43.84…
  const value = Math.round(12_400 / (index + 1) ** 1.5);
  return row(user, {
    value: PLATFORM_CURRENCY[spends] === "usd" ? value / 100 : value,
  });
}

/**
 * Each trigger's sample, on the platform its row would come from among the
 * profile's, made the first time an element asks for it, so its names don't
 * change on every render. Test starts a new one.
 */
export class Samples {
  private made = new Map<string, Sample>();
  private lists = new Map<string, StudioListEntry[]>();
  private platforms: readonly Platform[];

  constructor(platforms: readonly Platform[] = ["tiktok"]) {
    this.platforms = platforms;
  }

  of(row: { type: AlertTrigger; platform?: Platform }): Sample {
    const platform = samplePlatform(row, this.platforms);
    const key = `${row.type} ${platform}`;
    let sample = this.made.get(key);
    if (!sample) {
      sample = generateTriggerSample(row.type, platform);
      this.made.set(key, sample);
    }
    return sample;
  }

  /**
   * The most rows a list shows, made up: a gifters list's from its
   * platform, the others' from each of the profile's that sends them.
   */
  list({
    source,
    platform,
  }: Pick<StudioElementOf<"list">, "source" | "platform">) {
    const top = source === "gifters" || source === "giftsubs";
    const key = top ? `${source} ${platform}` : source;
    let entries = this.lists.get(key);
    if (!entries) {
      const from = top
        ? [platform]
        : rowPlatforms({ type: LISTED[source] }, this.platforms);
      entries = Array.from({ length: STUDIO_MAX_LIST_ROWS }, (_, i) =>
        sampleEntry(source, i, from[i % from.length]),
      );
      this.lists.set(key, entries);
    }
    return entries;
  }
}

// The viewer who set the sample off, as main takes them from an event
function sampleViewer(sample: Sample) {
  const user =
    typeof sample === "object" && sample !== null && "user" in sample
      ? sample.user
      : null;
  return { src: user?.profilePictures[0] ?? "", name: user?.username ?? "" };
}

// Its first trigger's sample; a goal sends none
const sampleOf = (element: StudioElement, samples: Samples) =>
  reactsToEvents(element) && element.trigger.type !== GOAL_TRIGGER
    ? samples.of(element.trigger)
    : null;

/** The picture of the gift or emote its trigger's sample sent, "" for none. */
const sampleSentOf = (element: StudioElement, samples: Samples) =>
  sentPicture(element, sampleOf(element, samples));

/**
 * A text element's text with the sample numbers and counts, and its first
 * trigger's sample.
 */
const sampleText = (
  element: StudioElementOf<"text">,
  samples: Samples,
  language: string,
  counters: Record<string, number>,
) =>
  fillStudioText(element.text, {
    numbers: SAMPLE_NUMBERS,
    counters,
    values: sampleOf(element, samples),
    variables: studioEventVariables(element),
    language,
  });

/** The picture and name a viewer element shows, its trigger's sample's. */
const sampleViewerOf = (element: StudioElement, samples: Samples) =>
  element.trigger.type === GOAL_TRIGGER
    ? { src: "", name: "" }
    : sampleViewer(samples.of(element.trigger));

/** What Test plays on the stage for an element that reacts to an event. */
export function sampleReact(
  element: StudioElement,
  samples: Samples,
  language: string,
  counters: Record<string, number>,
): StudioReact {
  if (element.kind === "text") {
    const text = sampleText(element, samples, language, counters);
    return { element: element.id, text };
  }
  if (element.kind === "viewer") {
    const { src, name } = sampleViewerOf(element, samples);
    return { element: element.id, picture: src, name };
  }
  if (
    (element.kind === "gift" && element.gift === null) ||
    (element.kind === "emote" && element.emote === null)
  ) {
    return { element: element.id, picture: sampleSentOf(element, samples) };
  }
  return { element: element.id };
}

/**
 * The sample parts of a view's deps: what Test and the editor show, the
 * counters' sample counts (sampleCounts) included.
 */
export const sampleDeps = (
  samples: Samples,
  language: string,
  counters: Record<string, number>,
): Pick<StudioViewDeps, "text" | "viewer" | "sent" | "fill" | "rows"> => ({
  text: (element) => sampleText(element, samples, language, counters),
  viewer: (element) => sampleViewerOf(element, samples),
  sent: (element) => sampleSentOf(element, samples),
  fill: () => SAMPLE_FILL,
  rows: (element) =>
    samples
      .list(element)
      .map((entry) => listRow(entry, language, listInUsd(element))),
});

/**
 * A new name: "Overlay N" (or "Group N"), N the first number that no item's
 * name uses. `name(n)` writes it in the window's language.
 */
export function newOverlayName(
  items: readonly { name: string }[],
  name: (number: number) => string,
): string {
  const taken = new Set(items.map((item) => item.name.trim()));
  let number = 1;
  while (taken.has(name(number))) number++;
  return name(number);
}

// Names a text already fills with something else: a LIVE number wins over
// a counter, and a counter over the event's value
const RESERVED = new Set<string>([
  ...STUDIO_NUMBERS,
  ...Object.values(ALERT_MESSAGE_VARIABLES).flat(),
]);

/**
 * What's wrong with a counter's name, null for nothing. The editor warns,
 * never refuses: the name is half typed on every autosave.
 */
export function counterWarning(counters: StudioCounter[], index: number) {
  const { name } = counters[index];
  if (!name) return "studio.counters.noName";
  if (RESERVED.has(name)) return "studio.counters.reserved";
  if (counters.some((c, i) => i !== index && c.name === name)) {
    return "studio.counters.taken";
  }
  return null;
}

// Events no viewer sends, so a viewer's picture can't react to them, nor
// to a goal
const NO_VIEWER: StudioTrigger["type"][] = [
  GOAL_TRIGGER,
  TOKIO_EVENTS.ENVELOPE,
  TOKIO_EVENTS.SUPER_FAN_BOX,
  TOKIO_EVENTS.MUSIC_CHANGE,
];

/**
 * The trigger that sends what a gift or emote element shows: the gift or the
 * emote sent. Null for a picked one, and for the other kinds.
 */
export const sentBy = (element: StudioElement): AlertTrigger | null =>
  element.kind === "gift" && element.gift === null
    ? TOKIO_EVENTS.GIFT
    : element.kind === "emote" && element.emote === null
      ? EMOTE_TRIGGER
      : null;

/**
 * Whether an element can react to the event: what's sent only shows on its
 * own, a viewer's picture needs the viewer it brings, and a message says
 * what it brings, which a goal has none of.
 */
export function reactsTo(element: StudioElement, type: StudioTrigger["type"]) {
  const sent = sentBy(element);
  if (sent) return type === sent;
  if (element.kind === "viewer") return !NO_VIEWER.includes(type);
  return type !== GOAL_TRIGGER || !(element.kind === "sound" && element.tts);
}

/**
 * A new element for a group: one that waits for an event hides it until
 * then, so it reacts to the same one, as far as its kind can.
 */
export function onEventOf(
  element: StudioElement,
  group: StudioGroup | undefined,
): StudioElement {
  if (group?.when !== "event") return element;
  const [trigger, ...others] = triggersOf(group).filter(({ type }) =>
    reactsTo(element, type),
  );
  if (!trigger) return element;
  return {
    ...element,
    trigger,
    // What's sent keeps one trigger
    also_triggers: sentBy(element) ? [] : others,
    likes_every: group.likes_every,
  };
}

/**
 * What an embed frames as text, null for nothing, to tell two apart: another
 * game, column or web page is another one.
 */
export function sourceValue(source: StudioSource | null) {
  if (!source) return null;
  if ("id" in source) return `${source.type}:${source.id}`;
  if (source.type === "url") return `url:${source.url}`;
  if (source.type === "games") {
    return `games:${source.game}:${source.column ?? ""}`;
  }
  return source.type;
}

/** What a picture element shows, which a new one of resets its crop. */
export const pictureSource = (element: StudioElement) =>
  element.kind === "media"
    ? element.file
    : element.kind === "gift"
      ? element.gift
      : element.kind === "emote"
        ? (element.emote?.id ?? null)
        : element.kind === "overlay"
          ? sourceValue(element.source)
          : null;
