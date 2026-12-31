import {
  ALERT_TRIGGERS,
  GAME_PICTURES,
  type GameAction,
  GameActionSchema,
  type GameId,
  GamesOverlaySchema,
  type GameStep,
  GameStepSchema,
  MINECRAFT_EDITIONS,
  MOD_GAMES,
  MOD_STEP_MAX_AMOUNT,
  type ModGame,
  type ModInstallGame,
  type Profile,
  TriggerSchema,
} from "@/common/schemas";
import {
  countedVariables,
  createAction,
  newRowTrigger,
  gameIdOf,
  GAMES_PATH,
  gameLook,
  gameStepsText,
  getGameOverlayURL,
  isModGame,
  isRobloxGame,
  JAVA_ONLY_HAZARDS,
  JAVA_ONLY_STEPS,
  MINECRAFT_NAMES,
  MOD_ACTIONS,
  modAction,
  NOT_MOBS,
  ROBLOX_ONLY_STEPS,
  samplePlatform,
} from "@/common/util";
import { APP_EVENTS, APP_EVENTS_RESPONSE } from "@/common/types";
import { z } from "zod";
import {
  type CallToolResult,
  deepMerge,
  fail,
  guardProfile,
  invalid,
  invokeOk,
  ok,
  profileOf,
  pushProfile,
  PLATFORM_NOTE,
} from "../common";
import {
  defineKind,
  defineSection,
  type Handler,
  type Kinds,
  type Sections,
  type ToolDef,
} from "../defs";

/**
 * Saves the profile's games with `actions`, the stored look kept, through
 * the Games page's handler, then sends the window the profile. The guard
 * comes from before the profile was read.
 */
async function saveActions(
  handler: Handler,
  games: Profile["games"],
  actions: GameAction[],
  changed: () => CallToolResult | undefined,
) {
  const refused = changed();
  if (refused) return { error: refused };
  const { error } = await invokeOk(
    handler,
    APP_EVENTS.UPDATE_GAMES_SETTINGS,
    { settings: { actions, overlay: games.overlay, looks: games.looks } },
    APP_EVENTS_RESPONSE.UPDATE_GAMES_SETTINGS,
  );
  // Also after a failed save: the window shows what main holds
  await pushProfile(handler);
  return { error };
}

// shortcut: Minecraft's editions and steps, and the mod games', only while
// Tokio's Roblox games are hidden (the user's call); reverting the commit
// that hid them brings back their editions, steps, sections and
// unpair_roblox
const ActionSchema = GameActionSchema.extend({
  edition: z.enum([...MINECRAFT_EDITIONS, ...MOD_GAMES]).default("bedrock"),
  // A profile drops a picture it doesn't know; here it's a mistake to refuse
  overlay: GameActionSchema.shape.overlay
    .unwrap()
    .extend({
      picture: z
        .enum(["auto", ...GAME_PICTURES])
        .nullable()
        .default("auto"),
    })
    .prefault({}),
  steps: z.array(
    z.discriminatedUnion(
      "type",
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the same list, Roblox's steps left out
      GameStepSchema.options.filter(
        (step) => !ROBLOX_ONLY_STEPS.includes(step.shape.type.value),
      ) as typeof GameStepSchema.options,
    ),
  ),
});

// What a mod game's step would get wrong: another game's step, an action its
// mod doesn't know, or an amount the Games page has no field for or that's
// over the action's most
function modStepProblem(game: ModGame, step: GameStep): string | undefined {
  if (step.type !== "mod") {
    return `${game} actions take only mod steps, not ${step.type}.`;
  }
  const known = modAction(game, step.action);
  if (!known) {
    return `${step.action} isn't a ${game} action: use one of ${MOD_ACTIONS[game].map((a) => a.id).join(", ")}.`;
  }
  if (!known.amount && step.amount !== 1) {
    return `${step.action} takes no amount.`;
  }
  if (known.max !== undefined && step.amount > known.max) {
    return `${step.action} takes at most ${known.max}.`;
  }
  return undefined;
}

// What would run nothing: an id the edition's lists don't have, one of the
// Tokio mod's steps on Bedrock, or a mod step on Minecraft
function stepProblem({
  edition,
  steps,
}: {
  edition: z.infer<typeof ActionSchema>["edition"];
  steps: GameStep[];
}): string | undefined {
  if (isModGame(edition)) {
    for (const step of steps) {
      const problem = modStepProblem(edition, step);
      if (problem) return problem;
    }
    return undefined;
  }
  const { mobs, items } = MINECRAFT_NAMES[edition];
  for (const step of steps) {
    if (step.type === "mod") {
      return "Mod steps are for mod games' actions, like playrooms, not Minecraft.";
    }
    if (
      (step.type === "spawn" || step.type === "morph") &&
      !Object.hasOwn(mobs, step.mob)
    ) {
      return `${step.mob} isn't a ${edition} mob id.`;
    }
    if (step.type === "morph" && NOT_MOBS.includes(step.mob)) {
      return `The player can't turn into ${step.mob}: it isn't a living mob.`;
    }
    if (step.type === "give" && !Object.hasOwn(items, step.item)) {
      return `${step.item} isn't a ${edition} item id.`;
    }
    if (edition !== "bedrock") continue;
    if (
      JAVA_ONLY_STEPS.includes(step.type) ||
      (step.type === "hazard" && Object.hasOwn(JAVA_ONLY_HAZARDS, step.hazard))
    ) {
      return `The ${step.type === "hazard" ? step.hazard : step.type} step needs the Tokio mod: Java Edition only.`;
    }
  }
  return undefined;
}

