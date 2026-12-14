import { z } from "zod";
import { VIEWER_ROLES } from "./roles";
import { ColorSchema, FONT_MAX_LENGTH } from "./timer";

// Where the overlay's stack of cards grows from
const POLLS_ANCHORS = ["top", "bottom"] as const;
// How close the rows sit, and the card's edges
const POLLS_SPACINGS = ["compact", "normal", "roomy"] as const;
// What each option shows on the right of its row
const POLLS_NUMBERS = ["percent", "votes", "both"] as const;

// The options' colors by place while each has its own (the user's call:
// team battles, red against blue), Rose first
const POLL_COLORS = [
  "#f43f5e",
  "#3b82f6",
  "#f59e0b",
  "#22c55e",
  "#a855f7",
  "#06b6d4",
] as const;

/** An option's color: its own, else its place's. */
export const pollOptionColor = (color: string | null, at: number) =>
  color ?? POLL_COLORS[at % POLL_COLORS.length];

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
// A giveaway's: open its entries, close them, draw its winners, take it off
// (a Redraw names the winner it replaces: GIVEAWAY_CONTROL's `winner`)
export const GIVEAWAY_ACTIONS = [
  "open",
  "close",
  "draw",
  "redraw",
  "cancel",
] as const;
// The wheel's: show it on stream (spins count only then), spin it, hide it
export const WHEEL_ACTIONS = ["show", "spin", "hide"] as const;

export const POLL_MIN_OPTIONS = 2;
export const POLL_MAX_OPTIONS = 6;
export const POLL_QUESTION_MAX_LENGTH = 100;
export const POLL_OPTION_MAX_LENGTH = 40;
export const POLL_HELP_MAX_LENGTH = 100;
// The longest a poll runs on its own: an hour
export const POLL_MAX_SECONDS = 3600;
// The longest its result stays on its own: 5 minutes
export const POLL_MAX_RESULT_SECONDS = 300;
// A chat keyword: !join, !spin
export const POLLS_KEYWORD_MAX_LENGTH = 30;
export const GIVEAWAY_PRIZE_MAX_LENGTH = 60;
export const GIVEAWAY_MAX_WINNERS = 10;
export const WHEEL_MIN_SEGMENTS = 2;
export const WHEEL_MAX_SEGMENTS = 24;
export const WHEEL_SEGMENT_MAX_LENGTH = 40;
export const WHEEL_MAX_CHANCE = 100;
// The most spins one payment or one gift is worth
export const WHEEL_MAX_SPINS = 100;
// Twitch's own limit for a reward's title
export const WHEEL_REWARD_MAX_LENGTH = 45;
export const WHEEL_TITLE_MAX_LENGTH = 60;
// How long a giveaway's draw plays, a wheel's spin turns and its result
// shows, in seconds
export const GIVEAWAY_MIN_DRAW_SECONDS = 3;
export const GIVEAWAY_MAX_DRAW_SECONDS = 60;
export const WHEEL_MIN_SPIN_SECONDS = 3;
export const WHEEL_MAX_SPIN_SECONDS = 30;
export const WHEEL_MIN_RESULT_SECONDS = 1;
export const WHEEL_MAX_RESULT_SECONDS = 60;

// How a giveaway's winners are drawn on stream, picked per giveaway (the
// user's call): their names roll and settle, a wheel of the entrants, or
// entrants knocked out one by one until the winners are left
const GIVEAWAY_DRAWS = ["roll", "wheel", "eliminations"] as const;

