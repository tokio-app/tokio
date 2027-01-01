import {
  StudioElementSchema,
  StudioGroupSchema,
  StudioOverlay,
  StudioOverlaySchema,
} from "@/common/schemas";
import {
  APP_EVENTS,
  APP_EVENTS_RESPONSE,
  CameraCapture,
  CameraChunk,
  CameraFailure,
  FEEDBACK_CODES,
  Platform,
  STUDIO_MESSAGE,
  StudioNumbers,
  TokioPayload,
} from "@/common/types";
import Logger from "@/logger";
import { createHandler } from "@test/handler";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import studio from "./studio";

const ID = "6f1d2c1e-4b5a-4c3d-9e8f-0a1b2c3d4e5f";
const SOCKET = `studio:${ID}`;

const overlay = (patch: Partial<StudioOverlay> = {}): StudioOverlay => ({
  id: ID,
  name: "Overlay 1",
  size: "portrait",
  both_views: false,
  sound_view: "both",
  rulers: false,
  other_guides: { x: [], y: [], locked: false },
  guides: { x: [], y: [], locked: false },
  counters: [],
  items: [],
  ...patch,
});

// The change is made, but the store file wasn't written.
const saveError = {
  code: FEEDBACK_CODES.SETTINGS_SAVE_FAILED,
  message:
    "Tokio couldn't save the change. To report it, click Problems and ideas in the sidebar.",
};

// What sending a view reads, besides the store
const viewServices = () => ({
  overlayService: {
    getGifts: async () => [],
    getCustomGifts: async () => [],
    getOverlays: () => [],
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
    test: vi.fn(
      (
        _overlay: StudioOverlay,
        _numbers: () => StudioNumbers,
        _platforms: readonly Platform[],
        _item?: string,
        _spoken?: readonly string[],
      ) => {},
    ),
  },
  serverService: {
    sendToClient: vi.fn((_id: string, _data: unknown) => true),
    hasClient: vi.fn((_id: string) => true),
    running: true,
  },
});

// A store holding `held`, whose mutators answer `result`
const store = (
  held: StudioOverlay[],
  result: {
    add?: boolean | null;
    save?: boolean | null;
    remove?: boolean | null;
  } = {},
) => ({
  getStudio: () => held,
  getLiveStats: () => ({ likes: 0, viewers: 0, views: 0 }),
  getSettings: () => ({ server: { enabled: true } }),
  addStudioOverlay: vi.fn(
    async (id: string, name: string, from?: StudioOverlay) => {
      if (result.add === null) return null;
      held.push(overlay({ ...from, id, name }));
      return result.add ?? true;
    },
  ),
  saveStudioOverlay: vi.fn(async (saved: unknown) => {
    if (result.save === null) return null;
    held.splice(0, 1, StudioOverlaySchema.parse(saved));
    return result.save ?? true;
  }),
  removeStudioOverlay: vi.fn(async (id: string) => {
    const index = held.findIndex((o) => o.id === id);
    if (index === -1) return null;
    held.splice(index, 1);
    return result.remove ?? true;
  }),
});