// The Games page has no minimum or roles, so an action that had them would
// skip events for a reason the streamer can't see or clear
const ActionTriggerSchema = TriggerSchema.omit({
  min_coins: true,
  roles: true,
});

// Never a Roblox game's, hidden with them
const findAction = (games: Profile["games"], id: string) =>
  games.actions.find((a) => a.id === id && !isRobloxGame(a.edition));

const noAction = (id: string) =>
  fail(`There's no game action ${id}: list game_action gives the ids.`);

// The trigger's variables a step's text (a command, a mob's name) can hold
const VARIABLES = ALERT_TRIGGERS.map((trigger) => {
  const names = countedVariables(trigger);
  return `${trigger}: ${names.length ? names.map((v) => `{${v}}`).join(" ") : "none"}`;
}).join("; ");

// What a game's overlay URL is, and each column's when there are several
const overlayURLs = (game: GameId, columns: number) => ({
  overlayURL: getGameOverlayURL(game),
  // A browser source per column, when there are several
  columnURLs:
    columns > 1
      ? Array.from({ length: columns }, (_, i) =>
          getGameOverlayURL(game, i + 1),
        )
      : [],
});

const LOOK_NOTES =
  "layout list stacks the rows, horizontal puts them side by side, carousel shows one at a time. format sticker puts the event's picture on the corner of the action's. columns splits the rows into that many overlays, each at its own URL (columnURLs); an action's overlay.column picks one. Colors are #rrggbb or #rrggbbaa. font is a font installed on the PC that runs the streaming app, empty for Tokio's.";

// A game's overlay look, for the active profile: Minecraft's in
// games.overlay, a Roblox game's in games.looks
const lookSection = (game: GameId, notes: string) =>
  defineSection({
    schema: GamesOverlaySchema.strict(),
    read: async (handler) =>
      GamesOverlaySchema.parse(
        gameLook((await profileOf(handler)).games, game),
      ),
    write: async (handler, values) => {
      // The guard update_settings checked holds until the read's await
      const changed = guardProfile(handler);
      const games = (await profileOf(handler)).games;
      const { error } = await saveActions(
        handler,
        game === "minecraft"
          ? { ...games, overlay: values }
          : { ...games, looks: { ...games.looks, [game]: values } },
        games.actions,
        changed,
      );
      return error ?? ok("Saved.");
    },
    info: async (handler) =>
      overlayURLs(
        game,
        gameLook((await profileOf(handler)).games, game).columns,
      ),
    notes: `${notes} ${LOOK_NOTES}`,
  });

// The game's Tokio mod on this computer, read only: installing, updating and
// removing it stay the streamer's, on the Games page
const modInfo = async (
  { modInstallService }: Handler,
  game: ModInstallGame,
) => {
  const { state, installed, minecraft, latest } =
    await modInstallService.status(game);
  return {
    installed,
    other_mod: state === "other",
    latest: latest?.version ?? null,
    update_available: state === "update" || state === "breaking",
    ...(game === "minecraft" && {
      minecraft,
      latest_minecraft: latest?.minecraft ?? null,
    }),
  };
};

const MOD_NOTES =
  "mod (read only) is the game's Tokio mod on this computer: installed (its version, or null), other_mod (another mod's version.dll is where Tokio's goes), latest (the newest version Tokio offers, null when it can't read the list) and update_available. The streamer installs, updates and removes it on Tokio's Games page; Tokio also updates it by itself unless they turned that off in Settings.";

const modSection = (game: ModGame, name: string) =>
  defineSection({
    schema: z
      .object({ [game]: z.object({ enabled: z.boolean() }).strict() })
      .strict(),
    read: ({ storeManagerService }) => ({
      [game]: {
        enabled: storeManagerService.getSettings().games[game].enabled,
      },
    }),
    write: async (handler, values) => {
      const { error, data } = await invokeOk(
        handler,
        APP_EVENTS.SET_GAMES_SETTINGS,
        { settings: { [game]: { enabled: values[game].enabled } } },
        APP_EVENTS_RESPONSE.GAMES,
      );
      const status = data?.data?.status[game];
      return (
        error ??
        ok({ status: status && { state: status.state, error: status.error } })
      );
    },
    info: async (handler) => {
      const { state, error } = handler.gamesService.status()[game];
      return { status: { state, error }, mod: await modInfo(handler, game) };
    },
    notes: `${game}.enabled makes Tokio listen for ${name} on port 37893 while it's on, the same for every profile. The game joins by itself through the Tokio mod for ${name}, a version.dll in the game's folder. status.state is off, waiting (no game yet), connected or error. ${MOD_NOTES}`,
  });

