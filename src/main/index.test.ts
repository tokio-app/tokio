import { APP_EVENTS_RESPONSE, FEEDBACK_CODES } from "@/common/types";
import { PREVIEW_MUTE } from "@/common/util";
import type { AppHandlerVariables } from "@/types";
import { app, Menu, net, protocol, windows } from "@test/electron";
import { adblockScheme } from "@tokioapp/adblock";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const services: Record<string, any> = {};
  // A service class that keeps its instance in `services`
  const service = (name: string) =>
    class {
      initialize = vi.fn();
      dispose = vi.fn();
      constructor() {
        services[name] = this;
      }
    };
  return { services, service, deps: null as AppHandlerVariables | null };
});

vi.mock("@/services/alerts", () => ({
  AlertsService: mocks.service("alerts"),
}));
vi.mock("@/services/tts", () => ({ TTSService: mocks.service("tts") }));
vi.mock("@/services/music", () => ({ MusicService: mocks.service("music") }));
vi.mock("@/services/server", () => ({
  ServerService: mocks.service("server"),
}));
vi.mock("@/services/overlay", () => ({
  OverlayService: mocks.service("overlay"),
}));
vi.mock("@/services/url", () => ({ URLManagerService: mocks.service("url") }));
vi.mock("@/services/json", () => ({
  JSONManagerService: mocks.service("json"),
}));
vi.mock("@/services/path", () => ({
  PathManagerService: mocks.service("path"),
}));
vi.mock("@/services/connector", () => ({
  ConnectorService: mocks.service("connector"),
}));
vi.mock("@/services/store", () => ({
  StoreManagerService: mocks.service("store"),
}));
vi.mock("@/services/yaml", () => ({
  YAMLManagerService: mocks.service("yaml"),
}));
vi.mock("@/services/licenses", () => ({
  LicensesService: mocks.service("licenses"),
}));
vi.mock("@/services/updater", () => ({
  UpdaterService: mocks.service("updater"),
}));
vi.mock("./handler", () => ({
  default: class {
    init = vi.fn(async () => {});
    constructor(deps: AppHandlerVariables) {
      mocks.deps = deps;
    }
  },
}));
vi.mock("./events", () => ({ default: { getEvents: () => [] } }));

// A UTF-8 byte order mark
const BOM = "\uFEFF";

// What the entry point adds to the process, kept apart from the runner's
let fatal: {
  exception?: NodeJS.UncaughtExceptionListener;
  rejection?: NodeJS.UnhandledRejectionListener;
} = {};

// Runs the entry point as Electron does
async function load() {
  vi.resetModules();
  const exceptions = process.listeners("uncaughtExceptionMonitor");
  const rejections = process.listeners("unhandledRejection");
  await import("./index");
  fatal = {
    exception: process
      .listeners("uncaughtExceptionMonitor")
      .find((listener) => !exceptions.includes(listener)),
    rejection: process
      .listeners("unhandledRejection")
      .find((listener) => !rejections.includes(listener)),
  };
}

// Runs the entry point until the app is ready and its windows are open
async function start() {
  await load();
  await vi.waitFor(() => expect(windows()).toHaveLength(2));
  const [splash, win] = windows();
  return { splash, win };
}

