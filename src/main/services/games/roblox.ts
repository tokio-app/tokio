import { ROBLOX_GAMES, RobloxAccount, RobloxGame } from "@/common/schemas";
import type { MessageKey } from "@/common/i18n";
import { RobloxGameInfo, RobloxStatus } from "@/common/types";
import {
  formatError,
  ROBLOX_API_URL,
  ROBLOX_DEV_API_URL,
  ROBLOX_PLACE_IDS,
} from "@/common/util";
import { t } from "@/helper/i18n";
import Logger from "@/logger";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import {
  byteLength,
  ROBLOX_MESSAGE_MAX_BYTES,
  ROBLOX_PROTOCOL,
  robloxMessage,
  RobloxRunMessage,
} from "./roblox-steps";

// Where the Roblox account is kept: the store, decrypted
export type RobloxStore = {
  getRobloxAccount(): RobloxAccount;
  updateRobloxAccount(account: RobloxAccount): Promise<boolean>;
};

// What the kit reported for one run (its PROTOCOL.md), one entry per step
// that played
export type RobloxResult = {
  id: string;
  steps: { ok: boolean; code?: string; params?: Record<string, string> }[];
};

// What came of a publish: accepted, or why not. stopped: a pause or a switch
// came first; unusable: off or unpaired; rejected: the relay refused it;
// failed: Tokio can't reach Roblox.
export type PublishResult =
  | { ok: true }
  | {
      ok: false;
      reason: "stopped" | "unusable" | "rejected" | "failed";
      key?: MessageKey;
    };

export type PairResult =
  | { ok: true; name: string }
  | { ok: false; key: MessageKey; saveFailed?: true };

type Options = {
  dev?: boolean;
  // The heartbeat's wait, and its wait while a Test waits for its result
  pollMs?: number;
  testPollMs?: number;
  timeoutMs?: number;
};

type Read = {
  state: "waiting" | "connected" | "error";
  error?: string;
  place?: RobloxGame | null;
};

type Outgoing = {
  // A stop, a hello, or runs sent with gen: undefined for a Test, which takes
  // the latest and isn't dropped by a stop
  stop?: true;
  hello?: true;
  runs?: RobloxRunMessage[];
  gen?: number;
  resolve: (result: PublishResult) => void;
};

// How long the polling goes on after the Games page asks or a Test
export const WATCH_MS = 5 * 60_000;
// The relay takes 10 publishes per 10 s per token
export const PUBLISH_GAP_MS = 1000;
// The game shows the player Tokio is connected while messages come: a read
// that finds them says hello if nothing went out for this long
export const HELLO_MS = 60_000;
// A read older than this is read again before a run, see settled
export const FRESH_MS = 3000;
// Passing failures in a row before Tokio says it can't reach Roblox
export const MAX_FAILURES = 3;
// The relay caches the games' lists for a minute
const PLACES_FRESH_MS = 60_000;
// shortcut: a longer retry-after is cut to this; raise it if Roblox asks
// for longer waits
const MAX_RETRY_MS = 60_000;
const CODE = /^[2-9A-HJ-NP-Z]{6}$/;
const NOBODY: RobloxAccount = { id: "", name: "", key: "" };

const HeartbeatSchema = z.object({
  place: z.number(),
  results: z
    .array(
      z.object({
        id: z.string(),
        steps: z.array(
          z.object({
            ok: z.boolean(),
            code: z.string().optional(),
            params: z
              .record(z.string(), z.unknown())
              .optional()
              .transform((params) =>
                params
                  ? Object.fromEntries(
                      Object.entries(params).map(([k, v]) => [k, String(v)]),
                    )
                  : undefined,
              ),
          }),
        ),
      }),
    )
    .catch([]),
});

