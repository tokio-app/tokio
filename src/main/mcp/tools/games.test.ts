import {
  GamesOverlaySchema,
  type ModInstallGame,
  type Profile,
} from "@/common/schemas";
import {
  APP_EVENTS,
  APP_EVENTS_RESPONSE,
  type CommandResult,
  type ModInstall,
  type Platform,
  TOKIO_EVENTS,
} from "@/common/types";
import type { ServiceResult } from "@/services/shared";
import { createAction } from "@/common/util";
import games from "@/events/pages/games";
import { gamesSettings, gamesStatus } from "@test/games";
import { createHandler } from "@test/handler";
import { mcpClient } from "@test/mcp";
import { describe, expect, it, vi } from "vitest";

const setup = () => {
  const action = { ...createAction("bedrock"), id: "a1" };
  const runner = { ...createAction("runner"), id: "r1" };
  const saved: Profile["games"] = {
    actions: [action, runner],
    overlay: GamesOverlaySchema.parse({}),
    looks: {},
  };
  const state = {
    file: "main.json",
    games: saved,
    pictures: [
      { name: "Old", file: "old.png" },
      { name: "New", file: "new.png" },
    ],
    status: gamesStatus({ minecraft: { state: "waiting" } }),
  };
  const profile = () => ({
    name: "Main",
    games: state.games,
    emotes: [],
    platforms: ["kick", "twitch"] as Platform[],
  });
  const updateProfileData = vi.fn(async (data: Partial<Profile>) => {
    if (data.games) state.games = data.games;
    return true;
  });
  const test = vi.fn(async (): Promise<ServiceResult<CommandResult[]>> => ({
    success: true,
    data: [{ command: "summon zombie", ok: true, message: "Object spawned" }],
  }));
  const getProfileData = vi.fn(async () => profile());
  const updateGamesSettings = vi.fn(async () => true);
  const sendToClient = vi.fn();
  const modStatus = vi.fn(
    async (game: ModInstallGame): Promise<ModInstall> => ({
      game,
      state: "install",
      folder: "",
      installed: null,
      minecraft: null,
      latest: null,
    }),
  );
  const h = createHandler(
    {
      storeManagerService: {
        getProfileData,
        getProfiles: () => [],
        getActiveProfileFile: () => state.file,
        getSettings: () => ({
          activeProfile: { name: "Main", file: state.file },
          games: gamesSettings({ roblox: true }),
        }),
        updateProfileData,
        updateGamesSettings,
        getMinecraftPictures: () => state.pictures,
        removeFile: async (_library: string, file: string) => {
          state.pictures = state.pictures.filter((p) => p.file !== file);
          return true;
        },
        removeFromGames: async () => true,
      },
      gamesService: {
        setGames: vi.fn(),
        test,
        configure: async () => true,
        status: () => state.status,
        deletePicture: async () => ({ success: true }),
      },
      overlayService: {
        getGifts: async () => [],
        getCustomGifts: async () => [],
      },
      serverService: { sendToClient, hasClient: () => false },
      modInstallService: { status: modStatus },
    },
    { stack: games },
  );
  return {
    h,
    state,
    updateProfileData,
    updateGamesSettings,
    getProfileData,
    test,
    sendToClient,
    modStatus,
  };
};