// Who may take part: any viewer while empty, else one with any of the roles
// (follower on TikTok, superfan for subscribers, members and Super Fans,
// moderator, vip on Twitch and Kick), as triggers check them
const RolesSchema = z.array(z.enum(VIEWER_ROLES)).default([]);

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
  // The bars not in the lead, and every bar's empty part: the text's
  // Paper at 24% and 10%
  bar_color: ColorSchema.default("#f1f5f93d"),
  track_color: ColorSchema.default("#f1f5f91a"),
  border_color: ColorSchema.default("#f43f5e"),
  // 0 square, 50 as it comes, 100 twice as round
  corners: z.number().int().min(0).max(100).default(50),
  // The border's width in fortieths of the text's size, none at 0
  border: z.number().int().min(0).max(10).default(0),
  // Percent of the bars' height
  bar_size: z.number().int().min(50).max(300).default(100),
  spacing: z.enum(POLLS_SPACINGS).default("normal"),
  // Every card's title (the poll's question, the prize, the wheel's), the
  // time left (a poll's, a giveaway's entries'), and the totals (votes,
  // entrants and those left in an elimination)
  show_title: z.boolean().default(true),
  show_time: z.boolean().default(true),
  show_total: z.boolean().default(true),
  // What each of a poll's options shows
  numbers: z.enum(POLLS_NUMBERS).default("percent"),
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
  // Its own color while options have theirs, null for its place's
  color: ColorSchema.nullable().default(null),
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
  option_colors: z.boolean().default(false),
  // The options move by their votes, the leader first; their numbers stay
  sort: z.boolean().default(false),
  // Seconds the result stays once it ended, 0 until it's hidden
  result_seconds: z
    .number()
    .int()
    .min(0)
    .max(POLL_MAX_RESULT_SECONDS)
    .default(20),
  // How each platform's viewers vote
  tiktok: PollTikTokSchema.prefault({}),
  twitch: typed(1, 1),
  youtube: typed(1, 100),
  kick: typed(1, 1),
});

// The giveaway the Giveaway tab sets up, which Open copies
const GiveawaySetupSchema = z.object({
  prize: z.string().max(GIVEAWAY_PRIZE_MAX_LENGTH).default(""),
  // What viewers type to join, alone in their message, in any case. Joining
  // stays free (the user's call): a paid chance at a prize is a lottery.
  keyword: z.string().max(POLLS_KEYWORD_MAX_LENGTH).default("!join"),
  roles: RolesSchema,
  // Seconds entries stay open on their own, 0 until they're closed
  seconds: z.number().int().min(0).max(POLL_MAX_SECONDS).default(0),
  // Entries that close on time draw at once
  auto_draw: z.boolean().default(false),
  // Viewers in the profile's past winners can't join
  skip_winners: z.boolean().default(false),
  winners: z.number().int().min(1).max(GIVEAWAY_MAX_WINNERS).default(1),
  draw: z.enum(GIVEAWAY_DRAWS).default("roll"),
  // How long the draw plays on stream, whichever it is
  draw_seconds: z
    .number()
    .int()
    .min(GIVEAWAY_MIN_DRAW_SECONDS)
    .max(GIVEAWAY_MAX_DRAW_SECONDS)
    .default(10),
  // Seconds the winners stay once drawn, 0 until it's hidden
  result_seconds: z
    .number()
    .int()
    .min(0)
    .max(POLL_MAX_RESULT_SECONDS)
    .default(0),
  // What shows beside the keyword while entries are open, as a poll's
  // instructions: the streamer's own, "to enter" while empty, none with
  // show_help off
  help: z.string().max(POLL_HELP_MAX_LENGTH).default(""),
  show_help: z.boolean().default(true),
  // The newest entrants under the keyword while open: Tokio can't answer
  // in chat, so the overlay shows that an entry counted
  show_joins: z.boolean().default(true),
});

const WheelSegmentSchema = z.object({
  // Not trimmed, as an option's text
  text: z.string().max(WHEEL_SEGMENT_MAX_LENGTH).default(""),
  // How likely against the others (the user's call): 2 is twice as likely
  chance: z.number().positive().max(WHEEL_MAX_CHANCE).default(1),
  // Its own color, null for its place's (pollOptionColor)
  color: ColorSchema.nullable().default(null),
});

// A TikTok gift that spins the wheel, and how many times each one does
const GiftSpinsSchema = z.object({
  gift: z.number().int(),
  spins: z.number().int().min(1).max(WHEEL_MAX_SPINS).default(1),
});

// Every `every` Bits, Super Chat dollars or Kicks sent spin it `spins`
// times while `on`; what's left over waits for the viewer's next payment
const spinRate = (every: number) =>
  z
    .object({
      on: z.boolean().default(false),
      every: z.number().positive().max(POLL_MAX_RATE).default(every),
      spins: z.number().int().min(1).max(WHEEL_MAX_SPINS).default(1),
    })
    .prefault({});

