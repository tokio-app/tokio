import { listOf, MessageKey, Params } from "@/common/i18n";
import {
  AlertSound,
  AlertTts,
  GameId,
  GOAL_TRIGGER,
  STUDIO_TEXT_MAX_LENGTH,
  StudioAlign,
  StudioCounter,
  StudioCrop,
  StudioElement,
  StudioElementKind,
  StudioElementOf,
  StudioGroup,
  StudioGuides,
  StudioItem,
  StudioOtherBox,
  StudioOverlay,
  StudioSource,
  StudioTrigger,
  StudioTriggerSchema,
  Trigger,
  TriggerSchema,
} from "@/common/schemas";
import {
  embedSize,
  extent,
  type StageFit,
  unionBox,
} from "@/common/studio/stage";
import {
  AlertTrigger,
  CustomGift,
  EMOTE_TRIGGER,
  GameOverlayRow,
  Platform,
  StudioView,
  TOKIO_EVENTS,
} from "@/common/types";
import {
  ALERT_MESSAGE_VARIABLES,
  Currency,
  GAMES,
  isAlertEmbed,
  PLATFORM_CURRENCY,
  STUDIO_NUMBERS,
  studioNumbersFor,
  triggersOf,
  whenOf,
} from "@/common/util";
import { EmoteOption, eventName } from "@/components";
import { soundClip } from "@/pages/Alerts/helper";

export const KIND_NAMES: Record<StudioElementKind, MessageKey> = {
  text: "studio.kinds.text",
  media: "studio.kinds.media",
  sound: "studio.kinds.sound",
  camera: "studio.kinds.camera",
  gift: "studio.kinds.gift",
  emote: "studio.kinds.emote",
  shape: "studio.kinds.shape",
  viewer: "studio.kinds.viewer",
  bar: "studio.kinds.bar",
  list: "studio.kinds.list",
  overlay: "studio.kinds.overlay",
};

// What the + menu adds: an element of a kind, or a web page, which is saved
// as an overlay element that frames a URL
export type AddedKind = StudioElementKind | "web";

export const isWebPage = (element: StudioElement) =>
  element.kind === "overlay" && element.source?.type === "url";

/** What the editor calls an element: its kind, or a web page. */
export const kindName = (element: StudioElement): MessageKey =>
  isWebPage(element) ? "studio.embed.web" : KIND_NAMES[element.kind];

export const gameName = (game: GameId): MessageKey =>
  GAMES.find((entry) => entry.id === game)!.name;

/**
 * What a goal or a goal bar can watch, as a Select's options shown the way a
 * text writes them: the LIVE numbers the profile's platforms fill but uptime,
 * which only grows, and the ones `kept` already watch, then the overlay's
 * named counters.
 */
export const goalNumbers = (
  counters: StudioCounter[],
  platforms: readonly Platform[],
  kept: readonly string[],
) => {
  const offered = studioNumbersFor(platforms);
  return [
    ...new Set([
      ...STUDIO_NUMBERS.filter(
        (name) =>
          name !== "uptime" && (offered.includes(name) || kept.includes(name)),
      ),
      ...counters.flatMap((c) => c.name || []),
    ]),
  ].map((name) => ({ value: name, label: `{${name}}` }));
};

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

/** The actions a game's overlay element shows: its game's, or one column's. */
export const embedRows = (
  rows: GameOverlayRow[],
  { game, column }: Extract<StudioSource, { type: "games" }>,
) =>
  rows.filter(
    (row) => row.game === game && (column === null || row.column === column),
  );

type NameContext = {
  gifts: CustomGift[];
  emotes: EmoteOption[];
  // An embed's name
  label: (source: StudioSource) => string;
  t: (key: MessageKey) => string;
};

// The money each platform's top list ranks by, as its source's name says it
const MONEY_TOPS: Record<Currency, MessageKey> = {
  coins: "studio.list.sources.gifters",
  bits: "studio.list.sources.bits",
  kicks: "studio.list.sources.kicks",
  usd: "studio.list.sources.superChats",
};

/**
 * A list's source as the editor names it: the top gifters by their
 * platform's money ("Top Bits this LIVE"), the others by what they list.
 */
export const listSourceName = ({
  source,
  platform,
}: Pick<StudioElementOf<"list">, "source" | "platform">): MessageKey =>
  source === "gifters"
    ? MONEY_TOPS[PLATFORM_CURRENCY[platform]]
    : `studio.list.sources.${source}`;

/**
 * What the layers list calls an element with no label: what it shows or
 * plays (its text, file, gift, emote, embed, shape, list's source, message
 * or sound), else its kind.
 */
export function elementName(
  element: StudioElement,
  context: NameContext,
): string {
  const shown = (() => {
    switch (element.kind) {
      case "text":
        return element.text.trim().split("\n")[0];
      case "media":
        return element.name;
      case "camera":
        return element.camera?.label;
      case "gift":
        return context.gifts.find((g) => g.value === element.gift)?.label;
      case "emote":
        return context.emotes.find((e) => e.value === element.emote?.id)?.label;
      case "overlay":
        return element.source && context.label(element.source);
      case "shape":
        return context.t(`studio.shapes.${element.shape}`);
      case "list":
        return context.t(listSourceName(element));
      case "sound":
        return element.tts?.message.trim() || element.sound?.name;
      default:
        return "";
    }
  })();
  return shown || context.t(KIND_NAMES[element.kind]);
}

/**
 * The trigger with another type, schema-shaped: main's schema drops what
 * another type left, and an autosave whose echo differs never settles. An
 * alert trigger keeps its filters.
 */
