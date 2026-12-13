import type {
  PollsAnchor,
  PollsSettings,
  PollTikTok,
  PollVotes,
} from "../schemas/polls";

// The overlay page's one message, private to it like tokio:timer: the cards
// to show, null for none
export const POLLS_MESSAGE = "tokio:polls";

// A poll that runs or just ended, as main holds it
export interface PollRun {
  // New for each start, so the overlay tells a new poll from an update
  id: string;
  question: string;
  votes: PollVotes;
  // What counts on TikTok while sending counts: any gift's coins, one gift,
  // or each option's own gift
  tiktok: PollTikTok;
  // The one gift that counts while TikTok is on "gift", else null
  tiktokGift: number | null;
  // Each option's text and gift, and its votes: one per viewer who typed its
  // number (their last counts) unless only sending counts, plus what viewers
  // sent for it at the rates the setup gives, so a count may be a fraction
  options: { text: string; gift: number | null; count: number }[];
  // Milliseconds left when it was sent, null without a time limit or once
  // ended. Pages count down on their own clock: OBS may run on another PC.
  remaining: number | null;
  ended: boolean;
}

// What runs now. Giveaways, the wheel and predictions join it later.
export interface PollsState {
  poll: PollRun | null;
}

// The POLLS push: the active profile's settings and what runs
export interface PollsData {
  settings: PollsSettings;
  state: PollsState;
}

// The look the board's stylesheet takes: every color a CSS color, the ones
// the settings don't have made from them (pollsLookView)
export interface PollsLookView {
  anchor: PollsAnchor;
  // The size setting as a factor, 1 for 100%
  size: number;
  // "" for Archivo
  font: string;
  card: string;
  text: string;
  // Help lines and other quiet text
  muted: string;
  accent: string;
  // A bar's empty part, and the bars not in the lead
  track: string;
  fill: string;
}

// One option's row on a poll's card
export interface PollRowView {
  // What to type for it ("1")
  chip: string;
  // The picture of its own gift while TikTok counts a gift per option (""
  // when the gift list misses it), else null
  gift: string | null;
  label: string;
  // Its share of the votes, 0 to 100, whole
  percent: number;
  // In the lead, or among the winners once it ended. None before a vote.
  lead: boolean;
}

export interface PollCardView {
  kind: "poll";
  // The run's id: a new one is a new poll
  id: string;
  // The question, "" for none
  title: string;
  rows: PollRowView[];
  // How to vote while it runs, who won once it ended
  help: string;
  // The picture of the one gift that counts, after the help line while it
  // runs ("" when the gift list misses it), else null
  gift: string | null;
  // "184 votes"
  total: string;
  remaining: number | null;
  ended: boolean;
}

// Giveaways, wheels, predictions and tops join the union later
export type PollsCardView = PollCardView;

// Everything the board draws, its texts in the app's language
export interface PollsBoardView {
  look: PollsLookView;
  cards: PollsCardView[];
}

export interface PollsBoardOptions {
  // Previews: a time left holds still instead of counting down
  still?: boolean;
}

// What draws the cards: the overlay page (polls.html), the app's previews
// and Overlay Studio's editor share it (createPollsBoard)
export interface PollsBoard {
  show(view: PollsBoardView | null): void;
  destroy(): void;
}
