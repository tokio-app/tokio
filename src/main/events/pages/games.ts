import { MessageKey } from "@/common/i18n";
import {
  GameActionSchema,
  GameStepSchema,
  MOD_INSTALL_GAMES,
  ModInstallGame,
  TriggerSchema,
} from "@/common/schemas";
import {
  APP_EVENTS,
  APP_EVENTS_RESPONSE,
  AppError,
  FEEDBACK_CODES,
} from "@/common/types";
import { IMAGE_EXTENSIONS } from "@/common/util";
import { showOpenDialog } from "@/helper/dialog";
import { createStack, replyFailure } from "@/helper/events";
import { AppFailure, LoggedError, saveFailure } from "@/helper/feedback";
import { modName, sendGamesOverlay, sendGamesRun } from "@/helper/games";
import { t } from "@/helper/i18n";
import { importPictures } from "@/helper/library";
import { MOD_TARGETS, ModFailure } from "@/services/games/install";
import { AppHandlerVariables, ReplyEvent } from "@/types";
import { z } from "zod";

// No success notices: the switch shows its state, actions autosave, and the
// page shows a test's results. The Minecraft pictures' changes have them.
const events = createStack("games");

const TestSchema = z.object({
  id: z.string(),
  edition: GameActionSchema.shape.edition,
  trigger: TriggerSchema.shape.type,
  platform: TriggerSchema.shape.platform,
  steps: z.array(GameStepSchema),
  request: z.number(),
});

// What main holds, also pushed on every status change (registerGames)
const gamesData = ({
  storeManagerService,
  gamesService,
}: AppHandlerVariables) => ({
  settings: storeManagerService.getSettings().games,
  status: gamesService.status(),
});

events.push(
  APP_EVENTS.GET_GAMES,
  async (services, e) => {
    // The page shows where the Roblox player is, so it's read for a while
    services.gamesService.watch();
    e.reply(APP_EVENTS_RESPONSE.GAMES, {
      success: true,
      data: gamesData(services),
    });
  },
  {
    failure: {
      code: FEEDBACK_CODES.SETTINGS_LOAD_FAILED,
      message: "main.failure.getGames",
    },
    onError: replyFailure(APP_EVENTS_RESPONSE.GAMES),
  },
);

// A port that can't be listened on shows in the status, with no notice.
events.push(
  APP_EVENTS.SET_GAMES_SETTINGS,
  async (services, e, { settings }) => {
    const { storeManagerService, gamesService } = services;
    const saved = await storeManagerService.updateGamesSettings(settings);
    await gamesService.configure(storeManagerService.getSettings().games);
    e.reply(APP_EVENTS_RESPONSE.GAMES, {
      success: true,
      data: gamesData(services),
    });
    // The page ignores the failure reply, so it keeps what was sent above.
    if (!saved) throw saveFailure();
  },
  {
    failure: {
      code: FEEDBACK_CODES.SETTINGS_SAVE_FAILED,
      message: "main.failure.setGamesSettings",
    },
    onError: replyFailure(APP_EVENTS_RESPONSE.GAMES),
  },
);

events.push(
  APP_EVENTS.UPDATE_GAMES_SETTINGS,
  async (services, e, { settings, file }) => {
    const { storeManagerService: store } = services;
    const res = await store.updateProfileData({ games: settings }, file);
    if (!res) throw new LoggedError("The game actions were not saved.");
    // A switch came first: only that profile's file takes them
    const active = !file || file === store.getActiveProfileFile();
    if (active) services.gamesService.setGames(settings);
    e.reply(APP_EVENTS_RESPONSE.UPDATE_GAMES_SETTINGS, { success: true });
    if (active) await sendGamesOverlay(services);
  },
  {
    source: "system",
    failure: {
      code: FEEDBACK_CODES.PROFILE_SAVE_FAILED,
      message: "main.failure.updateGamesSettings",
    },
    onError: replyFailure(APP_EVENTS_RESPONSE.UPDATE_GAMES_SETTINGS),
  },
);

// The page shows the failure next to the action.
events.push(
  APP_EVENTS.TEST_GAME_ACTION,
  async ({ gamesService }, e, data) => {
    const { id, request, ...test } = TestSchema.parse(data);
    const res = await gamesService.test(test);
    if (!res.success) {
      throw new AppFailure(
        FEEDBACK_CODES.GAME_TEST_FAILED,
        res.error ?? t("main.failure.testGameAction"),
        { level: "warning" },
      );
    }
    e.reply(APP_EVENTS_RESPONSE.TEST_GAME_ACTION, {
      success: true,
      id,
      request,
      results: res.data ?? [],
    });
  },
  {
    notify: false,
    failure: {
      code: FEEDBACK_CODES.GAME_TEST_FAILED,
      message: "main.failure.testGameAction",
    },
    onError: (e, error, { id, request }) =>
      e.reply(APP_EVENTS_RESPONSE.TEST_GAME_ACTION, {
        success: false,
        id,
        request,
        results: [],
        error,
      }),
  },
);

