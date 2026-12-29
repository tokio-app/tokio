import { listOf, MessageKey, translate } from "@/common/i18n";
import {
  GamesOverlaySchema,
  MINECRAFT_EDITIONS,
  MOD_GAMES,
  ROBLOX_GAMES,
  type GameAction,
  type GameEdition,
  type GameId,
  type GamePicture,
  type GamesOverlay,
  type GameStep,
  type MinecraftEdition,
  type ModGame,
  type Profile,
  type RobloxEffect,
  type RobloxGame,
  type SavedEmote,
} from "@/common/schemas";
import { gameOverlayPath } from "./constants/server";
import {
  ALERT_TRIGGER_LABELS,
  AlertTrigger,
  CustomGift,
  EMOTE_TRIGGER,
  GameOverlayRow,
  TOKIO_EVENTS,
} from "@/common/types";
import bedrock from "../games/minecraft-bedrock.json";
import java from "../games/minecraft-java.json";
import { gamePictureURL } from "../games/pictures";
import {
  READY_ACTIONS,
  type ReadyAction,
  SHARED_PICTURES,
} from "../games/ready";
import { EVENT_SPRITES } from "../games/sprites";

type Names = Record<string, string>;
type Weather = Extract<GameStep, { type: "weather" }>["weather"];
type Time = Extract<GameStep, { type: "time" }>["time"];
type Hazard = Extract<GameStep, { type: "hazard" }>["hazard"];
type Help = Extract<GameStep, { type: "help" }>["help"];

// How Tokio reaches a game: Minecraft's socket, the relay to its Roblox
// games, or the socket a game's Tokio mod joins (MODS_PORT)
export type GameKind = "minecraft" | "roblox" | "mod";

export type GameEntry = {
  id: GameId;
  kind: GameKind;
  // Locale keys of its name and its one line on the Games page
  name: MessageKey;
  line: MessageKey;
  // Where its overlay is served, see gameOverlayPath
  overlayPath: string;
};

// Every game Tokio drives, in the Games page's order. A new Roblox game is a
// new ROBLOX_GAMES value with its locale keys; a new mod game a MOD_GAMES
// value with its settings key, MOD_ACTIONS and locale keys. The renderer
// maps their art.
export const GAMES: readonly GameEntry[] = [
  {
    id: "minecraft",
    kind: "minecraft",
    name: "minecraft.game.name",
    line: "minecraft.game.line",
    overlayPath: gameOverlayPath("minecraft"),
  },
  ...ROBLOX_GAMES.map((game): GameEntry => ({
    id: game,
    kind: "roblox",
    name: `roblox.games.${game}.name`,
    line: `roblox.games.${game}.line`,
    overlayPath: gameOverlayPath(game),
  })),
  ...MOD_GAMES.map((game): GameEntry => ({
    id: game,
    kind: "mod",
    name: `mods.games.${game}.name`,
    line: `mods.games.${game}.line`,
    overlayPath: gameOverlayPath(game),
  })),
];

export const isRobloxGame = (edition: string): edition is RobloxGame =>
  (ROBLOX_GAMES as readonly string[]).includes(edition);

export const isModGame = (edition: string): edition is ModGame =>
  (MOD_GAMES as readonly string[]).includes(edition);

// The kind of game an action's edition runs in
export const gameOf = (edition: GameEdition): GameKind =>
  isRobloxGame(edition) ? "roblox" : isModGame(edition) ? "mod" : "minecraft";

// The game whose page and overlay an action's edition belongs to
export const gameIdOf = (edition: GameEdition): GameId =>
  isRobloxGame(edition) || isModGame(edition) ? edition : "minecraft";

// What a mod game's step can do: the id its mod knows it by, the key of its
// name, whether it takes the step's amount, in what unit (none: a count,
// shown with ×), and its most (MOD_STEP_MAX_AMOUNT without one). The maxima
// mirror the caps of the game or of its mod.
export type ModUnit = "seconds" | "euros" | "dollars" | "percent";
export type ModAction = {
  id: string;
  name: MessageKey;
  amount?: true;
  unit?: ModUnit;
  max?: number;
  // What its amount is, for the one counter the game's screen has for every
  // action with the same
  counts?: MessageKey;
  // Only in a run of the game's holiday event, the mod's rule (it answers not_now otherwise): the step
  // picker says so
  holiday?: true;
};

