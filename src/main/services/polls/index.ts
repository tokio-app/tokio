import { pollHelp, pollModes } from "@/common/polls/view";
import {
  pollOptionColor,
  PollSetup,
  PollsSettings,
  PollsSettingsSchema,
} from "@/common/schemas";
import type {
  ChatEvent,
  CheerEvent,
  GiftEvent,
  GiveawayWinner,
  KicksEvent,
  Platform,
  PollRun,
  PollsState,
  RedeemEvent,
  SuperChatEvent,
  UserData,
} from "@/common/types";
import { GIFT_CURRENCY, platformOf } from "@/common/util";
import { GiftStreaks } from "@/helper/streaks";
import Logger from "@/logger";
import { randomUUID } from "node:crypto";
import type { JSONManagerService } from "../json";
import type { StoreManagerService } from "../store";
import { Service, ServiceResult } from "../shared";
import { viewerKey } from "./common";
import { Giveaway, type GiveawayResult } from "./giveaway";
import { Wheel } from "./wheel";
import { WinnersList } from "./winners";

export type { GiveawayError, GiveawayResult } from "./giveaway";

// Why a start failed: fewer than two options with text; while TikTok is on
// "gifts", an option without gifts or a gift on two options; or while it
// counts the chosen gifts, none chosen
export type PollStartError = "options" | "gift" | "gifts" | "chosen";

interface Running {
  id: string;
  question: string;
  // The setup's own copy, options trimmed and blank ones left out, so a
  // change to the settings waits for the next poll
  setup: PollSetup;
  // The option each viewer typed last where typing counts: their vote, and
  // where what they send goes
  voters: Map<string, number>;
  // The votes viewers sent for each option, at the rates and the gifts'
  // votes: fractions, never rounded
  paid: number[];
  // On performance.now()'s clock, null without a time limit
  endsAt: number | null;
  ended: boolean;
}

// The first whole number in a payment's message that names an option, as
// its index ("$1.50 for 2" names 2). Full-width digits count (NFKC).
const named = (message: string, options: number) => {
  for (const [token] of message
    .normalize("NFKC")
    .matchAll(/\d+(?:[.,]\d+)*/g)) {
    const at = Number(token) - 1;
    if (/^\d+$/.test(token) && at >= 0 && at < options) return at;
  }
  return undefined;
};

/**
 * The active profile's polls and giveaways: its settings, and the poll, the
 * giveaway and the wheel that run, in memory only, and its past giveaways'
 * winners, in their own file. Votes come from chat, and what viewers send
 * (TikTok's gifts, Bits, Kicks, Super Chats), while it's open; an ended
 * poll's result stays the setup's result_seconds.
 */
export class PollsService extends Service {
  private _settings = PollsSettingsSchema.parse({});
  // False until a profile's settings load: startup loads them only when the
  // profile reads
  private _loaded = false;
  private _poll: Running | null = null;
  // Ends a timed poll, then clears an ended one
  private _timeout: ReturnType<typeof setTimeout> | null = null;
  private _streaks = new GiftStreaks();
  private _listeners: (() => void)[] = [];
  private _winners = new WinnersList(() => this._logFile);
  private _giveaway = new Giveaway(
    this._winners,
    () => this._emit(),
    () => this._logFile,
  );
  private _wheel = new Wheel(
    () => this._emit(),
    () => this._logFile,
  );

  public initialize(deps: {
    json: Pick<JSONManagerService, "loadOr" | "saveFile">;
    folder: string;
  }) {
    this._winners.initialize(deps);
  }

  /**
   * Takes a profile's settings: a profile switch, which cancels the poll,
   * the giveaway and the wheel. Its winners load with loadWinners.
   */
  public load(settings: PollsSettings) {
    this._settings = settings;
    this._loaded = true;
    this._clear();
    this._giveaway.cancel(false);
    this._wheel.reset();
    this._emit();
  }

  /**
   * Takes a profile's past winners, by its file's name: false when its file
   * doesn't load, and then none are saved until another load.
   */
  public async loadWinners(profileFile: string): Promise<boolean> {
    const had = this._winners.list().length > 0;
    const loaded = await this._winners.load(profileFile);
    // Pushed only when the list shown changes
    if (had || this._winners.list().length > 0) this._emit();
    return loaded;
  }

  /** Past giveaways' winners, newest first. */
  public winners(): GiveawayWinner[] {
    return this._winners.list();
  }

  /**
   * Saves them again after a failed save, before a profile switch: how the
   * last save went when there's nothing to save.
   */
  public saveWinners(): Promise<boolean> {
    return this._winners.save();
  }

  /** Forgets them: false when that couldn't be saved. */
  public async clearWinners(): Promise<boolean> {
    const saving = this._winners.clear();
    this._emit();
    return saving;
  }

