import { REPORT_LOGS } from "@/common/util";
import { setLanguage } from "@/helper/i18n";
import Logger from "@/logger";
import { app, cancelableEvent, shell, views, windows } from "@test/electron";
import { afterEach, describe, expect, it, vi } from "vitest";
import { openReport } from "./reportWindow";

const SITE = "https://tokio.ialfaro.com";

const open = async () => {
  await openReport("logs folder", () => "system.log");
  // The title bar's view comes after it
  return { win: windows().at(-1)!, page: views().at(-2)!.webContents };
};

// The module keeps the open window
afterEach(() => windows().forEach((win) => win.close()));

describe("openReport", () => {
  it("opens the form with Tokio's version, in its language", async () => {
    const { win, page } = await open();

    expect(page.getURL()).toBe(`${SITE}/report/app/?version=1.0.0`);
    expect(win.options).toMatchObject({ width: 1000, height: 700 });
    expect(win.isVisible()).toBe(true);

    win.close();
    setLanguage("es-419");
    expect((await open()).page.getURL()).toBe(
      `${SITE}/es/report/app/?version=1.0.0`,
    );
    windows().forEach((win) => win.close());
    setLanguage("pt-BR");
    expect((await open()).page.getURL()).toBe(
      `${SITE}/pt/report/app/?version=1.0.0`,
    );
  });

  it("brings the open window to the front instead of opening another", async () => {
    const { win } = await open();
    win.minimize();

    await openReport("logs folder", () => "system.log");

    expect(windows()).toEqual([win]);
    expect(win.restore).toHaveBeenCalledOnce();
    expect(win.focus).toHaveBeenCalledOnce();
  });

  it("gives the logs to the site's pages only", async () => {
    const report = vi.spyOn(Logger, "report").mockResolvedValue("a line");
    const { page } = await open();
    const [channel, logs] = page.ipc.handle.mock.calls[0];

    expect(channel).toBe(REPORT_LOGS);
    expect(await logs({ senderFrame: { url: `${SITE}/report/app/` } })).toBe(
      "a line",
    );
    expect(report).toHaveBeenCalledExactlyOnceWith("logs folder");
    for (const url of ["https://tokio.ialfaro.com.evil.test/", "about:blank"]) {
      expect(() => logs({ senderFrame: { url } })).toThrow();
    }
  });

  it("never leaves the form, and opens every other link in the browser", async () => {
    const { page } = await open();
    const navigate = (url: string) => {
      const event = cancelableEvent({ url });
      page.emit("will-navigate", event);
      return !event.defaultPrevented;
    };
    const links = [
      "https://github.com/tokio-app/tokio/issues/1",
      `${SITE}/`,
      `${SITE}/docs/`,
      `${SITE}/report/`,
    ];

    for (const link of links) expect(navigate(link)).toBe(false);
    // A file dropped on the page
    expect(navigate("file:///C:/shot.png")).toBe(false);
    expect(shell.openExternal.mock.calls).toEqual(links.map((link) => [link]));
    // A reload
    expect(navigate(page.getURL())).toBe(true);
  });

  it("closes the page with its window", async () => {
    const { win, page } = await open();

    win.close();

    expect(page.isDestroyed()).toBe(true);
    expect((await open()).win).not.toBe(win);
  });

  it("closes and fails when the form isn't there, before the site's own page shows", async () => {
    app.once("browser-window-created", () => {
      const page = views().at(-1)!.webContents;
      page.loadURL.mockImplementation(async () => {
        page.emit("did-navigate", {}, `${SITE}/report/app/`, 404);
        // Never loads: the window closed meanwhile
        await new Promise(() => {});
      });
    });

    await expect(open()).rejects.toThrow("404");
    expect(windows().at(-1)!.isDestroyed()).toBe(true);
  });

  it("closes and fails when the page can't load, unless it was closed first", async () => {
    const fail = (then: () => void) =>
      app.once("browser-window-created", () =>
        views()
          .at(-1)!
          .webContents.loadURL.mockImplementation(async () => {
            then();
            throw new Error("ERR_INTERNET_DISCONNECTED");
          }),
      );

    fail(() => {});
    await expect(open()).rejects.toThrow("ERR_INTERNET_DISCONNECTED");
    expect(windows().at(-1)!.isDestroyed()).toBe(true);

    fail(() => windows().at(-1)!.close());
    await expect(open()).resolves.toBeDefined();
  });
});
