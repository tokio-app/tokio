import { z } from "zod";
import { ColorSchema, FONT_MAX_LENGTH } from "./timer";

// Where the overlay's stack of cards grows from
const POLLS_ANCHORS = ["top", "bottom"] as const;

// How viewers vote in a poll (the user's call): typing an option's number
// in any platform's chat, one vote each; that and sending, what they send
// adding votes (payments); or sending only
const POLL_VOTES = ["chat", "both", "paid"] as const;

// What counts on TikTok while sending counts (the user's call): any gift's
// coins, or the chosen gifts, for the option the viewer typed; or each
// option's own gift. A chosen or an option's gift adds its own votes.
const POLL_TIKTOK = ["coins", "chosen", "gifts"] as const;

// The most a rate's numbers or a gift's votes take, above TikTok's priciest
// gift (44,999 coins), so any gift can be worth one vote
export const POLL_MAX_RATE = 100_000;

// A poll's buttons on its tab, and MCP's
export const POLL_ACTIONS = ["start", "end", "cancel"] as const;

export const POLL_MIN_OPTIONS = 2;
export const POLL_MAX_OPTIONS = 6;
export const POLL_QUESTION_MAX_LENGTH = 100;
export const POLL_OPTION_MAX_LENGTH = 40;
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

// The votes each of a gift adds, a chosen gift or an option's (the user's
// call: each starts at 1)
const giftVotes = () => z.number().min(0).max(POLL_MAX_RATE).default(1);

const PollOptionSchema = z.object({
  // Not trimmed: main's echo of a save would drop a space being typed
  text: z.string().max(POLL_OPTION_MAX_LENGTH).default(""),
  // The TikTok gift that votes for it while TikTok counts a gift per option
  gift: z.number().int().nullable().default(null),
  gift_votes: giftVotes(),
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

// What a payment adds while sending counts, set per platform (the user's
// call), starting at about a cent a vote
const PollPaymentsSchema = z.object({
  tiktok: z.enum(POLL_TIKTOK).default("coins"),
  // The gifts that count while TikTok is on "chosen", in the page's order
  chosen: z
    .array(z.object({ gift: z.number().int(), votes: giftVotes() }))
    .default([]),
  // TikTok coins, Twitch Bits, Kick's Kicks and Super Chat dollars
  coin: rate(1, 1),
  bit: rate(1, 1),
  kick: rate(1, 1),
  dollar: rate(1, 100),
});

// The poll the Poll tab sets up, which Start copies
const PollSetupSchema = z.object({
  question: z.string().max(POLL_QUESTION_MAX_LENGTH).default(""),
  options: z
    .array(PollOptionSchema)
    .min(POLL_MIN_OPTIONS)
    .max(POLL_MAX_OPTIONS)
    .default(() => [PollOptionSchema.parse({}), PollOptionSchema.parse({})]),
  votes: z.enum(POLL_VOTES).default("chat"),
  payments: PollPaymentsSchema.prefault({}),
  // Seconds it runs on its own, 0 until it's ended
  seconds: z.number().int().min(0).max(POLL_MAX_SECONDS).default(60),
});

// A profile's polls and giveaways: how their overlay looks and what each
// tab sets up. What runs lives in memory (PollsService).
export const PollsSettingsSchema = z.object({
  look: PollsLookSchema.prefault({}),
  poll: PollSetupSchema.prefault({}),
});

export type PollsAnchor = (typeof POLLS_ANCHORS)[number];
export type PollVotes = (typeof POLL_VOTES)[number];
export type PollTikTok = (typeof POLL_TIKTOK)[number];
export type PollPayments = z.infer<typeof PollPaymentsSchema>;
export type PollAction = (typeof POLL_ACTIONS)[number];
export type PollsLook = z.infer<typeof PollsLookSchema>;
export type PollSetup = z.infer<typeof PollSetupSchema>;
export type PollsSettings = z.infer<typeof PollsSettingsSchema>;
