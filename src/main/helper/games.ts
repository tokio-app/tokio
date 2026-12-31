import { DEFAULT_LANGUAGE, translate } from "@/common/i18n";
import {
  GameAction,
  MOD_GAMES,
  ModInstallGame,
  ROBLOX_GAMES,
} from "@/common/schemas";
import {
  ALERT_TRIGGER_LABELS,
  FEEDBACK_CODES,
  GamesOverlayData,
  MINECRAFT_CONNECT_COMMANDS,
  MINECRAFT_EDITION_NAMES,
} from "@/common/types";
import {
  formatError,
  GAMES_PATH,
  gameLook,
  gameOverlayRows,
  isModGame,
  isRobloxGame,
  MINECRAFT_PICTURES_PATH,
} from "@/common/util";
import { REPEAT_NOTICE_MS } from "@/helper/feedback";
import { language, t } from "@/helper/i18n";
import Logger from "@/logger";
import { unquoted } from "@/logger/redact";
import { type GamesService, MAX_BACKLOG } from "@/services/games";
import { allGifts } from "@/services/overlay/common";
import { AppHandlerVariables } from "@/types";

type GameError = Parameters<Parameters<GamesService["onError"]>[0]>[1];

// What the games overlay page (services/server/games.html) reads
const GAMES_OVERLAY = "tokio:games";
const GAMES_RUN = "tokio:games:run";

// Lights the action's row up, for a run or a test
export const sendGamesRun = (
  { serverService }: Pick<AppHandlerVariables, "serverService">,
  id: string,
) => serverService.sendToClient(GAMES_PATH, { type: GAMES_RUN, data: { id } });

const mediaURL = (file: string) =>
  `/${MINECRAFT_PICTURES_PATH}/${encodeURIComponent(file)}`;

/**
 * Sends the active profile's game actions and each game's look to the games
 * overlays, every game's at once: each page keeps its own.
 * Best effort: a failure is logged, never thrown, so it can't fail the
 * change that called it.
 */
export async function sendGamesOverlay({
  storeManagerService,
  overlayService,
  serverService,
  pathManagerService,
}: Pick<
  AppHandlerVariables,
  | "storeManagerService"
  | "overlayService"
  | "serverService"
  | "pathManagerService"
>) {
  try {
    const profile = await storeManagerService.getProfileData();
    if (!profile) return;
    const gifts = await allGifts(overlayService);
    const data: GamesOverlayData = {
      look: profile.games.overlay,
      looks: Object.fromEntries(
        [...ROBLOX_GAMES, ...MOD_GAMES].map((game) => [
          game,
          gameLook(profile.games, game),
        ]),
      ),
      rows: gameOverlayRows(profile.games, {
        gifts,
        emotes: profile.emotes,
        mediaURL,
        language: language(),
      }),
    };
    serverService.sendToClient(GAMES_PATH, { type: GAMES_OVERLAY, data });
  } catch (error) {
    Logger.error(
      `<Games> Unable to update the games overlay -- ${formatError(error)}`,
      pathManagerService.files.logs.games,
      error,
    );
  }
}

// A game whose mod Tokio installs, by its name in the app's language
export const modName = (game: ModInstallGame) =>
  game === "minecraft" ? "Minecraft" : t(`mods.games.${game}.name`);

/**
 * Tells why an action didn't run in its game. Logged once per notice, as it
 * can repeat on every event.
 */
export function reportGameError(
  {
    notifier,
    pathManagerService,
  }: Pick<AppHandlerVariables, "notifier" | "pathManagerService">,
  { id, edition, trigger }: GameAction,
  { offline, full, message, key, params, detail }: GameError,
) {
  const label = t(ALERT_TRIGGER_LABELS[trigger.type]);
  // Logs stay English
  const logged = translate(
    DEFAULT_LANGUAGE,
    ALERT_TRIGGER_LABELS[trigger.type],
  );
  const roblox = isRobloxGame(edition)
    ? t(`roblox.games.${edition}.name`)
    : undefined;
  const mod = isModGame(edition) ? modName(edition) : undefined;
  const modLogged = isModGame(edition)
    ? translate(DEFAULT_LANGUAGE, `mods.games.${edition}.name`)
    : undefined;
  const warn = (
    code: FEEDBACK_CODES,
    text: string,
    line: string,
    of: string,
    windowMs = REPEAT_NOTICE_MS,
  ) => {
    if (notifier.warn("games", code, text, { key: `game:${of}`, windowMs })) {
      Logger.warn(`<Games> ${line}`, pathManagerService.files.logs.games);
    }
  };

  if (full) {
    const max = String(MAX_BACKLOG);
    warn(
      FEEDBACK_CODES.GAME_BACKLOG_FULL,
      mod
        ? t("main.init.modBacklogFull", { label, max, game: mod })
        : t("main.init.gameBacklogFull", { label, max }),
      `The ${logged} action has ${max} runs waiting, new ones are skipped.`,
      `${id}:full`,
    );
  } else if (offline) {
    let text: string;
    let why: string;
    if (roblox) {
      text = t("main.init.robloxNotConnected", { game: roblox, label });
      why = `the player isn't in the ${edition} game`;
    } else if (mod) {
      text = t("main.init.modNotConnected", { game: mod, label });
      why = `${modLogged} isn't connected`;
    } else {
      // Named by edition: the other one may be connected
      const game = `Minecraft ${MINECRAFT_EDITION_NAMES[edition]}`;
      text = t("main.init.gameNotConnected", {
        game,
        label,
        connect: MINECRAFT_CONNECT_COMMANDS[edition],
        games: t("nav.games"),
      });
      why = `${game} isn't connected`;
    }
    warn(
      FEEDBACK_CODES.GAME_NOT_CONNECTED,
      text,
      `The ${logged} action didn't run, ${why}.`,
      `${roblox || mod ? edition : "minecraft"}:offline`,
      60_000,
    );
  } else {
    // A mod's detail is English, often the game's exception
    const why = `${key ? translate(DEFAULT_LANGUAGE, key, params) : unquoted(message)}${detail ? ` (${detail})` : ""}`;
    warn(
      FEEDBACK_CODES.GAME_COMMAND_FAILED,
      roblox
        ? t("main.init.robloxStepFailed", { label, game: roblox, message })
        : mod
          ? t("main.init.modStepFailed", { label, game: mod, message })
          : t("main.init.gameCommandFailed", { label, message }),
      `A ${roblox || mod ? "step" : "command"} of the ${logged} action failed${modLogged ? ` in ${modLogged}` : ""} -- ${why}`,
      id,
    );
  }
}
