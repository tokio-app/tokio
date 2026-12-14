import { listOf, type MessageKey, type Params, translate } from "../i18n";
import {
  type GiveawaySetup,
  pollOptionColor,
  type PollSetup,
  type PollsLook,
  type PollsSettings,
  type WheelSetup,
} from "../schemas/polls";
import type { Platform } from "../types/connector";
import { formatStat } from "../util/format";
import { PLATFORM_LABELS } from "../util/platforms";
import {
  type GiveawayCardView,
  type GiveawayRun,
  type PollCardView,
  type PollRun,
  type PollsBoardView,
  type PollsCardView,
  type PollsLookView,
  type PollsState,
  type WheelCardView,
  type WheelRun,
} from "../types/polls";

// What the view needs that only its caller has
export interface PollsViewDeps {
  // A TikTok gift's picture, "" when the gift list doesn't have it
  giftPicture: (id: number) => string;
  // The profile's platforms, whose payments the help line names
  platforms: readonly Platform[];
}

// What each platform's viewers send that votes, as the help line names it
const SENT: Record<Platform, MessageKey> = {
  tiktok: "polls.overlay.sent.tiktok",
  twitch: "polls.overlay.sent.twitch",
  youtube: "polls.overlay.sent.youtube",
  kick: "polls.overlay.sent.kick",
};

// The color's hex at an alpha: Chromium 103, OBS 30's, has no color-mix()
const shade = (hex: string, alpha: number) =>
  `${hex.slice(0, 7)}${Math.round(alpha * 255)
    .toString(16)
    .padStart(2, "0")}`;

/** How each platform's viewers vote in a setup. */
export const pollModes = (
  setup: Pick<PollSetup, Platform>,
): PollRun["modes"] => ({
  tiktok: setup.tiktok.mode,
  twitch: setup.twitch.mode,
  youtube: setup.youtube.mode,
  kick: setup.kick.mode,
});

/** The instructions a setup asks for: see PollRun's help. */
export const pollHelp = (setup: Pick<PollSetup, "help" | "show_help">) =>
  setup.show_help ? setup.help.trim() || null : "";

/** The look the board's stylesheet takes, the quieter colors made here. */
export function pollsLookView(look: PollsLook): PollsLookView {
  return {
    anchor: look.anchor,
    size: look.size / 100,
    font: look.font,
    card: look.card_color,
    text: look.text_color,
    muted: shade(look.text_color, 0.62),
    accent: look.accent_color,
    track: look.track_color,
    fill: look.bar_color,
    border: look.border_color,
    borderWidth: look.border / 40,
    radius: look.corners / 50,
    bar: look.bar_size / 100,
    spacing: look.spacing,
  };
}

// What the look shows on a card, all of it unless it says otherwise
type Shows = Pick<
  PollsLook,
  "show_title" | "show_time" | "show_total" | "numbers"
>;
const SHOW_ALL: Shows = {
  show_title: true,
  show_time: true,
  show_total: true,
  numbers: "percent",
};

/**
 * A poll's card: its options with their shares, the ones in the lead, how
 * to vote while it runs and who won once it ended.
 */