  /**
   * Whether the profile's settings are in, loading them when startup
   * couldn't read the profile, so an edit never saves the defaults over them.
   */
  public async ready(
    store: Pick<StoreManagerService, "getProfileData">,
  ): Promise<boolean> {
    if (this._loaded) return true;
    const profile = await store.getProfileData();
    // A switch's load meanwhile wins
    if (profile && !this._loaded) this.load(profile.polls);
    return this._loaded;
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
   * profile's platforms say whether TikTok's gifts need checking.
   */
  public startPoll(
    platforms: Platform[],
  ): ServiceResult & { error?: PollStartError } {
    const setup = structuredClone(this._settings.poll);
    // Colors by place, before the blank options leave
    const options = setup.options
      .map((option, at) => ({
        ...option,
        text: option.text.trim(),
        color: pollOptionColor(option.color, at),
      }))
      .filter((option) => option.text !== "");
    if (options.length < 2) return { success: false, error: "options" };
    const { tiktok } = setup;
    if (platforms.includes("tiktok")) {
      if (
        tiktok.mode === "both" &&
        tiktok.counts === "chosen" &&
        tiktok.chosen.length === 0
      ) {
        return { success: false, error: "chosen" };
      }
      if (tiktok.mode === "gifts") {
        if (options.some((option) => option.gifts.length === 0)) {
          return { success: false, error: "gift" };
        }
        const ids = options.flatMap((option) =>
          option.gifts.map((g) => g.gift),
        );
        if (new Set(ids).size < ids.length) {
          return { success: false, error: "gifts" };
        }
      }
    }

    this._clear();
    const ms = setup.seconds * 1000;
    this._poll = {
      id: randomUUID(),
      question: setup.question.trim(),
      setup: { ...setup, options },
      voters: new Map(),
      paid: options.map(() => 0),
      endsAt: ms > 0 ? performance.now() + ms : null,
      ended: false,
    };
    if (ms > 0) this._timeout = setTimeout(() => this.endPoll(), ms);
    Logger.debug(
      `<Polls> A poll started with ${options.length} options, by ${JSON.stringify(pollModes(setup))}`,
      this._logFile,
    );
    this._emit();
    return { success: true };
  }

  /**
   * Ends it now. Its result stays the seconds its setup gives, then clears,
   * or until it's hidden with none.
   */
  public endPoll() {
    const poll = this._poll;
    if (!poll || poll.ended) return;
    this._clearTimeout();
    poll.ended = true;
    const ms = poll.setup.result_seconds * 1000;
    if (ms > 0) {
      this._timeout = setTimeout(() => {
        this._timeout = null;
        this._poll = null;
        this._emit();
      }, ms);
    }
    Logger.debug(`<Polls> A poll ended`, this._logFile);
    this._emit();
  }

  /** Takes it off at once. */
  public cancelPoll() {
    if (!this._poll) return;
    this._clear();
    this._emit();
  }

  /** Opens the Giveaway tab's saved setup, replacing one that runs. */
  public openGiveaway(): GiveawayResult {
    return this._giveaway.open(this._settings.giveaway);
  }

  public closeGiveaway() {
    this._giveaway.close();
  }

  /** Draws its winners; "unsaved" when the winners list couldn't save. */
  public drawGiveaway(): Promise<GiveawayResult> {
    return this._giveaway.draw();
  }

  /** Replaces the winner in a place, from 0, once drawn. */
  public redrawGiveaway(place: number): Promise<GiveawayResult> {
    return this._giveaway.redraw(place);
  }

  public cancelGiveaway() {
    this._giveaway.cancel();
  }

  /** Shows the Wheel tab's saved setup, replacing a wheel that's shown. */
  public showWheel() {
    this._wheel.show(this._settings.wheel);
  }

  public spinWheel() {
    this._wheel.spin();
  }

  public hideWheel() {
    this._wheel.hide();
  }

  /**
   * A message that's only an option's number picks it where typing counts:
   * the viewer's vote, their last one, and where what they send goes. The
   * giveaway's keyword enters it, and the wheel's command spins it.
   */
  public chat(event: ChatEvent) {
    this._giveaway.chat(event);
    this._wheel.chat(event);
    this._vote(event);
  }

  private _vote({ user, comment }: ChatEvent) {
    const poll = this._open();
    // Full-width digits ("２") as ASCII ones
    const text = comment.content.normalize("NFKC").trim();
    if (!poll || !/^\d{1,2}$/.test(text)) return;
    if (poll.setup[platformOf(user)].mode === "gifts") return;
    const at = Number(text) - 1;
    if (at < 0 || at >= poll.setup.options.length) return;
    const key = viewerKey(user);
    if (poll.voters.get(key) === at) return;
    poll.voters.set(key, at);
    this._emit();
  }

  /**
   * A TikTok gift, each of a streak once. On "both", its coins at the rate,
   * or a chosen gift's votes, for the option the viewer typed last; on
   * "gifts", its votes for the option it's on. Other gifts count nothing. The
   * wheel's chosen gifts spin it.
   */
  public gift(event: GiftEvent) {
    // Through the streaks even while closed, so a streak begun before the
    // start counts only what comes after
    const { added } = this._streaks.add(event);
    // Only TikTok's gifts have a price: YouTube's add nothing
    if (!GIFT_CURRENCY[platformOf(event.user)]) return;
    this._wheel.gift(event.user, Number(event.gift.id), added);
    const poll = this._open();
    if (!poll) return;
    const { tiktok, options } = poll.setup;
    const id = Number(event.gift.id);
    if (tiktok.mode === "both" && tiktok.counts === "coins") {
      const { every, votes } = tiktok.rate;
      this._add(event.user, ((added * event.gift.coins) / every) * votes);
    } else if (tiktok.mode === "both") {
      const chosen = tiktok.chosen.find((c) => c.gift === id);
      if (chosen) this._add(event.user, added * chosen.votes);
    } else if (tiktok.mode === "gifts") {
      options.forEach((option, at) => {
        const own = option.gifts.find((g) => g.gift === id);
        if (own) this._add(event.user, added * own.votes, at);
      });
    }
  }

  /** Twitch's Bits, at its rates. */
  public cheer({ user, bits, message }: CheerEvent) {
    this._pay(user, bits, message);
    this._wheel.pay(user, "twitch", bits, "bits");
  }

  /** Kick's Kicks, at its rates. */
  public kicks({ user, kicks, message }: KicksEvent) {
    this._pay(user, kicks, message);
    this._wheel.pay(user, "kick", kicks, "kicks");
  }

  /** A Super Chat's dollars, at YouTube's rates; none when they're unknown. */
  public superchat({ user, usd, message }: SuperChatEvent) {
    if (typeof usd !== "number") return;
    this._pay(user, usd, message);
    this._wheel.pay(user, "youtube", usd, "superchat");
  }

  /** A Twitch channel points reward: the wheel's spins it. */
  public redeem(event: RedeemEvent) {
    this._wheel.redeem(event);
  }

  /** Gift streaks' ends may be missed once the LIVE drops. */
  public disconnected() {
    this._streaks.clear();
  }

  public state(): PollsState {
    return {
      poll: this._pollRun(),
      giveaway: this._giveaway.state(),
      wheel: this._wheel.state(),
      results: this._wheel.results(),
    };
  }

  private _pollRun(): PollRun | null {
    const poll = this._poll;
    if (!poll) return null;
    const counts = [...poll.paid];
    for (const at of poll.voters.values()) counts[at]++;
    const { tiktok, options } = poll.setup;
    const run: PollRun = {
      id: poll.id,
      question: poll.question,
      modes: pollModes(poll.setup),
      help: pollHelp(poll.setup),
      tiktok: tiktok.counts,
      tiktokGifts:
        tiktok.mode === "both" && tiktok.counts === "chosen"
          ? tiktok.chosen.map((chosen) => chosen.gift)
          : [],
      options: options.map((option, at) => ({
        text: option.text,
        gifts: option.gifts.map((gift) => gift.gift),
        color: poll.setup.option_colors ? option.color : null,
        // Float noise rounded off, so three 0.1s tie with one 0.3
        count: Math.round(counts[at] * 1e6) / 1e6,
      })),
      sort: poll.setup.sort,
      remaining:
        poll.ended || poll.endsAt === null
          ? null
          : Math.max(0, Math.round(poll.endsAt - performance.now())),
      ended: poll.ended,
    };
    return run;
  }

  /**
   * The listener runs on every change: settings, a start, a vote, the end,
   * an entry, a draw, a spin, the winners.
   */
  public onChange(listener: () => void) {
    this._listeners.push(listener);
  }

  private _open(): Running | null {
    const poll = this._poll;
    return poll && !poll.ended ? poll : null;
  }

  // Bits, Kicks or Super Chat dollars at their platform's rate while it's on
  // "both", for the option the message names, else the one typed last
  private _pay(user: UserData, sent: number, message: string) {
    const poll = this._open();
    if (!poll) return;
    const { mode, rate } = poll.setup[platformOf(user)];
    if (mode !== "both") return;
    const at = named(message, poll.setup.options.length);
    this._add(user, (sent / rate.every) * rate.votes, at);
  }

  // Adds a payment's votes to the option given, else the one the viewer
  // typed last; with neither it votes for nothing. Votes may be fractions;
  // a payment that adds none counts nothing.
  private _add(user: UserData, votes: number, at?: number) {
    const poll = this._open();
    if (!poll) return;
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