describe("main process entry", () => {
  afterEach(() => {
    if (fatal.exception)
      process.off("uncaughtExceptionMonitor", fatal.exception);
    if (fatal.rejection) process.off("unhandledRejection", fatal.rejection);
    fatal = {};
    vi.unstubAllEnvs();
  });

  it("registers its schemes before the app is ready", async () => {
    await start();

    expect(protocol.registerSchemesAsPrivileged).toHaveBeenCalledWith([
      {
        scheme: "local-resource",
        privileges: { corsEnabled: true, supportFetchAPI: true, stream: true },
      },
      // Videos play from it
      { scheme: "tokio-media", privileges: { stream: true } },
      // Only YouTube's player handles it, and the ad blocker's stand-ins
      // need its privileges
      adblockScheme,
    ]);
    expect(
      protocol.registerSchemesAsPrivileged.mock.invocationCallOrder[0],
    ).toBeLessThan(app.whenReady.mock.invocationCallOrder[0]);
  });

  it("turns off the menu's zoom once the app is ready", async () => {
    const zoomIn = { role: "zoomIn", enabled: true };
    const reload = { role: "reload", enabled: true };
    Menu.getApplicationMenu.mockReturnValue(
      Menu.buildFromTemplate([zoomIn, reload]),
    );
    await start();

    // Reload stays while unpackaged, for development
    expect([zoomIn.enabled, reload.enabled]).toEqual([false, true]);
  });

  it("opens the splash and the main window with the preload", async () => {
    const { splash, win } = await start();

    expect(splash.options).toMatchObject({
      width: 600,
      height: 400,
      show: false,
    });
    expect(win.options).toMatchObject({
      width: 1200,
      height: 800,
      show: false,
      webPreferences: {
        preload: expect.stringMatching(/preload[\\/]index\.cjs$/),
        // Never a background page, minimized or in the tray
        backgroundThrottling: false,
      },
    });
    // Electron sandboxes the page unless told not to.
    expect(win.options.webPreferences).not.toHaveProperty("sandbox");
    // In main's language: English, with nothing saved on an English system
    expect(splash.loadFile).toHaveBeenCalledWith(
      expect.stringMatching(/renderer[\\/]splash\.html$/),
      { query: { lang: "en" } },
    );
    expect(win.loadFile).toHaveBeenCalledWith(
      expect.stringMatching(/renderer[\\/]index\.html$/),
      { query: { lang: "en" } },
    );
    expect(mocks.deps).toMatchObject({ app, win, splash });
  });

  it("opens the windows in the language saved in the store file", async () => {
    const home = await mkdtemp(join(tmpdir(), "tokio-test-"));
    try {
      await mkdir(join(home, ".tokio", "settings"), { recursive: true });
      // Saved with a BOM, which the store reads too
      await writeFile(
        join(home, ".tokio", "settings", "tokio.json"),
        `${BOM}${JSON.stringify({ settings: { language: "es-419" } })}`,
      );
      app.getPath.mockImplementation((name: string) =>
        name === "home" ? home : `/fake/${name}`,
      );

      const { splash, win } = await start();

      for (const window of [splash, win]) {
        expect(window.loadFile).toHaveBeenCalledWith(expect.any(String), {
          query: { lang: "es-419" },
        });
      }
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });

  describe("overlay previews", () => {
    let folder: string;

    beforeEach(async () => {
      folder = await mkdtemp(join(tmpdir(), "tokio-test-"));
      await mkdir(join(folder, "overlays", "gift-jar"), { recursive: true });
      await writeFile(join(folder, "overlays", "gift-jar", "main.js"), "");
      await writeFile(join(folder, "secret.txt"), "");
    });

    afterEach(async () => {
      await rm(folder, { recursive: true, force: true });
    });

    const request = (file: string) =>
      new Request(
        pathToFileURL(file).href.replace(/^file:/, "local-resource:"),
      );

    it("serves files from the overlays folder with CORS", async () => {
      await start();
      mocks.services.path.folders = {
        overlaysFolder: join(folder, "overlays"),
      };
      net.fetch.mockResolvedValue(new Response("export {}"));
      const [scheme, handle] = protocol.handle.mock.calls[0];
      const file = join(folder, "overlays", "gift-jar", "main.js");

      const res = await handle(request(file));

      expect(scheme).toBe("local-resource");
      expect(net.fetch).toHaveBeenCalledWith(pathToFileURL(file).href);
      expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
      expect(await res.text()).toBe("export {}");
    });

    it("leaves the background out of a transparent preview", async () => {
      await start();
      mocks.services.path.folders = {
        overlaysFolder: join(folder, "overlays"),
      };
      const [, handle] = protocol.handle.mock.calls[0];
      const file = join(folder, "overlays", "gift-jar", "index.html");
      const url = pathToFileURL(file).href.replace(/^file:/, "local-resource:");

      net.fetch.mockResolvedValueOnce(new Response("<p>Jar</p>"));
      const opaque = await (await handle(new Request(url))).text();
      net.fetch.mockResolvedValueOnce(new Response("<p>Jar</p>"));
      const clear = await (
        await handle(new Request(`${url}?transparent`))
      ).text();

      expect(opaque).toContain("background-color");
      expect(clear).not.toContain("background-color");
      expect(clear).toContain("overflow:hidden");
    });

    it("mutes a preview that asks for it, and no other", async () => {
      await start();
      mocks.services.path.folders = {
        overlaysFolder: join(folder, "overlays"),
      };
      net.fetch.mockImplementation(async () => new Response("<p>Jar</p>"));
      const [, handle] = protocol.handle.mock.calls[0];
      const file = join(folder, "overlays", "gift-jar", "index.html");
      const url = pathToFileURL(file).href.replace(/^file:/, "local-resource:");
      const page = async (asks: string) =>
        (await handle(new Request(`${url}${asks}`))).text();

      expect(await page("?muted")).toContain(PREVIEW_MUTE);
      expect(await page("?transparent&muted")).toContain(PREVIEW_MUTE);
      expect(await page("?transparent")).not.toContain(PREVIEW_MUTE);
    });

    // Without the part a player asks for, a long sound's length is Infinity
    it("serves an overlay's own sounds and videos in parts, with CORS", async () => {
      await start();
      mocks.services.path.folders = {
        overlaysFolder: join(folder, "overlays"),
      };
      const [, handle] = protocol.handle.mock.calls[0];
      const file = join(folder, "overlays", "gift-jar", "ding.mp3");
      await writeFile(file, "0123456789");

      const res = await handle(
        new Request(
          pathToFileURL(file).href.replace(/^file:/, "local-resource:"),
          { headers: { Range: "bytes=2-4" } },
        ),
      );

      expect(res.status).toBe(206);
      expect(res.headers.get("Content-Range")).toBe("bytes 2-4/10");
      expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
      expect(await res.text()).toBe("234");
    });

    it("refuses anything outside it", async () => {
      await start();
      mocks.services.path.folders = {
        overlaysFolder: join(folder, "overlays"),
      };
      const [, handle] = protocol.handle.mock.calls[0];

      const res = await handle(request(join(folder, "secret.txt")));

      expect(res.status).toBe(404);
      expect(net.fetch).not.toHaveBeenCalled();
    });
  });

  describe("media thumbnails", () => {
    const media = join("tokio-data", "media");

    it("serves the media library, with the request's range", async () => {
      await start();
      mocks.services.path.folders = { mediaFolder: media };
      net.fetch.mockResolvedValue(new Response("png"));
      const [scheme, handle] = protocol.handle.mock.calls[1];
      const req = new Request("tokio-media:///c0ffee.png", {
        headers: { Range: "bytes=0-" },
      });

      const res = await handle(req);

      expect(scheme).toBe("tokio-media");
      expect(net.fetch).toHaveBeenCalledWith(
        pathToFileURL(join(media, "c0ffee.png")).href,
        { headers: req.headers },
      );
      expect(await res.text()).toBe("png");
    });

    it("refuses anything else", async () => {
      await start();
      mocks.services.path.folders = { mediaFolder: media };
      const [, handle] = protocol.handle.mock.calls[1];

      const res = await handle(new Request("tokio-media:///..%2Fstore.json"));

      expect(res.status).toBe(404);
      expect(net.fetch).not.toHaveBeenCalled();
    });
  });

  it("sends notices to the main window until it closes", async () => {
    const { win } = await start();
    const notifier = mocks.deps!.notifier;

    notifier.info("system", FEEDBACK_CODES.UPDATE_READY, "Update ready.");
    win.close();
    notifier.info("system", FEEDBACK_CODES.UPDATE_READY, "Too late.");

    expect(win.webContents.send.mock.calls).toEqual([
      [
        APP_EVENTS_RESPONSE.NOTIFY,
        expect.objectContaining({ message: "Update ready." }),
      ],
    ]);
  });

  it("quits when every window is closed", async () => {
    await start();

    app.emit("window-all-closed");

    expect(app.quit).toHaveBeenCalledOnce();
  });

  it("stops the TTS engines and the updater when quitting", async () => {
    await start();
    const preventDefault = vi.fn();

    app.emit("will-quit", { preventDefault });

    expect(preventDefault).not.toHaveBeenCalled();
    expect(mocks.services.tts.dispose).toHaveBeenCalledOnce();
    expect(mocks.services.updater.dispose).toHaveBeenCalledOnce();
  });

  it("finishes the saves still running before it quits", async () => {
    await start();
    // The entry point got its own copy
    const { track } = await import("@/helper/quit");
    let finish!: () => void;
    void track(new Promise<void>((resolve) => (finish = resolve)));
    const preventDefault = vi.fn();

    app.emit("will-quit", { preventDefault });

    expect(preventDefault).toHaveBeenCalledOnce();
    expect(mocks.services.tts.dispose).not.toHaveBeenCalled();
    await new Promise((resolve) => setTimeout(resolve));
    expect(app.quit).not.toHaveBeenCalled();

    finish();
    await vi.waitFor(() => expect(app.quit).toHaveBeenCalledOnce());
    // Electron quits again, this time for good
    app.emit("will-quit", { preventDefault });

    expect(preventDefault).toHaveBeenCalledOnce();
    expect(mocks.services.tts.dispose).toHaveBeenCalledOnce();
    expect(mocks.services.updater.dispose).toHaveBeenCalledOnce();
  });

  it("logs uncaught exceptions and unhandled rejections", async () => {
    await start();
    // The entry point got its own copy of the logger
    const { default: Logger } = await import("@/logger");
    const error = vi.spyOn(Logger, "error");

    fatal.exception?.(new Error("boom"), "uncaughtException");
    fatal.rejection?.(new Error("boom"), Promise.resolve());

    expect(error).toHaveBeenCalledWith(
      "<System> Uncaught exception -- boom",
      undefined,
      expect.any(Error),
    );
    expect(error).toHaveBeenCalledWith(
      "<System> Unhandled rejection -- boom",
      undefined,
      expect.any(Error),
    );
  });

  it("keeps its data in TOKIO_HOME when it's set", async () => {
    vi.stubEnv("TOKIO_HOME", "/tmp/tokio-e2e");
    await start();

    expect(app.setPath).toHaveBeenCalledWith("home", "/tmp/tokio-e2e");
    expect(app.setPath).toHaveBeenCalledWith("userData", "/tmp/tokio-e2e");
  });

  it("takes the lock on its data folder once TOKIO_HOME has set it", async () => {
    vi.stubEnv("TOKIO_HOME", "/tmp/tokio-e2e");
    await start();

    expect(
      app.requestSingleInstanceLock.mock.invocationCallOrder[0],
    ).toBeGreaterThan(app.setPath.mock.invocationCallOrder.at(-1)!);
  });

  it("quits without opening a window when another Tokio has the lock", async () => {
    app.requestSingleInstanceLock.mockReturnValue(false);

    await load();
    // Past the point where the app is ready
    await new Promise((resolve) => setTimeout(resolve));

    expect(app.quit).toHaveBeenCalledOnce();
    expect(protocol.handle).not.toHaveBeenCalled();
    expect(windows()).toEqual([]);
  });

  it("uses the usual folders otherwise", async () => {
    vi.stubEnv("TOKIO_HOME", "");
    await start();

    expect(app.setPath).not.toHaveBeenCalled();
  });
});