const modLookSection = (game: ModGame, name: string) =>
  lookSection(
    game,
    `How the games overlay of ${name} looks, for the active profile. Each ${name} game action is a row: the event's pictures or text, an arrow, then the action's picture and name (each action's own \`overlay\` field sets those).`,
  );

export const sections: Sections = {
  games_overlay: lookSection(
    "minecraft",
    "How the games overlay looks, for the active profile. Each game action is a row: the event's pictures or text, an arrow, then the action's picture and name (each action's own `overlay` field sets those).",
  ),
  minecraft: defineSection({
    schema: z
      .object({
        minecraft: z.object({ enabled: z.boolean() }).strict(),
      })
      .strict(),
    read: ({ storeManagerService }) => ({
      minecraft: {
        enabled: storeManagerService.getSettings().games.minecraft.enabled,
      },
    }),
    write: async (handler, values) => {
      const { error, data } = await invokeOk(
        handler,
        APP_EVENTS.SET_GAMES_SETTINGS,
        { settings: { minecraft: { enabled: values.minecraft.enabled } } },
        APP_EVENTS_RESPONSE.GAMES,
      );
      const status = data?.data?.status.minecraft;
      return (
        error ??
        ok({
          status: status && {
            state: status.state,
            edition: status.edition,
            error: status.error,
          },
        })
      );
    },
    info: async (handler) => {
      const { state, edition, error } = handler.gamesService.status().minecraft;
      return {
        status: { state, edition, error },
        mod: await modInfo(handler, "minecraft"),
      };
    },
    notes: `minecraft.enabled makes Tokio listen for Minecraft on port 37892, the same for every profile. Then the player joins from the game's chat: Bedrock with /connect localhost:37892 in a world with cheats on (after Settings → General → Network settings → Enable WebSockets); Java Edition with /tokio connect, from the Tokio mod. status.state is off, waiting (no game yet), connected (with its edition) or error. ${MOD_NOTES} For Java Edition's mod, minecraft and latest_minecraft are the Minecraft versions the installed and the newest jar are for, as Fabric writes them (~26.3).`,
  }),
  playrooms: modSection("playrooms", "Playrooms"),
  playrooms_overlay: modLookSection("playrooms", "Playrooms"),
  ballpicker: modSection("ballpicker", "Ball Picker"),
  ballpicker_overlay: modLookSection("ballpicker", "Ball Picker"),
  peak: modSection("peak", "PEAK"),
  peak_overlay: modLookSection("peak", "PEAK"),
  onemillioncoins: modSection("onemillioncoins", "One Million Coins"),
  onemillioncoins_overlay: modLookSection(
    "onemillioncoins",
    "One Million Coins",
  ),
  shredabillion: modSection("shredabillion", "Shred a Billion"),
  shredabillion_overlay: modLookSection("shredabillion", "Shred a Billion"),
  quadrillioncarrots: modSection("quadrillioncarrots", "Quadrillion Carrots"),
  quadrillioncarrots_overlay: modLookSection(
    "quadrillioncarrots",
    "Quadrillion Carrots",
  ),
  drinktheocean: modSection("drinktheocean", "Drink the Ocean"),
  drinktheocean_overlay: modLookSection("drinktheocean", "Drink the Ocean"),
  howtofish: modSection("howtofish", "How to Fish"),
  howtofish_overlay: modLookSection("howtofish", "How to Fish"),
};

// What each Playrooms action does, for the kind's notes
const PLAYROOMS_ACTIONS = [
  "rain_balls: balls fall near the player, 200 a second (amount: how many, at most 200,000)",
  "rain_balls_around: balls fall all around (amount, at most 200,000)",
  "rain_golden: golden balls fall near the player (amount, at most 200,000)",
  "rain_rainbow: rainbow balls fall near the player (amount, at most 200,000)",
  "ball_burst: balls burst out around the player (amount, at most 1,000)",
  "clean_balls: clears balls near the player (amount)",
  "clean_balls_around: clears balls all around (amount)",
  "robots: robot vacuums come out (amount, at most 3)",
  "robot_strike: a strike by the robot vacuums (amount: seconds, at most 120)",
  "bag_hole: a hole in the player's bag (amount: percent, at most 100)",
  "gold_turn: the balls turn gold",
  "money_give: gives the player money (amount: euros)",
  "money_take: takes the player's money (amount: euros)",
  "add_time: adds time to the shift's clock (amount: seconds)",
  "remove_time: takes time off the shift's clock (amount: seconds)",
  "sunrise: ends the night, so the morning comes",
  "blackout: the lights go out",
  "lights_out: the lights go out for a while (amount: seconds, at most 60)",
  "restart_day: starts the day over; by night, a new day starts",
  "fake_closing: a fake closing time announcement",
  "creature_harmless, creature_dangerous: the creature turns harmless or dangerous",
  "creature_leaves: the creature leaves for the night",
  "jumpscare: the creature jumps at the player and screams, without killing them",
  "creature_kill: the creature kills the player",
  "vent_scare: a scare from the vents",
  "<tool>_on, <tool>_off: hands the tool to the player or takes it away, until the shift ends; <tool>_lend, <tool>_take: the same for a while (amount: seconds). <tool> is broom, hand_vacuum, flashlight or scanner. None of it changes what the player bought",
  "tool_jam: neither the tools nor the hands pick anything up for a while; bare_hands: only the hands for a while (amount: seconds); random_tool: another of the player's tools in hand",
  "noise: a bell rings near the player and draws the creature (amount: level, at most 4; holiday event only)",
  "cage: locks the player in a cage (amount: seconds, at most 300; holiday event only)",
  "gingerbread_swarm, gift_drop: a swarm of gingerbread, or a gift drops (holiday event only)",
  "elves, scare_elves: elves come, or an elf scare (amount, at most 3; holiday event only)",
  "coffee, apple, banana, lemon, pear: the player has it, with its buff",
].join("; ");

