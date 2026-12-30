import { z } from "zod";
import { PLATFORMS, TOKIO_EVENTS } from "../types/connector";
import {
  AlertClipSchema,
  AlertTtsSchema,
  CUT,
  GAMES_OVERLAY_MAX_COLUMNS,
  isRecord,
  kicksRow,
  MAX_TRIGGERS,
  MOD_GAMES,
  TriggerSchema,
} from "./profile";
import { isWebPageURL } from "../util/web";
import { ColorSchema, FONT_MAX_LENGTH } from "./timer";

// Overlay Studio's canvases, in px: one browser source each
export const STUDIO_SIZES = {
  portrait: { width: 1080, height: 1920 },
  landscape: { width: 1920, height: 1080 },
} as const;

// What an element draws
export const STUDIO_KINDS = [
  "text",
  "media",
  "sound",
  "camera",
  "gift",
  "emote",
  "shape",
  "viewer",
  "bar",
  "list",
  "overlay",
] as const;

// Always on screen; shows on its trigger for `seconds`; always on screen and
// plays its animation on its trigger; or always on screen and plays its loop
// over and over, with no trigger
export const STUDIO_WHEN = ["always", "event", "animate", "loop"] as const;

// How an element that shows on an event comes in, and how it leaves when
// its seconds end. "slide" slides up, as older files saved it.
export const STUDIO_ENTRANCES = [
  "fade",
  "pop",
  "slide",
  "slide-down",
  "slide-left",
  "slide-right",
  "zoom",
  "drop",
  "spin",
  "flip",
  "wipe",
  "blur",
] as const;

// What an element that moves on an event plays, once per event
export const STUDIO_ANIMATIONS = [
  "bounce",
  "shake",
  "pulse",
  "wiggle",
  "spin",
  "flip",
  "jump",
  "swing",
  "tada",
  "heartbeat",
  "flash",
  "jelly",
] as const;

// What an element that moves all the time plays, over and over
export const STUDIO_LOOPS = [
  "float",
  "breathe",
  "spin",
  "sway",
  "hop",
  "drift",
] as const;

// A text's alignment in its box
const STUDIO_ALIGNS = ["left", "center", "right"] as const;

// What a shape element draws, filling its box
export const STUDIO_SHAPES = [
  "rectangle",
  "ellipse",
  "polygon",
  "star",
  "arrow",
  "heart",
  "bubble",
] as const;

// What a list shows a row of: this LIVE's top gifters in their platform's
// money, its top sub gifters (Twitch, YouTube, Kick), or its newest
// followers, gifts or chat messages
export const STUDIO_LIST_SOURCES = [
  "gifters",
  "giftsubs",
  "followers",
  "gifts",
  "chat",
] as const;

// The games whose overlay an element can frame, in the Games page's order.
// Not ROBLOX_GAMES while that page hides them: MCP's describe lists these.
export const STUDIO_GAMES = ["minecraft", ...MOD_GAMES] as const;

