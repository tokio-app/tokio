import { z } from "zod";
import { ColorSchema, FONT_MAX_LENGTH } from "./timer";

// Where the overlay's stack of cards grows from
const POLLS_ANCHORS = ["top", "bottom"] as const;

// How viewers vote in a poll (the user's call): typing an option's number
// in any platform's chat, one vote each; that and sending, what they send
// adding votes; or sending only. A payment is about a cent a vote: a TikTok
// coin, a Twitch Bit or a Kick each 1, a Super Chat dollar 100.
const POLL_VOTES = ["chat", "both", "paid"] as const;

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

const PollOptionSchema = z.object({
  // Not trimmed: main's echo of a save would drop a space being typed
  text: z.string().max(POLL_OPTION_MAX_LENGTH).default(""),
  // A TikTok gift that votes for it while sending counts, whatever the
  // viewer typed. Optional: other gifts vote for the option they typed.
  gift: z.number().int().nullable().default(null),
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
export type PollAction = (typeof POLL_ACTIONS)[number];
export type PollsLook = z.infer<typeof PollsLookSchema>;
export type PollSetup = z.infer<typeof PollSetupSchema>;
export type PollsSettings = z.infer<typeof PollsSettingsSchema>;