const PlaceSchema = z.object({
  placeId: z.number(),
  models: z.array(z.string()).catch([]),
  tools: z.array(z.string()).catch([]),
  events: z
    .array(
      z.object({
        id: z.string(),
        label: z.object({
          en: z.string().catch(""),
          es: z.string().catch(""),
        }),
        text: z.boolean().optional().catch(undefined),
      }),
    )
    .catch([]),
});

const PlacesSchema = z.object({
  places: z.array(z.unknown()),
});

/**
 * Tokio's Roblox games, through Tokio's relay (tokio-app/api's API.md): runs
 * go out as published messages, and the kit's heartbeat says where the
 * paired player is and how Tests went. While Tokio reads the heartbeat and
 * finds the player, a hello at least once a minute lets the game show it's
 * connected.
 *
 * Statuses: off while disabled; unpaired with no player; waiting until the
 * heartbeat says the player is in one of the games, and when it says they
 * left (or three reads in a row failed); connected with the place; error
 * when the kit speaks a newer protocol.
 */
export class RobloxConnection {
  private readonly _base: string;
  private readonly _dev: boolean;
  private readonly _pollMs: number;
  private readonly _testPollMs: number;
  private readonly _timeoutMs: number;
  private _logFile = "";
  private _store?: RobloxStore;
  private _account: RobloxAccount = NOBODY;
  private _enabled = false;
  private _read: Read = { state: "waiting" };
  private _games: RobloxStatus["games"] = {};
  private _sent = "";
  private _listener?: (status: RobloxStatus, cause?: string) => void;
  private _onResults?: (results: RobloxResult[]) => void;
  private _onUnpaired?: () => void;
  // Bumped by whatever makes a read in flight stale: pairing, unpairing,
  // turning off
  private _epoch = 0;
  private _reading: Promise<void> | null = null;
  private _readAt = 0;
  private _failures = 0;
  private _live = false;
  private _watchUntil = 0;
  private _tests = 0;
  private _timer?: NodeJS.Timeout;
  private _placesAt = 0;
  private _placesLoading = false;
  // The time of Tokio's start, or its last pause or profile switch
  private _gen = Date.now();
  private readonly _outbox: Outgoing[] = [];
  private _draining = false;
  private _inFlight?: Outgoing;
  private _publishedAt = 0;
  private _retry: AbortController | null = null;
  // One token for every pairing try in a session, see pair
  private _tryToken?: string;

  constructor({
    dev = false,
    pollMs = 10_000,
    testPollMs = 750,
    timeoutMs = 10_000,
  }: Options = {}) {
    this._dev = dev;
    this._base = dev ? ROBLOX_DEV_API_URL : ROBLOX_API_URL;
    this._pollMs = pollMs;
    this._testPollMs = testPollMs;
    this._timeoutMs = timeoutMs;
  }

  public setLogFile(file: string) {
    this._logFile = file;
  }

  /** Reads the paired player from the store, once it has loaded. */
  public setStore(store: RobloxStore) {
    this._store = store;
    this._account = store.getRobloxAccount();
    this._emit();
  }

  public get gen(): number {
    return this._gen;
  }

  public get status(): RobloxStatus {
    const paired = this._account.key
      ? { paired: { name: this._account.name } }
      : {};
    const games = this._games;
    if (!this._enabled) return { state: "off", ...paired, games };
    if (!this._account.key) return { state: "unpaired", games };
    return { ...this._read, ...paired, games };
  }

  // One listener each, GamesService. cause says why in English, for the log.
  public onStatus(listener: (status: RobloxStatus, cause?: string) => void) {
    this._listener = listener;
  }

  public onResults(listener: (results: RobloxResult[]) => void) {
    this._onResults = listener;
  }

  // The relay no longer knew the pairing, which Tokio forgot
  public onUnpaired(listener: () => void) {
    this._onUnpaired = listener;
  }

