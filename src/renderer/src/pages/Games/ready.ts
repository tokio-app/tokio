import { MINECRAFT_PICTURES } from "@/common/games/pictures";
import { MessageKey } from "@/common/i18n";
import {
  GameEdition,
  GameId,
  GamePicture,
  GameStep,
  GameStepSchema,
  MINECRAFT_EDITIONS,
  MinecraftEdition,
  ModGame,
} from "@/common/schemas";
import {
  gameStepsText,
  isModGame,
  isRobloxGame,
  MINECRAFT_NAMES,
  MOD_ACTIONS,
  ModAction,
  ModUnit,
  stepPicture,
} from "@/common/util";
import type { z } from "zod";
import { HAZARDS, HELPS, TIMES, WEATHERS } from "./helper";

export type ReadyGroup = { name: MessageKey; steps: GameStep[] };

// A step with the rest of its fields as they start
const step = (input: z.input<typeof GameStepSchema>): GameStep =>
  GameStepSchema.parse(input);

/**
 * The 12 best of each game (the user's call), what helps before what
 * doesn't. None ends a run or a save, or works only now and then, like a
 * holiday event's. A mod game's by their ids.
 */
export const BEST_MOD_ACTIONS: Record<ModGame, string> = {
  playrooms:
    "clean_balls robots money_give add_time sunrise coffee rain_balls money_take tool_jam blackout creature_dangerous jumpscare",
  ballpicker:
    "super_collect money_give fast_walk fly rain_balls slow_walk spin camera_shake tool_jam empty_bag money_take teleport",
  peak: "heal infinite_stamina luggage balloons trip launch banana_peels poison bees dynamite tornado scoutmaster",
  onemillioncoins:
    "coins super_collect big_bag fast_walk coins_back robbery spill_bag tool_jam freeze launch blackout earthquake",
  shredabillion:
    "bills money_rain double_money golden_touch jackpot_crate jam robbery spill_bag freeze knock_down launch earthquake",
  quadrillioncarrots:
    "carrots carrot_rain robots cash robbery burst_bag bonk freeze launch mandrake exploding_carrot air_strike",
  drinktheocean:
    "treasure sea_down giant_sips crab_lend whale_lend ufo_lend thin_straw sea_up robbery freeze launch kraken",
  howtofish:
    "fish_rain quick_bites give_money double_pay heal gulls robbery boat_launch fire piranhas dynamite blue_shark",
};

const BEST_MINECRAFT: Record<MinecraftEdition, GameStep[]> = {
  bedrock: [
    step({ type: "help", help: "heal" }),
    step({ type: "give", item: "diamond", amount: 3 }),
    step({ type: "help", help: "netherite_armor" }),
    step({ type: "spawn", mob: "chicken_jockey" }),
    step({ type: "spawn", mob: "zombie", amount: 5 }),
    step({ type: "hazard", hazard: "random_boss" }),
    step({ type: "hazard", hazard: "tnt" }),
    step({ type: "hazard", hazard: "lightning", amount: 3 }),
    step({ type: "hazard", hazard: "anvil" }),
    step({ type: "hazard", hazard: "cobweb_trap" }),
    step({ type: "hazard", hazard: "launch" }),
    step({ type: "hazard", hazard: "random_teleport" }),
  ],
  // With what only the Tokio mod does
  java: [
    step({ type: "help", help: "heal" }),
    step({ type: "give", item: "diamond", amount: 3 }),
    step({ type: "help", help: "netherite_kit" }),
    step({ type: "morph", mob: "frog", seconds: 30 }),
    step({ type: "spawn", mob: "chicken_jockey" }),
    step({ type: "spawn", mob: "zombie", amount: 5 }),
    step({ type: "hazard", hazard: "random_boss" }),
    step({ type: "hazard", hazard: "tnt" }),
    step({ type: "hazard", hazard: "meteor" }),
    step({ type: "hazard", hazard: "super_laser" }),
    step({ type: "hazard", hazard: "cobweb_trap" }),
    step({ type: "hazard", hazard: "launch" }),
  ],
};