export function pollCardView(
  run: PollRun,
  language: string,
  deps: PollsViewDeps,
  look: Shows = SHOW_ALL,
): PollCardView {
  const t = (key: MessageKey, params?: Params) =>
    translate(language, key, params);
  // Rates can make fractions of a vote: the total shows whole
  const total = run.options.reduce((sum, option) => sum + option.count, 0);
  const top = Math.max(0, ...run.options.map((option) => option.count));
  const leads = run.options.filter((option) => top > 0 && option.count === top);
  // The profile's platforms: a mode saved for one it dropped counts nothing
  const on = deps.platforms;
  // On TikTok's "gifts", each option's gifts vote for it and typing doesn't
  const gifts = on.includes("tiktok") && run.modes.tiktok === "gifts";
  const typers = on.filter((platform) => run.modes[platform] !== "gifts");
  const senders = on.filter((platform) => run.modes[platform] === "both");
  const chosen =
    senders.includes("tiktok") && run.tiktok === "chosen"
      ? run.tiktokGifts
      : [];
  const sent = listOf(
    language,
    senders.map((platform) => t(SENT[platform])),
    { type: "or" },
  );
  const pictures = (ids: number[]) =>
    ids.map((id) => deps.giftPicture(id)).filter(Boolean);
  let help: string;
  if (!run.ended && run.help !== null) help = run.help;
  else if (!run.ended) {
    if (gifts && typers.length === 0) help = t("polls.overlay.voteGifts");
    else if (gifts)
      help = t(
        senders.length > 0
          ? "polls.overlay.voteGiftsOrBoth"
          : "polls.overlay.voteGiftsOrType",
        {
          platforms: listOf(
            language,
            typers.map((platform) => PLATFORM_LABELS[platform]),
          ),
          sent,
        },
      );
    else if (senders.length === 0) help = t("polls.overlay.vote");
    // Only TikTok's chosen gifts add votes: the line points at their pictures
    else if (chosen.length > 0 && senders.length === 1)
      help = t("polls.overlay.voteBothChosen", { count: chosen.length });
    else help = t("polls.overlay.voteBoth", { sent });
  } else if (leads.length === 0) {
    help = t("polls.overlay.noVotes");
  } else if (leads.length > 1) {
    help = t("polls.overlay.tie");
  } else {
    help = t("polls.overlay.wins", { option: leads[0].text });
  }
  const rows = run.options.map((option, at) => {
    const percent = total ? Math.round((option.count / total) * 100) : 0;
    return {
      key: at,
      chip: String(at + 1),
      gifts: gifts ? pictures(option.gifts) : [],
      label: option.text,
      percent,
      share: look.numbers === "votes" ? "" : `${percent}%`,
      votes:
        look.numbers === "percent"
          ? ""
          : formatStat(Math.round(option.count), language).short,
      color: option.color,
      lead: leads.includes(option),
    };
  });
  // The most votes first; a tie keeps the options' order
  if (run.sort) {
    rows.sort((a, b) => {
      const by = run.options[b.key].count - run.options[a.key].count;
      return by || a.key - b.key;
    });
  }
  return {
    kind: "poll",
    id: run.id,
    title: look.show_title ? run.question : "",
    rows,
    help,
    giftChips: gifts && typers.length === 0,
    // They point at the instructions' "these gifts"
    gifts: run.ended || run.help === "" ? [] : pictures(chosen),
    total: look.show_total
      ? t("polls.overlay.votes", { count: Math.round(total) })
      : "",
    remaining: run.ended || !look.show_time ? null : run.remaining,
    ended: run.ended,
  };
}

/** Everything the overlay shows now, in the order the cards stack. */
export function pollsView(
  state: PollsState,
  settings: PollsSettings,
  language: string,
  deps: PollsViewDeps,
): PollsBoardView {
  const cards: PollsCardView[] = [];
  if (state.poll) {
    cards.push(pollCardView(state.poll, language, deps, settings.look));
  }
  if (state.giveaway) {
    cards.push(giveawayCardView(state.giveaway, language, deps, settings.look));
  }
  if (state.wheel && !state.wheel.away) {
    cards.push(wheelCardView(state.wheel, language, deps, settings.look));
  }
  return { look: pollsLookView(settings.look), cards };
}

// How an elimination's knockouts bunch up: a burst, then slower, the last
// two most of a second apart at 10 s
const KNOCKOUT_EASE = 2.4;
// The steps its count of entrants takes down to the ones on screen
const COUNT_STEPS = 8;

/**
 * An elimination's timeline, in ms into its draw: the entrants off screen
 * counted out first, then the ones on screen knocked out, a burst slowing
 * down, until the winners are left at 80% of the draw.
 */
function eliminations(run: GiveawayRun, language: string, totals: boolean) {
  if (run.draw !== "eliminations" || !run.drawId) return { out: [], left: [] };
  const T = run.drawMs;
  const n = run.shown.length;
  const m = run.out.length;
  const counting = run.pool > n;
  const from = counting ? 0.2 * T : 0.06 * T;
  const to = 0.8 * T;
  const out = run.out.map((index, k) => ({
    at: from + (to - from) * ((k + 1) / m) ** KNOCKOUT_EASE,
    index,
  }));
  if (!totals) return { out, left: [] };
  const left = (count: number) =>
    translate(language, "polls.overlay.giveaway.left", { count });
  const texts: GiveawayCardView["left"] = [];
  if (counting) {
    for (let i = 0; i <= COUNT_STEPS; i++) {
      const p = i / COUNT_STEPS;
      const count = Math.round(run.pool - (run.pool - n) * (1 - (1 - p) ** 2));
      // A small gap would repeat a count
      if (texts.at(-1)?.text !== left(count)) {
        texts.push({ at: p * from, text: left(count) });
      }
    }
  } else texts.push({ at: 0, text: left(n) });
  out.forEach(({ at }, k) => texts.push({ at, text: left(n - k - 1) }));
  return { out, left: texts };
}