  /**
   * Turns the games on or off. Never waits for the network: startup awaits
   * configure.
   */
  public setEnabled(enabled: boolean) {
    if (enabled === this._enabled) return;
    this._enabled = enabled;
    if (enabled) {
      this._loadPlaces();
      this._poll();
      if (this._live || Date.now() < this._watchUntil) void this.refresh();
    } else {
      this._forget();
    }
    this._emit();
  }

  /** The LIVE session started or ended: the heartbeat is read during one. */
  public setLive(live: boolean) {
    this._live = live;
    if (live) {
      this._loadPlaces();
      void this.refresh();
    }
    this._poll();
  }

  /** Reads the heartbeat for WATCH_MS: the Games page asked, or a Test. */
  public watch() {
    this._watchUntil = Date.now() + WATCH_MS;
    this._loadPlaces();
    if (Date.now() - this._readAt > FRESH_MS) void this.refresh();
    this._poll();
  }

  /** Reads faster until the returned call, while a Test waits for its result. */
  public expectResults(): () => void {
    this._tests++;
    this._poll();
    let done = false;
    return () => {
      if (done) return;
      done = true;
      this._tests--;
      this._poll();
    };
  }

  /**
   * Waits for a fresh read when the player isn't in the game (any game
   * without one), so runs right after they join aren't dropped.
   */
  public async settled(game?: RobloxGame) {
    if (!this._usable() || this._read.state === "error") return;
    const there =
      this._read.state === "connected" &&
      (game === undefined || this._read.place === game);
    if (there) return;
    if (this._reading || Date.now() - this._readAt > FRESH_MS) {
      await this.refresh();
    }
  }

  /** Reads the heartbeat now, or waits for the read in flight. */
  public refresh(): Promise<void> {
    if (!this._usable()) return Promise.resolve();
    this._reading ??= this._readHeartbeat().finally(() => {
      this._reading = null;
    });
    return this._reading;
  }

  /**
   * Publishes runs, at most one message every PUBLISH_GAP_MS. With gen,
   * they're dropped if a stop comes before they go; a Test's go with the
   * latest gen.
   */
  public publish(
    runs: RobloxRunMessage[],
    gen?: number,
  ): Promise<PublishResult> {
    if (!this._usable()) {
      return Promise.resolve({ ok: false, reason: "unusable" });
    }
    return new Promise((resolve) => {
      this._outbox.push({ runs, gen, resolve });
      void this._drain();
    });
  }

  /**
   * A pause or a profile switch: a new gen, the runs of older ones still
   * waiting dropped, a retry-after wait cut short, and a stop sent first so
   * the kit drops what it holds. Sent only while on and paired.
   */
  public stop() {
    this._gen = Math.max(Date.now(), this._gen + 1);
    for (const entry of [...this._outbox]) {
      if (this._stale(entry))
        this._take(entry, { ok: false, reason: "stopped" });
    }
    this._retry?.abort();
    if (!this._usable()) return;
    // A waiting stop goes out with the latest gen, see _drain
    if (this._outbox.some((e) => e.stop && e !== this._inFlight)) return;
    // Behind only the message being sent
    const at = this._inFlight && this._outbox[0] === this._inFlight ? 1 : 0;
    this._outbox.splice(at, 0, { stop: true, resolve: () => {} });
    void this._drain();
  }