// Each mod game's actions, in the step picker's order. The ids are its mod's
// (tokio-app/game-mods), so a new one needs a release of the mod too.
export const MOD_ACTIONS: Record<ModGame, readonly ModAction[]> = {
  playrooms: [
    // Balls
    {
      id: "rain_balls",
      name: "mods.games.playrooms.actions.rain_balls",
      amount: true,
      max: 200_000,
      counts: "mods.games.playrooms.balls",
    },
    {
      id: "rain_balls_around",
      name: "mods.games.playrooms.actions.rain_balls_around",
      amount: true,
      max: 200_000,
      counts: "mods.games.playrooms.balls",
    },
    {
      id: "rain_golden",
      name: "mods.games.playrooms.actions.rain_golden",
      amount: true,
      max: 200_000,
      counts: "mods.games.playrooms.balls",
      holiday: true,
    },
    {
      id: "rain_rainbow",
      name: "mods.games.playrooms.actions.rain_rainbow",
      amount: true,
      max: 200_000,
      counts: "mods.games.playrooms.balls",
    },
    {
      id: "ball_burst",
      name: "mods.games.playrooms.actions.ball_burst",
      amount: true,
      max: 1_000,
      counts: "mods.games.playrooms.balls",
    },
    {
      id: "clean_balls",
      name: "mods.games.playrooms.actions.clean_balls",
      amount: true,
    },
    {
      id: "clean_balls_around",
      name: "mods.games.playrooms.actions.clean_balls_around",
      amount: true,
    },
    {
      id: "robots",
      name: "mods.games.playrooms.actions.robots",
      amount: true,
      max: 3,
    },
    {
      id: "robot_strike",
      name: "mods.games.playrooms.actions.robot_strike",
      amount: true,
      unit: "seconds",
      max: 120,
    },
    {
      id: "bag_hole",
      name: "mods.games.playrooms.actions.bag_hole",
      amount: true,
      unit: "percent",
      max: 100,
    },
    {
      id: "gold_turn",
      name: "mods.games.playrooms.actions.gold_turn",
      holiday: true,
    },
    // Money
    {
      id: "money_give",
      name: "mods.games.playrooms.actions.money_give",
      amount: true,
      unit: "euros",
      max: 100_000,
    },
    {
      id: "money_take",
      name: "mods.games.playrooms.actions.money_take",
      amount: true,
      unit: "euros",
      max: 100_000,
    },
    // Time and lights
    {
      id: "add_time",
      name: "mods.games.playrooms.actions.add_time",
      amount: true,
      unit: "seconds",
      // The game's clock is a float: far past this, a frame's step rounds
      // away and it stops
      max: 100_000,
    },
    {
      id: "remove_time",
      name: "mods.games.playrooms.actions.remove_time",
      amount: true,
      unit: "seconds",
      max: 100_000,
    },
    { id: "sunrise", name: "mods.games.playrooms.actions.sunrise" },
    { id: "blackout", name: "mods.games.playrooms.actions.blackout" },
    {
      id: "lights_out",
      name: "mods.games.playrooms.actions.lights_out",
      amount: true,
      unit: "seconds",
      max: 60,
    },
    { id: "restart_day", name: "mods.games.playrooms.actions.restart_day" },
    {
      id: "fake_closing",
      name: "mods.games.playrooms.actions.fake_closing",
      holiday: true,
    },
    // The creature and scares
    {
      id: "creature_harmless",
      name: "mods.games.playrooms.actions.creature_harmless",
    },
    {
      id: "creature_dangerous",
      name: "mods.games.playrooms.actions.creature_dangerous",
    },
    {
      id: "creature_leaves",
      name: "mods.games.playrooms.actions.creature_leaves",
    },
    { id: "jumpscare", name: "mods.games.playrooms.actions.jumpscare" },
    { id: "creature_kill", name: "mods.games.playrooms.actions.creature_kill" },
    { id: "vent_scare", name: "mods.games.playrooms.actions.vent_scare" },
    {
      id: "noise",
      name: "mods.games.playrooms.actions.noise",
      amount: true,
      max: 4,
      // Its bell's sounds are the event's
      holiday: true,
    },
    {
      id: "cage",
      name: "mods.games.playrooms.actions.cage",
      amount: true,
      unit: "seconds",
      max: 300,
      // It releases itself outside a run of the event
      holiday: true,
    },
    // The game's holiday event
    {
      id: "gingerbread_swarm",
      name: "mods.games.playrooms.actions.gingerbread_swarm",
      holiday: true,
    },
    {
      id: "gift_drop",
      name: "mods.games.playrooms.actions.gift_drop",
      holiday: true,
    },
    {
      id: "elves",
      name: "mods.games.playrooms.actions.elves",
      amount: true,
      max: 3,
      holiday: true,
    },
    {
      id: "scare_elves",
      name: "mods.games.playrooms.actions.scare_elves",
      amount: true,
      max: 3,
      holiday: true,
    },
    // Foods
    { id: "coffee", name: "mods.games.playrooms.actions.coffee" },
    { id: "apple", name: "mods.games.playrooms.actions.apple" },
    { id: "banana", name: "mods.games.playrooms.actions.banana" },
    { id: "lemon", name: "mods.games.playrooms.actions.lemon" },
    { id: "pear", name: "mods.games.playrooms.actions.pear" },
    // The tools viewers hand over and take away, until the shift ends or for a while
    { id: "broom_on", name: "mods.games.playrooms.actions.broom_on" },
    { id: "broom_off", name: "mods.games.playrooms.actions.broom_off" },
    {
      id: "broom_lend",
      name: "mods.games.playrooms.actions.broom_lend",
      amount: true,
      unit: "seconds",
    },
    {
      id: "broom_take",
      name: "mods.games.playrooms.actions.broom_take",
      amount: true,
      unit: "seconds",
    },
    {
      id: "hand_vacuum_on",
      name: "mods.games.playrooms.actions.hand_vacuum_on",
    },
    {
      id: "hand_vacuum_off",
      name: "mods.games.playrooms.actions.hand_vacuum_off",
    },
    {
      id: "hand_vacuum_lend",
      name: "mods.games.playrooms.actions.hand_vacuum_lend",
      amount: true,
      unit: "seconds",
    },
    {
      id: "hand_vacuum_take",
      name: "mods.games.playrooms.actions.hand_vacuum_take",
      amount: true,
      unit: "seconds",
    },
    { id: "flashlight_on", name: "mods.games.playrooms.actions.flashlight_on" },
    {
      id: "flashlight_off",
      name: "mods.games.playrooms.actions.flashlight_off",
    },
    {
      id: "flashlight_lend",
      name: "mods.games.playrooms.actions.flashlight_lend",
      amount: true,
      unit: "seconds",
    },
    {
      id: "flashlight_take",
      name: "mods.games.playrooms.actions.flashlight_take",
      amount: true,
      unit: "seconds",
    },
    { id: "scanner_on", name: "mods.games.playrooms.actions.scanner_on" },
    { id: "scanner_off", name: "mods.games.playrooms.actions.scanner_off" },
    {
      id: "scanner_lend",
      name: "mods.games.playrooms.actions.scanner_lend",
      amount: true,
      unit: "seconds",
    },
    {
      id: "scanner_take",
      name: "mods.games.playrooms.actions.scanner_take",
      amount: true,
      unit: "seconds",
    },
    {
      id: "tool_jam",
      name: "mods.games.playrooms.actions.tool_jam",
      amount: true,
      unit: "seconds",
    },
    {
      id: "bare_hands",
      name: "mods.games.playrooms.actions.bare_hands",
      amount: true,
      unit: "seconds",
    },
    { id: "random_tool", name: "mods.games.playrooms.actions.random_tool" },
  ],
  ballpicker: [
    // Balls
    {
      id: "rain_balls",
      name: "mods.games.ballpicker.actions.rain_balls",
      amount: true,
    },
    { id: "empty_bag", name: "mods.games.ballpicker.actions.empty_bag" },
    {
      id: "super_collect",
      name: "mods.games.ballpicker.actions.super_collect",
      amount: true,
      unit: "seconds",
    },
    {
      id: "tiny_bag",
      name: "mods.games.ballpicker.actions.tiny_bag",
      amount: true,
      unit: "seconds",
    },
    // Money
    {
      id: "money_give",
      name: "mods.games.ballpicker.actions.money_give",
      amount: true,
      unit: "dollars",
    },
    {
      id: "money_take",
      name: "mods.games.ballpicker.actions.money_take",
      amount: true,
      unit: "dollars",
    },
    // The player
    {
      id: "camera_shake",
      name: "mods.games.ballpicker.actions.camera_shake",
      amount: true,
      unit: "seconds",
    },
    { id: "spin", name: "mods.games.ballpicker.actions.spin" },
    {
      id: "fly",
      name: "mods.games.ballpicker.actions.fly",
      amount: true,
      unit: "seconds",
    },
    {
      id: "fast_walk",
      name: "mods.games.ballpicker.actions.fast_walk",
      amount: true,
      unit: "seconds",
    },
    {
      id: "slow_walk",
      name: "mods.games.ballpicker.actions.slow_walk",
      amount: true,
      unit: "seconds",
    },
    { id: "teleport", name: "mods.games.ballpicker.actions.teleport" },
    // The cart
    { id: "cart_kick", name: "mods.games.ballpicker.actions.cart_kick" },
    { id: "cart_recall", name: "mods.games.ballpicker.actions.cart_recall" },
    // The tools and the cart viewers hand over and take away, until the save loads again or for a while
    { id: "sweeper_on", name: "mods.games.ballpicker.actions.sweeper_on" },
    { id: "sweeper_off", name: "mods.games.ballpicker.actions.sweeper_off" },
    {
      id: "sweeper_lend",
      name: "mods.games.ballpicker.actions.sweeper_lend",
      amount: true,
      unit: "seconds",
    },
    {
      id: "sweeper_take",
      name: "mods.games.ballpicker.actions.sweeper_take",
      amount: true,
      unit: "seconds",
    },
    { id: "picker_on", name: "mods.games.ballpicker.actions.picker_on" },
    { id: "picker_off", name: "mods.games.ballpicker.actions.picker_off" },
    {
      id: "picker_lend",
      name: "mods.games.ballpicker.actions.picker_lend",
      amount: true,
      unit: "seconds",
    },
    {
      id: "picker_take",
      name: "mods.games.ballpicker.actions.picker_take",
      amount: true,
      unit: "seconds",
    },
    { id: "vacuum_on", name: "mods.games.ballpicker.actions.vacuum_on" },
    { id: "vacuum_off", name: "mods.games.ballpicker.actions.vacuum_off" },
    {
      id: "vacuum_lend",
      name: "mods.games.ballpicker.actions.vacuum_lend",
      amount: true,
      unit: "seconds",
    },
    {
      id: "vacuum_take",
      name: "mods.games.ballpicker.actions.vacuum_take",
      amount: true,
      unit: "seconds",
    },
    { id: "cart_on", name: "mods.games.ballpicker.actions.cart_on" },
    { id: "cart_off", name: "mods.games.ballpicker.actions.cart_off" },
    {
      id: "cart_lend",
      name: "mods.games.ballpicker.actions.cart_lend",
      amount: true,
      unit: "seconds",
    },
    {
      id: "cart_take",
      name: "mods.games.ballpicker.actions.cart_take",
      amount: true,
      unit: "seconds",
    },
    {
      id: "tool_jam",
      name: "mods.games.ballpicker.actions.tool_jam",
      amount: true,
      unit: "seconds",
    },
    {
      id: "bare_hands",
      name: "mods.games.ballpicker.actions.bare_hands",
      amount: true,
      unit: "seconds",
    },
    { id: "random_tool", name: "mods.games.ballpicker.actions.random_tool" },
  ],
  peak: [
    // The scout
    { id: "trip", name: "mods.games.peak.actions.trip" },
    { id: "launch", name: "mods.games.peak.actions.launch" },
    {
      id: "balloons",
      name: "mods.games.peak.actions.balloons",
      amount: true,
      max: 10,
    },
    {
      id: "low_gravity",
      name: "mods.games.peak.actions.low_gravity",
      amount: true,
      unit: "seconds",
    },
    {
      id: "fast",
      name: "mods.games.peak.actions.fast",
      amount: true,
      unit: "seconds",
    },
    {
      id: "slow",
      name: "mods.games.peak.actions.slow",
      amount: true,
      unit: "seconds",
    },
    {
      id: "reverse_controls",
      name: "mods.games.peak.actions.reverse_controls",
      amount: true,
      unit: "seconds",
    },
    {
      id: "upside_down",
      name: "mods.games.peak.actions.upside_down",
      amount: true,
      unit: "seconds",
    },
    {
      id: "tunnel_vision",
      name: "mods.games.peak.actions.tunnel_vision",
      amount: true,
      unit: "seconds",
    },
    {
      id: "blind",
      name: "mods.games.peak.actions.blind",
      amount: true,
      unit: "seconds",
    },
    {
      id: "camera_shake",
      name: "mods.games.peak.actions.camera_shake",
      amount: true,
      unit: "seconds",
    },
    {
      id: "skeleton",
      name: "mods.games.peak.actions.skeleton",
      amount: true,
      unit: "seconds",
    },
    { id: "pass_out", name: "mods.games.peak.actions.pass_out" },
    { id: "kill", name: "mods.games.peak.actions.kill" },
    { id: "revive", name: "mods.games.peak.actions.revive" },
    { id: "checkpoint", name: "mods.games.peak.actions.checkpoint" },
    { id: "warp_camp", name: "mods.games.peak.actions.warp_camp" },
    { id: "warp_friend", name: "mods.games.peak.actions.warp_friend" },
    // The stamina bar
    { id: "heal", name: "mods.games.peak.actions.heal" },
    {
      id: "bonus_stamina",
      name: "mods.games.peak.actions.bonus_stamina",
      amount: true,
      unit: "percent",
      max: 100,
    },
    {
      id: "infinite_stamina",
      name: "mods.games.peak.actions.infinite_stamina",
      amount: true,
      unit: "seconds",
    },
    {
      id: "invincible",
      name: "mods.games.peak.actions.invincible",
      amount: true,
      unit: "seconds",
    },
    { id: "drain_stamina", name: "mods.games.peak.actions.drain_stamina" },
    {
      id: "poison",
      name: "mods.games.peak.actions.poison",
      amount: true,
      unit: "percent",
      max: 100,
    },
    {
      id: "cold",
      name: "mods.games.peak.actions.cold",
      amount: true,
      unit: "percent",
      max: 100,
    },
    {
      id: "heat",
      name: "mods.games.peak.actions.heat",
      amount: true,
      unit: "percent",
      max: 100,
    },
    {
      id: "drowsy",
      name: "mods.games.peak.actions.drowsy",
      amount: true,
      unit: "percent",
      max: 100,
    },
    {
      id: "hunger",
      name: "mods.games.peak.actions.hunger",
      amount: true,
      unit: "percent",
      max: 100,
    },
    {
      id: "injury",
      name: "mods.games.peak.actions.injury",
      amount: true,
      unit: "percent",
      max: 100,
    },
    {
      id: "spores",
      name: "mods.games.peak.actions.spores",
      amount: true,
      unit: "percent",
      max: 100,
    },
    {
      id: "curse",
      name: "mods.games.peak.actions.curse",
      amount: true,
      unit: "percent",
      max: 100,
    },
    {
      id: "petrify",
      name: "mods.games.peak.actions.petrify",
      amount: true,
      unit: "percent",
      max: 100,
    },
    {
      id: "thorns",
      name: "mods.games.peak.actions.thorns",
      amount: true,
      max: 20,
    },
    { id: "web", name: "mods.games.peak.actions.web" },
    { id: "shuffle_status", name: "mods.games.peak.actions.shuffle_status" },
    {
      id: "numb",
      name: "mods.games.peak.actions.numb",
      amount: true,
      unit: "seconds",
    },
    // Items
    { id: "random_item", name: "mods.games.peak.actions.random_item" },
    { id: "random_food", name: "mods.games.peak.actions.random_food" },
    {
      id: "mystery_mushroom",
      name: "mods.games.peak.actions.mystery_mushroom",
    },
    { id: "drop_items", name: "mods.games.peak.actions.drop_items" },
    { id: "luggage", name: "mods.games.peak.actions.luggage" },
    {
      id: "give_energy_drink",
      name: "mods.games.peak.actions.give_energy_drink",
    },
    { id: "give_lollipop", name: "mods.games.peak.actions.give_lollipop" },
    { id: "give_first_aid", name: "mods.games.peak.actions.give_first_aid" },
    { id: "give_cure_all", name: "mods.games.peak.actions.give_cure_all" },
    { id: "give_rope", name: "mods.games.peak.actions.give_rope" },
    {
      id: "give_rope_cannon",
      name: "mods.games.peak.actions.give_rope_cannon",
    },
    { id: "give_magic_bean", name: "mods.games.peak.actions.give_magic_bean" },
    {
      id: "give_scout_cannon",
      name: "mods.games.peak.actions.give_scout_cannon",
    },
    { id: "give_jetpack", name: "mods.games.peak.actions.give_jetpack" },
    { id: "give_glider", name: "mods.games.peak.actions.give_glider" },
    { id: "give_parachute", name: "mods.games.peak.actions.give_parachute" },
    { id: "give_checkpoint", name: "mods.games.peak.actions.give_checkpoint" },
    { id: "give_bing_bong", name: "mods.games.peak.actions.give_bing_bong" },
    {
      id: "give_pandoras_box",
      name: "mods.games.peak.actions.give_pandoras_box",
    },
    {
      id: "give_cursed_skull",
      name: "mods.games.peak.actions.give_cursed_skull",
    },
    // The island, for everyone in the lobby
    {
      id: "banana_peels",
      name: "mods.games.peak.actions.banana_peels",
      amount: true,
      max: 10,
    },
    {
      id: "dynamite",
      name: "mods.games.peak.actions.dynamite",
      amount: true,
      max: 10,
    },
    { id: "bees", name: "mods.games.peak.actions.bees", amount: true, max: 10 },
    {
      id: "scorpions",
      name: "mods.games.peak.actions.scorpions",
      amount: true,
      max: 10,
    },
    {
      id: "beetles",
      name: "mods.games.peak.actions.beetles",
      amount: true,
      max: 10,
    },
    {
      id: "zombies",
      name: "mods.games.peak.actions.zombies",
      amount: true,
      max: 10,
    },
    {
      id: "tumbleweeds",
      name: "mods.games.peak.actions.tumbleweeds",
      amount: true,
      max: 10,
    },
    { id: "tornado", name: "mods.games.peak.actions.tornado" },
    {
      id: "scoutmaster",
      name: "mods.games.peak.actions.scoutmaster",
      amount: true,
      unit: "seconds",
    },
    {
      id: "storm",
      name: "mods.games.peak.actions.storm",
      amount: true,
      unit: "seconds",
    },
    { id: "night", name: "mods.games.peak.actions.night" },
    { id: "day", name: "mods.games.peak.actions.day" },
    { id: "fog", name: "mods.games.peak.actions.fog" },
    { id: "next_area", name: "mods.games.peak.actions.next_area" },
  ],
  onemillioncoins: [
    // The coins
    {
      id: "coins",
      name: "mods.games.onemillioncoins.actions.coins",
      amount: true,
    },
    {
      id: "coins_back",
      name: "mods.games.onemillioncoins.actions.coins_back",
      amount: true,
    },
    { id: "fill_bag", name: "mods.games.onemillioncoins.actions.fill_bag" },
    { id: "spill_bag", name: "mods.games.onemillioncoins.actions.spill_bag" },
    {
      id: "robbery",
      name: "mods.games.onemillioncoins.actions.robbery",
      amount: true,
    },
    {
      id: "skill_points",
      name: "mods.games.onemillioncoins.actions.skill_points",
      amount: true,
    },
    // Help
    {
      id: "super_collect",
      name: "mods.games.onemillioncoins.actions.super_collect",
      amount: true,
      unit: "seconds",
    },
    {
      id: "big_bag",
      name: "mods.games.onemillioncoins.actions.big_bag",
      amount: true,
      unit: "seconds",
    },
    {
      id: "fast_walk",
      name: "mods.games.onemillioncoins.actions.fast_walk",
      amount: true,
      unit: "seconds",
    },
    {
      id: "high_jump",
      name: "mods.games.onemillioncoins.actions.high_jump",
      amount: true,
      unit: "seconds",
    },
    {
      id: "low_gravity",
      name: "mods.games.onemillioncoins.actions.low_gravity",
      amount: true,
      unit: "seconds",
    },
    // Pranks
    {
      id: "slow_walk",
      name: "mods.games.onemillioncoins.actions.slow_walk",
      amount: true,
      unit: "seconds",
    },
    {
      id: "reverse_controls",
      name: "mods.games.onemillioncoins.actions.reverse_controls",
      amount: true,
      unit: "seconds",
    },
    {
      id: "freeze",
      name: "mods.games.onemillioncoins.actions.freeze",
      amount: true,
      unit: "seconds",
    },
    {
      id: "slippery",
      name: "mods.games.onemillioncoins.actions.slippery",
      amount: true,
      unit: "seconds",
    },
    {
      id: "jumping",
      name: "mods.games.onemillioncoins.actions.jumping",
      amount: true,
      unit: "seconds",
    },
    {
      id: "tiny_bag",
      name: "mods.games.onemillioncoins.actions.tiny_bag",
      amount: true,
      unit: "seconds",
    },
    {
      id: "bare_hands",
      name: "mods.games.onemillioncoins.actions.bare_hands",
      amount: true,
      unit: "seconds",
    },
    {
      id: "tool_jam",
      name: "mods.games.onemillioncoins.actions.tool_jam",
      amount: true,
      unit: "seconds",
    },
    {
      id: "random_tool",
      name: "mods.games.onemillioncoins.actions.random_tool",
    },
    { id: "launch", name: "mods.games.onemillioncoins.actions.launch" },
    { id: "push", name: "mods.games.onemillioncoins.actions.push" },
    { id: "spin", name: "mods.games.onemillioncoins.actions.spin" },
    { id: "teleport", name: "mods.games.onemillioncoins.actions.teleport" },
    { id: "to_start", name: "mods.games.onemillioncoins.actions.to_start" },
    // The tools viewers hand over and take away, until the vault loads again or for a while. The game never gives the
    // ones that are only lent
    { id: "shovel_on", name: "mods.games.onemillioncoins.actions.shovel_on" },
    { id: "shovel_off", name: "mods.games.onemillioncoins.actions.shovel_off" },
    {
      id: "shovel_lend",
      name: "mods.games.onemillioncoins.actions.shovel_lend",
      amount: true,
      unit: "seconds",
    },
    {
      id: "shovel_take",
      name: "mods.games.onemillioncoins.actions.shovel_take",
      amount: true,
      unit: "seconds",
    },
    { id: "magnet_on", name: "mods.games.onemillioncoins.actions.magnet_on" },
    { id: "magnet_off", name: "mods.games.onemillioncoins.actions.magnet_off" },
    {
      id: "magnet_lend",
      name: "mods.games.onemillioncoins.actions.magnet_lend",
      amount: true,
      unit: "seconds",
    },
    {
      id: "magnet_take",
      name: "mods.games.onemillioncoins.actions.magnet_take",
      amount: true,
      unit: "seconds",
    },
    {
      id: "pocket_bank_on",
      name: "mods.games.onemillioncoins.actions.pocket_bank_on",
    },
    {
      id: "pocket_bank_off",
      name: "mods.games.onemillioncoins.actions.pocket_bank_off",
    },
    {
      id: "pocket_bank_lend",
      name: "mods.games.onemillioncoins.actions.pocket_bank_lend",
      amount: true,
      unit: "seconds",
    },
    {
      id: "pocket_bank_take",
      name: "mods.games.onemillioncoins.actions.pocket_bank_take",
      amount: true,
      unit: "seconds",
    },
    {
      id: "vacuum_lend",
      name: "mods.games.onemillioncoins.actions.vacuum_lend",
      amount: true,
      unit: "seconds",
    },
    {
      id: "tiny_magnet_lend",
      name: "mods.games.onemillioncoins.actions.tiny_magnet_lend",
      amount: true,
      unit: "seconds",
    },
    {
      id: "winch_lend",
      name: "mods.games.onemillioncoins.actions.winch_lend",
      amount: true,
      unit: "seconds",
    },
    {
      id: "singularity_lend",
      name: "mods.games.onemillioncoins.actions.singularity_lend",
      amount: true,
      unit: "seconds",
    },
    {
      id: "rake_lend",
      name: "mods.games.onemillioncoins.actions.rake_lend",
      amount: true,
      unit: "seconds",
    },
    {
      id: "railgun_lend",
      name: "mods.games.onemillioncoins.actions.railgun_lend",
      amount: true,
      unit: "seconds",
    },
    {
      id: "drillvac_lend",
      name: "mods.games.onemillioncoins.actions.drillvac_lend",
      amount: true,
      unit: "seconds",
    },
    {
      id: "grenade_lend",
      name: "mods.games.onemillioncoins.actions.grenade_lend",
      amount: true,
      unit: "seconds",
    },
    {
      id: "blunderbuss_lend",
      name: "mods.games.onemillioncoins.actions.blunderbuss_lend",
      amount: true,
      unit: "seconds",
    },
    {
      id: "stormfork_lend",
      name: "mods.games.onemillioncoins.actions.stormfork_lend",
      amount: true,
      unit: "seconds",
    },
    {
      id: "thumper_lend",
      name: "mods.games.onemillioncoins.actions.thumper_lend",
      amount: true,
      unit: "seconds",
    },
    {
      id: "prism_lend",
      name: "mods.games.onemillioncoins.actions.prism_lend",
      amount: true,
      unit: "seconds",
    },
    {
      id: "transmitter_lend",
      name: "mods.games.onemillioncoins.actions.transmitter_lend",
      amount: true,
      unit: "seconds",
    },
    // The view
    {
      id: "upside_down",
      name: "mods.games.onemillioncoins.actions.upside_down",
      amount: true,
      unit: "seconds",
    },
    {
      id: "tunnel_vision",
      name: "mods.games.onemillioncoins.actions.tunnel_vision",
      amount: true,
      unit: "seconds",
    },
    {
      id: "dizzy",
      name: "mods.games.onemillioncoins.actions.dizzy",
      amount: true,
      unit: "seconds",
    },
    {
      id: "blackout",
      name: "mods.games.onemillioncoins.actions.blackout",
      amount: true,
      unit: "seconds",
    },
    {
      id: "earthquake",
      name: "mods.games.onemillioncoins.actions.earthquake",
      amount: true,
      unit: "seconds",
    },
  ],
  shredabillion: [
    // The money
    {
      id: "bills",
      name: "mods.games.shredabillion.actions.bills",
      amount: true,
    },
    {
      id: "bills_back",
      name: "mods.games.shredabillion.actions.bills_back",
      amount: true,
    },
    {
      id: "money_rain",
      name: "mods.games.shredabillion.actions.money_rain",
      amount: true,
    },
    {
      id: "avalanche",
      name: "mods.games.shredabillion.actions.avalanche",
      amount: true,
    },
    { id: "fill_bag", name: "mods.games.shredabillion.actions.fill_bag" },
    { id: "spill_bag", name: "mods.games.shredabillion.actions.spill_bag" },
    {
      id: "cash",
      name: "mods.games.shredabillion.actions.cash",
      amount: true,
      unit: "percent",
    },
    {
      id: "robbery",
      name: "mods.games.shredabillion.actions.robbery",
      amount: true,
      unit: "percent",
      max: 100,
    },
    {
      id: "points",
      name: "mods.games.shredabillion.actions.points",
      amount: true,
    },
    {
      id: "levels",
      name: "mods.games.shredabillion.actions.levels",
      amount: true,
    },
    // The game's own boosts and events
    {
      id: "double_money",
      name: "mods.games.shredabillion.actions.double_money",
      amount: true,
      unit: "seconds",
    },
    {
      id: "double_speed",
      name: "mods.games.shredabillion.actions.double_speed",
      amount: true,
      unit: "seconds",
    },
    {
      id: "golden_touch",
      name: "mods.games.shredabillion.actions.golden_touch",
      amount: true,
      unit: "seconds",
    },
    {
      id: "time_warp",
      name: "mods.games.shredabillion.actions.time_warp",
      amount: true,
      unit: "seconds",
    },
    {
      id: "frenzy",
      name: "mods.games.shredabillion.actions.frenzy",
      amount: true,
      unit: "seconds",
    },
    { id: "boost_bill", name: "mods.games.shredabillion.actions.boost_bill" },
    {
      id: "overdrive",
      name: "mods.games.shredabillion.actions.overdrive",
      amount: true,
      unit: "seconds",
    },
    {
      id: "golden_minute",
      name: "mods.games.shredabillion.actions.golden_minute",
      amount: true,
      unit: "seconds",
    },
    {
      id: "flash_sale",
      name: "mods.games.shredabillion.actions.flash_sale",
      amount: true,
      unit: "seconds",
    },
    {
      id: "golden_pallet",
      name: "mods.games.shredabillion.actions.golden_pallet",
    },
    {
      id: "jackpot_crate",
      name: "mods.games.shredabillion.actions.jackpot_crate",
    },
    // What viewers hand over and take away
    { id: "bucket_on", name: "mods.games.shredabillion.actions.bucket_on" },
    { id: "bucket_off", name: "mods.games.shredabillion.actions.bucket_off" },
    {
      id: "bucket_lend",
      name: "mods.games.shredabillion.actions.bucket_lend",
      amount: true,
      unit: "seconds",
    },
    {
      id: "bucket_take",
      name: "mods.games.shredabillion.actions.bucket_take",
      amount: true,
      unit: "seconds",
    },
    { id: "shovel_on", name: "mods.games.shredabillion.actions.shovel_on" },
    { id: "shovel_off", name: "mods.games.shredabillion.actions.shovel_off" },
    {
      id: "shovel_lend",
      name: "mods.games.shredabillion.actions.shovel_lend",
      amount: true,
      unit: "seconds",
    },
    {
      id: "shovel_take",
      name: "mods.games.shredabillion.actions.shovel_take",
      amount: true,
      unit: "seconds",
    },
    { id: "vacuum_on", name: "mods.games.shredabillion.actions.vacuum_on" },
    { id: "vacuum_off", name: "mods.games.shredabillion.actions.vacuum_off" },
    {
      id: "vacuum_lend",
      name: "mods.games.shredabillion.actions.vacuum_lend",
      amount: true,
      unit: "seconds",
    },
    {
      id: "vacuum_take",
      name: "mods.games.shredabillion.actions.vacuum_take",
      amount: true,
      unit: "seconds",
    },
    { id: "jetpack_on", name: "mods.games.shredabillion.actions.jetpack_on" },
    { id: "jetpack_off", name: "mods.games.shredabillion.actions.jetpack_off" },
    {
      id: "jetpack_lend",
      name: "mods.games.shredabillion.actions.jetpack_lend",
      amount: true,
      unit: "seconds",
    },
    {
      id: "jetpack_take",
      name: "mods.games.shredabillion.actions.jetpack_take",
      amount: true,
      unit: "seconds",
    },
    { id: "drones_on", name: "mods.games.shredabillion.actions.drones_on" },
    { id: "drones_off", name: "mods.games.shredabillion.actions.drones_off" },
    {
      id: "drones_lend",
      name: "mods.games.shredabillion.actions.drones_lend",
      amount: true,
      unit: "seconds",
    },
    {
      id: "drones_take",
      name: "mods.games.shredabillion.actions.drones_take",
      amount: true,
      unit: "seconds",
    },
    // Help
    {
      id: "super_collect",
      name: "mods.games.shredabillion.actions.super_collect",
      amount: true,
      unit: "seconds",
    },
    {
      id: "big_bag",
      name: "mods.games.shredabillion.actions.big_bag",
      amount: true,
      unit: "seconds",
    },
    {
      id: "fly",
      name: "mods.games.shredabillion.actions.fly",
      amount: true,
      unit: "seconds",
    },
    {
      id: "high_jump",
      name: "mods.games.shredabillion.actions.high_jump",
      amount: true,
      unit: "seconds",
    },
    {
      id: "low_gravity",
      name: "mods.games.shredabillion.actions.low_gravity",
      amount: true,
      unit: "seconds",
    },
    // Pranks
    {
      id: "jam",
      name: "mods.games.shredabillion.actions.jam",
      amount: true,
      unit: "seconds",
    },
    {
      id: "tool_jam",
      name: "mods.games.shredabillion.actions.tool_jam",
      amount: true,
      unit: "seconds",
    },
    {
      id: "bare_hands",
      name: "mods.games.shredabillion.actions.bare_hands",
      amount: true,
      unit: "seconds",
    },
    { id: "random_tool", name: "mods.games.shredabillion.actions.random_tool" },
    {
      id: "tiny_bag",
      name: "mods.games.shredabillion.actions.tiny_bag",
      amount: true,
      unit: "seconds",
    },
    {
      id: "slow_walk",
      name: "mods.games.shredabillion.actions.slow_walk",
      amount: true,
      unit: "seconds",
    },
    {
      id: "reverse_controls",
      name: "mods.games.shredabillion.actions.reverse_controls",
      amount: true,
      unit: "seconds",
    },
    {
      id: "reverse_look",
      name: "mods.games.shredabillion.actions.reverse_look",
      amount: true,
      unit: "seconds",
    },
    {
      id: "freeze",
      name: "mods.games.shredabillion.actions.freeze",
      amount: true,
      unit: "seconds",
    },
    {
      id: "slippery",
      name: "mods.games.shredabillion.actions.slippery",
      amount: true,
      unit: "seconds",
    },
    {
      id: "jumping",
      name: "mods.games.shredabillion.actions.jumping",
      amount: true,
      unit: "seconds",
    },
    { id: "launch", name: "mods.games.shredabillion.actions.launch" },
    { id: "push", name: "mods.games.shredabillion.actions.push" },
    {
      id: "knock_down",
      name: "mods.games.shredabillion.actions.knock_down",
      amount: true,
      unit: "seconds",
    },
    { id: "spin", name: "mods.games.shredabillion.actions.spin" },
    { id: "teleport", name: "mods.games.shredabillion.actions.teleport" },
    { id: "to_start", name: "mods.games.shredabillion.actions.to_start" },
    // The view
    {
      id: "upside_down",
      name: "mods.games.shredabillion.actions.upside_down",
      amount: true,
      unit: "seconds",
    },
    {
      id: "tunnel_vision",
      name: "mods.games.shredabillion.actions.tunnel_vision",
      amount: true,
      unit: "seconds",
    },
    {
      id: "dizzy",
      name: "mods.games.shredabillion.actions.dizzy",
      amount: true,
      unit: "seconds",
    },
    {
      id: "blackout",
      name: "mods.games.shredabillion.actions.blackout",
      amount: true,
      unit: "seconds",
    },
    {
      id: "earthquake",
      name: "mods.games.shredabillion.actions.earthquake",
      amount: true,
      unit: "seconds",
    },
  ],
  quadrillioncarrots: [
    // The carrots
    {
      id: "carrots",
      name: "mods.games.quadrillioncarrots.actions.carrots",
      amount: true,
    },
    {
      id: "carrot_rain",
      name: "mods.games.quadrillioncarrots.actions.carrot_rain",
      amount: true,
      counts: "mods.games.quadrillioncarrots.carrots",
    },
    {
      id: "carrot_burst",
      name: "mods.games.quadrillioncarrots.actions.carrot_burst",
      amount: true,
      counts: "mods.games.quadrillioncarrots.carrots",
    },
    // The inventory
    { id: "fill_bag", name: "mods.games.quadrillioncarrots.actions.fill_bag" },
    {
      id: "burst_bag",
      name: "mods.games.quadrillioncarrots.actions.burst_bag",
    },
    {
      id: "bag_up",
      name: "mods.games.quadrillioncarrots.actions.bag_up",
      amount: true,
    },
    {
      id: "bag_down",
      name: "mods.games.quadrillioncarrots.actions.bag_down",
      amount: true,
    },
    {
      id: "big_bag",
      name: "mods.games.quadrillioncarrots.actions.big_bag",
      amount: true,
      unit: "seconds",
    },
    {
      id: "tiny_bag",
      name: "mods.games.quadrillioncarrots.actions.tiny_bag",
      amount: true,
      unit: "seconds",
    },
    // The coins
    {
      id: "give_coins",
      name: "mods.games.quadrillioncarrots.actions.give_coins",
      amount: true,
    },
    {
      id: "steal_coins",
      name: "mods.games.quadrillioncarrots.actions.steal_coins",
      amount: true,
    },
    {
      id: "cash",
      name: "mods.games.quadrillioncarrots.actions.cash",
      amount: true,
      unit: "percent",
    },
    {
      id: "robbery",
      name: "mods.games.quadrillioncarrots.actions.robbery",
      amount: true,
      unit: "percent",
      max: 100,
    },
    // Who comes to help, and what comes for the player
    {
      id: "robots",
      name: "mods.games.quadrillioncarrots.actions.robots",
      amount: true,
    },
    {
      id: "robot_lend",
      name: "mods.games.quadrillioncarrots.actions.robot_lend",
      amount: true,
      unit: "seconds",
    },
    {
      id: "exploding_carrot",
      name: "mods.games.quadrillioncarrots.actions.exploding_carrot",
      amount: true,
    },
    { id: "mandrake", name: "mods.games.quadrillioncarrots.actions.mandrake" },
    {
      id: "air_strike",
      name: "mods.games.quadrillioncarrots.actions.air_strike",
      amount: true,
    },
    // The tools viewers hand over and take away, until the save loads again or for a while
    { id: "fork_on", name: "mods.games.quadrillioncarrots.actions.fork_on" },
    { id: "fork_off", name: "mods.games.quadrillioncarrots.actions.fork_off" },
    {
      id: "fork_lend",
      name: "mods.games.quadrillioncarrots.actions.fork_lend",
      amount: true,
      unit: "seconds",
    },
    {
      id: "fork_take",
      name: "mods.games.quadrillioncarrots.actions.fork_take",
      amount: true,
      unit: "seconds",
    },
    { id: "rake_on", name: "mods.games.quadrillioncarrots.actions.rake_on" },
    { id: "rake_off", name: "mods.games.quadrillioncarrots.actions.rake_off" },
    {
      id: "rake_lend",
      name: "mods.games.quadrillioncarrots.actions.rake_lend",
      amount: true,
      unit: "seconds",
    },
    {
      id: "rake_take",
      name: "mods.games.quadrillioncarrots.actions.rake_take",
      amount: true,
      unit: "seconds",
    },
    {
      id: "vacuum_on",
      name: "mods.games.quadrillioncarrots.actions.vacuum_on",
    },
    {
      id: "vacuum_off",
      name: "mods.games.quadrillioncarrots.actions.vacuum_off",
    },
    {
      id: "vacuum_lend",
      name: "mods.games.quadrillioncarrots.actions.vacuum_lend",
      amount: true,
      unit: "seconds",
    },
    {
      id: "vacuum_take",
      name: "mods.games.quadrillioncarrots.actions.vacuum_take",
      amount: true,
      unit: "seconds",
    },
    {
      id: "grenades_on",
      name: "mods.games.quadrillioncarrots.actions.grenades_on",
    },
    {
      id: "grenades_off",
      name: "mods.games.quadrillioncarrots.actions.grenades_off",
    },
    {
      id: "grenades_lend",
      name: "mods.games.quadrillioncarrots.actions.grenades_lend",
      amount: true,
      unit: "seconds",
    },
    {
      id: "grenades_take",
      name: "mods.games.quadrillioncarrots.actions.grenades_take",
      amount: true,
      unit: "seconds",
    },
    {
      id: "boomerang_on",
      name: "mods.games.quadrillioncarrots.actions.boomerang_on",
    },
    {
      id: "boomerang_off",
      name: "mods.games.quadrillioncarrots.actions.boomerang_off",
    },
    {
      id: "boomerang_lend",
      name: "mods.games.quadrillioncarrots.actions.boomerang_lend",
      amount: true,
      unit: "seconds",
    },
    {
      id: "boomerang_take",
      name: "mods.games.quadrillioncarrots.actions.boomerang_take",
      amount: true,
      unit: "seconds",
    },
    {
      id: "air_strike_on",
      name: "mods.games.quadrillioncarrots.actions.air_strike_on",
    },
    {
      id: "air_strike_off",
      name: "mods.games.quadrillioncarrots.actions.air_strike_off",
    },
    {
      id: "air_strike_lend",
      name: "mods.games.quadrillioncarrots.actions.air_strike_lend",
      amount: true,
      unit: "seconds",
    },
    {
      id: "air_strike_take",
      name: "mods.games.quadrillioncarrots.actions.air_strike_take",
      amount: true,
      unit: "seconds",
    },
    {
      id: "beacon_on",
      name: "mods.games.quadrillioncarrots.actions.beacon_on",
    },
    {
      id: "beacon_off",
      name: "mods.games.quadrillioncarrots.actions.beacon_off",
    },
    {
      id: "beacon_lend",
      name: "mods.games.quadrillioncarrots.actions.beacon_lend",
      amount: true,
      unit: "seconds",
    },
    {
      id: "beacon_take",
      name: "mods.games.quadrillioncarrots.actions.beacon_take",
      amount: true,
      unit: "seconds",
    },
    // Help
    {
      id: "fast_walk",
      name: "mods.games.quadrillioncarrots.actions.fast_walk",
      amount: true,
      unit: "seconds",
    },
    {
      id: "high_jump",
      name: "mods.games.quadrillioncarrots.actions.high_jump",
      amount: true,
      unit: "seconds",
    },
    {
      id: "low_gravity",
      name: "mods.games.quadrillioncarrots.actions.low_gravity",
      amount: true,
      unit: "seconds",
    },
    // Pranks
    {
      id: "tool_jam",
      name: "mods.games.quadrillioncarrots.actions.tool_jam",
      amount: true,
      unit: "seconds",
    },
    {
      id: "bare_hands",
      name: "mods.games.quadrillioncarrots.actions.bare_hands",
      amount: true,
      unit: "seconds",
    },
    {
      id: "random_tool",
      name: "mods.games.quadrillioncarrots.actions.random_tool",
    },
    {
      id: "slow_walk",
      name: "mods.games.quadrillioncarrots.actions.slow_walk",
      amount: true,
      unit: "seconds",
    },
    {
      id: "reverse_controls",
      name: "mods.games.quadrillioncarrots.actions.reverse_controls",
      amount: true,
      unit: "seconds",
    },
    {
      id: "reverse_look",
      name: "mods.games.quadrillioncarrots.actions.reverse_look",
      amount: true,
      unit: "seconds",
    },
    {
      id: "freeze",
      name: "mods.games.quadrillioncarrots.actions.freeze",
      amount: true,
      unit: "seconds",
    },
    {
      id: "slippery",
      name: "mods.games.quadrillioncarrots.actions.slippery",
      amount: true,
      unit: "seconds",
    },
    {
      id: "jumping",
      name: "mods.games.quadrillioncarrots.actions.jumping",
      amount: true,
      unit: "seconds",
    },
    { id: "launch", name: "mods.games.quadrillioncarrots.actions.launch" },
    { id: "push", name: "mods.games.quadrillioncarrots.actions.push" },
    { id: "bonk", name: "mods.games.quadrillioncarrots.actions.bonk" },
    { id: "spin", name: "mods.games.quadrillioncarrots.actions.spin" },
    { id: "teleport", name: "mods.games.quadrillioncarrots.actions.teleport" },
    { id: "to_start", name: "mods.games.quadrillioncarrots.actions.to_start" },
    // The view
    {
      id: "upside_down",
      name: "mods.games.quadrillioncarrots.actions.upside_down",
      amount: true,
      unit: "seconds",
    },
    {
      id: "tunnel_vision",
      name: "mods.games.quadrillioncarrots.actions.tunnel_vision",
      amount: true,
      unit: "seconds",
    },
    {
      id: "dizzy",
      name: "mods.games.quadrillioncarrots.actions.dizzy",
      amount: true,
      unit: "seconds",
    },
    {
      id: "blackout",
      name: "mods.games.quadrillioncarrots.actions.blackout",
      amount: true,
      unit: "seconds",
    },
    {
      id: "earthquake",
      name: "mods.games.quadrillioncarrots.actions.earthquake",
      amount: true,
      unit: "seconds",
    },
  ],
  drinktheocean: [
    // The sea
    { id: "treasure", name: "mods.games.drinktheocean.actions.treasure" },
    {
      id: "sea_down",
      name: "mods.games.drinktheocean.actions.sea_down",
      amount: true,
      unit: "percent",
    },
    {
      id: "sea_up",
      name: "mods.games.drinktheocean.actions.sea_up",
      amount: true,
      unit: "percent",
      max: 100,
    },
    { id: "kraken", name: "mods.games.drinktheocean.actions.kraken" },
    {
      id: "drink_or_lose",
      name: "mods.games.drinktheocean.actions.drink_or_lose",
      amount: true,
      unit: "percent",
      max: 100,
    },
    { id: "rescue", name: "mods.games.drinktheocean.actions.rescue" },
    // Drinking
    {
      id: "giant_sips",
      name: "mods.games.drinktheocean.actions.giant_sips",
      amount: true,
      unit: "seconds",
    },
    {
      id: "lucky_sips",
      name: "mods.games.drinktheocean.actions.lucky_sips",
      amount: true,
      unit: "seconds",
    },
    {
      id: "bottomless",
      name: "mods.games.drinktheocean.actions.bottomless",
      amount: true,
      unit: "seconds",
    },
    {
      id: "thin_straw",
      name: "mods.games.drinktheocean.actions.thin_straw",
      amount: true,
      unit: "seconds",
    },
    { id: "fill_belly", name: "mods.games.drinktheocean.actions.fill_belly" },
    // Money
    {
      id: "give_money",
      name: "mods.games.drinktheocean.actions.give_money",
      amount: true,
      unit: "dollars",
    },
    {
      id: "steal_money",
      name: "mods.games.drinktheocean.actions.steal_money",
      amount: true,
      unit: "dollars",
    },
    {
      id: "cash",
      name: "mods.games.drinktheocean.actions.cash",
      amount: true,
      unit: "percent",
    },
    {
      id: "robbery",
      name: "mods.games.drinktheocean.actions.robbery",
      amount: true,
      unit: "percent",
      max: 100,
    },
    {
      id: "toilet_jackpot",
      name: "mods.games.drinktheocean.actions.toilet_jackpot",
    },
    {
      id: "sale",
      name: "mods.games.drinktheocean.actions.sale",
      amount: true,
      unit: "seconds",
    },
    // The helpers, lent for some seconds
    {
      id: "crab_lend",
      name: "mods.games.drinktheocean.actions.crab_lend",
      amount: true,
      unit: "seconds",
    },
    {
      id: "pelican_lend",
      name: "mods.games.drinktheocean.actions.pelican_lend",
      amount: true,
      unit: "seconds",
    },
    {
      id: "camel_lend",
      name: "mods.games.drinktheocean.actions.camel_lend",
      amount: true,
      unit: "seconds",
    },
    {
      id: "robot_lend",
      name: "mods.games.drinktheocean.actions.robot_lend",
      amount: true,
      unit: "seconds",
    },
    {
      id: "pump_lend",
      name: "mods.games.drinktheocean.actions.pump_lend",
      amount: true,
      unit: "seconds",
    },
    {
      id: "whale_lend",
      name: "mods.games.drinktheocean.actions.whale_lend",
      amount: true,
      unit: "seconds",
    },
    {
      id: "vacuum_lend",
      name: "mods.games.drinktheocean.actions.vacuum_lend",
      amount: true,
      unit: "seconds",
    },
    {
      id: "tanker_lend",
      name: "mods.games.drinktheocean.actions.tanker_lend",
      amount: true,
      unit: "seconds",
    },
    {
      id: "spout_lend",
      name: "mods.games.drinktheocean.actions.spout_lend",
      amount: true,
      unit: "seconds",
    },
    {
      id: "sun_lend",
      name: "mods.games.drinktheocean.actions.sun_lend",
      amount: true,
      unit: "seconds",
    },
    {
      id: "hole_lend",
      name: "mods.games.drinktheocean.actions.hole_lend",
      amount: true,
      unit: "seconds",
    },
    {
      id: "ufo_lend",
      name: "mods.games.drinktheocean.actions.ufo_lend",
      amount: true,
      unit: "seconds",
    },
    {
      id: "multistraw_lend",
      name: "mods.games.drinktheocean.actions.multistraw_lend",
      amount: true,
      unit: "seconds",
    },
    {
      id: "sea_horn",
      name: "mods.games.drinktheocean.actions.sea_horn",
      amount: true,
      unit: "seconds",
    },
    // Help
    {
      id: "fast_walk",
      name: "mods.games.drinktheocean.actions.fast_walk",
      amount: true,
      unit: "seconds",
    },
    {
      id: "high_jump",
      name: "mods.games.drinktheocean.actions.high_jump",
      amount: true,
      unit: "seconds",
    },
    {
      id: "low_gravity",
      name: "mods.games.drinktheocean.actions.low_gravity",
      amount: true,
      unit: "seconds",
    },
    // Pranks
    {
      id: "slow_walk",
      name: "mods.games.drinktheocean.actions.slow_walk",
      amount: true,
      unit: "seconds",
    },
    {
      id: "reverse_controls",
      name: "mods.games.drinktheocean.actions.reverse_controls",
      amount: true,
      unit: "seconds",
    },
    {
      id: "reverse_look",
      name: "mods.games.drinktheocean.actions.reverse_look",
      amount: true,
      unit: "seconds",
    },
    {
      id: "freeze",
      name: "mods.games.drinktheocean.actions.freeze",
      amount: true,
      unit: "seconds",
    },
    {
      id: "slippery",
      name: "mods.games.drinktheocean.actions.slippery",
      amount: true,
      unit: "seconds",
    },
    {
      id: "jumping",
      name: "mods.games.drinktheocean.actions.jumping",
      amount: true,
      unit: "seconds",
    },
    { id: "launch", name: "mods.games.drinktheocean.actions.launch" },
    { id: "push", name: "mods.games.drinktheocean.actions.push" },
    { id: "spin", name: "mods.games.drinktheocean.actions.spin" },
    { id: "to_start", name: "mods.games.drinktheocean.actions.to_start" },
    // The view
    {
      id: "upside_down",
      name: "mods.games.drinktheocean.actions.upside_down",
      amount: true,
      unit: "seconds",
    },
    {
      id: "tunnel_vision",
      name: "mods.games.drinktheocean.actions.tunnel_vision",
      amount: true,
      unit: "seconds",
    },
    {
      id: "dizzy",
      name: "mods.games.drinktheocean.actions.dizzy",
      amount: true,
      unit: "seconds",
    },
    {
      id: "blackout",
      name: "mods.games.drinktheocean.actions.blackout",
      amount: true,
      unit: "seconds",
    },
    {
      id: "earthquake",
      name: "mods.games.drinktheocean.actions.earthquake",
      amount: true,
      unit: "seconds",
    },
  ],
  howtofish: [
    // Fishing
    {
      id: "fish_rain",
      name: "mods.games.howtofish.actions.fish_rain",
      amount: true,
      counts: "mods.games.howtofish.fish",
    },
    {
      id: "quick_bites",
      name: "mods.games.howtofish.actions.quick_bites",
      amount: true,
      unit: "seconds",
    },
    {
      id: "no_bites",
      name: "mods.games.howtofish.actions.no_bites",
      amount: true,
      unit: "seconds",
    },
    {
      id: "shiny_fish",
      name: "mods.games.howtofish.actions.shiny_fish",
      amount: true,
      unit: "seconds",
    },
    {
      id: "heavy_fish",
      name: "mods.games.howtofish.actions.heavy_fish",
      amount: true,
      unit: "seconds",
    },
    {
      id: "fast_reel",
      name: "mods.games.howtofish.actions.fast_reel",
      amount: true,
      unit: "seconds",
    },
    {
      id: "slow_reel",
      name: "mods.games.howtofish.actions.slow_reel",
      amount: true,
      unit: "seconds",
    },
    {
      id: "line_snap",
      name: "mods.games.howtofish.actions.line_snap",
    },
    {
      id: "give_bait",
      name: "mods.games.howtofish.actions.give_bait",
      amount: true,
    },
    {
      id: "steal_bait",
      name: "mods.games.howtofish.actions.steal_bait",
      amount: true,
    },
    {
      id: "cook_fish",
      name: "mods.games.howtofish.actions.cook_fish",
    },
    {
      id: "burn_fish",
      name: "mods.games.howtofish.actions.burn_fish",
    },
    // Money, which the whole crew shares
    {
      id: "give_money",
      name: "mods.games.howtofish.actions.give_money",
      amount: true,
      unit: "dollars",
    },
    {
      id: "steal_money",
      name: "mods.games.howtofish.actions.steal_money",
      amount: true,
      unit: "dollars",
    },
    {
      id: "cash",
      name: "mods.games.howtofish.actions.cash",
      amount: true,
      unit: "percent",
    },
    {
      id: "robbery",
      name: "mods.games.howtofish.actions.robbery",
      amount: true,
      unit: "percent",
      max: 100,
    },
    {
      id: "give_euros",
      name: "mods.games.howtofish.actions.give_euros",
      amount: true,
      unit: "euros",
    },
    {
      id: "steal_euros",
      name: "mods.games.howtofish.actions.steal_euros",
      amount: true,
      unit: "euros",
    },
    {
      id: "double_pay",
      name: "mods.games.howtofish.actions.double_pay",
      amount: true,
      unit: "seconds",
    },
    {
      id: "half_pay",
      name: "mods.games.howtofish.actions.half_pay",
      amount: true,
      unit: "seconds",
    },
    // Weapons and tools
    {
      id: "pistol_give",
      name: "mods.games.howtofish.actions.pistol_give",
    },
    {
      id: "pistol_lend",
      name: "mods.games.howtofish.actions.pistol_lend",
      amount: true,
      unit: "seconds",
    },
    {
      id: "shotgun_give",
      name: "mods.games.howtofish.actions.shotgun_give",
    },
    {
      id: "shotgun_lend",
      name: "mods.games.howtofish.actions.shotgun_lend",
      amount: true,
      unit: "seconds",
    },
    {
      id: "smg_give",
      name: "mods.games.howtofish.actions.smg_give",
    },
    {
      id: "smg_lend",
      name: "mods.games.howtofish.actions.smg_lend",
      amount: true,
      unit: "seconds",
    },
    {
      id: "rifle_give",
      name: "mods.games.howtofish.actions.rifle_give",
    },
    {
      id: "rifle_lend",
      name: "mods.games.howtofish.actions.rifle_lend",
      amount: true,
      unit: "seconds",
    },
    {
      id: "sniper_give",
      name: "mods.games.howtofish.actions.sniper_give",
    },
    {
      id: "sniper_lend",
      name: "mods.games.howtofish.actions.sniper_lend",
      amount: true,
      unit: "seconds",
    },
    {
      id: "bow_give",
      name: "mods.games.howtofish.actions.bow_give",
    },
    {
      id: "bow_lend",
      name: "mods.games.howtofish.actions.bow_lend",
      amount: true,
      unit: "seconds",
    },
    {
      id: "knife_give",
      name: "mods.games.howtofish.actions.knife_give",
    },
    {
      id: "knife_lend",
      name: "mods.games.howtofish.actions.knife_lend",
      amount: true,
      unit: "seconds",
    },
    {
      id: "knuckles_give",
      name: "mods.games.howtofish.actions.knuckles_give",
    },
    {
      id: "knuckles_lend",
      name: "mods.games.howtofish.actions.knuckles_lend",
      amount: true,
      unit: "seconds",
    },
    {
      id: "rod_give",
      name: "mods.games.howtofish.actions.rod_give",
    },
    {
      id: "rod_lend",
      name: "mods.games.howtofish.actions.rod_lend",
      amount: true,
      unit: "seconds",
    },
    {
      id: "beer_give",
      name: "mods.games.howtofish.actions.beer_give",
    },
    {
      id: "dynamite_give",
      name: "mods.games.howtofish.actions.dynamite_give",
    },
    {
      id: "random_item",
      name: "mods.games.howtofish.actions.random_item",
    },
    {
      id: "random_tool",
      name: "mods.games.howtofish.actions.random_tool",
    },
    {
      id: "random_skin",
      name: "mods.games.howtofish.actions.random_skin",
    },
    {
      id: "ammo_full",
      name: "mods.games.howtofish.actions.ammo_full",
    },
    {
      id: "ammo_empty",
      name: "mods.games.howtofish.actions.ammo_empty",
    },
    {
      id: "strong_hits",
      name: "mods.games.howtofish.actions.strong_hits",
      amount: true,
      unit: "seconds",
    },
    {
      id: "steady_aim",
      name: "mods.games.howtofish.actions.steady_aim",
      amount: true,
      unit: "seconds",
    },
    {
      id: "bad_aim",
      name: "mods.games.howtofish.actions.bad_aim",
      amount: true,
      unit: "seconds",
    },
    {
      id: "strong_recoil",
      name: "mods.games.howtofish.actions.strong_recoil",
      amount: true,
      unit: "seconds",
    },
    {
      id: "drop_item",
      name: "mods.games.howtofish.actions.drop_item",
    },
    {
      id: "throw_item",
      name: "mods.games.howtofish.actions.throw_item",
    },
    {
      id: "drop_items",
      name: "mods.games.howtofish.actions.drop_items",
    },
    {
      id: "tool_jam",
      name: "mods.games.howtofish.actions.tool_jam",
      amount: true,
      unit: "seconds",
    },
    {
      id: "bare_hands",
      name: "mods.games.howtofish.actions.bare_hands",
      amount: true,
      unit: "seconds",
    },
    // Health and hunger
    {
      id: "heal",
      name: "mods.games.howtofish.actions.heal",
      amount: true,
      unit: "percent",
      max: 100,
    },
    {
      id: "hurt",
      name: "mods.games.howtofish.actions.hurt",
      amount: true,
      unit: "percent",
      max: 100,
    },
    {
      id: "feed",
      name: "mods.games.howtofish.actions.feed",
      amount: true,
      unit: "percent",
      max: 100,
    },
    {
      id: "starve",
      name: "mods.games.howtofish.actions.starve",
      amount: true,
      unit: "percent",
      max: 100,
    },
    {
      id: "poison",
      name: "mods.games.howtofish.actions.poison",
    },
    {
      id: "fire",
      name: "mods.games.howtofish.actions.fire",
    },
    {
      id: "cleanse",
      name: "mods.games.howtofish.actions.cleanse",
    },
    {
      id: "invincible",
      name: "mods.games.howtofish.actions.invincible",
      amount: true,
      unit: "seconds",
    },
    {
      id: "kill",
      name: "mods.games.howtofish.actions.kill",
    },
    {
      id: "revive",
      name: "mods.games.howtofish.actions.revive",
    },
    // Creatures
    {
      id: "piranhas",
      name: "mods.games.howtofish.actions.piranhas",
      amount: true,
    },
    {
      id: "crabs",
      name: "mods.games.howtofish.actions.crabs",
      amount: true,
    },
    {
      id: "eels",
      name: "mods.games.howtofish.actions.eels",
      amount: true,
    },
    {
      id: "drippers",
      name: "mods.games.howtofish.actions.drippers",
      amount: true,
    },
    {
      id: "angry_fish",
      name: "mods.games.howtofish.actions.angry_fish",
      amount: true,
    },
    {
      id: "giant_fish",
      name: "mods.games.howtofish.actions.giant_fish",
      amount: true,
    },
    {
      id: "tiny_fish",
      name: "mods.games.howtofish.actions.tiny_fish",
      amount: true,
    },
    {
      id: "gulls",
      name: "mods.games.howtofish.actions.gulls",
      amount: true,
    },
    {
      id: "dynamite",
      name: "mods.games.howtofish.actions.dynamite",
      amount: true,
    },
    // Bosses, one at a time
    {
      id: "old_pike",
      name: "mods.games.howtofish.actions.old_pike",
    },
    {
      id: "sunfish",
      name: "mods.games.howtofish.actions.sunfish",
    },
    {
      id: "blue_shark",
      name: "mods.games.howtofish.actions.blue_shark",
    },
    {
      id: "tuna",
      name: "mods.games.howtofish.actions.tuna",
    },
    {
      id: "goblin_shark",
      name: "mods.games.howtofish.actions.goblin_shark",
    },
    {
      id: "bowhead_whale",
      name: "mods.games.howtofish.actions.bowhead_whale",
    },
    {
      id: "manta",
      name: "mods.games.howtofish.actions.manta",
    },
    {
      id: "albatross",
      name: "mods.games.howtofish.actions.albatross",
    },
    {
      id: "giant_piranha",
      name: "mods.games.howtofish.actions.giant_piranha",
    },
    {
      id: "pufferfish",
      name: "mods.games.howtofish.actions.pufferfish",
    },
    {
      id: "spider_crab",
      name: "mods.games.howtofish.actions.spider_crab",
    },
    {
      id: "lava_whale",
      name: "mods.games.howtofish.actions.lava_whale",
    },
    {
      id: "boss_heal",
      name: "mods.games.howtofish.actions.boss_heal",
      amount: true,
      unit: "percent",
      max: 100,
    },
    {
      id: "boss_hurt",
      name: "mods.games.howtofish.actions.boss_hurt",
      amount: true,
      unit: "percent",
      max: 100,
    },
    // Movement
    {
      id: "fast_walk",
      name: "mods.games.howtofish.actions.fast_walk",
      amount: true,
      unit: "seconds",
    },
    {
      id: "slow_walk",
      name: "mods.games.howtofish.actions.slow_walk",
      amount: true,
      unit: "seconds",
    },
    {
      id: "high_jump",
      name: "mods.games.howtofish.actions.high_jump",
      amount: true,
      unit: "seconds",
    },
    {
      id: "low_gravity",
      name: "mods.games.howtofish.actions.low_gravity",
      amount: true,
      unit: "seconds",
    },
    {
      id: "reverse_controls",
      name: "mods.games.howtofish.actions.reverse_controls",
      amount: true,
      unit: "seconds",
    },
    {
      id: "reverse_look",
      name: "mods.games.howtofish.actions.reverse_look",
      amount: true,
      unit: "seconds",
    },
    {
      id: "freeze",
      name: "mods.games.howtofish.actions.freeze",
      amount: true,
      unit: "seconds",
    },
    {
      id: "slippery",
      name: "mods.games.howtofish.actions.slippery",
      amount: true,
      unit: "seconds",
    },
    {
      id: "jumping",
      name: "mods.games.howtofish.actions.jumping",
      amount: true,
      unit: "seconds",
    },
    {
      id: "crouch",
      name: "mods.games.howtofish.actions.crouch",
      amount: true,
      unit: "seconds",
    },
    {
      id: "launch",
      name: "mods.games.howtofish.actions.launch",
    },
    {
      id: "push",
      name: "mods.games.howtofish.actions.push",
    },
    {
      id: "spin",
      name: "mods.games.howtofish.actions.spin",
    },
    {
      id: "teleport",
      name: "mods.games.howtofish.actions.teleport",
    },
    {
      id: "to_start",
      name: "mods.games.howtofish.actions.to_start",
    },
    // The boat, while the player is on it
    {
      id: "boat_launch",
      name: "mods.games.howtofish.actions.boat_launch",
    },
    {
      id: "boat_push",
      name: "mods.games.howtofish.actions.boat_push",
    },
    {
      id: "boat_spin",
      name: "mods.games.howtofish.actions.boat_spin",
    },
    {
      id: "motor_off",
      name: "mods.games.howtofish.actions.motor_off",
      amount: true,
      unit: "seconds",
    },
    // The view and the islands
    {
      id: "upside_down",
      name: "mods.games.howtofish.actions.upside_down",
      amount: true,
      unit: "seconds",
    },
    {
      id: "tunnel_vision",
      name: "mods.games.howtofish.actions.tunnel_vision",
      amount: true,
      unit: "seconds",
    },
    {
      id: "dizzy",
      name: "mods.games.howtofish.actions.dizzy",
      amount: true,
      unit: "seconds",
    },
    {
      id: "blackout",
      name: "mods.games.howtofish.actions.blackout",
      amount: true,
      unit: "seconds",
    },
    {
      id: "fog",
      name: "mods.games.howtofish.actions.fog",
      amount: true,
      unit: "seconds",
    },
    {
      id: "earthquake",
      name: "mods.games.howtofish.actions.earthquake",
      amount: true,
      unit: "seconds",
    },
    {
      id: "sunset",
      name: "mods.games.howtofish.actions.sunset",
      amount: true,
      unit: "seconds",
    },
    {
      id: "slow_motion",
      name: "mods.games.howtofish.actions.slow_motion",
      amount: true,
      unit: "seconds",
    },
    {
      id: "fast_motion",
      name: "mods.games.howtofish.actions.fast_motion",
      amount: true,
      unit: "seconds",
    },
    {
      id: "hide_hud",
      name: "mods.games.howtofish.actions.hide_hud",
      amount: true,
      unit: "seconds",
    },
    {
      id: "volcano",
      name: "mods.games.howtofish.actions.volcano",
    },
    {
      id: "next_island",
      name: "mods.games.howtofish.actions.next_island",
    },
    {
      id: "last_island",
      name: "mods.games.howtofish.actions.last_island",
    },
  ],
};

