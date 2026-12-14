import type {
  GiveawayDraw,
  PollMode,
  PollsAnchor,
  PollsSettings,
  PollsSpacing,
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
  // "gifts", its color while options have theirs (else null), and its
  // votes: one per viewer who typed its number (their last counts) where
  // typing counts, plus what viewers sent for it at the rates and votes the
  // setup gives, so a count may be a fraction
  options: {
    text: string;
    gifts: number[];
    color: string | null;
    count: number;
  }[];
  // The options move by their votes, the leader first
  sort: boolean;
  // The streamer's instructions while it runs: null for the automatic ones,
  // "" for none
  help: string | null;
  // Milliseconds left when it was sent, null without a time limit or once
  // ended. Pages count down on their own clock: OBS may run on another PC.
  remaining: number | null;
  ended: boolean;
}

// The most entrants a draw rolls through, fills a wheel with or knocks out
export const GIVEAWAY_SHOWN_NAMES = 24;
// The newest entrants an open giveaway's card shows
export const GIVEAWAY_JOINS = 3;
// The wheel results a run keeps for the page
export const WHEEL_RESULTS = 20;

// A viewer as giveaways and the wheel show them
export interface PollsViewer {
  // Their nickname, else their handle
  name: string;
  // "" for none
  picture: string;
  platform: Platform;
}

// One of a giveaway's newest entrants
export interface GiveawayJoin extends PollsViewer {
  // Its entry's number in the giveaway, from 1, which the board keys it by
  entry: number;
}

// open: taking entries; closed: not taking them, not drawn; drawing: its
// draw plays on stream for the run's drawMs; drawn: its winners show
export type GiveawayPhase = "open" | "closed" | "drawing" | "drawn";

// A giveaway from Open until it's taken off, as main holds it
export interface GiveawayRun {
  // New for each Open
  id: string;
  prize: string;
  keyword: string;
  phase: GiveawayPhase;
  entrants: number;
  // The streamer's words beside the keyword while open: null for the
  // automatic "to enter", "" for none
  help: string | null;
  // The newest entrants, newest first, at most GIVEAWAY_JOINS, while open
  // with the setup's show_joins, else none
  joins: GiveawayJoin[];
  // The entrants the last draw shows, which it rolls through, fills a
  // wheel with or knocks out: the places it drew's winners and other
  // entrants who never won this giveaway, shuffled, at most
  // GIVEAWAY_SHOWN_NAMES; none before a draw
  shown: PollsViewer[];
  // For each place in drawn, in order, its winner's index in shown
  picks: number[];
  // The other indexes of shown, in the order an elimination knocks them out
  out: number[];
  // How many entrants the last draw picked from: all of them for a draw,
  // the ones who never won it for a redraw
  pool: number;
  // In their places, as many as the setup's winners once drawn
  winners: PollsViewer[];
  draw: GiveawayDraw;
  // New for each draw and redraw, so pages play it once; null before one
  drawId: string | null;
  // The places that draw filled: every one for a draw, one for a redraw
  drawn: number[];
  // Milliseconds since that draw began, when sent, so a page that opens
  // mid-draw catches up
  elapsed: number;
  // How long a draw plays before its winners show: the setup's
  // draw_seconds
  drawMs: number;
  // Milliseconds of entries left while open with a time, else null
  remaining: number | null;
}

// What spun the wheel
export type WheelVia =
  "button" | "command" | "gift" | "bits" | "superchat" | "kicks" | "reward";

export interface WheelSpin {
  // New for each spin, so pages turn it once
  id: string;
  // The segment it stops on, chosen by main by the segments' chances
  at: number;
  // Who spun it, null for the streamer
  by: PollsViewer | null;
  via: WheelVia;
  // The gift that spun it, else null
  gift: number | null;
  // Milliseconds into its turn when sent: it turns the run's spinMs, then
  // its result shows resultMs
  elapsed: number;
}

// The wheel from Show until Hide, as main holds it
export interface WheelRun {
  // New for each Show
  id: string;
  // Over the wheel, "" for none
  title: string;
  // What it spins with, colors and texts resolved (a blank one shows as
  // "Segment 2"), from the setup when it was shown, less the ones removed
  // after landing while the setup's remove is on
  segments: { text: string; chance: number; color: string }[];
  // What spins it, for its help line: the command while it's on, else
  // null; TikTok's chosen gifts; the other platforms whose payments spin
  // it; the Twitch reward's title, "" for none
  command: string | null;
  gifts: number[];
  sends: Platform[];
  reward: string;
  // The streamer's instructions: null for the automatic ones, "" for none
  help: string | null;
  // The spin turning or showing its result, null between spins
  spin: WheelSpin | null;
  // Spins waiting their turn
  waiting: number;
  // How long a spin turns and its result shows, from the setup's seconds
  spinMs: number;
  resultMs: number;
  // Off the overlay between spins: the setup's only_spinning while no spin
  // turns or shows its result. The page still shows it.
  away: boolean;
}

// One of the wheel's last results, for the page
export interface WheelResult {
  text: string;
  by: PollsViewer | null;
  via: WheelVia;
  // The gift that spun it, else null
  gift: number | null;
  // Epoch ms
  at: number;
}