  /**
   * Pairs with the player whose game shows the code, refused while paired:
   * a second token would leave the first pairing on the relay. If the store
   * can't be saved, the new pairing is undone, on the relay too.
   */
  public async pair(input: string): Promise<PairResult> {
    if (this._account.key) return { ok: false, key: "main.roblox.rejected" };
    const code = input.trim().toUpperCase();
    if (!CODE.test(code)) return { ok: false, key: "main.roblox.wrongCode" };
    const token = (this._tryToken ??= randomBytes(32).toString("base64url"));
    let res: Response;
    try {
      res = await this._fetch("/roblox/pair", {
        method: "POST",
        token,
        body: JSON.stringify({ code }),
      });
    } catch (error) {
      this._warn(`couldn't pair -- ${formatError(error)}`);
      return { ok: false, key: "main.roblox.unreachable" };
    }
    if (res.status === 404) return { ok: false, key: "main.roblox.wrongCode" };
    if (res.status === 429) {
      return { ok: false, key: "main.roblox.tooManyTries" };
    }
    const paired = res.ok
      ? z
          .object({ userId: z.number(), name: z.string() })
          .safeParse(await res.json().catch(() => null))
      : null;
    if (!paired?.success) {
      this._warn(`couldn't pair, the relay answered ${res.status}`);
      return { ok: false, key: "main.roblox.unreachable" };
    }
    const account = {
      id: String(paired.data.userId),
      name: paired.data.name,
      key: token,
    };
    if (!(await this._setAccount(account))) {
      await this._unpairRelay(token);
      await this._setAccount(NOBODY);
      return { ok: false, key: "main.roblox.unreachable", saveFailed: true };
    }
    this._tryToken = undefined;
    Logger.info("<Games> Roblox paired.", this._logFile);
    void this.refresh();
    this._poll();
    return { ok: true, name: account.name };
  }

  /** Unpairs, on the relay and here. False when the relay can't be reached. */
  public async unpair(): Promise<{ ok: boolean; saved: boolean }> {
    const { key } = this._account;
    if (!key) return { ok: true, saved: true };
    if (!(await this._unpairRelay(key))) return { ok: false, saved: true };
    const saved = await this._setAccount(NOBODY);
    Logger.info("<Games> Roblox unpaired.", this._logFile);
    return { ok: true, saved };
  }

  private _usable() {
    return this._enabled && this._account.key !== "";
  }

  // Off or unpaired: no reads, nothing waiting to go
  private _forget() {
    this._epoch++;
    this._read = { state: "waiting" };
    this._failures = 0;
    this._readAt = 0;
    for (const entry of [...this._outbox]) {
      this._take(entry, { ok: false, reason: "unusable" });
    }
    this._retry?.abort();
    this._poll();
  }

  private async _setAccount(account: RobloxAccount): Promise<boolean> {
    this._account = account;
    this._forget();
    this._emit();
    return (await this._store?.updateRobloxAccount(account)) ?? false;
  }

  // True once the relay forgot the token (401: it already had)
  private async _unpairRelay(token: string): Promise<boolean> {
    try {
      const res = await this._fetch("/roblox/pair", {
        method: "DELETE",
        token,
      });
      if (res.ok || res.status === 401) return true;
      this._warn(`couldn't unpair, the relay answered ${res.status}`);
    } catch (error) {
      this._warn(`couldn't unpair -- ${formatError(error)}`);
    }
    return false;
  }

  // A 401: the relay doesn't know the token, so the pairing is gone
  private _lost() {
    if (!this._account.key) return;
    this._warn("the relay no longer knows this pairing, so it was forgotten");
    void this._setAccount(NOBODY);
    this._onUnpaired?.();
  }

  // Reads the heartbeat every pollMs while on, paired, and in a LIVE session,
  // a watch window or a Test
  private _poll() {
    clearTimeout(this._timer);
    this._timer = undefined;
    const wanted =
      this._live || Date.now() < this._watchUntil || this._tests > 0;
    if (!this._usable() || !wanted) return;
    this._timer = setTimeout(
      () => {
        this._timer = undefined;
        void this.refresh().then(() => this._poll());
      },
      this._tests > 0 ? this._testPollMs : this._pollMs,
    );
  }

