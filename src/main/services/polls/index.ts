import {
  PollPayments,
  PollsSettings,
  PollsSettingsSchema,
  PollVotes,
} from "@/common/schemas";
import type {
  ChatEvent,
  CheerEvent,
  GiftEvent,
  KicksEvent,
  Platform,
  PollRun,
  PollsState,
  SuperChatEvent,
  UserData,
} from "@/common/types";
import { GIFT_CURRENCY, platformOf } from "@/common/util";
import { GiftStreaks } from "@/helper/streaks";
import Logger from "@/logger";
import { randomUUID } from "node:crypto";
import { Service, ServiceResult } from "../shared";

// How long an ended poll's result stays on the overlay
export const POLL_RESULT_MS = 20_000;

// Why a start failed: fewer than two options with text; while TikTok counts
// a gift per option, an option without its own gift or two sharing one; or
// while it counts the chosen gifts, none chosen
export type PollStartError = "options" | "gift" | "gifts" | "chosen";

// The payments' rates, each every N sent worth M votes
type Rate = "coin" | "bit" | "kick" | "dollar";

interface Running {
  id: string;
  question: string;
  votes: PollVotes;
  // The setup's own copy, so a change to the settings waits for the next poll
  payments: PollPayments;
  options: { text: string; gift: number | null; gift_votes: number }[];
  // The option each viewer typed last, in every mode: their free vote, and
  // where their payments go
  voters: Map<string, number>;
  // The votes viewers sent for each option while sending counts, at the
  // payments' rates: fractions, never rounded
  paid: number[];
  // On performance.now()'s clock, null without a time limit
  endsAt: number | null;
  ended: boolean;
}

// The first whole number in a payment's message that names an option, as
// its index ("$1.50 for 2" names 2)
const named = (message: string, options: number) => {
  for (const [token] of message.matchAll(/\d+(?:[.,]\d+)*/g)) {
    const at = Number(token) - 1;
    if (/^\d+$/.test(token) && at >= 0 && at < options) return at;
  }
  return undefined;
};

// Handles repeat across platforms, ids don't (other platforms' are prefixed),
// as the countdown keys its chat cooldowns
const viewerKey = (user: UserData) =>
  user.userId || `${user.platform ?? "tiktok"}:${user.handle || user.username}`;

