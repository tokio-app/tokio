import {
  GameAction,
  GameEdition,
  GamesSettings,
  GameStep,
  MediaFile,
  MinecraftEdition,
  MOD_GAMES,
  ModGame,
  Profile,
  RobloxGame,
} from "@/common/schemas";
import {
  ALERT_TRIGGER_LABELS,
  AlertTrigger,
  AppEvents,
  CommandResult,
  GamesStatus,
  GameStatus,
  MINECRAFT_EDITION_NAMES,
  Platform,
  TOKIO_EVENTS,
  TokioEventMap,
} from "@/common/types";
import {
  delay,
  formatAlertMessage,
  formatError,
  GameKind,
  generateTriggerSample,
  IMAGE_EXTENSIONS,
  isModGame,
  isRobloxGame,
  MOD_ACTIONS,
  modAction,
  ROBLOX_STEP_NAMES,
  robloxResultKey,
} from "@/common/util";
import type { MessageKey } from "@/common/i18n";
import { t } from "@/helper/i18n";
import { importFile } from "@/helper/library";
import { likesOf } from "@/helper/likes";
import { GiftStreaks } from "@/helper/streaks";
import { matchesTrigger, streakOf } from "@/helper/triggers";
import Logger from "@/logger";
import { unlink } from "node:fs/promises";
import { basename, join } from "node:path";
import { MEDIA_MAX_BYTES } from "../alerts";
import { Service, type ServiceResult } from "../shared";
import { commandValue, GameCommand, gameCommands } from "./commands";
import { MinecraftConnection } from "./minecraft";
import { ModConnection, ModResult, ModViewer, nameOf } from "./mods";
import {
  RobloxConnection,
  type RobloxResult,
  type RobloxStore,
} from "./roblox";
import {
  byteLength,
  ROBLOX_MESSAGE_MAX_BYTES,
  robloxMessage,
  robloxRun,
  RobloxRunMessage,
  RobloxStep,
  robloxValue,
} from "./roblox-steps";

/**
 * Why an action's commands didn't all run: offline when no game of the
 * action's edition was connected, otherwise the game refused one, with its
 * reply in message. full when the action had MAX_BACKLOG runs waiting, so
 * the event's were skipped. key is message's when Tokio failed the command,
 * or a Roblox game's result, filled with params.
 */
type GameError = {
  offline: boolean;
  full?: boolean;
  message: string;
  key?: MessageKey;
  params?: Record<string, string>;
  // A mod's English detail of its failure, for the log
  detail?: string;
};

// The wait between two runs of an action, so a burst doesn't flood the game
export const RUN_GAP_MS = 100;

// The runs one action can have waiting, but on Gift and Like, whose every
// gift and like count runs
export const MAX_BACKLOG = 100;
// How often a mod game's step it answered busy goes again, as the game's own
// Twitch queue retries
export const MOD_RETRY_MS = 1000;
// How long a Test keeps trying then. On one PC a game can pause while the
// streamer is in Tokio, so they need the time to go back to it.
export const MOD_TEST_WAIT_MS = 30_000;

// The runs whose results Tokio still listens for, see _track
const MAX_TRACKED = 1000;

// The kit's action names are at most 40 characters
const ACTION_MAX = 40;

// How long a Roblox Test waits for its result beyond its own length
export const TEST_WAIT_MS = 10_000;

// When a Test first reads its result, after the relay took it: the kit has
// usually played it and written its heartbeat by then
export const TEST_FIRST_READ_MS = 400;

// One Roblox run: the kit's steps, and how long it plays
type RobloxRun = { steps: RobloxStep[]; ms: number };

type ModStep = Extract<GameStep, { type: "mod" }>;

const modSteps = (steps: GameStep[]) =>
  steps.filter((step): step is ModStep => step.type === "mod");

// The mod's detail stays in the log
const withoutDetail = (results: ModResult[]): CommandResult[] =>
  results.map(({ command, ok, message, dropped, key }) => ({
    command,
    ok,
    message,
    ...(dropped && { dropped }),
    ...(key && { key }),
  }));

// Who set a mod game's run off, by name, and what they did: the gift's name,
// else the trigger's label in the app's language. ModConnection trims and cuts
// them.
const modViewer = (
  type: AlertTrigger,
  payload: TokioEventMap[AppEvents],
): ModViewer => {
  const label = t(ALERT_TRIGGER_LABELS[type]);
  // Music change sends the queue, with no viewer
  if (
    typeof payload !== "object" ||
    payload === null ||
    Array.isArray(payload)
  ) {
    return { cause: label };
  }
  const user = "user" in payload ? payload.user : undefined;
  const gift = "gift" in payload ? payload.gift.name.trim() : "";
  return {
    who: user?.username.trim() || user?.handle,
    cause: gift || label,
  };
};

