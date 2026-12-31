import config from "@/config";
import {
  cancelableEvent,
  FakeWebContents,
  session,
  views,
} from "@test/electron";
import { WebContentsView } from "electron";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { checkWebPage, framingAllowed, hostWebPages } from "./webPage";

const allowed = (headers: Record<string, string> | [string, string][]) =>
  framingAllowed(new Headers(headers));

describe("framingAllowed", () => {
  it("takes a page that says nothing", () => {
    expect(allowed({})).toBe(true);
    expect(allowed({ "Content-Security-Policy": "default-src 'self'" })).toBe(
      true,
    );
  });

  it("refuses X-Frame-Options DENY and SAMEORIGIN, in any case", () => {
    expect(allowed({ "X-Frame-Options": "DENY" })).toBe(false);
    expect(allowed({ "X-Frame-Options": "sameorigin" })).toBe(false);
    expect(
      allowed([
        ["X-Frame-Options", "ALLOWALL"],
        ["X-Frame-Options", "SAMEORIGIN"],
      ]),
    ).toBe(false);
    expect(allowed({ "X-Frame-Options": "ALLOWALL" })).toBe(true);
  });

  it("refuses frame-ancestors unless it takes any http page", () => {
    const csp = (policy: string) =>
      allowed({ "Content-Security-Policy": policy });
    expect(csp("frame-ancestors 'none'")).toBe(false);
    expect(csp("frame-ancestors 'self'")).toBe(false);
    expect(csp("default-src 'self'; frame-ancestors https://a.com")).toBe(
      false,
    );
    expect(csp("frame-ancestors")).toBe(false);
    expect(csp("frame-ancestors *")).toBe(true);
    // Overlay pages are plain http
    expect(csp("Frame-Ancestors 'self' HTTPS:")).toBe(false);
    expect(csp("Frame-Ancestors 'self' HTTP:")).toBe(true);
    expect(csp("frame-ancestors 'self' http: https:")).toBe(true);
  });

  it("needs every policy's frame-ancestors to take it", () => {
    expect(
      allowed([
        ["Content-Security-Policy", "frame-ancestors *"],
        ["Content-Security-Policy", "frame-ancestors 'self'"],
      ]),
    ).toBe(false);
  });

  it("lets frame-ancestors win over X-Frame-Options, as browsers do", () => {
    expect(
      allowed({
        "Content-Security-Policy": "frame-ancestors *",
        "X-Frame-Options": "DENY",
      }),
    ).toBe(true);
  });
});

describe("checkWebPage", () => {
  it("reads the headers and drops the body", async () => {
    const cancel = vi.fn(async () => {});
    const response = new Response("x", {
      headers: { "Content-Security-Policy": "frame-ancestors 'none'" },
    });
    vi.spyOn(response.body!, "cancel").mockImplementation(cancel);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => response),
    );

    expect(await checkWebPage("https://example.com/")).toBe(false);
    expect(cancel).toHaveBeenCalledOnce();
  });

  it("can't tell from an error status", async () => {
    const cancel = vi.fn(async () => {});
    const response = new Response("blocked", {
      status: 403,
      headers: { "X-Frame-Options": "DENY" },
    });
    vi.spyOn(response.body!, "cancel").mockImplementation(cancel);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => response),
    );

    expect(await checkWebPage("https://example.com/")).toBeNull();
    expect(cancel).toHaveBeenCalledOnce();
  });

  it("can't tell without an answer or a web page's URL", async () => {
    const fetch = vi.fn(async () => {
      throw new DOMException("timed out", "TimeoutError");
    });
    vi.stubGlobal("fetch", fetch);

    expect(await checkWebPage("https://example.com/")).toBeNull();
    expect(await checkWebPage("file:///C:/page.html")).toBeNull();
    expect(fetch).toHaveBeenCalledOnce();
  });
});

