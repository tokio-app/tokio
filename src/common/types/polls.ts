import type {
  PollMode,
  PollsAnchor,
  PollsSettings,
  PollTikTok,
} from "../schemas/polls";
import type { Platform } from "./connector";

// The overlay page's one message, private to it like tokio:timer: the cards
// to show, null for none
export const POLLS_MESSAGE = "tokio:polls";

// A poll that runs or just ended, as main holds it
export interface PollRun {
  // New for each start, so the overlay tells a new poll from an update
  id: string;
  question: string;
  // How each platform's viewers vote, of which the view takes the profile's
  modes: Record<Platform, PollMode>;
  // What adds votes for the number typed on TikTok while it's on "both"
  tiktok: PollTikTok;
  // The gifts that count then while it's on "chosen", else none
  tiktokGifts: number[];
  // Each option's text, the TikTok gifts that vote for it while TikTok is on
  // "gifts", and its votes: one per viewer who typed its number (their last
  // counts) where typing counts, plus what viewers sent for it at the rates
  // and votes the setup gives, so a count may be a fraction
  options: { text: string; gifts: number[]; count: number }[];
  // The streamer's instructions while it runs: null for the automatic ones,
  // "" for none
  help: string | null;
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
  // The pictures of its gifts while TikTok is on "gifts", without the ones
  // the gift list misses
  gifts: string[];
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
  // How to vote while it runs, "" for none; who won once it ended
  help: string;
  // Each row's gifts take its number's place: nobody types
  giftChips: boolean;
  // The pictures of the chosen gifts, after the help line while it runs,
  // without the ones the gift list misses
  gifts: string[];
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