/**
 * A giveaway's card: what to type to enter while it's open, its draw, then
 * who won.
 */
export function giveawayCardView(
  run: GiveawayRun,
  language: string,
  _deps?: PollsViewDeps,
  look: Shows = SHOW_ALL,
): GiveawayCardView {
  const t = (key: MessageKey, params?: Params) =>
    translate(language, key, params);
  const open = run.phase === "open";
  const help = {
    open: () => run.help ?? t("polls.overlay.giveaway.enter"),
    closed: () => t("polls.overlay.giveaway.closed"),
    drawing: () =>
      t("polls.overlay.giveaway.drawing", {
        count: Math.max(run.drawn.length, 1),
      }),
    drawn: () =>
      run.winners.length > 0
        ? t("polls.overlay.giveaway.wins", {
            count: run.winners.length,
            names: listOf(
              language,
              run.winners.map((winner) => winner.name),
            ),
          })
        : "",
  }[run.phase]();
  return {
    kind: "giveaway",
    id: run.id,
    title: look.show_title ? run.prize : "",
    chip: open ? run.keyword : "",
    help,
    joins: open
      ? run.joins.map(({ entry, name, picture }) => ({
          key: entry,
          name,
          picture,
        }))
      : [],
    total: look.show_total
      ? t("polls.overlay.giveaway.entered", { count: run.entrants })
      : "",
    remaining: open && look.show_time ? run.remaining : null,
    phase: run.phase,
    shown: run.shown.map(({ name, picture }) => ({ name, picture })),
    picks: run.picks,
    winners: run.winners,
    draw: run.draw,
    drawId: run.drawId,
    drawn: run.drawn,
    elapsed: run.elapsed,
    drawMs: run.drawMs,
    ...eliminations(run, language, look.show_total),
  };
}

