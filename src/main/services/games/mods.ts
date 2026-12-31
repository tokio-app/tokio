import { DEFAULT_LANGUAGE, translate, type MessageKey } from "@/common/i18n";
import { MOD_GAMES, ModGame } from "@/common/schemas";
import { CommandResult, GameStatus } from "@/common/types";
import {
  formatError,
  isModGame,
  MOD_PROTOCOL,
  modAction,
  modStepName,
  MODS_PORT,
} from "@/common/util";
import { language, t } from "@/helper/i18n";
import Logger from "@/logger";
import type { IncomingMessage } from "node:http";
import { WebSocket, WebSocketServer } from "ws";

/**
 * What a mod's step does: one of its game's actions, with an amount.
 * `waiting` is how many more of it Tokio still has to send, for the game to
 * show the whole of a rain: with those of every action its game counts
 * together (`counts`).
 */
export type ModRequest = { action: string; amount: number; waiting?: number };

/**
 * The viewer who set the step off and what they did, for the game's own
 * notice: their name, and the gift's name or the trigger's label.
 */
export type ModViewer = { who?: string; cause?: string };

// How long the mod has to answer a step
const ANSWER_MS = 10_000;

// Splits a name into what shows as one character, a flag or emoji included
const characters = new Intl.Segmenter();

// On one line in plain letters, for a game's font (𝓐𝓷𝓪 is Ana), trimmed and
// cut by characters, undefined when empty. Without the marks that turn text
// around: they'd turn the rest of the notice too
const capped = (text: string | undefined, max: number) => {
  const plain = (text ?? "")
    .normalize("NFKC")
    .replace(/\p{Bidi_Control}/gu, "")
    .replace(/[\p{Cc}\s]+/gu, " ")
    .trim();
  return (
    Array.from(characters.segment(plain), ({ segment }) => segment)
      .slice(0, max)
      .join("")
      .trim() || undefined
  );
};

// Playrooms starts what it couldn't do with who sent it
const withoutName = (text: string, who?: string) =>
  who ? text.replaceAll(who, "…") : text;

/**
 * A step's result, with the mod's English detail of a failure, for the log.
 * `busy` when the game will take it soon: a run sends it again.
 */
export type ModResult = CommandResult & { detail?: string; busy?: true };

type Pending = {
  command: string;
  who?: string;
  resolve: (result: ModResult) => void;
  timer: NodeJS.Timeout;
};

type Game = {
  socket: WebSocket;
  // The last request's id: each one's is unique on its socket
  last: number;
  pending: Map<number, Pending>;
};

type Reply = { id?: unknown; ok?: unknown; code?: unknown; detail?: unknown };

// The codes of tokio.mod.v1 (tokio-app/game-mods's PROTOCOL.md). An unknown
// one counts as failed.
const CODES: Record<string, MessageKey> = {
  not_in_game: "main.mods.notInGame",
  unknown_action: "main.mods.unknownAction",
  bad_amount: "main.mods.badAmount",
  failed: "main.mods.failed",
  not_now: "main.mods.notNow",
  busy: "main.mods.busy",
};

// The mod logs Tokio's close reasons, so they stay English
const REPLACED = "Another copy of the game connected to Tokio.";
const turnedOff = (game: ModGame) => `${nameOf(game)} was turned off in Tokio.`;

// For logs
export const nameOf = (game: ModGame) =>
  translate(DEFAULT_LANGUAGE, `mods.games.${game}.name`);

// Tokio's own failure, which carries its key so the log can be English
const failed = (command: string, key: MessageKey): ModResult => ({
  command,
  ok: false,
  message: t(key),
  key,
});

// The game a mod asks for in its path, /<game>
const gameOfPath = (req: IncomingMessage) => {
  const game = (req.url ?? "").split("?")[0].slice(1);
  return isModGame(game) ? game : undefined;
};

/**
 * The mod games' Tokio mods connect to Tokio on `MODS_PORT`, each at
 * `/<game>` with the `MOD_PROTOCOL` subprotocol, while their game is turned
 * on. Tokio sends each step as a request and the mod answers once the game
 * did it.
 *
 * Statuses, per game: off while turned off; waiting while listening with no
 * mod; connected while its mod is; error "Port <port> is in use." when the
 * port can't be listened on.
 */
