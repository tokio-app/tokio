import { listOf, type MessageKey, type Params, translate } from "../i18n";
import type { PollSetup, PollsLook, PollsSettings } from "../schemas/polls";
import type { Platform } from "../types/connector";
import type {
  PollCardView,
  PollRun,
  PollsBoardView,
  PollsLookView,
  PollsState,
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
    // A tenth of the text's color: black vanished on dark cards
    track: shade(look.text_color, 0.1),
    fill: shade(look.text_color, 0.24),
  };
}

/**
 * A poll's card: its options with their shares, the ones in the lead, how
 * to vote while it runs and who won once it ended.
 */
export function pollCardView(
  run: PollRun,
  language: string,
  deps: PollsViewDeps,
): PollCardView {
  const t = (key: MessageKey, params?: Params) =>
    translate(language, key, params);
  // Rates can make fractions of a vote: the total shows whole
  const total = run.options.reduce((sum, option) => sum + option.count, 0);
  const top = Math.max(0, ...run.options.map((option) => option.count));
  const leads = run.options.filter((option) => top > 0 && option.count === top);
  const sending = run.votes !== "chat";
  // An option's gift shows while TikTok counts them: one saved before the
  // profile dropped TikTok can't vote
  const tiktok = sending && deps.platforms.includes("tiktok");
  const gifts = tiktok && run.tiktok === "gifts";
  const chosen = tiktok && run.tiktok === "chosen" ? run.tiktokGifts : [];
  // On TikTok alone, the gift picks the option or the help line shows it
  const alone = deps.platforms.length === 1;
  const sent = listOf(
    language,
    deps.platforms.map((platform) => t(SENT[platform])),
    { type: "or" },
  );
  let help: string;
  if (!run.ended) {
    if (run.votes === "chat") help = t("polls.overlay.vote");
    else if (gifts && alone)
      help = t(
        run.votes === "both"
          ? "polls.overlay.voteBothGift"
          : "polls.overlay.votePaidGift",
      );
    else if (chosen.length > 0 && alone)
      help = t(
        run.votes === "both"
          ? "polls.overlay.voteBothChosen"
          : "polls.overlay.votePaidChosen",
        { count: chosen.length },
      );
    else
      help = t(
        run.votes === "both"
          ? "polls.overlay.voteBoth"
          : "polls.overlay.votePaid",
        { sent },
      );
  } else if (leads.length === 0) {
    help = t("polls.overlay.noVotes");
  } else if (leads.length > 1) {
    help = t("polls.overlay.tie");
  } else {
    help = t("polls.overlay.wins", { option: leads[0].text });
  }
  return {
    kind: "poll",
    id: run.id,
    title: run.question,
    rows: run.options.map((option, at) => ({
      chip: String(at + 1),
      gift:
        gifts && option.gift !== null ? deps.giftPicture(option.gift) : null,
      label: option.text,
      percent: total ? Math.round((option.count / total) * 100) : 0,
      lead: leads.includes(option),
    })),
    help,
    gifts: run.ended
      ? []
      : chosen.map((gift) => deps.giftPicture(gift)).filter(Boolean),
    total: t("polls.overlay.votes", { count: Math.round(total) }),
    remaining: run.ended ? null : run.remaining,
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
  return {
    look: pollsLookView(settings.look),
    cards: state.poll ? [pollCardView(state.poll, language, deps)] : [],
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
    votes: setup.votes,
    tiktok: setup.payments.tiktok,
    tiktokGifts: setup.payments.chosen.map((chosen) => chosen.gift),
    options: setup.options.map((option, at) => ({
      text:
        option.text.trim() ||
        translate(language, "polls.overlay.option", { number: at + 1 }),
      gift: option.gift,
      count: SAMPLE_COUNTS[at] ?? 1,
    })),
    remaining: setup.seconds ? setup.seconds * 1000 : null,
    ended: false,
  };
}