const PairSchema = z.object({ code: z.string().max(20), request: z.number() });

// The relay pairs this install with the player whose game shows the code.
// GAMES carries the pairing to the page; the reply says how this try went.
events.push(
  APP_EVENTS.PAIR_ROBLOX,
  async (services, e, data) => {
    const { code, request } = PairSchema.parse(data);
    const res = await services.gamesService.pairRoblox(code);
    e.reply(APP_EVENTS_RESPONSE.GAMES, {
      success: true,
      data: gamesData(services),
    });
    if (!res.ok) {
      if (res.saveFailed) {
        // The form shows a code's error; a store that can't be saved needs
        // the notice too
        const failure = saveFailure();
        services.notifier.error("games", failure.code, failure.message);
        throw failure;
      }
      throw new AppFailure(FEEDBACK_CODES.ROBLOX_PAIR_FAILED, t(res.key), {
        level: "warning",
      });
    }
    e.reply(APP_EVENTS_RESPONSE.ROBLOX_PAIRED, {
      success: true,
      request,
      name: res.name,
    });
    services.notifier.success(
      "games",
      FEEDBACK_CODES.ROBLOX_PAIRED,
      t("main.roblox.paired", { name: res.name }),
    );
  },
  {
    notify: false,
    failure: {
      code: FEEDBACK_CODES.ROBLOX_PAIR_FAILED,
      message: "main.failure.pairRoblox",
    },
    onError: (e, error, data) =>
      e.reply(APP_EVENTS_RESPONSE.ROBLOX_PAIRED, {
        success: false,
        request: typeof data?.request === "number" ? data.request : 0,
        error,
      }),
  },
);

events.push(
  APP_EVENTS.UNPAIR_ROBLOX,
  async (services, e) => {
    const paired = services.gamesService.status().roblox.paired !== undefined;
    const res = await services.gamesService.unpairRoblox();
    e.reply(APP_EVENTS_RESPONSE.GAMES, {
      success: true,
      data: gamesData(services),
    });
    if (!res.ok) {
      throw new AppFailure(
        FEEDBACK_CODES.ROBLOX_UNPAIR_FAILED,
        t("main.roblox.unreachable"),
        { level: "warning" },
      );
    }
    if (!res.saved) throw saveFailure();
    if (!paired) return;
    services.notifier.success(
      "games",
      FEEDBACK_CODES.ROBLOX_UNPAIRED,
      t("main.roblox.unpaired"),
    );
  },
  {
    failure: {
      code: FEEDBACK_CODES.ROBLOX_UNPAIR_FAILED,
      message: "main.failure.unpairRoblox",
    },
    onError: replyFailure(APP_EVENTS_RESPONSE.GAMES),
  },
);

// The overlay section's Test lights the row up as a run does
events.push(
  APP_EVENTS.TEST_GAMES_OVERLAY,
  (services, _, { id }) => {
    sendGamesRun(services, id);
  },
  { notify: false },
);

events.push(
  APP_EVENTS.GET_MINECRAFT_PICTURES,
  ({ storeManagerService }, e) => {
    e.reply(APP_EVENTS_RESPONSE.MINECRAFT_PICTURES, {
      success: true,
      data: storeManagerService.getMinecraftPictures(),
    });
  },
  {
    failure: {
      code: FEEDBACK_CODES.GAME_PICTURES_LOAD_FAILED,
      message: "main.failure.getMinecraftPictures",
    },
    onError: (e, error) =>
      e.reply(APP_EVENTS_RESPONSE.MINECRAFT_PICTURES, {
        success: false,
        data: [],
        error,
      }),
  },
);

