import {
  CatalogOverlay,
  GOAL_TRIGGER,
  mergeOverlayConfig,
  OverlayConfig,
  StudioElementSchema,
  StudioOverlay,
  StudioOverlaySchema,
  TestOverlay,
} from "@/common/schemas";
import {
  APP_EVENTS,
  APP_EVENTS_RESPONSE,
  OverlayApp,
  type Platform,
  TOKIO_EVENTS,
} from "@/common/types";
import {
  createAlert,
  defaultProfile,
  otherView,
  settleViews,
  studioElements,
} from "@/common/util";
import overlays from "@/events/pages/overlays";
import studio from "@/events/pages/studio";
import tools from "@/events/pages/tools";
import { createHandler } from "@test/handler";
import { mcpClient } from "@test/mcp";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

const app = (overrides: Partial<OverlayApp> = {}): OverlayApp => ({
  id: "gift-jar",
  name: "Gift Jar",
  version: "1.0.0",
  config: true,
  external: false,
  path: "overlays/gift-jar/index.html",
  ...overrides,
});

const entry = (overrides: Partial<CatalogOverlay> = {}): CatalogOverlay => ({
  id: "gift-jar",
  name: "Gift Jar",
  version: "1.1.0",
  description: "Fills a jar with the gifts of the LIVE.",
  config: true,
  url: "https://github.com/tokio-app/overlays/releases/download/v1/gift-jar.zip",
  size: 1024,
  sha256: "a".repeat(64),
  preview: null,
  ...overrides,
});

const config = (): OverlayConfig => ({
  sections: [{ id: "main", name: "Main", translations: { es: "Principal" } }],
  fields: [
    {
      id: "title",
      name: "Title",
      section: "main",
      type: "input",
      attributes: { mode: "text", value: "Gifts", default: "Gifts" },
    },
    {
      id: "speed",
      name: "Speed",
      section: "main",
      type: "slider",
      attributes: { value: 5, default: 5, min: 1, max: 10 },
    },
  ],
});