// And each Ball Picker action
const BALLPICKER_ACTIONS = [
  "rain_balls: real balls from the far yards fall around the player, to collect and be paid for (amount: how many). It changes the save: the player's yard has that many more to clean. Thousands at once can slow the game down",
  "empty_bag: the bag's balls are lost, unpaid",
  "super_collect: picks up more balls, faster and from farther away (amount: seconds)",
  "tiny_bag: the bag holds a tenth (amount: seconds)",
  "money_give, money_take: gives or takes money (amount: dollars)",
  "camera_shake: the camera shakes (amount: seconds)",
  "spin: the player turns once around",
  "fly: the player flies, through walls too (amount: seconds)",
  "fast_walk, slow_walk: the player walks twice as fast, or at under half speed (amount: seconds)",
  "teleport: the player and the cart go back to where they start",
  "cart_kick: gets the player out of the cart; cart_recall: sends the empty cart back to its start",
  "<tool>_on, <tool>_off: hands the tool to the player or takes it away, until the save is loaded again; <tool>_lend, <tool>_take: the same for a while (amount: seconds). <tool> is sweeper, picker, vacuum or cart. None of it changes what the player bought",
  "tool_jam: neither the tools nor the hands pick anything up for a while; bare_hands: only the hands for a while (amount: seconds); random_tool: another of the player's tools in hand",
].join("; ");

// And each PEAK action
const PEAK_ACTIONS = [
  "trip, launch: the scout falls over, or flies up as from a cannon",
  "balloons: ties balloons to them (amount, at most 10)",
  "low_gravity, fast, slow, reverse_controls, upside_down, tunnel_vision, blind, camera_shake, skeleton: for a while (amount: seconds). reverse_controls swaps the keyboard's movement keys only",
  "pass_out: they faint for a few seconds; kill: they die",
  "revive: wakes a passed-out scout, or brings a dead one back while a friend still climbs; checkpoint: an extra life, a flag where they stand that their next death returns them to",
  "warp_camp, warp_friend: back to the last campfire, or to a random friend",
  "heal: clears every status but curse and stone; bonus_stamina (amount: percent); infinite_stamina, invincible (amount: seconds); drain_stamina: they let go of the wall",
  "poison, cold, heat, drowsy, hunger, injury, spores, curse, petrify: adds that status (amount: percent of the stamina bar, at most 100; a full bar makes them pass out; curse and petrify last)",
  "thorns: thorns to pull out (amount, at most 20); web: a spider's web to struggle out of; shuffle_status: random statuses; numb: hides the stamina bar (amount: seconds)",
  "random_item, random_food, mystery_mushroom (poisonous half the time), and give_energy_drink, give_lollipop, give_first_aid, give_cure_all, give_rope, give_rope_cannon, give_magic_bean, give_scout_cannon, give_jetpack, give_glider, give_parachute, give_checkpoint, give_bing_bong, give_pandoras_box, give_cursed_skull: puts it in their hands",
  "drop_items: they drop everything; luggage: a closed luggage appears",
  "banana_peels, dynamite (lit), bees, scorpions, beetles, zombies, tumbleweeds: around them, for the whole lobby (amount, at most 10); tornado: follows them; scoutmaster: hunts them (amount: seconds)",
  "storm (amount: seconds; where the area has storms), night, day, fog (it rises now), next_area (everyone to the next campfire): only when the streamer hosts the lobby",
].join("; ");