describe("hostWebPages", () => {
  const hosted = () => {
    hostWebPages(new WebContentsView().webContents);
    const win = views().at(-1)!.webContents;
    const pages = session.fromPartition("studio-web");
    return { win, pages };
  };
  // What a <webview> asks for as it opens src
  const attach = (win: FakeWebContents, src: string, asked = {}) => {
    const event = cancelableEvent({});
    const preferences = { ...asked };
    win.emit("will-attach-webview", event, preferences, { src });
    return { refused: event.defaultPrevented, preferences };
  };

  beforeEach(() => {
    session.partitions.clear();
  });

  it("gives a page its own storage, no Node and no preload, whatever its element asks", () => {
    const { win } = hosted();

    expect(
      attach(win, "https://example.com/", {
        preload: "C:/evil.js",
        partition: "persist:main",
        nodeIntegration: true,
        contextIsolation: false,
        sandbox: false,
        webSecurity: false,
      }),
    ).toEqual({
      refused: false,
      preferences: {
        partition: "studio-web",
        nodeIntegration: false,
        nodeIntegrationInSubFrames: false,
        contextIsolation: true,
        sandbox: true,
        webSecurity: true,
        disableDialogs: true,
      },
    });
  });

  it.each(["file:///C:/page.html", "http://localhost:37891/remote/", ""])(
    "opens no page at %j",
    (src) => {
      expect(attach(hosted().win, src).refused).toBe(true);
    },
  );

  it("starts a page muted, with no popups or scrollbars", () => {
    const { win } = hosted();
    const page = new FakeWebContents();

    win.emit("did-attach-webview", {}, page);

    expect(page.setAudioMuted.mock.calls).toEqual([[true]]);
    const [popup] = page.setWindowOpenHandler.mock.calls[0];
    expect(popup({ url: "https://example.com/" })).toEqual({ action: "deny" });
    page.emit("dom-ready");
    page.emit("dom-ready");
    expect(page.insertCSS).toHaveBeenCalledTimes(2);
    expect(page.insertCSS.mock.lastCall?.[0]).toContain(
      "scrollbar-width: none",
    );
  });

  it("denies its pages every permission, download and socket to the overlay server", () => {
    const { pages } = hosted();
    const granted = vi.fn();

    const [request] = pages.setPermissionRequestHandler.mock.calls[0];
    request(null, "media", granted);
    const [check] = pages.setPermissionCheckHandler.mock.calls[0];
    expect([granted.mock.calls, check(null, "media")]).toEqual([
      [[false]],
      false,
    ]);

    const [name, download] = pages.on.mock.calls[0];
    const event = cancelableEvent({});
    download(event);
    expect([name, event.defaultPrevented]).toEqual(["will-download", true]);

    const [filter, before] = pages.webRequest.onBeforeRequest.mock.calls[0];
    const answer = vi.fn();
    before({ url: "ws://localhost:37891/", resourceType: "webSocket" }, answer);
    expect(filter).toBe(config.URL_FILTER);
    expect(answer).toHaveBeenCalledWith({ cancel: true });
  });

  describe("a page's headers", () => {
    const answered = (
      responseHeaders: Record<string, string[]> | undefined,
      { resourceType = "mainFrame", statusCode = 200 } = {},
    ) => {
      const { pages } = hosted();
      const [listener] = pages.webRequest.onHeadersReceived.mock.calls[0];
      const callback = vi.fn();
      listener(
        { url: "https://a.com/", resourceType, statusCode, responseHeaders },
        callback,
      );
      return callback.mock.calls[0][0];
    };
    const sandbox = "sandbox allow-scripts allow-same-origin";

    it("get the sandbox its frame has on stream, beside its own policies", () => {
      expect(answered(undefined)).toEqual({
        responseHeaders: { "content-security-policy": [sandbox] },
      });
      const own = "frame-ancestors *; img-src *";
      expect(
        answered({ "Content-Security-Policy": [own], Server: ["x"] }),
      ).toEqual({
        responseHeaders: {
          "Content-Security-Policy": [own, sandbox],
          Server: ["x"],
        },
      });
    });

    it("keep it blank when it refuses to be framed, as on stream", () => {
      expect(answered({ "x-frame-options": ["DENY"] })).toEqual({
        cancel: true,
      });
      expect(
        answered({ "Content-Security-Policy": ["frame-ancestors 'self'"] }),
      ).toEqual({ cancel: true });
    });

    it("say nothing in a redirect, nor in what the page loads", () => {
      const refuses = { "X-Frame-Options": ["DENY"] };
      expect(answered(refuses, { statusCode: 302 })).toEqual({});
      expect(answered(refuses, { resourceType: "subFrame" })).toEqual({});
    });
  });
});