// Adds every picture picked, the first going on the action. The picker stays
// open after a pick, so its list gets them too. One bad file doesn't stop the
// others, the service logs each failure. The picker shows a failure itself.
events.push(
  APP_EVENTS.IMPORT_MINECRAFT_PICTURE,
  async (
    { win, gamesService, storeManagerService, notifier },
    e,
    { id, request },
  ) => {
    const diagRes = await showOpenDialog(win, {
      title: t("main.dialog.selectPictures"),
      properties: ["openFile", "multiSelections"],
      filters: [
        { name: t("main.dialog.images"), extensions: IMAGE_EXTENSIONS },
      ],
    });
    if (diagRes.canceled || diagRes.filePaths.length === 0) return;

    const { pictures, failed, saved } = await importPictures(
      { gamesService, storeManagerService },
      diagRes.filePaths,
    );
    if (!saved) {
      // What main holds: the pictures stay in its library, unsaved
      e.reply(APP_EVENTS_RESPONSE.MINECRAFT_PICTURES, {
        success: true,
        data: storeManagerService.getMinecraftPictures(),
      });
      throw saveFailure();
    }

    e.reply(APP_EVENTS_RESPONSE.SET_MINECRAFT_PICTURE, {
      success: true,
      id,
      request,
      picture: pictures[0],
    });
    e.reply(APP_EVENTS_RESPONSE.MINECRAFT_PICTURES, {
      success: true,
      data: storeManagerService.getMinecraftPictures(),
    });
    notifier.success(
      "games",
      FEEDBACK_CODES.GAME_PICTURES_ADDED,
      pictures.length === 1
        ? t("main.games.pictureAdded", { name: pictures[0].name })
        : t("main.games.picturesAdded", { count: pictures.length }),
    );
    if (failed > 0) {
      notifier.warn(
        "games",
        FEEDBACK_CODES.GAME_PICTURE_IMPORT_FAILED,
        t("main.games.picturesFailed", { failed }),
      );
    }
  },
  {
    notify: false,
    failure: {
      code: FEEDBACK_CODES.GAME_PICTURE_IMPORT_FAILED,
      message: "main.failure.importMinecraftPicture",
    },
    onError: (e, error, { id, request }) =>
      e.reply(APP_EVENTS_RESPONSE.SET_MINECRAFT_PICTURE, {
        success: false,
        id,
        request,
        error,
      }),
  },
);

// A picture taken out of the library leaves every action that had it, in
// every profile, and the Games page drops it too. Then it's deleted, unless a
// profile couldn't be saved: its actions still need the file. The service
// logs a failed delete. The picker shows its failures itself.
events.push(
  APP_EVENTS.REMOVE_MINECRAFT_PICTURE,
  async (services, e, { file }) => {
    const { gamesService, storeManagerService, notifier } = services;
    if (!(await storeManagerService.removeFile("minecraftPictures", file))) {
      throw saveFailure();
    }
    const cleared = await storeManagerService.removeFromGames(file);
    e.reply(APP_EVENTS_RESPONSE.MINECRAFT_PICTURE_REMOVED, { file });
    if (!cleared) throw saveFailure();
    const deleted = (await gamesService.deletePicture(file)).success;

    e.reply(APP_EVENTS_RESPONSE.MINECRAFT_PICTURES, {
      success: true,
      data: storeManagerService.getMinecraftPictures(),
    });
    await sendGamesOverlay(services);
    if (deleted) {
      notifier.success(
        "games",
        FEEDBACK_CODES.GAME_PICTURE_REMOVED,
        t("main.games.pictureDeleted"),
      );
    } else {
      notifier.warn(
        "games",
        FEEDBACK_CODES.GAME_PICTURE_REMOVE_FAILED,
        t("main.games.pictureFileNotDeleted"),
      );
    }
  },
  {
    notify: false,
    failure: {
      code: FEEDBACK_CODES.GAME_PICTURE_REMOVE_FAILED,
      message: "main.failure.removeMinecraftPicture",
    },
    onError: (e, error, _, { storeManagerService }) =>
      e.reply(APP_EVENTS_RESPONSE.MINECRAFT_PICTURES, {
        success: false,
        data: storeManagerService.getMinecraftPictures(),
        error,
      }),
  },
);

// GAME MODS
// The page shows a failure under the game's mod, so these don't notify.

const ModGameSchema = z.object({ game: z.enum(MOD_INSTALL_GAMES) });
const InstallModSchema = ModGameSchema.extend({
  version: z.string().max(100),
  replace: z.boolean().optional(),
});

// Every game's mod as it stands now
const replyMods = async (
  { modInstallService }: AppHandlerVariables,
  e: ReplyEvent,
) =>
  e.reply(APP_EVENTS_RESPONSE.MOD_INSTALLS, {
    success: true,
    data: await modInstallService.statuses(),
  });

// Each expected failure's text; "failed" is the action's own, logged
const MOD_FAILURES: Record<Exclude<ModFailure, "failed">, MessageKey> = {
  unsupported: "main.mods.unsupported",
  folder: "main.mods.noFolder",
  gone: "main.mods.gone",
  other: "main.mods.other",
  locked: "main.mods.locked",
};

const isExpected = (error?: string): error is keyof typeof MOD_FAILURES =>
  !!error && error in MOD_FAILURES;

