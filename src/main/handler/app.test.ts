import { APP_EVENTS, APP_EVENTS_RESPONSE } from "@/common/types";
import config from "@/config";
import {
  app,
  cancelableEvent,
  FakeBrowserWindow,
  ipcMain,
  notifications,
  session,
  shell,
} from "@test/electron";
import { createHandler } from "@test/handler";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppHandler } from "./app";

// Fake timers don't reach node:timers/promises, the splash waits with it
vi.mock("node:timers/promises", () => ({
  setTimeout: (ms: number) => new Promise((done) => setTimeout(done, ms)),
}));

// With Settings → Tray on unless told otherwise
const start = ({ tray = true } = {}) => {
  const onOpen = vi.fn<(listener: () => void) => void>();
  const h = createHandler({ trayService: { onOpen, isEnabled: () => tray } });
  void new AppHandler(h.handler).initApp();
  // What opening Tokio from the tray icon does
  const open = () => onOpen.mock.calls[0][0]();
  return { ...h, open };
};

const send = (event: APP_EVENTS) => ipcMain.emit(event, {});

describe("AppHandler", () => {
  describe("splash", () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it("shows the splash once it's ready", () => {
      const { splash } = start();

      splash.emit("ready-to-show");

      expect(splash.show).toHaveBeenCalledOnce();
    });

    it("shows the app after SHOW_WINDOW, once the splash was up 2s", async () => {
      const { splash, win } = start();
      splash.emit("ready-to-show");

      await vi.advanceTimersByTimeAsync(500);
      send(APP_EVENTS.SHOW_WINDOW);
      await vi.advanceTimersByTimeAsync(1499);
      expect(win.show).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(1);
      expect(win.show).toHaveBeenCalledOnce();
      expect(splash.isDestroyed()).toBe(true);
      expect(win.isDestroyed()).toBe(false);
    });

    it("doesn't wait when the splash was already up 2s", async () => {
      const { splash, win } = start();
      splash.emit("ready-to-show");
      await vi.advanceTimersByTimeAsync(2000);

      send(APP_EVENTS.SHOW_WINDOW);
      await vi.advanceTimersByTimeAsync(0);

      expect(win.show).toHaveBeenCalledOnce();
    });

    it("shows the app once when SHOW_WINDOW comes twice", async () => {
      const { splash, win } = start();
      splash.emit("ready-to-show");

      send(APP_EVENTS.SHOW_WINDOW);
      send(APP_EVENTS.SHOW_WINDOW);
      await vi.advanceTimersByTimeAsync(2000);

      expect(win.show).toHaveBeenCalledOnce();
    });

    it("quits when the splash is closed before the app shows", async () => {
      const { splash, win } = start();
      splash.emit("ready-to-show");
      send(APP_EVENTS.SHOW_WINDOW);

      splash.close();
      await vi.advanceTimersByTimeAsync(2000);

      expect(app.quit).toHaveBeenCalledOnce();
      expect(win.show).not.toHaveBeenCalled();
    });

    it("brings the splash, then the app, to the front on a second launch", async () => {
      const { splash, win } = start();
      splash.emit("ready-to-show");

      app.emit("second-instance");
      expect(splash.focus).toHaveBeenCalledOnce();

      send(APP_EVENTS.SHOW_WINDOW);
      await vi.advanceTimersByTimeAsync(2000);
      win.minimize();
      app.emit("second-instance");

      expect(win.restore).toHaveBeenCalledOnce();
      expect(win.isMinimized()).toBe(false);
      expect(win.focus).toHaveBeenCalledOnce();
    });

    it("keeps the app open when the splash closes after showing it", async () => {
      const { splash, win } = start();
      splash.emit("ready-to-show");
      send(APP_EVENTS.SHOW_WINDOW);
      await vi.advanceTimersByTimeAsync(2000);

      expect(splash.isDestroyed()).toBe(true);
      expect(win.isDestroyed()).toBe(false);
    });
  });

  describe("main window", () => {
    it("minimizes, toggles maximized and closes from the title bar", () => {
      const { win } = start();

      send(APP_EVENTS.MINIMIZE_WINDOW);
      send(APP_EVENTS.MAXIMIZE_WINDOW);
      expect(win.isMaximized()).toBe(true);
      send(APP_EVENTS.MAXIMIZE_WINDOW);
      expect(win.isMaximized()).toBe(false);
      send(APP_EVENTS.CLOSE_WINDOW);

      expect(win.minimize).toHaveBeenCalledOnce();
      expect(win.maximize).toHaveBeenCalledOnce();
      expect(win.unmaximize).toHaveBeenCalledOnce();
      // Into the tray
      expect(win.isVisible()).toBe(false);
    });

    it("tells the title bar whether it's maximized when it resizes", () => {
      const h = start();

      h.win.resize(1300, 900);
      h.win.maximize();
      h.win.emit("resize");

      expect(h.pushed(APP_EVENTS_RESPONSE.RESIZE_WINDOW)).toEqual([
        { state: "normal" },
        { state: "maximized" },
      ]);
    });

    it("tells the title bar whether it's maximized when it asks", () => {
      const h = start();

      h.win.maximize();
      send(APP_EVENTS.GET_WINDOW_STATE);

      expect(h.pushed(APP_EVENTS_RESPONSE.RESIZE_WINDOW)).toEqual([
        { state: "maximized" },
      ]);
    });

    describe("whether it's shown", () => {
      const pushes = (h: ReturnType<typeof start>) =>
        h
          .pushed(APP_EVENTS_RESPONSE.WINDOW_SHOWN)
          .map(({ shown }: { shown: boolean }) => shown);

      it("tells the page as it goes to the tray and back", () => {
        const h = start();
        h.win.show();

        h.win.close();
        h.win.show();

        expect(pushes(h)).toEqual([false, true]);
      });

      it.each(["restore", "maximize"] as const)(
        "tells the page as it's minimized and comes back with %s",
        (back) => {
          const h = start();
          h.win.show();

          h.win.minimize();
          h.win[back]();

          expect(pushes(h)).toEqual([false, true]);
        },
      );

      it("sees it's back when it only gets the focus", () => {
        const h = start();
        h.win.show();
        h.win.minimize();
        vi.spyOn(h.win, "isMinimized").mockReturnValue(false);

        h.win.emit("focus");

        expect(pushes(h)).toEqual([false, true]);
      });

      it("says nothing when it didn't change", () => {
        const h = start();
        h.win.show();

        h.win.maximize();
        h.win.emit("focus");
        h.win.minimize();
        // Into the tray from the taskbar
        h.win.hide();
        // Still in the tray
        h.win.restore();

        expect(pushes(h)).toEqual([false]);
      });

      it("counts as shown while it loads behind the splash", () => {
        const h = start();
        vi.spyOn(h.win, "isVisible").mockReturnValue(false);

        h.win.emit("hide");
        h.win.maximize();
        send(APP_EVENTS.GET_WINDOW_SHOWN);

        expect(pushes(h)).toEqual([true]);
      });

      it("tells the page when it asks, as after a reload in the tray", () => {
        const h = start();
        h.win.show();
        h.win.close();

        send(APP_EVENTS.GET_WINDOW_SHOWN);

        expect(pushes(h)).toEqual([false, false]);
      });
    });

    it("stays on its page, but lets it reload", () => {
      const { win } = start();
      void win.loadURL("http://localhost:5173/index.html#/settings");
      // Whether the page may go to the URL
      const navigate = (url: string) => {
        const event = cancelableEvent({ url });
        win.webContents.emit("will-navigate", event);
        return !event.defaultPrevented;
      };

      expect(navigate("https://example.com/")).toBe(false);
      expect(navigate("file:///C:/x.png")).toBe(false);
      expect(navigate("http://localhost:5173/index.html#/")).toBe(true);
    });

    it("reloads its page when the page's process crashes", () => {
      const { win } = start();

      win.webContents.emit("render-process-gone", {}, { reason: "oom" });

      expect(win.webContents.reload).toHaveBeenCalledOnce();
    });

    it("opens web and mail links in the browser instead of a new window", () => {
      const { win } = start();
      const [handler] = win.webContents.setWindowOpenHandler.mock.calls[0];

      const result = handler({ url: "https://tokio.ialfaro.com" });
      handler({ url: "mailto:me@example.com" });
      handler({ url: "file:///C:/app/out/renderer/index.html#/about" });

      expect(result).toEqual({ action: "deny" });
      expect(shell.openExternal.mock.calls).toEqual([
        ["https://tokio.ialfaro.com"],
        ["mailto:me@example.com"],
      ]);
    });
  });

  describe("tray", () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    // Once the splash has given way to the app
    const reveal = async () => {
      const h = start();
      h.splash.emit("ready-to-show");
      send(APP_EVENTS.SHOW_WINDOW);
      await vi.advanceTimersByTimeAsync(2000);
      return h;
    };

    it("hides the window when it's closed, leaving the others open", () => {
      const { win } = start();
      const music = new FakeBrowserWindow();

      win.close();

      expect(win.isVisible()).toBe(false);
      expect(win.isDestroyed()).toBe(false);
      expect(music.isDestroyed()).toBe(false);
    });

    it("closes it and every other window when the tray is off", () => {
      const { win } = start({ tray: false });
      const music = new FakeBrowserWindow();

      win.close();

      expect(win.isDestroyed()).toBe(true);
      expect(music.isDestroyed()).toBe(true);
    });

    it("lets it close when the app quits", () => {
      const { win } = start();

      app.emit("before-quit");
      win.close();

      expect(win.isDestroyed()).toBe(true);
    });

    it("shows it again from the tray, a second launch and the Dock", async () => {
      const { win, open } = await reveal();
      const reopen = [
        open,
        () => app.emit("second-instance"),
        () => app.emit("activate"),
      ];

      for (const show of reopen) {
        win.close();
        expect(win.isVisible()).toBe(false);
        show();
        expect(win.isVisible()).toBe(true);
      }
    });

    it("says once on Linux that it still runs, and shows it on a click", async () => {
      vi.spyOn(process, "platform", "get").mockReturnValue("linux");
      const { win } = await reveal();

      win.close();
      win.show();
      win.close();

      expect(notifications()).toHaveLength(1);
      const [notice] = notifications();
      expect(notice.options.title).toBe("Tokio is still running");
      expect(notice.show).toHaveBeenCalledOnce();
      notice.emit("click");
      expect(win.isVisible()).toBe(true);
    });

    it.each(["win32", "darwin"] as const)(
      "says nothing on %s, where the tray icon shows",
      (platform) => {
        vi.spyOn(process, "platform", "get").mockReturnValue(platform);
        const { win } = start();

        win.close();

        expect(notifications()).toEqual([]);
      },
    );
  });

  describe("session", () => {
    // Runs the page's response through the headers listener
    const headersFor = (url: string) => {
      const [listener] =
        session.defaultSession.webRequest.onHeadersReceived.mock.calls[0];
      const callback = vi.fn();
      listener(
        {
          url,
          resourceType: "mainFrame",
          responseHeaders: { "X-Test": ["1"] },
        },
        callback,
      );
      return callback.mock.calls[0][0];
    };

    it("sets the development CSP on the app's pages", () => {
      start();

      expect(headersFor("http://localhost:5173/index.html")).toEqual({
        responseHeaders: {
          "X-Test": ["1"],
          "Content-Security-Policy": [config.CSP.dev],
        },
      });
    });

    it("sets the production CSP once packaged", () => {
      app.isPackaged = true;
      start();

      expect(
        headersFor("file:///app/out/renderer/index.html").responseHeaders,
      ).toMatchObject({ "Content-Security-Policy": [config.CSP.prod] });
      // The pages only run their bundled scripts.
      expect(config.CSP.prod).toContain("script-src 'self';");
    });

    it("leaves overlays without a CSP, as in OBS", () => {
      start();

      for (const url of [
        "local-resource:///C:/Users/me/.tokio/overlays/gift-jar/index.html",
        "http://tokio-app.local:37891/gift-jar/",
      ]) {
        expect(headersFor(url)).toEqual({
          responseHeaders: { "X-Test": ["1"] },
        });
      }
    });

    it.each(["subFrame", "script", "other"])(
      "leaves a %s's response its own headers, as a web page's worker",
      (resourceType) => {
        start();
        const [listener] =
          session.defaultSession.webRequest.onHeadersReceived.mock.calls[0];
        const callback = vi.fn();

        listener(
          {
            url: "https://example.com/worker.js",
            resourceType,
            responseHeaders: { "X-Frame-Options": ["SAMEORIGIN"] },
          },
          callback,
        );

        expect(callback).toHaveBeenCalledWith({
          responseHeaders: { "X-Frame-Options": ["SAMEORIGIN"] },
        });
      },
    );

    it("gives permissions to the app's pages and overlays, not other frames", () => {
      start();
      const { setPermissionRequestHandler, setPermissionCheckHandler } =
        session.defaultSession;
      const [request] = setPermissionRequestHandler.mock.calls[0];
      const [check] = setPermissionCheckHandler.mock.calls[0];
      const asks = (details: {
        isMainFrame: boolean;
        requestingUrl: string;
      }) => {
        const callback = vi.fn<(granted: boolean) => void>();
        request(null, "media", callback, details);
        return [callback.mock.calls[0][0], check(null, "media", "", details)];
      };

      expect(
        asks({ isMainFrame: true, requestingUrl: "http://localhost:5173/" }),
      ).toEqual([true, true]);
      expect(
        asks({
          isMainFrame: false,
          requestingUrl: "http://localhost:37891/gift-jar/",
        }),
      ).toEqual([true, true]);
      expect(
        asks({ isMainFrame: false, requestingUrl: "https://example.com/" }),
      ).toEqual([false, false]);
    });

    it("blocks the pages' websockets to the overlay server", () => {
      start();
      const [filter, listener] =
        session.defaultSession.webRequest.onBeforeRequest.mock.calls[0];
      const callback = vi.fn();

      listener(
        { url: "ws://localhost:37891/?id=x", resourceType: "webSocket" },
        callback,
      );
      listener(
        { url: "http://localhost:37891/x", resourceType: "script" },
        callback,
      );

      expect(filter).toBe(config.URL_FILTER);
      expect(filter.urls).toEqual(
        expect.arrayContaining([
          "ws://localhost:37891/*",
          "ws://tokio-app.local:37891/*",
          "wss://tokio-app.local:37891/*",
        ]),
      );
      expect(callback.mock.calls).toEqual([
        [{ cancel: true }],
        [{ cancel: false }],
      ]);
    });
  });
});
