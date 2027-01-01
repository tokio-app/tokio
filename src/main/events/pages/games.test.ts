import {
  GameAction,
  GamesOverlaySchema,
  GamesSettings,
  GamesSettingsSchema,
  MediaFile,
  Profile,
} from "@/common/schemas";
import {
  APP_EVENTS,
  APP_EVENTS_RESPONSE,
  AppEventsMap,
  CustomGift,
  FEEDBACK_CODES,
  GamesOverlayData,
  GamesStatus,
  ModInstall,
  TOKIO_EVENTS,
} from "@/common/types";
import { defaultProfile, GAMES_PATH, IMAGE_EXTENSIONS } from "@/common/util";
import { defaultStoreData } from "@/common/util/constants/store";
import Logger from "@/logger";
import type { ServiceResult } from "@/services/shared";
import { dialog } from "@test/electron";
import { gamesSettings, gamesStatus } from "@test/games";
import { createHandler } from "@test/handler";
import {
  beforeEach,
  describe,
  expect,
  it,
  type MockInstance,
  vi,
} from "vitest";
import games from "./games";

const waiting: GamesStatus = gamesStatus({ minecraft: { state: "waiting" } });
const on: GamesSettings = gamesSettings({ minecraft: true });

// A store holding the games' settings, which updateGamesSettings changes
const store = (saved = true) => {
  const settings = structuredClone(defaultStoreData.settings);
  return {
    getSettings: () => settings,
    updateGamesSettings: vi.fn(async (games: unknown) => {
      settings.games = GamesSettingsSchema.parse(games);
      return saved;
    }),
  };
};

const tnt: MediaFile = { name: "TNT", file: "c0ffee.png" };
const creeper: MediaFile = { name: "Creeper", file: "beef.png" };

const roseAction: GameAction = {
  id: "action-1",
  enabled: true,
  edition: "bedrock",
  trigger: {
    type: TOKIO_EVENTS.GIFT,
    gifts: [5655],
    every_gift: false,
    emotes: [],
    keyword: "",
    user: "",
    min_coins: 0,
    roles: [],
  },
  likes_every: 100,
  steps: [{ type: "command", command: "say hi" }],
  overlay: {
    show: true,
    image: tnt,
    picture: null,
    event: "",
    name: "Boom",
    column: 1,
  },
};

const rose: CustomGift = {
  value: 5655,
  label: "Rose",
  img: "rose.png",
  coins: 1,
};

// What sendGamesOverlay reads, for a profile with one action on a Rose
const overlay = () => ({
  storeManagerService: {
    getProfileData: async () => ({
      ...defaultProfile,
      games: { ...defaultProfile.games, actions: [roseAction] },
    }),
  },
  overlayService: {
    getGifts: async () => [rose],
    getCustomGifts: async () => [],
  },
  serverService: { sendToClient: vi.fn((_id: string, _data: unknown) => true) },
});

const overlayData: GamesOverlayData = {
  look: defaultProfile.games.overlay,
  looks: {
    runner: defaultProfile.games.overlay,
    playrooms: defaultProfile.games.overlay,
    ballpicker: defaultProfile.games.overlay,
    peak: defaultProfile.games.overlay,
    onemillioncoins: defaultProfile.games.overlay,
    shredabillion: defaultProfile.games.overlay,
    quadrillioncarrots: defaultProfile.games.overlay,
    drinktheocean: defaultProfile.games.overlay,
    howtofish: defaultProfile.games.overlay,
  },
  rows: [
    {
      id: "action-1",
      game: "minecraft",
      pictures: ["rose.png"],
      event: "Rose",
      withText: false,
      eventCount: "",
      image: "/games/minecraft/pictures/c0ffee.png",
      name: "Boom",
      count: "",
      timed: false,
      column: 1,
    },
  ],
};