// The most groups an overlay holds
export const STUDIO_MAX_GROUPS = 100;
// The most elements an overlay holds, in groups or on their own: each
// autosave rewrites the whole store
export const STUDIO_MAX_ELEMENTS = 100;
// The longest text a text element holds
export const STUDIO_TEXT_MAX_LENGTH = 500;
// The longest overlay, group or element name
export const STUDIO_NAME_MAX_LENGTH = 60;
// The most seconds an element that shows on an event stays
export const STUDIO_MAX_SECONDS = 60;
// The largest text size, in px of the canvas
export const STUDIO_MAX_FONT_SIZE = 400;
// The widest shape border, in px of the canvas
export const STUDIO_MAX_BORDER = 100;
// The widest text outline, in px of the canvas
export const STUDIO_MAX_OUTLINE = 40;
// The softest shadow, and the farthest it falls, in px of the canvas
export const STUDIO_MAX_SHADOW_BLUR = 100;
export const STUDIO_MAX_SHADOW_OFFSET = 200;
// The strongest blur, in px of the canvas
export const STUDIO_MAX_BLUR = 50;
// The most sides a polygon has, and points a star
export const STUDIO_MAX_CORNERS = 12;
// The most guides an overlay keeps across, and as many down
export const STUDIO_MAX_GUIDES = 50;
// The longest camera id or name a camera element keeps
export const STUDIO_CAMERA_MAX_LENGTH = 256;
// The longest wait between a trigger and what it plays, in seconds
export const STUDIO_MAX_DELAY = 10;
// The longest queue_length an element or group takes
export const STUDIO_MAX_QUEUE = 100;
// The most counters an overlay keeps, and the longest name one takes
export const STUDIO_MAX_COUNTERS = 10;
export const STUDIO_COUNTER_NAME_MAX_LENGTH = 24;
// The most rows a list shows: main keeps as many of each source
export const STUDIO_MAX_LIST_ROWS = 10;
// The widest gap between a list's rows, in px of the canvas
export const STUDIO_MAX_LIST_GAP = 200;

// The sizes a camera element's stream can come in, the smallest first: two
// elements showing one camera share the larger one's
export const STUDIO_CAMERA_QUALITIES = ["720p", "1080p"] as const;

// A library file's basename: never a path
const BasenameSchema = z
  .string()
  .refine((file) => !/[/\\]/.test(file) && !file.includes(".."));

// A media library file's basename, "" for none
const LibraryFileSchema = BasenameSchema.default("");

// A counter's or a LIVE number's name, as a text writes it in braces: word
// characters only, so a counter is never refused while its name is typed
// (the editor drops the rest) and {name} finds it
const NumberNameSchema = z
  .string()
  .regex(/^\w*$/)
  .max(STUDIO_COUNTER_NAME_MAX_LENGTH);

// Overlay Studio's own trigger, not a live event: a LIVE number or one of
// the overlay's counters reaching goal, once per LIVE
export const GOAL_TRIGGER = "tokio:studio:goal";
const GoalTriggerSchema = z.object({
  type: z.literal(GOAL_TRIGGER),
  // A STUDIO_NUMBERS name but uptime, or a counter's
  number: NumberNameSchema.default("likes"),
  goal: z.number().int().min(1).default(1000),
});

// What an element or a group reacts to: an alert's trigger, or a goal.
// Alerts and game actions keep TriggerSchema.
export const StudioTriggerSchema = z.discriminatedUnion("type", [
  TriggerSchema,
  GoalTriggerSchema,
]);

// How an element or a group reacts to the LIVE, and moves. Nothing here or
// below trims, clamps or rounds: useAutosave settles a save only when main's
// echo deep-equals what it sent.
const REACTION = {
  when: z.enum(STUDIO_WHEN).default("always"),
  // Its type and gifts have no defaults
  trigger: z.preprocess(kicksRow, StudioTriggerSchema).prefault({
    type: TOKIO_EVENTS.FOLLOW,
    gifts: [],
  }),
  // The others it reacts to as well, kept apart from trigger so an older
  // Tokio still reacts to the first
  also_triggers: z
    .array(z.preprocess(kicksRow, StudioTriggerSchema))
    .max(MAX_TRIGGERS - 1)
    .default([]),
  // Seconds between a trigger and what it plays
  delay: z.number().min(0).max(STUDIO_MAX_DELAY).default(0),
  // On Like, it reacts each time the likes of all viewers pass another
  // likes_every, as game actions and the timer count them
  likes_every: z.number().int().min(1).default(100),
  // On stream, the most events that wait their turn while it shows on an
  // event, newer ones dropped. 0 is no limit, but a Like's react still
  // stops at the stage's LIKE_QUEUE.
  queue_length: z.number().int().min(0).max(STUDIO_MAX_QUEUE).default(0),
  seconds: z.number().min(1).max(STUDIO_MAX_SECONDS).default(5),
  entrance: z.enum(STUDIO_ENTRANCES).default("pop"),
  exit: z.enum(STUDIO_ENTRANCES).default("fade"),
  animation: z.enum(STUDIO_ANIMATIONS).default("bounce"),
  // Its loop. Not `loop`, which a media element's video has.
  idle: z.enum(STUDIO_LOOPS).default("float"),
};

