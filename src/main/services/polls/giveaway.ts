import { pollHelp } from "@/common/polls/view";
import type { GiveawaySetup } from "@/common/schemas";
import {
  type ChatEvent,
  GIVEAWAY_JOINS,
  GIVEAWAY_SHOWN_NAMES,
  type GiveawayJoin,
  type GiveawayPhase,
  type GiveawayRun,
  type GiveawayWinner,
  type Platform,
  type PollsViewer,
} from "@/common/types";
import { platformOf } from "@/common/util";
import Logger from "@/logger";
import { randomInt, randomUUID } from "node:crypto";
import { hasRole, isKeyword, pollsViewer, sample, viewerKey } from "./common";
import type { WinnersList } from "./winners";

// Why an action failed: a blank keyword; nobody entered; nobody left to
// redraw; or the winners list couldn't be saved (the draw still stands)
export type GiveawayError = "keyword" | "entrants" | "left" | "unsaved";

export type GiveawayResult =
  | { success: true }
  | {
      success: false;
      error: GiveawayError;
    };

interface Entrant extends PollsViewer {
  key: string;
  handle: string;
}

// A past winner, as skip_winners keeps them out
const winnerKey = (platform: Platform, handle: string) =>
  `${platform}:${handle.toLowerCase()}`;

interface Running {
  id: string;
  setup: GiveawaySetup;
  phase: GiveawayPhase;
  // By viewer key, in the order they entered
  entrants: Map<string, Entrant>;
  // The newest first, at most GIVEAWAY_JOINS
  joins: GiveawayJoin[];
  // The profile's past winners when it opened, while skip_winners is on
  skip: Set<string>;
  // On performance.now()'s clock, while open with a time
  endsAt: number | null;
  // The winners in their places, and their entries in the winners list
  places: Entrant[];
  entries: GiveawayWinner[];
  // Everyone who won it, the ones a redraw replaced too
  won: Set<string>;
  shown: PollsViewer[];
  picks: number[];
  out: number[];
  pool: number;
  drawId: string | null;
  drawn: number[];
  drawAt: number;
}

/**
 * A giveaway from Open until it's taken off: free entries by its keyword in
 * chat (the user's call: a paid chance at a prize is a lottery), then a fair
 * draw, and redraws for winners who don't answer.
 */
