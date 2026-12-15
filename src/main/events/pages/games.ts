import {
  GameActionSchema,
  GameStepSchema,
  TriggerSchema,
} from "@/common/schemas";
import {
  APP_EVENTS,
  APP_EVENTS_RESPONSE,
  FEEDBACK_CODES,
} from "@/common/types";
import { IMAGE_EXTENSIONS } from "@/common/util";
import { showOpenDialog } from "@/helper/dialog";
import { createStack, replyFailure } from "@/helper/events";
import { AppFailure, LoggedError, saveFailure } from "@/helper/feedback";
import { sendGamesOverlay, sendGamesRun } from "@/helper/games";
import { t } from "@/helper/i18n";
import { importPictures } from "@/helper/library";
import { AppHandlerVariables } from "@/types";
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
  async (services, e, { settings }) => {
    const res = await services.storeManagerService.updateProfileData({
      games: settings,
    });
    if (!res) throw new LoggedError("The game actions were not saved.");
    services.gamesService.setGames(settings);
    e.reply(APP_EVENTS_RESPONSE.UPDATE_GAMES_SETTINGS, { success: true });
    await sendGamesOverlay(services);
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
    if (!(await storeManagerService.removeMinecraftPicture(file))) {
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

export default events;
