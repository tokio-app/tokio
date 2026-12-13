import GAMES_STYLES from "@/common/games/overlay.css?raw";
import BOARD from "@/common/polls/board.ts?script";
import POLLS_STYLES from "@/common/polls/overlay.css?raw";
import STUDIO_STYLES from "@/common/studio/overlay.css?raw";
import STAGE from "@/common/studio/stage.ts?script";
import {
  STUDIO_CAMERA_MAX_LENGTH,
  STUDIO_CAMERA_QUALITIES,
} from "@/common/schemas";
import {
  CameraCapture,
  CameraChunk,
  isLiveEvent,
  TOKIO_EVENTS,
  TokioEventMap,
  TokioPayload,
} from "@/common/types";
import {
  ALERTS_PATH,
  formatError,
  GAMES,
  GAMES_PATH,
  POLLS_PATH,
  SERVER_PORT,
  STUDIO_CAMERA_PATH,
  STUDIO_PATH,
  TIMER_PATH,
} from "@/common/util";
import ARCHIVO from "@fontsource-variable/archivo/files/archivo-latin-wdth-normal.woff2?inline";
import ARCHIVO_ITALIC from "@fontsource-variable/archivo/files/archivo-latin-wdth-italic.woff2?inline";
import Logger from "@/logger";
import express, { Express, Router } from "express";
import { randomUUID } from "node:crypto";
import { Server as HttpServer } from "node:http";
import { networkInterfaces } from "node:os";
import type { WebSocket } from "ws";
import { z } from "zod";
import { ConnectorService } from "../connector";
import { MusicService } from "../music";
import { Service } from "../shared";
import ALERT_PAGE from "./alert.html?raw";
import { CameraFeeds } from "./camera";
import GAMES_HTML from "./games.html?raw";
import POLLS_HTML from "./polls.html?raw";
import STUDIO_HTML from "./studio.html?raw";
import TIMER_HTML from "./timer.html?raw";
import { sameKey } from "./remote";
import { CustomWebSocketServer } from "./websocket";

// Inlined, so streaming apps on any computer get the app's typeface, without
// a font route (res.sendFile refuses the Linux AppImage's /tmp/.mount_ folder)
const TIMER_PAGE = TIMER_HTML.replace("__ARCHIVO__", () => ARCHIVO);
// With the look it shares with the Games page's preview
const GAMES_PAGE = GAMES_HTML.replace("__ARCHIVO__", () => ARCHIVO).replace(
  "/* __STYLES__ */",
  () => GAMES_STYLES,
);

// With the look and the board it shares with the app's previews
const POLLS_PAGE = POLLS_HTML.replace("__ARCHIVO__", () => ARCHIVO)
  .replace("/* __STYLES__ */", () => POLLS_STYLES)
  .replace("/* __BOARD__ */", () => BOARD);

// With the look and the renderer it shares with Overlay Studio's editor
const STUDIO_PAGE = STUDIO_HTML.replace("__ARCHIVO__", () => ARCHIVO)
  .replace("__ARCHIVO_ITALIC__", () => ARCHIVO_ITALIC)
  .replace("/* __STYLES__ */", () => STUDIO_STYLES)
  .replace("/* __STAGE__ */", () => STAGE);

// Where a camera element opens its stream, the key after it
const CAMERA_PREFIX = `/${STUDIO_CAMERA_PATH}/`;
// What a camera stream's URL asks for, as studioCameraPath builds it
const CameraQuerySchema = z.object({
  device: z.string().max(STUDIO_CAMERA_MAX_LENGTH),
  label: z.string().max(STUDIO_CAMERA_MAX_LENGTH),
  quality: z.enum(STUDIO_CAMERA_QUALITIES),
});

// Adapter names that are usually virtual: Hyper-V, WSL, VMs, Docker, bridges.
// A real network card can have them too, with Hyper-V or a bridge set up.
const VIRTUAL_ADAPTER = /vethernet|wsl|virtualbox|vmware|docker|^br|virbr/i;

export class ServerService extends Service {
  private _app: Express;
  private _server: HttpServer | null = null;
  private _wss: CustomWebSocketServer | null = null;
  private _dynamicRouter: Router;
  // The phone remote and the control API, set once the handlers exist
  private _controlRouter: Router | null = null;
  private _port: number;
  // Folders served under /<id>/, keyed by id.
  private _routes = new Map<string, string>();
  private _connectListeners: ((id: string) => void)[] = [];
  // In every camera stream's URL: the server is open to the whole network,
  // and a camera shouldn't be. New on each start, so pages that reconnect
  // load their streams again. Never saved or logged.
  private _cameraKey = randomUUID();
  private _cameras = new CameraFeeds();

