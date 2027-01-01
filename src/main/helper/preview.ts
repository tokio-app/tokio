import type { Folders } from "@/common/types";
import {
  AUDIO_EXTENSIONS,
  IMAGE_EXTENSIONS,
  mediaKind,
  PREVIEW_READY,
} from "@/common/util";
import { openAsBlob } from "node:fs";
import { basename, extname, join, resolve } from "node:path";
import { isInside } from "./path";
import PREVIEW_HOLD_SCRIPT from "./previewHold.ts?script";
import PREVIEW_SOUND_SCRIPT from "./previewSound.ts?script";

// --background-primary in src/ui/styles/tokens.css, what previews sit on
const PREVIEW_BACKGROUND = "#121212";

/**
 * The file a preview URL (`local-resource:///C:/.../overlays/<id>/index.html`)
 * points at, or null when it's outside the overlays folder or the folders
 * aren't known yet. Previews run the overlays' own code, which can fetch these
 * URLs (see withPreviewCORS), so nothing else on disk is served.
 */
export function previewFile(
  url: string,
  overlaysFolder: string | undefined,
): string | null {
  if (!overlaysFolder) return null;

  let path: string;
  try {
    path = decodeURIComponent(new URL(url).pathname);
  } catch {
    return null;
  }
  if (process.platform === "win32" && /^\/[a-zA-Z]:\//.test(path)) {
    path = path.slice(1);
  }

  const file = resolve(path);
  return isInside(overlaysFolder, file) ? file : null;
}

/**
 * The library file a `tokio-media:` URL names, or null: a thumbnail's
 * (`tokio-media:///<file>`, see getMediaPreviewURL), a sound's
 * (`tokio-media:///sounds/<file>`, see getSoundPreviewURL) or a Minecraft
 * picture's (`tokio-media:///games/minecraft/<file>`, see
 * getPicturePreviewURL). Only images and videos right in the media folder,
 * audio right in the sounds folder, and images right in the Minecraft
 * pictures folder are served.
 */
export function mediaFile(
  url: string,
  folders:
    | Pick<Folders, "mediaFolder" | "soundsFolder" | "minecraftFolder">
    | undefined,
): string | null {
  if (!folders) return null;

  let name: string;
  try {
    name = decodeURIComponent(new URL(url).pathname).replace(/^\/+/, "");
  } catch {
    return null;
  }
  const inFolder = (prefix: string, folder: string, extensions: string[]) => {
    const file = name.slice(prefix.length);
    const ext = extname(file).slice(1).toLowerCase();
    return basename(file) === file && extensions.includes(ext)
      ? join(folder, file)
      : null;
  };
  if (name.startsWith("sounds/")) {
    return inFolder("sounds/", folders.soundsFolder, AUDIO_EXTENSIONS);
  }
  if (name.startsWith("games/minecraft/")) {
    return inFolder(
      "games/minecraft/",
      folders.minecraftFolder,
      IMAGE_EXTENSIONS,
    );
  }
  return basename(name) === name && mediaKind(name)
    ? join(folders.mediaFolder, name)
    : null;
}

/**
 * A video's or a sound's bytes, or the part its player asks for (`Range:
 * bytes=…`), so the player can seek (a cut's start): Chromium only seeks in
 * media served in parts, and net.fetch of a `file:` URL answers a Range with
 * the whole file.
 */