// The game's action with the id, undefined for one it doesn't list (a newer
// Tokio's, or "constructor")
export const modAction = (game: ModGame, id: string): ModAction | undefined =>
  MOD_ACTIONS[game].find((action) => action.id === id);

const MOD_UNIT_TEXTS: Record<ModUnit, MessageKey> = {
  seconds: "minecraft.seconds",
  euros: "mods.amount.euros",
  dollars: "mods.amount.dollars",
  percent: "mods.amount.percent",
};

// An amount in its unit: "60 s", "500 €", "$500", "50 %"
export const modAmountText = (
  language: string,
  unit: ModUnit,
  amount: number,
) => translate(language, MOD_UNIT_TEXTS[unit], { seconds: amount, amount });

// Its name beside its amount, whose percent sign says what "(%)" does
const besideAmount = (language: string, { name }: ModAction) =>
  translate(language, name).replace(/ \(%\)$/, "");

const modUnitOf = (edition: GameEdition, id: string) =>
  isModGame(edition) ? modAction(edition, id)?.unit : undefined;

// A game's overlay look: Minecraft's in games.overlay, each Roblox or mod
// game's in games.looks, the defaults while it has none
export const gameLook = (
  games: Profile["games"],
  game: GameId,
): GamesOverlay =>
  game === "minecraft"
    ? games.overlay
    : (games.looks[game] ?? GamesOverlaySchema.parse({}));