// And each One Million Coins action
const ONE_MILLION_COINS_ACTIONS = [
  "coins: coins fly from the pile to the deposit machine, banked (amount: how many). The vault holds a million, and banking them all is the game: a very large amount plays it for the streamer",
  "coins_back: banked coins go back into the pile, to be dug up again (amount: how many)",
  "fill_bag: fills the player's bag, once it's at least half empty; spill_bag: it bursts, and its coins can be picked up again",
  "robbery: banked coins land on the floor around the player, to be picked up (amount: how many)",
  "skill_points: points for the skill tree, which the game calls proficiency points (amount)",
  "super_collect, big_bag, fast_walk, high_jump, low_gravity: help for a while (amount: seconds)",
  "slow_walk, reverse_controls, freeze, slippery, jumping, tiny_bag, bare_hands, tool_jam: get in the way for a while (amount: seconds). bare_hands takes the tool away; tool_jam stops the digging",
  "random_tool: another of the player's tools in hand; launch, push, spin; teleport: elsewhere on the same floor; to_start: back to where the run began",
  "<tool>_on, <tool>_off: hands the tool to the player or takes it away, until the vault is loaded again; <tool>_lend, <tool>_take: the same for a while (amount: seconds). <tool> is shovel, magnet or pocket_bank, the ones the player can earn",
  "vacuum_lend, tiny_magnet_lend, winch_lend, singularity_lend, rake_lend, railgun_lend, drillvac_lend, grenade_lend, blunderbuss_lend, stormfork_lend, thumper_lend, prism_lend, transmitter_lend: tools the game has but never gives, for a while (amount: seconds). The seismic thumper (thumper_lend) digs up to 82,000 coins at a time",
  "upside_down, tunnel_vision, dizzy, blackout, earthquake: what the player sees, for a while (amount: seconds)",
].join("; ");

// And each Shred a Billion action
const SHRED_A_BILLION_ACTIONS = [
  "bills: money flies from the pile to the shredder, which pays the player for it (amount: how many bills). The vault holds a billion, and shredding them all is the game: a very large amount plays it for the streamer",
  "bills_back: the shredder throws money back into the pile; money_rain: money falls from the ceiling into the pile; avalanche: the game's own (amount: how many bills). A full vault takes no more",
  "fill_bag: fills the player's bag, once it's at least half empty; spill_bag: it bursts, back into the pile",
  "cash, robbery: more or less of the player's dollars (amount: percent of what they have)",
  "points: proficiency points; levels: levels, which bring them (amount: how many)",
  "double_money, double_speed, golden_touch, time_warp, frenzy: the game's boosts (amount: seconds); boost_bill: one appears nearby, to be caught",
  "overdrive, golden_minute, flash_sale: the vault's events (amount: seconds); golden_pallet, jackpot_crate: its treasure hunts. One at a time: the next waits",
  "<gear>_on, <gear>_off: hands it to the player or takes it away, until the vault is loaded again; <gear>_lend, <gear>_take: the same for a while (amount: seconds). <gear> is bucket, shovel, vacuum, jetpack or drones",
  "super_collect, big_bag, fly, high_jump, low_gravity: help for a while (amount: seconds)",
  "jam: the shredder takes nothing; tool_jam, bare_hands, tiny_bag, slow_walk, reverse_controls, reverse_look, freeze, slippery, jumping, knock_down: get in the way for a while (amount: seconds)",
  "random_tool: another of the player's tools in hand; launch, push, spin; teleport: elsewhere on the money; to_start: back to the platform",
  "upside_down, tunnel_vision, dizzy, blackout, earthquake: what the player sees, for a while (amount: seconds)",
].join("; ");

// And each Quadrillion Carrots action
const QUADRILLION_CARROTS_ACTIONS = [
  "carrots: carrots fly to the sell point, which pays the player for them: the ones lying around, then the field's own, then new ones (amount: how many). Selling a field's carrots is the game: a very large amount finishes the field and pays a fortune",
  "carrot_rain: new carrots fall all over the field; carrot_burst: they burst out around the player (amount: how many). They're there to be picked up, and stay in the save until they are: a very large amount slows the game down",
  "fill_bag: fills the player's inventory, once it's at least half empty; burst_bag: it spills on the ground around them",
  "bag_up, bag_down: room for more or fewer carrots in the inventory, until the save is loaded again (amount: how many); big_bag, tiny_bag: five times or a tenth of it, for a while (amount: seconds)",
  "give_coins, steal_coins: more or fewer of the player's coins (amount: how many); cash, robbery: the same (amount: percent of what they have)",
  "robots: that many robots join the player, and collect, sell and pull carrots by themselves until the save is loaded again (amount: how many); robot_lend: one robot for a while, which packs the carrots it brings (amount: seconds)",
  "exploding_carrot: runs after the player until it blows up; air_strike: a plane bombs them (amount: how many, one after the other); mandrake: screams in their face, and can be caught",
  "<tool>_on, <tool>_off: hands the tool to the player or takes it away, until the save is loaded again; <tool>_lend, <tool>_take: the same for a while (amount: seconds). <tool> is fork, rake, vacuum, grenades, boomerang, air_strike or beacon",
  "fast_walk, high_jump, low_gravity: help for a while (amount: seconds)",
  "tool_jam, bare_hands, slow_walk, reverse_controls, reverse_look, freeze, slippery, jumping: get in the way for a while (amount: seconds)",
  "random_tool: another of the player's tools in hand; launch, push, bonk (a rake stepped on), spin; teleport: elsewhere in the field; to_start: back to where they started",
  "upside_down, tunnel_vision, dizzy, blackout, earthquake: what the player sees, for a while (amount: seconds)",
].join("; ");