// A box, in px of the canvas, from its top left corner
const BOX = {
  x: z.number(),
  y: z.number(),
  width: z.number().min(1),
  height: z.number().min(1),
};

// An element's or a group's turn and look
const TURN = {
  // Degrees clockwise, around its center
  rotation: z.number().min(-180).max(180).default(0),
  // Mirrored left to right, and top to bottom, along its own sides
  flip_x: z.boolean().default(false),
  flip_y: z.boolean().default(false),
  opacity: z.number().min(0).max(1).default(1),
};

// The least room an embed's page gets, in its own px: a box with less, or
// more, zooms the page instead of laying it out again. Not whole px, so any
// zoom typed in reads back the same.
const StudioViewportSchema = z.object({
  width: z.number().positive(),
  height: z.number().positive(),
});

// An element's box on its overlay's other canvas (both_views): its own
// place, size, turn, flips and hiding there
const StudioOtherBoxSchema = z.object({
  ...BOX,
  rotation: z.number().min(-180).max(180),
  flip_x: z.boolean(),
  flip_y: z.boolean(),
  hidden: z.boolean(),
  // An overlay element's own there, which one saved before it lacks
  viewport: StudioViewportSchema.nullable().optional(),
});

// Every kind's box and reaction
const ELEMENT = {
  id: z.string().min(1),
  // Its name in the editor, empty for what it shows. Not `name`, which is a
  // media element's file name.
  label: z.string().max(STUDIO_NAME_MAX_LENGTH).default(""),
  ...BOX,
  ...TURN,
  // A drop shadow behind what it shows, a glow with no offset, in px of the
  // canvas: it falls the same way however the element turns
  shadow: z.boolean().default(false),
  shadow_color: ColorSchema.default("#000000b3"),
  shadow_blur: z.number().min(0).max(STUDIO_MAX_SHADOW_BLUR).default(16),
  shadow_x: z
    .number()
    .min(-STUDIO_MAX_SHADOW_OFFSET)
    .max(STUDIO_MAX_SHADOW_OFFSET)
    .default(0),
  shadow_y: z
    .number()
    .min(-STUDIO_MAX_SHADOW_OFFSET)
    .max(STUDIO_MAX_SHADOW_OFFSET)
    .default(8),
  // px of the canvas, 0 for none
  blur: z.number().min(0).max(STUDIO_MAX_BLUR).default(0),
  // The editor's canvas can't pick, move, resize or rotate it
  locked: z.boolean().default(false),
  // Off the canvas and the stream
  hidden: z.boolean().default(false),
  // Its box on the other canvas, null in a one-view overlay
  other: StudioOtherBoxSchema.nullable().default(null),
  ...REACTION,
};

// A text's or a shape's color fading into gradient_color, at gradient_angle
// degrees as CSS turns them: 90 runs left to right
const GRADIENT = {
  gradient: z.boolean().default(false),
  gradient_color: ColorSchema.default("#f43f5e"),
  gradient_angle: z.number().min(0).max(360).default(90),
};

// What a picture keeps of itself: fractions of its own width and height cut
// from each side, which can't meet
const StudioCropSchema = z
  .object({
    left: z.number().min(0).max(1).default(0),
    top: z.number().min(0).max(1).default(0),
    right: z.number().min(0).max(1).default(0),
    bottom: z.number().min(0).max(1).default(0),
  })
  .refine((crop) => crop.left + crop.right < 1 && crop.top + crop.bottom < 1);