// Each mod game's groups, by the action each starts with: they follow
// MOD_ACTIONS' order, so a new action joins the group it's listed in.
export const MOD_GROUPS: Record<ModGame, Record<string, MessageKey>> = {
  playrooms: {
    rain_balls: "games.groups.balls",
    money_give: "games.groups.money",
    add_time: "games.groups.time",
    creature_harmless: "games.groups.creature",
    gingerbread_swarm: "games.groups.holiday",
    coffee: "games.groups.food",
    broom_on: "games.groups.tools",
  },
  ballpicker: {
    rain_balls: "games.groups.balls",
    money_give: "games.groups.money",
    camera_shake: "games.groups.player",
    sweeper_on: "games.groups.tools",
  },
  peak: {
    trip: "games.groups.scout",
    heal: "games.groups.stamina",
    random_item: "games.groups.items",
    banana_peels: "games.groups.island",
  },
  onemillioncoins: {
    coins: "games.groups.coins",
    super_collect: "games.groups.boosts",
    slow_walk: "games.groups.trouble",
    shovel_on: "games.groups.tools",
    upside_down: "games.groups.view",
  },
  shredabillion: {
    bills: "games.groups.money",
    double_money: "games.groups.events",
    bucket_on: "games.groups.tools",
    super_collect: "games.groups.boosts",
    jam: "games.groups.trouble",
    upside_down: "games.groups.view",
  },
  quadrillioncarrots: {
    carrots: "games.groups.carrots",
    give_coins: "games.groups.coins",
    robots: "games.groups.visitors",
    fork_on: "games.groups.tools",
    fast_walk: "games.groups.boosts",
    tool_jam: "games.groups.trouble",
    upside_down: "games.groups.view",
  },
  drinktheocean: {
    treasure: "games.groups.sea",
    giant_sips: "games.groups.drinking",
    give_money: "games.groups.money",
    crab_lend: "games.groups.helpers",
    fast_walk: "games.groups.boosts",
    slow_walk: "games.groups.trouble",
    upside_down: "games.groups.view",
  },
  howtofish: {
    fish_rain: "games.groups.fishing",
    give_money: "games.groups.money",
    pistol_give: "games.groups.gear",
    heal: "games.groups.health",
    piranhas: "games.groups.creatures",
    old_pike: "games.groups.bosses",
    fast_walk: "games.groups.movement",
    boat_launch: "games.groups.boat",
    upside_down: "games.groups.view",
  },
};

type Unit = ModUnit | "count";

// What an action's amount starts at, by its unit
const UNIT_STARTS: Record<Unit, number> = {
  count: 1,
  seconds: 10,
  percent: 10,
  euros: 100,
  dollars: 100,
};

// And the ones another amount fits better, by their ids in every game
export const STARTS: Partial<Record<Unit, Record<number, string>>> = {
  count: {
    2: "noise",
    3: "angry_fish balloons bees beetles crabs drippers eels elves gulls piranhas scorpions tiny_fish tumbleweeds zombies",
    5: "banana_peels give_bait steal_bait thorns",
    10: "bag_down bag_up fish_rain",
    100: "ball_burst carrot_burst carrot_rain carrots clean_balls clean_balls_around coins coins_back give_coins rain_balls rain_balls_around rain_golden rain_rainbow robbery steal_coins",
    1000: "avalanche bills bills_back money_rain",
  },
  seconds: {
    5: "blind freeze knock_down",
    20: "bottomless fast fast_walk fog frenzy giant_sips golden_touch high_jump infinite_stamina invincible low_gravity lucky_sips overdrive scoutmaster sea_horn slow slow_walk steady_aim strong_hits super_collect thin_straw time_warp tiny_bag",
    30: "big_bag double_money double_pay double_speed fast_reel half_pay heavy_fish no_bites quick_bites robot_strike shiny_fish slow_reel storm sunset",
    60: "add_time flash_sale golden_minute remove_time sale",
  },
  percent: {
    5: "sea_down sea_up",
    25: "bonus_stamina boss_heal boss_hurt cold drowsy heat hunger hurt injury petrify poison spores starve",
    50: "bag_hole feed heal",
  },
};