// Runs of one action for one event, filled with its values, waiting their
// turn: Minecraft's commands, a Roblox game's run, or a mod game's steps
type Batch = {
  edition: GameEdition;
  commands: GameCommand[];
  run?: RobloxRun;
  mods?: ModStep[];
  viewer?: ModViewer;
  times: number;
  // While a mod game's run is being sent: its steps the game answered busy
  sent?: ModStep[];
  // _switches when it was queued: a batch from before a switch or a pause
  // is dropped
  switches: number;
  resolve: () => void;
  reject: (error: unknown) => void;
};

// What the service uses of the game's connection
type Connection = Pick<
  MinecraftConnection,
  "status" | "onStatus" | "setEnabled" | "send" | "settled"
>;

// And of the Roblox one
type Roblox = Pick<
  RobloxConnection,
  | "status"
  | "gen"
  | "onStatus"
  | "onResults"
  | "onUnpaired"
  | "setLogFile"
  | "setStore"
  | "setEnabled"
  | "setLive"
  | "watch"
  | "expectResults"
  | "settled"
  | "refresh"
  | "publish"
  | "stop"
  | "pair"
  | "unpair"
>;

// And of the mod games' one
type Mods = Pick<
  ModConnection,
  "status" | "onStatus" | "setLogFile" | "setEnabled" | "send" | "stop"
>;

// A Roblox run whose result Tokio listens for: a live run's action, or a
// Test waiting
type Tracked = { action: string } | { test: (result: RobloxResult) => void };

const STATES: Record<GameStatus["state"] | "unpaired", string> = {
  off: "is off",
  unpaired: "isn't paired",
  waiting: "is waiting for the game",
  connected: "is connected",
  error: "can't work",
};

// An action of a mod with those its game counts together
const countedWith = (game: ModGame, action: string) => {
  const counts = modAction(game, action)?.counts;
  const all = MOD_ACTIONS[game].filter((a) => a.counts === counts);
  return new Set(counts ? all.map(({ id }) => id) : [action]);
};

// What the steps of some of a mod's actions add up to
const amountOf = (steps: ModStep[], actions: Set<string>) =>
  steps
    .filter((step) => actions.has(step.action))
    .reduce((sum, step) => sum + step.amount, 0);

/**
 * Runs the game actions of the active profile when their trigger fires, in
 * the connected game when it's the action's edition.
 */
export class GamesService extends Service {
  // Each viewer's streak of a gift, see GiftStreaks
  private _streaks = new GiftStreaks();
  // Likes toward each Like action's next run, by action id
  private _likes = new Map<string, number>();
  // Each action's runs still to send, by action id, see _pump
  private _backlogs = new Map<string, Batch[]>();
  // The latest profile's actions, which can stop a backlog
  private _games: Pick<Profile["games"], "actions"> = { actions: [] };
  // Profile switches so far, which stop every backlog started before
  private _switches = 0;
  private _onStatus?: (status: GamesStatus) => void;
  private _onError?: (action: GameAction, error: GameError) => void;
  private _onRun?: (action: GameAction) => void;
  private _onUnpaired?: () => void;
  private _picturesFolder = "";
  // Roblox runs by id, until their result comes or MAX_TRACKED newer ones
  // push them out
  private _tracked = new Map<string, Tracked>();
  private readonly _runPrefix = Date.now().toString(36);
  private _runCount = 0;

  // Opens nothing until configure turns a game on
  constructor(
    private readonly _minecraft: Connection = new MinecraftConnection(),
    private readonly _roblox: Roblox = new RobloxConnection(),
    private readonly _mods: Mods = new ModConnection(),
  ) {
    super();
    _mods.onStatus((game, status, cause) =>
      this._logStatus(nameOf(game), status.state, cause),
    );
    _roblox.onStatus((status, cause) =>
      this._logStatus(
        "Roblox",
        status.state,
        cause,
        status.state === "connected"
          ? (status.place ?? "another place")
          : undefined,
      ),
    );
    _roblox.onResults((results) => this._results(results));
    _roblox.onUnpaired(() => this._onUnpaired?.());
    // The connection tells only changes
    _minecraft.onStatus((status, cause) =>
      this._logStatus(
        "Minecraft",
        status.state,
        cause,
        status.edition && MINECRAFT_EDITION_NAMES[status.edition],
      ),
    );
  }