export function retype(
  trigger: StudioTrigger,
  type: StudioTrigger["type"],
): StudioTrigger {
  if (type === GOAL_TRIGGER) return StudioTriggerSchema.parse({ type });
  if (trigger.type === GOAL_TRIGGER) {
    return StudioTriggerSchema.parse({ type, gifts: [] });
  }
  return { ...trigger, type };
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

// Whether two lists of picked gifts or emotes, [] for any, share one
const overlap = <T>(a: readonly T[], b: readonly T[]) =>
  a.length === 0 || b.length === 0 || a.some((picked) => b.includes(picked));

// Whether one event can set off both triggers: an emote comes in a chat
function meet(a: StudioTrigger, b: StudioTrigger) {
  if (a.type === GOAL_TRIGGER || b.type === GOAL_TRIGGER) {
    return a.type === b.type;
  }
  const eventOf = ({ type }: Trigger) =>
    type === EMOTE_TRIGGER ? TOKIO_EVENTS.CHAT : type;
  return (
    eventOf(a) === eventOf(b) &&
    (!a.platform || !b.platform || a.platform === b.platform) &&
    (a.type !== TOKIO_EVENTS.GIFT || overlap(a.gifts, b.gifts)) &&
    (a.type !== b.type ||
      a.type !== EMOTE_TRIGGER ||
      overlap(a.emotes, b.emotes))
  );
}

/**
 * Why an element that waits for an event never plays on stream: its group
 * hides it until its own event, which can't be the same one, or leaves
 * before the element's delay is over. Test plays it all the same. Null when
 * it can play, and for an embedded alert, which follows its alert.
 */
export function neverPlays(
  element: StudioElement,
  group: StudioGroup | undefined,
): MessageKey | null {
  if (group?.when !== "event" || element.when !== "event") return null;
  if (isAlertEmbed(element)) return null;
  const events = triggersOf(element);
  if (!triggersOf(group).some((a) => events.some((b) => meet(a, b)))) {
    return "studio.group.otherEvent";
  }
  return element.delay >= group.seconds ? "studio.group.lateDelay" : null;
}

/**
 * An element's or a group's When, as the layers list says it, its triggers
 * joined as the language joins alternatives. A sound plays, and an embedded
 * alert shows with its alert.
 */
export function whenText(
  item: StudioItem,
  t: (key: MessageKey, params?: Params) => string,
  language: string,
) {
  const sound = item.kind === "sound";
  const when = whenOf(item);
  if (when === "always") {
    return t(sound ? "studio.rows.soundAlways" : "studio.rows.always");
  }
  if (when === "loop") return t("studio.rows.loop");
  if (isAlertEmbed(item)) return t("studio.rows.alertEvent");
  const names = triggersOf(item).map((trigger) =>
    trigger.type === GOAL_TRIGGER
      ? t("studio.goal.trigger")
      : eventName(trigger, t),
  );
  const trigger = listOf(language, [...new Set(names)], { type: "or" });
  return t(
    item.when !== "event"
      ? "studio.rows.animate"
      : sound
        ? "studio.rows.soundEvent"
        : "studio.rows.event",
    { trigger },
  );
}

// Names a text already fills with something else: a LIVE number wins over
// a counter, and a counter over the event's value
const RESERVED = new Set<string>([
  ...STUDIO_NUMBERS,
  ...Object.values(ALERT_MESSAGE_VARIABLES).flat(),
]);

/**
 * What's wrong with a counter's name, null for nothing. Warned, never
 * refused: the name is half typed on every autosave.
 */
export function counterWarning(
  counters: StudioCounter[],
  index: number,
): MessageKey | null {
  const { name } = counters[index];
  if (!name) return "studio.counters.noName";
  if (RESERVED.has(name)) return "studio.counters.reserved";
  if (counters.some((c, i) => i !== index && c.name === name)) {
    return "studio.counters.taken";
  }
  return null;
}

/**
 * The overlay with a counter renamed, and with it the goals, goal bars and
 * texts that name it. They keep the old name when it wasn't the counter's
 * alone, or when the new one can't work (counterWarning).
 */
export function renameCounter(
  overlay: StudioOverlay,
  index: number,
  name: string,
): StudioOverlay {
  const { name: before } = overlay.counters[index];
  const counters = overlay.counters.map((c, i) =>
    i === index ? { ...c, name } : c,
  );
  const next = { ...overlay, counters };
  if (
    counterWarning(overlay.counters, index) ||
    counterWarning(counters, index)
  ) {
    return next;
  }
  const goal = (trigger: StudioTrigger): StudioTrigger =>
    trigger.type === GOAL_TRIGGER && trigger.number === before
      ? { ...trigger, number: name }
      : trigger;
  const reacting = <T extends StudioItem>(item: T): T => ({
    ...item,
    trigger: goal(item.trigger),
    also_triggers: item.also_triggers.map(goal),
  });
  const items = mapElements(next.items, (element) => {
    const renamed = reacting(element);
    if (renamed.kind === "bar" && renamed.number === before) {
      return { ...renamed, number: name };
    }
    if (renamed.kind !== "text") return renamed;
    const text = renamed.text.replaceAll(`{${before}}`, `{${name}}`);
    // Past the cap, main would refuse every save
    return text.length > STUDIO_TEXT_MAX_LENGTH
      ? renamed
      : { ...renamed, text };
  });
  return {
    ...next,
    items: items.map((item) => (item.kind === "group" ? reacting(item) : item)),
  };
}

/**
 * The items with one moved from `from` to `to`, both indexes back to front.
 * Out of range moves nothing.
 */
export function moveItem<T>(items: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || to >= items.length) return items;
  const next = [...items];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

/**
 * Where an element is, back to front: its group's index and its own in it,
 * or its own among the items (`group` null) when it stands on its own.
 */
export function findElement(items: StudioItem[], id: string) {
  for (const [at, item] of items.entries()) {
    if (item.kind !== "group") {
      if (item.id === id) return { group: null, index: at };
      continue;
    }
    const index = item.elements.findIndex((e) => e.id === id);
    if (index !== -1) return { group: at, index };
  }
  return null;
}

/** The items with every element, grouped or not, changed. */
export const mapElements = (
  items: StudioItem[],
  change: (element: StudioElement) => StudioElement,
): StudioItem[] =>
  items.map((item) =>
    item.kind === "group"
      ? { ...item, elements: item.elements.map(change) }
      : change(item),
  );

/**
 * The items with a deleted library file taken off every element that shows
 * or plays it, which stays, empty (a sound keeps its message). The same
 * items when none has it.
 */
export function withoutFile(
  items: StudioItem[],
  field: "sound" | "media",
  file: string,
): StudioItem[] {
  const has = (e: StudioElement) =>
    field === "media"
      ? e.kind === "media" && e.file === file
      : e.kind === "sound" && e.sound?.file === file;
  const any = items.some((item) =>
    item.kind === "group" ? item.elements.some(has) : has(item),
  );
  if (!any) return items;
  return mapElements(items, (e) =>
    !has(e)
      ? e
      : e.kind === "media"
        ? { ...e, file: "", name: "" }
        : { ...e, sound: null },
  );
}

/**
 * A message's triggers: the element's rows but goals, which bring no event
 * to fill its variables, else a Follow.
 */
export function messageTriggers(
  element: Pick<StudioElement, "trigger" | "also_triggers">,
): Trigger[] {
  const events = triggersOf(element).filter(
    (row): row is Trigger => row.type !== GOAL_TRIGGER,
  );
  return events.length > 0
    ? events
    : [TriggerSchema.parse({ type: TOKIO_EVENTS.FOLLOW, gifts: [] })];
}

/**
 * A sound element playing a library sound or speaking a message, which
 * drops the other, as in alerts. Its own file again keeps its cut. A
 * message plays on its own event, which fills its variables.
 */
export function withSound(
  element: StudioElementOf<"sound">,
  { sound, tts }: { sound: AlertSound | null; tts: AlertTts | null },
): StudioElementOf<"sound"> {
  const next = {
    ...element,
    sound: sound && soundClip(sound, element.sound),
    tts,
  };
  if (!tts) return next;
  const [trigger, ...also] = messageTriggers(element);
  return { ...next, when: "event", trigger, also_triggers: also };
}

/**
 * The items with an element moved into the group `to` (its id), or to the
 * top level with `to` null, at `at`: an index back to front of that group's
 * elements, or of the items, once the element is taken out. The group it
 * goes into unfolds.
 */
export function moveElement(
  items: StudioItem[],
  id: string,
  to: string | null,
  at: number,
): StudioItem[] {
  const element = items
    .flatMap((item) => (item.kind === "group" ? item.elements : [item]))
    .find((e) => e.id === id);
  if (!element) return items;
  if (to !== null && !items.some((i) => i.kind === "group" && i.id === to)) {
    return items;
  }
  const rest = items.flatMap((item): StudioItem[] => {
    if (item.id === id) return [];
    return item.kind === "group" && item.elements.some((e) => e.id === id)
      ? [{ ...item, elements: item.elements.filter((e) => e.id !== id) }]
      : [item];
  });
  const place = Math.max(0, at);
  if (to === null) {
    rest.splice(place, 0, element);
    return rest;
  }
  return rest.map((item) => {
    if (item.kind !== "group" || item.id !== to) return item;
    const elements = [...item.elements];
    elements.splice(place, 0, element);
    return { ...item, folded: false, elements };
  });
}

/**
 * The items with an element one step toward the front (`by` 1) or the back
 * (-1). Past its group's edge it stands right in front of or behind the
 * group. On its own, it steps past an element, or into a group at the edge
 * it comes in from: the back going toward the front.
 */
export function stepElement(
  items: StudioItem[],
  id: string,
  by: 1 | -1,
): StudioItem[] {
  const from = findElement(items, id);
  if (!from) return items;
  const group = from.group === null ? null : items[from.group];
  if (from.group !== null && group?.kind === "group") {
    const to = from.index + by;
    if (to >= 0 && to < group.elements.length) {
      return moveElement(items, id, group.id, to);
    }
    return moveElement(items, id, null, by === 1 ? from.group + 1 : from.group);
  }
  const next = items[from.index + by] as StudioItem | undefined;
  if (!next) return items;
  if (next.kind === "group") {
    return moveElement(items, id, next.id, by === 1 ? 0 : next.elements.length);
  }
  return moveItem(items, from.index, from.index + by);
}

export type Box = Pick<StudioElement, "x" | "y" | "width" | "height">;
export type Point = { x: number; y: number };

// The selection's corners, each a handle that resizes from there
export const CORNERS = ["nw", "ne", "sw", "se"] as const;
export type Corner = (typeof CORNERS)[number];

// A box turned clockwise around its center, in degrees
export type Turned = Box & { rotation: number };

// The room a text's words take, measured on the stage in px of the canvas:
// its longest word's width, and their height at its width or at another
export type Words = {
  id: string;
  width: number;
  height: number;
  heightAt: (width: number) => number;
};

// A point (from the center) turned by the angle, clockwise on screen
const turn = ({ x, y }: Point, degrees: number): Point => {
  const rad = (degrees * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return { x: x * cos - y * sin, y: x * sin + y * cos };
};

/**
 * The box with a corner dragged by (dx, dy) px of the canvas, the opposite
 * corner kept where it is on the canvas: whole width and height, at least
 * `minWidth` wide (a text's longest word) and `minHeight(width)` tall (the
 * height its words take at that width). A turned box resizes along its own
 * sides, and an `even` one keeps its proportions.
 */
export function resizeBox(
  box: Box,
  corner: Corner,
  dx: number,
  dy: number,
  {
    minWidth = 1,
    minHeight = () => 1,
    rotation = 0,
    even = false,
  }: {
    minWidth?: number;
    minHeight?: (width: number) => number;
    rotation?: number;
    even?: boolean;
  } = {},
): Box {
  const west = corner.endsWith("w");
  const north = corner.startsWith("n");
  // The pointer's move along the box's own sides, out from the corner
  const along = turn({ x: dx, y: dy }, -rotation);
  let grow = { x: west ? -along.x : along.x, y: north ? -along.y : along.y };
  if (even) {
    // Along its diagonal, as far as it can shrink
    const scale = Math.max(
      (grow.x * box.width + grow.y * box.height) /
        (box.width ** 2 + box.height ** 2),
      minWidth / box.width - 1,
      1 / box.height - 1,
    );
    grow = { x: box.width * scale, y: box.height * scale };
  }
  const width = Math.max(minWidth, Math.round(box.width + grow.x));
  const height = Math.max(minHeight(width), Math.round(box.height + grow.y));
  // The opposite corner, from the center, stays put on the canvas
  const side = (w: number, h: number) =>
    turn({ x: (west ? w : -w) / 2, y: (north ? h : -h) / 2 }, rotation);
  const was = side(box.width, box.height);
  const now = side(width, height);
  return {
    x: box.x + box.width / 2 + was.x - now.x - width / 2,
    y: box.y + box.height / 2 + was.y - now.y - height / 2,
    width,
    height,
  };
}

/**
 * A text's box grown to its words: at least `minWidth` wide (its longest
 * word) and `minHeight(width)` tall (its words at that width), around where
 * they show so they stay put: across from the side they line up with, and
 * from the middle down and up, where they sit. Null when they fit.
 */
export function fitText(
  box: Turned,
  align: StudioAlign,
  minWidth: number,
  minHeight: (width: number) => number,
): Box | null {
  // By whole px on each side where it grows from the middle, so a size
  // dragged up a step at a time doesn't creep half a px a step
  const even = (px: number) => 2 * Math.ceil(px / 2);
  const short = Math.max(0, minWidth - box.width);
  const wider = align === "center" ? even(short) : short;
  const width = box.width + wider;
  const taller = even(Math.max(0, minHeight(width) - box.height));
  if (!wider && !taller) return null;
  // Its middle moves along its own width, away from the side it keeps
  const along =
    align === "left" ? wider / 2 : align === "right" ? -wider / 2 : 0;
  const moved = turn({ x: along, y: 0 }, box.rotation);
  return roundBox({
    x: box.x + moved.x - wider / 2,
    y: box.y + moved.y - taller / 2,
    width,
    height: box.height + taller,
  });
}

// The rotate cursor: a curved arrow with a head at each end, black on a white
// halo like the system's cursors, in a 32 px box around its hotspot (16, 16)
const ROTATE_GLYPH =
  '<path d="M8.3 17.41A8.5 8.5 0 0 1 23.7 17.41" fill="none" stroke="#fff" stroke-width="5.6" stroke-linecap="round"/>' +
  '<path d="M5.93 22.48L4.92 15.17L12.18 18.55ZM26.07 22.48L19.82 18.55L27.08 15.17Z" fill="#fff" stroke="#fff" stroke-width="3" stroke-linejoin="round"/>' +
  '<path d="M8.3 17.41A8.5 8.5 0 0 1 23.7 17.41" fill="none" stroke="#000" stroke-width="2.4"/>' +
  '<path d="M5.93 22.48L4.92 15.17L12.18 18.55ZM26.07 22.48L19.82 18.55L27.08 15.17Z" fill="#000" stroke="#000" stroke-width="0.6" stroke-linejoin="round"/>';

// Each turn's cursor, made once
const rotateCursors = new Map<number, string>();

/**
 * The rotate cursor turned by `degrees`, in steps of 5, as a CSS cursor: at an
 * element's or a group's turn, it lies along the circle around its middle,
 * where the rotate handle is. Drawn at 1x and 2x, so it stays sharp on a dense
 * screen.
 */
export function rotateCursor(degrees: number): string {
  const step = (((Math.round(degrees / 5) * 5) % 360) + 360) % 360;
  let cursor = rotateCursors.get(step);
  if (!cursor) {
    const url = (px: number) =>
      `url("data:image/svg+xml,${encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="0 0 32 32"><g transform="rotate(${step} 16 16)">${ROTATE_GLYPH}</g></svg>`,
      )}")`;
    cursor = `image-set(${url(32)} 1x, ${url(64)} 2x) 16 16, grab`;
    rotateCursors.set(step, cursor);
  }
  return cursor;
}