export class Giveaway {
  private _run: Running | null = null;
  // Closes timed entries, then ends a draw, then takes the winners off
  private _timeout: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly _winners: WinnersList,
    private readonly _emit: () => void,
    private readonly _log: () => string,
  ) {}

  /** Opens the saved setup's entries, replacing a giveaway that runs. */
  public open(saved: GiveawaySetup): GiveawayResult {
    const setup = {
      ...structuredClone(saved),
      prize: saved.prize.trim(),
      keyword: saved.keyword.trim(),
    };
    if (!setup.keyword) return { success: false, error: "keyword" };
    this.cancel(false);
    const ms = setup.seconds * 1000;
    this._run = {
      id: randomUUID(),
      setup,
      phase: "open",
      entrants: new Map(),
      joins: [],
      skip: new Set(
        setup.skip_winners
          ? this._winners
              .list()
              .filter((w) => w.handle)
              .map((w) => winnerKey(w.platform, w.handle))
          : [],
      ),
      endsAt: ms > 0 ? performance.now() + ms : null,
      places: [],
      entries: [],
      won: new Set(),
      shown: [],
      picks: [],
      out: [],
      pool: 0,
      drawId: null,
      drawn: [],
      drawAt: 0,
    };
    if (ms > 0) this._timeout = setTimeout(() => void this._timeUp(), ms);
    Logger.debug(`<Polls> A giveaway opened`, this._log());
    this._emit();
    return { success: true };
  }

  /** Stops taking entries. */
  public close() {
    const run = this._run;
    if (run?.phase !== "open") return;
    this._clearTimeout();
    run.phase = "closed";
    run.endsAt = null;
    this._emit();
  }

  // Entries' time ran out: auto_draw draws, if anyone entered
  private async _timeUp() {
    this._timeout = null;
    const run = this._run;
    if (!run?.setup.auto_draw || run.entrants.size === 0) return this.close();
    const res = await this.draw();
    // Nothing notifies from a timer; the file's failure is logged already
    if (!res.success) {
      Logger.warn(
        `<Polls> A giveaway drew on time, but its winners list didn't save`,
        this._log(),
      );
    }
  }

  /**
   * Draws the setup's winners, or every entrant when fewer entered, and
   * plays the draw. Entries close.
   */
  public async draw(): Promise<GiveawayResult> {
    const run = this._run;
    if (!run || (run.phase !== "open" && run.phase !== "closed")) {
      return { success: true };
    }
    if (run.entrants.size === 0) return { success: false, error: "entrants" };
    this._clearTimeout();
    run.endsAt = null;
    run.places = sample([...run.entrants.values()], run.setup.winners);
    run.entries = run.places.map((place) => this._entry(run, place));
    for (const place of run.places) run.won.add(place.key);
    this._play(
      run,
      run.places.map((_, at) => at),
      [...run.entrants.values()],
    );
    Logger.debug(
      `<Polls> A giveaway drew ${run.places.length} of ${run.entrants.size} entrants`,
      this._log(),
    );
    return this._saved(this._winners.add(run.entries));
  }

  /**
   * Replaces the winner in a place with an entrant who hasn't won this
   * giveaway, once drawn.
   */
  public async redraw(place: number): Promise<GiveawayResult> {
    const run = this._run;
    if (run?.phase !== "drawn" || !run.places[place]) return { success: true };
    const left = [...run.entrants.values()].filter((e) => !run.won.has(e.key));
    if (left.length === 0) return { success: false, error: "left" };
    const next = left[randomInt(left.length)];
    run.won.add(next.key);
    run.places[place] = next;
    const old = run.entries[place];
    run.entries[place] = this._entry(run, next);
    this._play(run, [place], left);
    return this._saved(this._winners.replace(old, run.entries[place]));
  }

  /** Takes it off. */
  public cancel(emit = true) {
    if (!this._run) return;
    this._clearTimeout();
    this._run = null;
    if (emit) this._emit();
  }

  /** The keyword alone enters a viewer with a role it asks for, once. */
  public chat({ user, comment }: ChatEvent) {
    const run = this._run;
    if (run?.phase !== "open") return;
    if (!isKeyword(comment.content, run.setup.keyword)) return;
    if (!hasRole(user, run.setup.roles)) return;
    if (run.skip.has(winnerKey(platformOf(user), user.handle))) return;
    const key = viewerKey(user);
    if (run.entrants.has(key)) return;
    const viewer = pollsViewer(user);
    run.entrants.set(key, { ...viewer, key, handle: user.handle });
    run.joins = [{ ...viewer, entry: run.entrants.size }, ...run.joins].slice(
      0,
      GIVEAWAY_JOINS,
    );
    this._emit();
  }

  public state(): GiveawayRun | null {
    const run = this._run;
    if (!run) return null;
    const now = performance.now();
    return {
      id: run.id,
      prize: run.setup.prize,
      keyword: run.setup.keyword,
      phase: run.phase,
      entrants: run.entrants.size,
      help: pollHelp(run.setup),
      joins: run.phase === "open" && run.setup.show_joins ? run.joins : [],
      shown: run.shown,
      picks: run.picks,
      out: run.out,
      pool: run.pool,
      winners: run.places.map(({ name, picture, platform }) => ({
        name,
        picture,
        platform,
      })),
      draw: run.setup.draw,
      drawId: run.drawId,
      drawn: run.drawn,
      elapsed: run.drawId ? Math.round(now - run.drawAt) : 0,
      drawMs: run.setup.draw_seconds * 1000,
      remaining:
        run.endsAt === null ? null : Math.max(0, Math.round(run.endsAt - now)),
    };
  }

  private _entry(run: Running, entrant: Entrant): GiveawayWinner {
    const { name, handle, picture, platform } = entrant;
    const { prize } = run.setup;
    return { name, handle, picture, platform, prize, at: Date.now() };
  }

  // Plays a draw of the places given on stream from the pool it picked from,
  // then shows the winners. Who it shows: those places' winners, and others
  // of the pool at random, so a redraw shows no one who won it.
  private _play(run: Running, drawn: number[], pool: Entrant[]) {
    const winners = drawn.map((place) => run.places[place]);
    const others = pool.filter((e) => !winners.includes(e));
    const shown = sample(
      [...winners, ...sample(others, GIVEAWAY_SHOWN_NAMES - winners.length)],
      GIVEAWAY_SHOWN_NAMES,
    );
    run.shown = shown.map(({ name, picture, platform }) => ({
      name,
      picture,
      platform,
    }));
    // By identity: two viewers can share a name
    run.picks = winners.map((winner) => shown.indexOf(winner));
    const rest = shown.flatMap((_, at) => (run.picks.includes(at) ? [] : [at]));
    run.out = sample(rest, rest.length);
    run.pool = pool.length;
    run.phase = "drawing";
    run.drawId = randomUUID();
    run.drawn = drawn;
    run.drawAt = performance.now();
    this._clearTimeout();
    this._timeout = setTimeout(() => {
      run.phase = "drawn";
      const ms = run.setup.result_seconds * 1000;
      this._timeout = ms > 0 ? setTimeout(() => this.cancel(), ms) : null;
      this._emit();
    }, run.setup.draw_seconds * 1000);
    this._emit();
  }

  private async _saved(saving: Promise<boolean>): Promise<GiveawayResult> {
    return (await saving)
      ? { success: true }
      : { success: false, error: "unsaved" };
  }

  private _clearTimeout() {
    if (this._timeout) clearTimeout(this._timeout);
    this._timeout = null;
  }
}