// Paper or Ink, whichever reads on the color: WCAG's relative luminance,
// as Chromium 103 has no contrast-color()
const PAPER = "#f1f5f9";
const INK = "#121212";
export function inkOn(hex: string) {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const c = parseInt(hex.slice(at, at + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? INK : PAPER;
}

// "Type !spin, send gifts or Bits, or redeem Spin the wheel to spin", for
// the ways the profile's platforms have
function wheelHelp(run: WheelRun, language: string, deps: PollsViewDeps) {
  const t = (key: MessageKey, params?: Params) =>
    translate(language, key, params);
  const on = deps.platforms;
  const gifts = on.includes("tiktok") ? run.gifts : [];
  const sends = run.sends.filter((platform) => on.includes(platform));
  const reward = on.includes("twitch") ? run.reward : "";
  const sent = sends.map((platform) => t(SENT[platform]));
  if (gifts.length > 0) {
    // The gifts' pictures follow the line: "these gifts" points at them
    // when nothing comes after
    sent.unshift(
      sends.length === 0 && !reward
        ? t("polls.overlay.wheel.gifts", { count: gifts.length })
        : t(SENT.tiktok),
    );
  }
  const ways = [
    run.command !== null &&
      t("polls.overlay.wheel.type", { command: run.command }),
    sent.length > 0 &&
      t("polls.overlay.wheel.send", {
        sent: listOf(language, sent, { type: "or" }),
      }),
    reward && t("polls.overlay.wheel.redeem", { reward }),
  ].filter((way): way is string => !!way);
  if (ways.length === 0) return "";
  const text = t("polls.overlay.wheel.spin", {
    ways: listOf(language, ways, { type: "or" }),
  });
  return text.charAt(0).toLocaleUpperCase(language) + text.slice(1);
}

/**
 * The wheel's card: its segments as big as their chances, the spin turning
 * it, then what it landed on and who spun it.
 */
export function wheelCardView(
  run: WheelRun,
  language: string,
  deps: PollsViewDeps,
  look: Shows = SHOW_ALL,
): WheelCardView {
  const total = run.segments.reduce((sum, s) => sum + s.chance, 0) || 1;
  const { spin } = run;
  const giftPicture = spin?.gift == null ? "" : deps.giftPicture(spin.gift);
  return {
    kind: "wheel",
    id: run.id,
    title: look.show_title ? run.title : "",
    segments: run.segments.map((segment) => ({
      text: segment.text,
      color: segment.color,
      ink: inkOn(segment.color),
      share: segment.chance / total,
    })),
    spin: spin && {
      id: spin.id,
      at: spin.at,
      elapsed: spin.elapsed,
      spinMs: run.spinMs,
      resultMs: run.resultMs,
    },
    result:
      spin && spin.elapsed >= run.spinMs
        ? (run.segments[spin.at]?.text ?? "")
        : "",
    by: spin?.by?.name ?? "",
    picture: giftPicture || (spin?.by?.picture ?? ""),
    help: run.help ?? wheelHelp(run, language, deps),
    // They follow the instructions, so none go without them
    gifts:
      run.help !== "" && deps.platforms.includes("tiktok")
        ? run.gifts.map((id) => deps.giftPicture(id)).filter(Boolean)
        : [],
    waiting: run.waiting
      ? translate(language, "polls.overlay.wheel.waiting", {
          count: run.waiting,
        })
      : "",
  };
}

/** The giveaway a tab sets up, taking entries, for its preview. */
export function sampleGiveawayRun(
  setup: GiveawaySetup,
  _language?: string,
): GiveawayRun {
  return {
    id: "sample",
    prize: setup.prize.trim(),
    keyword: setup.keyword.trim(),
    phase: "open",
    entrants: 128,
    help: pollHelp(setup),
    // So the preview shows what show_joins does
    joins: setup.show_joins
      ? ["Sora", "Kai", "Mika"].map((name, at) => ({
          entry: 128 - at,
          name,
          picture: "",
          platform: "tiktok" as const,
        }))
      : [],
    shown: [],
    picks: [],
    out: [],
    pool: 0,
    winners: [],
    draw: setup.draw,
    drawId: null,
    drawn: [],
    elapsed: 0,
    drawMs: setup.draw_seconds * 1000,
    remaining: setup.seconds ? setup.seconds * 1000 : null,
  };
}

/**
 * The wheel a tab sets up, at rest, for its preview. A blank segment shows
 * as "Segment 2".
 */
export function sampleWheelRun(setup: WheelSetup, language: string): WheelRun {
  return {
    id: "sample",
    title: setup.title.trim(),
    segments: setup.segments.map((segment, at) => ({
      text:
        segment.text.trim() ||
        translate(language, "polls.overlay.segment", { number: at + 1 }),
      chance: segment.chance,
      color: pollOptionColor(segment.color, at),
    })),
    command: setup.command.on ? setup.command.keyword.trim() : null,
    gifts: setup.tiktok.map((gift) => gift.gift),
    sends: (["twitch", "youtube", "kick"] as const).filter(
      (platform) => setup[platform].on,
    ),
    reward: setup.reward.trim(),
    help: pollHelp(setup),
    spin: null,
    waiting: 0,
    spinMs: setup.spin_seconds * 1000,
    resultMs: setup.result_seconds * 1000,
    away: false,
  };
}

// A share per place, so a preview's bars show their look
const SAMPLE_COUNTS = [62, 23, 15, 9, 6, 4];

/**
 * The poll a tab sets up, with sample votes, for previews before it runs.
 * A blank option shows as "Option 2".
 */
export function samplePollRun(setup: PollSetup, language: string): PollRun {
  return {
    id: "sample",
    question: setup.question.trim(),
    modes: pollModes(setup),
    help: pollHelp(setup),
    tiktok: setup.tiktok.counts,
    tiktokGifts: setup.tiktok.chosen.map((chosen) => chosen.gift),
    options: setup.options.map((option, at) => ({
      text:
        option.text.trim() ||
        translate(language, "polls.overlay.option", { number: at + 1 }),
      gifts: option.gifts.map((gift) => gift.gift),
      color: setup.option_colors ? pollOptionColor(option.color, at) : null,
      count: SAMPLE_COUNTS[at] ?? 1,
    })),
    sort: setup.sort,
    remaining: setup.seconds ? setup.seconds * 1000 : null,
    ended: false,
  };
}