/**
 * The turn that points a box's top at the point, as its rotate handle
 * drags it, in whole degrees from -180 to 180: steps of 15 with `snap`.
 */
export function turnTo(center: Point, point: Point, snap = false): number {
  const angle =
    (Math.atan2(point.y - center.y, point.x - center.x) * 180) / Math.PI + 90;
  const step = snap ? 15 : 1;
  const rounded = Math.round(angle / step) * step;
  // Never -0: saved as JSON, it comes back as 0
  return (rounded > 180 ? rounded - 360 : rounded) || 0;
}

export { extent, unionBox };

// The canvas's edges and middles an element lines up with
export type AlignTo = "left" | "center" | "right" | "top" | "middle" | "bottom";

/**
 * Where a box goes, in whole px, to line up with an edge of the canvas or
 * its middle: a turned box by how it shows, its extent.
 */
export function alignTo(
  box: Turned,
  canvas: { width: number; height: number },
  to: AlignTo,
): Point {
  const shown = extent(box);
  const across = canvas.width - shown.width;
  const down = canvas.height - shown.height;
  // Where what shows goes, its top left corner
  const x =
    to === "left"
      ? 0
      : to === "center"
        ? across / 2
        : to === "right"
          ? across
          : shown.x;
  const y =
    to === "top"
      ? 0
      : to === "middle"
        ? down / 2
        : to === "bottom"
          ? down
          : shown.y;
  return {
    x: Math.round(box.x + x - shown.x),
    y: Math.round(box.y + y - shown.y),
  };
}