export class ModConnection {
  private _listener?: (
    game: ModGame,
    status: GameStatus,
    cause?: string,
  ) => void;
  private readonly _port: number;
  private _logFile = "";
  private _wss: WebSocketServer | null = null;
  private _listening: Promise<boolean> | null = null;
  // Listening on the port
  private _up = false;
  // Why the port couldn't be listened on, for the user, until it is
  private _error?: string;
  private readonly _enabled = new Set<ModGame>();
  private readonly _games = new Map<ModGame, Game>();
  // The last status told per game, so each change is told once
  private readonly _told = new Map<ModGame, GameStatus>();

  constructor(port: number = MODS_PORT) {
    this._port = port;
  }

  public status(game: ModGame): GameStatus {
    if (!this._enabled.has(game)) return { state: "off" };
    if (this._error) return { state: "error", error: this._error };
    if (this._games.has(game)) return { state: "connected" };
    return { state: this._up ? "waiting" : "off" };
  }

  // The port listened on, which differs from the one asked for with 0
  public get port(): number {
    const address = this._wss?.address();
    return typeof address === "object" && address ? address.port : this._port;
  }

  public setLogFile(file: string) {
    this._logFile = file;
  }

  // One listener, GamesService. cause says why in English, for the log.
  public onStatus(
    listener: (game: ModGame, status: GameStatus, cause?: string) => void,
  ) {
    this._listener = listener;
  }

  /**
   * Turns a game on or off: the port listens while any game is on. False
   * when it can't be listened on.
   */
  public async setEnabled(game: ModGame, enabled: boolean): Promise<boolean> {
    if (enabled) {
      this._enabled.add(game);
    } else {
      this._enabled.delete(game);
      this._drop(game, { code: 1001, reason: turnedOff(game) });
    }
    if (this._enabled.size === 0) {
      this._stop();
      return true;
    }
    this._update();
    return (this._listening ??= this._listen());
  }