  private async _readHeartbeat() {
    const epoch = this._epoch;
    this._readAt = Date.now();
    let res: Response;
    try {
      res = await this._fetch("/roblox/heartbeat", {
        token: this._account.key,
      });
    } catch (error) {
      if (epoch === this._epoch) this._failed(formatError(error));
      return;
    }
    if (epoch !== this._epoch) return;
    if (res.status === 401) return this._lost();
    if (res.status === 404) {
      this._failures = 0;
      return this._set({ state: "waiting" });
    }
    if (!res.ok) return this._failed(`the relay answered ${res.status}`);
    const body: unknown = await res.json().catch(() => null);
    if (epoch !== this._epoch) return;
    const version = z.object({ v: z.number() }).safeParse(body);
    if (version.success && version.data.v > ROBLOX_PROTOCOL) {
      this._failures = 0;
      return this._set(
        { state: "error", error: t("main.roblox.updateTokio") },
        `the game speaks protocol v${version.data.v}`,
      );
    }
    const heartbeat = HeartbeatSchema.safeParse(body);
    if (!version.success || !heartbeat.success) {
      return this._failed("the heartbeat couldn't be read");
    }
    this._failures = 0;
    const place = this._gameOf(heartbeat.data.place);
    // Just joined, or in another of the games: a new server, so hello now
    const found =
      this._read.state !== "connected" || this._read.place !== place;
    this._set({ state: "connected", place });
    if (found || Date.now() - this._publishedAt >= HELLO_MS) this._hello();
    if (heartbeat.data.results.length > 0) {
      this._onResults?.(heartbeat.data.results);
    }
  }

  // A passing failure keeps the last state; MAX_FAILURES in a row, waiting
  private _failed(cause: string) {
    Logger.debug(`<Games> Roblox read failed -- ${cause}`, this._logFile);
    if (++this._failures < MAX_FAILURES) return;
    this._set({ state: "waiting", error: t("main.roblox.unreachable") }, cause);
  }

  private _gameOf(place: number): RobloxGame | null {
    const kind = this._dev ? "dev" : "prod";
    return (
      ROBLOX_GAMES.find((game) => ROBLOX_PLACE_IDS[game][kind] === place) ??
      null
    );
  }

  // The games' models, tools and events, for the pickers. No token needed.
  private _loadPlaces() {
    if (!this._enabled || this._placesLoading) return;
    if (Date.now() - this._placesAt < PLACES_FRESH_MS) return;
    this._placesLoading = true;
    void (async () => {
      try {
        const res = await this._fetch("/roblox/places", {});
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const { places } = PlacesSchema.parse(await res.json());
        const games: RobloxStatus["games"] = {};
        for (const entry of places) {
          const place = PlaceSchema.safeParse(entry);
          if (!place.success) continue;
          const game = this._gameOf(place.data.placeId);
          const { models, tools, events } = place.data;
          const info: RobloxGameInfo = { models, tools, events };
          if (game) games[game] = info;
        }
        this._games = games;
        this._placesAt = Date.now();
        this._emit();
      } catch (error) {
        Logger.debug(
          `<Games> Roblox games couldn't be listed -- ${formatError(error)}`,
          this._logFile,
        );
      } finally {
        this._placesLoading = false;
      }
    })();
  }

  // Anything waiting to go out says it already
  private _hello() {
    if (this._outbox.length > 0) return;
    this._outbox.push({ hello: true, resolve: () => {} });
    void this._drain();
  }

  private _stale(entry: Outgoing) {
    return entry.gen !== undefined && entry.gen < this._gen;
  }

  private _take(entry: Outgoing, result: PublishResult) {
    const at = this._outbox.indexOf(entry);
    if (at >= 0) this._outbox.splice(at, 1);
    entry.resolve(result);
  }

  // The entries a message carries: the first, and the runs waiting behind it
  // with the same gen, in order, while the message stays within the kit's
  // bytes. So a burst, or one gift for several actions, goes out at once.
  private _together(first: Outgoing): Outgoing[] {
    const gen = first.gen ?? this._gen;
    const together = [first];
    let runs = first.runs ?? [];
    for (const entry of this._outbox.slice(1)) {
      if (!entry.runs || (entry.gen ?? this._gen) !== gen) break;
      const next = [...runs, ...(entry.runs ?? [])];
      const bytes = byteLength(robloxMessage(gen, { runs: next }));
      if (bytes > ROBLOX_MESSAGE_MAX_BYTES) break;
      together.push(entry);
      runs = next;
    }
    return together;
  }