// Each line's axis, and where along the box around them all it sits
const ALIGN_AT: Record<AlignTo, ["x" | "y", number]> = {
  left: ["x", 0],
  center: ["x", 0.5],
  right: ["x", 1],
  top: ["y", 0],
  middle: ["y", 0.5],
  bottom: ["y", 1],
};

// A step along one axis, in whole px, never -0
const stepOn = (axis: "x" | "y", by: number): Point => {
  const px = Math.round(by) || 0;
  return axis === "x" ? { x: px, y: 0 } : { x: 0, y: px };
};

/**
 * How far each box moves, in whole px, to line up its edge or middle with
 * the box around them all: several items' extents, aligned to each other.
 */
export function alignEach(boxes: Box[], to: AlignTo): Point[] {
  const all = unionBox(boxes);
  const [axis, at] = ALIGN_AT[to];
  const size = axis === "x" ? "width" : "height";
  return boxes.map((box) =>
    stepOn(
      axis,
      all ? all[axis] + (all[size] - box[size]) * at - box[axis] : 0,
    ),
  );
}

/**
 * How far each box moves, in whole px, so the gaps between them are equal
 * across (x) or down (y): the two outermost, by their middles, stay, and the
 * ones between move. None moves with fewer than 3.
 */
export function spaceEvenly(boxes: Box[], axis: "x" | "y"): Point[] {
  const steps = boxes.map(() => stepOn(axis, 0));
  if (boxes.length < 3) return steps;
  const size = axis === "x" ? "width" : "height";
  const middle = (i: number) => boxes[i][axis] + boxes[i][size] / 2;
  const order = boxes.map((_, i) => i).sort((a, b) => middle(a) - middle(b));
  const first = boxes[order[0]];
  const last = boxes[order[order.length - 1]];
  const between = order.slice(1, -1);
  const taken = between.reduce((sum, i) => sum + boxes[i][size], 0);
  const gap =
    (last[axis] - first[axis] - first[size] - taken) / (order.length - 1);
  // Where the next one starts, unrounded, so rounding doesn't add up
  let at = first[axis] + first[size] + gap;
  for (const i of between) {
    steps[i] = stepOn(axis, at - boxes[i][axis]);
    at += boxes[i][size] + gap;
  }
  return steps;
}