  // NOTE: Overlays connect to SERVER_PORT, other ports are for tests.
  constructor(port: number = SERVER_PORT) {
    super();
    this._app = express();
    // NODE_ENV isn't set, and in development error pages show the stack.
    this._app.set("env", "production");
    this._dynamicRouter = express.Router();
    this._port = port;

    // Each alert's overlay, the same page: it reads the alert's id from its
    // path. Their media is mounted at /alerts/media/, and the sounds Overlay
    // Studio plays at /alerts/sounds/, a path one level deeper.
    this._app.get(`/${ALERTS_PATH}/:id`, (_req, res) => {
      res.type("html").send(ALERT_PAGE);
    });
    // The countdown timer's overlay. Express 5 matches /timer/ too.
    this._app.get(`/${TIMER_PATH}`, (_req, res) => {
      res.type("html").send(TIMER_PAGE);
    });
    // The polls and giveaways overlay, /polls/ too
    this._app.get(`/${POLLS_PATH}`, (_req, res) => {
      res.type("html").send(POLLS_PAGE);
    });
    // Each Overlay Studio overlay, the same page: it reads its id from its
    // path.
    this._app.get(`/${STUDIO_PATH}/:id`, (_req, res) => {
      res.type("html").send(STUDIO_PAGE);
    });
    // Each game's overlay (Minecraft's, each Roblox game's), every column or
    // one: the page reads its game and column from its path. Other names
    // there, like Minecraft's pictures' folder, pass on.
    this._app.get(`/${GAMES_PATH}/:game{/:column}`, (req, res, next) => {
      const { game, column } = req.params;
      if (!GAMES.some(({ id }) => id === game)) return next();
      if (column !== undefined && !/^\d+$/.test(column)) return next();
      res.type("html").send(GAMES_PAGE);
    });

    this._app.use((req, res, next) => {
      if (this._controlRouter) this._controlRouter(req, res, next);
      else next();
    });
    this._app.use((req, res, next) => {
      this._dynamicRouter(req, res, next);
    });
  }

  /** Serves the phone remote and the control API (createRemoteRoutes). */
  public setControlRoutes(router: Router) {
    this._controlRouter = router;
  }

  private rebuildRoutes() {
    const newRouter = express.Router();
    this._routes.forEach((path, id) => {
      // An id like "gift-jar - Copy (2)" isn't a valid path for Express 5.
      try {
        newRouter.use("/" + id, express.static(path));
      } catch (e) {
        Logger.warn(
          `<Server> Unable to serve ${id} -- ${formatError(e)}`,
          this._logFile,
        );
      }
    });
    this._dynamicRouter = newRouter;
  }

  public getPort(): number {
    return this._port;
  }

  public get cameraKey(): string {
    return this._cameraKey;
  }

  public start(): Promise<{ success: boolean; message: string }> {
    if (this._server)
      return Promise.resolve({
        success: false,
        message: "Server already running.",
      });

    this._cameraKey = randomUUID();

    return new Promise((resolve) => {
      // Without a host Node listens on :: for IPv4 and IPv6, or 0.0.0.0 without IPv6.
      // On every interface on purpose: a streaming app on another computer
      // opens overlays from this PC, through its network address.
      // Express 5 calls this with the error too, the "error" handler reports it.
      const server = this._app.listen(this._port, (error) => {
        if (error) return;
        // Port 0 picks a free port.
        const address = server.address();
        if (address && typeof address === "object") this._port = address.port;
        // Overlays only listen, so a big message is never one of theirs.
        this._wss = new CustomWebSocketServer({
          server,
          maxPayload: 64 * 1024,
        });
        this._wss.on("error", (err) =>
          Logger.warn(
            `<WebSocket> Server error -- ${formatError(err)}`,
            this._logFile,
          ),
        );
        this._wss.on("connection", (client, req) => {
          // URL.parse, as a request target like "http://[" makes new URL throw.
          const url = URL.parse(req.url ?? "/", "http://localhost");
          if (url?.pathname.startsWith(CAMERA_PREFIX)) {
            this._watchCamera(client, url);
            return;
          }
          // Unhandled, a bad frame would throw in main. ws closes the socket.
          client.on("error", (err) =>
            Logger.warn(
              `<WebSocket> Client ${clientId.slice(0, 64)} error -- ${formatError(err)}`,
              this._logFile,
            ),
          );
          const clientId = url?.searchParams.get("id") || randomUUID();

          this._wss?.addClient(clientId, client);
          Logger.debug(
            `<WebSocket> New client connected: ${clientId.slice(0, 64)}`,
            this._logFile,
          );
          for (const listener of this._connectListeners) listener(clientId);

          client.on("close", () => {
            this._wss?.removeClient(clientId, client);
            Logger.debug(
              `<WebSocket> Client disconnected: ${clientId.slice(0, 64)}`,
              this._logFile,
            );
          });
        });
        Logger.debug(
          `<Server> Server running on port ${this._port}`,
          this._logFile,
        );
        this.rebuildRoutes();
        resolve({
          success: true,
          message: `Server running on port ${this._port}`,
        });
      });

      this._server = server;

      server.on("error", (err) => {
        // After listening (EMFILE on accept) it still runs, and stop() must reach it.
        if (server.listening) {
          Logger.error(
            `<Server> Server error -- ${formatError(err)}`,
            this._logFile,
            err,
          );
          return;
        }
        this._server = null;
        Logger.error(
          `<Server> Unable to start server on port ${this._port} -- ${formatError(err)}`,
          this._logFile,
          err,
        );
        resolve({ success: false, message: err.message });
      });
    });
  }