// The wheel the Wheel tab sets up. Spins count only while it's shown, and
// wait their turn.
const WheelSetupSchema = z.object({
  // Over the wheel, "" for none
  title: z.string().max(WHEEL_TITLE_MAX_LENGTH).default(""),
  segments: z
    .array(WheelSegmentSchema)
    .min(WHEEL_MIN_SEGMENTS)
    .max(WHEEL_MAX_SEGMENTS)
    .default(() => [
      WheelSegmentSchema.parse({}),
      WheelSegmentSchema.parse({}),
      WheelSegmentSchema.parse({}),
      WheelSegmentSchema.parse({}),
    ]),
  // A segment it lands on leaves the wheel once its result showed, while
  // two or more are left
  remove: z.boolean().default(false),
  // How long a spin turns, and how long its result shows before the next
  spin_seconds: z
    .number()
    .int()
    .min(WHEEL_MIN_SPIN_SECONDS)
    .max(WHEEL_MAX_SPIN_SECONDS)
    .default(6),
  result_seconds: z
    .number()
    .int()
    .min(WHEEL_MIN_RESULT_SECONDS)
    .max(WHEEL_MAX_RESULT_SECONDS)
    .default(4),
  // Off the overlay between spins: it shows when a spin starts and leaves
  // once its result showed
  only_spinning: z.boolean().default(false),
  // How to spin it, as a poll's instructions: the streamer's own, the
  // automatic ones while empty, none with show_help off
  help: z.string().max(POLL_HELP_MAX_LENGTH).default(""),
  show_help: z.boolean().default(true),
  // A chat command on any platform, alone in the message, in any case
  command: z
    .object({
      on: z.boolean().default(false),
      keyword: z.string().max(POLLS_KEYWORD_MAX_LENGTH).default("!spin"),
      // Seconds before the same viewer's command spins it again
      cooldown: z.number().int().min(0).max(POLL_MAX_SECONDS).default(300),
      roles: RolesSchema,
    })
    .prefault({}),
  // What viewers send: TikTok's chosen gifts, the others at a rate
  tiktok: z.array(GiftSpinsSchema).default([]),
  twitch: spinRate(100),
  youtube: spinRate(1),
  kick: spinRate(100),
  // A Twitch channel points reward, matched by its title in any case; ""
  // for none
  reward: z.string().max(WHEEL_REWARD_MAX_LENGTH).default(""),
});

// A profile's polls and giveaways: how their overlay looks and what each
// tab sets up. What runs lives in memory (PollsService); past giveaways'
// winners are in their own file per profile.
export const PollsSettingsSchema = z.object({
  look: PollsLookSchema.prefault({}),
  poll: PollSetupSchema.prefault({}),
  giveaway: GiveawaySetupSchema.prefault({}),
  wheel: WheelSetupSchema.prefault({}),
});

export type PollsAnchor = (typeof POLLS_ANCHORS)[number];
export type PollsSpacing = (typeof POLLS_SPACINGS)[number];
export type PollsNumbers = (typeof POLLS_NUMBERS)[number];
export type PollMode = (typeof POLL_MODES)[number];
export type PollTikTok = (typeof POLL_TIKTOK)[number];
export type PollGiftVotes = z.infer<typeof GiftVotesSchema>;
export type PollAction = (typeof POLL_ACTIONS)[number];
export type GiveawayAction = (typeof GIVEAWAY_ACTIONS)[number];
export type WheelAction = (typeof WHEEL_ACTIONS)[number];
export type GiveawayDraw = (typeof GIVEAWAY_DRAWS)[number];
export type GiveawaySetup = z.infer<typeof GiveawaySetupSchema>;
export type WheelSetup = z.infer<typeof WheelSetupSchema>;
export type PollsLook = z.infer<typeof PollsLookSchema>;
export type PollSetup = z.infer<typeof PollSetupSchema>;
export type PollsSettings = z.infer<typeof PollsSettingsSchema>;