// And each Drink the Ocean action
const DRINK_THE_OCEAN_ACTIONS = [
  "treasure: a pelican drops a chest on the water, for the player to fetch",
  "sea_down: water leaves the sea, counts as drunk and pays the player (amount: percent of the goal they're on)",
  "sea_up: a wave gives the sea back and throws the player up the beach; small ones close together share a wave (amount: percent of all they drank, at most 100)",
  "kraken: a show of some 20 seconds, always the same: a film of its entrance with the controls locked for 9 s, two waves that give back 25 % of all they drank, ink on the screen and 10 % of their money stolen. Up to three side by side, a fourth waits",
  "drink_or_lose: 60 seconds to drink an amount worked out from their own straw, belly and helpers, or two waves take that share of their water and money; another one waits (amount: percent, at most 100)",
  "rescue: ends everything bad that's running, drink_or_lose too, but not a kraken",
  "giant_sips: sips three times as big; lucky_sips: every sip is a critical one, some five times as big; bottomless: the belly never fills; thin_straw: the game's first straw instead of what they hold (amount: seconds)",
  "fill_belly: a full belly at once, so off to the toilet",
  "give_money, steal_money: more or less money (amount: dollars); cash, robbery: the same (amount: percent of what they have, robbery at most 100)",
  "toilet_jackpot: the game's jackpot, worth 10 % of the goal they're on",
  "sale: everything in the shop 30 % off (amount: seconds)",
  "<helper>_lend: a helper drinks for the player, with the viewer's name over it, and the camera shows it arrive; each gift brings one more, up to six of a kind (amount: seconds). <helper> is crab, pelican, camel, robot, pump (a pump station), whale, vacuum (a giant one), tanker (a supertanker), spout (a waterspout), sun (a second sun), hole (a black hole), ufo or multistraw (a multiverse straw)",
  "sea_horn: all the helpers three times as fast (amount: seconds)",
  "fast_walk, high_jump, low_gravity: help for a while (amount: seconds)",
  "slow_walk, reverse_controls, reverse_look, freeze, slippery, jumping: get in the way for a while (amount: seconds)",
  "launch, push, spin; to_start: back to the start",
  "upside_down, tunnel_vision, dizzy, blackout, earthquake: what the player sees, for a while (amount: seconds)",
].join("; ");

// And each How to Fish action
const HOW_TO_FISH_ACTIONS = [
  "fish_rain: dead fish fall around the player, to sell; a counter shows how many are left (amount: a count)",
  "quick_bites, no_bites: something bites at once, or nothing does; shiny_fish: only drip (shiny) creatures bite; heavy_fish: what bites weighs and pays four times as much; fast_reel, slow_reel (amount: seconds)",
  "line_snap: what hangs on the line gets away; give_bait, steal_bait (amount: a count); cook_fish, burn_fish: the fish in the player's hands sells best, or for nothing",
  "give_money, steal_money (amount: dollars); give_euros, steal_euros: the money of one island (amount: euros); cash, robbery: the dollars again (amount: percent of what there is, robbery at most 100)",
  "double_pay, half_pay: what the player earns meanwhile pays double or half (amount: seconds)",
  "<thing>_give: into the player's hands, for good; <thing>_lend: the same for a while, and it can't be sold (amount: seconds). <thing> is pistol, shotgun, smg, rifle, sniper, bow, knife, knuckles or rod; beer and dynamite have only _give",
  "random_item, random_tool (another one out of their pockets), random_skin, ammo_full, ammo_empty; drop_item, throw_item, drop_items: what they hold, or all they carry",
  "strong_hits (three times the damage), steady_aim, bad_aim, strong_recoil, tool_jam (their click does nothing), bare_hands (amount: seconds)",
  "heal, hurt, feed, starve (amount: percent, at most 100); poison, fire, cleanse; invincible (amount: seconds); kill: the game's real death; revive: up again where they fell, only while they're dead",
  "piranhas, crabs, eels, drippers, angry_fish, giant_fish, tiny_fish: live ones that attack; gulls: seagulls that snatch the fish lying around; dynamite: lit (amount: a count)",
  "a boss: old_pike, sunfish, blue_shark, tuna, goblin_shark, bowhead_whale, manta, albatross, giant_piranha, pufferfish, spider_crab or lava_whale; one at a time, the next waits. boss_heal, boss_hurt: the one that's there (amount: percent, at most 100)",
  "fast_walk, high_jump, low_gravity: help for a while; slow_walk, reverse_controls, reverse_look, freeze, slippery, jumping, crouch: get in the way (amount: seconds)",
  "launch, push, spin, teleport; to_start: back to where the game has players appear",
  "boat_launch, boat_push, boat_spin: the boat, once the player is on it; motor_off (amount: seconds)",
  "upside_down, tunnel_vision, dizzy, blackout, fog, earthquake, sunset, slow_motion, fast_motion, hide_hud: what the player sees, for a while (amount: seconds)",
  "volcano: an eruption, only on the island that has one; next_island, last_island: everybody goes to the next island or the one before",
].join("; ");