describe("games MCP tools", () => {
  describe("games_overlay", () => {
    it("saves the look with the actions kept, then sends the profile", async () => {
      const { h, state } = setup();
      const invoke = vi.spyOn(h.handler, "invoke");
      const { call } = await mcpClient(h.handler);

      const res = await call("update_settings", {
        section: "games_overlay",
        changes: { layout: "carousel", columns: 2 },
      });

      expect(res).toMatchObject({ isError: false, text: "Saved." });
      expect(invoke).toHaveBeenCalledExactlyOnceWith(
        APP_EVENTS.UPDATE_GAMES_SETTINGS,
        {
          settings: {
            actions: [
              expect.objectContaining({ id: "a1" }),
              expect.objectContaining({ id: "r1" }),
            ],
            overlay: expect.objectContaining({
              layout: "carousel",
              columns: 2,
            }),
            looks: {},
          },
        },
      );
      expect(state.games.actions).toHaveLength(2);
      expect(h.pushed(APP_EVENTS_RESPONSE.GET_PROFILE)).toHaveLength(1);
      expect(
        (await call("get_settings", { section: "games_overlay" })).value,
      ).toMatchObject({
        values: { layout: "carousel" },
        columnURLs: [
          "http://tokio-app.local:37891/games/minecraft/1/",
          "http://tokio-app.local:37891/games/minecraft/2/",
        ],
      });
    });

    it("refuses an unknown field", async () => {
      const { h, updateProfileData } = setup();
      const { call } = await mcpClient(h.handler);

      const res = await call("update_settings", {
        section: "games_overlay",
        changes: { colour: "#ffffff" },
      });

      expect(res.isError).toBe(true);
      expect(updateProfileData).not.toHaveBeenCalled();
    });
  });

  it("turns Minecraft on through SET_GAMES_SETTINGS", async () => {
    const { h, updateGamesSettings } = setup();
    const { call } = await mcpClient(h.handler);

    const res = await call("update_settings", {
      section: "minecraft",
      changes: { minecraft: { enabled: true } },
    });

    expect(res.value).toEqual({ status: { state: "waiting" } });
    expect(updateGamesSettings).toHaveBeenCalledWith({
      minecraft: { enabled: true },
    });
    expect(h.pushed(APP_EVENTS_RESPONSE.GAMES)).toHaveLength(1);
  });

  it("reports Java Edition's mod with the Minecraft versions it's for", async () => {
    const { h, modStatus } = setup();
    modStatus.mockResolvedValue({
      game: "minecraft",
      state: "update",
      folder: "C:\\mods",
      installed: "0.2.0",
      minecraft: "~26.2",
      latest: {
        game: "minecraft",
        version: "0.3.0",
        url: "https://github.com/tokio-app/game-mods/releases/download/x/y",
        size: 1,
        sha256: "0".repeat(64),
        minecraft: "~26.3",
      },
    });
    const { call } = await mcpClient(h.handler);

    expect(
      (await call("get_settings", { section: "minecraft" })).value,
    ).toMatchObject({
      mod: {
        installed: "0.2.0",
        latest: "0.3.0",
        update_available: true,
        minecraft: "~26.2",
        latest_minecraft: "~26.3",
      },
    });
    expect(modStatus).toHaveBeenCalledWith("minecraft");
  });

  describe("game_action", () => {
    it("creates one for the edition asked", async () => {
      const { h, state } = setup();
      const { call } = await mcpClient(h.handler);

      const res = await call("save_item", {
        kind: "game_action",
        changes: {
          edition: "java",
          steps: [{ type: "morph", mob: "creeper" }],
          overlay: { picture: "frog" },
        },
      });

      expect(res.isError).toBe(false);
      const created = state.games.actions[2];
      expect(res.value).toEqual({
        id: created.id,
        game: "minecraft",
        overlayURL: "http://tokio-app.local:37891/games/minecraft/",
      });
      expect(created).toMatchObject({
        edition: "java",
        steps: [{ type: "morph", mob: "creeper", seconds: null }],
        overlay: { show: true, picture: "frog" },
      });
      expect(h.pushed(APP_EVENTS_RESPONSE.GET_PROFILE)).toHaveLength(1);
    });

    it("merges changes onto the stored one", async () => {
      const { h, state } = setup();
      const { call } = await mcpClient(h.handler);

      await call("save_item", {
        kind: "game_action",
        id: "a1",
        changes: { enabled: false, trigger: { keyword: "boom" } },
      });

      expect(state.games.actions[0]).toEqual(
        expect.objectContaining({
          id: "a1",
          enabled: false,
          trigger: expect.objectContaining({
            type: TOKIO_EVENTS.FOLLOW,
            keyword: "boom",
          }),
          steps: [expect.objectContaining({ type: "spawn", mob: "zombie" })],
        }),
      );
    });

    it.each([
      [{ steps: [{ type: "spawn", mob: "dragonite", amount: 1 }] }, "mob id"],
      [{ steps: [{ type: "morph", mob: "creeper" }] }, "Java Edition only"],
      [
        { edition: "java", steps: [{ type: "morph", mob: "tnt" }] },
        "isn't a living mob",
      ],
      [{ overlay: { image: { name: "X", file: "x.png" } } }, "pictures"],
      [{ overlay: { picture: "hologram" } }, "Invalid"],
      [{ steps: [{ type: "spawn", mob: "zombie", amount: 0 }] }, "Invalid"],
      [{ id: "other" }, "Unknown"],
      // The Games page can't show them
      [{ trigger: { min_coins: 500 } }, "Unknown settings: trigger.min_coins"],
      [
        { trigger: { roles: ["moderator"] } },
        "Unknown settings: trigger.roles",
      ],
    ])("refuses %j", async (changes, message) => {
      const { h, updateProfileData } = setup();
      const { call } = await mcpClient(h.handler);

      const res = await call("save_item", {
        kind: "game_action",
        id: "a1",
        changes,
      });

      expect(res.isError).toBe(true);
      expect(res.text).toContain(message);
      expect(updateProfileData).not.toHaveBeenCalled();
    });

    it("refuses a step's field its type doesn't have, saving nothing", async () => {
      const { h, updateProfileData } = setup();
      const { call } = await mcpClient(h.handler);

      const res = await call("save_item", {
        kind: "game_action",
        id: "a1",
        changes: { steps: [{ type: "spawn", mob: "zombie", count: 5 }] },
      });

      expect(res).toMatchObject({
        isError: true,
        text: "Unknown settings: steps.0.count. Nothing was saved: see describe for the fields.",
      });
      expect(updateProfileData).not.toHaveBeenCalled();
    });

    it("saves nothing when the profile changed meanwhile", async () => {
      const { h, state, updateProfileData, getProfileData } = setup();
      const read = getProfileData.getMockImplementation();
      getProfileData.mockImplementation(async () => {
        state.file = "other.json";
        return read!();
      });
      const { call } = await mcpClient(h.handler);

      const res = await call("save_item", {
        kind: "game_action",
        id: "a1",
        changes: { enabled: false },
      });

      expect(res.isError).toBe(true);
      expect(updateProfileData).not.toHaveBeenCalled();
    });

    it("removes one", async () => {
      const { h, state } = setup();
      const { call } = await mcpClient(h.handler);

      expect(
        (await call("remove", { kind: "game_action", id: "a1" })).text,
      ).toBe("Removed.");
      expect(state.games.actions.map((a) => a.id)).toEqual(["r1"]);
      expect(
        (await call("remove", { kind: "game_action", id: "a1" })).isError,
      ).toBe(true);
    });

    it("tests the stored one, with the game's replies", async () => {
      const { h, test } = setup();
      const { call } = await mcpClient(h.handler);

      const res = await call("test", { kind: "game_action", id: "a1" });

      expect(res.value).toEqual({
        results: [
          { command: "summon zombie", ok: true, gameReply: "Object spawned" },
        ],
      });
      expect(test).toHaveBeenCalledWith({
        edition: "bedrock",
        trigger: TOKIO_EVENTS.FOLLOW,
        // Kick has no follows: Twitch's sample
        platform: "twitch",
        steps: [expect.objectContaining({ type: "spawn", mob: "zombie" })],
      });
      // Private: a Games row testing the action would take it as its own
      expect(h.pushed(APP_EVENTS_RESPONSE.TEST_GAME_ACTION)).toEqual([]);
    });

    it("gives the test's failure", async () => {
      const { h, test } = setup();
      test.mockResolvedValue({ success: false, error: "No game.", data: [] });
      const { call } = await mcpClient(h.handler);

      expect(
        await call("test", { kind: "game_action", id: "a1" }),
      ).toMatchObject({ isError: true, text: "No game." });
    });

    it("lists and reads them", async () => {
      const { h } = setup();
      const { call } = await mcpClient(h.handler);

      // Not r1, the Runner's: Tokio's Roblox games are hidden for now
      expect((await call("list", { kind: "game_action" })).value).toEqual({
        total: 1,
        actions: [
          {
            id: "a1",
            enabled: true,
            edition: "bedrock",
            trigger: TOKIO_EVENTS.FOLLOW,
            does: "Zombie",
            shown: true,
          },
        ],
      });
      expect(
        (await call("get", { kind: "game_action", id: "a1" })).value,
      ).toMatchObject({
        action: { id: "a1" },
        game: "minecraft",
        overlayURL: "http://tokio-app.local:37891/games/minecraft/",
      });
      const { value } = await call("get", { kind: "game_action", id: "a1" });
      // What the Games page shows, so a trigger sent back isn't refused
      expect(value).not.toHaveProperty("action.trigger.min_coins");
      expect(value).not.toHaveProperty("action.trigger.roles");
      expect(value).toHaveProperty("action.trigger.type");
    });
  });

  it("turns Ball Picker on and takes only its own actions", async () => {
    const { h, updateGamesSettings } = setup();
    const { call } = await mcpClient(h.handler);

    await call("update_settings", {
      section: "ballpicker",
      changes: { ballpicker: { enabled: true } },
    });
    expect(updateGamesSettings).toHaveBeenCalledWith({
      ballpicker: { enabled: true },
    });

    const save = (action: string) =>
      call("save_item", {
        kind: "game_action",
        changes: { edition: "ballpicker", steps: [{ type: "mod", action }] },
      });
    expect((await save("tiny_bag")).isError).toBe(false);
    expect((await save("jumpscare")).text).toContain(
      "jumpscare isn't a ballpicker action: use one of rain_balls,",
    );
  });

  it("turns PEAK on and holds a status to a whole bar", async () => {
    const { h, updateGamesSettings } = setup();
    const { call } = await mcpClient(h.handler);

    await call("update_settings", {
      section: "peak",
      changes: { peak: { enabled: true } },
    });
    expect(updateGamesSettings).toHaveBeenCalledWith({
      peak: { enabled: true },
    });

    const save = (step: object) =>
      call("save_item", {
        kind: "game_action",
        changes: { edition: "peak", steps: [{ type: "mod", ...step }] },
      });
    expect((await save({ action: "poison", amount: 100 })).isError).toBe(false);
    expect((await save({ action: "poison", amount: 101 })).isError).toBe(true);
    expect((await save({ action: "rain_balls" })).text).toContain(
      "rain_balls isn't a peak action: use one of trip,",
    );
  });

  it("turns One Million Coins on and takes any number of coins", async () => {
    const { h, updateGamesSettings } = setup();
    const { call } = await mcpClient(h.handler);

    await call("update_settings", {
      section: "onemillioncoins",
      changes: { onemillioncoins: { enabled: true } },
    });
    expect(updateGamesSettings).toHaveBeenCalledWith({
      onemillioncoins: { enabled: true },
    });

    const save = (step: object) =>
      call("save_item", {
        kind: "game_action",
        changes: {
          edition: "onemillioncoins",
          steps: [{ type: "mod", ...step }],
        },
      });
    expect((await save({ action: "coins", amount: 1_000_000 })).isError).toBe(
      false,
    );
    expect((await save({ action: "rain_balls" })).text).toContain(
      "rain_balls isn't a onemillioncoins action: use one of coins,",
    );
  });

  it("turns Shred a Billion on and saves its actions, which take no other game's", async () => {
    const { h, updateGamesSettings } = setup();
    const { call } = await mcpClient(h.handler);

    await call("update_settings", {
      section: "shredabillion",
      changes: { shredabillion: { enabled: true } },
    });
    expect(updateGamesSettings).toHaveBeenCalledWith({
      shredabillion: { enabled: true },
    });

    const save = (step: object) =>
      call("save_item", {
        kind: "game_action",
        changes: {
          edition: "shredabillion",
          steps: [{ type: "mod", ...step }],
        },
      });
    expect((await save({ action: "bills", amount: 1_000_000 })).isError).toBe(
      false,
    );
    expect((await save({ action: "rain_balls" })).text).toContain(
      "rain_balls isn't a shredabillion action: use one of bills,",
    );
  });

  it("turns Quadrillion Carrots on and saves its actions, which take no other game's", async () => {
    const { h, updateGamesSettings } = setup();
    const { call } = await mcpClient(h.handler);

    await call("update_settings", {
      section: "quadrillioncarrots",
      changes: { quadrillioncarrots: { enabled: true } },
    });
    expect(updateGamesSettings).toHaveBeenCalledWith({
      quadrillioncarrots: { enabled: true },
    });

    const save = (step: object) =>
      call("save_item", {
        kind: "game_action",
        changes: {
          edition: "quadrillioncarrots",
          steps: [{ type: "mod", ...step }],
        },
      });
    expect((await save({ action: "carrots", amount: 1_000_000 })).isError).toBe(
      false,
    );
    expect((await save({ action: "bills" })).text).toContain(
      "bills isn't a quadrillioncarrots action: use one of carrots,",
    );
  });

  it("turns Drink the Ocean on and saves its actions, which take no other game's", async () => {
    const { h, updateGamesSettings } = setup();
    const { call } = await mcpClient(h.handler);

    await call("update_settings", {
      section: "drinktheocean",
      changes: { drinktheocean: { enabled: true } },
    });
    expect(updateGamesSettings).toHaveBeenCalledWith({
      drinktheocean: { enabled: true },
    });

    const save = (step: object) =>
      call("save_item", {
        kind: "game_action",
        changes: {
          edition: "drinktheocean",
          steps: [{ type: "mod", ...step }],
        },
      });
    expect((await save({ action: "sea_down", amount: 500 })).isError).toBe(
      false,
    );
    expect((await save({ action: "sea_up", amount: 101 })).text).toContain(
      "sea_up takes at most 100.",
    );
    expect((await save({ action: "carrots" })).text).toContain(
      "carrots isn't a drinktheocean action: use one of treasure,",
    );
  });

  it("turns How to Fish on and saves its actions, which take no other game's", async () => {
    const { h, updateGamesSettings } = setup();
    const { call } = await mcpClient(h.handler);

    await call("update_settings", {
      section: "howtofish",
      changes: { howtofish: { enabled: true } },
    });
    expect(updateGamesSettings).toHaveBeenCalledWith({
      howtofish: { enabled: true },
    });

    const save = (step: object) =>
      call("save_item", {
        kind: "game_action",
        changes: {
          edition: "howtofish",
          steps: [{ type: "mod", ...step }],
        },
      });
    expect((await save({ action: "fish_rain", amount: 500 })).isError).toBe(
      false,
    );
    expect((await save({ action: "boss_heal", amount: 101 })).text).toContain(
      "boss_heal takes at most 100.",
    );
    expect((await save({ action: "kraken" })).text).toContain(
      "kraken isn't a howtofish action: use one of fish_rain,",
    );
  });

  describe("Playrooms", () => {
    // The setup's games with a Playrooms action, p1
    const withPlayrooms = () => {
      const s = setup();
      const night = {
        ...createAction("playrooms"),
        id: "p1",
        steps: [{ type: "mod" as const, action: "sunrise", amount: 1 }],
      };
      s.state.games = {
        ...s.state.games,
        actions: [...s.state.games.actions, night],
      };
      return s;
    };

    it("creates an action with mod steps", async () => {
      const { h, state } = setup();
      const { call } = await mcpClient(h.handler);

      const res = await call("save_item", {
        kind: "game_action",
        changes: {
          edition: "playrooms",
          steps: [
            { type: "mod", action: "rain_balls", amount: 50 },
            { type: "mod", action: "blackout" },
            { type: "mod", action: "add_time", amount: 60 },
            { type: "mod", action: "money_give", amount: 500 },
          ],
        },
      });

      expect(res.isError).toBe(false);
      const created = state.games.actions[2];
      expect(res.value).toEqual({
        id: created.id,
        game: "playrooms",
        overlayURL: "http://tokio-app.local:37891/games/playrooms/",
      });
      expect(created).toMatchObject({
        edition: "playrooms",
        steps: [
          { type: "mod", action: "rain_balls", amount: 50 },
          { type: "mod", action: "blackout", amount: 1 },
          { type: "mod", action: "add_time", amount: 60 },
          { type: "mod", action: "money_give", amount: 500 },
        ],
      });
    });

    it.each([
      [
        "p1",
        { steps: [{ type: "mod", action: "fly" }] },
        "fly isn't a playrooms action: use one of rain_balls,",
      ],
      [
        "p1",
        { steps: [{ type: "mod", action: "sunrise", amount: 5 }] },
        "sunrise takes no amount.",
      ],
      [
        "p1",
        { steps: [{ type: "mod", action: "creature_kill", amount: 2 }] },
        "creature_kill takes no amount.",
      ],
      [
        "p1",
        { steps: [{ type: "mod", action: "robots", amount: 4 }] },
        "robots takes at most 3.",
      ],
      [
        "p1",
        { steps: [{ type: "spawn", mob: "zombie", amount: 1 }] },
        "only mod steps, not spawn",
      ],
      // A Minecraft action changed to Playrooms keeps its zombie
      ["a1", { edition: "playrooms" }, "only mod steps, not spawn"],
      [
        "p1",
        {
          steps: [{ type: "mod", action: "clean_balls", amount: 100_000_001 }],
        },
        "Invalid",
      ],
      [
        undefined,
        { edition: "java", steps: [{ type: "mod", action: "sunrise" }] },
        "not Minecraft",
      ],
    ])("refuses %s %j", async (id, changes, message) => {
      const { h, updateProfileData } = withPlayrooms();
      const { call } = await mcpClient(h.handler);

      const res = await call("save_item", {
        kind: "game_action",
        id,
        changes,
      });

      expect(res.isError).toBe(true);
      expect(res.text).toContain(message);
      expect(updateProfileData).not.toHaveBeenCalled();
    });

    it("lists and reads its actions", async () => {
      const { h } = withPlayrooms();
      const { call } = await mcpClient(h.handler);

      expect((await call("list", { kind: "game_action" })).value).toEqual({
        total: 2,
        actions: [
          expect.objectContaining({ id: "a1" }),
          {
            id: "p1",
            enabled: true,
            edition: "playrooms",
            trigger: TOKIO_EVENTS.FOLLOW,
            does: "Sunrise",
            shown: true,
          },
        ],
      });
      expect(
        (await call("get", { kind: "game_action", id: "p1" })).value,
      ).toMatchObject({
        action: { id: "p1", steps: [{ type: "mod", action: "sunrise" }] },
        game: "playrooms",
        overlayURL: "http://tokio-app.local:37891/games/playrooms/",
      });
    });

    it("tests and removes one", async () => {
      const { h, state, test } = withPlayrooms();
      const { call } = await mcpClient(h.handler);

      expect(
        (await call("test", { kind: "game_action", id: "p1" })).isError,
      ).toBe(false);
      expect(test).toHaveBeenCalledWith(
        expect.objectContaining({
          edition: "playrooms",
          steps: [{ type: "mod", action: "sunrise", amount: 1 }],
        }),
      );
      expect(h.pushed(APP_EVENTS_RESPONSE.TEST_GAME_ACTION)).toEqual([]);
      expect(
        (await call("remove", { kind: "game_action", id: "p1" })).text,
      ).toBe("Removed.");
      expect(state.games.actions.map((a) => a.id)).toEqual(["a1", "r1"]);
    });

    it("turns it on through SET_GAMES_SETTINGS, with its status", async () => {
      const { h, state, updateGamesSettings } = setup();
      state.status = gamesStatus({
        playrooms: { state: "error", error: "Port taken." },
      });
      const { call } = await mcpClient(h.handler);

      expect(
        (await call("get_settings", { section: "playrooms" })).value,
      ).toMatchObject({
        values: { playrooms: { enabled: false } },
        status: { state: "error", error: "Port taken." },
      });
      state.status = gamesStatus({ playrooms: { state: "waiting" } });
      const res = await call("update_settings", {
        section: "playrooms",
        changes: { playrooms: { enabled: true } },
      });

      expect(res.value).toEqual({ status: { state: "waiting" } });
      expect(updateGamesSettings).toHaveBeenCalledWith({
        playrooms: { enabled: true },
      });
      expect(
        (
          await call("update_settings", {
            section: "playrooms",
            changes: { playrooms: { enabled: true, port: 1 } },
          })
        ).isError,
      ).toBe(true);
    });

    it("reports its mod, read only", async () => {
      const { h, modStatus } = setup();
      modStatus.mockResolvedValue({
        game: "playrooms",
        state: "update",
        folder: "D:\\Games\\Playrooms",
        installed: "0.1.0",
        minecraft: null,
        latest: {
          game: "playrooms",
          version: "0.2.0",
          url: "https://github.com/tokio-app/game-mods/releases/download/x/y",
          size: 1,
          sha256: "0".repeat(64),
        },
      });
      const { call } = await mcpClient(h.handler);

      const value = (await call("get_settings", { section: "playrooms" }))
        .value;

      expect(value).toMatchObject({
        mod: {
          installed: "0.1.0",
          other_mod: false,
          latest: "0.2.0",
          update_available: true,
        },
      });
      // Not even where it is
      expect(JSON.stringify(value)).not.toContain("Games");
      expect(
        (
          await call("update_settings", {
            section: "playrooms",
            changes: { mod: { installed: "0.2.0" } },
          })
        ).isError,
      ).toBe(true);
    });

    it("saves its overlay's look in looks", async () => {
      const { h, state } = setup();
      const { call } = await mcpClient(h.handler);

      const res = await call("update_settings", {
        section: "playrooms_overlay",
        changes: { columns: 2 },
      });

      expect(res).toMatchObject({ isError: false, text: "Saved." });
      expect(state.games.looks.playrooms?.columns).toBe(2);
      expect(state.games.overlay.columns).toBe(1);
      expect(
        (await call("get_settings", { section: "playrooms_overlay" })).value,
      ).toMatchObject({
        values: { columns: 2 },
        overlayURL: "http://tokio-app.local:37891/games/playrooms/",
        columnURLs: [
          "http://tokio-app.local:37891/games/playrooms/1/",
          "http://tokio-app.local:37891/games/playrooms/2/",
        ],
      });
    });
  });

  // shortcut: Tokio's Roblox games are hidden for now (the user's call)
  describe("Roblox", () => {
    it("offers none of Tokio's Roblox games, their looks or the pairing", async () => {
      const { h, state } = setup();
      state.status = gamesStatus({
        roblox: {
          state: "connected",
          paired: { name: "Ana" },
          place: "runner",
        },
      });
      const { client, call } = await mcpClient(h.handler);

      const { tools } = await client.listTools();
      expect(JSON.stringify(tools)).not.toMatch(/roblox|runner/i);
      for (const section of ["roblox", "runner_overlay"]) {
        expect((await call("get_settings", { section })).isError).toBe(true);
      }
      const { value } = await call("describe", { name: "game_action" });
      expect(JSON.stringify(value)).not.toMatch(/roblox|runner/i);
      // Minecraft's steps only
      expect(JSON.stringify(value)).not.toMatch(
        /"(explosion|effect|reset|message)"/,
      );
      expect(
        (await call("set_key", { service: "roblox", key: "t0ken" })).isError,
      ).toBe(true);
    });

    it("hides the Runner's actions", async () => {
      const { h } = setup();
      const { call } = await mcpClient(h.handler);

      for (const verb of ["get", "remove", "test"]) {
        expect(
          await call(verb, { kind: "game_action", id: "r1" }),
        ).toMatchObject({
          isError: true,
          text: "There's no game action r1: list game_action gives the ids.",
        });
      }
      expect(
        (await call("test", { kind: "games_overlay_row", id: "r1" })).isError,
      ).toBe(true);
    });

    it.each([
      [undefined, { edition: "runner" }],
      ["a1", { edition: "runner" }],
      ["a1", { steps: [{ type: "launch", height: 50 }] }],
      ["r1", { enabled: false }],
    ])("refuses a Roblox game's action or step: %s %j", async (id, changes) => {
      const { h, updateProfileData } = setup();
      const { call } = await mcpClient(h.handler);

      const res = await call("save_item", {
        kind: "game_action",
        id,
        changes,
      });

      expect(res.isError).toBe(true);
      expect(res.text).not.toMatch(/roblox/i);
      expect(updateProfileData).not.toHaveBeenCalled();
    });
  });

  it("lights a row on the games overlay", async () => {
    const { h, sendToClient } = setup();
    const { call } = await mcpClient(h.handler);

    expect(
      (await call("test", { kind: "games_overlay_row", id: "a1" })).value,
    ).toEqual({ reachedStream: false });
    expect(sendToClient).toHaveBeenCalledWith("games", {
      type: "tokio:games:run",
      data: { id: "a1" },
    });
  });

  describe("minecraft_pictures", () => {
    it("lists the newest first", async () => {
      const { h } = setup();
      const { call } = await mcpClient(h.handler);

      expect(
        (await call("list", { kind: "minecraft_pictures" })).value,
      ).toEqual({
        total: 2,
        pictures: [
          { id: "new.png", name: "New", file: "new.png" },
          { id: "old.png", name: "Old", file: "old.png" },
        ],
      });
    });

    it("removes one through its handler", async () => {
      const { h, state } = setup();
      const { call } = await mcpClient(h.handler);

      const res = await call("remove", {
        kind: "minecraft_pictures",
        id: "old.png",
      });

      expect(res.text).toBe("Removed.");
      expect(state.pictures).toEqual([{ name: "New", file: "new.png" }]);
      expect(h.pushed(APP_EVENTS_RESPONSE.MINECRAFT_PICTURE_REMOVED)).toEqual([
        { file: "old.png" },
      ]);
      expect(
        (await call("remove", { kind: "minecraft_pictures", id: "x.png" }))
          .isError,
      ).toBe(true);
    });
  });
});
