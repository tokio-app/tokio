import { APP_HOSTNAME, SERVER_PORT } from "@/common/util";
import config from "@/config";
import Logger from "@/logger";
import { shell, type Session, type WebContents } from "electron";

const OVERLAY_HOSTS = ["localhost", "127.0.0.1", "[::1]", APP_HOSTNAME];

/**
 * Whether the URL is an overlay: a preview loaded from disk through
 * `local-resource:`, or a page of the overlay server.
 */
export function isOverlayURL(url: string): boolean {
  try {
    const { protocol, hostname, port } = new URL(url);
    if (protocol === "local-resource:") return true;
    return (
      (protocol === "http:" || protocol === "https:") &&
      port === String(SERVER_PORT) &&
      OVERLAY_HOSTS.includes(hostname)
    );
  } catch {
    return false;
  }
}

const withoutHash = (url: string) => url.split("#")[0];

/**
 * Keeps a page from navigating to another one, e.g. through a link, which
 * `elsewhere` gets. Reloads, Vite's included, emit will-navigate to the same
 * URL and go through.
 */
export function stayOnPage(
  contents: WebContents,
  elsewhere?: (url: string) => void,
) {
  contents.on("will-navigate", (event) => {
    if (withoutHash(event.url) === withoutHash(contents.getURL())) return;
    event.preventDefault();
    elsewhere?.(event.url);
  });
}

/**
 * Loads a page again when its renderer process dies, e.g. out of memory, so
 * a window doesn't stay blank and silent. `logFile` is read at the crash,
 * since the log files are set once the app has loaded.
 */
export function reloadWhenGone(
  contents: WebContents,
  logFile?: () => string | undefined,
) {
  contents.on("render-process-gone", (_event, { reason }) => {
    if (reason === "clean-exit") return;
    Logger.error(
      `<System> A page's process is gone (${reason}), reloading ${contents.getURL()}`,
      logFile?.(),
    );
    // shortcut: a page that dies as it loads reloads in a loop, add a
    // backoff if one ever does
    contents.reload();
  });
}

// A page that throws on every event can't fill the log.
const PAGE_ERROR_REPEAT_MS = 30_000;

/**
 * Logs the errors a page writes to its console: uncaught errors, rejected
 * promises, failed loads, and React's caught errors, since React 19's
 * production `defaultOnCaughtError` calls `console.error`. Only the top
 * frame's: overlay previews are iframes, and their errors aren't Tokio's.
 */
export function logPageErrors(
  contents: WebContents,
  label: string,
  logFile: () => string | undefined,
) {
  // Until when each line's repeats are dropped
  const muted = new Map<string, number>();
  contents.on(
    "console-message",
    ({ level, message, lineNumber, sourceId, frame }) => {
      if (level !== "error" || frame?.parent) return;
      const line = `<${label}> ${message} (${sourceId}:${lineNumber})`;
      const now = Date.now();
      for (const [key, until] of muted) {
        if (until <= now) muted.delete(key);
      }
      if (muted.has(line)) return;
      muted.set(line, now + PAGE_ERROR_REPEAT_MS);
      Logger.error(line, logFile());
    },
  );
}

/** Opens a web or mail link in the browser, and nothing else. */
export function openOutside(url: string) {
  if (/^(https?|mailto):/.test(url)) shell.openExternal(url).catch(() => {});
}

/**
 * Opens the web and mail links a page would open in a new window in the
 * browser instead, and denies every new window.
 */
export function openLinksOutside(contents: WebContents) {
  contents.setWindowOpenHandler(({ url }) => {
    // A Shift-click on a sidebar link opens the page's own file: URL.
    openOutside(url);
    return { action: "deny" };
  });
}

/**
 * Whether a frame of the app's session gets the permissions it asks for. Main
 * frames are always Tokio's own pages (stayOnPage), so they keep the
 * cameras, the microphone and local fonts; a subframe gets them only when
 * it's one of Tokio's overlays, never a page an overlay frames.
 */
export const framePermitted = ({
  isMainFrame,
  requestingUrl,
}: {
  isMainFrame: boolean;
  requestingUrl?: string;
}) => isMainFrame || (!!requestingUrl && isOverlayURL(requestingUrl));

/** Cancels the WebSockets a session's pages open to the overlay server. */
export function blockOverlaySockets(session: Session) {
  session.webRequest.onBeforeRequest(config.URL_FILTER, (details, callback) =>
    callback({ cancel: details.resourceType === "webSocket" }),
  );
}

/** Denies a session's pages every permission. */
export function denyPermissions(session: Session) {
  session.setPermissionRequestHandler((_contents, _permission, callback) =>
    callback(false),
  );
  session.setPermissionCheckHandler(() => false);
}

// What a music player's pages need: fullscreen videos, copying a link, and
// the storage access logins ask for
const ALLOWED_PERMISSIONS = new Set([
  "fullscreen",
  "clipboard-sanitized-write",
  "storage-access",
  "top-level-storage-access",
]);

/**
 * Denies the session's pages every other permission, like the camera, the
 * microphone, notifications or the location.
 */
export function limitPermissions(session: Session) {
  session.setPermissionRequestHandler((_contents, permission, callback) =>
    callback(ALLOWED_PERMISSIONS.has(permission)),
  );
  session.setPermissionCheckHandler((_contents, permission) =>
    ALLOWED_PERMISSIONS.has(permission),
  );
}
