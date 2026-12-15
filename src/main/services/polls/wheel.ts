import { pollHelp } from "@/common/polls/view";
import { pollOptionColor, type WheelSetup } from "@/common/schemas";
import {
  type ChatEvent,
  type PollsViewer,
  type RedeemEvent,
  type UserData,
  WHEEL_RESULTS,
  type WheelResult,
  type WheelRun,
  type WheelSpin,
  type WheelVia,
} from "@/common/types";
import { t } from "@/helper/i18n";
import Logger from "@/logger";
import { randomUUID } from "node:crypto";
import { hasRole, isKeyword, pollsViewer, viewerKey, weighted } from "./common";

// The most spins that wait their turn; more are dropped
export const WHEEL_MAX_WAITING = 50;

// The platforms whose payments spin it at a rate
type Sender = "twitch" | "youtube" | "kick";

type Pending = Pick<WheelSpin, "by" | "via" | "gift">;

interface Running {
  id: string;
  setup: WheelSetup;
  segments: WheelRun["segments"];
  command: string | null;
  sends: Sender[];
  reward: string;
  waiting: Pending[];
  spin: (Omit<WheelSpin, "elapsed"> & { startedAt: number }) | null;
  // When each viewer's command spins it again, on performance.now()'s clock
  cooldowns: Map<string, number>;
  // What each viewer's payments add toward their next spin, per platform
  carry: Map<string, number>;
}

/**
 * The wheel from Show until Hide. The streamer's button, a chat command, the
 * chosen TikTok gifts, Bits, Super Chats and Kicks at their rates and a
 * Twitch reward spin it, one spin at a time, each landing by the segments'
 * chances.
 */