  // A game's new status, logged once (an error at warn) and pushed
  private _logStatus(
    game: string,
    state: keyof typeof STATES,
    cause?: string,
    detail?: string,
  ) {
    const why = cause ? `: ${cause}` : detail ? ` (${detail}).` : ".";
    const line = `<Games> ${game} ${STATES[state]}${why}`;
    if (state === "error") Logger.warn(line, this._logFile);
    else Logger.debug(line, this._logFile);
    this._onStatus?.(this.status());
  }

  public override setLogFile(logFile: string): void {
    super.setLogFile(logFile);
    this._roblox.setLogFile(logFile);
    this._mods.setLogFile(logFile);
  }

  /** The store, once loaded, which keeps the Roblox pairing. */
  public initialize({ store }: { store: RobloxStore }) {
    this._roblox.setStore(store);
  }

  public setPicturesFolder(folder: string): void {
    this._picturesFolder = folder;
  }

  // The active profile's actions after a save or a switch, so backlogs stop at
  // once. A switch stops them all: clones and imports keep the action ids.
  public setGames(
    games: Pick<Profile["games"], "actions">,
    switched = false,
  ): void {
    const { actions } = this._games;
    this._games = games;
    if (switched) return this.stopRuns();
    // A mod goes on with what it took, like a ball rain, until it's told
    for (const { id, edition, enabled } of actions) {
      const still = games.actions.find((action) => action.id === id)?.enabled;
      if (enabled && !still && isModGame(edition)) this._mods.stop(edition);
    }
  }

  // Drops every run still waiting, and stops the one being sent at its next
  // gap between mobs, as a switch does: a pause plays nothing from before it
  // later. Roblox's kit and the mods get a stop too, for what they hold.
  public stopRuns(): void {
    this._switches++;
    this._roblox.stop();
    for (const game of MOD_GAMES) this._mods.stop(game);
  }

  /**
   * Turns the connections on or off. False when Minecraft or the mod games'
   * port can't listen (status says which): Roblox's never waits for the
   * network.
   */
  public async configure(settings: GamesSettings): Promise<boolean> {
    this._roblox.setEnabled(settings.roblox.enabled);
    const listened = await Promise.all([
      this._minecraft.setEnabled(settings.minecraft.enabled),
      ...MOD_GAMES.map((game) =>
        this._mods.setEnabled(game, settings[game].enabled),
      ),
    ]);
    return listened.every(Boolean);
  }

  public status(): GamesStatus {
    return {
      minecraft: this._minecraft.status,
      roblox: this._roblox.status,
      // One key per mod game: tsc asks for a new one's
      playrooms: this._mods.status("playrooms"),
      ballpicker: this._mods.status("ballpicker"),
      peak: this._mods.status("peak"),
      onemillioncoins: this._mods.status("onemillioncoins"),
      shredabillion: this._mods.status("shredabillion"),
      quadrillioncarrots: this._mods.status("quadrillioncarrots"),
      drinktheocean: this._mods.status("drinktheocean"),
      howtofish: this._mods.status("howtofish"),
    };
  }

  /** The LIVE session started or ended: Roblox's heartbeat is read in one. */
  public setLive(live: boolean) {
    this._roblox.setLive(live);
  }

  /** The Games page asked: Roblox's heartbeat is read for a while. */
  public watch() {
    this._roblox.watch();
  }

  public pairRoblox(code: string) {
    return this._roblox.pair(code);
  }

  public unpairRoblox() {
    return this._roblox.unpair();
  }

  // One listener, init.ts: the relay no longer knew the pairing
  public onRobloxUnpaired(listener: () => void) {
    this._onUnpaired = listener;
  }

  // One listener, init.ts
  public onStatus(listener: (status: GamesStatus) => void) {
    this._onStatus = listener;
  }

  // One listener, init.ts, which turns failures into notices
  public onError(listener: (action: GameAction, error: GameError) => void) {
    this._onError = listener;
  }

  // One listener, init.ts, which lights the action's row on the overlay
  public onRun(listener: (action: GameAction) => void) {
    this._onRun = listener;
  }

  /** Copies a local image into the Minecraft pictures folder. */
  public async importPicture(
    srcPath: string,
  ): Promise<ServiceResult<MediaFile>> {
    try {
      const { entry } = await importFile(
        srcPath,
        this._picturesFolder,
        IMAGE_EXTENSIONS,
        MEDIA_MAX_BYTES,
      );
      return { success: true, data: entry };
    } catch (error) {
      return this._fail("Unable to import picture", error);
    }
  }