// What runs now. Predictions join it later.
export interface PollsState {
  poll: PollRun | null;
  giveaway: GiveawayRun | null;
  wheel: WheelRun | null;
  // The wheel's last results this run, newest first, at most WHEEL_RESULTS
  results: WheelResult[];
}

// A past giveaway's winner, kept per profile in its own file
export interface GiveawayWinner {
  name: string;
  handle: string;
  picture: string;
  platform: Platform;
  prize: string;
  // When they were drawn, epoch ms
  at: number;
}

// The POLLS push: the active profile's settings, what runs, and its past
// giveaways' winners, newest first
export interface PollsData {
  settings: PollsSettings;
  state: PollsState;
  winners: GiveawayWinner[];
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
  border: string;
  // Of the card's border, in em, 0 for none
  borderWidth: number;
  // Factors of the corners' roundness and the bars' height, 1 as they come
  radius: number;
  bar: number;
  spacing: PollsSpacing;
}

// One option's row on a poll's card
export interface PollRowView {
  // Its option's place, which keeps its row when the leader moves to the top
  key: number;
  // What to type for it ("1")
  chip: string;
  // The pictures of its gifts while TikTok is on "gifts", without the ones
  // the gift list misses
  gifts: string[];
  label: string;
  // Its share of the votes, 0 to 100, whole, which its bar shows
  percent: number;
  // What its numbers say: its share ("62%") and its votes ("33"), "" for
  // the one the look leaves out
  share: string;
  votes: string;
  // Its own color while options have theirs, else null for the accent
  color: string | null;
  // In the lead, or among the winners once it ended. None before a vote.
  lead: boolean;
}

export interface PollCardView {
  kind: "poll";
  // The run's id: a new one is a new poll
  id: string;
  // The question, "" for none or while the look hides it
  title: string;
  rows: PollRowView[];
  // How to vote while it runs, "" for none; who won once it ended
  help: string;
  // Each row's gifts take its number's place: nobody types
  giftChips: boolean;
  // The pictures of the chosen gifts, after the help line while it runs,
  // without the ones the gift list misses
  gifts: string[];
  // "184 votes", "" while the look hides it
  total: string;
  remaining: number | null;
  ended: boolean;
}

// A giveaway's card: what to type to enter while it's open, its draw, then
// its winners
export interface GiveawayCardView {
  kind: "giveaway";
  id: string;
  // The prize, "" for none or while the look hides titles
  title: string;
  // What to type ("!join") while entries are open, else ""
  chip: string;
  // "to enter" (or the streamer's words, or "") beside the chip, "Entries
  // closed", "Picking a winner", "Sora wins", "Sora and Kai win"
  help: string;
  // The newest entrants while open, newest first, kept by their entry
  joins: { key: number; name: string; picture: string }[];
  // "128 entered", "" while the look hides totals
  total: string;
  // Of entries, null without a time, once closed or while the look hides it
  remaining: number | null;
  phase: GiveawayPhase;
  // The entrants the draw shows (GiveawayRun's shown), its winners' places
  // among them (picks) and the places it filled (drawn)
  shown: { name: string; picture: string }[];
  picks: number[];
  winners: PollsViewer[];
  draw: GiveawayDraw;
  drawId: string | null;
  drawn: number[];
  elapsed: number;
  drawMs: number;
  // An elimination's knockouts, in order: the shown entrant at index goes
  // out `at` ms into the draw; none for the other draws
  out: { at: number; index: number }[];
  // What its count of entrants left says from `at` ms into the draw, the
  // first at 0; none for the other draws or while the look hides totals
  left: { at: number; text: string }[];
}

// A wheel segment as the board draws it
export interface WheelSegmentView {
  text: string;
  color: string;
  // Its text's color on it, Paper or Ink by the color's luminance: Chromium
  // 103 has no contrast-color()
  ink: string;
  // Its share of the turn, 0 to 1, from its chance; the board lays them out
  // in order from the top
  share: number;
}

// The wheel's card: the wheel, then what it landed on and who spun it
export interface WheelCardView {
  kind: "wheel";
  id: string;
  // Its title, "" for none or while the look hides titles
  title: string;
  segments: WheelSegmentView[];
  // The spin turning or showing its result, with its timing, else null
  spin: {
    id: string;
    at: number;
    elapsed: number;
    // The run's spinMs and resultMs
    spinMs: number;
    resultMs: number;
  } | null;
  // What it landed on, once it stopped, else ""
  result: string;
  // Who spun it, "" for the streamer
  by: string;
  // The gift's picture when a gift spun it, else theirs, "" for none
  picture: string;
  // How viewers spin it ("Type !spin or send gifts to spin"), "" for the
  // button alone or none; the streamer's own words when they gave some
  help: string;
  // TikTok's chosen gifts' pictures, after the help line, one at a time
  gifts: string[];
  // "3 waiting", "" for none
  waiting: string;
}

// Predictions and tops join the union later
export type PollsCardView = PollCardView | GiveawayCardView | WheelCardView;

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