/**
 * Groups and elements moved by whole px, each by its own step. A group
 * takes its elements, locked ones too, as when it moves alone; a locked
 * group or element stays, and so does an element of a locked group.
 */
export function moveItems(
  items: StudioItem[],
  steps: Map<string, Point>,
): StudioItem[] {
  const moved = <E extends StudioElement>(e: E, step: Point | undefined): E =>
    step ? { ...e, x: e.x + step.x, y: e.y + step.y } : e;
  return items.map((item) => {
    if (item.kind !== "group") {
      return item.locked ? item : moved(item, steps.get(item.id));
    }
    if (item.locked) return item;
    const all = steps.get(item.id);
    return {
      ...item,
      elements: item.elements.map((e) =>
        all ? moved(e, all) : e.locked ? e : moved(e, steps.get(e.id)),
      ),
    };
  });
}

/**
 * The elements put in `group`, back to front as they were, where the
 * front-most of them was: in its place on its own, or in front of the group
 * it was in, since groups don't nest. They leave the groups they were in.
 */
export function groupElements(
  items: StudioItem[],
  ids: string[],
  group: StudioGroup,
): StudioItem[] {
  const taking = new Set(ids);
  const taken: StudioElement[] = [];
  // The item the front-most one was, or was in
  let front = -1;
  const kept = items.map((item, i): StudioItem | null => {
    if (item.kind !== "group") {
      if (!taking.has(item.id)) return item;
      taken.push(item);
      front = i;
      return null;
    }
    const leaving = item.elements.filter((e) => taking.has(e.id));
    if (leaving.length === 0) return item;
    taken.push(...leaving);
    front = i;
    return {
      ...item,
      elements: item.elements.filter((e) => !taking.has(e.id)),
    };
  });
  if (taken.length === 0) return items;
  return kept.flatMap((item, i) => [
    ...(item ? [item] : []),
    ...(i === front ? [{ ...group, elements: taken }] : []),
  ]);
}

// Whether a turned box holds a point: the point turned back into its sides
export const holdsTurned = (box: Turned, point: Point) => {
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const local = turn({ x: point.x - cx, y: point.y - cy }, -box.rotation);
  return holds(box, { x: local.x + cx, y: local.y + cy });
};

// Whole px, the size at least 1, as the schema keeps them
export const roundBox = ({ x, y, width, height }: Box): Box => ({
  x: Math.round(x),
  y: Math.round(y),
  width: Math.max(1, Math.round(width)),
  height: Math.max(1, Math.round(height)),
});

/**
 * A point on screen in px of the canvas, from where the stage's root sits
 * on screen and where the canvas fits in it.
 */
export const toCanvas = (
  client: Point,
  root: { left: number; top: number },
  fit: StageFit,
): Point => ({
  x: (client.x - root.left - fit.left) / fit.scale,
  y: (client.y - root.top - fit.top) / fit.scale,
});

const holds = (box: Box, { x, y }: Point) =>
  x >= box.x && x < box.x + box.width && y >= box.y && y < box.y + box.height;

// Whole degrees from -180 to 180, never -0
const angle = (degrees: number) =>
  Math.round(((((degrees + 180) % 360) + 360) % 360) - 180) || 0;

const centerOf = (box: Box): Point => ({
  x: box.x + box.width / 2,
  y: box.y + box.height / 2,
});

/**
 * A group's frame: the smallest box, turned by the group's rotation, around
 * its elements as they show. Null without any.
 */
export function groupFrame(
  elements: Turned[],
  rotation: number,
): Turned | null {
  if (elements.length === 0) return null;
  // Every element's corners, turned back into the frame's sides
  const corners = elements.flatMap((e) => {
    const center = centerOf(e);
    return [-1, 1].flatMap((sx) =>
      [-1, 1].map((sy) => {
        const p = turn(
          { x: (sx * e.width) / 2, y: (sy * e.height) / 2 },
          e.rotation,
        );
        return turn({ x: center.x + p.x, y: center.y + p.y }, -rotation);
      }),
    );
  });
  const xs = corners.map((p) => p.x);
  const ys = corners.map((p) => p.y);
  const [left, right] = [Math.min(...xs), Math.max(...xs)];
  const [top, bottom] = [Math.min(...ys), Math.max(...ys)];
  const center = turn(
    { x: (left + right) / 2, y: (top + bottom) / 2 },
    rotation,
  );
  const width = right - left;
  const height = bottom - top;
  return {
    x: center.x - width / 2,
    y: center.y - height / 2,
    width,
    height,
    rotation,
  };
}

/**
 * The elements moved, scaled and turned from one frame of their group to
 * another, in whole px and degrees: each keeps its place in the frame, and
 * its sides scale as much as the frame's do along them.
 */
export function reframe<E extends Turned>(
  elements: E[],
  from: Turned,
  to: Turned,
): E[] {
  const sx = from.width ? to.width / from.width : 1;
  const sy = from.height ? to.height / from.height : 1;
  const was = centerOf(from);
  const now = centerOf(to);
  return elements.map((e) => {
    const center = centerOf(e);
    const local = turn(
      { x: center.x - was.x, y: center.y - was.y },
      -from.rotation,
    );
    const at = turn({ x: local.x * sx, y: local.y * sy }, to.rotation);
    // Its own sides, turned in the frame
    const own = ((e.rotation - from.rotation) * Math.PI) / 180;
    const cos = Math.cos(own);
    const sin = Math.sin(own);
    const width = e.width * Math.hypot(sx * cos, sy * sin);
    const height = e.height * Math.hypot(sx * sin, sy * cos);
    return {
      ...e,
      ...roundBox({
        x: now.x + at.x - width / 2,
        y: now.y + at.y - height / 2,
        width,
        height,
      }),
      rotation: angle(e.rotation + to.rotation - from.rotation),
    };
  });
}

/**
 * The elements mirrored across their group's frame, left to right or top to
 * bottom along its sides: each flips that way, and turns the other way.
 */
export function flipInFrame<
  E extends Turned & { flip_x: boolean; flip_y: boolean },