export async function videoResponse(
  file: string,
  range: string | null,
): Promise<Response> {
  // Read from disk as the parts are sent
  let video: Blob;
  try {
    video = await openAsBlob(file);
  } catch {
    return new Response(null, { status: 404 });
  }
  const { size } = video;
  const ext = extname(file).slice(1).toLowerCase();
  const headers = {
    "Accept-Ranges": "bytes",
    "Content-Type": AUDIO_EXTENSIONS.includes(ext)
      ? `audio/${ext === "mp3" ? "mpeg" : ext}`
      : `video/${ext}`,
  };

  const [, from = "", to = ""] = /^bytes=(\d*)-(\d*)$/.exec(range ?? "") ?? [];
  if (!from && !to) {
    return new Response(video, {
      headers: { ...headers, "Content-Length": String(size) },
    });
  }
  // bytes=-n is the last n bytes.
  const start = from ? Number(from) : Math.max(size - Number(to), 0);
  const end = from && to ? Math.min(Number(to), size - 1) : size - 1;
  if (start > end) {
    return new Response(null, {
      status: 416,
      headers: { ...headers, "Content-Range": `bytes */${size}` },
    });
  }
  return new Response(video.slice(start, end + 1), {
    status: 206,
    headers: {
      ...headers,
      "Content-Length": String(end - start + 1),
      "Content-Range": `bytes ${start}-${end}/${size}`,
    },
  });
}

/**
 * Lets a preview load its own scripts, styles, fonts and data. Previews are on
 * `local-resource:`, which has no origin, so Chromium checks every module
 * script, `crossorigin` stylesheet, font and fetch against CORS, and builds
 * from Vite and other bundlers load their code that way. The scheme is
 * registered with `corsEnabled` for it in src/main/index.ts.
 */
export function withPreviewCORS(res: Response): Response {
  const headers = new Headers(res.headers);
  headers.set("Access-Control-Allow-Origin", "*");
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}

/**
 * Styles an overlay page loaded as a preview (through `local-resource:`):
 * - The app's background. Overlays are transparent so they can sit on the
 *   stream, and Chromium only draws ClearType text on an opaque background, so
 *   their text looked rough next to the app's.
 * - No scrollbars, as OBS's default browser source CSS does. Previews can't be
 *   scrolled (the Iframe ignores the pointer), so a page taller than the
 *   preview only showed a scrollbar that can't be used.
 *
 * A `transparent` preview (`?transparent` on its URL: an embed in Overlay
 * Studio's editor) keeps its own background, so what's under it shows.
 *
 * It also tells the Iframe the page is ready (PREVIEW_READY) once its own
 * scripts have run. The page's load waits for every picture, and Top Likes'
 * sample photos from a host that never answered kept its preview behind the
 * spinner. An overlay whose CSP blocks the script shows on load.
 *
 * And it can hold the overlay still when the Iframe asks (previewHold.ts). A
 * `muted` one (`?muted`) is silent until the Iframe says so (previewSound.ts).
 *
 * The files and what the overlay server sends stay as they are. Other files
 * pass through.
 */
export async function withPreviewStyles(
  res: Response,
  path: string,
  transparent = false,
  muted = false,
): Promise<Response> {
  if (!res.ok || !/\.html?$/i.test(path)) return res;

  const background = transparent
    ? ""
    : `html{background-color:${PREVIEW_BACKGROUND}!important}`;
  const page = await res.text();
  // Before the overlay's scripts, which could keep the timers it wraps, but
  // after the doctype, or the page would switch to quirks mode
  const doctype = /<!doctype[^>]*>/i.exec(page);
  const start = doctype ? doctype.index + doctype[0].length : 0;
  const first = (muted ? [PREVIEW_SOUND_SCRIPT] : [])
    .concat(PREVIEW_HOLD_SCRIPT)
    .map((script) => `<script>${script}</script>`)
    .join("");
  // The rest after everything else, so it wins over the overlay's own styles
  const ready = `<script>addEventListener("DOMContentLoaded",()=>parent.postMessage("${PREVIEW_READY}","*"))</script>`;
  const html = `${page.slice(0, start)}${first}${page.slice(start)}<style>${background}html,body{overflow:hidden!important}</style>${ready}`;
  const headers = new Headers(res.headers);
  headers.delete("content-length");
  // As it's written here. Chromium looks for a page's own charset only near
  // its top, and the script above moves that down.
  headers.set("content-type", "text/html; charset=utf-8");
  return new Response(html, { status: res.status, headers });
}