// Tokio's own mob in both editions, a baby zombie riding a chicken (see
// gameCommands), listed after the chicken
const withJockey = ({ mobs, items }: { mobs: Names; items: Names }) => ({
  mobs: Object.fromEntries(
    Object.entries(mobs).flatMap((entry) =>
      entry[0] === "chicken"
        ? [entry, ["chicken_jockey", "Chicken Jockey"]]
        : [entry],
    ),
  ),
  items,
});

// Every mob and item each edition's summon and give take, id → the name the
// game gives it in English (see .claude/skills/minecraft-lists/SKILL.md)
export const MINECRAFT_NAMES: Record<
  MinecraftEdition,
  { mobs: Names; items: Names }
> = { bedrock: withJockey(bedrock), java: withJockey(java) };

// Keys of the names Tokio gives its own steps, translated where they show
export const WEATHER_NAMES: Record<Weather, MessageKey> = {
  clear: "minecraft.weather.clear",
  rain: "minecraft.weather.rain",
  thunder: "minecraft.weather.thunder",
};

export const TIME_NAMES: Record<Time, MessageKey> = {
  day: "minecraft.time.day",
  noon: "minecraft.time.noon",
  night: "minecraft.time.night",
  midnight: "minecraft.time.midnight",
};

export const HAZARD_NAMES: Record<Hazard, MessageKey> = {
  tnt: "minecraft.hazard.tnt",
  tnt_ring: "minecraft.hazard.tnt_ring",
  lightning: "minecraft.hazard.lightning",
  charged_creeper: "minecraft.hazard.charged_creeper",
  evoker_fangs: "minecraft.hazard.evoker_fangs",
  anvil: "minecraft.hazard.anvil",
  harming: "minecraft.hazard.harming",
  launch: "minecraft.hazard.launch",
  launch_water: "minecraft.hazard.launch_water",
  freeze: "minecraft.hazard.freeze",
  lights_out: "minecraft.hazard.lights_out",
  dizzy: "minecraft.hazard.dizzy",
  turn_around: "minecraft.hazard.turn_around",
  random_teleport: "minecraft.hazard.random_teleport",
  cobweb_trap: "minecraft.hazard.cobweb_trap",
  honey_trap: "minecraft.hazard.honey_trap",
  obsidian_prison: "minecraft.hazard.obsidian_prison",
  lava_lake: "minecraft.hazard.lava_lake",
  hole: "minecraft.hazard.hole",
  clear_inventory: "minecraft.hazard.clear_inventory",
  random_boss: "minecraft.hazard.random_boss",
  meteor: "minecraft.hazard.meteor",
  laser: "minecraft.hazard.laser",
  super_laser: "minecraft.hazard.super_laser",
  super_duper_laser: "minecraft.hazard.super_duper_laser",
};