  public async deletePicture(file: string): Promise<ServiceResult<void>> {
    try {
      await unlink(join(this._picturesFolder, basename(file)));
      return { success: true };
    } catch (error) {
      return this._fail("Unable to delete picture", error);
    }
  }

  /**
   * Runs every enabled action that matches the live event, after the runs
   * each action already has waiting. Resolves once the game answered this
   * event's commands, or they were dropped.
   */
  public async handle<K extends AppEvents>(
    type: K,
    payload: TokioEventMap[K],
    games: Pick<Profile["games"], "actions">,
  ) {
    this.setGames(games);
    if (this._allUnusable()) return;

    // Once per event, whichever actions it runs
    const { added, total, values } = streakOf(this._streaks, type, payload);

    const runs: Promise<void>[] = [];
    for (const action of games.actions) {
      if (!action.enabled || action.steps.length === 0) continue;
      // Before _times, so a Like action of a game turned off counts nothing
      if (this._unusable(action.edition)) continue;
      // The Games page has no minimum or roles: ones MCP saved before it
      // refused them would skip events for a reason no one can see
      const trigger = { ...action.trigger, min_coins: 0, roles: [] };
      if (!matchesTrigger(trigger, type, payload, added, total)) continue;

      const times = this._times(action, payload, added);
      if (times === 0) continue;
      runs.push(this._queue(action, values, times));
    }
    await Promise.all(runs);
  }

  // Counts a live event that a pause holds back, so the gifts of a streak
  // sent during it don't run once it ends
  public skip<K extends AppEvents>(type: K, payload: TokioEventMap[K]) {
    if (this._allUnusable()) return;
    streakOf(this._streaks, type, payload);
  }

  /**
   * Runs the steps once with a sample of the trigger's event, as the
   * platform sends it.
   */
  public async test({
    edition,
    trigger,
    platform,
    steps,
  }: {
    edition: GameEdition;
    trigger: AlertTrigger;
    platform?: Platform;
    steps: GameStep[];
  }): Promise<ServiceResult<CommandResult[]>> {
    const sample = generateTriggerSample(trigger, platform);
    if (isRobloxGame(edition)) return this._testRoblox(edition, steps, sample);
    const unreachable = this._unreachable(edition);
    if (unreachable) return { success: false, error: unreachable };
    if (isModGame(edition)) {
      const until = Date.now() + MOD_TEST_WAIT_MS;
      const results = await this._sendModsUntilTaken(
        edition,
        modSteps(steps),
        modViewer(trigger, sample),
        () => Date.now() >= until,
      );
      return { success: true, data: withoutDetail(results) };
    }
    const commands = this._commands(steps, sample, edition);
    return { success: true, data: await this._send(commands, edition) };
  }