// The kinds that crop and round: the pictures, and embeds
export type StudioPictureKind =
  "media" | "camera" | "gift" | "emote" | "viewer" | "overlay";

// A camera as the app's window lists it: its id there, and its name, which
// finds it when the id doesn't (ids differ per origin, as in a dev build)
const StudioCameraSchema = z.object({
  id: z.string().max(STUDIO_CAMERA_MAX_LENGTH),
  label: z.string().max(STUDIO_CAMERA_MAX_LENGTH),
});

// A picture's crop, and its corners' rounding as a % of the shorter side of
// what shows: at 50 it's round
const PICTURE = {
  crop: StudioCropSchema.prefault({}),
  rounding: z.number().min(0).max(50).default(0),
};

// One element, by kind
export const StudioElementSchema = z.discriminatedUnion("kind", [
  // Can hold the live numbers (STUDIO_NUMBERS) and, when it reacts, its
  // trigger's variables (ALERT_MESSAGE_VARIABLES)
  z.object({
    ...ELEMENT,
    kind: z.literal("text"),
    text: z.string().max(STUDIO_TEXT_MAX_LENGTH).default(""),
    // A font installed where the streaming app runs, Archivo when empty
    font: z.string().max(FONT_MAX_LENGTH).default(""),
    // px of the canvas
    size: z.number().min(1).max(STUDIO_MAX_FONT_SIZE).default(64),
    color: ColorSchema.default("#f1f5f9"),
    align: z.enum(STUDIO_ALIGNS).default("center"),
    bold: z.boolean().default(true),
    // A soft dark shadow that keeps it legible over bright video
    halo: z.boolean().default(true),
    ...GRADIENT,
    // A line around its letters, outside them, in px of the canvas
    outline: z.boolean().default(false),
    outline_color: ColorSchema.default("#18181b"),
    outline_width: z.number().min(1).max(STUDIO_MAX_OUTLINE).default(4),
    // % of its size, between letters and from line to line
    letter_spacing: z.number().min(-20).max(100).default(0),
    line_height: z.number().min(50).max(300).default(115),
    italic: z.boolean().default(false),
    // Shown in capitals; the text keeps the case it was typed in
    caps: z.boolean().default(false),
  }),
  // An image or video from the media library. A video plays its cut (CUT,
  // as an alert's), at its volume, and again from its start when it ends
  // while loop is on; an image ignores them.
  z.object({
    ...ELEMENT,
    ...PICTURE,
    ...CUT,
    kind: z.literal("media"),
    file: LibraryFileSchema,
    name: z.string().default(""),
    loop: z.boolean().default(true),
    volume: z.number().min(0).max(100).default(100),
  }),
  // A camera on this PC, live: Tokio's window captures it while a page shows
  // it. null is the system's default camera.
  z.object({
    ...ELEMENT,
    ...PICTURE,
    kind: z.literal("camera"),
    camera: StudioCameraSchema.nullable().default(null),
    quality: z.enum(STUDIO_CAMERA_QUALITIES).default("720p"),
  }),
  // A gift's picture, by its id in TikTok's or the custom gift list
  z.object({
    ...ELEMENT,
    ...PICTURE,
    kind: z.literal("gift"),
    gift: z.number().nullable().default(null),
  }),
  // A saved emote's picture
  z.object({
    ...ELEMENT,
    ...PICTURE,
    kind: z.literal("emote"),
    emote: z
      .object({
        id: z.string(),
        // The only URL an element saves, so only https
        image: z.url({ protocol: /^https$/ }),
      })
      .nullable()
      .default(null),
  }),
  z.object({
    ...ELEMENT,
    kind: z.literal("shape"),
    shape: z.enum(STUDIO_SHAPES).default("rectangle"),
    // A polygon's, and a star's
    sides: z.number().int().min(3).max(STUDIO_MAX_CORNERS).default(3),
    points: z.number().int().min(3).max(STUDIO_MAX_CORNERS).default(5),
    // Painted inside, unless fill is off, fading into gradient_color with
    // gradient on
    fill: z.boolean().default(true),
    color: ColorSchema.default("#18181b"),
    ...GRADIENT,
    // A line inside its edge, px of the canvas
    border: z.boolean().default(false),
    border_color: ColorSchema.default("#f1f5f9"),
    border_width: z.number().min(1).max(STUDIO_MAX_BORDER).default(4),
    // A rectangle's and a speech bubble's corners, px of the canvas
    radius: z.number().min(0).default(24),
  }),
  // The picture of the viewer who set off its trigger, or their initial: its
  // crop is the part of each viewer's picture that fills its circle, which
  // is round until its rounding says otherwise
  z.object({
    ...ELEMENT,
    ...PICTURE,
    kind: z.literal("viewer"),
    rounding: z.number().min(0).max(50).default(50),
  }),
  // A goal bar: a track that fills as far as a LIVE number or one of the
  // overlay's counters has come to its goal, full past it. Its words are a
  // text of their own.
  z.object({
    ...ELEMENT,
    kind: z.literal("bar"),
    // A STUDIO_NUMBERS name but uptime, or a counter's, as a goal watches;
    // 0 for one that's neither
    number: NumberNameSchema.default("likes"),
    goal: z.number().int().min(1).default(1000),
    // The fill's, fading into gradient_color across the whole track with
    // gradient on, so the second color shows as it fills
    color: ColorSchema.default("#f43f5e"),
    ...GRADIENT,
    gradient_color: ColorSchema.default("#f1f5f9"),
    track: ColorSchema.default("#18181bd9"),
    // Its corners, a % of its shorter side: at 50 it's a pill
    rounding: z.number().min(0).max(50).default(50),
    // Fills from the bottom up, not from the left
    vertical: z.boolean().default(false),
  }),
  // A row per viewer or event of its source, in a fixed layout: their
  // picture or initial, their name, then a chat's message, and a value on
  // the right (a gifter's coins, a gift's picture and count). Chat's newest
  // is at the bottom, the others' newest or biggest on top.
  z.object({
    ...ELEMENT,
    kind: z.literal("list"),
    source: z.enum(STUDIO_LIST_SOURCES).default("gifters"),
    // Whose top gifters or sub gifters the list shows: each platform's
    // currency is counted apart, and older overlays showed TikTok's
    platform: z.enum(PLATFORMS).default("tiktok"),
    // How many it shows at most
    rows: z.number().int().min(1).max(STUDIO_MAX_LIST_ROWS).default(5),
    // As a text's: a font installed where the streaming app runs, Archivo
    // when empty, and its size in px of the canvas
    font: z.string().max(FONT_MAX_LENGTH).default(""),
    size: z.number().min(1).max(STUDIO_MAX_FONT_SIZE).default(36),
    color: ColorSchema.default("#f1f5f9"),
    // The values', in Tokio's readout
    value_color: ColorSchema.default("#f43f5e"),
    // The viewers' pictures, or their initials, before their names
    pictures: z.boolean().default(true),
    // Between rows, in px of the canvas
    gap: z.number().min(0).max(STUDIO_MAX_LIST_GAP).default(16),
  }),
  // A sound from the sound library, cut as an alert's, or a message spoken
  // in its voice (with its trigger's variables), which wins when both are
  // set, as in alerts. It plays in the overlay at its volume; loop plays the
  // library sound again from its cut's start.
  z.object({
    ...ELEMENT,
    kind: z.literal("sound"),
    sound: AlertClipSchema.extend({ file: BasenameSchema.min(1) })
      .nullable()
      .default(null),
    tts: AlertTtsSchema.extend({
      message: z.string().max(STUDIO_TEXT_MAX_LENGTH),
    })
      .nullable()
      .default(null),
    loop: z.boolean().default(false),
    volume: z.number().min(0).max(100).default(100),
  }),
  // An installed overlay, an alert's overlay, the countdown timer, the polls
  // overlay or a game's overlay, framed at its own path, or a web page
  // (sandboxed, never same-origin with the Studio page)
  z.object({
    ...ELEMENT,
    ...PICTURE,
    kind: z.literal("overlay"),
    // null for one never resized: its page is as big as its box, unscaled
    viewport: StudioViewportSchema.nullable().default(null),
    source: z
      // One member per type, so a chain of ifs on type narrows to the last
      .discriminatedUnion("type", [
        z.object({ type: z.literal("installed"), id: z.string().min(1) }),
        z.object({
          type: z.literal("alert"),
          // The first one picked, for the profiles without a pick of their own
          id: z.string().min(1),
          // Each profile's pick, by its file, which a rename keeps: alerts
          // are a profile's, overlays every profile's
          profiles: z.record(z.string(), z.string().min(1)).default({}),
        }),
        z.object({ type: z.literal("timer") }),
        z.object({ type: z.literal("polls") }),
        z.object({
          type: z.literal("games"),
          // Overlays saved before it only framed Minecraft's
          game: z.enum(STUDIO_GAMES).default("minecraft"),
          // One column of the game's overlay (a row when it's horizontal),
          // null for all of them
          column: z
            .number()
            .int()
            .min(1)
            .max(GAMES_OVERLAY_MAX_COLUMNS)
            .nullable()
            .default(null),
        }),
        z.object({
          type: z.literal("url"),
          // "" until one is typed, which draws nothing
          url: z.string().refine((url) => url === "" || isWebPageURL(url)),
        }),
      ])
      .nullable()
      .default(null),
  }),
]);

