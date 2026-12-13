import {
  PollsSettings,
  PollsSettingsSchema,
  PollVotes,
} from "@/common/schemas";
import type {
  ChatEvent,
  GiftEvent,
  PollRun,
  PollsState,
  UserData,
} from "@/common/types";
import { GIFT_CURRENCY, platformOf } from "@/common/util";
import { GiftStreaks } from "@/helper/streaks";
import Logger from "@/logger";
import { randomUUID } from "node:crypto";
import { Service, ServiceResult } from "../shared";

// How long an ended poll's result stays on the overlay
export const POLL_RESULT_MS = 20_000;

// Why a start failed: fewer than two options with text, an option without a
// gift with gift votes, or two options sharing one
export type PollStartError = "options" | "gift" | "gifts";

interface Running {
  id: string;
  question: string;
  votes: PollVotes;
  options: { text: string; gift: number | null }[];
  // Each viewer's vote with chat votes, their last one
  voters: Map<string, number>;
  // Each option's coins with gift votes
  coins: number[];
  // On performance.now()'s clock, null without a time limit
  endsAt: number | null;
  ended: boolean;
}

// Handles repeat across platforms, ids don't (other platforms' are prefixed),
// as the countdown keys its chat cooldowns
const viewerKey = (user: UserData) =>
  user.userId || `${user.platform ?? "tiktok"}:${user.handle || user.username}`;

/**
 * The active profile's polls and giveaways: its settings, and the poll that
 * runs, in memory only. Votes come from chat or TikTok's gifts while it's
 * open; an ended poll's result stays POLL_RESULT_MS.
 */
export class PollsService extends Service {
  private _settings = PollsSettingsSchema.parse({});
  private _poll: Running | null = null;
  // Ends a timed poll, then clears an ended one
  private _timeout: ReturnType<typeof setTimeout> | null = null;
  private _streaks = new GiftStreaks();
  private _listeners: (() => void)[] = [];

  /** Takes a profile's settings: a profile switch, which cancels a poll. */
  public load(settings: PollsSettings) {
    this._settings = settings;
    this._clear();
    this._emit();
  }

  public settings(): PollsSettings {
    return this._settings;
  }

  /** After a save: a running poll keeps the setup it started with. */
  public setSettings(settings: PollsSettings) {
    this._settings = PollsSettingsSchema.parse(settings);
    this._emit();
  }

  /** Starts the saved setup, replacing a poll that runs or just ended. */
  public startPoll(): ServiceResult & { error?: PollStartError } {
    const setup = this._settings.poll;
    const options = setup.options
      .map((option) => ({ text: option.text.trim(), gift: option.gift }))
      .filter((option) => option.text !== "");
    if (options.length < 2) return { success: false, error: "options" };
    if (setup.votes === "gift") {
      if (options.some((option) => option.gift === null)) {
        return { success: false, error: "gift" };
      }
      const gifts = new Set(options.map((option) => option.gift));
      if (gifts.size < options.length) {
        return { success: false, error: "gifts" };
      }
    }

    this._clear();
    const ms = setup.seconds * 1000;
    this._poll = {
      id: randomUUID(),
      question: setup.question.trim(),
      votes: setup.votes,
      options,
      voters: new Map(),
      coins: options.map(() => 0),
      endsAt: ms > 0 ? performance.now() + ms : null,
      ended: false,
    };
    if (ms > 0) this._timeout = setTimeout(() => this.endPoll(), ms);
    Logger.debug(
      `<Polls> A poll started with ${options.length} options, by ${setup.votes}`,
      this._logFile,
    );
    this._emit();
    return { success: true };
  }

  /** Ends it now. Its result stays POLL_RESULT_MS, then clears. */
  public endPoll() {
    const poll = this._poll;
    if (!poll || poll.ended) return;
    this._clearTimeout();
    poll.ended = true;
    this._timeout = setTimeout(() => {
      this._timeout = null;
      this._poll = null;
      this._emit();
    }, POLL_RESULT_MS);
    Logger.debug(`<Polls> A poll ended`, this._logFile);
    this._emit();
  }

  /** Takes it off at once. */
  public cancelPoll() {
    if (!this._poll) return;
    this._clear();
    this._emit();
  }

  /** A message that's only an option's number votes for it, any platform. */
  public chat({ user, comment }: ChatEvent) {
    const poll = this._open("chat");
    const text = comment.content.trim();
    if (!poll || !/^\d{1,2}$/.test(text)) return;
    const at = Number(text) - 1;
    if (at < 0 || at >= poll.options.length) return;
    const key = viewerKey(user);
    if (poll.voters.get(key) === at) return;
    poll.voters.set(key, at);
    this._emit();
  }

  /** An option's TikTok gift adds its coins, each gift of a streak once. */
  public gift(event: GiftEvent) {
    // Through the streaks even while closed, so a streak begun before the
    // start counts only what comes after
    const { added } = this._streaks.add(event);
    const poll = this._open("gift");
    // Only TikTok's gifts have a price: YouTube's add nothing
    if (!poll || added === 0 || !GIFT_CURRENCY[platformOf(event.user)]) return;
    const at = poll.options.findIndex(
      (option) => option.gift === Number(event.gift.id),
    );
    const coins = added * Math.max(0, event.gift.coins);
    if (at < 0 || coins === 0) return;
    poll.coins[at] += coins;
    this._emit();
  }

  /** Gift streaks' ends may be missed once the LIVE drops. */
  public disconnected() {
    this._streaks.clear();
  }

  public state(): PollsState {
    const poll = this._poll;
    if (!poll) return { poll: null };
    const counts =
      poll.votes === "gift" ? [...poll.coins] : poll.options.map(() => 0);
    if (poll.votes === "chat")
      for (const at of poll.voters.values()) counts[at]++;
    const run: PollRun = {
      id: poll.id,
      question: poll.question,
      votes: poll.votes,
      options: poll.options.map((option, at) => ({
        ...option,
        count: counts[at],
      })),
      remaining:
        poll.ended || poll.endsAt === null
          ? null
          : Math.max(0, Math.round(poll.endsAt - performance.now())),
      ended: poll.ended,
    };
    return { poll: run };
  }

  /** The listener runs on every change: settings, a start, a vote, the end. */
  public onChange(listener: () => void) {
    this._listeners.push(listener);
  }

  private _open(votes: PollVotes): Running | null {
    const poll = this._poll;
    return poll && !poll.ended && poll.votes === votes ? poll : null;
  }

  private _clear() {
    this._clearTimeout();
    this._poll = null;
  }

  private _clearTimeout() {
    if (this._timeout) clearTimeout(this._timeout);
    this._timeout = null;
  }

  private _emit() {
    for (const listener of this._listeners) listener();
  }
}
