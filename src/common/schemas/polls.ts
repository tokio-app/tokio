import { z } from "zod";
import { ColorSchema, FONT_MAX_LENGTH } from "./timer";

// Where the overlay's stack of cards grows from
const POLLS_ANCHORS = ["top", "bottom"] as const;

// How a platform's viewers vote, set per platform (the user's call): typing
// an option's number, one vote each; that, with what they send adding votes
// for the number typed; or, on TikTok only, sending each option's gifts
const POLL_MODES = ["chat", "both", "gifts"] as const;
const POLL_TYPED_MODES = ["chat", "both"] as const;

// What adds votes for the number typed on TikTok: any gift's coins at the
// rate, or the chosen gifts at their own votes
const POLL_TIKTOK = ["coins", "chosen"] as const;

// The most a rate's numbers or a gift's votes take, above TikTok's priciest
// gift (44,999 coins), so any gift can be worth one vote
export const POLL_MAX_RATE = 100_000;

// A poll's buttons on its tab, and MCP's
export const POLL_ACTIONS = ["start", "end", "cancel"] as const;

export const POLL_MIN_OPTIONS = 2;
export const POLL_MAX_OPTIONS = 6;
export const POLL_QUESTION_MAX_LENGTH = 100;
export const POLL_OPTION_MAX_LENGTH = 40;
export const POLL_HELP_MAX_LENGTH = 100;
// The longest a poll runs on its own: an hour
export const POLL_MAX_SECONDS = 3600;

// How the overlay shows every card, the colors hex as Color gives them
const PollsLookSchema = z.object({
  anchor: z.enum(POLLS_ANCHORS).default("top"),
  // Percent of the size that fills the browser source's width
  size: z.number().int().min(50).max(200).default(100),
  // A font installed where the streaming app runs, Archivo when empty
  font: z.string().max(FONT_MAX_LENGTH).default(""),
  card_color: ColorSchema.default("#18181b"),
  text_color: ColorSchema.default("#f1f5f9"),
  // What's happening now: the lead, the winner, the last seconds
  accent_color: ColorSchema.default("#f43f5e"),
});

// A gift and the votes each of it adds (the user's call: each starts at 1)
const GiftVotesSchema = z.object({
  gift: z.number().int(),
  votes: z.number().min(0).max(POLL_MAX_RATE).default(1),
});

const PollOptionSchema = z.object({
  // Not trimmed: main's echo of a save would drop a space being typed
  text: z.string().max(POLL_OPTION_MAX_LENGTH).default(""),
  // The TikTok gifts that vote for it while TikTok is on "gifts"
  gifts: z.array(GiftVotesSchema).default([]),
});

// Every `every` sent are worth `votes` (the user's call: "100 Bits will be
// 1 vote"), so a payment adds sent / every × votes, fractions included
const rate = (every: number, votes: number) =>
  z
    .object({
      every: z.number().positive().max(POLL_MAX_RATE).default(every),
      votes: z.number().min(0).max(POLL_MAX_RATE).default(votes),
    })
    .prefault({});

const PollTikTokSchema = z.object({
  mode: z.enum(POLL_MODES).default("chat"),
  // What adds votes for the number typed while it's on "both"
  counts: z.enum(POLL_TIKTOK).default("coins"),
  // Coins
  rate: rate(1, 1),
  // In the page's order
  chosen: z.array(GiftVotesSchema).default([]),
});

// Twitch's Bits, YouTube's Super Chat dollars or Kick's Kicks, starting at
// about a cent a vote
const typed = (every: number, votes: number) =>
  z
    .object({
      mode: z.enum(POLL_TYPED_MODES).default("chat"),
      rate: rate(every, votes),
    })
    .prefault({});

// The poll the Poll tab sets up, which Start copies
const PollSetupSchema = z.object({
  question: z.string().max(POLL_QUESTION_MAX_LENGTH).default(""),
  options: z
    .array(PollOptionSchema)
    .min(POLL_MIN_OPTIONS)
    .max(POLL_MAX_OPTIONS)
    .default(() => [PollOptionSchema.parse({}), PollOptionSchema.parse({})]),
  // Seconds it runs on its own, 0 until it's ended
  seconds: z.number().int().min(0).max(POLL_MAX_SECONDS).default(60),
  // The instructions under the options while it runs (the user's call): the
  // streamer's own, the automatic ones while empty, none with show_help off
  help: z.string().max(POLL_HELP_MAX_LENGTH).default(""),
  show_help: z.boolean().default(true),
  // How each platform's viewers vote
  tiktok: PollTikTokSchema.prefault({}),
  twitch: typed(1, 1),
  youtube: typed(1, 100),
  kick: typed(1, 1),
});

// A profile's polls and giveaways: how their overlay looks and what each
// tab sets up. What runs lives in memory (PollsService).
export const PollsSettingsSchema = z.object({
  look: PollsLookSchema.prefault({}),
  poll: PollSetupSchema.prefault({}),
});

export type PollsAnchor = (typeof POLLS_ANCHORS)[number];
export type PollMode = (typeof POLL_MODES)[number];
export type PollTikTok = (typeof POLL_TIKTOK)[number];
export type PollGiftVotes = z.infer<typeof GiftVotesSchema>;
export type PollAction = (typeof POLL_ACTIONS)[number];
export type PollsLook = z.infer<typeof PollsLookSchema>;
export type PollSetup = z.infer<typeof PollSetupSchema>;
export type PollsSettings = z.infer<typeof PollsSettingsSchema>;