// A group's own on its overlay's other canvas (both_views)
const StudioGroupOtherSchema = z.object({
  rotation: z.number().min(-180).max(180),
  flip_x: z.boolean(),
  flip_y: z.boolean(),
  hidden: z.boolean(),
});

// What a group holds besides its elements, which go back to front: the
// first is the back
const GROUP = {
  kind: z.literal("group"),
  id: z.string().min(1),
  // Empty while it's retyped
  name: z.string().max(STUDIO_NAME_MAX_LENGTH).default(""),
  // The editor's canvas can't pick, move, resize or rotate its elements
  locked: z.boolean().default(false),
  // Off the canvas and the stream
  hidden: z.boolean().default(false),
  // Its elements folded away in the editor's list
  folded: z.boolean().default(false),
  // The turn of its frame in the editor, which turns its elements with it,
  // and whether they were mirrored: the elements keep the result. Its
  // opacity is over its elements' own, on stream too.
  ...TURN,
  // Its frame's turn and flips, and its hiding, on the other canvas
  // (both_views), null in a one-view overlay
  other: StudioGroupOtherSchema.nullable().default(null),
  // As one, around its elements, which keep their own
  ...REACTION,
};

// A group of elements that stack, hide, lock, move and react together.
// Groups don't hold groups.
export const StudioGroupSchema = z.object({
  ...GROUP,
  elements: z.array(StudioElementSchema).default([]),
});