  /**
   * Asks the game's mod to do the step, and resolves with its answer. Every
   * action id goes, even one Tokio doesn't list: the mod answers
   * unknown_action.
   */
  public send(
    game: ModGame,
    request: ModRequest,
    viewer: ModViewer = {},
  ): Promise<ModResult> {
    const command = modStepName(game, request, language());
    const current = this._games.get(game);
    if (!current) {
      return Promise.resolve(failed(command, "main.mods.notConnected"));
    }
    const id = ++current.last;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        current.pending.delete(id);
        resolve(failed(command, "main.mods.noAnswer"));
      }, ANSWER_MS);
      const who = capped(viewer.who, 50);
      current.pending.set(id, { command, who, resolve, timer });
      const known = modAction(game, request.action);
      current.socket.send(
        JSON.stringify({
          id,
          action: request.action,
          ...(known?.amount && {
            amount: request.amount,
            waiting: request.waiting,
          }),
          ...(known?.counts && { counts: t(known.counts) }),
          who,
          cause: capped(viewer.cause, 60),
          // For the game to show, in the app's language
          ...(known && { name: t(known.name), text: command }),
        }),
      );
    });
  }

  /**
   * Ends what the game's mod still has to do of the steps it took, like the
   * rest of a ball rain. An older mod answers unknown_action, and goes on.
   */
  public stop(game: ModGame) {
    void this.send(game, { action: "stop", amount: 1 });
  }

  private _listen(): Promise<boolean> {
    return new Promise((resolve) => {
      const wss = new WebSocketServer({
        // No host: the game can run on another PC
        port: this._port,
        maxPayload: 64 * 1024,
        verifyClient: ({ req }, done) => {
          // Browsers always send an Origin and the mods never do, so no web
          // page can take the socket
          if (req.headers.origin !== undefined) return done(false, 403);
          const game = gameOfPath(req);
          if (!game || !this._enabled.has(game)) return done(false, 404);
          const offered = (req.headers["sec-websocket-protocol"] ?? "")
            .split(",")
            .map((protocol) => protocol.trim());
          done(offered.includes(MOD_PROTOCOL), 400);
        },
        handleProtocols: (protocols) =>
          protocols.has(MOD_PROTOCOL) ? MOD_PROTOCOL : false,
      });
      this._wss = wss;

      wss.on("listening", () => {
        if (this._wss !== wss) return;
        this._up = true;
        this._error = undefined;
        this._update();
        resolve(true);
      });
      wss.on("error", (err: NodeJS.ErrnoException) => {
        if (this._wss !== wss) return;
        this._wss = null;
        this._listening = null;
        this._up = false;
        wss.close();
        const port = String(this._port);
        this._error =
          err.code === "EADDRINUSE"
            ? t("main.minecraft.portInUse", { port })
            : t("main.minecraft.listenFailed", { port });
        this._update(formatError(err));
        resolve(false);
      });
      // Stopped before it listened
      wss.on("close", () => resolve(false));
      wss.on("connection", (socket, req) => {
        const game = gameOfPath(req);
        // Turned off since verifyClient let it in
        if (this._wss !== wss || !game || !this._enabled.has(game)) {
          return socket.terminate();
        }
        this._connect(game, socket, req);
      });
    });
  }

  // The port stops listening at once. Not waiting for the server's close,
  // which waits for every socket to end: a mod that never answers the close
  // frame would hold it for ws's 30 s timeout.
  private _stop() {
    this._wss?.close();
    this._wss = null;
    this._listening = null;
    this._up = false;
    this._error = undefined;
    for (const game of MOD_GAMES) {
      this._drop(game, { code: 1001, reason: turnedOff(game) });
    }
    this._update();
  }

  private _connect(game: ModGame, socket: WebSocket, req: IncomingMessage) {
    // A bad frame would otherwise throw in main; "close" follows it.
    socket.on("error", () => {});
    // A new copy of the game replaces the old one
    this._drop(game, { code: 4000, reason: REPLACED });
    const current: Game = { socket, last: 0, pending: new Map() };
    this._games.set(game, current);
    const agent = (req.headers["user-agent"] ?? "no User-Agent").slice(0, 100);
    Logger.debug(
      `<Games> ${nameOf(game)}'s Tokio mod connected (${agent}).`,
      this._logFile,
    );
    socket.on("close", () => {
      if (this._games.get(game) !== current) return;
      this._drop(game);
      this._update();
    });
    socket.on("message", (data: Buffer) => this._answer(game, current, data));
    this._update();
  }

  // Forgets the game's mod, failing the requests it had. With `close`, the
  // mod hears why (ws terminates the socket if it never answers).
  private _drop(game: ModGame, close?: { code: number; reason: string }) {
    const current = this._games.get(game);
    if (!current) return;
    this._games.delete(game);
    if (close) current.socket.close(close.code, close.reason);
    else current.socket.terminate();
    for (const { command, resolve, timer } of current.pending.values()) {
      clearTimeout(timer);
      resolve({ ...failed(command, "main.mods.disconnected"), dropped: true });
    }
    current.pending.clear();
  }

  private _answer(game: ModGame, current: Game, data: Buffer) {
    let reply: Reply | null = null;
    try {
      reply = JSON.parse(data.toString("utf8"));
    } catch {
      // Logged below
    }
    const id = typeof reply?.id === "number" ? reply.id : undefined;
    const pending = id === undefined ? undefined : current.pending.get(id);
    if (
      !reply ||
      id === undefined ||
      !pending ||
      typeof reply.ok !== "boolean"
    ) {
      Logger.debug(
        `<Games> Ignored a frame from ${nameOf(game)}'s Tokio mod.`,
        this._logFile,
      );
      return;
    }
    current.pending.delete(id);
    clearTimeout(pending.timer);
    if (reply.ok) {
      return pending.resolve({
        command: pending.command,
        ok: true,
        message: "",
      });
    }
    const code = typeof reply.code === "string" ? reply.code : "failed";
    const key = Object.hasOwn(CODES, code) ? CODES[code] : CODES.failed;
    pending.resolve({
      ...failed(pending.command, key),
      ...(key === CODES.busy && { busy: true }),
      // For the log. A game's exception can be long
      ...(typeof reply.detail === "string" && {
        detail: withoutName(reply.detail, pending.who).slice(0, 1000),
      }),
    });
  }

  // Tells each game's status that changed, once
  private _update(cause?: string) {
    for (const game of MOD_GAMES) {
      const status = this.status(game);
      const told = this._told.get(game) ?? { state: "off" };
      if (told.state === status.state && told.error === status.error) continue;
      this._told.set(game, status);
      this._listener?.(game, status, cause);
    }
  }
}