describe("games events", () => {
  let logError: MockInstance<typeof Logger.error>;

  beforeEach(() => {
    logError = vi.spyOn(Logger, "error").mockImplementation(() => {});
    vi.spyOn(Logger, "warn").mockImplementation(() => {});
  });

  describe("GET_GAMES", () => {
    it("replies the settings and the connections' status, reading Roblox's for a while", async () => {
      const watch = vi.fn();
      const h = createHandler({
        storeManagerService: store(),
        gamesService: { status: () => waiting, watch },
      });

      await h.invoke(games, APP_EVENTS.GET_GAMES);

      expect(watch).toHaveBeenCalledOnce();
      expect(h.replies(APP_EVENTS_RESPONSE.GAMES)).toEqual([
        {
          success: true,
          data: { settings: defaultStoreData.settings.games, status: waiting },
        },
      ]);
      expect(h.notices).toEqual([]);
    });
  });

  describe("SET_GAMES_SETTINGS", () => {
    it("saves, turns Minecraft on and replies what main holds", async () => {
      const storeManagerService = store();
      const configure = vi.fn(async (_settings: GamesSettings) => true);
      const h = createHandler({
        storeManagerService,
        gamesService: { configure, status: () => waiting },
      });

      await h.invoke(games, APP_EVENTS.SET_GAMES_SETTINGS, { settings: on });

      expect(storeManagerService.updateGamesSettings).toHaveBeenCalledWith(on);
      expect(configure).toHaveBeenCalledExactlyOnceWith(on);
      expect(h.replies(APP_EVENTS_RESPONSE.GAMES)).toEqual([
        { success: true, data: { settings: on, status: waiting } },
      ]);
      expect(h.notices).toEqual([]);
    });

    it("shows a port in use only in the status", async () => {
      const status: GamesStatus = gamesStatus({
        minecraft: { state: "error", error: "Port 37892 is in use." },
      });
      const h = createHandler({
        storeManagerService: store(),
        gamesService: { configure: async () => false, status: () => status },
      });

      await h.invoke(games, APP_EVENTS.SET_GAMES_SETTINGS, { settings: on });

      expect(h.replies(APP_EVENTS_RESPONSE.GAMES)).toEqual([
        { success: true, data: { settings: on, status } },
      ]);
      expect(h.notices).toEqual([]);
    });

    it("replies what main holds, then reports an unsaved store", async () => {
      const h = createHandler({
        storeManagerService: store(false),
        gamesService: { configure: async () => true, status: () => waiting },
      });

      await h.invoke(games, APP_EVENTS.SET_GAMES_SETTINGS, { settings: on });

      const error = {
        code: FEEDBACK_CODES.SETTINGS_SAVE_FAILED,
        message:
          "Tokio couldn't save the change. To report it, click Problems and ideas in the sidebar.",
      };
      expect(h.replies(APP_EVENTS_RESPONSE.GAMES)).toEqual([
        { success: true, data: { settings: on, status: waiting } },
        { success: false, error },
      ]);
      expect(h.notices).toEqual([
        expect.objectContaining({ source: "games", ...error }),
      ]);
    });
  });

  describe("UPDATE_GAMES_SETTINGS", () => {
    const settings: Profile["games"] = {
      actions: [],
      overlay: GamesOverlaySchema.parse({}),
      looks: {},
    };

    it("saves the actions without a notice, since it's an autosave", async () => {
      const updateProfileData = vi.fn(async (_data: Partial<Profile>) => true);
      const setGames = vi.fn();
      const { serverService, ...services } = overlay();
      const h = createHandler({
        ...services,
        serverService,
        storeManagerService: {
          ...services.storeManagerService,
          updateProfileData,
          getActiveProfileFile: () => "a.json",
        },
        gamesService: { setGames },
      });

      await h.invoke(games, APP_EVENTS.UPDATE_GAMES_SETTINGS, {
        settings,
        file: "a.json",
      });

      expect(updateProfileData).toHaveBeenCalledExactlyOnceWith(
        { games: settings },
        "a.json",
      );
      // So the backlogs see a disabled or removed action at once
      expect(setGames).toHaveBeenCalledExactlyOnceWith(settings);
      expect(h.replies(APP_EVENTS_RESPONSE.UPDATE_GAMES_SETTINGS)).toEqual([
        { success: true },
      ]);
      expect(h.notices).toEqual([]);
      // The overlay gets the saved actions
      expect(serverService.sendToClient).toHaveBeenCalledExactlyOnceWith(
        GAMES_PATH,
        { type: "tokio:games", data: overlayData },
      );
    });

    it("only writes the file of a profile that isn't the active one any more", async () => {
      const updateProfileData = vi.fn(async (_data: Partial<Profile>) => true);
      const setGames = vi.fn();
      const sendToClient = vi.fn();
      const h = createHandler({
        storeManagerService: {
          updateProfileData,
          getActiveProfileFile: () => "b.json",
        },
        serverService: { sendToClient },
        gamesService: { setGames },
      });

      await h.invoke(games, APP_EVENTS.UPDATE_GAMES_SETTINGS, {
        settings,
        file: "a.json",
      });

      expect(updateProfileData).toHaveBeenCalledExactlyOnceWith(
        { games: settings },
        "a.json",
      );
      expect(h.replies(APP_EVENTS_RESPONSE.UPDATE_GAMES_SETTINGS)).toEqual([
        { success: true },
      ]);
      expect(setGames).not.toHaveBeenCalled();
      expect(sendToClient).not.toHaveBeenCalled();
    });

    it("doesn't fail the save when the overlay can't be sent", async () => {
      const h = createHandler({
        ...overlay(),
        storeManagerService: {
          updateProfileData: async () => true,
          getProfileData: async () => {
            throw new Error("EBUSY");
          },
        },
        gamesService: { setGames: vi.fn() },
      });

      await h.invoke(games, APP_EVENTS.UPDATE_GAMES_SETTINGS, { settings });

      expect(h.replies(APP_EVENTS_RESPONSE.UPDATE_GAMES_SETTINGS)).toEqual([
        { success: true },
      ]);
      expect(h.notices).toEqual([]);
      expect(logError).toHaveBeenCalledWith(
        "<Games> Unable to update the games overlay -- EBUSY",
        undefined,
        expect.any(Error),
      );
    });

    it("reports a failed save as the system's", async () => {
      const sendToClient = vi.fn();
      const setGames = vi.fn();
      const h = createHandler({
        storeManagerService: { updateProfileData: async () => false },
        serverService: { sendToClient },
        gamesService: { setGames },
      });

      await h.invoke(games, APP_EVENTS.UPDATE_GAMES_SETTINGS, { settings });
      expect(sendToClient).not.toHaveBeenCalled();
      expect(setGames).not.toHaveBeenCalled();

      const failure = {
        code: FEEDBACK_CODES.PROFILE_SAVE_FAILED,
        message: "Unable to save the game actions.",
      };
      expect(h.replies(APP_EVENTS_RESPONSE.UPDATE_GAMES_SETTINGS)).toEqual([
        { success: false, error: failure },
      ]);
      expect(h.notices).toEqual([
        expect.objectContaining({ source: "system", ...failure }),
      ]);
    });
  });

  describe("TEST_GAME_ACTION", () => {
    const request: AppEventsMap[APP_EVENTS.TEST_GAME_ACTION] = {
      id: "action-1",
      edition: "bedrock",
      trigger: TOKIO_EVENTS.FOLLOW,
      steps: [{ type: "command", command: "say hi" }],
      request: 7,
    };

    it("runs the steps in the action's edition and replies each command with the game's answer", async () => {
      const results = [{ command: "say hi", ok: true, message: "" }];
      const test = vi.fn(async () => ({ success: true, data: results }));
      const h = createHandler({ gamesService: { test } });

      await h.invoke(games, APP_EVENTS.TEST_GAME_ACTION, {
        ...request,
        edition: "java",
        platform: "twitch",
      });

      expect(test).toHaveBeenCalledWith({
        edition: "java",
        trigger: request.trigger,
        // Its sample's platform
        platform: "twitch",
        steps: request.steps,
      });
      expect(h.replies(APP_EVENTS_RESPONSE.TEST_GAME_ACTION)).toEqual([
        { success: true, id: "action-1", request: 7, results },
      ]);
      expect(h.notices).toEqual([]);
    });

    it("fails with its id when no game is connected, without a notice", async () => {
      const h = createHandler({
        gamesService: {
          test: async () => ({
            success: false,
            error:
              "Turn on Listen for Minecraft on Games, then paste the command it shows in Minecraft's chat.",
          }),
        },
      });

      await h.invoke(games, APP_EVENTS.TEST_GAME_ACTION, request);

      expect(h.replies(APP_EVENTS_RESPONSE.TEST_GAME_ACTION)).toEqual([
        {
          success: false,
          id: "action-1",
          request: 7,
          results: [],
          error: {
            code: FEEDBACK_CODES.GAME_TEST_FAILED,
            message:
              "Turn on Listen for Minecraft on Games, then paste the command it shows in Minecraft's chat.",
          },
        },
      ]);
      expect(h.notices).toEqual([]);
    });

    it("refuses steps the schema doesn't allow", async () => {
      const test = vi.fn();
      const h = createHandler({ gamesService: { test } });

      await h.invoke(games, APP_EVENTS.TEST_GAME_ACTION, {
        ...request,
        steps: [{ type: "spawn", mob: "zombie", amount: 1000, name: "" }],
      });

      expect(test).not.toHaveBeenCalled();
      expect(h.replies(APP_EVENTS_RESPONSE.TEST_GAME_ACTION)).toEqual([
        {
          success: false,
          id: "action-1",
          request: 7,
          results: [],
          error: {
            code: FEEDBACK_CODES.GAME_TEST_FAILED,
            message: "Unable to test the action.",
          },
        },
      ]);
    });
  });

  describe("TEST_GAMES_OVERLAY", () => {
    it("lights the action's row up on the overlay, with no reply or notice", async () => {
      const sendToClient = vi.fn((_id: string, _data: unknown) => true);
      const h = createHandler({ serverService: { sendToClient } });

      await h.invoke(games, APP_EVENTS.TEST_GAMES_OVERLAY, { id: "action-1" });

      expect(sendToClient).toHaveBeenCalledExactlyOnceWith(GAMES_PATH, {
        type: "tokio:games:run",
        data: { id: "action-1" },
      });
      expect(h.sent()).toEqual([]);
    });
  });

  describe("GET_MINECRAFT_PICTURES", () => {
    it("replies the library", async () => {
      const h = createHandler({
        storeManagerService: { getMinecraftPictures: () => [tnt] },
      });

      await h.invoke(games, APP_EVENTS.GET_MINECRAFT_PICTURES);

      expect(h.replies(APP_EVENTS_RESPONSE.MINECRAFT_PICTURES)).toEqual([
        { success: true, data: [tnt] },
      ]);
    });

    it("replies an empty library when it can't be read", async () => {
      const h = createHandler({
        storeManagerService: {
          getMinecraftPictures: () => {
            throw new Error("StoreManagerService is not initialized.");
          },
        },
      });

      await h.invoke(games, APP_EVENTS.GET_MINECRAFT_PICTURES);

      const error = {
        code: FEEDBACK_CODES.GAME_PICTURES_LOAD_FAILED,
        message: "Unable to load the pictures.",
      };
      expect(h.replies(APP_EVENTS_RESPONSE.MINECRAFT_PICTURES)).toEqual([
        { success: false, data: [], error },
      ]);
      expect(h.notices).toEqual([expect.objectContaining(error)]);
    });
  });

  describe("IMPORT_MINECRAFT_PICTURE", () => {
    const pickFiles = (...filePaths: string[]) =>
      dialog.showOpenDialog.mockResolvedValue({ canceled: false, filePaths });

    // Each path imports as the picture named after it, or fails for .svg
    const setup = () => {
      const library: MediaFile[] = [];
      const gamesService = {
        importPicture: vi.fn(
          async (path: string): Promise<ServiceResult<MediaFile>> =>
            path.endsWith(".svg")
              ? { success: false, error: "Unsupported format: svg" }
              : { success: true, data: path === "/tnt.png" ? tnt : creeper },
        ),
      };
      const storeManagerService = {
        addFiles: vi.fn(async (_library: string, pictures: MediaFile[]) => {
          library.push(...pictures);
          return true;
        }),
        getMinecraftPictures: () => library,
      };
      const h = createHandler({ gamesService, storeManagerService });
      return { h, gamesService, storeManagerService, library };
    };

    it("does nothing when the dialog is canceled", async () => {
      const { h, gamesService } = setup();

      await h.invoke(games, APP_EVENTS.IMPORT_MINECRAFT_PICTURE, {
        id: "action-1",
        request: 1,
      });

      expect(gamesService.importPicture).not.toHaveBeenCalled();
      expect(h.sent()).toEqual([]);
    });

    it("adds a picture and gives it to the action", async () => {
      const { h, gamesService } = setup();
      pickFiles("/tnt.png");

      await h.invoke(games, APP_EVENTS.IMPORT_MINECRAFT_PICTURE, {
        id: "action-1",
        request: 1,
      });

      expect(dialog.showOpenDialog.mock.calls[0][1]).toMatchObject({
        title: "Select pictures",
        properties: ["openFile", "multiSelections"],
        filters: [{ name: "Images", extensions: IMAGE_EXTENSIONS }],
      });
      expect(gamesService.importPicture).toHaveBeenCalledExactlyOnceWith(
        "/tnt.png",
      );
      expect(h.sent()).toEqual([
        [
          APP_EVENTS_RESPONSE.SET_MINECRAFT_PICTURE,
          { success: true, id: "action-1", request: 1, picture: tnt },
        ],
        [
          APP_EVENTS_RESPONSE.MINECRAFT_PICTURES,
          { success: true, data: [tnt] },
        ],
        [
          "notice",
          expect.objectContaining({
            level: "success",
            source: "games",
            code: FEEDBACK_CODES.GAME_PICTURES_ADDED,
            message: 'Picture "TNT" added.',
          }),
        ],
      ]);
    });

    it("adds every picture, the first going on the action", async () => {
      const { h, storeManagerService } = setup();
      pickFiles("/creeper.png", "/tnt.png", "/tnt.png");

      await h.invoke(games, APP_EVENTS.IMPORT_MINECRAFT_PICTURE, {
        id: "action-1",
        request: 1,
      });

      expect(h.replies(APP_EVENTS_RESPONSE.SET_MINECRAFT_PICTURE)).toEqual([
        { success: true, id: "action-1", request: 1, picture: creeper },
      ]);
      expect(h.replies(APP_EVENTS_RESPONSE.MINECRAFT_PICTURES)).toEqual([
        { success: true, data: [creeper, tnt] },
      ]);
      // One save for the batch
      expect(storeManagerService.addFiles).toHaveBeenCalledExactlyOnceWith(
        "minecraftPictures",
        [creeper, tnt],
      );
      expect(h.notices).toEqual([
        expect.objectContaining({ message: "2 pictures added." }),
      ]);
    });

    it("adds the rest and warns when some files can't be used", async () => {
      const { h } = setup();
      pickFiles("/icon.svg", "/tnt.png", "/logo.svg");

      await h.invoke(games, APP_EVENTS.IMPORT_MINECRAFT_PICTURE, {
        id: "action-1",
        request: 1,
      });

      expect(h.replies(APP_EVENTS_RESPONSE.SET_MINECRAFT_PICTURE)).toEqual([
        { success: true, id: "action-1", request: 1, picture: tnt },
      ]);
      expect(h.notices).toEqual([
        expect.objectContaining({ code: FEEDBACK_CODES.GAME_PICTURES_ADDED }),
        expect.objectContaining({
          level: "warning",
          code: FEEDBACK_CODES.GAME_PICTURE_IMPORT_FAILED,
          message:
            "Unable to use 2 of the files. Pick png, jpg, gif or webp files up to 50 MB.",
        }),
      ]);
    });

    it("replies the action's id without a notice when no file can be used", async () => {
      const { h, storeManagerService } = setup();
      pickFiles("/icon.svg");

      await h.invoke(games, APP_EVENTS.IMPORT_MINECRAFT_PICTURE, {
        id: "action-1",
        request: 1,
      });

      expect(h.sent()).toEqual([
        [
          APP_EVENTS_RESPONSE.SET_MINECRAFT_PICTURE,
          {
            success: false,
            id: "action-1",
            request: 1,
            error: {
              code: FEEDBACK_CODES.GAME_PICTURE_IMPORT_FAILED,
              message:
                "Unable to use the file. Pick a png, jpg, gif or webp file up to 50 MB.",
            },
          },
        ],
      ]);
      expect(storeManagerService.addFiles).not.toHaveBeenCalled();
      // The service logged it
      expect(logError).not.toHaveBeenCalled();
    });

    it("gives the action nothing when the library can't be saved", async () => {
      const { h, storeManagerService, library } = setup();
      storeManagerService.addFiles.mockImplementation(
        async (_library, pictures) => {
          library.push(...pictures);
          return false;
        },
      );
      pickFiles("/tnt.png");

      await h.invoke(games, APP_EVENTS.IMPORT_MINECRAFT_PICTURE, {
        id: "action-1",
        request: 1,
      });

      expect(h.sent()).toEqual([
        // The library main holds, unsaved, so the picker lists the picture
        [
          APP_EVENTS_RESPONSE.MINECRAFT_PICTURES,
          { success: true, data: [tnt] },
        ],
        [
          APP_EVENTS_RESPONSE.SET_MINECRAFT_PICTURE,
          {
            success: false,
            id: "action-1",
            request: 1,
            error: expect.objectContaining({
              code: FEEDBACK_CODES.SETTINGS_SAVE_FAILED,
            }),
          },
        ],
      ]);
    });
  });

  describe("REMOVE_MINECRAFT_PICTURE", () => {
    const setup = (
      cleared = true,
      deleted: ServiceResult<void> = { success: true },
    ) => {
      const services = overlay();
      const gamesService = {
        deletePicture: vi.fn(async (_file: string) => deleted),
      };
      const storeManagerService = {
        ...services.storeManagerService,
        removeFile: vi.fn(async (_library: string, _file: string) => true),
        removeFromGames: vi.fn(async (_file: string) => cleared),
        getMinecraftPictures: () => [creeper],
      };
      const h = createHandler({
        ...services,
        gamesService,
        storeManagerService,
      });
      return { ...services, h, gamesService, storeManagerService };
    };

    it("takes the picture off every action, then deletes it", async () => {
      const { h, gamesService, storeManagerService, serverService } = setup();

      await h.invoke(games, APP_EVENTS.REMOVE_MINECRAFT_PICTURE, {
        file: tnt.file,
      });

      expect(storeManagerService.removeFile).toHaveBeenCalledExactlyOnceWith(
        "minecraftPictures",
        tnt.file,
      );
      expect(storeManagerService.removeFromGames).toHaveBeenCalledWith(
        tnt.file,
      );
      expect(gamesService.deletePicture).toHaveBeenCalledExactlyOnceWith(
        tnt.file,
      );
      expect(h.sent()).toEqual([
        // The Games page takes it off the actions it shows
        [APP_EVENTS_RESPONSE.MINECRAFT_PICTURE_REMOVED, { file: tnt.file }],
        [
          APP_EVENTS_RESPONSE.MINECRAFT_PICTURES,
          { success: true, data: [creeper] },
        ],
        [
          "notice",
          expect.objectContaining({
            level: "success",
            source: "games",
            code: FEEDBACK_CODES.GAME_PICTURE_REMOVED,
            message: "Picture deleted.",
          }),
        ],
      ]);
      expect(serverService.sendToClient).toHaveBeenCalledExactlyOnceWith(
        GAMES_PATH,
        { type: "tokio:games", data: overlayData },
      );
    });

    it("warns when the file can't be deleted", async () => {
      const { h } = setup(true, { success: false, error: "EBUSY" });

      await h.invoke(games, APP_EVENTS.REMOVE_MINECRAFT_PICTURE, {
        file: tnt.file,
      });

      expect(h.notices).toEqual([
        expect.objectContaining({
          level: "warning",
          code: FEEDBACK_CODES.GAME_PICTURE_REMOVE_FAILED,
          message:
            "Picture removed from the library, but its file couldn't be deleted.",
        }),
      ]);
    });

    it("keeps the file while a profile that has it couldn't be saved", async () => {
      const { h, gamesService } = setup(false);

      await h.invoke(games, APP_EVENTS.REMOVE_MINECRAFT_PICTURE, {
        file: tnt.file,
      });

      expect(gamesService.deletePicture).not.toHaveBeenCalled();
      expect(h.sent()).toEqual([
        [APP_EVENTS_RESPONSE.MINECRAFT_PICTURE_REMOVED, { file: tnt.file }],
        [
          APP_EVENTS_RESPONSE.MINECRAFT_PICTURES,
          {
            success: false,
            data: [creeper],
            error: expect.objectContaining({
              code: FEEDBACK_CODES.SETTINGS_SAVE_FAILED,
            }),
          },
        ],
      ]);
    });

    it("changes nothing when the library can't be saved", async () => {
      const { h, gamesService, storeManagerService } = setup();
      storeManagerService.removeFile.mockResolvedValue(false);

      await h.invoke(games, APP_EVENTS.REMOVE_MINECRAFT_PICTURE, {
        file: tnt.file,
      });

      expect(storeManagerService.removeFromGames).not.toHaveBeenCalled();
      expect(gamesService.deletePicture).not.toHaveBeenCalled();
      expect(h.replies(APP_EVENTS_RESPONSE.MINECRAFT_PICTURE_REMOVED)).toEqual(
        [],
      );
    });
  });

  describe("PAIR_ROBLOX", () => {
    const paired = gamesStatus({
      roblox: { state: "waiting", paired: { name: "ana" } },
    });

    it("pairs, pushes the games and tells who with", async () => {
      const pairRoblox = vi.fn(async (_code: string) => ({
        ok: true as const,
        name: "ana",
      }));
      const h = createHandler({
        storeManagerService: store(),
        gamesService: { pairRoblox, status: () => paired },
      });

      await h.invoke(games, APP_EVENTS.PAIR_ROBLOX, {
        code: "abc234",
        request: 3,
      });

      expect(pairRoblox).toHaveBeenCalledExactlyOnceWith("abc234");
      expect(h.replies(APP_EVENTS_RESPONSE.GAMES)).toEqual([
        {
          success: true,
          data: { settings: defaultStoreData.settings.games, status: paired },
        },
      ]);
      expect(h.replies(APP_EVENTS_RESPONSE.ROBLOX_PAIRED)).toEqual([
        { success: true, request: 3, name: "ana" },
      ]);
      expect(h.notices).toEqual([
        expect.objectContaining({
          level: "success",
          source: "games",
          code: FEEDBACK_CODES.ROBLOX_PAIRED,
          message: "Paired with ana on Roblox.",
        }),
      ]);
    });

    it("answers a wrong code with its request", async () => {
      const h = createHandler({
        storeManagerService: store(),
        gamesService: {
          pairRoblox: async () => ({
            ok: false as const,
            key: "main.roblox.wrongCode" as const,
          }),
          status: () => waiting,
        },
      });

      await h.invoke(games, APP_EVENTS.PAIR_ROBLOX, {
        code: "ZZZZZZ",
        request: 4,
      });

      const error = {
        code: FEEDBACK_CODES.ROBLOX_PAIR_FAILED,
        message: "That code is wrong or expired. Get a new one in the game.",
      };
      expect(h.replies(APP_EVENTS_RESPONSE.ROBLOX_PAIRED)).toEqual([
        { success: false, request: 4, error },
      ]);
      // Shown under the field only
      expect(h.notices).toEqual([]);
    });

    it("reports an unsaved store as a save failure", async () => {
      const h = createHandler({
        storeManagerService: store(),
        gamesService: {
          pairRoblox: async () => ({
            ok: false as const,
            key: "main.roblox.unreachable" as const,
            saveFailed: true as const,
          }),
          status: () => waiting,
        },
      });

      await h.invoke(games, APP_EVENTS.PAIR_ROBLOX, {
        code: "ABC234",
        request: 5,
      });

      expect(h.replies(APP_EVENTS_RESPONSE.ROBLOX_PAIRED)).toEqual([
        {
          success: false,
          request: 5,
          error: expect.objectContaining({
            code: FEEDBACK_CODES.SETTINGS_SAVE_FAILED,
          }),
        },
      ]);
      expect(h.notices).toEqual([
        expect.objectContaining({
          level: "error",
          source: "games",
          code: FEEDBACK_CODES.SETTINGS_SAVE_FAILED,
        }),
      ]);
    });
  });

  describe("UNPAIR_ROBLOX", () => {
    const paired = gamesStatus({
      roblox: { state: "waiting", paired: { name: "ana" } },
    });

    it("unpairs and says so", async () => {
      let status = paired;
      const unpairRoblox = vi.fn(async () => {
        status = gamesStatus({ roblox: { state: "unpaired" } });
        return { ok: true, saved: true };
      });
      const h = createHandler({
        storeManagerService: store(),
        gamesService: { unpairRoblox, status: () => status },
      });

      await h.invoke(games, APP_EVENTS.UNPAIR_ROBLOX);

      expect(h.replies(APP_EVENTS_RESPONSE.GAMES)).toEqual([
        {
          success: true,
          data: { settings: defaultStoreData.settings.games, status },
        },
      ]);
      expect(h.notices).toEqual([
        expect.objectContaining({
          level: "success",
          code: FEEDBACK_CODES.ROBLOX_UNPAIRED,
          message: "Unpaired from Roblox.",
        }),
      ]);
    });

    it("says nothing when nothing was paired", async () => {
      const h = createHandler({
        storeManagerService: store(),
        gamesService: {
          unpairRoblox: async () => ({ ok: true, saved: true }),
          status: () => waiting,
        },
      });

      await h.invoke(games, APP_EVENTS.UNPAIR_ROBLOX);

      expect(h.notices).toEqual([]);
    });

    it("keeps the pairing when the relay can't be reached", async () => {
      const h = createHandler({
        storeManagerService: store(),
        gamesService: {
          unpairRoblox: async () => ({ ok: false, saved: true }),
          status: () => paired,
        },
      });

      await h.invoke(games, APP_EVENTS.UNPAIR_ROBLOX);

      const error = {
        code: FEEDBACK_CODES.ROBLOX_UNPAIR_FAILED,
        message: "Tokio can't reach Roblox.",
      };
      expect(h.replies(APP_EVENTS_RESPONSE.GAMES)).toEqual([
        {
          success: true,
          data: { settings: defaultStoreData.settings.games, status: paired },
        },
        { success: false, error },
      ]);
      expect(h.notices).toEqual([
        expect.objectContaining({ level: "warning", ...error }),
      ]);
    });
  });

  describe("game mods", () => {
    const status = (changes: Partial<ModInstall> = {}): ModInstall => ({
      game: "playrooms",
      state: "install",
      folder: "C:\\Games\\Playrooms",
      installed: null,
      minecraft: null,
      latest: null,
      ...changes,
    });
    const statuses = [status(), status({ game: "minecraft", state: "folder" })];

    const setup = (result: ServiceResult = { success: true }, saved = true) => {
      const modInstallService = {
        statuses: vi.fn(async () => statuses),
        install: vi.fn(async (..._args: unknown[]) => result),
        remove: vi.fn(async (..._args: unknown[]) => result),
        folder: vi.fn(async () => ""),
        suggestedFolder: vi.fn(async () => "C:\\Users\\me\\.minecraft\\mods"),
        picked: vi.fn(async (_game: string, folder: string) => folder),
      };
      const storeManagerService = {
        setModFolder: vi.fn(async () => saved),
      };
      const h = createHandler({ modInstallService, storeManagerService });
      return { h, modInstallService, storeManagerService };
    };

    it("reads every game's mod, with no notice on failure", async () => {
      const { h } = setup();
      await h.invoke(games, APP_EVENTS.GET_MOD_INSTALLS);
      expect(h.replies(APP_EVENTS_RESPONSE.MOD_INSTALLS)).toEqual([
        { success: true, data: statuses },
      ]);

      const broken = createHandler({
        modInstallService: {
          statuses: async () => {
            throw new Error("EACCES");
          },
        },
      });
      await broken.invoke(games, APP_EVENTS.GET_MOD_INSTALLS);
      expect(broken.replies(APP_EVENTS_RESPONSE.MOD_INSTALLS)).toEqual([
        {
          success: false,
          data: [],
          error: {
            code: FEEDBACK_CODES.MOD_INSTALLS_LOAD_FAILED,
            message: "Unable to read the game mods.",
          },
        },
      ]);
      expect(broken.notices).toEqual([]);
    });

    it("installs the version the page showed, then sends the mods", async () => {
      const { h, modInstallService } = setup();

      await h.invoke(games, APP_EVENTS.INSTALL_MOD, {
        game: "playrooms",
        version: "0.2.0",
        replace: true,
      });

      expect(modInstallService.install).toHaveBeenCalledWith(
        "playrooms",
        "0.2.0",
        true,
      );
      expect(h.sent()).toEqual([
        [APP_EVENTS_RESPONSE.MOD_INSTALLS, { success: true, data: statuses }],
        [APP_EVENTS_RESPONSE.MOD_RESULT, { success: true, game: "playrooms" }],
        [
          "notice",
          expect.objectContaining({
            level: "success",
            code: FEEDBACK_CODES.MOD_INSTALLED,
            message: "Installed the Tokio mod 0.2.0 for Playrooms.",
          }),
        ],
      ]);
    });

    it.each([
      ["locked", "Close Playrooms and try again."],
      ["other", "Another mod's version.dll is in the Playrooms folder."],
      ["gone", "That version isn't available anymore. Try the one shown now."],
      [
        "folder",
        "Tokio doesn't know where Playrooms is. Choose its folder first.",
      ],
    ])(
      "says why an install failed (%s), on the page or away from it",
      async (error, message) => {
        const { h } = setup({ success: false, error });

        await h.invoke(games, APP_EVENTS.INSTALL_MOD, {
          game: "playrooms",
          version: "0.2.0",
        });

        expect(h.replies(APP_EVENTS_RESPONSE.MOD_INSTALLS)).toHaveLength(1);
        expect(h.replies(APP_EVENTS_RESPONSE.MOD_RESULT)).toEqual([
          {
            success: false,
            game: "playrooms",
            error: { code: FEEDBACK_CODES.MOD_INSTALL_FAILED, message },
          },
        ]);
        expect(h.notices).toEqual([
          expect.objectContaining({ level: "warning", message }),
        ]);
      },
    );

    it("doesn't log a failure the service logged", async () => {
      const { h } = setup({ success: false, error: "failed" });
      const error = vi.spyOn(Logger, "error");

      await h.invoke(games, APP_EVENTS.INSTALL_MOD, {
        game: "minecraft",
        version: "0.3.0",
      });

      expect(h.replies(APP_EVENTS_RESPONSE.MOD_RESULT)).toEqual([
        {
          success: false,
          game: "minecraft",
          error: {
            code: FEEDBACK_CODES.MOD_INSTALL_FAILED,
            message: "Unable to install the Minecraft mod.",
          },
        },
      ]);
      expect(error).not.toHaveBeenCalled();
    });

    it("refuses a game it doesn't install", async () => {
      const { h, modInstallService } = setup();

      await h.invoke(games, APP_EVENTS.INSTALL_MOD, {
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- what a bad caller could send
        game: "roblox" as never,
        version: "1.0.0",
      });

      expect(modInstallService.install).not.toHaveBeenCalled();
      expect(h.replies(APP_EVENTS_RESPONSE.MOD_RESULT)).toEqual([
        expect.objectContaining({ success: false }),
      ]);
    });

    it("removes the mod and says so", async () => {
      const { h, modInstallService } = setup();

      await h.invoke(games, APP_EVENTS.REMOVE_MOD, { game: "playrooms" });

      expect(modInstallService.remove).toHaveBeenCalledWith("playrooms");
      expect(h.replies(APP_EVENTS_RESPONSE.MOD_RESULT)).toEqual([
        { success: true, game: "playrooms" },
      ]);
      expect(h.notices).toEqual([
        expect.objectContaining({
          code: FEEDBACK_CODES.MOD_REMOVED,
          message: "Removed the Tokio mod from Playrooms.",
        }),
      ]);
    });

    it("says the game holds its mod on a remove", async () => {
      const { h } = setup({ success: false, error: "locked" });

      await h.invoke(games, APP_EVENTS.REMOVE_MOD, { game: "minecraft" });

      expect(h.replies(APP_EVENTS_RESPONSE.MOD_RESULT)).toEqual([
        {
          success: false,
          game: "minecraft",
          error: {
            code: FEEDBACK_CODES.MOD_REMOVE_FAILED,
            message: "Close Minecraft and try again.",
          },
        },
      ]);
      expect(h.notices).toEqual([
        expect.objectContaining({ message: "Close Minecraft and try again." }),
      ]);
    });

    describe("PICK_MOD_FOLDER", () => {
      it("does nothing when the dialog is canceled", async () => {
        const { h, storeManagerService } = setup();

        await h.invoke(games, APP_EVENTS.PICK_MOD_FOLDER, {
          game: "playrooms",
        });

        expect(storeManagerService.setModFolder).not.toHaveBeenCalled();
        expect(h.sent()).toEqual([]);
      });

      it("opens Minecraft's on its usual mods folder and saves the pick", async () => {
        const { h, storeManagerService } = setup();
        dialog.showOpenDialog.mockResolvedValue({
          canceled: false,
          filePaths: ["D:\\Prism\\mods"],
        });

        await h.invoke(games, APP_EVENTS.PICK_MOD_FOLDER, {
          game: "minecraft",
        });

        expect(dialog.showOpenDialog.mock.calls[0][1]).toMatchObject({
          title: "Choose Minecraft's mods folder",
          properties: ["openDirectory"],
          defaultPath: "C:\\Users\\me\\.minecraft\\mods",
        });
        expect(storeManagerService.setModFolder).toHaveBeenCalledWith(
          "minecraft",
          "D:\\Prism\\mods",
        );
        expect(h.sent()).toEqual([
          [APP_EVENTS_RESPONSE.MOD_INSTALLS, { success: true, data: statuses }],
          [
            APP_EVENTS_RESPONSE.MOD_RESULT,
            { success: true, game: "minecraft" },
          ],
          [
            "notice",
            expect.objectContaining({
              code: FEEDBACK_CODES.MOD_FOLDER_SET,
              message:
                "Tokio will install the Minecraft mod in D:\\Prism\\mods.",
            }),
          ],
        ]);
      });

      it("refuses a folder without the game's exe", async () => {
        const { h, modInstallService, storeManagerService } = setup();
        modInstallService.picked.mockResolvedValue("");
        dialog.showOpenDialog.mockResolvedValue({
          canceled: false,
          filePaths: ["D:\\Other"],
        });

        await h.invoke(games, APP_EVENTS.PICK_MOD_FOLDER, {
          game: "playrooms",
        });

        expect(storeManagerService.setModFolder).not.toHaveBeenCalled();
        expect(h.replies(APP_EVENTS_RESPONSE.MOD_RESULT)).toEqual([
          {
            success: false,
            game: "playrooms",
            error: {
              code: FEEDBACK_CODES.MOD_FOLDER_FAILED,
              message:
                "That folder doesn't have Playrooms.exe. Choose the one Playrooms is installed in.",
            },
          },
        ]);
        expect(h.notices).toEqual([
          expect.objectContaining({
            code: FEEDBACK_CODES.MOD_FOLDER_FAILED,
          }),
        ]);
      });

      it("reports a pick the store couldn't write", async () => {
        const { h } = setup({ success: true }, false);
        dialog.showOpenDialog.mockResolvedValue({
          canceled: false,
          filePaths: ["D:\\Games\\Playrooms"],
        });

        await h.invoke(games, APP_EVENTS.PICK_MOD_FOLDER, {
          game: "playrooms",
        });

        expect(h.replies(APP_EVENTS_RESPONSE.MOD_INSTALLS)).toHaveLength(1);
        expect(h.replies(APP_EVENTS_RESPONSE.MOD_RESULT)).toEqual([
          expect.objectContaining({
            success: false,
            error: expect.objectContaining({
              code: FEEDBACK_CODES.SETTINGS_SAVE_FAILED,
            }),
          }),
        ]);
        expect(h.notices).toEqual([
          expect.objectContaining({
            code: FEEDBACK_CODES.SETTINGS_SAVE_FAILED,
          }),
        ]);
      });
    });
  });
});
