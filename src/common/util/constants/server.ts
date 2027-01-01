import type { GameId } from "../../schemas/profile";
import type { StudioCamera, StudioCameraQuality } from "../../schemas/studio";

// NOTE: DO NOT CHANGE. browser sources and overlays point at this address.
export const SERVER_PORT = 37891;
export const APP_HOSTNAME = "tokio-app.local";

export const getOverlayURL = (id: string) =>
  `http://${APP_HOSTNAME}:${SERVER_PORT}/${encodeURIComponent(id)}/`;

// NOTE: DO NOT CHANGE. Each alert's overlay is served at /alerts/<alert id>/,
// and browser sources point at it.
export const ALERTS_PATH = "alerts";

// A media library file, where the server mounts the folder for the alerts' pages
export const alertMediaPath = (file: string) =>
  `/${ALERTS_PATH}/media/${encodeURIComponent(file)}`;

// A sound library file, where the server mounts the folder for Overlay
// Studio's pages
export const alertSoundPath = (file: string) =>
  `/${ALERTS_PATH}/sounds/${encodeURIComponent(file)}`;

export const getAlertOverlayURL = (id: string) =>
  `http://${APP_HOSTNAME}:${SERVER_PORT}/${ALERTS_PATH}/${encodeURIComponent(id)}/`;

// NOTE: DO NOT CHANGE. The countdown timer's overlay is served at /timer/,
// connects with this id, and browser sources point at it.
export const TIMER_PATH = "timer";

// NOTE: DO NOT CHANGE. The polls and giveaways overlay is served at
// /polls/, connects with this id, and browser sources point at it.
export const POLLS_PATH = "polls";

// NOTE: DO NOT CHANGE. The phone remote is served at /remote/ and its API
// under /remote/api/, which Stream Deck setups call.
export const REMOTE_PATH = "remote";

// The link a phone opens, with the key in the fragment so it never reaches
// a server log or a Referer
export const getRemoteURL = (host: string, key: string) =>
  `http://${host}:${SERVER_PORT}/${REMOTE_PATH}/#key=${encodeURIComponent(key)}`;

// NOTE: DO NOT CHANGE. MCP clients are set up with this URL. It answers on
// loopback only: the key would cross the LAN unencrypted.
export const MCP_PATH = "mcp";
export const MCP_URL = `http://127.0.0.1:${SERVER_PORT}/${MCP_PATH}`;

// NOTE: DO NOT CHANGE. Each Overlay Studio overlay is served at
// /studio/<overlay id>/, connects with studio:<overlay id>, and browser
// sources point at it, an overlay with both views with ?view=portrait or
// ?view=landscape (without, its first view).
export const STUDIO_PATH = "studio";

export const getStudioOverlayURL = (
  id: string,
  view?: "portrait" | "landscape",
) =>
  `http://${APP_HOSTNAME}:${SERVER_PORT}/${STUDIO_PATH}/${encodeURIComponent(id)}/${view ? `?view=${view}` : ""}`;

// What a studio overlay's socket id starts with, for onConnect to spot it
export const STUDIO_SOCKET_PREFIX = `${STUDIO_PATH}:`;

// The socket id a studio overlay's page connects with
export const studioSocketId = (id: string) => `${STUDIO_SOCKET_PREFIX}${id}`;

// Where a camera element's frames stream from. Pages get the whole URL from
// main, with the overlay server's key for this run, so it's never a
// browser-source link. A studio overlay's id is a UUID, never "camera".
export const STUDIO_CAMERA_PATH = `${STUDIO_PATH}/camera`;

// A camera's stream: null is the default camera
export const studioCameraPath = (
  key: string,
  camera: StudioCamera | null,
  quality: StudioCameraQuality,
) =>
  `/${STUDIO_CAMERA_PATH}/${encodeURIComponent(key)}?${new URLSearchParams({
    device: camera?.id ?? "",
    label: camera?.label ?? "",
    quality,
  })}`;

// NOTE: DO NOT CHANGE. Each game's overlay is served under /games/<game>/
// and connects with this id.
export const GAMES_PATH = "games";

// NOTE: DO NOT CHANGE. Browser sources point at Minecraft's overlay: every
// column at /games/minecraft/, one at /games/minecraft/<column>/. Its
// pictures are under /games/minecraft/pictures/.
const MINECRAFT_OVERLAY_PATH = `${GAMES_PATH}/minecraft`;
export const MINECRAFT_PICTURES_PATH = `${MINECRAFT_OVERLAY_PATH}/pictures`;

// NOTE: DO NOT CHANGE. Each game's overlay, Minecraft's (MINECRAFT_OVERLAY_PATH)
// and each Roblox or mod game's: /games/<game>/, one column at
// /games/<game>/<column>/
export const gameOverlayPath = (game: GameId) => `${GAMES_PATH}/${game}`;

export const getGameOverlayURL = (game: GameId, column?: number) =>
  `http://${APP_HOSTNAME}:${SERVER_PORT}/${gameOverlayPath(game)}/${column ? `${column}/` : ""}`;

// NOTE: DO NOT CHANGE. Minecraft connects to Tokio on this port: players
// type /connect <this PC's address>:37892 in the game's chat, and the docs
// show it.
export const MINECRAFT_PORT = 37892;

// NOTE: DO NOT CHANGE. The Tokio mod for Java Edition offers this WebSocket
// subprotocol, which tells Tokio the game is Java (see the mod's PROTOCOL.md).
export const MINECRAFT_JAVA_PROTOCOL = "tokio.java.v1";

// NOTE: DO NOT CHANGE. The mod games' Tokio mods (MOD_GAMES) have it built
// in: each joins ws://<address>:37893/<game> by itself (tokio-app/game-mods's
// PROTOCOL.md).
export const MODS_PORT = 37893;

// NOTE: DO NOT CHANGE. The WebSocket subprotocol every Tokio mod offers,
// which names the protocol's version.
export const MOD_PROTOCOL = "tokio.mod.v1";

// Overlays connect here with their id to get the events meant for them.
export const getOverlaySocketURL = (id: string) =>
  `ws://localhost:${SERVER_PORT}/?id=${encodeURIComponent(id)}`;

// What an overlay's preview posts to the window showing it once its own
// scripts have run (see withPreviewStyles), so the Iframe shows it.
export const PREVIEW_READY = "tokio:preview-ready";

// What that window posts back: whether the overlay stands still or plays
// (src/main/helper/previewHold.ts, which imports nothing and repeats them).
export const PREVIEW_HOLD = "tokio:preview-hold";
export const PREVIEW_PLAY = "tokio:preview-play";

// And whether one that opens with ?muted is heard
// (src/main/helper/previewSound.ts, the same way).
export const PREVIEW_MUTE = "tokio:preview-mute";
export const PREVIEW_UNMUTE = "tokio:preview-unmute";
