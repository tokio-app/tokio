import { z } from "zod";
import {
  AlertTrigger,
  EMOTE_TRIGGER,
  PLATFORMS,
  TOKIO_EVENTS,
} from "../types/connector";
import { defaultAlertName, mediaKind } from "../util/alerts";
import { PollsSettingsSchema } from "./polls";
import { VIEWER_ROLES } from "./roles";
import { ColorSchema, FONT_MAX_LENGTH, TimerProfileSchema } from "./timer";

// A z.preprocess step that leaves out what a newer Tokio saved for a platform
// this one doesn't know, so it still loads: a list's platforms, or a record's
// keys (before its z.partialRecord) outside its key enum's options
export const knownPlatforms =
  (known: readonly string[] = PLATFORMS) =>
  (value: unknown): unknown => {
    if (Array.isArray(value)) return value.filter((p) => known.includes(p));
    if (!value || typeof value !== "object") return value;
    return Object.fromEntries(
      Object.entries(value).filter(([key]) => known.includes(key)),
    );
  };

// Twitch's, YouTube's or Kick's own rules: superfans are its subscribers or
// members, vips Twitch's and Kick's VIPs. One without them allows everyone
// (the user's call).
const PlatformPermissionsSchema = z.object({
  all: z.boolean().default(true),
  superfans: z.boolean().default(false),
  moderators: z.boolean().default(false),
  vips: z.boolean().default(false),
});

const OTHER_PLATFORMS = z.enum(PLATFORMS).exclude(["tiktok"]);

// The rules are TikTok's, which an older Tokio still reads, and platforms has
// the others'. The lists hold handles on any platform.
const PermissionsSchema = z.object({
  all: z.boolean(),
  followers: z.boolean(),
  superfans: z.boolean(),
  moderators: z.boolean(),
  level: z.object({
    enabled: z.boolean(),
    value: z.number().min(0),
  }),
  list: z.object({
    enabled: z.boolean(),
    white: z.array(z.string()),
    black: z.array(z.string()),
  }),
  platforms: z
    .preprocess(
      knownPlatforms(OTHER_PLATFORMS.options),
      z.partialRecord(OTHER_PLATFORMS, PlatformPermissionsSchema),
    )
    .default({}),
});

const MusicControl = z.object({
  enabled: z.boolean(),
  command: z.string(),
});

// Every live event (AppEvents) but Room Users can trigger an alert.
const LiveTriggerSchema = z
  .enum(TOKIO_EVENTS)
  .exclude(["CONNECTED", "DISCONNECTED", "MUSIC_PROCCESS_ENDED", "ROOM_USER"]);

const AlertTriggerSchema = z.union([
  LiveTriggerSchema,
  z.literal(EMOTE_TRIGGER),
]);

// Emote is listed right after Chat, the event it comes from.
export const ALERT_TRIGGERS = LiveTriggerSchema.options.flatMap(
  (trigger): AlertTrigger[] =>
    trigger === TOKIO_EVENTS.CHAT ? [trigger, EMOTE_TRIGGER] : [trigger],
);

// file is a basename inside the sounds folder
export const AlertSoundSchema = z.object({
  name: z.string(),
  file: z.string(),
});

// The part of a sound or video that plays, from start to end seconds. A null
// end plays to its end. Overlay Studio's videos are cut the same way.
export const CUT = {
  start: z.number().min(0).default(0),
  end: z.number().min(0).nullable().default(null),
};

// An alert's sound, cut, and an Overlay Studio sound element's
export const AlertClipSchema = AlertSoundSchema.extend(CUT);

// Seconds an alert's image or video shows at least, until changed, and the
// most it can be set to
export const MEDIA_DURATION = 5;
export const MEDIA_MAX_DURATION = 60;

// An image or video, file a basename inside the media folder. It stays on
// screen for duration seconds, or while the alert's sound plays if longer.
// A video plays its cut, images ignore it.
const AlertMediaSchema = AlertSoundSchema.extend({
  ...CUT,
  duration: z.number().min(1).max(MEDIA_MAX_DURATION),
  // A video's, apart from the alert's sound
  volume: z.number().min(0).max(100).default(100),
});

