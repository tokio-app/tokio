import { bestEnchantments } from "@/common/games/enchantments";
import { READY_ACTIONS } from "@/common/games/ready";
import { listOf, MessageKey, translate } from "@/common/i18n";
import {
  GAME_HAZARDS,
  GAME_HELPS,
  GameAction,
  GameEdition,
  GameId,
  GamePicture,
  GameStep,
  MINECRAFT_EDITIONS,
  MinecraftEdition,
  ModGame,
  ROBLOX_EFFECTS,
  RobloxGame,
} from "@/common/schemas";
import {
  ALERT_TRIGGER_LABELS,
  CommandResult,
  CustomGift,
  GameStatus,
  MINECRAFT_CONNECT_COMMANDS,
  MINECRAFT_EDITION_NAMES,
  RobloxGameInfo,
  RobloxStatus,
  TOKIO_EVENTS,
} from "@/common/types";
import {
  createStep,
  GAMES,
  ROBLOX_EFFECT_NAMES,
  ROBLOX_STEP_NAMES,
  ROBLOX_STEPS,
  gameEventText,
  gameStepsText,
  HAZARD_NAMES,
  HELP_NAMES,
  JAVA_ONLY_HAZARDS,
  JAVA_ONLY_STEPS,
  isModGame,
  isRobloxGame,
  MOD_ACTIONS,
  MINECRAFT_NAMES,
  MINECRAFT_PORT,
  NETHERITE_ARMOR,
  NETHERITE_KIT,
  NOT_MOBS,
  stepPicture,
  StepKind,
  TIME_NAMES,
  WEATHER_NAMES,
} from "@/common/util";
import { SelectOption, TRIGGER_OPTIONS } from "@/components";

// shortcut: Tokio's Roblox games stay hidden until their fixes land (the
// user's call); drop this filter and the skip in cards.test.tsx, and add them
// to STUDIO_GAMES, to show them
export const SHOWN_GAMES = GAMES.filter((entry) => entry.kind !== "roblox");

// A Minecraft edition, not a Roblox or mod game, which are one edition each
export const isMinecraftEdition = (
  edition: GameEdition,
): edition is MinecraftEdition => !isRobloxGame(edition) && !isModGame(edition);

export const EDITIONS: SelectOption<MinecraftEdition>[] = [
  { value: "bedrock", label: "Bedrock" },
  { value: "java", label: "Java" },
];

// An action as its row's buttons and its delete dialog name it, from what
// it shows on the overlay: "Rose: Zombie ×5", or the event alone
export function actionName(
  action: GameAction,
  gifts: CustomGift[],
  language: string,
) {
  const event =
    action.overlay.event.trim() ||
    gameEventText(action, gifts, language) ||
    translate(language, ALERT_TRIGGER_LABELS[action.trigger.type]);
  const steps = action.overlay.name.trim() || gameStepsText(action, language);
  return steps
    ? translate(language, "games.actions.name", { event, steps })
    : event;
}

// Tokio's own pictures for a game: its ready-made actions', then those of what
// else it shares with others, each named as the first action that has it
export function gamePictures(
  game: GameId,
  language: string,
): { picture: GamePicture; name: string }[] {
  if (isRobloxGame(game)) return [];
  const names = new Map<GamePicture, string>();
  const add = (edition: GameEdition, step: GameStep) => {
    const picture = stepPicture(edition, step);
    if (!picture || names.has(picture)) return;
    // Its count is the action's, not the picture's
    const one = "amount" in step ? { ...step, amount: 1 } : step;
    names.set(
      picture,
      gameStepsText({ edition, steps: [one] }, language, true),
    );
  };
  for (const edition of game === "minecraft" ? MINECRAFT_EDITIONS : [game]) {
    for (const { steps } of READY_ACTIONS[edition]) {
      for (const step of steps) add(edition, step);
    }
  }
  if (isModGame(game)) {
    for (const { id } of MOD_ACTIONS[game]) {
      add(game, { type: "mod", action: id, amount: 1 });
    }
  }
  return Array.from(names, ([picture, name]) => ({ picture, name }));
}

// What each edition's chat takes to join Tokio, from this PC or another device
export const connectCommand = (host: string, edition: MinecraftEdition) =>
  `${MINECRAFT_CONNECT_COMMANDS[edition]} ${host}:${MINECRAFT_PORT}`;

// Every mob and item each edition's summon and give take, named as the game
// names them in English (see .claude/skills/minecraft-lists/SKILL.md)
const options = (names: Record<string, string>): SelectOption<string>[] =>
  Object.entries(names).map(([value, label]) => ({ value, label }));

export const MOBS: Record<MinecraftEdition, SelectOption<string>[]> = {
  bedrock: options(MINECRAFT_NAMES.bedrock.mobs),
  java: options(MINECRAFT_NAMES.java.mobs),
};
export const ITEMS: Record<MinecraftEdition, SelectOption<string>[]> = {
  bedrock: options(MINECRAFT_NAMES.bedrock.items),
  java: options(MINECRAFT_NAMES.java.items),
};

export const MORPH_MOBS = MOBS.java.filter(
  ({ value }) => !NOT_MOBS.includes(value),
);