>(elements: E[], frame: Turned, key: "flip_x" | "flip_y"): E[] {
  const middle = centerOf(frame);
  return elements.map((e) => {
    const center = centerOf(e);
    const local = turn(
      { x: center.x - middle.x, y: center.y - middle.y },
      -frame.rotation,
    );
    const at = turn(
      key === "flip_x"
        ? { x: -local.x, y: local.y }
        : { x: local.x, y: -local.y },
      frame.rotation,
    );
    const next = {
      ...e,
      x: Math.round(middle.x + at.x - e.width / 2),
      y: Math.round(middle.y + at.y - e.height / 2),
      rotation: angle(2 * frame.rotation - e.rotation),
    };
    next[key] = !e[key];
    return next;
  });
}

/**
 * What a click on the canvas picks: the front-most element whose box, turned,
 * holds the point, skipping the locked groups and elements (`locked` holds
 * both ids), null for none. Hidden ones aren't in the view.
 */
export function pickElement(
  view: StudioView,
  locked: ReadonlySet<string>,
  point: Point,
): string | null {
  for (const layer of view.layers.toReversed()) {
    if (locked.has(layer.id)) continue;
    const element = layer.elements.findLast(
      (e) => !locked.has(e.id) && holdsTurned(e, point),
    );
    if (element) return element.id;
  }
  return null;
}

/**
 * The embed whose preview plays, the front-most under the pointer, null for
 * none. Unlike a click, it also finds a locked one, and one under a picture.
 */
export const embedAt = (view: StudioView, point: Point): string | null =>
  view.layers
    .flatMap((layer) => layer.elements)
    .findLast((e) => e.kind === "overlay" && holdsTurned(e, point))?.id ?? null;

/** The box a drag spans from one point to another. */
export const spanOf = (a: Point, b: Point): Box => ({
  x: Math.min(a.x, b.x),
  y: Math.min(a.y, b.y),
  width: Math.abs(a.x - b.x),
  height: Math.abs(a.y - b.y),
});

/**
 * The elements a box select touches, back to front: each one by how it
 * shows (`extent`), edges touching too. Locked elements and those of locked
 * groups are left out, as picking leaves them.
 */
export function touching(
  view: StudioView,
  locked: ReadonlySet<string>,
  box: Box,
): string[] {
  return view.layers
    .filter((layer) => !locked.has(layer.id))
    .flatMap((layer) => layer.elements)
    .filter((element) => {
      if (locked.has(element.id)) return false;
      const shown = extent(element);
      return (
        shown.x <= box.x + box.width &&
        box.x <= shown.x + shown.width &&
        shown.y <= box.y + box.height &&
        box.y <= shown.y + shown.height
      );
    })
    .map((element) => element.id);
}

/**
 * The overlay as a step of the history had it, with the editor's view as it
 * is now, which Undo leaves alone: each of its groups folded as now, and its
 * rulers shown or not as now.
 */
export function withView(
  overlay: StudioOverlay,
  now: StudioOverlay,
): StudioOverlay {
  const folded = new Map(
    now.items.flatMap((item) =>
      item.kind === "group" ? [[item.id, item.folded] as const] : [],
    ),
  );
  return {
    ...overlay,
    rulers: now.rulers,
    items: overlay.items.map((item) => {
      if (item.kind !== "group") return item;
      const fold = folded.get(item.id) ?? item.folded;
      return fold === item.folded ? item : { ...item, folded: fold };
    }),
  };
}

/**
 * A copy of a group or an element to paste, with new ids (they're unique
 * across both), moved `by` px right and down: a group's elements with it,
 * in both views.
 */
export function copyItem(item: StudioItem, by: number): StudioItem {
  const moved = (element: StudioElement): StudioElement => ({
    ...element,
    id: crypto.randomUUID(),
    x: element.x + by,
    y: element.y + by,
    other: element.other && {
      ...element.other,
      x: element.other.x + by,
      y: element.other.y + by,
    },
  });
  return item.kind === "group"
    ? { ...item, id: crypto.randomUUID(), elements: item.elements.map(moved) }
    : moved(item);
}

// The canvas's zooms, in screen px per canvas px, that its buttons and keys
// step through. Ctrl and the wheel go anywhere between the first and last.
const ZOOMS = [0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4];
const MIN_ZOOM = ZOOMS[0];
const MAX_ZOOM = ZOOMS[ZOOMS.length - 1];

export const clampZoom = (scale: number) =>
  Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, scale));

/** The next zoom in (1) or out (-1) from a scale, null past the last. */
export function zoomStep(scale: number, by: 1 | -1): number | null {
  // A hair's room, so a scale on a step goes on to the next one
  const next =
    by > 0
      ? ZOOMS.find((zoom) => zoom > scale * 1.001)
      : ZOOMS.findLast((zoom) => zoom < scale / 1.001);
  return next ?? null;
}

// Canvas px between a ruler's numbers: the first of these that leaves this
// many screen px between them
const RULER_STEPS = [20, 50, 100, 200, 500, 1000];
const RULER_GAP = 60;

export type RulerTick = {
  // Screen px from the ruler's start
  at: number;
  // Canvas px from the canvas's edge
  value: number;
  // A number's tick is the longest, then the one halfway between numbers
  size: "number" | "half" | "tick";
};

/**
 * A ruler's ticks along its length, in screen px, with the canvas's edge
 * `origin` px from its start (negative once it scrolled past): a number every
 * so many canvas px, fewer the further it's zoomed out, and a tick every
 * tenth of that.
 */
export function rulerTicks(
  origin: number,
  scale: number,
  length: number,
): RulerTick[] {
  if (!(scale > 0) || length <= 0) return [];
  const step =
    RULER_STEPS.find((s) => s * scale >= RULER_GAP) ??
    RULER_STEPS[RULER_STEPS.length - 1];
  const gap = (step / 10) * scale;
  const ticks: RulerTick[] = [];
  for (let i = Math.ceil(-origin / gap) || 0; origin + i * gap <= length; i++) {
    ticks.push({
      at: origin + i * gap,
      value: (i * step) / 10,
      size: i % 10 === 0 ? "number" : i % 5 === 0 ? "half" : "tick",
    });
  }
  return ticks;
}

// A guide's axis: a vertical guide sits at an x, a horizontal one at a y
export type Axis = "x" | "y";
export const AXES = ["x", "y"] as const;

// A line a drag can stick to, in px of the canvas: where it crosses its
// axis, and how far it runs along the other one, for the rose line that
// shows it. A guide runs the whole view.
export type SnapLine = { at: number; from: number; to: number };
export type SnapLines = Record<Axis, SnapLine[]>;
// A rose line on the canvas: a line a box meets, across the box too
export type MetLine = SnapLine & { axis: Axis };