export const HELP_NAMES: Record<Help, MessageKey> = {
  netherite_armor: "minecraft.help.netherite_armor",
  netherite_kit: "minecraft.help.netherite_kit",
  heal: "minecraft.help.heal",
  regeneration: "minecraft.help.regeneration",
  absorption: "minecraft.help.absorption",
  resistance: "minecraft.help.resistance",
  fire_resistance: "minecraft.help.fire_resistance",
  speed: "minecraft.help.speed",
  jump_boost: "minecraft.help.jump_boost",
  strength: "minecraft.help.strength",
  slow_falling: "minecraft.help.slow_falling",
  water_breathing: "minecraft.help.water_breathing",
  night_vision: "minecraft.help.night_vision",
  invisibility: "minecraft.help.invisibility",
};

// What the Netherite armor help puts on: head, chest, legs, feet
export const NETHERITE_ARMOR: readonly string[] = [
  "netherite_helmet",
  "netherite_chestplate",
  "netherite_leggings",
  "netherite_boots",
];

// What Java summons but isn't a living mob, and Tokio's chicken jockey (two
// mobs), which the mod can't turn the player into
export const NOT_MOBS: readonly string[] = [
  "tnt",
  "lightning_bolt",
  "end_crystal",
  "experience_orb",
  "firework_rocket",
  "chicken_jockey",
];