// The events an action can run on: the alerts' but the joins, envelopes,
// Super Fan Boxes and song changes
const LEFT_OUT: string[] = [
  TOKIO_EVENTS.SUPER_FAN_JOIN,
  TOKIO_EVENTS.MEMBER_JOIN,
  TOKIO_EVENTS.ENVELOPE,
  TOKIO_EVENTS.SUPER_FAN_BOX,
  TOKIO_EVENTS.MUSIC_CHANGE,
];
export const GAME_TRIGGERS = TRIGGER_OPTIONS.filter(
  ({ value }) => !LEFT_OUT.includes(value),
);

// The first words of each step's sentence
const ALL_STEP_KINDS: { value: StepKind; label: MessageKey }[] = [
  { value: "spawn", label: "games.steps.spawn" },
  { value: "morph", label: "games.steps.morph" },
  { value: "unmorph", label: "games.steps.unmorph" },
  { value: "give", label: "games.steps.give" },
  { value: "weather", label: "games.steps.weather" },
  { value: "time", label: "games.steps.time" },
  { value: "hazard", label: "games.steps.hazard" },
  { value: "help", label: "games.steps.help" },
  { value: "command", label: "games.steps.command" },
];

// Each edition's step kinds: Bedrock has none of the Tokio mod's
export const STEP_KINDS: Record<
  MinecraftEdition,
  { value: StepKind; label: MessageKey }[]
> = {
  bedrock: ALL_STEP_KINDS.filter(
    ({ value }) => !JAVA_ONLY_STEPS.includes(value),
  ),
  java: ALL_STEP_KINDS,
};

// How long a morph lasts: until a Back to normal step, or for its seconds
export const MORPH_LENGTHS: { value: "until" | "for"; label: MessageKey }[] = [
  { value: "until", label: "games.step.untilBack" },
  { value: "for", label: "games.step.for" },
];

export const WEATHERS = (["clear", "rain", "thunder"] as const).map(
  (value) => ({ value, label: WEATHER_NAMES[value] }),
);

export const TIMES = (["day", "noon", "night", "midnight"] as const).map(
  (value) => ({ value, label: TIME_NAMES[value] }),
);

const ALL_HAZARDS = GAME_HAZARDS.map((value) => ({
  value,
  label: HAZARD_NAMES[value],
}));

// Each edition's hazards: Bedrock has none of the Tokio mod's
export const HAZARDS: Record<MinecraftEdition, typeof ALL_HAZARDS> = {
  bedrock: ALL_HAZARDS.filter(
    ({ value }) => !Object.hasOwn(JAVA_ONLY_HAZARDS, value),
  ),
  java: ALL_HAZARDS,
};

export const HELPS = GAME_HELPS.map((value) => ({
  value,
  label: HELP_NAMES[value],
}));

// Bedrock and Java ids for the same thing whose English names differ too
const PAIRS = [
  ["ender_crystal", "end_crystal"],
  ["zombie_pigman_spawn_egg", "zombified_piglin_spawn_egg"],
  ["silver_glazed_terracotta", "light_gray_glazed_terracotta"],
  ["undyed_shulker_box", "shulker_box"],
];
const RENAMED = new Map(
  PAIRS.flatMap(
    ([a, b]) =>
      [
        [a, b],
        [b, a],
      ] as const,
  ),
);

// The same mob or item in the other edition: the same id, or the one with the
// same English name (Bedrock's "web" is Java's "cobweb"), or the fallback
function idIn(
  from: MinecraftEdition,
  to: MinecraftEdition,
  kind: "mobs" | "items",
  id: string,
  fallback: string,
) {
  const names = MINECRAFT_NAMES[to][kind];
  if (Object.hasOwn(names, id)) return id;
  const renamed = RENAMED.get(id);
  if (renamed && Object.hasOwn(names, renamed)) return renamed;
  const known = MINECRAFT_NAMES[from][kind];
  // hasOwn: an id like "constructor" is on every object
  const name = Object.hasOwn(known, id) ? known[id].toLowerCase() : undefined;
  const same = Object.keys(names).find(
    (other) => names[other].toLowerCase() === name,
  );
  return same ?? fallback;
}

// The action for another edition, with its mobs and items moved over. On
// Bedrock the Tokio mod's hazards become the closest Bedrock one, and its
// other steps go, as Bedrock has nothing like them.
export function withEdition(
  action: GameAction,
  edition: MinecraftEdition,
): GameAction {
  const from = action.edition;
  // An action never changes game: only Minecraft's switch editions
  if (from === edition || !isMinecraftEdition(from)) return action;
  const kept =
    edition === "bedrock"
      ? action.steps.filter((step) => !JAVA_ONLY_STEPS.includes(step.type))
      : action.steps;
  const steps = kept.map((step): GameStep => {
    if (step.type === "spawn")
      return { ...step, mob: idIn(from, edition, "mobs", step.mob, "zombie") };
    if (step.type === "give")
      return {
        ...step,
        item: idIn(from, edition, "items", step.item, "diamond"),
      };
    if (step.type === "hazard" && edition === "bedrock")
      return { ...step, hazard: JAVA_ONLY_HAZARDS[step.hazard] ?? step.hazard };
    return step;
  });
  return { ...action, edition, steps };
}

