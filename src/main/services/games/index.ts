import {
  GameAction,
  GameEdition,
  GamesSettings,
  GameStep,
  MediaFile,
  MinecraftEdition,
  Profile,
} from "@/common/schemas";
import {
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
  generateTriggerSample,
  IMAGE_EXTENSIONS,
  isRobloxGame,
} from "@/common/util";
import type { MessageKey } from "@/common/i18n";
import { t } from "@/helper/i18n";
import { importFile } from "@/helper/library";
import { GiftStreaks } from "@/helper/streaks";
import { matchesTrigger, streakOf } from "@/helper/triggers";
import Logger from "@/logger";
import { unlink } from "node:fs/promises";
import { basename, join } from "node:path";
import { MEDIA_MAX_BYTES } from "../alerts";
import { Service, type ServiceResult } from "../shared";
import { commandValue, GameCommand, gameCommands } from "./commands";
import { MinecraftConnection } from "./minecraft";

/**
 * Why an action's commands didn't all run: offline when no game of the
 * action's edition was connected, otherwise the game refused one, with its
 * reply in message. full when the action had MAX_BACKLOG runs waiting, so
 * the event's were skipped. key is message's when Tokio failed the command,
 * not the game.
 */
type GameError = {
  offline: boolean;
  full?: boolean;
  message: string;
  key?: MessageKey;
};

// The wait between two runs of an action, so a burst doesn't flood the game
export const RUN_GAP_MS = 100;

// The runs one action can have waiting, but on Gift and Like, whose every
// gift and like count runs
export const MAX_BACKLOG = 100;