  // Sent as its own action, so it never waits behind a backlog. Its timer
  // starts once the relay took it; its result comes in the heartbeat.
  private async _testRoblox(
    game: RobloxGame,
    steps: GameStep[],
    sample: TokioEventMap[AppEvents],
  ): Promise<ServiceResult<CommandResult[]>> {
    this._roblox.watch();
    const unusable = this._robloxUnusable();
    if (unusable) return { success: false, error: unusable };
    await this._roblox.settled(game);
    const unreachable = this._unreachable(game);
    if (unreachable) return { success: false, error: unreachable };
    const run = this._robloxRun(steps, sample);
    if (run.steps.length === 0) return { success: true, data: [] };
    const id = this._runId();
    const runs = [{ id, action: `test:${id}`, steps: run.steps }];
    if (
      byteLength(robloxMessage(this._roblox.gen, { runs })) >
      ROBLOX_MESSAGE_MAX_BYTES
    ) {
      return { success: false, error: t("main.roblox.tooLarge") };
    }

    let answer: (result: RobloxResult) => void = () => {};
    const result = new Promise<RobloxResult>((resolve) => (answer = resolve));
    const done = this._roblox.expectResults();
    try {
      const sent = await this._roblox.publish(runs);
      if (!sent.ok) {
        return {
          success: false,
          error: sent.key
            ? t(sent.key)
            : (this._robloxUnusable() ?? t("main.roblox.unreachable")),
        };
      }
      this._track(id, { test: answer });
      const early = setTimeout(
        () => void this._roblox.refresh(),
        TEST_FIRST_READ_MS,
      );
      let timer: NodeJS.Timeout | undefined;
      const timeout = new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), run.ms + TEST_WAIT_MS);
      });
      const answered = await Promise.race([result, timeout]);
      clearTimeout(timer);
      clearTimeout(early);
      if (!answered) {
        this._tracked.delete(id);
        return {
          success: false,
          error: this._unreachable(game) ?? t("main.roblox.noAnswer"),
        };
      }
      return {
        success: true,
        data: answered.steps.map((step, i) => ({
          command: t(ROBLOX_STEP_NAMES[run.steps[i]?.type ?? "message"]),
          ok: step.ok,
          message: step.ok
            ? ""
            : t(robloxResultKey(step.code ?? ""), step.params),
        })),
      };
    } finally {
      done();
    }
  }

  /**
   * Forgets the gift streaks, as their ends may be missed, and the likes
   * counted toward each Like action. Runs already waiting still go out.
   */
  public clear() {
    this._streaks.clear();
    this._likes.clear();
  }

  // How many times a matching action runs for the event: once for each gift
  // on every gift, once for every likes_every likes on Like (the rest count
  // toward its next run), otherwise once
  private _times(
    action: GameAction,
    payload: TokioEventMap[AppEvents],
    added: number,
  ) {
    const { trigger, likes_every } = action;
    if (trigger.type === TOKIO_EVENTS.GIFT && trigger.every_gift) {
      return added;
    }
    const counted = likesOf(payload);
    if (trigger.type === TOKIO_EVENTS.LIKE && counted !== null) {
      // Lowering likes_every mid-LIVE must not turn the kept likes into a burst
      const kept = Math.min(this._likes.get(action.id) ?? 0, likes_every - 1);
      const likes = kept + counted;
      this._likes.set(action.id, likes % likes_every);
      return Math.floor(likes / likes_every);
    }
    return 1;
  }

  // Nothing could reach the game of the edition or kind: Minecraft off, or
  // its port taken; Roblox off, unpaired, or a kit newer than Tokio; a mod
  // game off, or the mods' port taken. Its runs drop quietly.
  private _unusable(game: GameEdition | Exclude<GameKind, "mod">) {
    if (game === "roblox" || isRobloxGame(game)) {
      const { state } = this._roblox.status;
      return state === "off" || state === "unpaired" || state === "error";
    }
    const { state } = isModGame(game)
      ? this._mods.status(game)
      : this._minecraft.status;
    return state === "off" || state === "error";
  }

  private _allUnusable() {
    return (
      this._unusable("minecraft") &&
      this._unusable("roblox") &&
      MOD_GAMES.every((game) => this._unusable(game))
    );
  }

  // Why Roblox is unusable, for a Test
  private _robloxUnusable(): string | undefined {
    const status = this._roblox.status;
    const games = t("nav.games");
    if (status.state === "off") return t("main.games.robloxOff", { games });
    if (status.state === "unpaired") {
      return t("main.games.robloxUnpaired", { games });
    }
    if (status.state === "error") return status.error;
    return undefined;
  }

  // Why the edition's commands can't run: no game, or the other edition's.
  // A Roblox game's run only while the player is in that game.
  private _unreachable(edition: GameEdition): string | undefined {
    if (isRobloxGame(edition)) {
      const status = this._roblox.status;
      if (status.state === "connected" && status.place === edition) {
        return undefined;
      }
      return (
        status.error ??
        t("main.games.joinRoblox", { game: t(`roblox.games.${edition}.name`) })
      );
    }
    if (isModGame(edition)) {
      const status = this._mods.status(edition);
      const game = t(`mods.games.${edition}.name`);
      if (status.state === "connected") return undefined;
      if (status.state === "off") {
        return t("main.games.modOff", { game, games: t("nav.games") });
      }
      return status.error ?? t("main.games.modNotConnected", { game });
    }
    const status = this._minecraft.status;
    if (status.state !== "connected")
      return t("main.games.notConnected", {
        listen: t("games.minecraft.listen"),
        games: t("nav.games"),
      });
    if (status.edition !== edition) {
      return t("main.games.connectEdition", {
        edition: MINECRAFT_EDITION_NAMES[edition],
      });
    }
    return undefined;
  }

  // One run's commands
  private _commands(
    steps: GameStep[],
    payload: TokioEventMap[AppEvents],
    edition: MinecraftEdition,
  ) {
    const fill = (text: string) =>
      formatAlertMessage(text, payload, commandValue);
    return steps.flatMap((step) => gameCommands(step, fill, edition));
  }

  // One Roblox run, each value made safe for the kit
  private _robloxRun(steps: GameStep[], payload: TokioEventMap[AppEvents]) {
    return robloxRun(steps, (text) =>
      formatAlertMessage(text, payload, (value) => robloxValue(value)),
    );
  }

  // Unique among this session's runs, at most 32 characters
  private _runId() {
    return `${this._runPrefix}-${(++this._runCount).toString(36)}`;
  }

  // Listens for the run's result, forgetting the oldest past MAX_TRACKED:
  // runs that went fine never get one
  private _track(id: string, tracked: Tracked) {
    this._tracked.set(id, tracked);
    if (this._tracked.size > MAX_TRACKED) {
      this._tracked.delete(this._tracked.keys().next().value!);
    }
  }

  // The kit's results, which every heartbeat repeats: each run's handled
  // once, others ignored. A live run's failure becomes a notice.
  private _results(results: RobloxResult[]) {
    for (const result of results) {
      const tracked = this._tracked.get(result.id);
      if (!tracked) continue;
      this._tracked.delete(result.id);
      if ("test" in tracked) {
        tracked.test(result);
        continue;
      }
      const failed = result.steps.find((step) => !step.ok);
      const action = this._games.actions.find((a) => a.id === tracked.action);
      if (!failed || !action) continue;
      const key = robloxResultKey(failed.code ?? "");
      this._onError?.(action, {
        offline: false,
        message: t(key, failed.params),
        key,
        params: failed.params,
      });
    }
  }

  // Sent at once, in order, as the connection queues them, up to a wait: the
  // rest go once those are answered and the wait is over. A oneOf is picked
  // here, so each run of a batch gets its own. Stops when the game left,
  // Minecraft was turned off or a game of the other edition took over,
  // leaving out what wasn't sent, or after a gap once stale says a switch or
  // a pause came. Never in a launch's wait: its teleport stops the climb.
  private async _send(
    commands: GameCommand[],
    edition: MinecraftEdition,
    stale?: () => boolean,
  ) {
    const results: CommandResult[] = [];
    let sending: { command: string; mayFail?: boolean }[] = [];
    // False once a failure leaves no game of the edition: the rest would go
    // nowhere, after waiting out every wait. A refused command goes on, and
    // so does a game of the edition that took over, once ready.
    const answers = async () => {
      const sent = sending.map(async ({ command, mayFail }) => {
        const result = await this._minecraft.send(command, edition);
        // A clear that found nothing to take did its job; one that never
        // reached the game, or got no answer, still fails
        return mayFail && !result.key ? { ...result, ok: true } : result;
      });
      sending = [];
      const answered = await Promise.all(sent);
      results.push(...answered);
      if (answered.every((result) => result.ok)) return true;
      await this._minecraft.settled();
      const { state, edition: now } = this._minecraft.status;
      return state === "connected" && now === edition;
    };
    for (const command of commands) {
      if (typeof command === "string") {
        sending.push({ command });
      } else if ("mayFail" in command) {
        sending.push({ command: command.mayFail, mayFail: true });
      } else if ("oneOf" in command) {
        const { oneOf } = command;
        sending.push({
          command: oneOf[Math.floor(Math.random() * oneOf.length)],
        });
      } else {
        if (!(await answers())) return results;
        await delay(command.wait);
        if (command.gap && stale?.()) return results;
      }
    }
    await answers();
    return results;
  }

  // One request per step, all sent at once: the mod does them in order. A
  // refused step doesn't stop the ones after it. Each says how many more of
  // what it brings are still to come, itself aside when it goes `again`.
  private _sendMods(
    game: ModGame,
    steps: ModStep[],
    viewer: ModViewer,
    again = false,
  ) {
    return Promise.all(
      steps.map((step) => {
        const waiting =
          this._waiting(game, countedWith(game, step.action)) -
          (again ? step.amount : 0);
        return this._mods.send(
          game,
          waiting > 0 ? { ...step, waiting } : step,
          viewer,
        );
      }),
    );
  }

  // What some of a mod's actions still have to bring, in every backlog: the
  // runs not sent yet, and the steps the game answered busy. Not what's on its
  // way for the first time: the game is taking it, and would count it twice.
  private _waiting(game: ModGame, actions: Set<string>) {
    return [...this._backlogs.values()]
      .flat()
      .filter(
        ({ edition, switches }) =>
          edition === game && switches === this._switches,
      )
      .reduce(
        (sum, { mods = [], times, sent }) =>
          sum +
          amountOf(mods, actions) * (sent ? times - 1 : times) +
          amountOf(sent ?? [], actions),
        0,
      );
  }

  // A step the game answers busy (a scare playing, the player dying, the next
  // shift loading) goes again every MOD_RETRY_MS until the game takes it,
  // or `stopped` says so. A live run has no time limit (the user's call),
  // holding the action's backlog. The run's other steps don't wait for it. A
  // step it stopped on is still `busy` in the results. A game that left
  // answers the next try as not connected.
  private async _sendModsUntilTaken(
    game: ModGame,
    steps: ModStep[],
    viewer: ModViewer,
    stopped: () => boolean,
    batch?: Batch,
  ) {
    if (batch) batch.sent = [];
    const results = await this._sendMods(game, steps, viewer);
    let waiting = results.flatMap((result, i) => (result.busy ? [i] : []));
    while (waiting.length > 0) {
      if (batch) batch.sent = waiting.map((i) => steps[i]);
      await delay(MOD_RETRY_MS);
      if (stopped()) break;
      const again = await this._sendMods(
        game,
        waiting.map((i) => steps[i]),
        viewer,
        batch !== undefined,
      );
      waiting.forEach((step, i) => (results[step] = again[i]));
      waiting = waiting.filter((step) => results[step].busy);
    }
    if (batch) batch.sent = [];
    return results;
  }

  // Adds the runs to the action's backlog, and starts its pump if it's idle.
  // Skips them when the backlog is full, but for gifts and likes.
  private _queue(
    action: GameAction,
    payload: TokioEventMap[AppEvents],
    times: number,
  ) {
    const { edition } = action;
    const run = isRobloxGame(edition)
      ? this._robloxRun(action.steps, payload)
      : undefined;
    const mods = isModGame(edition) ? modSteps(action.steps) : undefined;
    const viewer = mods && modViewer(action.trigger.type, payload);
    const commands =
      isRobloxGame(edition) || isModGame(edition)
        ? []
        : this._commands(action.steps, payload, edition);
    if ((run?.steps ?? mods ?? commands).length === 0) {
      return Promise.resolve();
    }
    const { type } = action.trigger;
    // Counted only when capped: a gift action's backlog can grow long
    const waiting =
      type === TOKIO_EVENTS.GIFT || type === TOKIO_EVENTS.LIKE
        ? undefined
        : this._backlogs
            .get(action.id)
            ?.filter((batch) => batch.switches === this._switches)
            .reduce((runs, batch) => runs + batch.times, 0);
    if (waiting !== undefined && waiting + times > MAX_BACKLOG) {
      this._onError?.(action, {
        offline: false,
        full: true,
        message: `${MAX_BACKLOG} runs are waiting.`,
      });
      return Promise.resolve();
    }
    return new Promise<void>((resolve, reject) => {
      const batch: Batch = {
        edition,
        commands,
        run,
        mods,
        viewer,
        times,
        switches: this._switches,
        resolve,
        reject,
      };
      const backlog = this._backlogs.get(action.id);
      if (backlog) backlog.push(batch);
      else void this._pump(action.id, [batch]);
    });
  }

  // Sends one run at a time, RUN_GAP_MS after the last one was answered,
  // until the backlog is empty. Each action has its own, side by side. A
  // Roblox game's go all at once, as many as fit a message, see _publish.
  private async _pump(id: string, backlog: Batch[]) {
    this._backlogs.set(id, backlog);
    try {
      for (let first = true; backlog.length > 0; first = false) {
        if (!first) await delay(RUN_GAP_MS);
        // A Bedrock game that took over in the gap is still in its handshake,
        // and a Roblox player who just joined isn't in the last heartbeat
        // A mod game has no handshake
        const next = backlog[0].edition;
        if (isRobloxGame(next)) await this._roblox.settled(next);
        else if (!isModGame(next)) await this._minecraft.settled();
        // Stopped when the latest profile removed or disabled the action; runs
        // it accepted keep their commands if only steps changed
        const action = this._games.actions.find((a) => a.id === id);
        if (!action?.enabled) break;
        // Runs accepted before a switch or a pause, or for the action's old
        // edition, are dropped; the rest go on
        while (
          backlog.length > 0 &&
          (backlog[0].switches !== this._switches ||
            backlog[0].edition !== action.edition)
        ) {
          backlog.shift()?.resolve();
        }
        const batch = backlog[0];
        if (!batch) break;
        // Turned off: dropped quietly, as handle skips everything then
        if (this._unusable(batch.edition)) break;
        // The batch's edition is the action's, the loop above made sure
        const unreachable = this._unreachable(batch.edition);
        if (unreachable) {
          this._onError?.(action, { offline: true, message: unreachable });
          break;
        }
        const { edition } = batch;
        if (isRobloxGame(edition)) {
          if (!batch.run) break;
          if (!(await this._publish(action, backlog))) break;
          while (backlog.length > 0 && backlog[0].times <= 0) {
            backlog.shift()?.resolve();
          }
          continue;
        }
        const stale = () => batch.switches !== this._switches;
        this._onRun?.(action);
        // A pause, a switch or the action turned off stops a mod game's run:
        // what never ran is left out, as _send leaves out what it didn't send
        const results: ModResult[] = isModGame(edition)
          ? (
              await this._sendModsUntilTaken(
                edition,
                batch.mods ?? [],
                batch.viewer ?? {},
                () =>
                  stale() ||
                  !this._games.actions.find((a) => a.id === id)?.enabled,
                batch,
              )
            ).filter((result) => !result.busy)
          : await this._send(batch.commands, edition, stale);
        const failed = results.find((r) => !r.ok);
        if (failed) {
          // A Bedrock game that took over is connected once its handshake ends
          if (failed.dropped && !isModGame(edition)) {
            await this._minecraft.settled();
          }
          // Turned off midway, which failed what the game hadn't answered
          if (this._unusable(edition)) break;
          // A game that left or was replaced midway fails the commands it
          // hadn't answered, and drops the rest. Replaced by a game of its
          // edition, the run counts as done and the rest go to the new one.
          const offline = this._unreachable(edition) !== undefined;
          if (offline || !failed.dropped) {
            this._onError?.(action, {
              offline,
              message: failed.message,
              key: failed.key,
              detail: failed.detail,
            });
          }
          if (offline) break;
        }
        batch.sent = undefined;
        if (--batch.times === 0) backlog.shift()?.resolve();
      }
      for (const batch of backlog) batch.resolve();
    } catch (error) {
      for (const batch of backlog) batch.reject(error);
    } finally {
      this._backlogs.delete(id);
    }
  }

  // Publishes every waiting run of the action that fits in one message, from
  // each batch still current, each with its own id, and doesn't wait for them
  // to play: the kit plays an action's runs in order by itself, so a burst
  // goes out as it comes. False when the rest of the backlog should drop:
  // Roblox turned unusable, or Tokio can't reach it (with one notice).
  private async _publish(
    action: GameAction,
    backlog: Batch[],
  ): Promise<boolean> {
    const gen = this._roblox.gen;
    const name = action.id.slice(0, ACTION_MAX);
    const runs: RobloxRunMessage[] = [];
    const taken: [Batch, number][] = [];
    for (const batch of backlog) {
      const current =
        batch.switches === this._switches && batch.edition === action.edition;
      if (!current || !batch.run) break;
      let count = 0;
      while (count < batch.times) {
        const run = { id: this._runId(), action: name, steps: batch.run.steps };
        const bytes = byteLength(robloxMessage(gen, { runs: [...runs, run] }));
        if (bytes > ROBLOX_MESSAGE_MAX_BYTES) break;
        runs.push(run);
        count++;
      }
      if (count > 0) taken.push([batch, count]);
      if (count < batch.times) break;
    }
    if (runs.length === 0) {
      // The first run alone is too big for one message
      this._onError?.(action, {
        offline: false,
        message: t("main.roblox.tooLarge"),
        key: "main.roblox.tooLarge",
      });
      backlog[0].times = 0;
      return true;
    }
    const sent = await this._roblox.publish(runs, gen);
    const done = () => {
      for (const [batch, count] of taken) batch.times -= count;
    };
    if (sent.ok) {
      for (const { id } of runs) this._track(id, { action: action.id });
      this._onRun?.(action);
      done();
      return true;
    }
    // Dropped by a pause or a switch: the loop drops the batches
    if (sent.reason === "stopped") return true;
    if (sent.reason === "unusable") return false;
    this._onError?.(action, {
      offline: false,
      message: sent.key ? t(sent.key) : "",
      key: sent.key,
    });
    // A refused message fails alone; the runs after it go on
    if (sent.reason === "rejected") {
      done();
      return true;
    }
    return false;
  }
  private _fail(action: string, error: unknown) {
    const message = formatError(error);
    Logger.error(`<Games> ${action} -- ${message}`, this._logFile, error);
    return { success: false, error: message };
  }
}