const modFailure = (
  code: FEEDBACK_CODES,
  game: ModInstallGame,
  error: string | undefined,
  failed: MessageKey,
) =>
  isExpected(error)
    ? new AppFailure(code, t(MOD_FAILURES[error], { game: modName(game) }), {
        level: "warning",
      })
    : new AppFailure(code, t(failed, { game: modName(game) }), {
        logged: true,
      });

const modResultFailure = (
  e: ReplyEvent,
  error: AppError,
  { game }: { game: ModInstallGame },
) => e.reply(APP_EVENTS_RESPONSE.MOD_RESULT, { success: false, game, error });

events.push(
  APP_EVENTS.GET_MOD_INSTALLS,
  async (services, e) => replyMods(services, e),
  {
    notify: false,
    failure: {
      code: FEEDBACK_CODES.MOD_INSTALLS_LOAD_FAILED,
      message: "main.failure.getModInstalls",
    },
    onError: (e, error) =>
      e.reply(APP_EVENTS_RESPONSE.MOD_INSTALLS, {
        success: false,
        data: [],
        error,
      }),
  },
);

events.push(
  APP_EVENTS.INSTALL_MOD,
  async (services, e, data) => {
    const { game, version, replace } = InstallModSchema.parse(data);
    const res = await services.modInstallService.install(
      game,
      version,
      replace,
    );
    // A version the catalog moved past shows the new one
    await replyMods(services, e);
    if (!res.success) {
      throw modFailure(
        FEEDBACK_CODES.MOD_INSTALL_FAILED,
        game,
        res.error,
        "main.mods.installFailed",
      );
    }
    e.reply(APP_EVENTS_RESPONSE.MOD_RESULT, { success: true, game });
    services.notifier.success(
      "games",
      FEEDBACK_CODES.MOD_INSTALLED,
      t("main.mods.installed", { game: modName(game), version }),
    );
  },
  {
    notify: false,
    failure: {
      code: FEEDBACK_CODES.MOD_INSTALL_FAILED,
      message: "main.failure.installMod",
    },
    onError: modResultFailure,
  },
);

events.push(
  APP_EVENTS.REMOVE_MOD,
  async (services, e, data) => {
    const { game } = ModGameSchema.parse(data);
    const res = await services.modInstallService.remove(game);
    await replyMods(services, e);
    if (!res.success) {
      throw modFailure(
        FEEDBACK_CODES.MOD_REMOVE_FAILED,
        game,
        res.error,
        "main.mods.removeFailed",
      );
    }
    e.reply(APP_EVENTS_RESPONSE.MOD_RESULT, { success: true, game });
    services.notifier.success(
      "games",
      FEEDBACK_CODES.MOD_REMOVED,
      t("main.mods.removed", { game: modName(game) }),
    );
  },
  {
    notify: false,
    failure: {
      code: FEEDBACK_CODES.MOD_REMOVE_FAILED,
      message: "main.failure.removeMod",
    },
    onError: modResultFailure,
  },
);

// A mod game's folder must hold its exe. Minecraft's opens on its usual
// mods folder the first time.
events.push(
  APP_EVENTS.PICK_MOD_FOLDER,
  async (services, e, data) => {
    const { win, modInstallService, storeManagerService, notifier } = services;
    const { game } = ModGameSchema.parse(data);
    const start =
      (await modInstallService.folder(game)) ||
      (await modInstallService.suggestedFolder(game));
    const res = await showOpenDialog(win, {
      title:
        game === "minecraft"
          ? t("main.dialog.selectModsFolder")
          : t("main.dialog.selectGameFolder", { game: modName(game) }),
      properties: ["openDirectory"],
      // Left out without one, so the dialog opens in the last folder used
      ...(start && { defaultPath: start }),
    });
    if (res.canceled || !res.filePaths[0]) return;

    const folder = await modInstallService.picked(game, res.filePaths[0]);
    if (!folder) {
      throw new AppFailure(
        FEEDBACK_CODES.MOD_FOLDER_FAILED,
        t("main.mods.wrongFolder", {
          game: modName(game),
          exe: game === "minecraft" ? "" : MOD_TARGETS[game].exe,
        }),
        { level: "warning" },
      );
    }
    const saved = await storeManagerService.setModFolder(game, folder);
    await replyMods(services, e);
    if (!saved) throw saveFailure();
    e.reply(APP_EVENTS_RESPONSE.MOD_RESULT, { success: true, game });
    notifier.success(
      "games",
      FEEDBACK_CODES.MOD_FOLDER_SET,
      t("main.mods.folderSet", { game: modName(game), folder }),
    );
  },
  {
    notify: false,
    failure: {
      code: FEEDBACK_CODES.MOD_FOLDER_FAILED,
      message: "main.failure.pickModFolder",
    },
    onError: modResultFailure,
  },
);

export default events;