describe("studio events", () => {
  beforeEach(() => {
    vi.spyOn(Logger, "error").mockImplementation(() => {});
    vi.spyOn(Logger, "warn").mockImplementation(() => {});
  });

  describe("GET_STUDIO", () => {
    it("replies every studio overlay, with no notice", async () => {
      const h = createHandler({ storeManagerService: store([overlay()]) });

      await h.invoke(studio, APP_EVENTS.GET_STUDIO);

      expect(h.replies(APP_EVENTS_RESPONSE.STUDIO)).toEqual([
        { success: true, data: [overlay()] },
      ]);
      expect(h.notices).toEqual([]);
    });
  });

  describe("ADD_STUDIO_OVERLAY", () => {
    it("adds it, replies the list and notifies", async () => {
      const storeManagerService = store([]);
      const h = createHandler({ storeManagerService });

      await h.invoke(studio, APP_EVENTS.ADD_STUDIO_OVERLAY, {
        id: ID,
        name: " Overlay 1 ",
      });

      expect(storeManagerService.addStudioOverlay).toHaveBeenCalledWith(
        ID,
        " Overlay 1 ",
        undefined,
      );
      expect(h.replies(APP_EVENTS_RESPONSE.STUDIO)).toEqual([
        { success: true, data: [overlay({ name: " Overlay 1 " })] },
      ]);
      expect(h.notices).toMatchObject([
        {
          level: "success",
          code: FEEDBACK_CODES.STUDIO_OVERLAY_ADDED,
          message: '"Overlay 1" created.',
        },
      ]);
    });

    it("keeps it when only the write failed, with no success notice", async () => {
      const h = createHandler({
        storeManagerService: store([], { add: false }),
      });

      await h.invoke(studio, APP_EVENTS.ADD_STUDIO_OVERLAY, {
        id: ID,
        name: "Overlay 1",
      });

      expect(h.replies(APP_EVENTS_RESPONSE.STUDIO)).toEqual([
        { success: true, data: [overlay()] },
        { success: false, data: [overlay()], error: saveError },
      ]);
      expect(h.notices).toMatchObject([saveError]);
    });

    it("fails on an id that's taken or refused, replying the list", async () => {
      const held = [overlay()];
      const taken = createHandler({
        storeManagerService: store(held, { add: null }),
      });
      const refused = createHandler({
        storeManagerService: {
          ...store(held),
          addStudioOverlay: async () => {
            throw new Error("Not a UUID");
          },
        },
      });

      for (const h of [taken, refused]) {
        await h.invoke(studio, APP_EVENTS.ADD_STUDIO_OVERLAY, {
          id: ID,
          name: "Again",
        });

        const failure = {
          code: FEEDBACK_CODES.STUDIO_FAILED,
          message: "Unable to create the overlay.",
        };
        expect(h.replies(APP_EVENTS_RESPONSE.STUDIO)).toEqual([
          { success: false, data: [overlay()], error: failure },
        ]);
        expect(h.notices).toMatchObject([{ level: "error", ...failure }]);
      }
    });

    it("duplicates a held overlay with its items under a new id and name", async () => {
      const COPY = "7a2e3d2f-5c6b-4d4e-8f9a-1b2c3d4e5f60";
      const source = overlay({
        name: "Main",
        size: "landscape",
        items: [
          StudioElementSchema.parse({
            id: "s",
            kind: "shape",
            x: 1,
            y: 2,
            width: 3,
            height: 4,
          }),
        ],
      });
      const storeManagerService = store([source]);
      const h = createHandler({ storeManagerService });

      await h.invoke(studio, APP_EVENTS.ADD_STUDIO_OVERLAY, {
        id: COPY,
        name: "Main copy",
        copy: ID,
      });

      expect(storeManagerService.addStudioOverlay).toHaveBeenCalledWith(
        COPY,
        "Main copy",
        source,
      );
      const copied = { ...source, id: COPY, name: "Main copy" };
      expect(h.replies(APP_EVENTS_RESPONSE.STUDIO)).toEqual([
        { success: true, data: [source, copied] },
      ]);
      expect(h.notices).toMatchObject([
        {
          level: "success",
          code: FEEDBACK_CODES.STUDIO_OVERLAY_DUPLICATED,
          message: 'Overlay duplicated as "Main copy".',
        },
      ]);
    });

    it("refuses to duplicate an overlay it doesn't hold, replying the list", async () => {
      const storeManagerService = store([overlay()]);
      const h = createHandler({ storeManagerService });

      await h.invoke(studio, APP_EVENTS.ADD_STUDIO_OVERLAY, {
        id: "7a2e3d2f-5c6b-4d4e-8f9a-1b2c3d4e5f60",
        name: "Gone copy",
        copy: "8b3f4e3a-6d7c-4e5f-9a0b-2c3d4e5f6071",
      });

      const failure = {
        code: FEEDBACK_CODES.STUDIO_FAILED,
        message: "This overlay no longer exists.",
      };
      expect(storeManagerService.addStudioOverlay).not.toHaveBeenCalled();
      expect(h.replies(APP_EVENTS_RESPONSE.STUDIO)).toEqual([
        { success: false, data: [overlay()], error: failure },
      ]);
      expect(h.notices).toMatchObject([{ level: "warning", ...failure }]);
    });
  });

  describe("SAVE_STUDIO_OVERLAY", () => {
    const saved = overlay({
      name: "Main",
      items: [
        StudioGroupSchema.parse({
          kind: "group",
          id: "L1",
          elements: [
            StudioElementSchema.parse({
              id: "s",
              kind: "shape",
              x: 1,
              y: 2,
              width: 3,
              height: 4,
            }),
          ],
        }),
      ],
    });

    it("echoes the list and sends the view, with no notice", async () => {
      const services = viewServices();
      const h = createHandler({
        ...services,
        storeManagerService: store([overlay()]),
      });

      await h.invoke(studio, APP_EVENTS.SAVE_STUDIO_OVERLAY, {
        overlay: saved,
      });

      expect(h.replies(APP_EVENTS_RESPONSE.STUDIO)).toEqual([
        { success: true, data: [saved] },
      ]);
      // A counter with a new name keeps its count
      expect(services.studioService.renameCounters).toHaveBeenCalledWith(
        overlay(),
        saved,
      );
      expect(services.serverService.sendToClient).toHaveBeenCalledWith(SOCKET, {
        type: STUDIO_MESSAGE,
        data: {
          other: null,
          view: {
            width: 1080,
            height: 1920,
            sound: true,
            layers: [
              {
                id: "L1",
                z: 0,
                opacity: 1,
                group: {
                  when: "always",
                  seconds: 5,
                  queue_length: 0,
                  entrance: "pop",
                  exit: "fade",
                  animation: "bounce",
                  idle: "float",
                },
                elements: [
                  expect.objectContaining({ id: "s", kind: "shape", z: 0 }),
                ],
              },
            ],
          },
        },
      });
      expect(h.notices).toEqual([]);
    });

    it("still sends the view main holds when the write failed", async () => {
      const services = viewServices();
      const h = createHandler({
        ...services,
        storeManagerService: store([overlay()], { save: false }),
      });

      await h.invoke(studio, APP_EVENTS.SAVE_STUDIO_OVERLAY, {
        overlay: saved,
      });

      expect(h.replies(APP_EVENTS_RESPONSE.STUDIO)).toEqual([
        { success: true, data: [saved] },
        { success: false, data: [saved], error: saveError },
      ]);
      expect(services.serverService.sendToClient).toHaveBeenCalledTimes(1);
      expect(h.notices).toMatchObject([saveError]);
    });

    it("fails on an overlay that was deleted, without a crash", async () => {
      const h = createHandler({
        storeManagerService: store([], { save: null }),
      });

      await h.invoke(studio, APP_EVENTS.SAVE_STUDIO_OVERLAY, {
        overlay: saved,
      });

      const failure = {
        code: FEEDBACK_CODES.STUDIO_FAILED,
        message: "This overlay no longer exists.",
      };
      expect(h.replies(APP_EVENTS_RESPONSE.STUDIO)).toEqual([
        { success: false, data: [], error: failure },
      ]);
      expect(h.notices).toMatchObject([{ level: "warning", ...failure }]);
    });
  });

  describe("REMOVE_STUDIO_OVERLAY", () => {
    it("clears its page, forgets its elements and notifies", async () => {
      const services = viewServices();
      const h = createHandler({
        ...services,
        storeManagerService: store([overlay()]),
      });

      await h.invoke(studio, APP_EVENTS.REMOVE_STUDIO_OVERLAY, { id: ID });

      expect(h.replies(APP_EVENTS_RESPONSE.STUDIO)).toEqual([
        { success: true, data: [] },
      ]);
      expect(services.serverService.sendToClient).toHaveBeenCalledWith(SOCKET, {
        type: STUDIO_MESSAGE,
        data: { view: null, other: null },
      });
      expect(services.studioService.forget).toHaveBeenCalledWith(ID);
      expect(h.notices).toMatchObject([
        {
          level: "success",
          code: FEEDBACK_CODES.STUDIO_OVERLAY_REMOVED,
          message: "Overlay deleted.",
        },
      ]);
    });

    it("keeps it removed when only the write failed, with no success notice", async () => {
      const services = viewServices();
      const h = createHandler({
        ...services,
        storeManagerService: store([overlay()], { remove: false }),
      });

      await h.invoke(studio, APP_EVENTS.REMOVE_STUDIO_OVERLAY, { id: ID });

      expect(h.replies(APP_EVENTS_RESPONSE.STUDIO)).toEqual([
        { success: true, data: [] },
        { success: false, data: [], error: saveError },
      ]);
      expect(h.notices).toMatchObject([saveError]);
    });

    it("fails on an overlay main doesn't hold, replying the list", async () => {
      const services = viewServices();
      const h = createHandler({
        ...services,
        storeManagerService: store([overlay()]),
      });

      await h.invoke(studio, APP_EVENTS.REMOVE_STUDIO_OVERLAY, {
        id: "0e0e0e0e-0e0e-4e0e-8e0e-0e0e0e0e0e0e",
      });

      const failure = {
        code: FEEDBACK_CODES.STUDIO_FAILED,
        message: "This overlay no longer exists.",
      };
      expect(h.replies(APP_EVENTS_RESPONSE.STUDIO)).toEqual([
        { success: false, data: [overlay()], error: failure },
      ]);
      expect(h.notices).toMatchObject([{ level: "warning", ...failure }]);
    });
  });

  describe("CHECK_WEB_PAGE", () => {
    it("replies whether the site lets other pages show it, with its URL", async () => {
      const fetch = vi.fn(
        async (_url: string, _init?: RequestInit) =>
          new Response("<p>hi</p>", {
            headers: { "X-Frame-Options": "DENY" },
          }),
      );
      vi.stubGlobal("fetch", fetch);
      const h = createHandler({});
      const url = "https://example.com/";

      await h.invoke(studio, APP_EVENTS.CHECK_WEB_PAGE, { url });

      expect(fetch).toHaveBeenCalledWith(url, {
        signal: expect.any(AbortSignal),
      });
      expect(h.replies(APP_EVENTS_RESPONSE.CHECK_WEB_PAGE)).toEqual([
        { url, embeddable: false },
      ]);
      expect(h.notices).toEqual([]);
    });

    it("can't tell when the page doesn't answer, and never fetches a URL it refuses", async () => {
      const fetch = vi.fn(async () => {
        throw new TypeError("fetch failed");
      });
      vi.stubGlobal("fetch", fetch);
      const h = createHandler({});

      await h.invoke(studio, APP_EVENTS.CHECK_WEB_PAGE, {
        url: "https://example.com/",
      });
      await h.invoke(studio, APP_EVENTS.CHECK_WEB_PAGE, {
        url: "http://localhost:37891/studio/x/",
      });

      expect(fetch).toHaveBeenCalledOnce();
      expect(h.replies(APP_EVENTS_RESPONSE.CHECK_WEB_PAGE)).toEqual([
        { url: "https://example.com/", embeddable: null },
        { url: "http://localhost:37891/studio/x/", embeddable: null },
      ]);
      expect(h.notices).toEqual([]);
    });
  });

  describe("TEST_STUDIO_OVERLAY", () => {
    it("plays the test, whose reacts onReact sends after their delay", async () => {
      const services = viewServices();
      const h = createHandler({
        ...services,
        storeManagerService: {
          ...store([overlay()]),
          getProfileData: async () => ({ platforms: ["kick"] }),
        },
      });

      await h.invoke(studio, APP_EVENTS.TEST_STUDIO_OVERLAY, { id: ID });

      const [[tested, numbers, platforms]] =
        services.studioService.test.mock.calls;
      expect(tested).toEqual(overlay());
      // Samples from the profile's platforms
      expect(platforms).toEqual(["kick"]);
      // Read when each react plays
      expect(numbers()).toEqual({
        likes: 0,
        viewers: 0,
        followers: 0,
        shares: 0,
        coins: 0,
        kicks: 0,
        bits: 0,
        superchats: 0,
        gifts: 0,
        giftsubs: 0,
        uptime: 0,
      });
      // Its page has the last change before it plays
      const { sendToClient } = services.serverService;
      expect(sendToClient).toHaveBeenCalledExactlyOnceWith(SOCKET, {
        type: STUDIO_MESSAGE,
        data: expect.anything(),
      });
      expect(sendToClient.mock.invocationCallOrder[0]).toBeLessThan(
        services.studioService.test.mock.invocationCallOrder[0],
      );
      expect(h.replies(APP_EVENTS_RESPONSE.STUDIO)).toEqual([
        { success: true, data: [overlay()] },
      ]);
      expect(h.notices).toEqual([]);
    });

    it("says that no source shows the overlay, while the server is on", async () => {
      const services = viewServices();
      services.serverService.hasClient.mockReturnValue(false);
      const server = { enabled: true };
      const h = createHandler({
        ...services,
        storeManagerService: {
          ...store([overlay()]),
          getProfileData: async () => null,
          getSettings: () => ({ server }),
        },
      });
      const test = () =>
        h.invoke(studio, APP_EVENTS.TEST_STUDIO_OVERLAY, { id: ID });

      await test();
      await test();
      // Once in a while: it's tested many times before it goes on stream
      expect(h.notices).toEqual([
        expect.objectContaining({
          level: "warning",
          code: FEEDBACK_CODES.STUDIO_UNSEEN,
          message: expect.stringMatching(/^Only the editor showed this Test/),
        }),
      ]);
      expect(services.serverService.hasClient).toHaveBeenCalledWith(SOCKET);
      expect(services.studioService.test).toHaveBeenCalledTimes(2);
    });

    it("says that the server can't start, not to add the URL, while its port is taken", async () => {
      const services = viewServices();
      services.serverService.hasClient.mockReturnValue(false);
      services.serverService.running = false;
      const h = createHandler({
        ...services,
        storeManagerService: {
          ...store([overlay()]),
          getProfileData: async () => null,
          getSettings: () => ({ server: { enabled: true } }),
        },
      });

      await h.invoke(studio, APP_EVENTS.TEST_STUDIO_OVERLAY, { id: ID });

      expect(h.notices).toEqual([
        expect.objectContaining({
          message: expect.stringMatching(/^The overlay server couldn't start/),
        }),
      ]);
    });

    it("passes the item to test only it", async () => {
      const services = viewServices();
      const h = createHandler({
        ...services,
        storeManagerService: {
          ...store([overlay()]),
          getProfileData: async () => null,
        },
      });

      await h.invoke(studio, APP_EVENTS.TEST_STUDIO_OVERLAY, {
        id: ID,
        item: "e1",
      });
      await h.invoke(studio, APP_EVENTS.TEST_STUDIO_OVERLAY, { id: ID });

      const [[, , , first], [, , , second]] =
        services.studioService.test.mock.calls;
      expect(first).toBe("e1");
      expect(second).toBeUndefined();
    });

    it("leaves the messages the editor makes to it", async () => {
      const services = viewServices();
      const h = createHandler({
        ...services,
        storeManagerService: {
          ...store([overlay()]),
          getProfileData: async () => null,
        },
      });

      await h.invoke(studio, APP_EVENTS.TEST_STUDIO_OVERLAY, {
        id: ID,
        spoken: ["m"],
      });

      expect(services.studioService.test.mock.calls[0][4]).toEqual(["m"]);
    });

    describe("with installed overlays in it", () => {
      const embed = (id: string, source: string, patch: object = {}) =>
        StudioElementSchema.parse({
          ...{ id, kind: "overlay", x: 0, y: 0, width: 100, height: 100 },
          source: { type: "installed", id: source },
          ...patch,
        });
      const other = (hidden: boolean) => ({
        ...{ x: 0, y: 0, width: 100, height: 100, rotation: 0 },
        ...{ flip_x: false, flip_y: false, hidden },
      });
      const payload: TokioPayload = {
        type: "tokio:config",
        data: { title: "Test" },
      };
      // What the editor's previews and the stream get, by overlay
      const test = async (patch: Partial<StudioOverlay>, item?: string) => {
        const services = viewServices();
        const getTestPayloads = vi.fn(
          (_id: string, _platforms: readonly Platform[]) => [payload],
        );
        const h = createHandler({
          ...services,
          overlayService: {
            ...services.overlayService,
            getOverlays: () => [{ id: "gift-jar" }, { id: "top-likes" }],
            getTestPayloads,
          },
          storeManagerService: {
            ...store([overlay(patch)]),
            getProfileData: async () => ({ platforms: ["kick"] }),
          },
        });
        await h.invoke(studio, APP_EVENTS.TEST_STUDIO_OVERLAY, {
          id: ID,
          item,
        });
        return {
          getTestPayloads,
          previews: h.replies(APP_EVENTS_RESPONSE.TEST_OVERLAY),
          stream: services.serverService.sendToClient.mock.calls.filter(
            ([id]) => id !== SOCKET,
          ),
        };
      };
      const jar = embed("jar", "gift-jar");
      const played = [{ id: "gift-jar", payloads: [payload] }];

      it("plays them in the editor alone, on stream too for an item's own Test", async () => {
        const items = [
          StudioGroupSchema.parse({ kind: "group", id: "g", elements: [jar] }),
          embed("likes", "top-likes"),
        ];

        const all = await test({ items });
        expect(all.previews.map((sent) => sent?.id)).toEqual([
          "gift-jar",
          "top-likes",
        ]);
        expect(all.stream).toEqual([]);

        for (const item of ["jar", "g"]) {
          const own = await test({ items }, item);
          expect(own.previews).toEqual(played);
          // The same events, made once, from the profile's platforms
          expect(own.stream).toEqual([["gift-jar", payload]]);
          expect(own.getTestPayloads).toHaveBeenCalledExactlyOnceWith(
            "gift-jar",
            ["kick"],
          );
        }
      });

      it("makes one's events once however many elements show it", async () => {
        const { previews } = await test({
          items: [jar, embed("2", "gift-jar")],
        });

        expect(previews).toEqual(played);
      });

      it("leaves out a removed one, and one hidden in every view", async () => {
        const hidden = { ...jar, hidden: true };
        const inGroup = (group: object) =>
          StudioGroupSchema.parse({
            ...{ kind: "group", id: "g", elements: [jar] },
            ...group,
          });

        for (const patch of [
          { items: [embed("gone", "removed")] },
          { items: [hidden] },
          { items: [inGroup({ hidden: true })] },
          { both_views: true, items: [{ ...hidden, other: other(true) }] },
        ]) {
          const { previews, getTestPayloads } = await test(patch);
          expect(previews).toEqual([]);
          expect(getTestPayloads).not.toHaveBeenCalled();
        }
        // A hidden one stays out of its group's Test
        const group = inGroup({ elements: [hidden] });
        expect((await test({ items: [group] }, "g")).stream).toEqual([]);
        // Shown in the other view
        const shown = { ...hidden, other: other(false) };
        const views = { both_views: true, items: [shown] };
        expect((await test(views, "jar")).stream).toHaveLength(1);
      });
    });

    it("replies the failure of an overlay that was deleted, with no notice", async () => {
      const h = createHandler({ storeManagerService: store([]) });

      await h.invoke(studio, APP_EVENTS.TEST_STUDIO_OVERLAY, { id: ID });

      expect(h.replies(APP_EVENTS_RESPONSE.STUDIO)).toEqual([
        {
          success: false,
          data: [],
          error: {
            code: FEEDBACK_CODES.STUDIO_FAILED,
            message: "This overlay no longer exists.",
          },
        },
      ]);
      expect(h.notices).toEqual([]);
    });
  });

  describe("cameras", () => {
    const capture = (patch: Partial<CameraCapture> = {}): CameraCapture => ({
      id: "1",
      device: "abc",
      label: "HD Webcam",
      quality: "720p",
      ...patch,
    });
    const cameras = (captures: CameraCapture[] = [capture()]) => {
      const serverService = {
        cameras: {
          captures: () => captures,
          frame: vi.fn((_chunk: CameraChunk) => {}),
        },
      };
      const h = createHandler({
        serverService,
        pathManagerService: { files: { logs: { overlays: "overlays.log" } } },
      });
      const warn = vi.spyOn(Logger, "warn").mockImplementation(() => {});
      return { h, serverService, warn };
    };

    afterEach(() => {
      vi.useRealTimers();
    });

    it("replies the cameras to capture, with no notice", async () => {
      const { h } = cameras();

      await h.invoke(studio, APP_EVENTS.GET_CAMERAS);

      expect(h.replies(APP_EVENTS_RESPONSE.CAMERAS)).toEqual([
        { captures: [capture()] },
      ]);
      expect(h.notices).toEqual([]);
    });

    const config = {
      codec: "avc1.42001f",
      width: 1280,
      height: 720,
      description: new Uint8Array(7),
      colors: {
        primaries: "smpte170m",
        transfer: "smpte170m",
        matrix: "smpte170m",
        fullRange: false,
      },
    };
    const chunk = (patch: Record<string, unknown> = {}) => ({
      id: "1",
      key: true,
      timestamp: 33_333,
      frame: new Uint8Array([0, 0, 0, 1]),
      config,
      ...patch,
    });

    it("passes a chunk to the server", async () => {
      const { h, serverService } = cameras();
      const keyframe = chunk();
      const delta = chunk({ key: false, timestamp: -1.5, config: undefined });

      await h.invoke(studio, APP_EVENTS.CAMERA_FRAME, keyframe);
      await h.invoke(studio, APP_EVENTS.CAMERA_FRAME, delta);

      expect(serverService.cameras.frame.mock.calls).toEqual([
        [keyframe],
        [delta],
      ]);
      expect(h.notices).toEqual([]);
    });

    it("drops a chunk that isn't one, silently", async () => {
      const { h, serverService } = cameras();
      const bad: unknown[] = [
        chunk({ frame: new Uint8Array(0) }),
        chunk({ frame: new Uint8Array(4 * 1024 * 1024 + 1) }),
        chunk({ frame: "KEY" }),
        chunk({ frame: [0, 0, 0, 1] }),
        chunk({ id: 1 }),
        chunk({ key: 1 }),
        chunk({ key: undefined }),
        chunk({ timestamp: Number.NaN }),
        chunk({ timestamp: Number.POSITIVE_INFINITY }),
        chunk({ timestamp: "0" }),
        chunk({ config: null }),
        chunk({ config: "avc1.42001f" }),
        chunk({ config: { ...config, codec: "" } }),
        chunk({ config: { ...config, codec: "a".repeat(65) } }),
        chunk({ config: { ...config, codec: 'avc1"<x>' } }),
        chunk({ config: { ...config, codec: "avc1." } }),
        chunk({ config: { ...config, codec: `avc1.${"a".repeat(60)}` } }),
        chunk({ config: { ...config, codec: "vp09.00.10.08" } }),
        chunk({ config: { ...config, codec: "AVC1.42001f" } }),
        chunk({ config: { ...config, description: new Uint8Array(6) } }),
        chunk({ config: { ...config, description: new Uint8Array(1025) } }),
        chunk({ config: { ...config, description: [1, 2, 3, 4, 5, 6, 7] } }),
        chunk({ config: { ...config, description: undefined } }),
        chunk({ config: { ...config, codec: 1 } }),
        chunk({ config: { ...config, width: 0 } }),
        chunk({ config: { ...config, width: 1280.5 } }),
        chunk({ config: { ...config, height: 8193 } }),
        chunk({ config: { ...config, colors: undefined } }),
        chunk({ config: { ...config, colors: "smpte170m" } }),
        chunk({
          config: {
            ...config,
            colors: { ...config.colors, primaries: 'bt709"' },
          },
        }),
        chunk({
          config: { ...config, colors: { ...config.colors, fullRange: 0 } },
        }),
        chunk({ config: { codec: "vp8", width: 640 } }),
        undefined,
      ];

      for (const data of bad) {
        // A page could send anything
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion
        await h.invoke(studio, APP_EVENTS.CAMERA_FRAME, data as never);
      }
      await h.invoke(
        studio,
        APP_EVENTS.CAMERA_FRAME,
        chunk({
          frame: new Uint8Array(4 * 1024 * 1024),
          config: {
            codec: `avc1.${"a".repeat(59)}`,
            width: 8192,
            height: 1,
            description: new Uint8Array(1024),
            colors: null,
          },
        }),
      );

      expect(serverService.cameras.frame).toHaveBeenCalledTimes(1);
      expect(h.notices).toEqual([]);
    });

    it("warns that a camera failed once in 30 s, logging each notice", async () => {
      vi.useFakeTimers();
      const { h, warn } = cameras();

      for (let i = 0; i < 3; i++) {
        await h.invoke(studio, APP_EVENTS.CAMERA_FAILED, {
          id: "1",
          reason: "busy",
        });
        vi.advanceTimersByTime(5000);
      }

      expect(h.notices).toEqual([
        expect.objectContaining({
          level: "warning",
          source: "overlays",
          code: FEEDBACK_CODES.CAMERA_FAILED,
          message: "HD Webcam won't start. Another app may be using it.",
        }),
      ]);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledWith(
        "<Studio> Unable to capture a camera (busy)",
        "overlays.log",
      );

      vi.advanceTimersByTime(30_000);
      await h.invoke(studio, APP_EVENTS.CAMERA_FAILED, {
        id: "1",
        reason: "missing",
      });
      expect(h.notices.map((n) => n.message)).toEqual([
        "HD Webcam won't start. Another app may be using it.",
        "HD Webcam isn't connected.",
      ]);
      expect(warn).toHaveBeenCalledTimes(2);
    });

    it("names the default camera, once in the window whatever the reason", async () => {
      const { h, warn } = cameras([capture({ device: "", label: "" })]);

      await h.invoke(studio, APP_EVENTS.CAMERA_FAILED, {
        id: "1",
        reason: "blocked",
      });
      await h.invoke(studio, APP_EVENTS.CAMERA_FAILED, {
        id: "1",
        reason: "failed",
      });

      expect(h.notices.map((n) => n.message)).toEqual([
        "Tokio isn't allowed to use cameras. Allow it in your system's privacy settings.",
      ]);
      expect(warn).toHaveBeenCalledWith(
        "<Studio> Unable to capture the default camera (blocked)",
        "overlays.log",
      );
    });

    it("keeps a window per camera", async () => {
      const { h } = cameras([
        capture(),
        capture({ id: "2", device: "def", label: "Capture card" }),
      ]);

      for (const id of ["1", "2"]) {
        await h.invoke(studio, APP_EVENTS.CAMERA_FAILED, {
          id,
          reason: "failed",
        });
      }

      expect(h.notices.map((n) => n.message)).toEqual([
        "HD Webcam couldn't start.",
        "Capture card couldn't start.",
      ]);
    });

    it("ignores a capture main no longer holds, or an unknown reason", async () => {
      const { h, warn } = cameras();

      await h.invoke(studio, APP_EVENTS.CAMERA_FAILED, {
        id: "2",
        reason: "busy",
      });
      await h.invoke(studio, APP_EVENTS.CAMERA_FAILED, {
        id: "1",
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion
        reason: "exploded" as CameraFailure,
      });

      expect(h.notices).toEqual([]);
      expect(warn).not.toHaveBeenCalled();
    });
  });
});
