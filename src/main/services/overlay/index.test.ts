import { OverlayMetadata, TestOverlay } from "@/common/schemas";
import { CustomGift, GiftEvent, Platform, TOKIO_EVENTS } from "@/common/types";
import { defaultStoreData } from "@/common/util";
import Logger from "@/logger";
import { JSONManagerService } from "@/services/json";
import { ServerService } from "@/services/server";
import { hasPending } from "@/helper/quit";
import { CATALOG_TTL_MS } from "@/services/shared/catalogService";
import { LOAD_RETRY_MS } from "@/services/store";
import { CHECK_INTERVAL_MS, STARTUP_DELAY_MS } from "@/services/updater";
import { YAMLManagerService } from "@/services/yaml";
import { strToU8, zipSync } from "fflate";
import { createHash } from "node:crypto";
import {
  access,
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rename,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  MockInstance,
  vi,
} from "vitest";
import { processHTML, REMOTE_SOCKET } from "./common";
import { CATALOG_URL, RELEASES_PREFIX } from "./common/catalog";
import { OverlayService, OverlayUpdates } from "./index";

vi.mock("./common", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./common")>();
  return { ...actual, processHTML: vi.fn(actual.processHTML) };
});

vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return {
    ...actual,
    access: vi.fn(actual.access),
    rename: vi.fn(actual.rename),
  };
});

const SETUP = '<script id="tokio-setup"></script>';

const info = (name: string, config = false) =>
  `name: ${name}\nversion: 1.0.0\nconfig: ${config}\n`;

const config = (value: string) =>
  [
    "sections:",
    "  - { name: Main, id: main }",
    "fields:",
    "  - name: Title",
    "    id: title",
    "    section: main",
    "    type: input",
    `    attributes: { mode: text, value: ${value}, default: Hello }`,
  ].join("\n");

const gifts: CustomGift[] = [{ value: 1, label: "Rose", img: "", coins: 1 }];

// A change that was made and saved in the store
const done = { success: true, saved: true };

// A release of an official overlay's zip, as tokio-overlays builds it, with
// its settings at their defaults.
const release = (
  version: string,
  files: Record<string, string> = {},
  id = "gift-jar",
) => {
  const zip = zipSync(
    Object.fromEntries(
      Object.entries({
        "info.yaml": `name: Gift Jar\nversion: ${version}\nconfig: true\n`,
        "config.yaml": config("Hello"),
        "index.html": `<body>${SETUP}</body>`,
        ...files,
      }).map(([name, content]) => [name, strToU8(content)]),
    ),
  );
  return {
    zip,
    entry: {
      id,
      name: "Gift Jar",
      version,
      description: "Gifts drop into a jar.",
      config: true,
      url: `${RELEASES_PREFIX}v${version}/${id}.zip`,
      size: zip.length,
      sha256: createHash("sha256").update(zip).digest("hex"),
      preview: null,
    },
  };
};