// A box's edges and middle on an axis, each running along the box
const linesOf = (box: Box, axis: Axis): SnapLine[] => {
  const [start, size, from, length] =
    axis === "x"
      ? [box.x, box.width, box.y, box.height]
      : [box.y, box.height, box.x, box.width];
  return [start, start + size / 2, start + size].map((at) => ({
    at,
    from,
    to: from + length,
  }));
};

/**
 * What a drag can stick to: the canvas's edges and middle, each box's as it
 * shows (a turned one by its extent), and the guides, null for none.
 */
export function snapLines(
  canvas: { width: number; height: number },
  boxes: Turned[],
  guides: StudioGuides | null,
): SnapLines {
  const shown = [{ x: 0, y: 0, ...canvas }, ...boxes.map(extent)];
  const lines = (axis: Axis) => [
    ...shown.flatMap((box) => linesOf(box, axis)),
    ...(guides?.[axis] ?? []).map((at) => ({
      at,
      from: -Infinity,
      to: Infinity,
    })),
  ];
  return { x: lines("x"), y: lines("y") };
}

// How far to move so the nearest of the points meets the nearest line, 0
// when none is within reach
function stick(points: number[], lines: SnapLine[], reach: number): number {
  let shift = 0;
  let nearest = reach;
  for (const { at } of lines) {
    for (const point of points) {
      const gap = Math.abs(at - point);
      if (gap <= nearest) {
        nearest = gap;
        shift = at - point;
      }
    }
  }
  return shift;
}

/**
 * How far to move a box, on each axis, for its nearest edge or middle as it
 * shows to meet a line within reach.
 */
export function snapBox(box: Turned, lines: SnapLines, reach: number): Point {
  const shown = extent(box);
  const at = (axis: Axis) => linesOf(shown, axis).map((line) => line.at);
  return {
    x: stick(at("x"), lines.x, reach),
    y: stick(at("y"), lines.y, reach),
  };
}

/** How far to move a point, on each axis, to meet a line within reach. */
export const snapPoint = (
  point: Point,
  lines: SnapLines,
  reach: number,
): Point => ({
  x: stick([point.x], lines.x, reach),
  y: stick([point.y], lines.y, reach),
});

/**
 * The rose lines for a box: each of its edges and middle, as it shows, that
 * meets a line within half a px, across the box and everything it meets
 * there.
 */
export function metLines(box: Turned, lines: SnapLines): MetLine[] {
  const shown = extent(box);
  return AXES.flatMap((axis) =>
    linesOf(shown, axis).flatMap((own) => {
      const met = lines[axis].filter(
        (line) => Math.abs(line.at - own.at) < 0.5,
      );
      if (met.length === 0) return [];
      return [
        {
          axis,
          at: own.at,
          from: Math.min(own.from, ...met.map((line) => line.from)),
          to: Math.max(own.to, ...met.map((line) => line.to)),
        },
      ];
    }),
  );
}

/** Where a corner of a box is on the canvas, turned with it. */
export function cornerOf(box: Turned, corner: Corner): Point {
  const { x, y } = turn(
    {
      x: (corner.endsWith("w") ? -box.width : box.width) / 2,
      y: (corner.startsWith("n") ? -box.height : box.height) / 2,
    },
    box.rotation,
  );
  return { x: box.x + box.width / 2 + x, y: box.y + box.height / 2 + y };
}

const OPPOSITE: Record<Corner, Corner> = {
  nw: "se",
  ne: "sw",
  sw: "ne",
  se: "nw",
};

/**
 * A corner drag's move (dx, dy), in px of the canvas, changed so the corner
 * sticks to a line within reach: `resized` is the box the drag gives as it
 * is. With `even` (Link on) the corner keeps to the box's diagonal, so it
 * sticks on the nearer axis only.
 */
export function stickCorner(
  box: Turned,
  resized: Turned,
  corner: Corner,
  move: Point,
  lines: SnapLines,
  reach: number,
  even: boolean,
): Point {
  const shift = snapPoint(cornerOf(resized, corner), lines, reach);
  if (!even) return { x: move.x + shift.x, y: move.y + shift.y };
  const far = cornerOf(box, corner);
  const near = cornerOf(box, OPPOSITE[corner]);
  const diagonal = { x: far.x - near.x, y: far.y - near.y };
  const axis =
    !shift.y || (shift.x && Math.abs(shift.x) <= Math.abs(shift.y)) ? "x" : "y";
  if (!shift[axis] || !diagonal[axis]) return move;
  // Along the diagonal, as far as it takes the corner to the line
  const along = shift[axis] / diagonal[axis];
  return { x: move.x + along * diagonal.x, y: move.y + along * diagonal.y };
}

/** The guide nearest a point within reach, by its axis and place. */
export function nearGuide(
  point: Point,
  guides: StudioGuides,
  reach: number,
): { axis: Axis; index: number } | null {
  let found: { axis: Axis; index: number } | null = null;
  let nearest = reach;
  for (const axis of AXES) {
    for (const [index, at] of guides[axis].entries()) {
      const gap = Math.abs(point[axis] - at);
      if (gap <= nearest) {
        nearest = gap;
        found = { axis, index };
      }
    }
  }
  return found;
}

/**
 * The guides with one moved to `at`, added (`index` null) or taken away
 * (`at` null).
 */
export function withGuide(
  guides: StudioGuides,
  axis: Axis,
  index: number | null,
  at: number | null,
): StudioGuides {
  const lines = [...guides[axis]];
  if (index === null) {
    if (at !== null) lines.push(at);
  } else if (at === null) {
    lines.splice(index, 1);
  } else {
    lines[index] = at;
  }
  return axis === "x" ? { ...guides, x: lines } : { ...guides, y: lines };
}

/**
 * Where a dragged guide goes: whole px, on the nearest line within reach.
 * Never -0, which JSON brings back as 0.
 */
export const guideAt = (value: number, lines: SnapLine[], reach: number) =>
  Math.round(value + stick([value], lines, reach)) || 0;

// A picture's own size
export type Size = { width: number; height: number };
// Mirrored left to right, and top to bottom
type Flips = { flip_x: boolean; flip_y: boolean };
// An element with a picture, as far as cropping it goes
type Pictured = Turned & Flips & { crop: StudioCrop };
// Where a crop is: all of the picture and the part it keeps, in its
// element's box's own px from its top left corner, unturned
export type CropFrames = { picture: Box; frame: Box };