  // Sends the outbox in order, PUBLISH_GAP_MS apart, waiting out a 429
  private async _drain() {
    if (this._draining) return;
    this._draining = true;
    try {
      while (this._outbox.length > 0) {
        const wait = this._publishedAt + PUBLISH_GAP_MS - Date.now();
        if (wait > 0) await new Promise((r) => setTimeout(r, wait));
        const entry = this._outbox[0];
        if (!entry) break;
        if (this._stale(entry)) {
          this._take(entry, { ok: false, reason: "stopped" });
          continue;
        }
        if (!this._usable()) {
          this._take(entry, { ok: false, reason: "unusable" });
          continue;
        }
        const sending = entry.runs ? this._together(entry) : [entry];
        const body = entry.runs
          ? robloxMessage(entry.gen ?? this._gen, {
              runs: sending.flatMap((sent) => sent.runs ?? []),
            })
          : robloxMessage(
              this._gen,
              entry.stop ? { stop: true } : { hello: true },
            );
        this._publishedAt = Date.now();
        this._inFlight = entry;
        const result = await this._send(body);
        if (result === "retry") continue;
        for (const sent of sending) this._take(sent, result);
      }
    } finally {
      this._draining = false;
    }
  }

  private async _send(body: string): Promise<PublishResult | "retry"> {
    let res: Response;
    try {
      res = await this._fetch("/roblox/publish", {
        method: "POST",
        token: this._account.key,
        body,
      });
    } catch (error) {
      this._inFlight = undefined;
      this._warn(`couldn't publish -- ${formatError(error)}`);
      return { ok: false, reason: "failed", key: "main.roblox.unreachable" };
    }
    this._inFlight = undefined;
    if (res.ok) return { ok: true };
    if (res.status === 401) {
      this._lost();
      return { ok: false, reason: "unusable" };
    }
    if (res.status === 429) {
      const seconds = Number(res.headers.get("retry-after"));
      const ms =
        Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 1000;
      Logger.debug(
        `<Games> Roblox is rate limited, waiting ${ms / 1000} s`,
        this._logFile,
      );
      const abort = new AbortController();
      this._retry = abort;
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, Math.min(ms, MAX_RETRY_MS));
        abort.signal.addEventListener("abort", () => {
          clearTimeout(timer);
          resolve();
        });
      });
      if (this._retry === abort) this._retry = null;
      return "retry";
    }
    if (res.status === 400 || res.status === 413) {
      this._warn(`the relay refused a message (${res.status})`);
      return { ok: false, reason: "rejected", key: "main.roblox.rejected" };
    }
    this._warn(`couldn't publish, the relay answered ${res.status}`);
    return { ok: false, reason: "failed", key: "main.roblox.unreachable" };
  }

  private _fetch(
    path: string,
    {
      method = "GET",
      token,
      body,
    }: { method?: string; token?: string; body?: string },
  ) {
    const headers: Record<string, string> = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    if (body) headers["Content-Type"] = "application/json";
    return fetch(`${this._base}${path}`, {
      method,
      headers,
      body,
      signal: AbortSignal.timeout(this._timeoutMs),
    });
  }

  private _warn(line: string) {
    Logger.warn(`<Games> Roblox ${line}`, this._logFile);
  }

  private _set(read: Read, cause?: string) {
    this._read = read;
    this._emit(cause);
  }

  // Pushed only when it changed: a heartbeat every 10 s changes nothing
  private _emit(cause?: string) {
    const status = this.status;
    const sent = JSON.stringify(status);
    if (sent === this._sent) return;
    this._sent = sent;
    this._listener?.(status, cause);
  }
}
