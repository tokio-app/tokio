import { WEB_FRAME_SANDBOX } from "@/common/studio/stage";
import { isWebPageURL } from "@/common/util";
import { session, type WebContents } from "electron";
import { blockOverlaySockets, denyPermissions } from "./network";

const CHECK_TIMEOUT_MS = 10_000;

// A frame-ancestors source another site's page matches. Overlay pages are
// plain http, so https: alone doesn't take them.
const ANY_ANCESTOR = new Set(["*", "http:"]);

/**
 * Whether a page's headers let another site frame it. A CSP's
 * frame-ancestors wins over X-Frame-Options, as in browsers, and every
 * policy that sets it must take any http page.
 */
export function framingAllowed(headers: Pick<Headers, "get">): boolean {
  const ancestors = (headers.get("content-security-policy") ?? "")
    // Several headers come joined by commas, one policy each
    .split(",")
    .flatMap((policy) =>
      policy
        .split(";")
        .map((directive) => directive.trim().split(/\s+/))
        .filter(([name]) => name.toLowerCase() === "frame-ancestors")
        .slice(0, 1),
    );
  if (ancestors.length > 0) {
    return ancestors.every(([, ...sources]) =>
      sources.some((source) => ANY_ANCESTOR.has(source.toLowerCase())),
    );
  }
  const options = (headers.get("x-frame-options") ?? "")
    .split(",")
    .map((value) => value.trim().toLowerCase());
  return !options.some((value) => value === "deny" || value === "sameorigin");
}

/**
 * Whether the page at the URL lets Overlay Studio show it, from its headers
 * after any redirects; null when it couldn't tell (not a web page's URL, no
 * answer in time, a network error, an error status, whose page can be a bot
 * check's rather than the site's).
 */
export async function checkWebPage(url: string): Promise<boolean | null> {
  if (!isWebPageURL(url)) return null;
  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
    });
    // Only the headers count
    response.body?.cancel().catch(() => {});
    return response.ok ? framingAllowed(response.headers) : null;
  } catch {
    return null;
  }
}

// Its own, in memory: a page gets no cookies or storage of the app's
const PARTITION = "studio-web";

// As the frame's scrolling="no" on stream: the page still scrolls itself
const NO_SCROLLBARS = "html { scrollbar-width: none !important; }";

const CSP_HEADER = "content-security-policy";

/**
 * Lets a window show web pages, each in a <webview>: a page of its own, since
 * Chromium mutes only whole pages, and Overlay Studio's editor is silent
 * until Canvas sound is on. Whatever the element asks for, a page gets no
 * more than its frame does on stream, and one that refuses to be framed
 * stays blank, as there.
 */
export function hostWebPages(contents: WebContents) {
  const pages = session.fromPartition(PARTITION);
  denyPermissions(pages);
  blockOverlaySockets(pages);
  // The URL can be a file's, which would ask where to save it
  pages.on("will-download", (event) => event.preventDefault());
  pages.webRequest.onHeadersReceived((details, callback) => {
    const { resourceType, statusCode, responseHeaders = {} } = details;
    // Its frames follow it, and a redirect's headers don't count
    if (
      resourceType !== "mainFrame" ||
      (statusCode >= 300 && statusCode < 400)
    ) {
      callback({});
      return;
    }
    const keyOf = (name: string) =>
      Object.keys(responseHeaders).find((key) => key.toLowerCase() === name);
    const get = (name: string) =>
      responseHeaders[keyOf(name) ?? ""]?.join(",") ?? null;
    if (!framingAllowed({ get })) {
      callback({ cancel: true });
      return;
    }
    const key = keyOf(CSP_HEADER) ?? CSP_HEADER;
    callback({
      responseHeaders: {
        ...responseHeaders,
        [key]: [
          ...(responseHeaders[key] ?? []),
          `sandbox ${WEB_FRAME_SANDBOX}`,
        ],
      },
    });
  });

  contents.on("will-attach-webview", (event, preferences, { src }) => {
    if (!isWebPageURL(src)) {
      event.preventDefault();
      return;
    }
    delete preferences.preload;
    Object.assign(preferences, {
      partition: PARTITION,
      nodeIntegration: false,
      nodeIntegrationInSubFrames: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      disableDialogs: true,
    });
  });
  contents.on("did-attach-webview", (_event, page) => {
    // Until the editor says Canvas sound is on
    page.setAudioMuted(true);
    page.setWindowOpenHandler(() => ({ action: "deny" }));
    page.on("dom-ready", () => {
      page.insertCSS(NO_SCROLLBARS).catch(() => {});
    });
  });
}