// What an overlay stacks: a group, or an element on its own
const StudioItemSchema = z.discriminatedUnion("kind", [
  StudioGroupSchema,
  StudioElementSchema,
]);

type Item = z.infer<typeof StudioItemSchema>;

// The caps, and every id in the overlay unique, its groups' and every
// element's both: the stage and the reactions find them by id
const fits = (items: Item[]) => {
  const groups = items.filter((item) => item.kind === "group");
  const elements = items.flatMap((item) =>
    item.kind === "group" ? item.elements : [item],
  );
  const ids = [...groups, ...elements].map((item) => item.id);
  return (
    groups.length <= STUDIO_MAX_GROUPS &&
    elements.length <= STUDIO_MAX_ELEMENTS &&
    new Set(ids).size === ids.length
  );
};

// The editor's guides, in px of the canvas, in the order they were added:
// where each vertical one crosses the top edge (x), and each horizontal one
// the left edge (y). Locked, the canvas can't add, move or remove them. The
// stream never shows them.
const StudioGuidesSchema = z.object({
  x: z.array(z.number()).max(STUDIO_MAX_GUIDES).default([]),
  y: z.array(z.number()).max(STUDIO_MAX_GUIDES).default([]),
  locked: z.boolean().default(false),
});

// A count of a trigger during the LIVE, which the overlay's texts show as
// {name}, and goals watch. A name that's empty, taken or a LIVE number's is
// the editor's to warn about, never refused here: main would refuse every
// autosave while it's typed.
const StudioCounterSchema = z.object({
  name: NumberNameSchema.default(""),
  trigger: z
    .preprocess(kicksRow, TriggerSchema)
    .prefault({ type: TOKIO_EVENTS.GIFT, gifts: [] }),
});

