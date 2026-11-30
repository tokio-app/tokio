import { GamesOverlaySchema, type Profile } from "@/common/schemas";
import {
  APP_EVENTS,
  APP_EVENTS_RESPONSE,
  type CommandResult,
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
        removeMinecraftPicture: async (file: string) => {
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
        unpairRoblox: async () => ({ ok: true, saved: true }),
      },
      overlayService: {
        getGifts: async () => [],
        getCustomGifts: async () => [],
      },
      serverService: { sendToClient },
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

  describe("game_action", () => {
    it("creates one for the edition asked", async () => {
      const { h, state } = setup();
      const { call } = await mcpClient(h.handler);

      const res = await call("save_item", {
        kind: "game_action",
        changes: {
          edition: "java",
          steps: [{ type: "morph", mob: "creeper" }],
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

      expect((await call("list", { kind: "game_action" })).value).toEqual({
        total: 2,
        actions: [
          {
            id: "a1",
            enabled: true,
            edition: "bedrock",
            trigger: TOKIO_EVENTS.FOLLOW,
            does: "Zombie",
            shown: true,
          },
          {
            id: "r1",
            enabled: true,
            edition: "runner",
            trigger: TOKIO_EVENTS.FOLLOW,
            does: "message",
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

  describe("Roblox", () => {
    const paired = gamesStatus({
      roblox: {
        state: "connected",
        paired: { name: "Ana" },
        place: "runner",
        games: {
          runner: {
            models: ["Wall"],
            tools: ["Boost"],
            events: [{ id: "wall", label: { en: "Wall", es: "Muro" } }],
          },
        },
      },
    });

    it("reads the switch, the status and the places, never the token", async () => {
      const { h, state } = setup();
      state.status = paired;
      const { call } = await mcpClient(h.handler);

      expect((await call("get_settings", { section: "roblox" })).value).toEqual(
        {
          values: { roblox: { enabled: true } },
          status: { state: "connected", paired: "Ana", game: "runner" },
          places: {
            runner: {
              models: ["Wall"],
              tools: ["Boost"],
              // A list that doesn't say takes the text, as the page assumes
              events: [
                { id: "wall", label: { en: "Wall", es: "Muro" }, text: true },
              ],
            },
          },
        },
      );
    });

    it("turns Roblox off through SET_GAMES_SETTINGS, sending only Roblox's", async () => {
      const { h, updateGamesSettings } = setup();
      const { call } = await mcpClient(h.handler);

      const res = await call("update_settings", {
        section: "roblox",
        changes: { roblox: { enabled: false } },
      });

      expect(res.value).toEqual({ status: { state: "off" } });
      expect(updateGamesSettings).toHaveBeenCalledExactlyOnceWith({
        roblox: { enabled: false },
      });
      expect(h.pushed(APP_EVENTS_RESPONSE.GAMES)).toHaveLength(1);
    });

    it.each([
      [{ roblox: { enabled: true, key: "t0ken" } }, "roblox.key"],
      [{ roblox: { code: "ABC123" } }, "roblox.code"],
      [{ minecraft: { enabled: true } }, "minecraft"],
    ])("refuses %j in the roblox section", async (changes, key) => {
      const { h, updateGamesSettings } = setup();
      const { call } = await mcpClient(h.handler);

      const res = await call("update_settings", { section: "roblox", changes });

      expect(res).toMatchObject({ isError: true });
      expect(res.text).toContain(`Unknown settings: ${key}`);
      expect(updateGamesSettings).not.toHaveBeenCalled();
    });

    it("saves a Roblox game's look in games.looks, Minecraft's kept", async () => {
      const { h, state } = setup();
      const { call } = await mcpClient(h.handler);

      const res = await call("update_settings", {
        section: "runner_overlay",
        changes: { columns: 2, text_color: "#112233" },
      });

      expect(res).toMatchObject({ isError: false, text: "Saved." });
      expect(state.games.overlay).toEqual(GamesOverlaySchema.parse({}));
      expect(state.games.looks.runner).toMatchObject({
        columns: 2,
        text_color: "#112233",
      });
      expect(state.games.actions).toHaveLength(2);
      expect(
        (await call("get_settings", { section: "runner_overlay" })).value,
      ).toMatchObject({
        values: { columns: 2 },
        overlayURL: "http://tokio-app.local:37891/games/runner/",
        columnURLs: [
          "http://tokio-app.local:37891/games/runner/1/",
          "http://tokio-app.local:37891/games/runner/2/",
        ],
      });
      // Minecraft's look stays its own
      expect(
        (await call("get_settings", { section: "games_overlay" })).value,
      ).toMatchObject({
        values: { columns: 1 },
        overlayURL: "http://tokio-app.local:37891/games/minecraft/",
        columnURLs: [],
      });
    });

    it("creates a Roblox action from its game's defaults", async () => {
      const { h, state } = setup();
      const { call } = await mcpClient(h.handler);

      const res = await call("save_item", {
        kind: "game_action",
        changes: { edition: "runner" },
      });

      const created = state.games.actions[2];
      expect(res.value).toEqual({
        id: created.id,
        game: "runner",
        overlayURL: "http://tokio-app.local:37891/games/runner/",
      });
      expect(created).toMatchObject({
        edition: "runner",
        steps: [{ type: "message", text: "" }],
      });

      await call("save_item", {
        kind: "game_action",
        id: created.id,
        changes: {
          steps: [
            { type: "give", item: "Boost", amount: 10 },
            { type: "launch", height: 80 },
            { type: "event", event: "wall", text: "{nickname}" },
          ],
        },
      });
      expect(state.games.actions[2].steps).toEqual([
        {
          type: "give",
          item: "Boost",
          amount: 10,
          enchanted: false,
          replace: false,
        },
        { type: "launch", height: 80 },
        { type: "event", event: "wall", text: "{nickname}" },
      ]);
    });

    it.each([
      ["r1", { steps: [{ type: "hazard", hazard: "tnt" }] }, "Minecraft's"],
      ["r1", { steps: [{ type: "command", command: "/kill" }] }, "Minecraft's"],
      [
        "r1",
        { steps: [{ type: "give", item: "Boost", amount: 11 }] },
        "at most 10",
      ],
      ["r1", { edition: "bedrock" }, "can't move to minecraft"],
      ["a1", { edition: "runner" }, "can't move to runner"],
      ["a1", { steps: [{ type: "launch", height: 50 }] }, "Roblox game's"],
      ["r1", { steps: [{ type: "launch", height: 500 }] }, "Invalid"],
      ["r1", { steps: [{ type: "effect", effect: "fly" }] }, "Invalid"],
    ])("refuses on %s %j", async (id, changes, message) => {
      const { h, updateProfileData } = setup();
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

    it("puts a picture from the library on a Roblox action", async () => {
      const { h, state } = setup();
      const { call } = await mcpClient(h.handler);

      const res = await call("save_item", {
        kind: "game_action",
        id: "r1",
        changes: { overlay: { image: { name: "New", file: "new.png" } } },
      });

      expect(res.isError).toBeFalsy();
      expect(
        state.games.actions.find((a) => a.id === "r1")?.overlay.image,
      ).toEqual({ name: "New", file: "new.png" });
    });

    it("reads a Roblox action with its game's overlay", async () => {
      const { h } = setup();
      const { call } = await mcpClient(h.handler);

      expect(
        (await call("get", { kind: "game_action", id: "r1" })).value,
      ).toMatchObject({
        action: { id: "r1", edition: "runner" },
        game: "runner",
        overlayURL: "http://tokio-app.local:37891/games/runner/",
      });
    });

    it("tests a Roblox action privately", async () => {
      const { h, test } = setup();
      const invoke = vi.spyOn(h.handler, "invoke");
      const { call } = await mcpClient(h.handler);

      expect(
        (await call("test", { kind: "game_action", id: "r1" })).isError,
      ).toBe(false);
      expect(invoke).toHaveBeenCalledWith(
        APP_EVENTS.TEST_GAME_ACTION,
        expect.objectContaining({ id: "r1", edition: "runner", request: 0 }),
      );
      expect(test).toHaveBeenCalledWith(
        expect.objectContaining({ edition: "runner" }),
      );
      expect(h.pushed(APP_EVENTS_RESPONSE.TEST_GAME_ACTION)).toEqual([]);
    });

    it("unpairs through UNPAIR_ROBLOX, only when paired", async () => {
      const { h, state } = setup();
      const invoke = vi.spyOn(h.handler, "invoke");
      const { call } = await mcpClient(h.handler);

      expect(await call("unpair_roblox")).toMatchObject({
        isError: true,
        text: "Tokio isn't paired with a Roblox player.",
      });
      expect(invoke).not.toHaveBeenCalled();

      state.status = paired;
      const res = await call("unpair_roblox");

      expect(res.isError).toBe(false);
      expect(invoke).toHaveBeenCalledExactlyOnceWith(
        APP_EVENTS.UNPAIR_ROBLOX,
        undefined,
      );
    });

    it("never offers pairing, nor the relay's token to set_key", async () => {
      const { h } = setup();
      const { client, call } = await mcpClient(h.handler);

      const { tools } = await client.listTools();
      expect(
        tools.map((t) => t.name).filter((name) => /pair/i.test(name)),
      ).toEqual(["unpair_roblox"]);
      expect(
        (await call("set_key", { service: "roblox", key: "t0ken" })).isError,
      ).toBe(true);
    });
  });

  it("lights a row on the games overlay", async () => {
    const { h, sendToClient } = setup();
    const { call } = await mcpClient(h.handler);

    expect(
      (await call("test", { kind: "games_overlay_row", id: "a1" })).isError,
    ).toBe(false);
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