describe("overlays MCP tools", () => {
  describe("overlays", () => {
    const setup = () => {
      const served = [
        app({ platforms: "any" }),
        app({
          id: "chat",
          name: "Chat",
          external: true,
          platforms: ["tiktok", "youtube"],
        }),
      ];
      const getTestPayloads = vi.fn(() => [
        { type: TOKIO_EVENTS.FOLLOW } as const,
        { type: TOKIO_EVENTS.SHARE } as const,
      ]);
      const sendToClient = vi.fn(() => true);
      const remove = vi.fn(async () => ({ success: true, saved: true }));
      const h = createHandler(
        {
          overlayService: {
            getOverlays: () => served,
            getTestPayloads,
            remove,
          },
          serverService: { sendToClient },
          storeManagerService: {
            getSettings: () => ({ overlays: served }),
            getStudio: () => [],
            getProfileData: async () => ({ platforms: ["youtube"] }),
          },
        },
        { stack: overlays },
      );
      return { h, getTestPayloads, sendToClient, remove };
    };

    it("lists them with their OBS links", async () => {
      const { h } = setup();
      const { call } = await mcpClient(h.handler);

      expect(
        (await call("list", { kind: "overlays", query: "chat" })).value,
      ).toEqual({
        total: 1,
        overlays: [
          {
            id: "chat",
            name: "Chat",
            version: "1.0.0",
            official: false,
            hasSettings: true,
            platforms: ["tiktok", "youtube"],
            url: "http://tokio-app.local:37891/chat/",
          },
        ],
      });
      // "any" and a missing list are every platform
      expect(
        (await call("list", { kind: "overlays", query: "gift" })).value,
      ).toMatchObject({ overlays: [{ id: "gift-jar", platforms: null }] });
    });

    it("removes one through REMOVE_OVERLAY", async () => {
      const { h, remove } = setup();
      const { call } = await mcpClient(h.handler);

      expect(
        (await call("remove", { kind: "overlays", id: "chat" })).text,
      ).toBe("Removed.");
      expect(remove).toHaveBeenCalledExactlyOnceWith("chat");
      expect(h.pushed(APP_EVENTS_RESPONSE.GET_OVERLAYS)).toHaveLength(1);
    });

    it("refuses an id that isn't installed, without a notice", async () => {
      const { h, remove } = setup();
      const { call } = await mcpClient(h.handler);

      const res = await call("remove", { kind: "overlays", id: "nope" });

      expect(res.isError).toBe(true);
      expect(remove).not.toHaveBeenCalled();
      expect(h.notices).toEqual([]);
    });

    it("sends a served overlay its test events", async () => {
      const { h, getTestPayloads, sendToClient } = setup();
      const { call } = await mcpClient(h.handler);

      expect(
        (await call("test", { kind: "overlays", id: "gift-jar" })).value,
      ).toEqual({ events: 2, reachedStream: true });
      expect(sendToClient).toHaveBeenCalledTimes(2);
      expect(sendToClient).toHaveBeenCalledWith("gift-jar", {
        type: TOKIO_EVENTS.SHARE,
      });
      // The profile's platforms' events
      expect(getTestPayloads).toHaveBeenCalledWith("gift-jar", ["youtube"]);
    });

    it("keeps no test LIVE for an id that isn't served", async () => {
      const { h, getTestPayloads } = setup();
      const { call } = await mcpClient(h.handler);

      expect((await call("test", { kind: "overlays", id: "x" })).isError).toBe(
        true,
      );
      expect(getTestPayloads).not.toHaveBeenCalled();
    });
  });

  describe("overlay settings", () => {
    // A save as OverlayService makes it: merged onto what's on disk
    const setup = () => {
      let saved = config();
      const saveConfig = vi.fn(async (_id: string, next: OverlayConfig) => {
        saved = mergeOverlayConfig(saved, next);
        return { success: true, data: {} };
      });
      const h = createHandler(
        {
          overlayService: {
            getConfig: async (id: string) =>
              id === "gift-jar"
                ? { success: true, data: structuredClone(saved) }
                : { success: false },
            getGifts: async () => [],
            saveConfig,
          },
          serverService: { sendToClient: vi.fn(() => true) },
        },
        { stack: overlays },
      );
      return { h, saveConfig };
    };

    it("reads them", async () => {
      const { h } = setup();
      const { call } = await mcpClient(h.handler);

      const { value } = await call("get", {
        kind: "overlay_settings",
        id: "gift-jar",
      });

      expect(value).toMatchObject({
        id: "gift-jar",
        settings: { fields: [{ id: "title" }, { id: "speed" }] },
      });
    });

    it("saves by field id and reports the values that didn't fit", async () => {
      const { h, saveConfig } = setup();
      const { call } = await mcpClient(h.handler);

      const res = await call("save_overlay_settings", {
        id: "gift-jar",
        values: { title: "Roses", speed: 99 },
      });

      expect(res.value).toEqual({ saved: ["title"], dropped: ["speed"] });
      expect(saveConfig).toHaveBeenCalledOnce();
      expect(h.pushed(APP_EVENTS_RESPONSE.SAVE_OVERLAY_CONFIG)).toEqual([
        expect.objectContaining({ success: true, id: "gift-jar" }),
      ]);
    });

    it("refuses an unknown field", async () => {
      const { h, saveConfig } = setup();
      const { call } = await mcpClient(h.handler);

      const res = await call("save_overlay_settings", {
        id: "gift-jar",
        values: { titel: "Roses" },
      });

      expect(res.isError).toBe(true);
      expect(res.text).toContain("titel");
      expect(saveConfig).not.toHaveBeenCalled();
    });

    it("refuses a value the schema refuses", async () => {
      const { h, saveConfig } = setup();
      const { call } = await mcpClient(h.handler);

      const res = await call("save_overlay_settings", {
        id: "gift-jar",
        values: { speed: "fast" },
      });

      expect(res.isError).toBe(true);
      expect(saveConfig).not.toHaveBeenCalled();
    });
  });

  describe("official overlays", () => {
    const setup = (catalog: CatalogOverlay[], installed: OverlayApp[]) => {
      const installFromCatalog = vi.fn(async () => ({
        success: true,
        saved: true,
      }));
      const h = createHandler(
        {
          overlayService: {
            getCatalog: async () => ({ success: true, data: catalog }),
            getOverlays: () => installed,
            getGifts: async () => [],
            installFromCatalog,
          },
          storeManagerService: {
            getSettings: () => ({ overlays: installed }),
            getStudio: () => [],
          },
        },
        { stack: overlays },
      );
      return { h, installFromCatalog };
    };

    it("lists the catalog with each one's state and platforms", async () => {
      const { h } = setup(
        [
          entry({ platforms: ["tiktok"] }),
          entry({ id: "chat", name: "Chat", version: "2.0.0" }),
        ],
        [app({ id: "chat", version: "1.4.0" })],
      );
      const { call } = await mcpClient(h.handler);

      const { value } = await call("list", { kind: "official_overlays" });

      expect(value).toMatchObject({
        total: 2,
        overlays: [
          {
            id: "gift-jar",
            platforms: ["tiktok"],
            state: "install",
            installedVersion: null,
          },
          // Every platform
          {
            id: "chat",
            platforms: null,
            state: "breaking",
            installedVersion: "1.4.0",
          },
        ],
      });
    });

    it("installs one through INSTALL_OVERLAY", async () => {
      const { h, installFromCatalog } = setup([entry()], []);
      const { call } = await mcpClient(h.handler);

      const res = await call("install_overlay", { id: "gift-jar" });

      expect(res.value).toEqual({
        id: "gift-jar",
        version: "1.1.0",
        url: "http://tokio-app.local:37891/gift-jar/",
        state: "installed",
      });
      // With the entry it judged
      expect(installFromCatalog).toHaveBeenCalledExactlyOnceWith(
        "gift-jar",
        entry(),
      );
      expect(h.pushed(APP_EVENTS_RESPONSE.INSTALL_OVERLAY)).toEqual([
        { success: true, id: "gift-jar" },
      ]);
    });

    it("refuses a breaking update until it's confirmed", async () => {
      const { h, installFromCatalog } = setup(
        [entry({ version: "2.0.0" })],
        [app()],
      );
      const { call } = await mcpClient(h.handler);

      const refused = await call("install_overlay", { id: "gift-jar" });
      expect(refused.isError).toBe(true);
      expect(installFromCatalog).not.toHaveBeenCalled();

      const res = await call("install_overlay", {
        id: "gift-jar",
        confirmBreaking: true,
      });
      expect(res.value).toMatchObject({ state: "updated" });
      expect(installFromCatalog).toHaveBeenCalledOnce();
    });

    it("installs only what the catalog has", async () => {
      const { h, installFromCatalog } = setup([entry()], []);
      const { call } = await mcpClient(h.handler);

      expect((await call("install_overlay", { id: "evil" })).isError).toBe(
        true,
      );
      expect(installFromCatalog).not.toHaveBeenCalled();
    });
  });

  describe("studio overlays", () => {
    const ID = "6f1d2c1e-4b5a-4c3d-9e8f-0a1b2c3d4e5f";
    const setup = () => {
      const held: StudioOverlay[] = [
        StudioOverlaySchema.parse({ id: ID, name: "Overlay 1" }),
      ];
      const store = {
        getStudio: () => held,
        getSounds: () => [
          { name: "Boom", file: "boom.mp3" },
          { name: "Tada", file: "tada.mp3" },
        ],
        getMedia: () => [
          { name: "Cat", file: "cat.png" },
          { name: "Clip", file: "clip.mp4" },
        ],
        getLiveStats: () => ({ likes: 0, viewers: 0, views: 0 }),
        getProfiles: () => [{ name: "Main", file: "main.json" }],
        getActiveProfileFile: () => "main.json",
        getSettings: () => ({ server: { enabled: true } }),
        getProfileData: async (): Promise<{ platforms: Platform[] } | null> =>
          null,
        addStudioOverlay: vi.fn(async (id: string, name: string) => {
          held.push(StudioOverlaySchema.parse({ id, name }));
          return true;
        }),
        saveStudioOverlay: vi.fn(async (overlay: unknown) => {
          const saved = StudioOverlaySchema.parse(overlay);
          held.splice(
            held.findIndex((o) => o.id === saved.id),
            1,
            saved,
          );
          return true;
        }),
        removeStudioOverlay: vi.fn(async (id: string) => {
          held.splice(
            held.findIndex((o) => o.id === id),
            1,
          );
          return true;
        }),
      };
      const studioTest = vi.fn();
      const hasClient = vi.fn((_id: string) => true);
      const h = createHandler(
        {
          storeManagerService: store,
          overlayService: {
            getGifts: async () => [],
            getCustomGifts: async () => [],
            getOverlays: () => [
              { id: "mine", size: { width: 500, height: 100 } },
            ],
          },
          liveService: {
            getNumbers: () => ({
              startedAt: null,
              totals: { followers: 0, shares: 0, gifts: 0, coins: 0 },
            }),
          },
          studioService: {
            kept: () => null,
            forget: vi.fn(),
            renameCounters: vi.fn(),
            test: studioTest,
          },
          serverService: {
            sendToClient: vi.fn(() => true),
            hasClient,
            running: true,
            cameraKey: "k",
          },
        },
        { stack: studio },
      );
      return { h, held, store, studioTest, hasClient };
    };

    const text = {
      kind: "text",
      id: "t1",
      x: 0,
      y: 0,
      width: 400,
      height: 100,
      text: "{likes} likes",
    };

    it("explains {giftsubs} and points to the alert kind's minimums", async () => {
      const { h } = setup();
      const { call } = await mcpClient(h.handler);

      const { value } = await call("describe", { name: "studio_overlay" });

      for (const text of ["{giftsubs}", "min_coins", "Kicks"]) {
        expect(value).toMatchObject({
          kind: { notes: expect.stringContaining(text) },
        });
      }
    });

    it("creates one with ADD_STUDIO_OVERLAY, then saves the rest", async () => {
      const { h, held, store } = setup();
      const invoke = vi.spyOn(h.handler, "invoke");
      const { call } = await mcpClient(h.handler);

      const res = await call("save_item", {
        kind: "studio_overlay",
        changes: { size: "landscape", items: [text] },
      });

      expect(res.isError).toBe(false);
      const created = held[1];
      expect(res.value).toEqual({
        id: created.id,
        name: "Overlay 2",
        url: `http://tokio-app.local:37891/studio/${created.id}/`,
      });
      expect(created).toMatchObject({ size: "landscape", items: [text] });
      expect(invoke.mock.calls.map(([event]) => event)).toEqual([
        APP_EVENTS.ADD_STUDIO_OVERLAY,
        APP_EVENTS.SAVE_STUDIO_OVERLAY,
      ]);
      expect(store.addStudioOverlay).toHaveBeenCalledOnce();
    });

    it("merges changes onto a stored one", async () => {
      const { h, held } = setup();
      const { call } = await mcpClient(h.handler);

      await call("save_item", {
        kind: "studio_overlay",
        id: ID,
        changes: { name: "Goals" },
      });

      expect(held[0]).toMatchObject({
        id: ID,
        name: "Goals",
        size: "portrait",
      });
    });

    it("takes a gifters list's platform", async () => {
      const { h, held } = setup();
      const { call } = await mcpClient(h.handler);
      const list = {
        kind: "list",
        id: "l1",
        x: 0,
        y: 0,
        width: 400,
        height: 400,
        platform: "kick",
      };

      const res = await call("save_item", {
        kind: "studio_overlay",
        id: ID,
        changes: { items: [list] },
      });

      expect(res.isError).toBe(false);
      expect(held[0].items[0]).toMatchObject({
        kind: "list",
        source: "gifters",
        platform: "kick",
      });
    });

    it("takes an element's and a group's queue length, and says what it does", async () => {
      const { h, held, store } = setup();
      const { call } = await mcpClient(h.handler);
      const event = { when: "event", queue_length: 3 };

      const res = await call("save_item", {
        kind: "studio_overlay",
        id: ID,
        changes: {
          items: [
            {
              kind: "group",
              id: "g",
              ...event,
              elements: [{ ...text, ...event }],
            },
          ],
        },
      });

      expect(res.isError).toBe(false);
      expect(held[0].items[0]).toMatchObject({
        queue_length: 3,
        elements: [{ queue_length: 3 }],
      });
      const { value } = await call("describe", { name: "studio_overlay" });
      expect(value).toMatchObject({
        kind: { notes: expect.stringContaining("queue_length") },
      });

      store.saveStudioOverlay.mockClear();
      const past = await call("save_item", {
        kind: "studio_overlay",
        id: ID,
        changes: { items: [{ ...text, queue_length: 101 }] },
      });
      expect(past.isError).toBe(true);
      expect(past.text).toContain("items[0].queue_length");
      expect(store.saveStudioOverlay).not.toHaveBeenCalled();
    });

    it("refuses an unknown field inside an element", async () => {
      const { h, store } = setup();
      const { call } = await mcpClient(h.handler);

      const res = await call("save_item", {
        kind: "studio_overlay",
        id: ID,
        changes: {
          items: [
            { kind: "group", id: "g", elements: [{ ...text, colour: "#fff" }] },
          ],
        },
      });

      expect(res.isError).toBe(true);
      expect(res.text).toContain("items.0.elements.0.colour");
      expect(store.saveStudioOverlay).not.toHaveBeenCalled();
    });

    it("refuses an unknown field inside also_triggers and counters", async () => {
      const { h, store } = setup();
      const { call } = await mcpClient(h.handler);
      const share = { type: "tokio:event:share", gifts: [] };

      const res = await call("save_item", {
        kind: "studio_overlay",
        id: ID,
        changes: {
          counters: [
            { name: "shares_now", trigger: share },
            { name: "x", trigger: share, every: 2 },
          ],
          items: [
            {
              kind: "group",
              id: "g",
              also_triggers: [{ ...share, delay: 1 }],
              elements: [
                {
                  ...text,
                  also_triggers: [
                    share,
                    { type: "tokio:studio:goal", number: "likes", goals: 5 },
                  ],
                },
              ],
            },
          ],
        },
      });

      expect(res.isError).toBe(true);
      expect(res.text).toContain(
        "counters.1.every, items.0.also_triggers.0.delay, items.0.elements.0.also_triggers.1.goals",
      );
      expect(store.saveStudioOverlay).not.toHaveBeenCalled();
    });

    it("refuses the filters the editor has no field for, keeping a reaction's minimum", async () => {
      const { h, held, store } = setup();
      const { call } = await mcpClient(h.handler);
      const gift = { type: "tokio:event:gift", gifts: [] };

      const res = await call("save_item", {
        kind: "studio_overlay",
        id: ID,
        changes: {
          counters: [{ name: "big", trigger: { ...gift, min_coins: 100 } }],
          items: [
            {
              kind: "group",
              id: "g",
              also_triggers: [{ ...gift, roles: ["moderator"] }],
              elements: [{ ...text, trigger: { ...gift, roles: ["vip"] } }],
            },
          ],
        },
      });

      expect(res.isError).toBe(true);
      for (const path of [
        "items.0.also_triggers.0.roles",
        "items.0.elements.0.trigger.roles",
        "counters.0.trigger.min_coins",
      ]) {
        expect(res.text).toContain(path);
      }
      expect(store.saveStudioOverlay).not.toHaveBeenCalled();

      const kept = await call("save_item", {
        kind: "studio_overlay",
        id: ID,
        changes: {
          counters: [{ name: "big", trigger: { ...gift, roles: [] } }],
          items: [{ ...text, trigger: { ...gift, min_coins: 100 } }],
        },
      });
      expect(kept.isError).toBe(false);
      expect(held[0].items[0]).toMatchObject({ trigger: { min_coins: 100 } });
    });

    it("refuses a counter with no name, a taken one or a repeated one", async () => {
      const { h, held, store } = setup();
      const { call } = await mcpClient(h.handler);
      const save = (...names: string[]) =>
        call("save_item", {
          kind: "studio_overlay",
          id: ID,
          changes: {
            counters: names.map((name) => ({
              name,
              trigger: { type: "tokio:event:gift", gifts: [] },
            })),
          },
        });

      for (const [names, text] of [
        [["roses", ""], "counters.1 needs a name. Nothing was saved."],
        [["likes"], "counters.0: {likes} is a LIVE number"],
        [["kicks"], "counters.0: {kicks} is a LIVE number"],
        [["username"], "counters.0: {username} is a LIVE number"],
        [["roses", "roses"], "counters.1: another counter is roses."],
      ] as const) {
        const res = await save(...names);
        expect(res.isError).toBe(true);
        expect(res.text).toContain(text);
      }
      expect(store.saveStudioOverlay).not.toHaveBeenCalled();

      expect((await save("roses", "lions")).isError).toBe(false);
      expect(held[0].counters.map((c) => c.name)).toEqual(["roses", "lions"]);
    });

    it("adds nothing when the new overlay doesn't parse", async () => {
      const { h, store } = setup();
      const { call } = await mcpClient(h.handler);

      const res = await call("save_item", {
        kind: "studio_overlay",
        changes: { size: "square" },
      });

      expect(res.isError).toBe(true);
      expect(store.addStudioOverlay).not.toHaveBeenCalled();
    });

    it("lists, tests and removes", async () => {
      const { h, held, studioTest } = setup();
      const { call } = await mcpClient(h.handler);

      expect((await call("list", { kind: "studio_overlay" })).value).toEqual({
        total: 1,
        overlays: [
          {
            id: ID,
            name: "Overlay 1",
            size: "portrait",
            both_views: false,
            items: 0,
            url: `http://tokio-app.local:37891/studio/${ID}/`,
          },
        ],
      });
      expect(
        (await call("test", { kind: "studio_overlay", id: ID })).isError,
      ).toBe(false);
      expect(studioTest).toHaveBeenCalledOnce();
      await call("remove", { kind: "studio_overlay", id: ID });
      expect(held).toEqual([]);
    });

    it("lays an overlay out on another canvas, as the editor does", async () => {
      const low = { ...text, id: "low", x: 180, y: 1600 };
      const { h, held } = setup();
      const { call } = await mcpClient(h.handler);
      const save = (changes: object) =>
        call("save_item", { kind: "studio_overlay", id: ID, changes });

      held[0] = StudioOverlaySchema.parse({ id: ID, items: [low] });
      const portrait = held[0];
      await save({ size: "landscape" });
      // Its gap to the bottom, kept
      expect(held[0]).toEqual(
        settleViews({ ...otherView(portrait), both_views: false }),
      );
      expect(held[0].items[0]).toMatchObject({ y: 1080 - (1920 - 1600) });

      // One view of two keeps its own layout
      held[0] = settleViews({ ...portrait, both_views: true });
      const placed = { ...held[0].items[0].other!, x: 1500, y: 20 };
      Object.assign(held[0].items[0], { other: placed });
      await save({ size: "landscape", both_views: false });
      expect(held[0].items[0]).toMatchObject({ x: 1500, y: 20, other: null });
    });

    it("says which elements will show nothing, saving them", async () => {
      const box = { x: 0, y: 0, width: 100, height: 100 };
      const shows = (id: string, source: object) => ({
        ...box,
        kind: "overlay",
        id,
        source,
      });
      const { h, held } = setup();
      h.handler.storeManagerService.getProfileData = async () => ({
        ...defaultProfile,
        alerts: {
          ...defaultProfile.alerts,
          items: [{ ...createAlert(0), id: "a1" }],
        },
      });
      const { call } = await mcpClient(h.handler);

      const saved = await call("save_item", {
        kind: "studio_overlay",
        changes: {
          items: [
            shows("ok", { type: "installed", id: "mine" }),
            shows("jar", { type: "installed", id: "gift-jarr" }),
            shows("al", { type: "alert", id: "a1", profiles: { Main: "a1" } }),
            shows("gone", { type: "alert", id: "a9" }),
          ],
        },
      });
      expect(saved.isError).toBe(false);
      expect(saved.value).toMatchObject({
        warnings: [
          "jar: no overlay gift-jarr is installed, so it shows nothing.",
          "al: no profile has the id Main (list profiles), so its pick is never shown.",
          "gone: the active profile has no alert a9, so it shows nothing there.",
        ],
      });

      const { id } = held.at(-1)!;
      const edited = await call("edit_studio_overlay", {
        id,
        ops: [
          ...["jar", "al", "gone"].map((id) => ({ op: "remove", id })),
          { op: "add", item: { kind: "list", id: "subs", source: "giftsubs" } },
        ],
      });
      expect(edited.value).toMatchObject({
        warnings: ["subs: TikTok has no gifted subs, so the list stays empty."],
      });
      const last = await call("edit_studio_overlay", {
        id,
        ops: [{ op: "remove", id: "subs" }],
      });
      expect(last.value).not.toHaveProperty("warnings");
    });

    describe("testing one item", () => {
      const seeded = () => {
        const s = setup();
        s.held[0] = StudioOverlaySchema.parse({
          id: ID,
          name: "Overlay 1",
          items: [
            {
              kind: "group",
              id: "g",
              when: "event",
              elements: [{ ...text, id: "a", when: "event" }],
            },
            { ...text, id: "loop", when: "loop" },
            { ...text, id: "gone", when: "event", hidden: true },
            {
              ...text,
              kind: "sound",
              id: "boom",
              when: "always",
              sound: { file: "boom.mp3", name: "Boom" },
            },
            { ...text, kind: "sound", id: "mute", when: "event" },
          ],
        });
        return s;
      };
      const testOne = async (item: string) => {
        const s = seeded();
        const { call } = await mcpClient(s.h.handler);
        const res = await call("test", {
          kind: "studio_overlay",
          id: ID,
          args: { item },
        });
        return { ...s, res };
      };

      it("plays an element or a group with the item's id", async () => {
        const { res, studioTest } = await testOne("a");

        expect(res.isError).toBe(false);
        expect(studioTest).toHaveBeenCalledOnce();
        expect(studioTest.mock.calls[0][3]).toBe("a");
        expect((await testOne("g")).studioTest.mock.calls[0][3]).toBe("g");
      });

      it("refuses an unknown item, a loop and a hidden one", async () => {
        for (const item of ["nope", "loop", "gone"]) {
          const { res, studioTest } = await testOne(item);

          expect(res.isError).toBe(true);
          expect(studioTest).not.toHaveBeenCalled();
        }
      });

      it("plays a sound whatever its when, once it has something to play", async () => {
        const { res, studioTest } = await testOne("boom");

        expect(res.isError).toBe(false);
        expect(studioTest.mock.calls[0][3]).toBe("boom");
        expect((await testOne("mute")).res.isError).toBe(true);
      });

      it("plays an installed overlay on its own test, and leaves a game's to games_overlay_row", async () => {
        const s = setup();
        const embed = (id: string, source: object) => ({
          ...text,
          kind: "overlay",
          id,
          source,
        });
        s.held[0] = StudioOverlaySchema.parse({
          id: ID,
          name: "Overlay 1",
          items: [
            embed("jar", { type: "installed", id: "gift-jar" }),
            embed("peak", { type: "games", game: "peak" }),
          ],
        });
        const { call } = await mcpClient(s.h.handler);
        const test = (item: string) =>
          call("test", { kind: "studio_overlay", id: ID, args: { item } });

        expect((await test("jar")).isError).toBe(false);
        expect(s.studioTest.mock.calls[0][3]).toBe("jar");
        expect((await test("peak")).isError).toBe(true);
        expect(s.studioTest).toHaveBeenCalledOnce();
      });

      it.each([true, false])("says whether a page got it: %s", async (open) => {
        const s = seeded();
        s.hasClient.mockReturnValue(open);
        const { call } = await mcpClient(s.h.handler);

        const res = await call("test", { kind: "studio_overlay", id: ID });

        expect(res.value).toEqual({ reachedStream: open });
        expect(s.hasClient).toHaveBeenLastCalledWith(`studio:${ID}`);
      });

      it("plays an item a two-view overlay shows in one view only", async () => {
        const s = setup();
        const other = (hidden: boolean) => ({
          ...{ x: 0, y: 0, width: 100, height: 100, rotation: 0 },
          ...{ flip_x: false, flip_y: false, hidden },
        });
        s.held[0] = StudioOverlaySchema.parse({
          id: ID,
          name: "Overlay 1",
          both_views: true,
          items: [
            // Hidden in portrait only, and in both
            {
              ...text,
              id: "p",
              when: "event",
              hidden: true,
              other: other(false),
            },
            {
              ...text,
              id: "q",
              when: "event",
              hidden: true,
              other: other(true),
            },
          ],
        });
        const { call } = await mcpClient(s.h.handler);
        const test = (item: string) =>
          call("test", { kind: "studio_overlay", id: ID, args: { item } });

        expect((await test("p")).isError).toBe(false);
        expect(s.studioTest.mock.calls[0][3]).toBe("p");
        expect((await test("q")).isError).toBe(true);
        expect(s.studioTest).toHaveBeenCalledOnce();
      });

      it("refuses an argument it doesn't know", async () => {
        const { h, studioTest } = seeded();
        const { call } = await mcpClient(h.handler);

        const res = await call("test", {
          kind: "studio_overlay",
          id: ID,
          args: { items: "a" },
        });

        expect(res.isError).toBe(true);
        expect(studioTest).not.toHaveBeenCalled();
      });
    });

    it("lays out a second view on save, with a URL for each, and drops it again", async () => {
      const { h, held } = setup();
      const { call } = await mcpClient(h.handler);
      const urls = {
        portrait: `http://tokio-app.local:37891/studio/${ID}/?view=portrait`,
        landscape: `http://tokio-app.local:37891/studio/${ID}/?view=landscape`,
      };

      const res = await call("save_item", {
        kind: "studio_overlay",
        id: ID,
        changes: {
          both_views: true,
          sound_view: "landscape",
          items: [{ ...text, x: 640, y: 1720 }],
        },
      });

      expect(res.value).toMatchObject({ urls });
      // The right and bottom thirds keep their gaps to the edges
      expect(held[0].items[0].other).toEqual({
        ...{ x: 1480, y: 880, width: 400, height: 100, rotation: 0 },
        ...{ flip_x: false, flip_y: false, hidden: false },
      });
      expect((await call("list", { kind: "studio_overlay" })).value).toEqual({
        total: 1,
        overlays: [expect.objectContaining({ both_views: true, urls })],
      });
      expect(
        (await call("get", { kind: "studio_overlay", id: ID })).value,
      ).toMatchObject({ both_views: true, sound_view: "landscape", urls });

      await call("save_item", {
        kind: "studio_overlay",
        id: ID,
        changes: { both_views: false },
      });
      expect(held[0].items[0].other).toBeNull();
    });

    it("refuses a key a second view's box doesn't have", async () => {
      const { h, store } = setup();
      const { call } = await mcpClient(h.handler);

      const res = await call("save_item", {
        kind: "studio_overlay",
        id: ID,
        changes: {
          both_views: true,
          items: [{ ...text, other: { x: 1, turn: 90 } }],
        },
      });

      expect(res).toMatchObject({ isError: true });
      expect(res.text).toContain("items.0.other.turn");
      expect(store.saveStudioOverlay).not.toHaveBeenCalled();
    });

    describe("edit_studio_overlay", () => {
      const Edited = z.object({
        added: z.array(z.string()),
        items: z.array(z.unknown()),
      });
      // Group g holding a and b, then t on its own in front
      const seeded = () => {
        const s = setup();
        s.held[0] = StudioOverlaySchema.parse({
          id: ID,
          name: "Overlay 1",
          items: [
            {
              kind: "group",
              id: "g",
              name: "Goals",
              elements: [
                { ...text, id: "a" },
                { ...text, id: "b" },
              ],
            },
            text,
          ],
        });
        return s;
      };
      const idsOf = (overlay: StudioOverlay) =>
        overlay.items.flatMap((i) =>
          i.kind === "group" ? [i.id, ...i.elements.map((e) => e.id)] : [i.id],
        );
      const edit = async (h: ReturnType<typeof setup>["h"], ops: unknown[]) =>
        (await mcpClient(h.handler)).call("edit_studio_overlay", {
          id: ID,
          ops,
        });

      it("gives what joins a group that waits for an event the group's trigger", async () => {
        const gifts = { type: TOKIO_EVENTS.GIFT, gifts: [5655] };
        const box = { x: 0, y: 0, width: 100, height: 100 };
        const popUp = (id: string, elements: object[]) => ({
          kind: "group",
          id,
          when: "event",
          trigger: gifts,
          elements,
        });
        const { h, held } = seeded();
        const { call } = await mcpClient(h.handler);

        const res = await call("edit_studio_overlay", {
          id: ID,
          ops: [
            { op: "add", item: popUp("p", [{ kind: "viewer", id: "in" }]) },
            { op: "add", group: "p", item: { kind: "sound", id: "added" } },
            {
              op: "add",
              behind: "added",
              item: { kind: "text", id: "behind" },
            },
            {
              op: "add",
              group: "p",
              item: {
                kind: "viewer",
                id: "own",
                trigger: { type: TOKIO_EVENTS.SHARE },
              },
            },
            { op: "add", item: { kind: "viewer", id: "alone" } },
          ],
        });
        await call("save_item", {
          kind: "studio_overlay",
          changes: {
            items: [popUp("q", [{ ...box, kind: "viewer", id: "saved" }])],
          },
        });

        expect(res.isError).toBe(false);
        const triggers = held
          .flatMap(studioElements)
          .map((e) => [e.id, e.trigger] as const);
        expect(Object.fromEntries(triggers)).toMatchObject({
          in: gifts,
          added: gifts,
          behind: gifts,
          own: { type: TOKIO_EVENTS.SHARE },
          alone: { type: TOKIO_EVENTS.FOLLOW },
          saved: gifts,
        });
      });

      it("edits the view asked for, centering what it adds there", async () => {
        const { h, held, store } = seeded();
        held[0] = { ...held[0], both_views: true };
        const { call } = await mcpClient(h.handler);

        const res = await call("edit_studio_overlay", {
          id: ID,
          view: "landscape",
          ops: [
            { op: "change", id: "t1", set: { x: 900, hidden: true } },
            { op: "add", item: { kind: "shape", id: "s" } },
          ],
        });

        expect(res.isError).toBe(false);
        expect(store.saveStudioOverlay).toHaveBeenCalledOnce();
        const [, t1, s] = held[0].items;
        expect(t1).toMatchObject({
          x: 0,
          hidden: false,
          other: { x: 900, hidden: true },
        });
        // Centered on landscape, laid out on portrait by the rule
        expect(s).toMatchObject({
          x: 220,
          y: 800,
          other: { x: 640, y: 380, width: 640, height: 320 },
        });
      });

      it("places and hides a sound in the view asked for, its sound shared", async () => {
        const { h, held } = seeded();
        held[0] = { ...held[0], both_views: true };
        const { call } = await mcpClient(h.handler);

        const res = await call("edit_studio_overlay", {
          id: ID,
          view: "landscape",
          ops: [
            {
              op: "add",
              item: { kind: "sound", id: "s", sound: { file: "boom.mp3" } },
            },
            {
              op: "change",
              id: "s",
              set: { x: 100, hidden: true, volume: 50 },
            },
          ],
        });

        expect(res.isError).toBe(false);
        expect(held[0].items.find((i) => i.id === "s")).toMatchObject({
          hidden: false,
          volume: 50,
          sound: { name: "Boom", file: "boom.mp3" },
          other: { x: 100, hidden: true },
        });
      });

      it("crops an embed from either view, each view's box kept", async () => {
        const { h, held } = seeded();
        held[0] = { ...held[0], both_views: true };
        const { call } = await mcpClient(h.handler);
        await call("edit_studio_overlay", {
          id: ID,
          ops: [
            {
              op: "add",
              item: { kind: "overlay", id: "e", crop: { left: 0.2 } },
            },
          ],
        });
        const before = held[0].items.find((i) => i.id === "e");
        if (before?.kind !== "overlay" || !before.other) {
          throw new Error("no embed with both views");
        }

        const res = await call("edit_studio_overlay", {
          id: ID,
          view: "landscape",
          ops: [
            { op: "change", id: "e", set: { crop: { top: 0.1 }, width: 500 } },
          ],
        });

        expect(res.isError).toBe(false);
        const after = held[0].items.find((i) => i.id === "e")!;
        expect(after).toMatchObject({
          crop: { left: 0.2, top: 0.1, right: 0, bottom: 0 },
          width: before.width,
          height: before.height,
          other: { width: 500, height: before.other.height },
        });
      });

      it("changes one profile's alert in an alert's box, the others' kept", async () => {
        const { h, held } = seeded();
        const source = {
          type: "alert",
          id: "party",
          profiles: { "chill.json": "calm" },
        };

        const res = await edit(h, [
          { op: "add", item: { kind: "overlay", id: "box", source } },
          {
            op: "change",
            id: "box",
            set: { source: { profiles: { "stream.json": "gifts" } } },
          },
        ]);

        expect(res.isError).toBe(false);
        expect(held[0].items.find((i) => i.id === "box")).toMatchObject({
          source: {
            ...source,
            profiles: { "chill.json": "calm", "stream.json": "gifts" },
          },
        });
      });

      it("adds an official overlay as big as it draws, unless it sends a size", async () => {
        const { h, held } = seeded();
        const { call } = await mcpClient(h.handler);
        const source = { type: "installed", id: "last-gift" };

        const res = await call("edit_studio_overlay", {
          id: ID,
          ops: [
            { op: "add", item: { kind: "overlay", id: "own", source } },
            {
              op: "add",
              item: { kind: "overlay", id: "sent", source, width: 900 },
            },
          ],
        });

        expect(res.isError).toBe(false);
        const box = (id: string) => held[0].items.find((i) => i.id === id);
        expect(box("own")).toMatchObject({ width: 440, height: 340, source });
        expect(box("sent")).toMatchObject({ width: 900, height: 340 });
      });

      it("gives an installed overlay the size its info.yaml says", async () => {
        const { h, held } = seeded();
        const { call } = await mcpClient(h.handler);
        const source = { type: "installed", id: "mine" };
        const edit = (op: object) =>
          call("edit_studio_overlay", { id: ID, ops: [op] });
        const embed = (id: string) => held[0].items.find((i) => i.id === id);

        await edit({ op: "add", item: { kind: "overlay", id: "own", source } });
        expect(embed("own")).toMatchObject({ width: 500, height: 100 });

        const cut = { kind: "overlay", id: "cut", source, width: 200 };
        await edit({ op: "add", item: cut });
        await edit({ op: "change", id: "cut", set: { width: 100 } });
        expect(embed("cut")).toMatchObject({
          width: 100,
          viewport: { width: 500, height: 100 },
        });
      });

      it("zooms an embed whose size changes, as the editor does, unless it sends its viewport", async () => {
        const { h, held } = seeded();
        const { call } = await mcpClient(h.handler);
        const embed = () => held[0].items.find((i) => i.id === "e");
        const change = (set: object) =>
          call("edit_studio_overlay", {
            id: ID,
            ops: [{ op: "change", id: "e", set }],
          });
        await call("edit_studio_overlay", {
          id: ID,
          ops: [
            {
              op: "add",
              item: { kind: "overlay", id: "e", width: 600, height: 400 },
            },
          ],
        });
        expect(embed()).toMatchObject({ viewport: null });

        await change({ x: 5 });
        expect(embed()).toMatchObject({ x: 5, viewport: null });
        await change({ width: 300, height: 200 });
        expect(embed()).toMatchObject({
          width: 300,
          viewport: { width: 600, height: 400 },
        });
        await change({ viewport: null, width: 200 });
        expect(embed()).toMatchObject({ width: 200, viewport: null });
        await change({ viewport: { width: 1920, height: 1080 } });
        expect(embed()).toMatchObject({
          width: 200,
          viewport: { width: 1920, height: 1080 },
        });

        const res = await change({ viewport: { width: 0, height: 10 } });
        expect(res.isError).toBe(true);
      });

      it("refuses a view a one-view overlay hasn't, saving nothing", async () => {
        const { h, store } = seeded();
        const { call } = await mcpClient(h.handler);

        const res = await call("edit_studio_overlay", {
          id: ID,
          view: "landscape",
          ops: [{ op: "change", id: "t1", set: { x: 900 } }],
        });

        expect(res).toMatchObject({
          isError: true,
          text: "This overlay has one canvas, portrait; set both_views first. Nothing was saved.",
        });
        expect(store.saveStudioOverlay).not.toHaveBeenCalled();
      });

      it("starts new elements on the profile's platforms", async () => {
        const { h, held, store } = seeded();
        store.getProfileData = async () => ({ platforms: ["kick"] });

        const res = await edit(h, [
          { op: "add", item: { kind: "viewer", id: "v" } },
          { op: "add", item: { kind: "list", id: "l" } },
        ]);

        expect(res.isError).toBe(false);
        expect(held[0].items.find((i) => i.id === "v")).toMatchObject({
          trigger: { type: TOKIO_EVENTS.SUBSCRIBE },
        });
        expect(held[0].items.find((i) => i.id === "l")).toMatchObject({
          platform: "kick",
        });
      });

      it("keeps an editor save that lands while it reads the profile", async () => {
        const { h, held, store } = seeded();
        store.getProfileData = async () => {
          // The editor renames t1 meanwhile
          const [group, t1] = held[0].items;
          held[0] = StudioOverlaySchema.parse({
            ...held[0],
            items: [group, { ...t1, label: "Mine" }],
          });
          return { platforms: ["tiktok"] };
        };

        const res = await edit(h, [{ op: "change", id: "a", set: { x: 5 } }]);

        expect(res.isError).toBe(false);
        expect(held[0].items[1]).toMatchObject({ id: "t1", label: "Mine" });
      });

      it("adds items with their kind's defaults and new ids", async () => {
        const { h, held } = seeded();

        const res = await edit(h, [
          { op: "add", item: { kind: "viewer" } },
          { op: "add", item: { kind: "group", elements: [{ kind: "text" }] } },
          { op: "add", item: { kind: "shape", id: "s" }, behind: "b" },
        ]);

        expect(res.isError).toBe(false);
        const { added, items } = Edited.parse(res.value);
        expect(added).toHaveLength(4);
        expect(added[0]).toMatch(/^[0-9a-f]{8}$/);
        const viewer = held[0].items.find((i) => i.id === added[0]);
        expect(viewer).toMatchObject({ kind: "viewer", when: "event" });
        expect(held[0].items[3]).toMatchObject({
          kind: "group",
          name: "Group 1",
          elements: [{ id: added[2], kind: "text" }],
        });
        expect(items).toContainEqual({
          id: "s",
          kind: "shape",
          label: "",
          group: "g",
        });
        expect(
          held[0].items[0].kind === "group" &&
            held[0].items[0].elements.map((e) => e.id),
        ).toEqual(["a", "s", "b"]);
      });

      it("changes, moves and removes items, in order", async () => {
        const { h, held } = seeded();

        const res = await edit(h, [
          { op: "change", id: "a", set: { text: "hi", x: 5 } },
          { op: "move", id: "t1", group: "g" },
          { op: "move", id: "b", behind: "a" },
          { op: "move", id: "a", group: null },
          { op: "change", id: "g", set: { name: "Top" } },
          { op: "remove", id: "t1" },
        ]);

        expect(res.isError).toBe(false);
        expect(Edited.parse(res.value).items).toEqual([
          { id: "g", kind: "group", name: "Top" },
          { id: "b", kind: "text", label: "", group: "g" },
          { id: "a", kind: "text", label: "" },
        ]);
        expect(held[0].items[1]).toMatchObject({ text: "hi", x: 5, y: 0 });
      });

      it("starts another overlay, gift or page uncropped, whole in its box", async () => {
        const box = { x: 0, y: 0, width: 440, height: 170 };
        const cut = { ...box, kind: "overlay", crop: { left: 0.5 } };
        const { h, held } = seeded();
        held[0] = StudioOverlaySchema.parse({
          id: ID,
          items: [
            {
              ...cut,
              id: "e",
              viewport: { width: 880, height: 340 },
              source: { type: "installed", id: "last-gift" },
            },
            { ...cut, id: "al", source: { type: "alert", id: "a1" } },
            {
              ...cut,
              id: "w",
              viewport: { width: 880, height: 340 },
              source: { type: "url", url: "https://example.com/a" },
            },
            { ...cut, id: "gi", kind: "gift", gift: 1 },
          ],
        });
        const whole = { left: 0, top: 0, right: 0, bottom: 0 };

        const res = await edit(h, [
          {
            op: "change",
            id: "e",
            set: { source: { id: "top-likes" } },
          },
          { op: "change", id: "al", set: { source: { id: "a2" } } },
          {
            op: "change",
            id: "w",
            set: { source: { url: "https://example.com/b" } },
          },
          { op: "change", id: "gi", set: { gift: 2, crop: { top: 0.1 } } },
        ]);

        expect(res.isError).toBe(false);
        expect(held[0].items).toMatchObject([
          // The room Top Likes needs
          { ...box, crop: whole, viewport: { width: 480, height: 410 } },
          // Its box and crop are every profile's
          { crop: { left: 0.5 }, source: { id: "a2" } },
          { crop: whole, viewport: { width: 880, height: 340 } },
          { gift: 2, crop: { ...whole, top: 0.1 } },
        ]);
      });

      it("crops and rounds an embed, and refuses a crop whose sides meet", async () => {
        const { h, held } = seeded();

        const res = await edit(h, [
          { op: "add", item: { kind: "overlay", id: "e" } },
          {
            op: "change",
            id: "e",
            set: { crop: { left: 0.2 }, rounding: 20 },
          },
        ]);

        expect(res.isError).toBe(false);
        expect(held[0].items.find((i) => i.id === "e")).toMatchObject({
          crop: { left: 0.2, top: 0, right: 0, bottom: 0 },
          rounding: 20,
        });

        const bad = await edit(h, [
          {
            op: "add",
            item: { kind: "overlay", id: "f", crop: { left: 0.6, right: 0.5 } },
          },
        ]);
        expect(bad.isError).toBe(true);
        expect(held[0].items.some((i) => i.id === "f")).toBe(false);
      });

      it("saves a game's overlay, and never offers or takes a Roblox game's", async () => {
        const { h, held } = seeded();

        const res = await edit(h, [
          {
            op: "add",
            item: {
              kind: "overlay",
              id: "embed",
              source: { type: "games", game: "peak" },
            },
          },
        ]);

        expect(res.isError).toBe(false);
        expect(held[0].items.find((i) => i.id === "embed")).toMatchObject({
          source: { type: "games", game: "peak", column: null },
        });

        const { call } = await mcpClient(h.handler);
        const { value } = await call("describe", { name: "studio_overlay" });
        expect(JSON.stringify(value)).toMatch(/"peak"/);
        // Tokio's Roblox games are hidden for now
        expect(JSON.stringify(value)).not.toMatch(/roblox|runner/i);
        const bad = await edit(h, [
          {
            op: "change",
            id: "embed",
            set: { source: { type: "games", game: "runner" } },
          },
        ]);
        expect(bad.isError).toBe(true);
      });

      it("saves a web page's URL, and refuses one that isn't a web page's", async () => {
        const { h, held } = seeded();
        const page = { type: "url", url: "https://example.com/chat" };

        const res = await edit(h, [
          { op: "add", item: { kind: "overlay", id: "w", source: page } },
        ]);

        expect(res.isError).toBe(false);
        expect(held[0].items.find((i) => i.id === "w")).toMatchObject({
          source: page,
        });

        for (const url of [
          "http://localhost:37891/studio/x/",
          "javascript:alert(1)",
        ]) {
          const bad = await edit(h, [
            {
              op: "add",
              item: { kind: "overlay", id: "x", source: { type: "url", url } },
            },
          ]);
          expect(bad.isError).toBe(true);
        }
        expect(held[0].items.some((i) => i.id === "x")).toBe(false);
      });

      it("refuses a new web page with no URL, and keeps one the editor left empty", async () => {
        const { h, held, store } = seeded();
        const blank = { type: "url", url: "" };

        const res = await edit(h, [
          { op: "add", item: { kind: "overlay", id: "w", source: blank } },
        ]);
        expect(res.isError).toBe(true);
        expect(res.text).toContain("needs its url");
        expect(store.saveStudioOverlay).not.toHaveBeenCalled();

        held[0] = {
          ...held[0],
          items: [
            ...held[0].items,
            StudioElementSchema.parse({
              kind: "overlay",
              id: "w",
              x: 0,
              y: 0,
              width: 100,
              height: 100,
              source: blank,
            }),
          ],
        };
        const other = await edit(h, [
          { op: "change", id: "a", set: { label: "Kept" } },
        ]);
        expect(other.isError).toBe(false);
      });

      describe("media elements", () => {
        const mediaOf = (held: StudioOverlay[]) =>
          held[0].items.find((i) => i.id === "m");

        it("adds one from the media library, named from it, and refuses one it lacks", async () => {
          const { h, held, store } = seeded();

          const res = await edit(h, [
            { op: "add", item: { kind: "media", id: "m", file: "cat.png" } },
          ]);
          expect(res.isError).toBe(false);
          expect(mediaOf(held)).toMatchObject({ file: "cat.png", name: "Cat" });

          store.saveStudioOverlay.mockClear();
          const refused = await edit(h, [
            { op: "change", id: "m", set: { file: "nope.png" } },
          ]);
          expect(refused.isError).toBe(true);
          expect(refused.text).toContain("isn't in the media library");
          expect(store.saveStudioOverlay).not.toHaveBeenCalled();
        });

        it("starts another file uncut and uncropped, as the editor does", async () => {
          const { h, held } = seeded();
          await edit(h, [
            {
              op: "add",
              item: {
                kind: "media",
                id: "m",
                file: "clip.mp4",
                start: 5,
                end: 8,
                crop: { left: 0.2 },
              },
            },
          ]);

          await edit(h, [{ op: "change", id: "m", set: { file: "cat.png" } }]);

          expect(mediaOf(held)).toMatchObject({
            file: "cat.png",
            name: "Cat",
            start: 0,
            end: null,
            crop: { left: 0, top: 0, right: 0, bottom: 0 },
          });

          // One with a crop of its own, which would meet the last one's
          await edit(h, [
            { op: "change", id: "m", set: { crop: { left: 0.5 } } },
            {
              op: "change",
              id: "m",
              set: { file: "clip.mp4", crop: { right: 0.6 } },
            },
          ]);

          expect(mediaOf(held)).toMatchObject({
            file: "clip.mp4",
            crop: { left: 0, top: 0, right: 0.6, bottom: 0 },
          });
        });
      });

      it("removes a group with its elements", async () => {
        const { h, held } = seeded();

        await edit(h, [{ op: "remove", id: "g" }]);

        expect(held[0].items.map((i) => i.id)).toEqual(["t1"]);
      });

      it.each([
        [[{ op: "remove", id: "nope" }], "No item nope"],
        [
          [{ op: "change", id: "a", set: { trigger: { roles: ["vip"] } } }],
          "ops.0.set.trigger.roles",
        ],
        [
          [{ op: "change", id: "a", set: { colour: "#fff" } }],
          "ops.0.set.colour",
        ],
        [[{ op: "change", id: "a", set: { kind: "shape" } }], "kind"],
        [[{ op: "change", id: "g", set: { elements: [] } }], "elements"],
        [[{ op: "move", id: "g", behind: "a" }], "A group can't go into"],
        [[{ op: "add", item: { kind: "group" }, group: "g" }], "into a group"],
        [[{ op: "add", item: { kind: "text", id: "a" } }], "taken"],
        [[{ op: "add", item: { kind: "text", rounding: 9 } }], "rounding"],
        [
          [
            {
              op: "change",
              id: "g",
              set: { also_triggers: [{ type: "tokio:event:share", x: 1 }] },
            },
          ],
          "ops.0.set.also_triggers.0.x",
        ],
        [
          [
            {
              op: "add",
              item: { kind: "text", also_triggers: [{ type: "x", typo: 1 }] },
            },
          ],
          "ops.0.item.also_triggers.0.typo",
        ],
      ])("refuses a bad op: %j", async (ops, message) => {
        const { h, store } = seeded();

        const res = await edit(h, ops);

        expect(res.isError).toBe(true);
        expect(res.text).toContain(message);
        expect(store.saveStudioOverlay).not.toHaveBeenCalled();
      });

      it("saves nothing when a later op fails", async () => {
        const { h, held, store } = seeded();

        const res = await edit(h, [
          { op: "remove", id: "a" },
          { op: "change", id: "b", set: { width: -1 } },
        ]);

        expect(res.isError).toBe(true);
        expect(res.text).toContain("ops.1 (change b)");
        expect(store.saveStudioOverlay).not.toHaveBeenCalled();
        expect(idsOf(held[0])).toEqual(["g", "a", "b", "t1"]);
      });

      describe("sound elements", () => {
        const voice = { engine: "edge", name: "Aria", lang: "en-US" };
        const soundOf = (held: StudioOverlay[]) =>
          held[0].items.find((i) => i.id === "s");

        it("adds one from the sound library, named from it, on an event", async () => {
          const { h, held } = seeded();

          const res = await edit(h, [
            {
              op: "add",
              item: { kind: "sound", id: "s", sound: { file: "boom.mp3" } },
            },
          ]);

          expect(res.isError).toBe(false);
          expect(soundOf(held)).toMatchObject({
            kind: "sound",
            when: "event",
            sound: { name: "Boom", file: "boom.mp3", start: 0, end: null },
          });
        });

        it("refuses a sound that isn't in the library", async () => {
          const { h, store } = seeded();

          const res = await edit(h, [
            {
              op: "add",
              item: { kind: "sound", sound: { file: "nope.mp3" } },
            },
          ]);

          expect(res.isError).toBe(true);
          expect(res.text).toContain("isn't in the sound library");
          expect(store.saveStudioOverlay).not.toHaveBeenCalled();
        });

        it("refuses a sound that moves, and a message off its event or on a goal", async () => {
          const tts = { voice, message: "Hi", speed: 1, pitch: 1 };
          const goal = { type: GOAL_TRIGGER, number: "likes", goal: 10 };
          for (const item of [
            { kind: "sound", when: "animate" },
            { kind: "sound", when: "loop" },
            { kind: "sound", when: "always", tts },
            { kind: "sound", tts, trigger: goal },
            { kind: "sound", tts, also_triggers: [goal] },
          ]) {
            const { h, store } = seeded();

            const res = await edit(h, [{ op: "add", item }]);

            expect(res.isError).toBe(true);
            expect(store.saveStudioOverlay).not.toHaveBeenCalled();
          }
          // Nor can a change make one
          const { h } = seeded();
          await edit(h, [{ op: "add", item: { kind: "sound", id: "s" } }]);
          const res = await edit(h, [
            { op: "change", id: "s", set: { trigger: goal, tts } },
          ]);
          expect(res.text).toContain(`not ${GOAL_TRIGGER}`);
        });

        it("starts another file uncut, and keeps the cut for the same one", async () => {
          const { h, held } = seeded();
          await edit(h, [
            {
              op: "add",
              item: {
                kind: "sound",
                id: "s",
                sound: { file: "boom.mp3", start: 1, end: 2 },
              },
            },
          ]);

          await edit(h, [
            { op: "change", id: "s", set: { sound: { end: 3 } } },
          ]);
          expect(soundOf(held)).toMatchObject({
            sound: { file: "boom.mp3", start: 1, end: 3 },
          });

          await edit(h, [
            { op: "change", id: "s", set: { sound: { file: "tada.mp3" } } },
          ]);
          expect(soundOf(held)).toMatchObject({
            sound: { name: "Tada", file: "tada.mp3", start: 0, end: null },
          });
        });

        it("drops the message for a sound sent alone, and the other way round", async () => {
          const { h, held } = seeded();
          const tts = { voice, message: "Hi", speed: 1, pitch: 1 };
          await edit(h, [{ op: "add", item: { kind: "sound", id: "s", tts } }]);

          await edit(h, [
            { op: "change", id: "s", set: { sound: { file: "boom.mp3" } } },
          ]);
          expect(soundOf(held)).toMatchObject({
            sound: { file: "boom.mp3" },
            tts: null,
          });

          await edit(h, [{ op: "change", id: "s", set: { tts } }]);
          expect(soundOf(held)).toMatchObject({
            sound: null,
            tts: { message: "Hi" },
          });
        });

        it("replaces a message's voice whole", async () => {
          const { h, held } = seeded();
          const tts = {
            voice: { ...voice, engine: "elevenlabs", id: "v1" },
            message: "Hi {username}",
            speed: 1,
            pitch: 1,
          };
          await edit(h, [{ op: "add", item: { kind: "sound", id: "s", tts } }]);

          await edit(h, [{ op: "change", id: "s", set: { tts: { voice } } }]);

          expect(soundOf(held)).toMatchObject({
            tts: { voice: { ...voice, id: "" }, message: "Hi {username}" },
          });
        });
      });
    });

    it("names a saved media element's file, and refuses a web page with no URL", async () => {
      const { h, held } = setup();
      const { call } = await mcpClient(h.handler);
      const box = { x: 0, y: 0, width: 160, height: 160 };
      const save = (item: object) =>
        call("save_item", {
          kind: "studio_overlay",
          id: ID,
          changes: { items: [{ ...box, ...item }] },
        });

      expect(
        (await save({ kind: "media", id: "m", file: "cat.png" })).isError,
      ).toBe(false);
      expect(held[0].items[0]).toMatchObject({ name: "Cat" });
      expect(
        (await save({ kind: "media", id: "m", file: "nope.png" })).isError,
      ).toBe(true);
      const blank = await save({
        kind: "overlay",
        id: "w",
        source: { type: "url", url: "" },
      });
      expect(blank.isError).toBe(true);
      expect(held[0].items[0]).toMatchObject({ kind: "media" });
    });

    it("names a saved sound element's sound from the library, and refuses one it lacks", async () => {
      const { h, held } = setup();
      const { call } = await mcpClient(h.handler);
      const sound = (file: string) => ({
        kind: "sound",
        id: "s",
        x: 0,
        y: 0,
        width: 160,
        height: 160,
        sound: { file },
      });

      const saved = await call("save_item", {
        kind: "studio_overlay",
        id: ID,
        changes: { items: [sound("tada.mp3")] },
      });
      const refused = await call("save_item", {
        kind: "studio_overlay",
        id: ID,
        changes: { items: [sound("nope.mp3")] },
      });

      expect(saved.isError).toBe(false);
      expect(held[0].items[0]).toMatchObject({
        sound: { name: "Tada", file: "tada.mp3", start: 0, end: null },
      });
      expect(refused.isError).toBe(true);
    });

    it("duplicates with get and save_item", async () => {
      const { h, held } = setup();
      held[0] = StudioOverlaySchema.parse({ id: ID, items: [text] });
      const { call } = await mcpClient(h.handler);

      const {
        id: _id,
        url: _url,
        ...fields
      } = z
        .record(z.string(), z.unknown())
        .parse((await call("get", { kind: "studio_overlay", id: ID })).value);
      const res = await call("save_item", {
        kind: "studio_overlay",
        changes: fields,
      });

      expect(res.isError).toBe(false);
      expect(held[1].id).not.toBe(ID);
      expect(held[1].items).toEqual(held[0].items);
    });
  });

  describe("test overlays", () => {
    const setup = () => {
      let held: TestOverlay[] = [{ id: "a1", name: "Goal" }];
      const h = createHandler(
        {
          overlayService: {
            getTestOverlays: () => held,
            createTestOverlay: async (name: string) => {
              held = [...held, { id: "b2", name: name.trim() }];
              return { success: true, saved: true, data: held };
            },
            removeTestOverlay: async (id: string) => {
              held = held.filter((o) => o.id !== id);
              return { success: true, saved: true, data: held };
            },
            sendTestEvents: vi.fn(() => ({ success: false })),
          },
          storeManagerService: { getProfileData: async () => null },
        },
        { stack: tools },
      );
      return { h, held: () => held };
    };

    it("adds one and gives its id", async () => {
      const { h } = setup();
      const { call } = await mcpClient(h.handler);

      expect(
        (
          await call("save_item", {
            kind: "test_overlay",
            changes: { name: "Browser" },
          })
        ).value,
      ).toEqual({ id: "b2", name: "Browser" });
    });

    it("refuses a blank name before the handler", async () => {
      const { h } = setup();
      const invoke = vi.spyOn(h.handler, "invoke");
      const { call } = await mcpClient(h.handler);

      const res = await call("save_item", {
        kind: "test_overlay",
        changes: { name: "   " },
      });

      expect(res.isError).toBe(true);
      expect(invoke).not.toHaveBeenCalled();
    });

    it("can't rename one", async () => {
      const { h } = setup();
      const { call } = await mcpClient(h.handler);

      const res = await call("save_item", {
        kind: "test_overlay",
        id: "a1",
        changes: { name: "Other" },
      });

      expect(res.isError).toBe(true);
    });

    it("says when no overlay is connected with its id", async () => {
      const { h } = setup();
      const { call } = await mcpClient(h.handler);

      expect(
        (await call("test", { kind: "test_overlay", id: "a1" })).value,
      ).toEqual({ reachedOverlay: false });
      expect(
        (await call("test", { kind: "test_overlay", id: "zz" })).isError,
      ).toBe(true);
    });

    it("removes one", async () => {
      const { h, held } = setup();
      const { call } = await mcpClient(h.handler);

      await call("remove", { kind: "test_overlay", id: "a1" });

      expect(held()).toEqual([]);
    });
  });
});