// A studio overlay, served at getStudioOverlayURL(id). The strict schema,
// for IPC and the store's mutators.
export const StudioOverlaySchema = z.object({
  // Its URL path and socket id
  id: z.uuid(),
  // Empty while it's retyped
  name: z.string().max(STUDIO_NAME_MAX_LENGTH).default(""),
  // Its first view, the one its plain URL shows
  size: z.enum(["portrait", "landscape"]).default("portrait"),
  // A second view on the other canvas, at its URL's ?view=: each element
  // and group keeps its box there in other. Not a third size: an older
  // Tokio would drop the overlay.
  both_views: z.boolean().default(false),
  // Which view's page plays the sound, with both: a stream that shows the
  // two would play it twice
  sound_view: z.enum(["both", "portrait", "landscape"]).default("both"),
  // The editor shows its rulers, and the guides with them
  rulers: z.boolean().default(false),
  guides: StudioGuidesSchema.prefault({}),
  // The other view's guides
  other_guides: StudioGuidesSchema.prefault({}),
  // Each counted from its LIVE's start
  counters: z.array(StudioCounterSchema).max(STUDIO_MAX_COUNTERS).default([]),
  // Its groups and the elements in none, back to front: the first is the
  // back
  items: z
    .array(StudioItemSchema)
    .max(STUDIO_MAX_GROUPS + STUDIO_MAX_ELEMENTS)
    .refine(fits)
    .default([]),
});

// Keeps the items that parse, so one bad item can't fail the store
const parsing =
  (schema: z.ZodType) =>
  (items: unknown): unknown =>
    Array.isArray(items)
      ? items.filter((item) => schema.safeParse(item).success)
      : items;

// The field, or its default where it doesn't parse
const orDefault = <T extends z.ZodType>(field: T) =>
  field.catch(() => field.parse(undefined));

// The store's group: drops an element that doesn't parse (a newer Tokio's
// kind after a downgrade, a hand edit) instead of the group, and takes the
// default for a reaction it can't read, as a newer Tokio's animation
const StoredStudioGroupSchema = z.object({
  ...GROUP,
  when: orDefault(REACTION.when),
  trigger: orDefault(REACTION.trigger),
  also_triggers: orDefault(REACTION.also_triggers),
  delay: orDefault(REACTION.delay),
  likes_every: orDefault(REACTION.likes_every),
  queue_length: orDefault(REACTION.queue_length),
  seconds: orDefault(REACTION.seconds),
  entrance: orDefault(REACTION.entrance),
  exit: orDefault(REACTION.exit),
  animation: orDefault(REACTION.animation),
  idle: orDefault(REACTION.idle),
  other: orDefault(GROUP.other),
  elements: z
    .preprocess(parsing(StudioElementSchema), z.array(StudioElementSchema))
    .default([]),
});

const StoredStudioItemSchema = z.discriminatedUnion("kind", [
  StoredStudioGroupSchema,
  StudioElementSchema,
]);