// Serves a catalog of the releases and their zips.
const publish = (...releases: ReturnType<typeof release>[]) => {
  const fetchMock = vi.fn(async (url: string) => {
    if (url === CATALOG_URL) {
      return Response.json({
        schema: 1,
        release: "0.1.1",
        overlays: releases.map((r) => r.entry),
      });
    }
    const found = releases.find((r) => r.entry.url === url);
    return found
      ? new Response(found.zip)
      : new Response(null, { status: 404 });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
};

describe("OverlayService", () => {
  let root: string;
  let folder: string;
  let service: OverlayService;
  let stored: (OverlayMetadata & { id: string })[];
  let testOverlays: TestOverlay[];
  let rebuilt: boolean;
  // What the store's mutators return: false when its file couldn't be written
  let writes: boolean;
  let mount: MockInstance<ServerService["mount"]>;
  let unmount: MockInstance<ServerService["unmount"]>;
  let sendToClient: MockInstance<ServerService["sendToClient"]>;
  let server: ServerService;

  const store = {
    wasRebuilt: () => rebuilt,
    getSettings: () => ({
      ...defaultStoreData.settings,
      overlays: structuredClone(stored),
      testOverlays: structuredClone(testOverlays),
    }),
    addOverlayInfo: async (o: OverlayMetadata & { id: string }) => {
      stored.push(o);
      return writes;
    },
    updateOverlayInfo: async (o: OverlayMetadata & { id: string }) => {
      stored = stored.map((s) => (s.id === o.id ? o : s));
      return writes;
    },
    removeOverlayInfo: async (id: string) => {
      stored = stored.filter((o) => o.id !== id);
      return writes;
    },
    addTestOverlay: async (o: TestOverlay) => {
      testOverlays.push(o);
      return writes;
    },
    removeTestOverlay: async (id: string) => {
      testOverlays = testOverlays.filter((o) => o.id !== id);
      return writes;
    },
  };

  const overlay = async (dir: string, files: Record<string, string>) => {
    await mkdir(dir, { recursive: true });
    for (const [name, content] of Object.entries(files)) {
      await writeFile(join(dir, name), content);
    }
  };

  const configurable = (dir: string) =>
    overlay(dir, {
      "info.yaml": info("Title", true),
      "config.yaml": config("Saved"),
      "index.html": `<body>${SETUP}</body>`,
    });

  const readJSON = async (name: string) =>
    JSON.parse(await readFile(join(root, name), "utf-8"));

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "tokio-test-"));
    folder = join(root, "overlays");
    await mkdir(folder);
    stored = [];
    testOverlays = [];
    rebuilt = false;
    writes = true;
    // Not started, it only keeps the routes.
    server = new ServerService(0);
    mount = vi.spyOn(server, "mount");
    unmount = vi.spyOn(server, "unmount");
    sendToClient = vi.spyOn(server, "sendToClient");
    service = new OverlayService();
    service.initialize(
      {
        folder,
        giftsFile: join(root, "gifts.json"),
        customGiftsFile: join(root, "custom-gifts.json"),
      },
      {
        yaml: new YAMLManagerService(),
        json: new JSONManagerService(),
        server,
        store,
      },
    );
  });

  afterEach(async () => {
    vi.useRealTimers();
    await rm(root, { recursive: true, force: true });
  });

  describe("load", () => {
    it("serves the overlays that load and forgets the ones whose folder is gone", async () => {
      await configurable(join(folder, "title"));
      await overlay(join(folder, "broken"), { "info.yaml": info("Broken") });
      stored = [
        { id: "title", name: "Title", version: "1.0.0", config: true },
        { id: "broken", name: "Broken", version: "1.0.0", config: false },
        { id: "gone", name: "Gone", version: "1.0.0", config: false },
      ];

      await service.load(gifts);

      expect(mount).toHaveBeenCalledExactlyOnceWith(
        "title",
        join(folder, "title"),
        false,
      );
      // Kept, so a fixed overlay comes back with its link.
      expect(stored.map((o) => o.id)).toEqual(["title", "broken"]);
      expect(service.getOverlays()).toMatchObject([
        { id: "title", path: join(folder, "title", "index.html") },
      ]);
      expect(
        await readFile(join(folder, "title", "index.html"), "utf-8"),
      ).toContain(`window.__OVERLAY_CONFIG__ = {"title":"Saved"}`);
      expect(await readJSON("gifts.json")).toEqual(gifts);
    });

    it("doesn't write back the gifts it read from the file", async () => {
      await writeFile(join(root, "gifts.json"), JSON.stringify(gifts));
      const save = vi.spyOn(JSONManagerService.prototype, "saveArbitraryFile");

      await service.load(await service.getGifts());

      expect(save).not.toHaveBeenCalled();
    });

    it("keeps an overlay whose folder it can't open", async () => {
      // Its files can't be read either, so it fails to load.
      stored = [{ id: "title", name: "Title", version: "1.0.0", config: true }];
      const denied = Object.assign(new Error("EACCES"), { code: "EACCES" });
      vi.mocked(access).mockRejectedValueOnce(denied);

      await service.load(gifts);

      expect(mount).not.toHaveBeenCalled();
      expect(stored.map((o) => o.id)).toEqual(["title"]);
    });

    it("writes gifts that changed after load into the loaded overlays", async () => {
      await configurable(join(folder, "title"));
      stored = [{ id: "title", name: "Title", version: "1.0.0", config: true }];
      await service.load(gifts);
      const lion = { value: 2, label: "Lion", img: "", coins: 29999 };
      vi.mocked(processHTML).mockClear();

      await service.refreshGifts([...gifts, lion]);

      expect(processHTML).toHaveBeenCalledOnce();
      expect(vi.mocked(processHTML).mock.calls[0][4]).toEqual([...gifts, lion]);
      expect(await service.getGifts()).toEqual([...gifts, lion]);
      expect(await readJSON("gifts.json")).toEqual([...gifts, lion]);
    });

    it("keeps a gift TikTok drops while Overlay Studio shows it, with the custom ones", async () => {
      await service.load(gifts);
      const [rose] = gifts;
      const lion = { value: 2, label: "Lion", img: "lion.png", coins: 29999 };
      const old = { value: 3, label: "Old", img: "old.png", coins: 1 };
      await service.refreshGifts([rose, lion, old]);

      await service.refreshGifts([rose], new Set([rose.value, lion.value]));

      expect(await service.getGifts()).toEqual([rose]);
      expect(await service.getCustomGifts()).toEqual([lion]);
      expect(await readJSON("custom-gifts.json")).toEqual([lion]);
      // Once, however many times the list changes
      await service.refreshGifts([rose, lion]);
      await service.refreshGifts([rose], new Set([lion.value]));
      expect(await service.getCustomGifts()).toEqual([lion]);
    });

    // An overlay whose settings pick Lion
    const withLion = (dir: string) =>
      overlay(dir, {
        "info.yaml": info("Goal", true),
        "config.yaml": [
          config("Saved"),
          "  - name: Gift",
          "    id: gift",
          "    section: main",
          "    type: gifts",
          "    attributes: { value: 2, default: 1 }",
        ].join("\n"),
        "index.html": `<body>${SETUP}</body>`,
      });

    it("keeps a gift TikTok drops while an overlay's settings pick it", async () => {
      await withLion(join(folder, "goal"));
      stored = [{ id: "goal", name: "Goal", version: "1.0.0", config: true }];
      const lion = { value: 2, label: "Lion", img: "lion.png", coins: 29999 };
      const old = { value: 3, label: "Old", img: "old.png", coins: 1 };
      await service.load([...gifts, lion, old]);
      const html = () => readFile(join(folder, "goal", "index.html"), "utf-8");
      const before = await html();
      expect(before).toContain('"label":"Lion"');

      await service.refreshGifts([{ ...gifts[0], label: "Red rose" }]);

      expect(await service.getCustomGifts()).toEqual([lion]);
      expect(await html()).toBe(before);
    });

    it("writes the custom gifts an overlay's settings pick, TikTok's entry first", async () => {
      const lion = { value: 2, label: "Lion", img: "lion.png", coins: 29999 };
      await writeFile(join(root, "custom-gifts.json"), JSON.stringify([lion]));
      await service.load(gifts);
      const picked = join(root, "goal");
      await withLion(picked);

      expect(await service.import(picked)).toEqual(done);

      const page = join(folder, stored[0].id, "index.html");
      expect(await readFile(page, "utf-8")).toContain('"img":"lion.png"');
      await service.refreshGifts([...gifts, { ...lion, img: "new.png" }]);
      expect(await readFile(page, "utf-8")).toContain('"img":"new.png"');
    });

    it("doesn't write a dropped gift over a custom gifts file it can't read", async () => {
      await service.load(gifts);
      await writeFile(join(root, "custom-gifts.json"), "[{ broken");

      await service.refreshGifts([], new Set([1]));

      expect(await readFile(join(root, "custom-gifts.json"), "utf-8")).toBe(
        "[{ broken",
      );
    });

    it("doesn't write back the settings a gift refresh read before a save", async () => {
      // With a gift setting, so new gift details change the HTML.
      await overlay(join(folder, "title"), {
        "info.yaml": info("Title", true),
        "config.yaml": [
          config("Saved"),
          "  - name: Gift",
          "    id: gift",
          "    section: main",
          "    type: gifts",
          "    attributes: { value: 1, default: 1 }",
        ].join("\n"),
        "index.html": `<body>${SETUP}</body>`,
      });
      stored = [{ id: "title", name: "Title", version: "1.0.0", config: true }];
      await service.load(gifts);
      const changed = (await service.getConfig("title")).data!;
      const field = changed.fields[0];
      if (field.type !== "input") throw new Error("Expected an input field");
      field.attributes.value = "Changed";
      // The refresh holds its write, with the settings it read, until the
      // save had time to finish.
      const write = vi.mocked(processHTML).getMockImplementation()!;
      let resume!: () => void;
      const held = new Promise<void>((resolve) => (resume = resolve));
      vi.mocked(processHTML).mockClear();
      vi.mocked(processHTML).mockImplementationOnce(async (...args) => {
        await held;
        return write(...args);
      });

      const moved = [{ ...gifts[0], img: "rose.png" }];
      const refresh = service.refreshGifts(moved);
      await vi.waitFor(() => expect(processHTML).toHaveBeenCalled());
      const save = service.saveConfig("title", changed);
      await Promise.race([save, new Promise((r) => setTimeout(r, 100))]);
      resume();
      await Promise.all([refresh, save]);

      expect(
        await readFile(join(folder, "title", "index.html"), "utf-8"),
      ).toContain(
        `window.__OVERLAY_CONFIG__ = {"title":"Changed","gift":{"value":1,"label":"Rose","img":"rose.png","coins":1}}`,
      );
    });

    it("leaves the overlays alone when the gifts didn't change", async () => {
      await configurable(join(folder, "title"));
      stored = [{ id: "title", name: "Title", version: "1.0.0", config: true }];
      await service.load(gifts);
      vi.mocked(processHTML).mockClear();

      await service.refreshGifts(structuredClone(gifts));

      expect(processHTML).not.toHaveBeenCalled();
    });

    it("doesn't serve an overlay whose HTML can't be written, but keeps it", async () => {
      await configurable(join(folder, "title"));
      stored = [{ id: "title", name: "Title", version: "1.0.0", config: true }];
      vi.mocked(processHTML).mockResolvedValueOnce({ success: false });

      await service.load(gifts);

      expect(mount).not.toHaveBeenCalled();
      expect(stored.map((o) => o.id)).toEqual(["title"]);
      expect(service.getOverlays()).toEqual([]);
    });

    it("recovers the installed overlays when the store was rebuilt", async () => {
      // Imported overlays are named by a UUID, official ones by their id.
      const imported = "0b5c6a52-3f7e-4c1a-9d0e-2a4b6c8d0e1f";
      await overlay(join(folder, imported), {
        "info.yaml": info("Clock"),
        "index.html": "<h1>clock</h1>",
      });
      await overlay(join(folder, "gift-jar"), {
        "info.yaml": info("Gift Jar"),
        "index.html": "<h1>jar</h1>",
      });
      rebuilt = true;

      await service.load(gifts);

      expect(stored).toMatchObject([
        { id: imported, name: "Clock", external: true },
        { id: "gift-jar", name: "Gift Jar", external: false },
      ]);
      expect(mount).toHaveBeenCalledWith(
        imported,
        join(folder, imported),
        false,
      );
    });

    it("deletes what an install cut short left behind", async () => {
      await configurable(join(folder, ".install-1"));
      await configurable(join(folder, ".old-2"));
      rebuilt = true;

      await service.load(gifts);

      expect(await readdir(folder)).toEqual([]);
      expect(stored).toEqual([]);
    });

    describe("after a crash between an update's renames", () => {
      const old = ".old-gift-jar.0b5c6a52-3f7e-4c1a-9d0e-2a4b6c8d0e1f";

      it("puts back the installed version", async () => {
        await configurable(join(folder, old));
        stored = [
          { id: "gift-jar", name: "Title", version: "1.0.0", config: true },
        ];

        await service.load(gifts);

        expect(await readdir(folder)).toEqual(["gift-jar"]);
        expect(stored.map((o) => o.id)).toEqual(["gift-jar"]);
        expect(mount).toHaveBeenCalledExactlyOnceWith(
          "gift-jar",
          join(folder, "gift-jar"),
          false,
        );
        expect(
          (await service.getConfig("gift-jar")).data!.fields[0].attributes
            .value,
        ).toBe("Saved");
      });

      it("puts it back when the store was rebuilt", async () => {
        await configurable(join(folder, old));
        rebuilt = true;

        await service.load(gifts);

        expect(await readdir(folder)).toEqual(["gift-jar"]);
        expect(stored).toMatchObject([{ id: "gift-jar", external: false }]);
        expect(mount).toHaveBeenCalledOnce();
      });

      it("keeps it, and the overlay, when the put-back fails, so the next start tries again", async () => {
        await configurable(join(folder, old));
        stored = [
          { id: "gift-jar", name: "Title", version: "1.0.0", config: true },
        ];
        const broken = Object.assign(new Error("EIO"), { code: "EIO" });
        vi.mocked(rename).mockRejectedValueOnce(broken);

        await service.load(gifts);

        expect(await readdir(folder)).toEqual([old]);
        expect(stored.map((o) => o.id)).toEqual(["gift-jar"]);
        expect(mount).not.toHaveBeenCalled();

        await service.load(gifts);

        expect(await readdir(folder)).toEqual(["gift-jar"]);
        expect(mount).toHaveBeenCalledOnce();
      });

      it("lists it from its old folder when the store was rebuilt and the put-back fails, so the next start puts it back", async () => {
        await configurable(join(folder, old));
        rebuilt = true;
        const broken = Object.assign(new Error("EIO"), { code: "EIO" });
        vi.mocked(rename).mockRejectedValueOnce(broken);

        await service.load(gifts);

        expect(await readdir(folder)).toEqual([old]);
        expect(stored).toMatchObject([{ id: "gift-jar", external: false }]);
        expect(mount).not.toHaveBeenCalled();

        rebuilt = false;
        await service.load(gifts);

        expect(await readdir(folder)).toEqual(["gift-jar"]);
        expect(mount).toHaveBeenCalledOnce();
      });

      it("deletes it when the overlay's folder is there", async () => {
        await configurable(join(folder, "gift-jar"));
        await configurable(join(folder, old));
        stored = [
          { id: "gift-jar", name: "Title", version: "1.0.0", config: true },
        ];

        await service.load(gifts);

        expect(await readdir(folder)).toEqual(["gift-jar"]);
      });
    });
  });

  describe("gifts", () => {
    // A gift as the connector sends it
    const sent = (
      id: string,
      name = `Gift ${id}`,
      image = `${id}.png`,
    ): GiftEvent["gift"] => ({
      id,
      name,
      image,
      coins: 10,
      type: 1,
      repeatEnd: true,
      comboCount: 1,
    });

    const saved = (
      value: number,
      label = `Gift ${value}`,
      img = `${value}.png`,
    ): CustomGift => ({ value, label, img, coins: 10 });

    it("keeps TikTok's list once read", async () => {
      await writeFile(join(root, "gifts.json"), JSON.stringify(gifts));
      expect(await service.getGifts()).toEqual(gifts);

      await writeFile(join(root, "gifts.json"), "[]");

      expect(await service.getGifts()).toEqual(gifts);
    });

    it("has no custom gifts before the first one is saved", async () => {
      expect(await service.getCustomGifts()).toEqual([]);
    });

    it("reads the custom gifts saved last time", async () => {
      await writeFile(
        join(root, "custom-gifts.json"),
        JSON.stringify([saved(9)]),
      );

      expect(await service.getCustomGifts()).toEqual([saved(9)]);
    });

    describe("recordGift", () => {
      beforeEach(async () => {
        await service.load(gifts);
      });

      it("saves a gift TikTok's list doesn't have", async () => {
        const res = await service.recordGift(sent("9", "Galaxy"));

        expect(res).toEqual({ success: true, data: [saved(9, "Galaxy")] });
        expect(await readJSON("custom-gifts.json")).toEqual(res.data);
        expect(await service.getCustomGifts()).toEqual(res.data);
      });

      it("adds gifts in the order they're sent, and returns the list only when it changed", async () => {
        await service.recordGift(sent("9"));
        const res = await service.recordGift(sent("8"));
        const again = await service.recordGift(sent("9"));

        expect(res.data).toEqual([saved(9), saved(8)]);
        expect(again).toEqual({ success: true });
      });

      it("leaves out the gifts TikTok lists", async () => {
        expect(await service.recordGift(sent("1", "Rose"))).toEqual({
          success: true,
        });
        expect(await service.getCustomGifts()).toEqual([]);
      });

      it("saves nothing while TikTok's list is empty", async () => {
        await service.load([]);

        expect(await service.recordGift(sent("9"))).toEqual({
          success: true,
        });
        expect(await service.getCustomGifts()).toEqual([]);
      });

      it.each([
        { what: "no id", gift: sent("") },
        { what: "an id that isn't a number", gift: sent("rose") },
        { what: "no name", gift: sent("9", "") },
      ])("skips a gift with $what", async ({ gift }) => {
        expect(await service.recordGift(gift)).toEqual({ success: true });
        expect(await service.getCustomGifts()).toEqual([]);
      });

      it("keeps both gifts of events sent at the same time", async () => {
        await Promise.all([
          service.recordGift(sent("9")),
          service.recordGift(sent("8")),
        ]);

        expect(await readJSON("custom-gifts.json")).toEqual([
          saved(9),
          saved(8),
        ]);
      });

      it("updates a saved gift's details once per run", async () => {
        await writeFile(
          join(root, "custom-gifts.json"),
          JSON.stringify([saved(9, "Old", "old.png")]),
        );

        const res = await service.recordGift(sent("9", "New", "new.png"));
        const again = await service.recordGift(sent("9", "Newer", "newer.png"));

        expect(res.data).toEqual([saved(9, "New", "new.png")]);
        expect(again).toEqual({ success: true });
      });

      it("compares a saved gift's details again after a failed save", async () => {
        await writeFile(
          join(root, "custom-gifts.json"),
          JSON.stringify([saved(9, "Old", "old.png")]),
        );
        const now = vi.spyOn(performance, "now").mockReturnValue(1000);
        vi.spyOn(
          JSONManagerService.prototype,
          "saveArbitraryFile",
        ).mockResolvedValueOnce(false);

        expect(await service.recordGift(sent("9", "New", "new.png"))).toEqual({
          success: false,
        });

        now.mockReturnValue(1000 + LOAD_RETRY_MS);
        expect(
          (await service.recordGift(sent("9", "New", "new.png"))).data,
        ).toEqual([saved(9, "New", "new.png")]);
      });

      it("doesn't write over a custom gifts file it can't read", async () => {
        await writeFile(join(root, "custom-gifts.json"), "[{ broken");

        expect(await service.recordGift(sent("9"))).toEqual({
          success: false,
        });
        expect(await readFile(join(root, "custom-gifts.json"), "utf-8")).toBe(
          "[{ broken",
        );
      });

      it("leaves a saved gift alone when its details are the same", async () => {
        await writeFile(
          join(root, "custom-gifts.json"),
          JSON.stringify([saved(9)]),
        );

        expect(await service.recordGift(sent("9"))).toEqual({
          success: true,
        });
      });

      it("tries the gifts again a while after a failed save", async () => {
        const now = vi.spyOn(performance, "now").mockReturnValue(1000);
        // Read while missing, then a folder where the file goes
        await service.getCustomGifts();
        await mkdir(join(root, "custom-gifts.json"));

        expect(await service.recordGift(sent("9"))).toEqual({
          success: false,
        });
        expect(await service.getCustomGifts()).toEqual([]);

        await rm(join(root, "custom-gifts.json"), { recursive: true });
        // Not within the wait, for any gift
        const save = vi.spyOn(
          JSONManagerService.prototype,
          "saveArbitraryFile",
        );
        now.mockReturnValue(1000 + LOAD_RETRY_MS - 1);
        expect(await service.recordGift(sent("8"))).toEqual({
          success: false,
        });
        expect(save).not.toHaveBeenCalled();

        now.mockReturnValue(1000 + LOAD_RETRY_MS);
        expect((await service.recordGift(sent("9"))).data).toEqual([saved(9)]);
      });
    });
  });

  describe("import", () => {
    it("copies the overlay with its saved settings and serves it", async () => {
      const source = join(root, "source");
      await configurable(source);

      expect(await service.import(source)).toEqual(done);

      const [id] = await readdir(folder);
      expect(stored).toMatchObject([{ id, name: "Title", external: true }]);
      expect(mount).toHaveBeenCalledWith(id, join(folder, id), true);
      const html = await readFile(join(folder, id, "index.html"), "utf-8");
      // What Customize shows, and what loads after a restart
      expect(html).toContain(`window.__OVERLAY_CONFIG__ = {"title":"Saved"}`);
      expect(html).toContain(`window.__OVERLAY_ID__ = "${id}"`);
      // The source is left as it was.
      expect(await readFile(join(source, "index.html"), "utf-8")).toBe(
        `<body>${SETUP}</body>`,
      );
    });

    it("makes a read-only overlay's files writable, so its HTML can be written", async () => {
      const source = join(root, "source");
      await configurable(source);
      const files = ["index.html", "config.yaml"].map((f) => join(source, f));
      await Promise.all(files.map((file) => chmod(file, 0o444)));

      try {
        expect(await service.import(source)).toEqual(done);

        const [id] = await readdir(folder);
        const html = await readFile(join(folder, id, "index.html"), "utf-8");
        expect(html).toContain(`window.__OVERLAY_ID__ = "${id}"`);
        for (const file of ["index.html", "config.yaml"]) {
          const { mode } = await lstat(join(folder, id, file));
          expect(mode & 0o200).toBe(0o200);
        }
      } finally {
        await Promise.all(files.map((file) => chmod(file, 0o644)));
      }
    });

    // Windows has no read-only folders to copy.
    describe.runIf(process.platform !== "win32")(
      "from a read-only folder",
      () => {
        it("makes the copy's folder writable, so its HTML can be written", async () => {
          const source = join(root, "source");
          await configurable(source);
          await chmod(source, 0o555);

          try {
            expect(await service.import(source)).toEqual(done);

            const [id] = await readdir(folder);
            expect((await lstat(join(folder, id))).mode & 0o200).toBe(0o200);
          } finally {
            await chmod(source, 0o755);
          }
        });
      },
    );

    it("leaves out links, so the server can't reach files outside it", async () => {
      const source = join(root, "source");
      await configurable(source);
      const secret = join(root, "secret");
      await overlay(secret, { "key.txt": "private" });
      // Unzipping on macOS or Linux recreates the links a zip holds. A
      // junction needs no admin rights on Windows, elsewhere it's a link.
      await symlink(secret, join(source, "data"), "junction");

      expect(await service.import(source)).toEqual(done);

      const [id] = await readdir(folder);
      expect(await readdir(join(folder, id))).not.toContain("data");
      await server.start();
      try {
        const url = `http://127.0.0.1:${server.getPort()}/${id}`;
        expect((await fetch(`${url}/index.html`)).status).toBe(200);
        expect((await fetch(`${url}/data/key.txt`)).status).toBe(404);
      } finally {
        server.stop();
      }
    });

    it("copies the folder a picked link points to, and leaves it as it was", async () => {
      const real = join(root, "real");
      await configurable(real);
      const picked = join(root, "picked");
      await symlink(real, picked, "junction");

      expect(await service.import(picked)).toEqual(done);

      const [id] = await readdir(folder);
      expect((await lstat(join(folder, id))).isSymbolicLink()).toBe(false);
      expect(await readFile(join(real, "index.html"), "utf-8")).toBe(
        `<body>${SETUP}</body>`,
      );
    });

    // Linking a file needs admin rights on Windows, so this runs elsewhere.
    it.skipIf(process.platform === "win32")(
      "refuses an overlay whose settings are a linked file",
      async () => {
        const source = join(root, "source");
        await overlay(source, {
          "info.yaml": info("Title", true),
          "index.html": `<body>${SETUP}</body>`,
        });
        const outside = join(root, "config.yaml");
        await writeFile(outside, config("Saved"));
        await symlink(outside, join(source, "config.yaml"));

        expect(await service.import(source)).toEqual({
          success: false,
        });
        expect(await readdir(folder)).toEqual([]);
        expect(stored).toEqual([]);
      },
    );

    it("writes settings with dollar signs as they are", async () => {
      const source = join(root, "source");
      await overlay(source, {
        "info.yaml": info("Title", true),
        "config.yaml": config('"Make $$$ now"'),
        "index.html": `<body>${SETUP}</body>`,
      });

      expect(await service.import(source)).toEqual(done);

      const [id] = await readdir(folder);
      const html = await readFile(join(folder, id, "index.html"), "utf-8");
      expect(html).toContain('{"title":"Make $$$ now"}');
    });

    it("gives an overlay without settings its ID", async () => {
      const source = join(root, "source");
      await overlay(source, {
        "info.yaml": info("Clock"),
        "index.html": `<body>${SETUP}</body>`,
      });

      expect(await service.import(source)).toEqual(done);

      const [id] = await readdir(folder);
      const html = await readFile(join(folder, id, "index.html"), "utf-8");
      expect(html).toContain(
        `<script id="tokio-setup"> window.__OVERLAY_ID__ = "${id}"; ${REMOTE_SOCKET} </script>`,
      );
    });

    it("rejects an overlay without the setup block", async () => {
      const source = join(root, "source");
      await overlay(source, {
        "info.yaml": info("Clock"),
        "index.html": "<h1>clock</h1>",
      });

      expect(await service.import(source)).toEqual({ success: false });
      expect(await readdir(folder)).toEqual([]);
      expect(stored).toEqual([]);
    });

    it("logs why it refuses an empty info.yaml", async () => {
      const source = join(root, "source");
      await overlay(source, {
        "info.yaml": "# nothing yet\n",
        "index.html": `<body>${SETUP}</body>`,
      });
      const error = vi.spyOn(Logger, "error");

      expect(await service.import(source)).toEqual({ success: false });
      expect(error).toHaveBeenCalledWith(
        expect.stringContaining("info.yaml"),
        undefined,
        undefined,
      );
    });

    it("rejects a folder that isn't an overlay", async () => {
      const source = join(root, "source");
      await overlay(source, { "index.html": "<p></p>" });

      expect(await service.import(source)).toEqual({ success: false });
      expect(await readdir(folder)).toEqual([]);
      expect(stored).toEqual([]);
    });

    it("keeps and serves the overlay when the store can't be saved", async () => {
      const source = join(root, "source");
      await configurable(source);
      writes = false;

      expect(await service.import(source)).toEqual({
        success: true,
        saved: false,
      });

      const [id] = await readdir(folder);
      expect(stored).toMatchObject([{ id }]);
      expect(service.getOverlays()).toMatchObject([{ id }]);
    });

    it("removes the copy when its HTML can't be written", async () => {
      const source = join(root, "source");
      await configurable(source);
      vi.mocked(processHTML).mockResolvedValueOnce({ success: false });

      expect(await service.import(source)).toEqual({ success: false });
      expect(await readdir(folder)).toEqual([]);
      expect(mount).not.toHaveBeenCalled();
    });
  });

  describe("remove", () => {
    it("deletes an imported overlay and stops serving it", async () => {
      const source = join(root, "source");
      await configurable(source);
      await service.import(source);
      const [id] = await readdir(folder);

      expect(await service.remove(id)).toEqual(done);

      expect(await readdir(folder)).toEqual([]);
      expect(stored).toEqual([]);
      expect(unmount).toHaveBeenCalledWith(id);
      expect(service.getOverlays()).toEqual([]);
    });

    it("refuses an id that isn't stored", async () => {
      await configurable(join(folder, "title"));

      expect(await service.remove("..")).toMatchObject({ success: false });
      expect(await service.remove("title")).toMatchObject({ success: false });

      expect(await readdir(root)).toContain("overlays");
      expect(await readdir(folder)).toEqual(["title"]);
      expect(unmount).not.toHaveBeenCalled();
    });

    it("deletes it even when the store can't be saved", async () => {
      await configurable(join(folder, "title"));
      stored = [{ id: "title", name: "Title", version: "1.0.0", config: true }];
      writes = false;

      expect(await service.remove("title")).toEqual({
        success: true,
        saved: false,
      });
      expect(await readdir(folder)).toEqual([]);
      expect(stored).toEqual([]);
    });

    it("keeps the overlay whole when its folder stays held", async () => {
      const source = join(root, "source");
      await configurable(source);
      await service.import(source);
      const [id] = await readdir(folder);
      const files = await readdir(join(folder, id));
      // renameWithRetry's 5 retries and its last try
      const busy = Object.assign(new Error("EBUSY"), { code: "EBUSY" });
      for (let i = 0; i < 6; i++) vi.mocked(rename).mockRejectedValueOnce(busy);

      expect(await service.remove(id)).toEqual({ success: false });

      expect(stored).toMatchObject([{ id }]);
      expect(unmount).not.toHaveBeenCalled();
      expect(service.getOverlays()).toMatchObject([{ id }]);
      expect(await readdir(folder)).toEqual([id]);
      expect(await readdir(join(folder, id))).toEqual(files);
    });

    it("deletes an official overlay", async () => {
      await configurable(join(folder, "title"));
      stored = [{ id: "title", name: "Title", version: "1.0.0", config: true }];

      expect(await service.remove("title")).toEqual(done);

      expect(await readdir(folder)).toEqual([]);
      expect(stored).toEqual([]);
      expect(unmount).toHaveBeenCalledWith("title");
    });
  });

  describe("getCatalog", () => {
    it("reads the catalog again only after a while", async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      const fetchMock = publish(release("1.0.0"));

      expect(await service.getCatalog()).toEqual({
        success: true,
        data: [release("1.0.0").entry],
      });
      await service.getCatalog();
      expect(fetchMock).toHaveBeenCalledOnce();

      vi.setSystemTime(Date.now() + CATALOG_TTL_MS);
      await service.getCatalog();
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it("reads it once for calls that come together", async () => {
      const fetchMock = publish(release("1.0.0"));

      const [a, b] = await Promise.all([
        service.getCatalog(),
        service.getCatalog(),
      ]);

      expect(a).toEqual(b);
      expect(a.success).toBe(true);
      expect(fetchMock).toHaveBeenCalledOnce();
    });

    it("tries again after a failure", async () => {
      const fetchMock = vi.fn(async () => {
        throw new TypeError("fetch failed");
      });
      vi.stubGlobal("fetch", fetchMock);

      expect(await service.getCatalog()).toEqual({ success: false });
      expect(await service.getCatalog()).toEqual({ success: false });
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
  });

  describe("installFromCatalog", () => {
    const dir = () => join(folder, "gift-jar");

    it("serves an official overlay under its catalog id", async () => {
      publish(release("1.0.0"));

      expect(await service.installFromCatalog("gift-jar")).toEqual(done);

      expect(await readdir(folder)).toEqual(["gift-jar"]);
      expect(stored).toEqual([
        {
          id: "gift-jar",
          name: "Gift Jar",
          version: "1.0.0",
          config: true,
          external: false,
        },
      ]);
      expect(mount).toHaveBeenCalledExactlyOnceWith("gift-jar", dir(), true);
      const html = await readFile(join(dir(), "index.html"), "utf-8");
      expect(html).toContain(`window.__OVERLAY_ID__ = "gift-jar"`);
      expect(html).toContain(`window.__OVERLAY_CONFIG__ = {"title":"Hello"}`);
    });

    it("updates an installed overlay and keeps its settings", async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      publish(release("1.0.0", { "old.js": "1" }));
      await service.installFromCatalog("gift-jar");
      const saved = (await service.getConfig("gift-jar")).data!;
      const field = saved.fields[0];
      if (field.type !== "input") throw new Error("Expected an input field");
      field.attributes.value = "Mine";
      await service.saveConfig("gift-jar", saved);
      mount.mockClear();

      vi.setSystemTime(Date.now() + CATALOG_TTL_MS);
      publish(release("1.0.1", { "new.js": "2" }));
      // It reads the saved settings inside the overlay's lock, so it finishes
      // only when that read doesn't wait on the lock.
      expect(await service.installFromCatalog("gift-jar")).toEqual(done);

      // No staging folder or old copy is left.
      expect(await readdir(folder)).toEqual(["gift-jar"]);
      expect((await readdir(dir())).sort()).toEqual([
        "config.yaml",
        "index.html",
        "info.yaml",
        "new.js",
      ]);
      expect(stored).toMatchObject([{ id: "gift-jar", version: "1.0.1" }]);
      expect(service.getOverlays()).toMatchObject([
        { id: "gift-jar", version: "1.0.1", external: false },
      ]);
      expect(mount).not.toHaveBeenCalled();
      expect(
        (await service.getConfig("gift-jar")).data!.fields[0].attributes.value,
      ).toBe("Mine");
      expect(await readFile(join(dir(), "index.html"), "utf-8")).toContain(
        `window.__OVERLAY_CONFIG__ = {"title":"Mine"}`,
      );
    });

    describe("when an update can't be moved in", () => {
      beforeEach(async () => {
        vi.useFakeTimers({ toFake: ["Date"] });
        publish(release("1.0.0"));
        await service.installFromCatalog("gift-jar");
      });

      // Updates to 1.0.1 while the renames after the kept settings', the new
      // HTML's and the installed version's fail
      const updateFailing = async (...errors: Error[]) => {
        vi.setSystemTime(Date.now() + CATALOG_TTL_MS);
        publish(release("1.0.1", { "new.js": "2" }));
        const fs =
          await vi.importActual<typeof import("node:fs/promises")>(
            "node:fs/promises",
          );
        const renames = vi
          .mocked(rename)
          .mockImplementationOnce(fs.rename)
          .mockImplementationOnce(fs.rename)
          .mockImplementationOnce(fs.rename);
        for (const error of errors) renames.mockRejectedValueOnce(error);
        return service.installFromCatalog("gift-jar");
      };

      it("puts the installed version back", async () => {
        const config = () => readFile(join(dir(), "config.yaml"), "utf-8");
        const installed = await config();

        expect(await updateFailing(new Error("EPERM"))).toEqual({
          success: false,
        });

        expect(await readdir(folder)).toEqual(["gift-jar"]);
        expect(await readdir(dir())).not.toContain("new.js");
        expect(await config()).toBe(installed);
        expect(stored).toMatchObject([{ id: "gift-jar", version: "1.0.0" }]);
      });

      it("tries again while the folder is held", async () => {
        const busy = Object.assign(new Error("EBUSY"), { code: "EBUSY" });

        expect(await updateFailing(busy)).toEqual(done);
        expect(await readdir(folder)).toEqual(["gift-jar"]);
        expect(await readdir(dir())).toContain("new.js");
      });

      it("keeps the installed version when it stays held", async () => {
        vi.setSystemTime(Date.now() + CATALOG_TTL_MS);
        publish(release("1.0.1", { "new.js": "2" }));
        const fs =
          await vi.importActual<typeof import("node:fs/promises")>(
            "node:fs/promises",
          );
        const files = await readdir(dir());
        // The kept settings' and the new HTML's renames, then the installed
        // version's: renameWithRetry's 5 retries and its last try
        const busy = Object.assign(new Error("EBUSY"), { code: "EBUSY" });
        const renames = vi
          .mocked(rename)
          .mockImplementationOnce(fs.rename)
          .mockImplementationOnce(fs.rename);
        for (let i = 0; i < 6; i++) renames.mockRejectedValueOnce(busy);

        expect(await service.installFromCatalog("gift-jar")).toEqual({
          success: false,
        });

        // The last try moved the installed version, never the new one
        expect(renames.mock.lastCall?.[0]).toBe(dir());
        expect(await readdir(folder)).toEqual(["gift-jar"]);
        expect(await readdir(dir())).toEqual(files);
        expect(stored).toMatchObject([{ id: "gift-jar", version: "1.0.0" }]);
      });

      it("logs where the installed version is when it can't be put back", async () => {
        const error = vi.spyOn(Logger, "error");

        await updateFailing(new Error("EPERM"), new Error("EBUSY"));

        const [old] = (await readdir(folder)).filter((f) =>
          f.startsWith(".old-"),
        );
        expect(error).toHaveBeenCalledWith(
          expect.stringContaining(join(folder, old)),
          undefined,
          expect.objectContaining({ message: "EBUSY" }),
        );
      });
    });

    it("leaves nothing behind when the download doesn't match", async () => {
      const broken = release("1.0.0");
      broken.entry.sha256 = "0".repeat(64);
      publish(broken);

      expect(await service.installFromCatalog("gift-jar")).toEqual({
        success: false,
      });

      expect(await readdir(folder)).toEqual([]);
      expect(stored).toEqual([]);
      expect(mount).not.toHaveBeenCalled();
    });

    it("refuses a download that isn't a valid overlay", async () => {
      publish(release("1.0.0", { "index.html": "<body></body>" }));

      expect(await service.installFromCatalog("gift-jar")).toEqual({
        success: false,
      });
      expect(await readdir(folder)).toEqual([]);
    });

    it("fails for an overlay that isn't in the catalog", async () => {
      publish(release("1.0.0"));

      expect(await service.installFromCatalog("top-likes")).toEqual({
        success: false,
      });
      expect(await readdir(folder)).toEqual([]);
    });

    it("serves the install when the store can't be saved", async () => {
      publish(release("1.0.0"));
      writes = false;

      expect(await service.installFromCatalog("gift-jar")).toEqual({
        success: true,
        saved: false,
      });
      expect(stored).toMatchObject([{ id: "gift-jar" }]);
      expect(mount).toHaveBeenCalledOnce();
    });

    it("doesn't put back an overlay removed while its update downloaded", async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      publish(release("1.0.0"));
      await service.installFromCatalog("gift-jar");
      vi.setSystemTime(Date.now() + CATALOG_TTL_MS);
      const fetchMock = publish(release("1.0.1"));
      const serve = fetchMock.getMockImplementation()!;
      let resume!: () => void;
      const held = new Promise<void>((resolve) => (resume = resolve));
      fetchMock.mockImplementation(async (url: string) => {
        if (url !== CATALOG_URL) await held;
        return serve(url);
      });

      const update = service.installFromCatalog("gift-jar");
      await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
      expect(await service.remove("gift-jar")).toEqual(done);
      resume();

      expect(await update).toEqual({ success: false });
      expect(await readdir(folder)).toEqual([]);
      expect(stored).toEqual([]);
      expect(service.getOverlays()).toEqual([]);
    });

    it("installs once when asked twice at the same time", async () => {
      const fetchMock = publish(release("1.0.0"));

      const results = await Promise.all([
        service.installFromCatalog("gift-jar"),
        service.installFromCatalog("gift-jar"),
      ]);

      expect(results).toEqual([done, done]);
      expect(stored).toHaveLength(1);
      // The catalog, then the zip
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
  });

  describe("updateAll", () => {
    const none: OverlayUpdates = {
      updated: [],
      breaking: [],
      failed: [],
      saved: true,
    };

    // Installs the releases, then makes the next catalog read a new one
    const installed = async (...releases: ReturnType<typeof release>[]) => {
      vi.useFakeTimers({ toFake: ["Date"] });
      publish(...releases);
      for (const r of releases) {
        await service.installFromCatalog(r.entry.id);
      }
      vi.setSystemTime(Date.now() + CATALOG_TTL_MS);
    };

    it("installs a minor update and leaves a breaking one", async () => {
      await installed(release("1.0.0"), release("1.0.0", {}, "top-likes"));
      const minor = release("1.1.0");
      const major = release("2.0.0", {}, "top-likes");
      publish(minor, major, release("1.0.0", {}, "now-playing"));
      const info = vi.spyOn(Logger, "info");

      expect(await service.updateAll()).toEqual({
        ...none,
        updated: [minor.entry],
        breaking: [major.entry],
      });

      // Overlays that aren't installed stay that way
      expect(stored).toMatchObject([
        { id: "gift-jar", version: "1.1.0" },
        { id: "top-likes", version: "1.0.0" },
      ]);
      expect(info).toHaveBeenCalledExactlyOnceWith(
        "<Overlays> Updated overlay gift-jar to version 1.1.0 automatically.",
        undefined, // the test sets no log file
      );
    });

    it("reports an update it couldn't install", async () => {
      await installed(release("1.0.0"));
      const broken = release("1.0.1");
      broken.entry.sha256 = "0".repeat(64);
      publish(broken);

      expect(await service.updateAll()).toEqual({
        ...none,
        failed: [broken.entry],
      });
      expect(stored).toMatchObject([{ id: "gift-jar", version: "1.0.0" }]);
    });

    it("reports an update the store couldn't save", async () => {
      await installed(release("1.0.0"));
      const update = release("1.0.1");
      publish(update);
      writes = false;

      expect(await service.updateAll()).toEqual({
        ...none,
        updated: [update.entry],
        saved: false,
      });
    });

    it("installs the version it judged when the catalog changes meanwhile", async () => {
      await installed(release("1.0.0"));
      const minor = release("1.0.1");
      const major = release("2.0.0");
      publish(minor, major);
      const getCatalog = vi
        .spyOn(service, "getCatalog")
        .mockResolvedValueOnce({ success: true, data: [minor.entry] })
        .mockResolvedValue({ success: true, data: [major.entry] });

      expect(await service.updateAll()).toEqual({
        ...none,
        updated: [minor.entry],
      });
      expect(getCatalog).toHaveBeenCalledOnce();
      expect(stored).toMatchObject([{ id: "gift-jar", version: "1.0.1" }]);
    });

    it("does nothing without a catalog", async () => {
      await installed(release("1.0.0"));
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => {
          throw new TypeError("fetch failed");
        }),
      );

      expect(await service.updateAll()).toEqual(none);
    });

    describe("setAutoUpdate", () => {
      afterEach(() => service.dispose());

      it("runs after startup and then on an interval while auto is on", async () => {
        vi.useFakeTimers();
        const updates = { ...none, updated: [release("1.0.1").entry] };
        const updateAll = vi
          .spyOn(service, "updateAll")
          .mockResolvedValue(updates);
        const listener = vi.fn();
        service.onUpdates(listener);

        service.setAutoUpdate(true);
        expect(updateAll).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(STARTUP_DELAY_MS);
        expect(updateAll).toHaveBeenCalledTimes(1);
        expect(listener).toHaveBeenCalledExactlyOnceWith(updates);
        await vi.advanceTimersByTimeAsync(CHECK_INTERVAL_MS - STARTUP_DELAY_MS);
        expect(updateAll).toHaveBeenCalledTimes(2);

        service.setAutoUpdate(false);
        await vi.advanceTimersByTimeAsync(CHECK_INTERVAL_MS * 2);
        expect(updateAll).toHaveBeenCalledTimes(2);
      });

      it("doesn't run when auto is off or after dispose", async () => {
        vi.useFakeTimers();
        const updateAll = vi.spyOn(service, "updateAll");

        service.setAutoUpdate(false);
        await vi.advanceTimersByTimeAsync(CHECK_INTERVAL_MS);
        service.setAutoUpdate(true);
        service.dispose();
        await vi.advanceTimersByTimeAsync(CHECK_INTERVAL_MS);

        expect(updateAll).not.toHaveBeenCalled();
      });

      it("holds a quit while a pass runs", async () => {
        vi.useFakeTimers();
        let finish!: (updates: OverlayUpdates) => void;
        vi.spyOn(service, "updateAll").mockReturnValue(
          new Promise((resolve) => (finish = resolve)),
        );
        const listener = vi.fn();
        service.onUpdates(listener);

        service.setAutoUpdate(true);
        await vi.advanceTimersByTimeAsync(STARTUP_DELAY_MS);
        expect(hasPending()).toBe(true);

        finish(none);
        await vi.waitFor(() => expect(listener).toHaveBeenCalledWith(none));
        expect(hasPending()).toBe(false);
      });
    });
  });

  it("saves a config into the overlay's HTML and config file", async () => {
    await configurable(join(folder, "title"));
    stored = [{ id: "title", name: "Title", version: "1.0.0", config: true }];
    const res = await service.getConfig("title");
    const field = res.data!.fields[0];
    if (field.type !== "input") throw new Error("Expected an input field");
    field.attributes.value = "Changed";

    expect(await service.saveConfig("title", res.data!)).toEqual({
      success: true,
      data: { title: "Changed" },
    });
    expect(
      await readFile(join(folder, "title", "index.html"), "utf-8"),
    ).toContain(`window.__OVERLAY_CONFIG__ = {"title":"Changed"}`);
    expect((await service.getConfig("title")).data).toEqual(res.data);
  });

  describe("chatCommands", () => {
    // social-links' command, a table of more, and info.yaml's fixed one
    const commandsConfig = (command: string) =>
      [
        "sections:",
        "  - { name: Main, id: main }",
        "fields:",
        "  - name: Command",
        "    id: command",
        "    section: main",
        "    type: input",
        `    attributes: { mode: text, command: true, value: "${command}", default: "!socials" }`,
        "  - name: Title",
        "    id: title",
        "    section: main",
        "    type: input",
        "    attributes: { mode: text, value: Hello, default: Hello }",
        "  - name: Links",
        "    id: links",
        "    section: main",
        "    type: table",
        "    attributes:",
        "      columns:",
        '        - { name: Command, id: cmd, type: input, attributes: { mode: text, command: true, default: "" } }',
        '        - { name: Label, id: label, type: input, attributes: { mode: text, default: "" } }',
        '      value: [{ cmd: "!discord", label: Discord }, { cmd: "", label: Empty }]',
        "      default: []",
      ].join("\n");
    const commandsInfo = `${info("Links", true)}commands: ["!links"]\n`;
    const commandsOverlay = (dir: string) =>
      overlay(dir, {
        "info.yaml": commandsInfo,
        "config.yaml": commandsConfig("!socials"),
        "index.html": `<body>${SETUP}</body>`,
      });

    it("collects info.yaml's commands and the marked fields' values at load", async () => {
      await commandsOverlay(join(folder, "links"));
      await configurable(join(folder, "title"));
      stored = [
        { id: "links", name: "Links", version: "1.0.0", config: true },
        { id: "title", name: "Title", version: "1.0.0", config: true },
      ];

      await service.load(gifts);

      expect(service.chatCommands()).toEqual([
        "!links",
        "!socials",
        "!discord",
      ]);
    });

    it("follows a save, and forgets a removed overlay", async () => {
      await commandsOverlay(join(folder, "links"));
      stored = [{ id: "links", name: "Links", version: "1.0.0", config: true }];
      await service.load(gifts);
      const changed = (await service.getConfig("links")).data!;
      const field = changed.fields[0];
      if (field.type !== "input") throw new Error("Expected an input field");
      field.attributes.value = "!redes";

      await service.saveConfig("links", changed);
      expect(service.chatCommands()).toEqual(["!links", "!redes", "!discord"]);

      await service.remove("links");
      expect(service.chatCommands()).toEqual([]);
    });

    it("adds an imported overlay's", async () => {
      const source = join(root, "source");
      await commandsOverlay(source);

      await service.import(source);

      expect(service.chatCommands()).toEqual([
        "!links",
        "!socials",
        "!discord",
      ]);
    });

    it("follows an install and its update", async () => {
      const files = (command: string) => ({
        "info.yaml": `name: Gift Jar\nversion: 1.0.0\nconfig: true\ncommands: ["!jar"]\n`,
        "config.yaml": commandsConfig(command),
      });
      publish(release("1.0.0", files("!socials")));
      await service.installFromCatalog("gift-jar");
      expect(service.chatCommands()).toEqual(["!jar", "!socials", "!discord"]);

      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(Date.now() + CATALOG_TTL_MS);
      publish(
        release("1.0.1", {
          ...files("!socials"),
          "info.yaml": `name: Gift Jar\nversion: 1.0.1\nconfig: true\n`,
        }),
      );
      await service.installFromCatalog("gift-jar");
      // The saved settings stay, info.yaml's command went with the update
      expect(service.chatCommands()).toEqual(["!socials", "!discord"]);
    });
  });

  it("saves the installed version's fields with the dialog's values", async () => {
    const dir = join(folder, "title");
    await configurable(dir);
    stored = [{ id: "title", name: "Title", version: "1.0.0", config: true }];
    const installed = (await service.getConfig("title")).data!;
    // A dialog opened on an older version: another section and field.
    const old = structuredClone(installed);
    old.sections.push({ name: "Old", id: "old" });
    old.fields.push({
      ...structuredClone(old.fields[0]),
      name: "Gone",
      id: "gone",
      section: "old",
    });
    const field = old.fields[0];
    if (field.type !== "input") throw new Error("Expected an input field");
    field.attributes.value = "Changed";

    expect(await service.saveConfig("title", old)).toEqual({
      success: true,
      data: { title: "Changed" },
    });
    const expected = structuredClone(installed);
    expected.fields[0].attributes.value = "Changed";
    expect((await service.getConfig("title")).data).toEqual(expected);
    expect(await readFile(join(dir, "index.html"), "utf-8")).toContain(
      `window.__OVERLAY_CONFIG__ = {"title":"Changed"}`,
    );
  });

  it("refuses to get or save the config of an id that isn't stored", async () => {
    const dir = join(folder, "title");
    await configurable(dir);
    const read = () =>
      Promise.all(
        ["index.html", "config.yaml"].map((f) =>
          readFile(join(dir, f), "utf-8"),
        ),
      );
    const before = await read();
    stored = [{ id: "title", name: "Title", version: "1.0.0", config: true }];
    const saved = (await service.getConfig("title")).data!;
    stored = [];
    const warn = vi.spyOn(Logger, "warn");
    const error = vi.spyOn(Logger, "error");

    for (const id of ["..", "title"]) {
      expect(await service.getConfig(id)).toEqual({ success: false });
      expect(await service.saveConfig(id, saved)).toEqual({
        success: false,
      });
    }
    expect(await read()).toEqual(before);
    // The handlers log the failure
    expect(warn).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });

  it("fails to get the config of a missing overlay", async () => {
    expect(await service.getConfig("missing")).toEqual({
      success: false,
      data: undefined,
    });
  });

  it("refuses to save settings for an overlay without them", async () => {
    await configurable(join(folder, "title"));
    stored = [{ id: "title", name: "Title", version: "1.0.0", config: true }];
    const settings = (await service.getConfig("title")).data!;
    await overlay(join(folder, "clock"), {
      "info.yaml": info("Clock"),
      "index.html": `<body>${SETUP}</body>`,
    });
    stored.push({
      id: "clock",
      name: "Clock",
      version: "1.0.0",
      config: false,
    });
    const save = vi.spyOn(YAMLManagerService.prototype, "saveFile");

    expect(await service.saveConfig("clock", settings)).toEqual({
      success: false,
    });
    expect(save).not.toHaveBeenCalled();
  });

  it("samples every live event for tests", () => {
    const types = service.getTestPayloads("a", ["tiktok"]).map((p) => p.type);

    expect(types).toContain(TOKIO_EVENTS.CHAT);
    expect(types).not.toContain(TOKIO_EVENTS.CONNECTED);
    expect(types).not.toContain(TOKIO_EVENTS.DISCONNECTED);
    expect(types).not.toContain(TOKIO_EVENTS.MUSIC_PROCCESS_ENDED);
  });

  it("carries each overlay's test LIVE on from its last test", () => {
    // Who joined at a test, and every viewer its events come from
    const test = (id: string, platforms: Platform[] = ["tiktok", "twitch"]) => {
      const payloads = service.getTestPayloads(id, platforms);
      const join = payloads.find((p) => p.type === TOKIO_EVENTS.MEMBER_JOIN);
      // Twitch's events come from viewers of their own
      const viewers = payloads.flatMap((p) =>
        p.type !== "tokio:config" &&
        p.data &&
        "user" in p.data &&
        (p.data.user.platform ?? "tiktok") === "tiktok"
          ? [p.data.user.handle]
          : [],
      );
      return { joined: join!.data.user.handle, viewers: new Set(viewers) };
    };

    const first = test("a");
    const second = test("a");
    const other = test("b");

    // A new viewer joins the one already there.
    expect(second.joined).not.toBe(first.joined);
    expect([first.joined, second.joined]).toEqual(
      expect.arrayContaining([...second.viewers]),
    );
    // Another overlay's test LIVE starts with its own first viewer.
    expect([...other.viewers]).toEqual([other.joined]);
    // So do other platforms, as after a profile switch.
    const switched = test("a", ["tiktok"]);
    expect([...switched.viewers]).toEqual([switched.joined]);
    expect(test("a").joined).not.toBe(second.joined);
  });

  describe("test overlays", () => {
    it("creates a named id and removes it", async () => {
      const created = await service.createTestOverlay("  Gift goal  ");

      expect(created.success).toBe(true);
      expect(created.data).toEqual([
        { id: expect.any(String), name: "Gift goal" },
      ]);
      expect(service.getTestOverlays()).toEqual(created.data);

      const removed = await service.removeTestOverlay(created.data![0].id);

      expect(removed).toEqual({ ...done, data: [] });
    });

    it("keeps the change when the store can't be saved", async () => {
      writes = false;

      const created = await service.createTestOverlay("Gift goal");
      expect(created).toEqual({
        success: true,
        saved: false,
        data: [{ id: expect.any(String), name: "Gift goal" }],
      });

      expect(await service.removeTestOverlay(created.data![0].id)).toEqual({
        success: true,
        saved: false,
        data: [],
      });
    });

    it("rejects an empty name", async () => {
      expect(await service.createTestOverlay("   ")).toEqual({
        success: false,
      });
      expect(service.getTestOverlays()).toEqual([]);
    });

    it("sends every test payload to the id", () => {
      sendToClient.mockReturnValue(true);

      expect(service.sendTestEvents("dev", ["kick"])).toEqual({
        success: true,
      });

      const sent = sendToClient.mock.calls;
      expect(sent.every(([id]) => id === "dev")).toBe(true);
      expect(sent.map(([, p]) => p.type)).toEqual(
        service.getTestPayloads("dev", ["kick"]).map((p) => p.type),
      );
    });

    it("fails when no overlay is connected with the id", () => {
      expect(service.sendTestEvents("dev", ["tiktok"])).toEqual({
        success: false,
      });
    });
  });
});