// What the Netherite kit help puts on and gives
export const NETHERITE_KIT_ITEMS = [
  ...NETHERITE_ARMOR,
  ...NETHERITE_KIT.map(([item]) => item),
];

// A level as the game writes it after the name, none for 1
const NUMERALS = ["", "", " II", " III", " IV", " V"];

// The enchantments the items get between them, named as the game names
// them: "Sharpness V, Sweeping Edge III, …, and Mending"
export function enchantmentsText(items: readonly string[], language: string) {
  const names = bestEnchantments(...items).map(
    ([id, level]) =>
      translate(language, `minecraft.enchantment.${id}`) + NUMERALS[level],
  );
  return listOf(language, names);
}

// The text a step's variables go into, if it has one
export function stepText(step: GameStep): string | null {
  if (step.type === "spawn") return step.name;
  if (step.type === "command") return step.command;
  if (step.type === "message" || step.type === "event") return step.text;
  return null;
}

export function withText(step: GameStep, text: string): GameStep {
  if (step.type === "spawn") return { ...step, name: text };
  if (step.type === "command") return { ...step, command: text };
  if (step.type === "message" || step.type === "event")
    return { ...step, text };
  return step;
}

// A Roblox game's step kinds, in the kit's order
export const ROBLOX_STEP_KINDS = ROBLOX_STEPS.map((value) => ({
  value,
  label: ROBLOX_STEP_NAMES[value],
}));

export const ROBLOX_EFFECT_OPTIONS = ROBLOX_EFFECTS.map((value) => ({
  value,
  label: ROBLOX_EFFECT_NAMES[value],
}));

// A new step of a Roblox game, naming the first of its place's models,
// tools or events, none until the game listed them
export function createRobloxStep(
  kind: StepKind,
  info: RobloxGameInfo | undefined,
): GameStep {
  const step = createStep(kind);
  if (step.type === "spawn") return { ...step, mob: info?.models[0] ?? "" };
  if (step.type === "give") return { ...step, item: info?.tools[0] ?? "" };
  if (step.type === "event")
    return { ...step, event: info?.events[0]?.id ?? "" };
  return step;
}

// How a test went, in a few words: Roblox and mod games run steps,
// Minecraft commands
export function testSummary(
  results: CommandResult[],
  language: string,
  steps = false,
) {
  const failed = results.filter((result) => !result.ok).length;
  const count = results.length;
  if (failed === 0)
    return translate(
      language,
      steps ? "games.test.stepsRan" : "games.test.ran",
      { count },
    );
  if (failed === count)
    return translate(
      language,
      steps ? "games.test.stepsFailed" : "games.test.failed",
      { count },
    );
  return translate(
    language,
    steps ? "games.test.someStepsFailed" : "games.test.someFailed",
    { count, failed: String(failed) },
  );
}

const STATUS_TEXT: Record<GameStatus["state"], MessageKey> = {
  off: "games.status.off",
  waiting: "games.status.waiting",
  connected: "common.connected",
  error: "games.status.error",
};

// An error says why, a connection which edition
export function statusText(status: GameStatus, language: string) {
  if (status.state === "connected" && status.edition)
    return translate(language, "games.status.connectedTo", {
      edition: MINECRAFT_EDITION_NAMES[status.edition],
    });
  return (
    (status.state === "error" && status.error) ||
    translate(language, STATUS_TEXT[status.state])
  );
}

const MOD_STATUS_TEXT: Record<GameStatus["state"], MessageKey> = {
  ...STATUS_TEXT,
  waiting: "games.mod.status.waiting",
  error: "games.mod.status.error",
};

// A mod game's status, naming the game: an error says why
export function modStatusText(
  status: GameStatus,
  game: ModGame,
  language: string,
) {
  return (
    (status.state === "error" && status.error) ||
    translate(language, MOD_STATUS_TEXT[status.state], {
      game: translate(language, `mods.games.${game}.name`),
    })
  );
}

// The streamer is in this Roblox game, the only state its actions run in
export const inRobloxGame = (status: RobloxStatus, game: RobloxGame) =>
  status.state === "connected" && status.place === game;

const ROBLOX_STATUS_TEXT: Record<RobloxStatus["state"], MessageKey> = {
  off: "games.status.off",
  unpaired: "games.roblox.status.unpaired",
  waiting: "games.roblox.status.waiting",
  connected: "games.roblox.status.elsewhere",
  error: "games.roblox.status.error",
};

// A Roblox game's status: in this game, in another of ours, waiting, not
// paired, off, or why Tokio can't reach it (also while waiting)
export function robloxStatusText(
  status: RobloxStatus,
  game: RobloxGame,
  language: string,
) {
  if (inRobloxGame(status, game))
    return translate(language, "games.roblox.status.here");
  return (
    ((status.state === "error" || status.state === "waiting") &&
      status.error) ||
    translate(language, ROBLOX_STATUS_TEXT[status.state])
  );
}