export class Wheel {
  private _run: Running | null = null;
  private _results: WheelResult[] = [];
  // Ends a spin's turn, then its result
  private _timeout: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly _emit: () => void,
    private readonly _log: () => string,
  ) {}

  /** Shows the saved setup, replacing a wheel that's shown. */
  public show(saved: WheelSetup) {
    const setup = structuredClone(saved);
    this.hide(false);
    this._results = [];
    this._run = {
      id: randomUUID(),
      setup,
      segments: setup.segments.map((segment, at) => ({
        text:
          segment.text.trim() ||
          t("polls.overlay.segment", { number: String(at + 1) }),
        chance: segment.chance,
        color: pollOptionColor(segment.color, at),
      })),
      command: setup.command.on ? setup.command.keyword.trim() || null : null,
      sends: (["twitch", "youtube", "kick"] as const).filter(
        (platform) => setup[platform].on,
      ),
      reward: setup.reward.trim(),
      waiting: [],
      spin: null,
      cooldowns: new Map(),
      carry: new Map(),
    };
    Logger.debug(`<Polls> The wheel showed`, this._log());
    this._emit();
  }

  /** Takes it off, with the spins waiting. */
  public hide(emit = true) {
    if (!this._run) return;
    this._clearTimeout();
    this._run = null;
    if (emit) this._emit();
  }

  /** The streamer's Spin button. */
  public spin() {
    this._queue(null, "button", 1);
  }

  /** The command alone, from a viewer with a role it asks for, off cooldown. */
  public chat({ user, comment }: ChatEvent) {
    const run = this._run;
    if (!run || !isKeyword(comment.content, run.command)) return;
    const { cooldown, roles } = run.setup.command;
    if (!hasRole(user, roles)) return;
    const key = viewerKey(user);
    const now = performance.now();
    if ((run.cooldowns.get(key) ?? 0) > now) return;
    // Only a spin that got in, so a dropped one can be tried again
    if (this._queue(user, "command", 1) > 0 && cooldown > 0) {
      run.cooldowns.set(key, now + cooldown * 1000);
    }
  }

  /** TikTok gifts added to a streak: each chosen one spins its spins. */
  public gift(user: UserData, id: number, added: number) {
    const chosen = this._run?.setup.tiktok.find((g) => g.gift === id);
    if (chosen) this._queue(user, "gift", added * chosen.spins, id);
  }

  /**
   * Bits, Super Chat dollars or Kicks while their rate is on: each whole
   * spin in the viewer's carry spins, the rest waits for their next payment.
   */
  public pay(user: UserData, platform: Sender, sent: number, via: WheelVia) {
    const run = this._run;
    if (!run || !run.sends.includes(platform)) return;
    const { every, spins } = run.setup[platform];
    const key = `${platform}:${viewerKey(user)}`;
    const carry = (run.carry.get(key) ?? 0) + (sent / every) * spins;
    if (!Number.isFinite(carry) || carry <= 0) return;
    // Float sums like 0.1 × 10 land just under the whole spin they make
    const whole = Math.floor(carry + 1e-9);
    run.carry.set(key, Math.max(0, carry - whole));
    this._queue(user, via, whole);
  }

  /** A Twitch channel points reward whose title is the setup's. */
  public redeem({ user, reward }: RedeemEvent) {
    const title = this._run?.reward.toLowerCase();
    if (title && reward.title.trim().toLowerCase() === title) {
      this._queue(user, "reward", 1);
    }
  }

  public state(): WheelRun | null {
    const run = this._run;
    if (!run) return null;
    const { spin } = run;
    return {
      id: run.id,
      title: run.setup.title.trim(),
      segments: run.segments,
      command: run.command,
      gifts: run.setup.tiktok.map((g) => g.gift),
      sends: run.sends,
      reward: run.reward,
      help: pollHelp(run.setup),
      spin: spin && {
        id: spin.id,
        at: spin.at,
        by: spin.by,
        via: spin.via,
        gift: spin.gift,
        elapsed: Math.round(performance.now() - spin.startedAt),
      },
      waiting: run.waiting.length,
      spinMs: run.setup.spin_seconds * 1000,
      resultMs: run.setup.result_seconds * 1000,
      away: run.setup.only_spinning && !spin,
    };
  }

  /** The last results since it showed, newest first. */
  public results(): WheelResult[] {
    return this._results;
  }

  /** A profile switch: the results go with the wheel. */
  public reset() {
    this.hide(false);
    this._results = [];
  }

  // Queues the spins there's room for, and gives how many
  private _queue(
    user: UserData | null,
    via: WheelVia,
    spins: number,
    gift: number | null = null,
  ): number {
    const run = this._run;
    if (!run || spins <= 0) return 0;
    const by: PollsViewer | null = user && pollsViewer(user);
    const room = WHEEL_MAX_WAITING - run.waiting.length;
    if (spins > room) {
      Logger.debug(
        `<Polls> The wheel dropped ${spins - Math.max(0, room)} spins, ${WHEEL_MAX_WAITING} wait already`,
        this._log(),
      );
    }
    const queued = Math.max(0, Math.min(spins, room));
    for (let i = 0; i < queued; i++) run.waiting.push({ by, via, gift });
    if (!run.spin) this._next(run);
    else this._emit();
    return queued;
  }

  // Starts the next spin waiting: it turns, its result shows, then the next.
  // With remove, the segment it landed on leaves once its result showed.
  private _next(run: Running) {
    const next = run.waiting.shift();
    run.spin = next
      ? {
          ...next,
          id: randomUUID(),
          at: weighted(run.segments.map((segment) => segment.chance)),
          startedAt: performance.now(),
        }
      : null;
    this._emit();
    const spin = run.spin;
    if (!spin) return;
    this._timeout = setTimeout(() => {
      this._results = [
        {
          text: run.segments[spin.at].text,
          by: spin.by,
          via: spin.via,
          gift: spin.gift,
          at: Date.now(),
        },
        ...this._results,
      ].slice(0, WHEEL_RESULTS);
      this._emit();
      this._timeout = setTimeout(() => {
        this._timeout = null;
        if (run.setup.remove && run.segments.length > 1) {
          run.segments = run.segments.toSpliced(spin.at, 1);
        }
        this._next(run);
      }, run.setup.result_seconds * 1000);
    }, run.setup.spin_seconds * 1000);
  }

  private _clearTimeout() {
    if (this._timeout) clearTimeout(this._timeout);
    this._timeout = null;
  }
}