/**
 * The active profile's polls and giveaways: its settings, and the poll that
 * runs, in memory only. Votes come from chat, and what viewers send (TikTok's
 * gifts, Bits, Kicks, Super Chats), while it's open; an ended poll's result
 * stays POLL_RESULT_MS.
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

  /**
   * Starts the saved setup, replacing a poll that runs or just ended. The
   * profile's platforms say whether TikTok's gifts per option need checking.
   */
  public startPoll(
    platforms: Platform[],
  ): ServiceResult & { error?: PollStartError } {
    const setup = this._settings.poll;
    const options = setup.options
      .map((option) => ({ ...option, text: option.text.trim() }))
      .filter((option) => option.text !== "");
    if (options.length < 2) return { success: false, error: "options" };
    const tiktok = setup.votes !== "chat" && platforms.includes("tiktok");
    if (
      tiktok &&
      setup.payments.tiktok === "chosen" &&
      setup.payments.chosen.length === 0
    ) {
      return { success: false, error: "chosen" };
    }
    // Only while TikTok counts a gift per option does each need its own
    if (tiktok && setup.payments.tiktok === "gifts") {
      if (options.some((option) => option.gift === null)) {
        return { success: false, error: "gift" };
      }
      if (new Set(options.map((option) => option.gift)).size < options.length) {
        return { success: false, error: "gifts" };
      }
    }

    this._clear();
    const ms = setup.seconds * 1000;
    this._poll = {
      id: randomUUID(),
      question: setup.question.trim(),
      votes: setup.votes,
      payments: structuredClone(setup.payments),
      options,
      voters: new Map(),
      paid: options.map(() => 0),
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

  /**
   * A message that's only an option's number picks it, any platform: the
   * viewer's vote, their last one, unless only sending counts, and where
   * what they send goes.
   */
  public chat({ user, comment }: ChatEvent) {
    const poll = this._open();
    const text = comment.content.trim();
    if (!poll || !/^\d{1,2}$/.test(text)) return;
    const at = Number(text) - 1;
    if (at < 0 || at >= poll.options.length) return;
    const key = viewerKey(user);
    if (poll.voters.get(key) === at) return;
    poll.voters.set(key, at);
    if (poll.votes !== "paid") this._emit();
  }

  /**
   * A TikTok gift, each of a streak once: with coins, its coins at the coin
   * rate for the option the viewer typed last; with chosen gifts, a chosen
   * one's votes for that option; with a gift per option, an option's own
   * gift's votes for it. Other gifts count nothing.
   */
  public gift(event: GiftEvent) {
    // Through the streaks even while closed, so a streak begun before the
    // start counts only what comes after
    const { added } = this._streaks.add(event);
    // Only TikTok's gifts have a price: YouTube's add nothing
    if (!GIFT_CURRENCY[platformOf(event.user)]) return;
    const poll = this._poll;
    if (!poll) return;
    const id = Number(event.gift.id);
    if (poll.payments.tiktok === "coins") {
      return this._pay(event.user, added * event.gift.coins, "coin");
    }
    if (poll.payments.tiktok === "chosen") {
      const chosen = poll.payments.chosen.find((c) => c.gift === id);
      if (chosen) this._add(event.user, added * chosen.votes);
      return;
    }
    const own = poll.options.findIndex((option) => option.gift === id);
    if (own >= 0) {
      this._add(event.user, added * poll.options[own].gift_votes, own);
    }
  }

  /** Twitch's Bits, at the bit rate. */
  public cheer({ user, bits, message }: CheerEvent) {
    this._pay(user, bits, "bit", this._named(message));
  }

  /** Kick's Kicks, at the kick rate. */
  public kicks({ user, kicks, message }: KicksEvent) {
    this._pay(user, kicks, "kick", this._named(message));
  }

  /** A Super Chat's dollars, at the dollar rate; none when they're unknown. */
  public superchat({ user, usd, message }: SuperChatEvent) {
    if (typeof usd === "number") {
      this._pay(user, usd, "dollar", this._named(message));
    }
  }

  /** Gift streaks' ends may be missed once the LIVE drops. */
  public disconnected() {
    this._streaks.clear();
  }

  public state(): PollsState {
    const poll = this._poll;
    if (!poll) return { poll: null };
    const counts = [...poll.paid];
    if (poll.votes !== "paid")
      for (const at of poll.voters.values()) counts[at]++;
    const run: PollRun = {
      id: poll.id,
      question: poll.question,
      votes: poll.votes,
      tiktok: poll.payments.tiktok,
      tiktokGifts:
        poll.payments.tiktok === "chosen"
          ? poll.payments.chosen.map((chosen) => chosen.gift)
          : [],
      options: poll.options.map((option, at) => ({
        text: option.text,
        gift: option.gift,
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

  private _open(): Running | null {
    const poll = this._poll;
    return poll && !poll.ended ? poll : null;
  }

  // The option a payment's message names, if a poll runs
  private _named(message: string) {
    return this._poll ? named(message, this._poll.options.length) : undefined;
  }

  // What was sent at its rate, every `every` worth `votes`
  private _pay(user: UserData, sent: number, rate: Rate, at?: number) {
    if (!this._poll) return;
    const { every, votes } = this._poll.payments[rate];
    this._add(user, (sent / every) * votes, at);
  }

  // Adds a payment's votes while sending counts, to the option given, else
  // the one the viewer typed last; with neither it votes for nothing. Votes
  // may be fractions; a payment that adds none counts nothing.
  private _add(user: UserData, votes: number, at?: number) {
    const poll = this._open();
    if (!poll || poll.votes === "chat") return;
    if (!Number.isFinite(votes) || votes <= 0) return;
    const option = at ?? poll.voters.get(viewerKey(user));
    if (option === undefined) return;
    poll.paid[option] += votes;
    this._emit();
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