// An overlay saved before groups held its elements in layers: each layer
// is a group now, with its id, name, flags and elements. Layers that aren't
// a list stay what they were, so the overlay is dropped as before.
const withItems = (overlay: unknown): unknown =>
  isRecord(overlay) && !("items" in overlay) && "layers" in overlay
    ? {
        ...overlay,
        items: Array.isArray(overlay.layers)
          ? overlay.layers.map((layer) =>
              isRecord(layer) ? { ...layer, kind: "group" } : layer,
            )
          : overlay.layers,
      }
    : overlay;

// Fresh each time: the editor builds on what the store loads
const noGuides = () => ({ x: [], y: [], locked: false });

// Drops an item, or a counter, that still doesn't parse instead of the
// overlay, and the guides too
const StoredStudioOverlaySchema = z.preprocess(
  withItems,
  StudioOverlaySchema.extend({
    guides: StudioGuidesSchema.prefault({}).catch(noGuides),
    other_guides: StudioGuidesSchema.prefault({}).catch(noGuides),
    counters: z
      .preprocess(
        parsing(StudioCounterSchema),
        z.array(StudioCounterSchema).max(STUDIO_MAX_COUNTERS),
      )
      .catch(() => []),
    items: z
      .preprocess(
        parsing(StoredStudioItemSchema),
        z
          .array(StoredStudioItemSchema)
          .max(STUDIO_MAX_GROUPS + STUDIO_MAX_ELEMENTS)
          .refine(fits),
      )
      .default([]),
  }),
);

// settings.studio: drops an overlay that still doesn't parse instead of
// failing the store, which would reset every setting
export const StoredStudioOverlaysSchema = z.preprocess(
  parsing(StoredStudioOverlaySchema),
  z.array(StoredStudioOverlaySchema),
);

export type StudioOverlay = z.infer<typeof StudioOverlaySchema>;
export type StudioSoundView = StudioOverlay["sound_view"];
export type StudioCounter = z.infer<typeof StudioCounterSchema>;
export type StudioTrigger = z.infer<typeof StudioTriggerSchema>;
export type StudioGuides = z.infer<typeof StudioGuidesSchema>;
export type StudioViewport = z.infer<typeof StudioViewportSchema>;
export type StudioOtherBox = z.infer<typeof StudioOtherBoxSchema>;
export type StudioGroupOther = z.infer<typeof StudioGroupOtherSchema>;
export type StudioCrop = z.infer<typeof StudioCropSchema>;
export type StudioGroup = z.infer<typeof StudioGroupSchema>;
export type StudioItem = z.infer<typeof StudioItemSchema>;
export type StudioElement = z.infer<typeof StudioElementSchema>;
export type StudioElementKind = StudioElement["kind"];
// The element of one kind
export type StudioElementOf<K extends StudioElementKind> = Extract<
  StudioElement,
  { kind: K }
>;
export type StudioSize = StudioOverlay["size"];
export type StudioWhen = StudioElement["when"];
export type StudioEntrance = StudioElement["entrance"];
export type StudioExit = StudioElement["exit"];
export type StudioAnimation = StudioElement["animation"];
export type StudioIdle = StudioElement["idle"];
// How an element or a group moves, as its page draws it
export type StudioMotion = Pick<
  StudioElement,
  | "when"
  | "seconds"
  | "queue_length"
  | "entrance"
  | "exit"
  | "animation"
  | "idle"
>;
export type StudioAlign = StudioElementOf<"text">["align"];
export type StudioShape = StudioElementOf<"shape">["shape"];
export type StudioListSource = (typeof STUDIO_LIST_SOURCES)[number];
// What an overlay element frames
export type StudioSource = NonNullable<StudioElementOf<"overlay">["source"]>;
export type StudioAlertSource = Extract<StudioSource, { type: "alert" }>;
export type StudioCamera = z.infer<typeof StudioCameraSchema>;
export type StudioCameraQuality = (typeof STUDIO_CAMERA_QUALITIES)[number];
