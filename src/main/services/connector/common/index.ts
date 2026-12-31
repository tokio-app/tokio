import {
  ChatEvent,
  Emotes,
  Gift,
  TOKIO_EVENTS,
  TokioEventMap,
  UserData,
} from "@/common/types";
import { formatError } from "@/common/util";
import Logger from "@/logger";
import { viewerTag } from "@/logger/redact";
import type WebSocket from "ws";
import { TokioEmitter } from "../../shared/emitter";

// What stopped a connect, so the page can say what to do about it.
export type ConnectErrorKind =
  | "offline"
  | "notFound"
  | "rateLimited"
  | "noKey"
  | "badKey"
  // The Euler Stream plan doesn't include the connection
  | "premium"
  | "sign"
  // The LIVE has its chat turned off
  | "noChat"
  | "network"
  // The user disconnected before the connect finished: nothing to tell them
  | "canceled"
  | "unknown";
export type ConnectorFailure = Error & {
  kind: ConnectErrorKind;
  // How long to wait, for "rateLimited"
  retryAfterSeconds?: number;
};
export type ConnectorResponse = { success: boolean; error?: ConnectorFailure };
export type GiftResponse = {
  success: boolean;
  data: Gift[];
  error?: Error;
};
// "stopped": looking for the LIVE again after it stopped gave up
export type ReconnectState = "reconnecting" | "reconnected" | "stopped";
// Takes a chat before listeners get it: null sends it on at once, a promise
// once it settles. The promise never rejects.
export type ChatStage = (chat: ChatEvent) => Promise<ChatEvent> | null;

// A chatter's roles from their badges' names, and the months their
// subscriber or founder badge says (NaN or 0 when it says none)
export const rolesOf = (
  badges: Set<string>,
  months: number,
): Pick<UserData, "moderator" | "superfan" | "vip" | "subMonths"> => ({
  // Music's host check reads it
  moderator: badges.has("broadcaster") || badges.has("moderator"),
  superfan: badges.has("subscriber") || badges.has("founder"),
  vip: badges.has("vip"),
  ...(months > 0 && { subMonths: months }),
});

// The account a platform signs in with (Twitch's): key is the refresh token,
// which the store keeps encrypted and nothing logs
export type PlatformAccount = { id: string; login: string; key: string };

// What a sign-in shows while it waits: the code, and the platform's page
// with it filled in
export type DeviceCode = { code: string; uri: string; expiresAt: number };

// A provider that connects with the streamer's account instead of a key
export interface AccountProvider {
  // The account the store kept, at startup
  setAccount(account: PlatformAccount): void;
  // A sign-in, a sign-out or a refresh changed it: the store saves it, before
  // the provider uses a new access token, as each refresh token works once
  onAccount(listener: (account: PlatformAccount) => Promise<boolean>): void;
  // Waits for the streamer to approve the code, until signal aborts it
  signIn(
    onCode: (code: DeviceCode) => void,
    signal: AbortSignal,
  ): Promise<PlatformAccount>;
  signOut(): Promise<void>;
}

// TikTok's shape for a comment of emotes alone: no content, each emote at 0
export const emoteOnly = (content: string, emotes: Emotes[]) =>
  content.trim()
    ? { content, emotes }
    : { content: "", emotes: emotes.map((emote) => ({ ...emote, index: 0 })) };

// Closes a socket nothing listens to anymore; its late errors are dropped
export function discard(socket: WebSocket | null) {
  if (!socket) return;
  socket.removeAllListeners();
  socket.on("error", () => {});
  socket.terminate();
}

// Sets key's value as the newest, the oldest out past max
export function keepNewest<K, V>(
  map: Map<K, V>,
  key: K,
  value: V,
  max: number,
) {
  map.delete(key);
  map.set(key, value);
  if (map.size > max) map.delete(map.keys().next().value!);
}

export const connectFailure = (
  kind: ConnectErrorKind,
  message: string,
  options?: { cause?: unknown; retryAfterSeconds?: number },
): ConnectorFailure =>
  Object.assign(new Error(message, { cause: options?.cause }), {
    kind,
    retryAfterSeconds: options?.retryAfterSeconds,
  });

// A failed connect's result
export const fail = (
  kind: ConnectErrorKind,
  message: string,
): ConnectorResponse => ({
  success: false,
  error: connectFailure(kind, message),
});

const isFailure = (error: unknown): error is ConnectorFailure =>
  error instanceof Error && "kind" in error && typeof error.kind === "string";

export const kindOf = (error: unknown) =>
  isFailure(error) ? error.kind : undefined;

// What a connect answers for anything it threw
export const toFailure = (error: unknown): ConnectorFailure =>
  isFailure(error)
    ? error
    : connectFailure("unknown", formatError(error), { cause: error });

export abstract class ConnectorProvider extends TokioEmitter {
  protected _onReconnect?: (state: ReconnectState) => void;
  protected _logFile = "";
  private _chatStage?: ChatStage;
  public abstract connect(username: string): Promise<ConnectorResponse>;
  public abstract disconnect(): Promise<void>;
  public abstract isConnected(): boolean;

  // Only TikTok's connection takes a key and has a gift list
  public setKey(_key: string) {}

  public async fetchGifts(): Promise<GiftResponse> {
    return { success: true, data: [] };
  }

  // The service's log file, for what the connection reports while it's up.
  public setLogFile(logFile: string) {
    this._logFile = logFile;
  }

  // Called when the connection drops and is tried again, once it's back, and
  // when looking for the LIVE again after a stop gives up.
  public onReconnect(listener: (state: ReconnectState) => void) {
    this._onReconnect = listener;
  }

  // The connection dropped and is coming back.
  public isReconnecting(): boolean {
    return false;
  }

  // The LIVE stopped on its own, and it's looked for again.
  public isWaiting(): boolean {
    return false;
  }

  // The channel's name as the platform gave it once connected, "" when the
  // one connected to is already it.
  public channel(): string {
    return "";
  }

  // Chat translation, set once by init.ts
  public setChatStage(stage: ChatStage) {
    this._chatStage = stage;
  }

  // Emits a chat the stage gave back, only that chat waiting for it, so a
  // staged one can land after later ones. current() false drops it: its
  // connection stopped meanwhile.
  protected emitChat(chat: ChatEvent, current: () => boolean) {
    const staged = this._chatStage?.(chat);
    if (!staged) {
      this.emit(TOKIO_EVENTS.CHAT, chat);
      return;
    }
    void staged.then((out) => {
      if (current()) this.emit(TOKIO_EVENTS.CHAT, out);
    });
  }

  // Detailed logs get a line per event, never what a chat says. Room users
  // come every few seconds and only feed overlays.
  protected override emit<K extends TOKIO_EVENTS>(
    event: K,
    data?: TokioEventMap[K],
  ): void {
    if (event !== TOKIO_EVENTS.ROOM_USER) {
      const payload: TokioEventMap[TOKIO_EVENTS] | undefined = data;
      const what =
        payload && "gift" in payload
          ? ` ${payload.gift.name} x${payload.gift.comboCount}${payload.gift.repeatEnd ? " (end)" : ""}`
          : "";
      const who =
        payload && "user" in payload
          ? payload.user.handle
            ? ` from ${viewerTag(payload.user.handle)}`
            : " from an anonymous viewer"
          : "";
      Logger.debug(`<Connector> ${event}${what}${who}`, this._logFile);
    }
    super.emit(event, data);
  }
}