// What the Netherite kit help gives, besides the armor it puts on, and how
// many. On Java the bow has Infinity, but a plain Bedrock bow needs arrows.
export const NETHERITE_KIT: readonly (readonly [string, number])[] = [
  ["netherite_sword", 1],
  ["bow", 1],
  ["arrow", 64],
  ["netherite_pickaxe", 1],
  ["netherite_axe", 1],
];

// The hazards an amount repeats; the rest run once, as a second anvil has no
// room and a second effect does nothing
export const REPEATED_HAZARDS: readonly Hazard[] = [
  "lightning",
  "charged_creeper",
  "evoker_fangs",
];

// The hazards whose amount shows: the repeated ones, and the meteor, whose
// mod drops that many in one command
export const COUNTED_HAZARDS: readonly Hazard[] = [
  ...REPEATED_HAZARDS,
  "meteor",
];

// The Tokio mod's own steps, which Bedrock has nothing like
export const JAVA_ONLY_STEPS: readonly GameStep["type"][] = [
  "morph",
  "unmorph",
];

// The steps Tokio's Roblox games take, the kit's (its PROTOCOL.md), in the
// page's order. Spawn and give name the place's models and tools.
export const ROBLOX_STEPS = [
  "message",
  "spawn",
  "give",
  "explosion",
  "launch",
  "effect",
  "reset",
  "heal",
  "event",
] as const satisfies readonly GameStep["type"][];
export type RobloxStepKind = (typeof ROBLOX_STEPS)[number];