  public stop(): void {
    // server.close() alone leaves them streaming
    this._cameras.closeAll();
    if (this._wss) {
      this._wss.closeAll();
      this._wss = null;
      Logger.debug(`<WebSocket> WebSocket server stopped.`, this._logFile);
    }
    if (this._server) {
      this._server.close();
      // close() ends only idle connections: a busy keep-alive one would
      // serve its next requests after the stop
      this._server.closeAllConnections();
      this._server = null;
      Logger.debug(`<Server> Server stopped.`, this._logFile);
    }
  }

  public async toggleServer(value: boolean): Promise<boolean> {
    // A running server already is what was asked for, not a failed start.
    if (value) return this._server !== null || (await this.start()).success;
    this.stop();
    return true;
  }

  /**
   * This PC's IPv4 addresses on the network, where another computer reaches
   * the server. Virtual adapters' only when there's no other, as with
   * a Hyper-V switch or a bridge on the network card.
   */
  public networkAddresses(): string[] {
    const found = Object.entries(networkInterfaces()).flatMap(
      ([name, addresses]) =>
        (addresses ?? [])
          .filter(
            (a) =>
              a.family === "IPv4" &&
              !a.internal &&
              // Self-assigned, when the network gave none
              !a.address.startsWith("169.254."),
          )
          .map((a) => ({
            address: a.address,
            virtual: VIRTUAL_ADAPTER.test(name),
          })),
    );
    const real = found.filter((a) => !a.virtual);
    return (real.length > 0 ? real : found).map((a) => a.address);
  }

  public mount(id: string, path: string, rebuild: boolean = true): void {
    this._routes.set(id, path);
    if (rebuild) this.rebuildRoutes();
  }

  public unmount(id: string): void {
    this._routes.delete(id);
    this.rebuildRoutes();
  }

  public initEvents(
    connectorService: ConnectorService,
    musicService: MusicService,
  ) {
    if (!connectorService) {
      throw new Error("Connector service not defined.");
    }
    Object.values(TOKIO_EVENTS)
      .filter(isLiveEvent)
      .forEach((event: TOKIO_EVENTS) => {
        connectorService.on(event, (data: TokioEventMap[TOKIO_EVENTS]) =>
          this.broadcast(event, data),
        );
      });
    musicService.on(TOKIO_EVENTS.MUSIC_CHANGE, (data) =>
      this.broadcast(TOKIO_EVENTS.MUSIC_CHANGE, data),
    );
    // An overlay that loads mid-song gets the queue, not only its next change
    this.onConnect((id) => {
      const songs = musicService.songs();
      if (songs.length === 0) return;
      this.sendToClient(id, { type: TOKIO_EVENTS.MUSIC_CHANGE, data: songs });
    });
  }

  // A camera's video, which a camera element streams and decodes. Never an
  // overlay client. A wrong key or a bad query is refused.
  private _watchCamera(client: WebSocket, url: URL) {
    // Unhandled, a bad frame would throw in main. ws closes the socket.
    client.on("error", (err) =>
      Logger.warn(
        `<WebSocket> Camera stream error -- ${formatError(err)}`,
        this._logFile,
      ),
    );
    const query = CameraQuerySchema.safeParse(
      Object.fromEntries(url.searchParams),
    );
    if (
      !sameKey(url.pathname.slice(CAMERA_PREFIX.length), this._cameraKey) ||
      !query.success
    ) {
      client.close(1008);
      return;
    }
    const { device, label, quality } = query.data;
    this._cameras.watch(client, { device, label }, quality);
  }

  /** Sends a chunk of a capture to the pages that stream its camera. */
  public cameraFrame(chunk: CameraChunk) {
    this._cameras.frame(chunk);
  }

  /** The cameras pages show, for the window to capture. */
  public cameraCaptures(): CameraCapture[] {
    return this._cameras.captures();
  }

  /** Calls the listener with the captures whenever they change. */
  public onCameras(listener: (captures: CameraCapture[]) => void) {
    this._cameras.onChange(() => listener(this.cameraCaptures()));
  }

  /**
   * Calls the listener with a capture's id when a page waits for its next
   * keyframe, which the window should send at once.
   */
  public onCameraKeyframe(listener: (id: string) => void) {
    this._cameras.onKeyframe(listener);
  }

  /** Calls the listener with each overlay's id as it connects. */
  public onConnect(listener: (id: string) => void) {
    this._connectListeners.push(listener);
  }

  // Whether an overlay is connected with the id
  public hasClient(id: string): boolean {
    return this._wss?.hasClient(id) ?? false;
  }

  // Whether an overlay connected with the id got the payload.
  public sendToClient(id: string, payload: any): boolean {
    return this._wss?.sendToClient(id, payload) ?? false;
  }

  // Every overlay connected gets it, as they get the live events.
  public sendToAll(payload: TokioPayload) {
    this._wss?.broadcast(payload);
  }

  private broadcast<T extends TOKIO_EVENTS>(type: T, data: TokioEventMap[T]) {
    if (this._wss) {
      this._wss.broadcast({ type, data });
    }
  }
}