export const kinds: Kinds = {
  game_action: defineKind({
    // The saved action without its id. Steps as they're saved (the stored
    // schema migrates old ones first, which describe can't show).
    schema: ActionSchema.omit({ id: true })
      .extend({ trigger: ActionTriggerSchema })
      .strict(),
    notes: [
      "What a LIVE event does in a game, in the active profile: when its trigger fires, its steps run in order, in a game of its edition (bedrock or java for Minecraft, or a mod game: playrooms, ballpicker, peak, onemillioncoins, shredabillion, quadrillioncarrots, drinktheocean or howtofish) that's connected. trigger works as an alert's: type is the event, gifts are gift ids (list gifts) with every_gift to run once per gift instead of once per streak, emotes are emote ids (list emotes), keyword is the chat's. On like, the action runs once every likes_every likes from all viewers.",
      PLATFORM_NOTE,
      "Mob and item ids are the game's own, like zombie or diamond_sword (chicken_jockey is Tokio's), and differ between the editions; an unknown one is refused. morph, unmorph and the meteor and laser hazards are the Tokio mod's, Java only. amount is how many (1 to the step's max). A command step is typed as in the game's chat and runs as the player.",
      `A playrooms action takes only mod steps ({type: "mod", action, amount}), and Minecraft's never do. Playrooms actions run only while the game is connected through its Tokio mod (section playrooms). action is one of: ${PLAYROOMS_ACTIONS}. amount (1 to ${MOD_STEP_MAX_AMOUNT}, or the action's "at most") is a count, seconds, euros or percent as each action says; leave it out on the actions without one. The holiday event ones work only while the game's holiday event runs; the game refuses them otherwise. Ask before adding creature_kill or restart_day: creature_kill runs the game's real death, which in Hardcore ends the run and deletes the save; restart_day starts the day over.`,
      `A ballpicker action works the same way, through section ballpicker, with amount a count, seconds or dollars. action is one of: ${BALLPICKER_ACTIONS}. cart_kick and cart_recall are refused until the player has a cart.`,
      `A peak action works the same way, through section peak, with amount a count, seconds or percent. action is one of: ${PEAK_ACTIONS}. They run only on the island, and wait while the player is dead or passed out. Ask before adding kill, which ends the climb of someone playing alone, or next_area, which skips part of it for everyone.`,
      `A onemillioncoins action works the same way, through section onemillioncoins, with amount a count or seconds. action is one of: ${ONE_MILLION_COINS_ACTIONS}. They run only in the vault, and wait while the game is paused or in a menu. coins, fill_bag, skill_points, to_start, the five that help and handing a tool over take the run off the game's speedrun leaderboards for good, and coins and fill_bag off its lifetime one too: say so before adding the first.`,
      `A shredabillion action works the same way, through section shredabillion, with amount a count, seconds or a percentage. action is one of: ${SHRED_A_BILLION_ACTIONS}. They run only in the vault, and wait while a menu is open. In co-op, only the host's game moves the money and has events. An action that helps takes the run off the game's leaderboard. Ask before a very large bills.`,
      `A quadrillioncarrots action works the same way, through section quadrillioncarrots, with amount a count, seconds or a percentage. action is one of: ${QUADRILLION_CARROTS_ACTIONS}. They run only in a loaded save, and wait while the game is paused or a menu is open. Ask before a very large carrots.`,
      `A drinktheocean action works the same way, through section drinktheocean, with amount seconds, dollars or a percentage. action is one of: ${DRINK_THE_OCEAN_ACTIONS}. They wait while a menu, the main one too, or the shop is open, and what needs water is refused once the ocean is empty. Ask before adding kraken, a high sea_up or a high drink_or_lose: what they take from the run is gone.`,
      `A howtofish action works the same way, through section howtofish, with amount a count, seconds, dollars, euros or a percentage. action is one of: ${HOW_TO_FISH_ACTIONS}. They wait while the game is paused, a menu is open or the player is dead. The streamer has to play alone or host: as a guest, only what happens to their own moves, view and hands works. Ask before adding kill, drop_items or next_island, which moves the whole crew.`,
      `Text in a command, a spawned mob's name and the overlay's texts can hold the trigger's variables: ${VARIABLES}.`,
      "overlay sets its row on the games overlay (overlayURL): show, picture (auto for Tokio's own picture of what the steps do, when it has one, another of Tokio's, or null for the text alone), image (a {name, file} from list minecraft_pictures, which shows instead of picture, or null), event and name (empty for automatic texts) and column. steps replace whole when changed. Ask before adding hazards that can kill the player or wreck their world (tnt, lava_lake, hole, random_boss, clear_inventory).",
    ].join("\n"),
    list: async (handler, { query, limit }) => {
      const wanted = query?.toLowerCase();
      const found = (await profileOf(handler)).games.actions
        .filter((a) => !isRobloxGame(a.edition))
        .map((a) => ({
          id: a.id,
          enabled: a.enabled,
          edition: a.edition,
          trigger: a.trigger.type,
          does: gameStepsText(a, "en") || a.steps.map((s) => s.type).join(", "),
          shown: a.overlay.show,
        }))
        .filter(
          (a) =>
            !wanted || `${a.trigger} ${a.does}`.toLowerCase().includes(wanted),
        );
      return ok({ total: found.length, actions: found.slice(0, limit) });
    },
    get: async (handler, id) => {
      const action = findAction((await profileOf(handler)).games, id);
      if (!action) return noAction(id);
      const stored = GameActionSchema.parse(action);
      const game = gameIdOf(stored.edition);
      return ok({
        action: {
          ...stored,
          trigger: ActionTriggerSchema.parse(stored.trigger),
        },
        game,
        overlayURL: getGameOverlayURL(game),
      });
    },
    save: async (handler, id, changes) => {
      const changed = guardProfile(handler);
      const { games, platforms } = await profileOf(handler);
      const stored = id === undefined ? undefined : findAction(games, id);
      if (id !== undefined && !stored) return noAction(id);
      const edition = ActionSchema.shape.edition.safeParse(changes.edition);
      const base =
        stored ??
        createAction(
          edition.success ? edition.data : "bedrock",
          newRowTrigger(platforms),
        );
      const parsed = ActionSchema.safeParse(
        deepMerge(base, { ...changes, id: base.id }),
      );
      if (!parsed.success) return invalid(parsed.error);
      const action = parsed.data;
      const game = gameIdOf(action.edition);
      const problem = stepProblem(action);
      if (problem) return fail(`${problem} Nothing was saved.`);
      const { image } = action.overlay;
      if (
        image &&
        !handler.storeManagerService
          .getMinecraftPictures()
          .some((p) => p.file === image.file)
      ) {
        return fail(
          `${image.file} isn't in the pictures: list minecraft_pictures gives them. Nothing was saved.`,
        );
      }
      const actions = stored
        ? games.actions.map((a) => (a.id === action.id ? action : a))
        : [...games.actions, action];
      const { error } = await saveActions(handler, games, actions, changed);
      return (
        error ??
        ok({ id: action.id, game, overlayURL: getGameOverlayURL(game) })
      );
    },
    remove: async (handler, id) => {
      const changed = guardProfile(handler);
      const { games } = await profileOf(handler);
      if (!findAction(games, id)) return noAction(id);
      const { error } = await saveActions(
        handler,
        games,
        games.actions.filter((a) => a.id !== id),
        changed,
      );
      return error ?? ok("Removed.");
    },
    // Runs what's saved, as the Games page's Test does with what it shows
    test: async (handler, id) => {
      if (id === undefined) return fail("Give the game action's id.");
      const profile = await profileOf(handler);
      const action = findAction(profile.games, id);
      if (!action) return noAction(id);
      const { error, data } = await invokeOk(
        handler,
        APP_EVENTS.TEST_GAME_ACTION,
        {
          id,
          edition: action.edition,
          trigger: action.trigger.type,
          platform: samplePlatform(action.trigger, profile.platforms),
          steps: action.steps,
          // Its reply is private: only this call gets it
          request: 0,
        },
        APP_EVENTS_RESPONSE.TEST_GAME_ACTION,
      );
      if (error) return error;
      // The game's replies, in its language
      return ok({
        results: data.results.map(({ command, ok, message }) => ({
          command,
          ok,
          gameReply: message,
        })),
      });
    },
  }),
  games_overlay_row: defineKind({
    notes:
      "test lights a game action's row on the games overlay as a run does, without running anything in the game. The id is the action's. reachedStream false: no browser source has the overlay open.",
    test: async (handler, id) => {
      if (id === undefined) return fail("Give the game action's id.");
      if (!findAction((await profileOf(handler)).games, id)) {
        return noAction(id);
      }
      const { error } = await invokeOk(handler, APP_EVENTS.TEST_GAMES_OVERLAY, {
        id,
      });
      return (
        error ??
        // Every game's overlay connects with one id
        ok({ reachedStream: handler.serverService.hasClient(GAMES_PATH) })
      );
    },
  }),
  minecraft_pictures: defineKind({
    notes:
      "The pictures game actions show on the games overlay, shared by every profile. The id is the file. add_to_library adds one. Removing one takes it off every action in every profile, then deletes the file.",
    list: ({ storeManagerService }, { query, limit }) => {
      const wanted = query?.toLowerCase();
      const found = storeManagerService
        .getMinecraftPictures()
        .filter((p) => !wanted || p.name.toLowerCase().includes(wanted))
        .reverse();
      return ok({
        total: found.length,
        pictures: found
          .slice(0, limit)
          .map(({ name, file }) => ({ id: file, name, file })),
      });
    },
    remove: async (handler, id) => {
      const known = handler.storeManagerService
        .getMinecraftPictures()
        .some((p) => p.file === id);
      if (!known) {
        return fail(
          `There's no picture ${id}: list minecraft_pictures gives them.`,
        );
      }
      const { error } = await invokeOk(
        handler,
        APP_EVENTS.REMOVE_MINECRAFT_PICTURE,
        { file: id },
        APP_EVENTS_RESPONSE.MINECRAFT_PICTURES,
      );
      return error ?? ok("Removed.");
    },
  }),
};

export const tools: ToolDef<any>[] = [];
