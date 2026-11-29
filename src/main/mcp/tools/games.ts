import {
  ALERT_TRIGGERS,
  type GameAction,
  GameActionSchema,
  type GameId,
  GamesOverlaySchema,
  type GameStep,
  GameStepSchema,
  type Profile,
  ROBLOX_GAMES,
  ROBLOX_GIVE_MAX_AMOUNT,
  TriggerSchema,
} from "@/common/schemas";
import {
  countedVariables,
  createAction,
  newRowTrigger,
  gameIdOf,
  gameLook,
  gameStepsText,
  getGameOverlayURL,
  isRobloxGame,
  JAVA_ONLY_HAZARDS,
  JAVA_ONLY_STEPS,
  MINECRAFT_NAMES,
  NOT_MOBS,
  ROBLOX_ONLY_STEPS,
  ROBLOX_STEPS,
  samplePlatform,
} from "@/common/util";
import {
  APP_EVENTS,
  APP_EVENTS_RESPONSE,
  type RobloxStatus,
} from "@/common/types";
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
  DESTROY,
  defineKind,
  defineSection,
  defineTool,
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

const ROBLOX_KINDS: readonly GameStep["type"][] = ROBLOX_STEPS;

// What would run nothing: another game's step, an id the edition's lists
// don't have, one of the Tokio mod's steps on Bedrock, or more tools than a
// Roblox game gives
function stepProblem({ edition, steps }: GameAction): string | undefined {
  if (isRobloxGame(edition)) {
    for (const step of steps) {
      if (!ROBLOX_KINDS.includes(step.type)) {
        return `The ${step.type} step is Minecraft's: a Roblox game's steps are ${ROBLOX_STEPS.join(", ")}.`;
      }
      if (step.type === "give" && step.amount > ROBLOX_GIVE_MAX_AMOUNT) {
        return `A Roblox game gives at most ${ROBLOX_GIVE_MAX_AMOUNT} tools at once.`;
      }
    }
    return undefined;
  }
  const { mobs, items } = MINECRAFT_NAMES[edition];
  for (const step of steps) {
    if (ROBLOX_ONLY_STEPS.includes(step.type)) {
      return `The ${step.type} step is a Roblox game's, not Minecraft's.`;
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

const findAction = (games: Profile["games"], id: string) =>
  games.actions.find((a) => a.id === id);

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

/** The Roblox connection's status as MCP shows it, field by field. */
export const robloxStatus = ({
  state,
  error,
  paired,
  place,
}: RobloxStatus) => ({
  state,
  error,
  // The paired player's Roblox username
  paired: paired?.name,
  // The game they're in while connected, null for a place this Tokio
  // doesn't know
  game: place,
});

export const sections: Sections = {
  games_overlay: lookSection(
    "minecraft",
    "How Minecraft's games overlay looks, for the active profile. Each Minecraft game action is a row: the event's pictures or text, an arrow, then the action's picture and name (each action's own `overlay` field sets those). Each Roblox game has its own overlay and look (<game>_overlay).",
  ),
  ...Object.fromEntries(
    ROBLOX_GAMES.map((game) => [
      `${game}_overlay`,
      lookSection(
        game,
        `How the overlay of Tokio's Roblox game ${game} looks, for the active profile, apart from Minecraft's (games_overlay). Each of that game's actions is a row: the event's pictures or text, an arrow, then the action's name (Roblox actions have no picture).`,
      ),
    ]),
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
    info: ({ gamesService }) => {
      const { state, edition, error } = gamesService.status().minecraft;
      return { status: { state, edition, error } };
    },
    notes:
      "minecraft.enabled makes Tokio listen for Minecraft on port 37892, the same for every profile. Then the player joins from the game's chat: Bedrock with /connect localhost:37892 in a world with cheats on (after Settings → General → Network settings → Enable WebSockets); Java Edition with /tokio connect, from the Tokio mod. status.state is off, waiting (no game yet), connected (with its edition) or error. Tokio's Roblox games have their own section (roblox).",
  }),
  roblox: defineSection({
    schema: z
      .object({
        roblox: z.object({ enabled: z.boolean() }).strict(),
      })
      .strict(),
    read: ({ storeManagerService }) => ({
      roblox: {
        enabled: storeManagerService.getSettings().games.roblox.enabled,
      },
    }),
    write: async (handler, values) => {
      // Only Roblox's switch: the store merges it, Minecraft's stays
      const { error, data } = await invokeOk(
        handler,
        APP_EVENTS.SET_GAMES_SETTINGS,
        { settings: { roblox: { enabled: values.roblox.enabled } } },
        APP_EVENTS_RESPONSE.GAMES,
      );
      const status = data?.data?.status.roblox;
      return error ?? ok({ status: status && robloxStatus(status) });
    },
    info: ({ gamesService }) => {
      const status = gamesService.status().roblox;
      return {
        status: robloxStatus(status),
        // What each game's place offers its actions, once Tokio read it
        places: Object.fromEntries(
          Object.entries(status.games).map(([game, place]) => [
            game,
            {
              models: [...place.models],
              tools: [...place.tools],
              events: place.events.map(({ id, label, text }) => ({
                id,
                label: { en: label.en, es: label.es },
                text: text !== false,
              })),
            },
          ]),
        ),
      };
    },
    notes: `roblox.enabled turns on Tokio's own Roblox games (${ROBLOX_GAMES.join(", ")}), all at once and the same for every profile. Tokio reaches them through its relay, once paired with the streamer's Roblox account: the streamer pairs on the app's Games page with the code the game shows, which can't be done from here. unpair_roblox forgets the pairing. status.state is off, unpaired (no player paired), waiting (the player isn't in any of Tokio's games), connected or error; paired is the player's Roblox username, and game the one they're in (null for a place this Tokio doesn't know). A game's actions run only while they're in it. places lists each game's models (a spawn step's mob), tools (a give step's item) and events (an event step's event; text false when it ignores the step's text), once Tokio has read them.`,
  }),
};

export const kinds: Kinds = {
  game_action: defineKind({
    // The saved action without its id. Steps as they're saved (the stored
    // schema migrates old ones first, which describe can't show).
    schema: GameActionSchema.omit({ id: true })
      .extend({ trigger: ActionTriggerSchema, steps: z.array(GameStepSchema) })
      .strict(),
    notes: [
      `What a LIVE event does in a game, in the active profile: when its trigger fires, its steps run in order, in its edition while that game is connected. edition is a Minecraft edition (bedrock or java) or one of Tokio's own Roblox games (${ROBLOX_GAMES.join(", ")}), which runs only while the paired player is in it (get_settings roblox). trigger works as an alert's: type is the event, gifts are gift ids (list gifts) with every_gift to run once per gift instead of once per streak, emotes are emote ids (list emotes), keyword is the chat's. On like, the action runs once every likes_every likes from all viewers.`,
      PLATFORM_NOTE,
      "In Minecraft, mob and item ids are the game's own, like zombie or diamond_sword (chicken_jockey is Tokio's), and differ between the editions; an unknown one is refused. morph, unmorph and the meteor and laser hazards are the Tokio mod's, Java only. amount is how many (1 to the step's max). A command step is typed as in the game's chat and runs as the player.",
      `A Roblox game takes only its own steps: ${ROBLOX_STEPS.join(", ")}. spawn's mob and give's item are names of the place's models and tools, and event's event the id of one of its events (places in get_settings roblox); give's amount is 1 to ${ROBLOX_GIVE_MAX_AMOUNT}. explosion knocks the player back (kill kills them), launch pushes them up about height studs (5 to 200), effect puts effect on them for seconds (1 to 120), reset respawns them, heal fills their health, message shows text on screen, and event can carry a text. Minecraft's steps are refused there, and the Roblox-only ones in Minecraft. An action stays in its game: Bedrock and Java can swap, but moving one between Minecraft and a Roblox game is refused, so make a new one.`,
      `Text in a command, a spawned mob's name, a message, an event's text and the overlay's texts can hold the trigger's variables: ${VARIABLES}.`,
      "overlay sets its row on its game's overlay (overlayURL): show, image (a {name, file} from list minecraft_pictures, or null; Roblox actions have none), event and name (empty for automatic texts) and column. steps replace whole when changed. Ask before adding hazards that can kill the player or wreck their world (tnt, lava_lake, hole, random_boss, clear_inventory).",
    ].join("\n"),
    list: async (handler, { query, limit }) => {
      const wanted = query?.toLowerCase();
      const found = (await profileOf(handler)).games.actions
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
      const edition = GameActionSchema.shape.edition.safeParse(changes.edition);
      const base =
        stored ??
        createAction(
          edition.success ? edition.data : "bedrock",
          newRowTrigger(platforms),
        );
      const parsed = GameActionSchema.safeParse(
        deepMerge(base, { ...changes, id: base.id }),
      );
      if (!parsed.success) return invalid(parsed.error);
      const action = parsed.data;
      const game = gameIdOf(action.edition);
      // Its steps are its game's own
      if (stored && gameIdOf(stored.edition) !== game) {
        return fail(
          `The action is ${gameIdOf(stored.edition)}'s and can't move to ${game}: make a new one there. Nothing was saved.`,
        );
      }
      const problem = stepProblem(action);
      if (problem) return fail(`${problem} Nothing was saved.`);
      const { image } = action.overlay;
      if (image && game !== "minecraft") {
        return fail(
          "A Roblox game's action has no picture: leave overlay.image null. Nothing was saved.",
        );
      }
      if (
        image &&
        !handler.storeManagerService
          .getMinecraftPictures()
          .some((p) => p.file === image.file)
      ) {
        return fail(
          `${image.file} isn't in the Minecraft pictures: list minecraft_pictures gives them. Nothing was saved.`,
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
      "test lights a game action's row on the games overlay as a run does, without running anything in the game. The id is the action's.",
    test: async (handler, id) => {
      if (id === undefined) return fail("Give the game action's id.");
      if (!findAction((await profileOf(handler)).games, id)) {
        return noAction(id);
      }
      const { error } = await invokeOk(handler, APP_EVENTS.TEST_GAMES_OVERLAY, {
        id,
      });
      return error ?? ok("Lit up.");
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
          `There's no Minecraft picture ${id}: list minecraft_pictures gives them.`,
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

// Pairing is never offered: a code that reached the model from chat would
// pair this Tokio with someone else's Roblox account, which would then get
// the viewers' names
export const tools: ToolDef<any>[] = [
  defineTool({
    name: "unpair_roblox",
    title: "Unpair Roblox",
    description:
      "Forgets the Roblox player Tokio is paired with, so Tokio's Roblox games get no more game actions. Pairing again needs the streamer in the game and on the app's Games page, with the code the game shows: it can't be done from here.",
    input: z.object({}).strict(),
    annotations: DESTROY,
    run: async (handler) => {
      const { gamesService } = handler;
      if (!gamesService.status().roblox.paired) {
        return fail("Tokio isn't paired with a Roblox player.");
      }
      // Its handler pushes the window GAMES
      const { error } = await invokeOk(
        handler,
        APP_EVENTS.UNPAIR_ROBLOX,
        undefined,
      );
      return (
        error ?? ok({ status: robloxStatus(gamesService.status().roblox) })
      );
    },
  }),
];