// The most steps the kit takes in one run
export const ROBLOX_MAX_STEPS = 20;

// The Roblox steps Minecraft has nothing like
export const ROBLOX_ONLY_STEPS: readonly GameStep["type"][] =
  ROBLOX_STEPS.filter((kind) => kind !== "spawn" && kind !== "give");

// Keys of the Roblox steps' names, in the step picker and the overlay
export const ROBLOX_STEP_NAMES: Record<RobloxStepKind, MessageKey> = {
  message: "roblox.steps.message",
  spawn: "roblox.steps.spawn",
  give: "roblox.steps.give",
  explosion: "roblox.steps.explosion",
  launch: "roblox.steps.launch",
  effect: "roblox.steps.effect",
  reset: "roblox.steps.reset",
  heal: "roblox.steps.heal",
  event: "roblox.steps.event",
};

export const ROBLOX_EFFECT_NAMES: Record<RobloxEffect, MessageKey> = {
  speed: "roblox.effect.speed",
  jump: "roblox.effect.jump",
  low_gravity: "roblox.effect.low_gravity",
  freeze: "roblox.effect.freeze",
  giant: "roblox.effect.giant",
  tiny: "roblox.effect.tiny",
};

// The result codes the kit reports for a step (its PROTOCOL.md)
const ROBLOX_RESULT_CODES = [
  "unknown_step",
  "unknown_model",
  "unknown_tool",
  "unknown_event",
  "no_character",
  "bad_value",
  "failed",
] as const;

// What a step's result code says, in Tokio's words; a code from a newer kit
// gets the general one. Its params fill the text (name, event, field).
export function robloxResultKey(code: string): MessageKey {
  const known = ROBLOX_RESULT_CODES.find((listed) => listed === code);
  return known ? `roblox.result.${known}` : "roblox.result.other";
}

// The Tokio mod's own hazards, each with the Bedrock one closest to it, which
// an action switched to Bedrock takes
export const JAVA_ONLY_HAZARDS: Partial<Record<Hazard, Hazard>> = {
  meteor: "tnt",
  laser: "lightning",
  super_laser: "lightning",
  super_duper_laser: "lightning",
};

/**
 * The gifts' names as the language lists them with "or", at most `max` of
 * them (see listOf), null while the lists don't have any of them yet. For an
 * id in gifts twice, the first entry wins.
 */
export function giftNames(
  ids: number[],
  gifts: CustomGift[],
  language: string,
  max?: number,
): string | null {
  const names = ids.flatMap(
    (id) => gifts.find((gift) => gift.value === id)?.label ?? [],
  );
  return names.length > 0 ? listOf(language, names, { type: "or", max }) : null;
}

/**
 * The event's own text on the games overlay, in the language: the gifts'
 * names, "100 likes", chat's keyword quoted like the timer's carousel (“tnt”,
 * none without one, as its bubble says chat), or the trigger's name.
 * For an id in gifts twice, the first entry wins, so TikTok's list goes first.
 */
export function gameEventText(
  action: GameAction,
  gifts: CustomGift[],
  language: string,
) {
  const { trigger, likes_every } = action;
  const label = translate(language, ALERT_TRIGGER_LABELS[trigger.type]);
  if (trigger.type === TOKIO_EVENTS.GIFT) {
    if (trigger.gifts.length === 0)
      return translate(language, "common.anyGift");
    return giftNames(trigger.gifts, gifts, language) ?? label;
  }
  if (trigger.type === TOKIO_EVENTS.LIKE) {
    return translate(language, "minecraft.likes", { count: likes_every });
  }
  if (trigger.type === TOKIO_EVENTS.CHAT) {
    const keyword = trigger.keyword.trim();
    return keyword ? `“${keyword}”` : "";
  }
  return label;
}

/**
 * How many likes a Like action takes, shown in its heart's corner like the
 * action's count. 0 for every like, and for other events.
 */
export function gameEventCount({ trigger, likes_every }: GameAction) {
  return trigger.type === TOKIO_EVENTS.LIKE && likes_every > 1
    ? likes_every
    : 0;
}

// What an action does, with nothing of its trigger or its overlay
type ActionSteps = Pick<GameAction, "edition" | "steps">;