// Runs of one action for one event, filled with its values, waiting their turn
type Batch = {
  edition: MinecraftEdition;
  commands: GameCommand[];
  times: number;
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

const STATES: Record<GameStatus["state"], string> = {
  off: "is off",
  waiting: "is waiting for the game",
  connected: "is connected",
  error: "can't work",
};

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
  private _picturesFolder = "";

  // Opens nothing until configure turns Minecraft on
  constructor(
    private readonly _minecraft: Connection = new MinecraftConnection(),
  ) {
    super();
    // The connection tells only changes
    _minecraft.onStatus((status, cause) => {
      const why = cause
        ? `: ${cause}`
        : status.edition
          ? ` (${MINECRAFT_EDITION_NAMES[status.edition]}).`
          : ".";
      const line = `<Games> Minecraft ${STATES[status.state]}${why}`;
      if (status.state === "error") Logger.warn(line, this._logFile);
      else Logger.debug(line, this._logFile);
      this._onStatus?.(this.status());
    });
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
    this._games = games;
    if (switched) this.stopRuns();
  }

  // Drops every run still waiting, and stops the one being sent at its next
  // gap between mobs, as a switch does: a pause plays nothing from before it
  // later
  public stopRuns(): void {
    this._switches++;
  }

  /** Turns the connections on or off. False when one can't listen. */
  public configure(settings: GamesSettings): Promise<boolean> {
    return this._minecraft.setEnabled(settings.minecraft.enabled);
  }

  public status(): GamesStatus {
    // A0 guard: Roblox stays off until RobloxConnection reports its own
    return {
      minecraft: this._minecraft.status,
      roblox: { state: "off", games: {} },
    };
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
    this._games = games;
    if (this._unusable()) return;

    // Once per event, whichever actions it runs
    const { added, total, values } = streakOf(this._streaks, type, payload);

    const runs: Promise<void>[] = [];
    for (const action of games.actions) {
      if (!action.enabled || action.steps.length === 0) continue;
      // A0 guard: Roblox actions don't run (nor count likes) until
      // RobloxConnection
      if (isRobloxGame(action.edition)) continue;
      // The Games page has no minimum or roles: ones MCP saved before it
      // refused them would skip events for a reason no one can see
      const trigger = { ...action.trigger, min_coins: 0, roles: [] };
      if (!matchesTrigger(trigger, type, payload, added, total)) continue;

      const times = this._times(action, payload, added);
      if (times === 0) continue;
      runs.push(
        this._queue(
          action,
          this._commands(action.steps, values, action.edition),
          times,
        ),
      );
    }
    await Promise.all(runs);
  }

  // Counts a live event that a pause holds back, so the gifts of a streak
  // sent during it don't run once it ends
  public skip<K extends AppEvents>(type: K, payload: TokioEventMap[K]) {
    if (this._unusable()) return;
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
    // A0 guard: no Roblox game is reachable until RobloxConnection
    if (isRobloxGame(edition)) {
      return {
        success: false,
        error: t("main.games.notConnected", {
          listen: t("games.minecraft.listen"),
          games: t("nav.games"),
        }),
      };
    }
    const unreachable = this._unreachable(edition);
    if (unreachable) return { success: false, error: unreachable };
    const commands = this._commands(
      steps,
      generateTriggerSample(trigger, platform),
      edition,
    );
    return { success: true, data: await this._send(commands, edition) };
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
    if (
      trigger.type === TOKIO_EVENTS.LIKE &&
      typeof payload === "object" &&
      payload !== null &&
      "likeCount" in payload
    ) {
      const likes =
        (this._likes.get(action.id) ?? 0) + Math.max(0, payload.likeCount);
      this._likes.set(action.id, likes % likes_every);
      return Math.floor(likes / likes_every);
    }
    return 1;
  }

  // Nothing could reach the game: off, or the port is taken
  private _unusable() {
    const { state } = this._minecraft.status;
    return state === "off" || state === "error";
  }

  // Why the edition's commands can't run: no game, or the other edition's
  private _unreachable(edition: MinecraftEdition): string | undefined {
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

  // Adds the runs to the action's backlog, and starts its pump if it's idle.
  // Skips them when the backlog is full, but for gifts and likes.
  private _queue(action: GameAction, commands: GameCommand[], times: number) {
    if (commands.length === 0) return Promise.resolve();
    const { edition } = action;
    // A0 guard: only Minecraft's runs are queued until RobloxConnection
    if (isRobloxGame(edition)) return Promise.resolve();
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
      const batch = {
        edition,
        commands,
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
  // until the backlog is empty. Each action has its own, side by side.
  private async _pump(id: string, backlog: Batch[]) {
    this._backlogs.set(id, backlog);
    try {
      for (let first = true; backlog.length > 0; first = false) {
        if (!first) await delay(RUN_GAP_MS);
        // A Bedrock game that took over in the gap is still in its handshake
        await this._minecraft.settled();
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
        if (this._unusable()) break;
        // The batch's edition is the action's, the loop above made sure
        const unreachable = this._unreachable(batch.edition);
        if (unreachable) {
          this._onError?.(action, { offline: true, message: unreachable });
          break;
        }
        this._onRun?.(action);
        const stale = () => batch.switches !== this._switches;
        const failed = (
          await this._send(batch.commands, batch.edition, stale)
        ).find((r) => !r.ok);
        if (failed) {
          // A Bedrock game that took over is connected once its handshake ends
          if (failed.dropped) await this._minecraft.settled();
          // Turned off midway, which failed what the game hadn't answered
          if (this._unusable()) break;
          // A game that left or was replaced midway fails the commands it
          // hadn't answered, and drops the rest. Replaced by a game of its
          // edition, the run counts as done and the rest go to the new one.
          const offline = this._unreachable(batch.edition) !== undefined;
          if (offline || !failed.dropped) {
            this._onError?.(action, {
              offline,
              message: failed.message,
              key: failed.key,
            });
          }
          if (offline) break;
        }
        if (--batch.times === 0) backlog.shift()?.resolve();
      }
      for (const batch of backlog) batch.resolve();
    } catch (error) {
      for (const batch of backlog) batch.reject(error);
    } finally {
      this._backlogs.delete(id);
    }
  }

  private _fail(action: string, error: unknown) {
    const message = formatError(error);
    Logger.error(`<Games> ${action} -- ${message}`, this._logFile, error);
    return { success: false, error: message };
  }
}