// A crop that keeps all of the picture
export const WHOLE: StudioCrop = { left: 0, top: 0, right: 0, bottom: 0 };

/**
 * Where a picture shows in its element's box: all of it, and the part its
 * crop keeps, which fits the box as contain fits a whole picture. A flip
 * shows a crop's left side on the right.
 */
export function pictureFrames(element: Pictured, own: Size): CropFrames {
  const { left, top, right, bottom } = element.crop;
  const kept = {
    width: (1 - left - right) * own.width,
    height: (1 - top - bottom) * own.height,
  };
  const scale = Math.min(
    element.width / kept.width,
    element.height / kept.height,
  );
  const frame = {
    x: (element.width - kept.width * scale) / 2,
    y: (element.height - kept.height * scale) / 2,
    width: kept.width * scale,
    height: kept.height * scale,
  };
  const width = own.width * scale;
  const height = own.height * scale;
  return {
    picture: {
      x: frame.x - (element.flip_x ? right : left) * width,
      y: frame.y - (element.flip_y ? bottom : top) * height,
      width,
      height,
    },
    frame,
  };
}

/** The part of the picture a crop keeps, wherever the picture is. */
export function frameOf(picture: Box, crop: StudioCrop, flips: Flips): Box {
  return {
    x: picture.x + (flips.flip_x ? crop.right : crop.left) * picture.width,
    y: picture.y + (flips.flip_y ? crop.bottom : crop.top) * picture.height,
    width: (1 - crop.left - crop.right) * picture.width,
    height: (1 - crop.top - crop.bottom) * picture.height,
  };
}

// A share to 4 decimals, between 0 and 1, never -0
const share = (n: number) =>
  Math.min(1, Math.max(0, Math.round(n * 10000) / 10000)) || 0;

/** The crop that keeps a frame of the picture, its sides to 4 decimals. */
export function cropOf(picture: Box, frame: Box, flips: Flips): StudioCrop {
  const before = {
    x: (frame.x - picture.x) / picture.width,
    y: (frame.y - picture.y) / picture.height,
  };
  const after = {
    x: (picture.x + picture.width - frame.x - frame.width) / picture.width,
    y: (picture.y + picture.height - frame.y - frame.height) / picture.height,
  };
  return {
    left: share(flips.flip_x ? after.x : before.x),
    top: share(flips.flip_y ? after.y : before.y),
    right: share(flips.flip_x ? before.x : after.x),
    bottom: share(flips.flip_y ? before.y : after.y),
  };
}

/**
 * A rect in an element's box's own px, unturned, as a box on the canvas: its
 * middle turned with the element around the box's middle.
 */
export function boxOn(element: Turned, local: Box): Turned {
  const middle = turn(
    {
      x: local.x + local.width / 2 - element.width / 2,
      y: local.y + local.height / 2 - element.height / 2,
    },
    element.rotation,
  );
  return {
    x: element.x + element.width / 2 + middle.x - local.width / 2,
    y: element.y + element.height / 2 + middle.y - local.height / 2,
    width: local.width,
    height: local.height,
    rotation: element.rotation,
  };
}

/**
 * An element's box and crop for a new crop, its picture kept where it shows
 * and as big: the box, in whole px, becomes the part the crop keeps.
 */
export function recrop(
  element: Pictured,
  own: Size,
  crop: StudioCrop,
): Box & { crop: StudioCrop } {
  const { picture } = pictureFrames(element, own);
  return { ...roundBox(boxOn(element, frameOf(picture, crop, element))), crop };
}

/**
 * An element's other box (both_views) for a new crop, recropped as recrop
 * does the shown one: the crop is shared, so without it the other view would
 * keep the old shape and show the picture letterboxed. Null in one view. An
 * embed's whole is its box uncropped, so the other view's is its own box's,
 * not `own` (the shown one's).
 */
export function recropOther(
  element: Pictured & {
    kind: StudioElementKind;
    other: StudioOtherBox | null;
  },
  own: Size,
  crop: StudioCrop,
): StudioOtherBox | null {
  if (!element.other) return null;
  const box = { ...element, ...element.other };
  const whole = element.kind === "overlay" ? embedSize(box, box.crop) : own;
  const { x, y, width, height } = recrop(box, whole, crop);
  return { ...element.other, x, y, width, height };
}

// The crop frame's handles: its corners and its sides' middles
export const CROP_SIDES = ["nw", "n", "ne", "e", "se", "s", "sw", "w"] as const;
export type CropSide = (typeof CROP_SIDES)[number];

// The least a crop keeps across and down, in px of the canvas
const CROP_MIN = 8;

const clamp = (n: number, min: number, max: number) =>
  Math.min(max, Math.max(min, n));

/**
 * A crop dragged by (dx, dy) px of the canvas from where it began, the move
 * turned back into its box's own axes. A side or corner moves the frame's
 * sides, within the picture and at least CROP_MIN apart; none, a press inside
 * the frame, moves the picture under it, which keeps the frame inside.
 */
export function cropDrag(
  from: CropFrames,
  side: CropSide | null,
  dx: number,
  dy: number,
  rotation: number,
): CropFrames {
  const along = turn({ x: dx, y: dy }, -rotation);
  const { picture, frame } = from;
  if (side === null) {
    return {
      picture: {
        ...picture,
        x: clamp(
          picture.x + along.x,
          frame.x + frame.width - picture.width,
          frame.x,
        ),
        y: clamp(
          picture.y + along.y,
          frame.y + frame.height - picture.height,
          frame.y,
        ),
      },
      frame,
    };
  }
  let left = frame.x;
  let top = frame.y;
  let right = frame.x + frame.width;
  let bottom = frame.y + frame.height;
  if (side.includes("w")) {
    left = clamp(left + along.x, picture.x, right - CROP_MIN);
  }
  if (side.includes("e")) {
    right = clamp(right + along.x, left + CROP_MIN, picture.x + picture.width);
  }
  if (side.includes("n")) {
    top = clamp(top + along.y, picture.y, bottom - CROP_MIN);
  }
  if (side.includes("s")) {
    bottom = clamp(
      bottom + along.y,
      top + CROP_MIN,
      picture.y + picture.height,
    );
  }
  return {
    picture,
    frame: { x: left, y: top, width: right - left, height: bottom - top },
  };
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