// The first mob or item the action makes, its timed morph, or its first mod
// step whose action takes an amount
const firstCounted = ({ edition, steps }: ActionSteps) =>
  steps.find(
    (step) =>
      step.type === "spawn" ||
      step.type === "give" ||
      (step.type === "morph" && step.seconds !== null) ||
      (step.type === "mod" &&
        isModGame(edition) &&
        modAction(edition, step.action)?.amount),
  );

/**
 * How many of its first mob or item the action makes, how long its morph
 * lasts, or its first counted mod step's amount, shown in its picture's
 * corner like an inventory's stack: "5", "30 s". "" for one, or none.
 */
export function gameCount(action: ActionSteps, language: string) {
  const first = firstCounted(action);
  if (first?.type === "morph") {
    return translate(language, "minecraft.seconds", {
      seconds: first.seconds ?? 0,
    });
  }
  const unit = first?.type === "mod" && modUnitOf(action.edition, first.action);
  if (first?.type === "mod" && unit) {
    return modAmountText(language, unit, first.amount);
  }
  const amount = first && "amount" in first ? first.amount : 0;
  return amount > 1 ? String(amount) : "";
}

// Whether the picture's corner count is a length: a morph's or seconds'
const isTimed = (action: GameAction) => {
  const first = firstCounted(action);
  return (
    first?.type === "morph" ||
    (first?.type === "mod" &&
      modUnitOf(action.edition, first.action) === "seconds")
  );
};

/**
 * What the action makes, the default of its name on the games overlay:
 * "Primed TNT", "Zombie ×5, Thunder". Mobs and items as the game names them
 * in English, a Roblox game's models and tools as its place names them,
 * Tokio's own steps and mod games' actions in the language. Commands,
 * messages and Roblox events have none.
 * With `counted`, its picture shows the first mob's or item's count, so the
 * name leaves it out: "Zombie, Thunder".
 */
export function gameStepsText(
  action: ActionSteps,
  language: string,
  counted = false,
) {
  const { edition, steps } = action;
  const names =
    isRobloxGame(edition) || isModGame(edition)
      ? undefined
      : MINECRAFT_NAMES[edition];
  const first = counted ? firstCounted(action) : undefined;
  const t = (key: MessageKey) => translate(language, key);
  // An id the list doesn't have names nothing, "constructor" included
  const named = (step: GameStep, name: string | undefined, amount: number) =>
    name === undefined
      ? []
      : amount > 1 && step !== first
        ? `${name} ×${amount}`
        : name;
  // Without a list (Roblox), the name is the id itself, none when empty
  const listed = (list: Names | undefined, id: string) =>
    list
      ? Object.hasOwn(list, id)
        ? list[id]
        : undefined
      : id.trim() || undefined;
  const mobs = names?.mobs;
  const items = names?.items;
  return steps
    .flatMap((step) => {
      if (step.type === "spawn") {
        return named(step, listed(mobs, step.mob), step.amount);
      }
      if (step.type === "give") {
        return named(step, listed(items, step.item), step.amount);
      }
      if (step.type === "morph") {
        const mob = listed(mobs, step.mob);
        return mob === undefined
          ? []
          : translate(language, "minecraft.morph", { mob });
      }
      if (step.type === "unmorph") return t("minecraft.unmorph");
      if (step.type === "weather") return t(WEATHER_NAMES[step.weather]);
      if (step.type === "time") return t(TIME_NAMES[step.time]);
      if (step.type === "hazard") {
        const counted = COUNTED_HAZARDS.includes(step.hazard);
        return named(
          step,
          t(HAZARD_NAMES[step.hazard]),
          counted ? step.amount : 1,
        );
      }
      if (step.type === "help") return t(HELP_NAMES[step.help]);
      if (step.type === "effect") return t(ROBLOX_EFFECT_NAMES[step.effect]);
      if (
        step.type === "explosion" ||
        step.type === "launch" ||
        step.type === "reset" ||
        step.type === "heal"
      ) {
        return t(ROBLOX_STEP_NAMES[step.type]);
      }
      if (step.type === "mod") {
        const known = isModGame(edition)
          ? modAction(edition, step.action)
          : undefined;
        if (!known) return [];
        if (known.unit) {
          const name = besideAmount(language, known);
          return step === first
            ? name
            : `${name} ${modAmountText(language, known.unit, step.amount)}`;
        }
        return named(step, t(known.name), known.amount ? step.amount : 1);
      }
      return [];
    })
    .join(", ");
}

// The event's pictures: its gifts' or emotes', Tokio's own for follows,
// shares, likes, chat and Super Fans, none without any picked
export function gameEventPictures(
  action: GameAction,
  gifts: CustomGift[],
  emotes: SavedEmote[],
): string[] {
  const { trigger } = action;
  const sprite = EVENT_SPRITES[trigger.type];
  if (sprite) return [sprite];
  const pictures =
    trigger.type === TOKIO_EVENTS.GIFT
      ? trigger.gifts.map((id) => gifts.find((g) => g.value === id)?.img)
      : trigger.type === EMOTE_TRIGGER
        ? trigger.emotes.map((id) => emotes.find((e) => e.id === id)?.image)
        : [];
  // They take turns in one place, so two gifts with one picture show it once
  return [...new Set(pictures.filter((src): src is string => !!src))];
}

// What a step does in its game, whatever its amount
const stepKey = (game: GameId, step: GameStep) => {
  const what =
    step.type === "mod"
      ? step.action
      : step.type === "hazard"
        ? step.hazard
        : step.type === "help"
          ? step.help
          : step.type === "spawn" || step.type === "morph"
            ? step.mob
            : step.type === "give"
              ? step.item
              : "";
  return `${game} ${step.type} ${what}`;
};

const STEP_PICTURES = new Map(
  ([...MINECRAFT_EDITIONS, ...MOD_GAMES] as const).flatMap((edition) =>
    READY_ACTIONS[edition].flatMap(({ picture, steps }) =>
      steps.map((step) => [stepKey(gameIdOf(edition), step), picture] as const),
    ),
  ),
);

/** Tokio's picture of what a step does, for those that have one */
export const stepPicture = (
  edition: GameEdition,
  step: GameStep,
): GamePicture | undefined =>
  STEP_PICTURES.get(stepKey(gameIdOf(edition), step)) ??
  (step.type === "mod" ? SHARED_PICTURES[step.action] : undefined);

/**
 * Tokio's picture an action shows without one from the library: the one
 * picked, or on auto that of its first step that has one.
 */
export function actionPicture({ edition, steps, overlay }: GameAction) {
  if (overlay.picture !== "auto") return overlay.picture;
  for (const step of steps) {
    const picture = stepPicture(edition, step);
    if (picture) return picture;
  }
  return null;
}

/** Where an action's picture loads from: the library's, else Tokio's own */
export function actionPictureURL(
  action: GameAction,
  mediaURL: (file: string) => string,
) {
  const { image } = action.overlay;
  if (image) return mediaURL(image.file);
  const picture = actionPicture(action);
  return picture && gamePictureURL(picture);
}

/**
 * The rows of the games overlay, for main to send and the Games page to
 * preview: each enabled action shown on it, with a picture or a name, in
 * order, its automatic texts in the language. mediaURL turns a Minecraft
 * picture's file into the URL that loads it.
 */
export function gameOverlayRows(
  games: Profile["games"],
  {
    gifts,
    emotes,
    mediaURL,
    language,
  }: {
    gifts: CustomGift[];
    emotes: SavedEmote[];
    mediaURL: (file: string) => string;
    language: string;
  },
): GameOverlayRow[] {
  return games.actions.flatMap((action) => {
    const { overlay } = action;
    const image = actionPictureURL(action, mediaURL);
    // On its picture's corner
    const count = image ? gameCount(action, language) : "";
    const name =
      overlay.name.trim() || gameStepsText(action, language, count !== "");
    if (!action.enabled || !overlay.show || (!image && !name)) {
      return [];
    }
    const game = gameIdOf(action.edition);
    return [
      {
        id: action.id,
        game,
        pictures: gameEventPictures(action, gifts, emotes),
        event: overlay.event.trim() || gameEventText(action, gifts, language),
        // A chat's message shows beside its bubble
        withText: action.trigger.type === TOKIO_EVENTS.CHAT,
        eventCount: gameEventCount(action),
        image,
        name,
        count,
        timed: count !== "" && isTimed(action),
        column: Math.min(overlay.column, gameLook(games, game).columns),
      },
    ];
  });
}

export type StepKind = GameStep["type"];
type Step<K extends StepKind> = Extract<GameStep, { type: K }>;

// What a new step of each kind starts as
const NEW_STEPS: { [K in StepKind]: Step<K> } = {
  spawn: { type: "spawn", mob: "zombie", amount: 1, name: "" },
  // Until turned back, the user's call
  morph: { type: "morph", mob: "zombie", seconds: null },
  unmorph: { type: "unmorph" },
  give: {
    type: "give",
    item: "diamond",
    amount: 1,
    enchanted: false,
    replace: false,
  },
  weather: { type: "weather", weather: "clear" },
  time: { type: "time", time: "day" },
  hazard: {
    type: "hazard",
    hazard: "tnt",
    amount: 1,
    fuse: 4,
    height: 50,
    seconds: 1,
    duration: 10,
    distance: 1000,
    depth: 10,
  },
  help: {
    type: "help",
    help: "netherite_armor",
    duration: 30,
    enchanted: false,
    replace: false,
  },
  command: { type: "command", command: "" },
  explosion: { type: "explosion", kill: false },
  launch: { type: "launch", height: 50 },
  effect: { type: "effect", effect: "speed", seconds: 10 },
  reset: { type: "reset" },
  heal: { type: "heal" },
  message: { type: "message", text: "" },
  event: { type: "event", event: "", text: "" },
  mod: { type: "mod", action: "", amount: 1 },
};

// A Roblox game's spawn and give start as Minecraft's zombie and diamond:
// the page picks the place's first model or tool. A mod game's step comes
// from createModStep.
export const createStep = (kind: StepKind): GameStep => ({
  ...NEW_STEPS[kind],
});

// A new step of a mod game: its first action
export const createModStep = (game: ModGame): GameStep => ({
  type: "mod",
  action: MOD_ACTIONS[game][0].id,
  amount: 1,
});

// A new game action: a follow spawns a zombie in Minecraft, shows a message
// in a Roblox game, whose models are the place's own, and does a mod game's
// first action, unless it's a ready-made one
// type: the event it starts on, newRowTrigger's for the profile
export function createAction(
  edition: GameEdition,
  type: AlertTrigger = TOKIO_EVENTS.FOLLOW,
  ready?: ReadyAction,
): GameAction {
  return {
    id: crypto.randomUUID(),
    enabled: true,
    edition,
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
    likes_every: 100,
    steps: ready?.steps.map((step) => ({ ...step })) ?? [
      isModGame(edition)
        ? createModStep(edition)
        : createStep(isRobloxGame(edition) ? "message" : "spawn"),
    ],
    overlay: {
      show: true,
      image: null,
      picture: "auto",
      event: "",
      name: "",
      column: 1,
    },
  };
}

/**
 * A mod step as the Games page and MCP show the step that ran: its action's
 * name, with " ×N" when it takes an amount above 1 (" 60 s", " 500 €" or
 * " 50 %" in its unit, whatever the amount), or the id of one Tokio
 * doesn't list.
 */
export function modStepName(
  game: ModGame,
  { action, amount }: { action: string; amount: number },
  language: string,
) {
  const known = modAction(game, action);
  if (!known) return action;
  if (known.unit) {
    return `${besideAmount(language, known)} ${modAmountText(language, known.unit, amount)}`;
  }
  const name = translate(language, known.name);
  return known.amount && amount > 1 ? `${name} ×${amount}` : name;
}