function startOf({ id, amount, unit }: ModAction) {
  if (!amount) return 1;
  // A tool is lent for a minute, and taken away for half of one
  if (unit === "seconds" && id.endsWith("_lend")) return 60;
  if (unit === "seconds" && id.endsWith("_take")) return 30;
  const counted: Unit = unit ?? "count";
  const own = Object.entries(STARTS[counted] ?? {}).find(([, ids]) =>
    ids.split(" ").includes(id),
  );
  return own ? Number(own[0]) : UNIT_STARTS[counted];
}

/**
 * A game's ready-made actions, each a step with an amount to start from: its
 * best, then everything its mod does, by group. Minecraft's mobs and items,
 * hundreds of them, are only the best's.
 */
export function readyGroups(edition: MinecraftEdition | ModGame): ReadyGroup[] {
  if (!isModGame(edition)) {
    return [
      { name: "games.ready.best", steps: BEST_MINECRAFT[edition] },
      {
        name: "games.groups.hazards",
        steps: HAZARDS[edition].map(({ value }) =>
          step({
            type: "hazard",
            hazard: value,
            amount: value === "lightning" ? 3 : 1,
          }),
        ),
      },
      {
        name: "games.steps.help",
        steps: HELPS.map(({ value }) => step({ type: "help", help: value })),
      },
      {
        name: "games.groups.weather",
        // Times first: Tokio's sun is named after the first that shows it, and
        // Clear is a button beside it in the picture picker
        steps: [
          ...TIMES.map(({ value }) => step({ type: "time", time: value })),
          ...WEATHERS.map(({ value }) =>
            step({ type: "weather", weather: value }),
          ),
        ],
      },
    ];
  }
  const steps = new Map(
    MOD_ACTIONS[edition].map((action): [string, GameStep] => [
      action.id,
      { type: "mod", action: action.id, amount: startOf(action) },
    ]),
  );
  const best = BEST_MOD_ACTIONS[edition].split(" ");
  const groups: ReadyGroup[] = [
    {
      name: "games.ready.best",
      steps: best.flatMap((id) => steps.get(id) ?? []),
    },
  ];
  for (const [id, made] of steps) {
    const name = MOD_GROUPS[edition][id];
    if (name) groups.push({ name, steps: [] });
    groups[groups.length - 1].steps.push(made);
  }
  return groups;
}

/**
 * Tokio's own pictures for a game, each named as the first thing that shows
 * it: its ready-made actions, then the Minecraft mobs and items with one.
 */
export function gamePictures(
  game: GameId,
  language: string,
): { picture: GamePicture; name: string }[] {
  if (isRobloxGame(game)) return [];
  const names = new Map<GamePicture, string>();
  const add = (edition: GameEdition, made: GameStep) => {
    const picture = stepPicture(edition, made);
    if (!picture || names.has(picture)) return;
    // Its count is the action's, not the picture's
    const one = "amount" in made ? { ...made, amount: 1 } : made;
    names.set(
      picture,
      gameStepsText({ edition, steps: [one] }, language, true),
    );
  };
  for (const edition of game === "minecraft" ? MINECRAFT_EDITIONS : [game]) {
    for (const { steps } of readyGroups(edition)) {
      for (const made of steps) add(edition, made);
    }
  }
  if (game === "minecraft") {
    const { mobs, items } = MINECRAFT_NAMES.java;
    for (const id of Object.values(MINECRAFT_PICTURES).join(" ").split(" ")) {
      if (Object.hasOwn(mobs, id))
        add("java", step({ type: "spawn", mob: id }));
      if (Object.hasOwn(items, id))
        add("java", step({ type: "give", item: id }));
    }
  }
  return Array.from(names, ([picture, name]) => ({ picture, name }));
}