const VoiceSchema = z.object({
  // Empty for voices saved before the engines were combined, they keep
  // the provider that was selected in Settings then.
  engine: z.string().default(""),
  name: z.string(),
  lang: z.string(),
  // The engine's own id, empty for engines without one (see VoiceData).
  // Optional, so voices saved before it load as they are.
  id: z.string().optional(),
});

// An alert's message, and an Overlay Studio sound element's
export const AlertTtsSchema = z.object({
  voice: VoiceSchema,
  // Can hold the trigger's variables, see ALERT_MESSAGE_VARIABLES
  message: z.string(),
  speed: z.number().min(0.5).max(2),
  pitch: z.number().min(0.5).max(2),
});

export { VIEWER_ROLES } from "./roles";

// The most triggers an alert, or a Studio element or group, reacts to, its
// first included
export const MAX_TRIGGERS = 5;

// What an alert or a game action reacts to
export const TriggerSchema = z.object({
  type: AlertTriggerSchema,
  // Only used by gift triggers. Empty means any gift.
  gifts: z.array(z.number()),
  // Only used by gift triggers. Fires once for each gift sent, instead of
  // once when the viewer's streak ends.
  every_gift: z.boolean().default(false),
  // Only used by emote triggers. Empty means any emote.
  emotes: z.array(z.string()).default([]),
  // Only used by chat triggers. Empty means any message.
  keyword: z.string().default(""),
  // Only used by member and super fan join triggers. A handle or name, empty
  // means anyone.
  user: z.string().default(""),
  // The row's minimum in its event's unit, 0 for any: a gift's coins (the
  // streak's worth when it ends, or each gift's with every_gift), a cheer's
  // Bits, Kick's Kicks, a Super Chat's US dollars or a gift sub's count. Named
  // before the others had one, and kept for older files.
  min_coins: z.number().int().min(0).default(0),
  // The viewer has one of them. Empty means anyone, and events without a
  // viewer ignore it.
  roles: z.array(z.enum(VIEWER_ROLES)).default([]),
  // The platform whose event it takes, missing for any. One a newer Tokio
  // saved that this one doesn't know reads as any.
  platform: z.enum(PLATFORMS).optional().catch(undefined),
});

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * A Kick row saved while Kicks were gifts, as a Kicks row: Kick sends no
 * gifts since (the user's call), and its minimum was in Kicks already.
 */
export const kicksRow = (value: unknown): unknown =>
  isRecord(value) &&
  value.type === TOKIO_EVENTS.GIFT &&
  value.platform === "kick"
    ? { ...value, type: TOKIO_EVENTS.KICKS, gifts: [], every_gift: false }
    : value;

// Media saved before it had its own volume plays at the alert's, as it did.
// A video saved before cuts stops where its duration ended it, unless it
// matched the video's length (match_video, no longer saved).
const withSavedMedia = (alert: unknown) => {
  if (!isRecord(alert) || !isRecord(alert.media)) return alert;
  const { media } = alert;
  const video =
    typeof media.file === "string" && mediaKind(media.file) === "video";
  return {
    ...alert,
    media: {
      ...media,
      ...(!("volume" in media) && { volume: alert.volume }),
      ...(video &&
        !("start" in media) &&
        !media.match_video && { end: media.duration }),
    },
  };
};

// An alert as saved now, without the preprocess that reads older ones
export const AlertItemSchema = z.object({
  id: z.string(),
  // To find it by, see alertName
  name: z.string().default(""),
  // The alerts of one group share a queue, so they take turns. Only its name,
  // so a group lasts while an alert has it. "" for a queue of its own.
  group: z.string().trim().default(""),
  enabled: z.boolean(),
  trigger: z.preprocess(kicksRow, TriggerSchema),
  // The others it plays on too, any one of them (Or), kept apart from trigger
  // so an older Tokio still plays on the first
  also_triggers: z
    .array(z.preprocess(kicksRow, TriggerSchema))
    .max(MAX_TRIGGERS - 1)
    .default([]),
  sound: AlertClipSchema.nullable(),
  // Spoken instead of the sound when set
  tts: AlertTtsSchema.nullable().default(null),
  // Shown on the alert's overlay, with the sound or message or alone
  media: AlertMediaSchema.nullable().default(null),
  // The sound's or message's
  volume: z.number().min(0).max(100),
});

const AlertSchema = z.preprocess(withSavedMedia, AlertItemSchema);

// Room Users alerts are no longer possible. Dropping the saved ones keeps
// the profile loading.
const RoomUserAlertSchema = z.object({
  trigger: z.object({ type: z.literal(TOKIO_EVENTS.ROOM_USER) }),
});

// Alerts saved before they had names are named by their place in the list.
const AlertItemsSchema = z.preprocess(
  (items) =>
    Array.isArray(items)
      ? items
          .filter((item) => !RoomUserAlertSchema.safeParse(item).success)
          .map((item, index) =>
            isRecord(item) && typeof item.name !== "string"
              ? { ...item, name: defaultAlertName(index) }
              : item,
          )
      : items,
  z.array(AlertSchema),
);

// The most mobs a spawn step summons, or items a give step gives, at once
export const GAME_STEP_MAX_AMOUNT = 100;

// The most tools a give step gives in a Roblox game (the kit's PROTOCOL.md).
// The schema takes GAME_STEP_MAX_AMOUNT for every game, so a step stays valid
// when its action moves; the page, MCP and main cap Roblox's.
export const ROBLOX_GIVE_MAX_AMOUNT = 10;

// The most a mod game's step does at once, like the balls a rain drops: as
// good as none (the user's call, as every gift and like runs). Actions the
// game caps lower say so with their own max.
export const MOD_STEP_MAX_AMOUNT = 100_000_000;

const GameAmountSchema = z
  .number()
  .int()
  .min(1)
  .max(GAME_STEP_MAX_AMOUNT)
  .default(1);

// Built-in ways to try to kill or trap the player, each with its own commands
// for both editions (see gameCommands). The meteor and lasers are the Tokio
// mod's, so Java's only.
export const GAME_HAZARDS = [
  "tnt",
  "tnt_ring",
  "lightning",
  "charged_creeper",
  "evoker_fangs",
  "anvil",
  "harming",
  "launch",
  "launch_water",
  "freeze",
  "lights_out",
  "dizzy",
  "turn_around",
  "random_teleport",
  "cobweb_trap",
  "honey_trap",
  "obsidian_prison",
  "lava_lake",
  "hole",
  "clear_inventory",
  "random_boss",
  "meteor",
  "laser",
  "super_laser",
  "super_duper_laser",
] as const;

// Built-in ways to help the player survive: netherite armor, a kit of it with
// weapons and tools, a full heal and potion effects, the same in both
// editions (see gameCommands)
export const GAME_HELPS = [
  "netherite_armor",
  "netherite_kit",
  "heal",
  "regeneration",
  "absorption",
  "resistance",
  "fire_resistance",
  "speed",
  "jump_boost",
  "strength",
  "slow_falling",
  "water_breathing",
  "night_vision",
  "invisibility",
] as const;

// The timed effects a Roblox game's effect step puts on the player
export const ROBLOX_EFFECTS = [
  "speed",
  "jump",
  "low_gravity",
  "freeze",
  "giant",
  "tiny",
] as const;

// One thing a game action does in its game. Minecraft's mob and item ids are
// the game's, like "zombie"; a Roblox game's spawn mob and give item are the
// names of its place's models and tools. Text can hold the trigger's
// variables, see ALERT_MESSAGE_VARIABLES. The Roblox kinds, after help, are
// the kit's steps (its PROTOCOL.md), offered only on Roblox (ROBLOX_STEPS).
// The last, mod, is the only kind a mod game takes.
export const GameStepSchema = z.discriminatedUnion("type", [
  // Typed as in the game's chat, with or without the slash
  z.object({ type: z.literal("command"), command: z.string() }),
  // Where the player stands, named when name isn't empty
  z.object({
    type: z.literal("spawn"),
    mob: z.string(),
    amount: GameAmountSchema,
    name: z.string().default(""),
  }),
  // The Tokio mod's, so Java's only: the player turns into the mob, for
  // seconds or, with null, until an unmorph step
  z.object({
    type: z.literal("morph"),
    mob: z.string(),
    seconds: z.number().int().min(1).max(600).nullable().default(null),
  }),
  z.object({ type: z.literal("unmorph") }),
  z.object({
    type: z.literal("give"),
    item: z.string(),
    amount: GameAmountSchema,
    // Java's only: with the best enchantments the item takes
    // (bestEnchantments). Bedrock can't enchant what it gives.
    enchanted: z.boolean().default(false),
    // Takes the player's own of that item first, so gifts don't fill their
    // inventory
    replace: z.boolean().default(false),
  }),
  z.object({
    type: z.literal("weather"),
    weather: z.enum(["clear", "rain", "thunder"]),
  }),
  z.object({
    type: z.literal("time"),
    time: z.enum(["day", "noon", "night", "midnight"]),
  }),
  z.object({
    type: z.literal("hazard"),
    hazard: z.enum(GAME_HAZARDS),
    amount: GameAmountSchema,
    // The TNT's, in seconds
    fuse: z.number().min(0).max(30).default(4),
    // A launch's: how high, in blocks, and in how many seconds
    height: z.number().int().min(5).max(300).default(50),
    seconds: z.number().int().min(1).max(10).default(1),
    // How long an effect lasts (freeze, lights out, dizzy), in seconds
    duration: z.number().int().min(1).max(120).default(10),
    // How far a random teleport can take the player, in blocks
    distance: z.number().int().min(10).max(10_000).default(1000),
    // How deep a hole goes under the player's feet, in blocks
    depth: z.number().int().min(1).max(64).default(10),
  }),
  z.object({
    type: z.literal("help"),
    help: z.enum(GAME_HELPS),
    // How long an effect lasts, in seconds; armor and the heal have none
    duration: z.number().int().min(1).max(600).default(30),
    // The armor's, Java's only, as a give's. The kit's always are.
    enchanted: z.boolean().default(false),
    // The kit's, as a give's
    replace: z.boolean().default(false),
  }),
  // Knocks the player back, and kills them with kill
  z.object({ type: z.literal("explosion"), kill: z.boolean().default(false) }),
  // An upward push reaching about height studs. Not the Minecraft hazard
  // "launch", a hazard step's
  z.object({
    type: z.literal("launch"),
    height: z.number().int().min(5).max(200).default(50),
  }),
  // Undone after seconds; the same effect again restarts its time
  z.object({
    type: z.literal("effect"),
    effect: z.enum(ROBLOX_EFFECTS).default("speed"),
    seconds: z.number().int().min(1).max(120).default(10),
  }),
  // The character dies and respawns
  z.object({ type: z.literal("reset") }),
  // Full health
  z.object({ type: z.literal("heal") }),
  // On screen for every player in the server. Tokio cuts the filled text to
  // the kit's bytes, so the template isn't capped here.
  z.object({ type: z.literal("message"), text: z.string().default("") }),
  // The place's own event, by the id it registered, with an optional text
  z.object({
    type: z.literal("event"),
    event: z.string().default(""),
    text: z.string().default(""),
  }),
  // One of the game's MOD_ACTIONS, by the id its mod knows it by. amount is
  // only for the actions that take one, and stays when the action changes.
  z.object({
    type: z.literal("mod"),
    action: z.string(),
    amount: z.number().int().min(1).max(MOD_STEP_MAX_AMOUNT).default(1),
  }),
]);

// Before release, the creeper's hiss was a hazard and other armor sets were
// helps. Dropping the hiss's steps and making the armor netherite keeps a
// profile that saved one loading.
const RemovedHazardSchema = z.object({
  type: z.literal("hazard"),
  hazard: z.literal("creeper_hiss"),
});
const RemovedArmorSchema = z.object({
  type: z.literal("help"),
  help: z.enum([
    "leather_armor",
    "chainmail_armor",
    "copper_armor",
    "iron_armor",
    "golden_armor",
    "diamond_armor",
  ]),
});

const GameStepsSchema = z.preprocess(
  (steps) =>
    Array.isArray(steps)
      ? steps
          .filter((step) => !RemovedHazardSchema.safeParse(step).success)
          .map((step: unknown) => {
            const armor = RemovedArmorSchema.safeParse(step);
            return armor.success
              ? { ...armor.data, help: "netherite_armor" }
              : step;
          })
      : steps,
  z.array(GameStepSchema),
);

// Bedrock connects by itself; Java through the Tokio mod
export const MINECRAFT_EDITIONS = ["bedrock", "java"] as const;

// Tokio's own Roblox games, places of its universe that run the kit. Each is
// its own edition of a game action, and has its overlay at /games/<game>/.
export const ROBLOX_GAMES = ["runner"] as const;

// Games Tokio drives through a Tokio mod made for each (tokio-app/game-mods),
// which joins Tokio's socket on MODS_PORT by itself. Each is its own edition
// of a game action, and has its overlay at /games/<game>/.
export const MOD_GAMES = [
  "playrooms",
  "ballpicker",
  "peak",
  "onemillioncoins",
  "shredabillion",
  "quadrillioncarrots",
  "drinktheocean",
  "howtofish",
] as const;

// What a game action runs in: a Minecraft edition, one of Tokio's Roblox
// games or a mod game. Older Tokio versions can't load an action of a newer
// value.
const GAME_EDITIONS = [
  ...MINECRAFT_EDITIONS,
  ...ROBLOX_GAMES,
  ...MOD_GAMES,
] as const;

// Not trimmed, like the timer's title: main's echo of a save would drop a
// space being typed
const overlayText = () => z.string().max(40).default("");

// The most columns the games overlay splits into, each its own overlay
export const GAMES_OVERLAY_MAX_COLUMNS = 4;

const ColumnSchema = z
  .number()
  .int()
  .min(1)
  .max(GAMES_OVERLAY_MAX_COLUMNS)
  .default(1);

// Tokio's own pictures for the games overlay, drawn in
// src/common/games/picture-pixels.ts. Saved actions hold these ids.
const DRAWN_PICTURES = [
  "anvil",
  "apple",
  "armor",
  "arrow_down",
  "arrows",
  "backpack",
  "bag",
  "bag_burst",
  "balloons",
  "balls",
  "banana",
  "bandage",
  "battery",
  "beacon",
  "bean",
  "bee",
  "beer",
  "beetle",
  "bell",
  "bill",
  "black_hole",
  "blunderbuss",
  "boat",
  "bolt",
  "bone",
  "boomerang",
  "boss",
  "bow",
  "bowl",
  "broom",
  "bubbles",
  "bucket",
  "bulb",
  "bullets",
  "burst",
  "cactus",
  "cage",
  "calendar",
  "camel",
  "camera",
  "campfire",
  "can",
  "cannon",
  "carrot",
  "carrot_bomb",
  "carrot_rain",
  "cart",
  "chest",
  "chicken",
  "clock",
  "coffee",
  "coin",
  "coin_stacks",
  "crab",
  "cup",
  "curse",
  "dice",
  "dizzy",
  "door",
  "double",
  "drill",
  "drone",
  "drop",
  "drumstick",
  "dynamite",
  "eel",
  "elf",
  "eye",
  "eyes",
  "fangs",
  "fast_forward",
  "feather",
  "first_aid",
  "fish",
  "flag",
  "flame",
  "flashlight",
  "float",
  "fog",
  "fork",
  "frog",
  "gem",
  "ghost",
  "gift",
  "gingerbread",
  "glider",
  "glove",
  "gold_ball",
  "gold_bars",
  "gold_fish",
  "gold_hand",
  "gold_heart",
  "golf_ball",
  "grenade",
  "gull",
  "half",
  "hammer",
  "hand",
  "hat",
  "heart",
  "honey",
  "hook",
  "hourglass",
  "ice",
  "island",
  "jetpack",
  "jug",
  "kind_monster",
  "knife",
  "knocked_out",
  "knuckles",
  "kraken",
  "laser",
  "lava_whale",
  "lemon",
  "level_up",
  "lifebuoy",
  "lollipop",
  "low_battery",
  "luggage",
  "lunchbox",
  "magnet",
  "mandrake",
  "manta",
  "medicine",
  "megaphone",
  "meteor",
  "money_rain",
  "monster",
  "moon",
  "mountain",
  "muscle",
  "mushroom",
  "mystery_box",
  "pan",
  "parachute",
  "pear",
  "pelican",
  "picker",
  "piggy_bank",
  "pike",
  "piranha",
  "pistol",
  "plane",
  "poison",
  "portal",
  "price_tag",
  "prism",
  "pufferfish",
  "pump",
  "quake",
  "railgun",
  "rain",
  "rainbow_ball",
  "rake",
  "reel",
  "rifle",
  "robber",
  "robot",
  "rocket",
  "rod",
  "rope",
  "scanner",
  "scorpion",
  "shark",
  "shield",
  "ship",
  "shotgun",
  "shovel",
  "shredder",
  "skull",
  "smg",
  "snail",
  "sneaker",
  "sniper",
  "snowflake",
  "spider",
  "spin",
  "spring",
  "star",
  "stars",
  "stone",
  "storm",
  "straw",
  "sun",
  "sunfish",
  "sunset",
  "sweeper",
  "sword",
  "target",
  "teddy",
  "thermometer",
  "tiny_bag",
  "toilet",
  "tornado",
  "trash",
  "tshirt",
  "tumbleweed",
  "tuna",
  "tunnel",
  "ufo",
  "upside_down",
  "vacuum",
  "vent",
  "volcano",
  "wave",
  "web",
  "weight",
  "wet_floor",
  "whale",
  "winged_heart",
  "wings",
  "worm",
  "wrench",
  "zombie",
  "zzz",
] as const;

// Some of them crossed out too, for what's taken away or stops
const CROSSED_PICTURES = [
  "no_battery",
  "no_beacon",
  "no_boat",
  "no_boomerang",
  "no_broom",
  "no_bucket",
  "no_bullets",
  "no_cart",
  "no_clock",
  "no_drone",
  "no_eye",
  "no_fish",
  "no_flashlight",
  "no_float",
  "no_fork",
  "no_grenade",
  "no_jetpack",
  "no_magnet",
  "no_picker",
  "no_piggy_bank",
  "no_plane",
  "no_rake",
  "no_robot",
  "no_scanner",
  "no_shovel",
  "no_sweeper",
  "no_target",
  "no_vacuum",
  "no_worm",
] as const satisfies readonly `no_${DrawnPicture}`[];

export const GAME_PICTURES = [...DRAWN_PICTURES, ...CROSSED_PICTURES] as const;

// How an action shows on the games overlay (/games/minecraft/): the event, an
// arrow, then its picture and name
const GameOverlayItemSchema = z.object({
  show: z.boolean().default(true),
  // file is a basename inside the Minecraft pictures folder
  image: AlertSoundSchema.nullable().default(null),
  // Tokio's own, which shows without an image: auto for the one of what its
  // steps do (stepPicture), or one picked. None on actions saved before them,
  // so their overlay doesn't change, and for one only a newer Tokio has.
  picture: z
    .enum(["auto", ...GAME_PICTURES])
    .nullable()
    .default(null)
    .catch(null),
  // The event's text, empty for its own: the gifts' names, "100 likes"
  event: overlayText(),
  // What it does, empty for what its steps make: "Primed TNT", "Zombie ×5"
  name: overlayText(),
  // The column whose overlay shows it, the last one when there are fewer
  column: ColumnSchema,
});

// Runs its steps, in order, each time its trigger fires, in the edition it's
// made for: a Minecraft edition or a Roblox game. Actions saved before Java
// existed are Bedrock's.
export const GameActionSchema = z.object({
  id: z.string(),
  enabled: z.boolean(),
  edition: z.enum(GAME_EDITIONS).default("bedrock"),
  trigger: z.preprocess(kicksRow, TriggerSchema),
  // On Like, it runs once every likes_every likes from all viewers, as the
  // countdown timer counts them
  likes_every: z.number().int().min(1).default(100),
  steps: GameStepsSchema,
  overlay: GameOverlayItemSchema.prefault({}),
});

// Every shown action at once, top to bottom (list) or side by side
// (horizontal), or one at a time in turn
const GAMES_OVERLAY_LAYOUTS = ["list", "horizontal", "carousel"] as const;

// The event, an arrow, then the action's picture; or the event's picture on
// the corner of the action's, like a sticker
const GAMES_OVERLAY_FORMATS = ["arrow", "sticker"] as const;

// How large the event's pictures (gifts, emotes, Tokio's own) or the counts
// on the pictures' corners show
const GAMES_OVERLAY_SIZES = ["small", "medium", "large"] as const;

// How the games overlay looks
export const GamesOverlaySchema = z.object({
  layout: z.enum(GAMES_OVERLAY_LAYOUTS).default("list"),
  format: z.enum(GAMES_OVERLAY_FORMATS).default("arrow"),
  // Each column (a row when horizontal) is its own overlay, at
  // /games/minecraft/<column>/
  columns: ColumnSchema,
  // Hides the texts next to pictures; a side without one keeps its text
  pictures_only: z.boolean().default(false),
  // The texts under the pictures instead of beside them
  text_below: z.boolean().default(false),
  event_size: z.enum(GAMES_OVERLAY_SIZES).default("small"),
  // The action's amount and the likes' count
  count_size: z.enum(GAMES_OVERLAY_SIZES).default("small"),
  // A font installed where the streaming app runs, Archivo when empty
  font: z.string().max(FONT_MAX_LENGTH).default(""),
  text_color: ColorSchema.default("#f1f5f9"),
  // The glint of an action that runs
  accent_color: ColorSchema.default("#f43f5e"),
  arrow_color: ColorSchema.default("#f43f5e"),
});

const SavedEmoteSchema = z.object({
  id: z.string(),
  image: z.string(),
});

// TODO: Finish Profile schema
// Playing at the same time used to be off, with 100 waiting and one queue for
// each trigger. A profile that still had both of those takes the new defaults,
// once: saved since, it says whose the queues are, and keeps what's picked.
const withOwnQueues = (alerts: unknown) =>
  isRecord(alerts) &&
  !("queues" in alerts) &&
  alerts.simultaneous === false &&
  alerts.queue_length === 100
    ? { ...alerts, simultaneous: true, queue_length: 10_000 }
    : alerts;

export const AlertsSchema = z.object({
  // Each alert in its own queue, or its group's, so they can overlap
  simultaneous: z.boolean().default(true),
  // Max alerts waiting per queue
  queue_length: z.number().min(1).default(10_000),
  // Who has a queue of its own with simultaneous on, see withOwnQueues
  queues: z.literal("alert").default("alert"),
  items: AlertItemsSchema.default([]),
});

export const ProfileSchema = z.object({
  name: z.string().min(3),
  connector: z.object({
    // TikTok's @username
    username: z.string(),
  }),
  // The platforms Connect joins, picked on Home. One a newer Tokio saved
  // that this one doesn't know is left out, so the profile still loads.
  platforms: z
    .preprocess(knownPlatforms(), z.array(z.enum(PLATFORMS)))
    .default(["tiktok"]),
  // The channel typed for each platform that takes one, TikTok's username
  // aside (connector)
  channels: z.record(z.string(), z.string()).default({}),
  music: z.object({
    permissions: PermissionsSchema,
    protection: z.object({
      cooldown: z.number(),
      queue_length: z.number(),
      // One waiting request per viewer, and no song twice in the queue
      one_per_viewer: z.boolean().default(false),
      // Next, Last and Revoke of any song for the host and moderators. Viewers
      // skip only a song they asked for and revoke only their own requests.
      limit_controls: z.boolean().default(true),
    }),
    controls: z.object({
      play: MusicControl,
      next: MusicControl,
      last: MusicControl,
      revoke: MusicControl,
    }),
    provider: z.object({
      name: z.enum(["YouTube", "Spotify"]),
      key: z.string(),
      // YouTube's player blocks ads, against YouTube's terms
      block_ads: z.boolean().default(false),
    }),
  }),
  tts: z.object({
    voice: VoiceSchema,
    filters: z.object({
      speed: z.number(),
      pitch: z.number(),
      volume: z.number(),
    }),
    permissions: PermissionsSchema,
    format: z.object({
      template: z.string(),
      trigger: z.object({
        mode: z.enum(["any", "dot", "slash", "custom"]),
        value: z.string(),
      }),
      // Emojis are left out of what's read, chat and alert messages alike
      remove_emojis: z.boolean().default(false),
      // A message's translation takes {comment}'s place, when Chat
      // translation gave it one
      translate: z.boolean().default(false),
    }),
    protection: z.object({
      cooldown: z.number(),
      queue_length: z.number(),
      comment_length: z.number(),
      banned: z.array(z.string()),
    }),
    replacements: z.array(
      z.object({
        old: z.string(),
        new: z.string(),
      }),
    ),
    // Special users: chat from these handles is read with their own voice
    user_voices: z
      .array(z.object({ handle: z.string(), voice: VoiceSchema }))
      .default([]),
  }),
  // Defaults keep profiles saved before alerts existed valid.
  alerts: z.preprocess(withOwnQueues, AlertsSchema).default({
    simultaneous: true,
    queue_length: 10_000,
    queues: "alert",
    items: [],
  }),
  // TikTok can't list a LIVE's emotes, so they're collected as viewers use
  // them, in the order they first appeared.
  emotes: z.array(SavedEmoteSchema).default([]),
  // The countdown timer in Tools, its settings and clock. Profiles saved
  // before it existed start from the defaults.
  timer: TimerProfileSchema.prefault({}),
  // Tools → Polls and giveaways: the overlay's look and each tab's setup
  polls: PollsSettingsSchema.prefault({}),
  // What LIVE events do in Minecraft, on Games, and their overlay's look.
  // Profiles saved before it existed have no actions.
  games: z
    .object({
      actions: z.array(GameActionSchema).default([]),
      // Minecraft's look; older versions read it
      overlay: GamesOverlaySchema.prefault({}),
      // Each Roblox or mod game's look, the defaults while it has none
      looks: z
        .partialRecord(
          z.enum([...ROBLOX_GAMES, ...MOD_GAMES]),
          GamesOverlaySchema,
        )
        .default({}),
    })
    .prefault({}),
});

export type Profile = z.infer<typeof ProfileSchema>;
export type Permissions = z.infer<typeof PermissionsSchema>;
export type PlatformPermissions = z.infer<typeof PlatformPermissionsSchema>;
export type Trigger = z.infer<typeof TriggerSchema>;
export type ViewerRole = Trigger["roles"][number];
export type Alert = z.infer<typeof AlertSchema>;
export type GameStep = z.infer<typeof GameStepSchema>;
export type GameAction = z.infer<typeof GameActionSchema>;
export type MinecraftEdition = (typeof MINECRAFT_EDITIONS)[number];
export type RobloxGame = (typeof ROBLOX_GAMES)[number];
export type ModGame = (typeof MOD_GAMES)[number];
export type GameEdition = GameAction["edition"];
// A game with its own page and overlay: Minecraft, a Roblox game or a mod
// game
export type GameId = "minecraft" | RobloxGame | ModGame;
export type RobloxEffect = (typeof ROBLOX_EFFECTS)[number];
export type GameOverlayItem = GameAction["overlay"];
export type DrawnPicture = (typeof DRAWN_PICTURES)[number];
export type GamePicture = (typeof GAME_PICTURES)[number];
export type GamesOverlay = Profile["games"]["overlay"];
export type GamesOverlayLayout = GamesOverlay["layout"];
export type GamesOverlayFormat = GamesOverlay["format"];
export type GamesOverlaySize = GamesOverlay["event_size"];
export type AlertSound = z.infer<typeof AlertSoundSchema>;
export type AlertMedia = z.infer<typeof AlertMediaSchema>;
// An image or video in the media library
export type MediaFile = Pick<AlertMedia, "name" | "file">;
export type SavedEmote = z.infer<typeof SavedEmoteSchema>;
export type AlertTts = z.infer<typeof AlertTtsSchema>;
