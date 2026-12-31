import { WEB_FRAME_ALLOW, WEB_FRAME_SANDBOX } from "@/common/studio/stage";
import { isWebPageURL, SERVER_PORT } from "@/common/util";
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

/**
 * The page a web page's <webview> opens: the frame it has on stream, so the
 * browser holds it to the same rules and shows it the same.
 */
const framePage = (url: string) => {
  // All an attribute in double quotes needs
  const src = url.replaceAll("&", "&amp;").replaceAll('"', "&quot;");
  return `<!doctype html><style>body { margin: 0; overflow: hidden; } iframe { display: block; width: 100vw; height: 100vh; border: 0; }</style><iframe sandbox="${WEB_FRAME_SANDBOX}" allow="${WEB_FRAME_ALLOW}" scrolling="no" src="${src}"></iframe>`;
};

/**
 * Lets a window show web pages, each in a <webview>: a page of its own, since
 * Chromium mutes only whole pages, and Overlay Studio's editor is silent
 * until Canvas sound is on. Whatever the element asks for, it opens
 * framePage, in a session that grants it nothing.
 */
export function hostWebPages(contents: WebContents) {
  const pages = session.fromPartition(PARTITION);
  denyPermissions(pages);
  blockOverlaySockets(pages);
  // The URL can be a file's, which would ask where to save it
  pages.on("will-download", (event) => event.preventDefault());

  // The last one asked for: each attaches before the next one asks
  let url = "";
  contents.on("will-attach-webview", (event, preferences, params) => {
    if (!isWebPageURL(params.src)) {
      event.preventDefault();
      return;
    }
    url = new URL(params.src).href;
    // did-attach-webview opens it, framed
    params.src = "";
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
    // From the origin it's framed by on stream, or frame-ancestors would
    // refuse it, and YouTube's player, which needs a Referer
    page
      .loadURL(`data:text/html,${encodeURIComponent(framePage(url))}`, {
        baseURLForDataURL: `http://localhost:${SERVER_PORT}/`,
      })
      // Its element went before it loaded
      .catch(() => {});
  });
}
