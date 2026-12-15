import {
  GIVEAWAY_ACTIONS,
  GIVEAWAY_MAX_WINNERS,
  POLL_ACTIONS,
  PollsSettingsSchema,
  WHEEL_ACTIONS,
} from "@/common/schemas";
import { APP_EVENTS, type PollsViewer } from "@/common/types";
import { POLLS_PATH, viewerMatcher } from "@/common/util";
import { z } from "zod";
import { fail, guardProfile, invokeOk, ok } from "../common";
import {
  defineKind,
  defineSection,
  defineTool,
  type Handler,
  type Kinds,
  type Sections,
  type ToolDef,
  WRITE,
} from "../defs";

// A viewer's name is theirs: data, in its own field
const viewer = (by: PollsViewer | null) =>
  by && { name: by.name, platform: by.platform };

const secondsOf = (ms: number | null) =>
  ms === null ? null : Math.round(ms / 1000);

// What runs now, as the tabs show it. The question, options, prize and
// segments are the streamer's own text.
export const pollsState = ({ pollsService }: Handler) => {
  const { poll, giveaway, wheel, results } = pollsService.state();
  return {
    poll: poll && {
      question: poll.question,
      modes: poll.modes,
      tiktok: poll.tiktok,
      options: poll.options.map((option, at) => ({
        number: at + 1,
        text: option.text,
        gifts: option.gifts,
        // Viewers who typed its number where typing counts, plus what
        // viewers sent for it at the poll's rates, maybe a fraction
        count: option.count,
      })),
      secondsLeft: secondsOf(poll.remaining),
      ended: poll.ended,
    },
    giveaway: giveaway && {
      prize: giveaway.prize,
      keyword: giveaway.keyword,
      draw: giveaway.draw,
      phase: giveaway.phase,
      entrants: giveaway.entrants,
      winners: giveaway.winners.map((winner, at) => ({
        place: at + 1,
        ...viewer(winner),
      })),
      secondsLeft: secondsOf(giveaway.remaining),
    },
    wheel: wheel && {
      title: wheel.title,
      segments: wheel.segments.map((segment, at) => ({
        number: at + 1,
        text: segment.text,
        chance: segment.chance,
      })),
      // The segment the spin turning or showing lands on
      spin: wheel.spin && {
        segment: wheel.spin.at + 1,
        by: viewer(wheel.spin.by),
        via: wheel.spin.via,
      },
      waiting: wheel.waiting,
    },
    // The wheel's last results, newest first
    results: results.map((result) => ({
      text: result.text,
      by: viewer(result.by),
      via: result.via,
      gift: result.gift,
      at: new Date(result.at).toISOString(),
    })),
  };
};

// The gift ids the page's picker offers: TikTok's list and the ones viewers
// sent that it misses
const giftIds = async ({ overlayService }: Handler) =>
  new Set(
    [
      ...(await overlayService.getGifts()),
      ...(await overlayService.getCustomGifts()),
    ].map((gift) => gift.value),
  );

export const sections: Sections = {
  polls: defineSection({
    schema: PollsSettingsSchema.strict(),
    // From the service, which holds the profile's settings: never its
    // defaults while the profile hasn't loaded
    read: async ({ pollsService, storeManagerService }) => {
      if (!(await pollsService.ready(storeManagerService))) {
        throw new Error("The profile's polls settings haven't loaded");
      }
      return PollsSettingsSchema.parse(pollsService.settings());
    },
    write: async (handler, values) => {
      // A gift the picker doesn't offer. Gifts already saved pass, so a gift
      // TikTok dropped from its list doesn't block every other change.
      const lists = ({ poll, wheel }: typeof values) =>
        [
          ...poll.options.map((o) => o.gifts),
          poll.tiktok.chosen,
          wheel.tiktok,
        ].map((list) => list.map((g) => g.gift));
      const saved = new Set(lists(handler.pollsService.settings()).flat());
      // The page's pickers can't take a gift twice in one list
      const twice = lists(values).flatMap((ids) =>
        ids.filter((gift, at) => ids.indexOf(gift) !== at),
      );
      if (twice.length > 0) {
        return fail(
          `Listed twice: ${[...new Set(twice)].join(", ")}. Nothing was saved.`,
        );
      }
      const changed = guardProfile(handler);
      const known = await giftIds(handler);
      const unknown = lists(values)
        .flat()
        .filter((gift) => !saved.has(gift) && !known.has(gift));
      if (unknown.length > 0) {
        return fail(
          `Unknown gifts: ${unknown.join(", ")}. list gifts gives their ids. Nothing was saved.`,
        );
      }
      const refused = changed();
      if (refused) return refused;
      // Its handler replies nothing: the service pushes POLLS itself
      const { error } = await invokeOk(handler, APP_EVENTS.SET_POLLS_SETTINGS, {
        settings: values,
      });
      return error ?? ok({ saved: true });
    },
    notes: `The active profile's polls and giveaways (Tools → Polls and giveaways). poll is the Poll tab's setup, which the polls tool's start runs: question, 2 to 6 options (each text; color, its own #rrggbb or #rrggbbaa while option_colors is true, or null for its place's; and gifts: the TikTok gifts that vote for it while TikTok's mode is gifts, a list of { gift, votes }: a gift id from list gifts, each once, and the votes each of it adds, 0 to 100000, 1 by default), seconds it runs on its own (0 until it's ended), help (the instructions under the options while it runs, up to 100 characters, empty for the automatic ones) and show_help (false shows none; who won still shows once it ends), option_colors (true draws each option's number and bar in its own color), sort (true moves the options by their votes, the leader first; their numbers stay), result_seconds (how long the result stays once it ends, up to 300, 0 until cancel), and how each platform's viewers vote, in tiktok, twitch, youtube and kick. Each has mode and rate. mode chat: viewers type an option's number, one vote each, their last counting; both: that, plus what they send adds votes for the option they typed (Bits, Kicks and Super Chats for the first option number in their message, if any); gifts, TikTok only: each option's gifts add their votes to it, whatever was typed, and typing counts nothing on TikTok. rate is { every, votes }: every that many sent are worth that many votes, so a payment adds sent / every × votes, fractions kept; every above 0 and votes 0 or more, both up to 100000. twitch's rate counts Bits ({ every: 100, votes: 1 } makes 100 Bits a vote), kick's Kicks, youtube's Super Chat dollars (a Super Chat without its dollar amount adds nothing). tiktok also has counts, what adds votes on both: coins, any gift's coins at its rate; or chosen, only the gifts in chosen, a list of { gift, votes } like an option's gifts, each adding its votes; other gifts count nothing. On a profile with TikTok, start refuses mode both with counts chosen and nothing chosen, and mode gifts with an option without gifts or a gift on two options; otherwise the gifts don't matter. Blank options are left out when it starts. giveaway is the Giveaway tab's setup, which the polls tool's open runs: prize (up to 60 characters), keyword (what viewers type alone in chat to join, any case, up to 30 characters, !join by default; joining is always free, gifts and payments never enter), roles (who can join: empty for anyone, else follower, moderator, superfan or vip, any of them), seconds entries stay open on their own (0 until close), auto_draw (true draws at once when that time runs out, if anyone joined), skip_winners (true keeps viewers in the profile's past winners from joining), winners (1 to 10 drawn, all different), draw (how the overlay shows it: roll, the names roll and settle; wheel, a wheel of the entrants; or eliminations, entrants are knocked out one by one until the winners are left), draw_seconds (how long the draw plays, 3 to 60), result_seconds (how long the winners stay once drawn, up to 300, 0 until cancel), help (the words beside the keyword while entries are open, up to 100 characters, empty for the automatic "to enter"), show_help (false shows none) and show_joins (true shows the newest entrants under the keyword while entries are open). wheel is the Wheel tab's setup, which the polls tool's show runs: title (over the wheel, up to 60 characters, empty for none), segments (2 to 24, each text, up to 40 characters, blank shows as "Segment N"; chance, above 0 up to 100, 1 by default, 2 twice as likely; color, its own or null for its place's), remove (true takes the segment a spin lands on off the wheel once its result showed, never the last one; show puts them all back), spin_seconds (how long a spin turns, 3 to 30), result_seconds (how long its result shows before the next spin, 1 to 60), only_spinning (true keeps it off the overlay between spins), help (how viewers spin it, up to 100 characters, empty for the automatic instructions), show_help (false shows none), and what spins it besides spin: command ({ on, keyword, !spin by default, cooldown, seconds before the same viewer's command spins it again, up to 3600, roles like the giveaway's }), tiktok (TikTok gifts that spin it, a list of { gift, spins }: a gift id from list gifts, each once, and the spins each of it adds, 1 to 100), twitch, youtube and kick ({ on, every, spins }: every that many Bits, Super Chat dollars or Kicks one viewer sends spin it that many times, the rest kept for their next payment) and reward (a Twitch channel points reward's title, any case, empty for none). Spins wait their turn, each landing on a segment by the chances. look sets its overlay at http://tokio-app.local:37891/${POLLS_PATH}/: anchor (top or bottom, where the cards stack from), size (percent, 50 to 200), font (one installed where the streaming app runs, empty for Archivo) card_color, text_color, accent_color, bar_color (the bars not in the lead), track_color (every bar's empty part) and border_color (#rrggbb or #rrggbbaa), corners (0 square, 50 as it comes, 100 twice as round), border (its width, 0 to 10, 0 for none), bar_size (percent of the bars' height, 50 to 300), spacing (compact, normal or roomy), show_title, show_time and show_total (false hides every card's title: the question, the prize and the wheel's title; the time left: a poll's and a giveaway's entries'; or the totals: votes, entrants and those left in an elimination) and numbers (what each option shows: percent, votes or both).`,
  }),
};

export const kinds: Kinds = {
  giveaway_winners: defineKind({
    notes:
      "The active profile's past giveaway winners (Tools → Polls and giveaways → Giveaway), newest first, up to 500: what skip_winners keeps from joining. Each has the prize they won and when. query matches the nickname or @handle. The polls tool's clear_winners forgets them all.",
    list: ({ pollsService }, { query, limit }) => {
      const matches = viewerMatcher(query ?? "");
      const found = pollsService
        .winners()
        .filter((w) => matches({ username: w.name, handle: w.handle }));
      return ok({
        total: found.length,
        winners: found.slice(0, limit).map((winner) => ({
          nickname: winner.name,
          handle: winner.handle,
          platform: winner.platform,
          prize: winner.prize,
          wonAt: new Date(winner.at).toISOString(),
        })),
      });
    },
  }),
};

const ACTIONS = {
  poll: POLL_ACTIONS,
  giveaway: [...GIVEAWAY_ACTIONS, "clear_winners"],
  wheel: WHEEL_ACTIONS,
} as const;
const ACTIVITIES = ["poll", "giveaway", "wheel"] as const;

// An action of the list given ("cancel" is the poll's and the giveaway's)
const isOf = <T extends string>(
  list: readonly T[],
  action: string,
): action is T => (list as readonly string[]).includes(action);

// Why the action would do nothing now, which the handlers take quietly
// since the page offers it only when it applies
const doesNothing = (
  { pollsService }: Handler,
  activity: (typeof ACTIVITIES)[number],
  action: string,
  place?: number,
): string | null => {
  const { poll, giveaway, wheel } = pollsService.state();
  if (activity === "poll") {
    if (action === "end" && (!poll || poll.ended)) return "No poll is running.";
    if (action === "cancel" && !poll) return "No poll is on.";
  } else if (activity === "giveaway") {
    const phase = giveaway?.phase;
    if (action === "close" && phase !== "open") {
      return "No giveaway takes entries.";
    }
    if (action === "draw" && phase !== "open" && phase !== "closed") {
      return phase
        ? "The giveaway is already drawn: redraw replaces a winner."
        : "No giveaway is open.";
    }
    if (action === "redraw" && phase !== "drawn") {
      return phase === "drawing"
        ? "The draw is still playing: redraw once it's drawn."
        : "No giveaway is drawn.";
    }
    if (action === "redraw" && (place ?? 0) > (giveaway?.winners.length ?? 0)) {
      return `The giveaway has ${giveaway?.winners.length} winners.`;
    }
    if (action === "cancel" && !giveaway) return "No giveaway is on.";
  } else if ((action === "spin" || action === "hide") && !wheel) {
    return "The wheel isn't shown: show it first.";
  }
  return null;
};

const PollsInput = z
  .object({
    // Predictions join later
    activity: z.enum(ACTIVITIES).optional(),
    action: z.enum([
      ...new Set<string>([
        ...POLL_ACTIONS,
        ...GIVEAWAY_ACTIONS,
        "clear_winners",
        ...WHEEL_ACTIONS,
      ]),
    ]),
    // The winner a redraw replaces, from 1
    place: z.number().int().min(1).max(GIVEAWAY_MAX_WINNERS).optional(),
  })
  .strict();

export const tools: ToolDef<any>[] = [
  defineTool({
    name: "polls",
    title: "Polls and giveaways",
    description:
      "Runs the active profile's polls, giveaways and wheel, set up in the polls section. activity poll (the default): start runs the poll, replacing one that runs; end ends it now and shows the result on the overlay for the setup's result_seconds (until cancel with 0); cancel takes it off at once. activity giveaway: open takes entries (viewers type the keyword in chat, free), replacing one that runs; close stops them; draw picks the winners at random and plays the draw on the overlay (entries close); redraw, once drawn, replaces the winner at place (from 1) with an entrant who hasn't won it; cancel takes it off; clear_winners forgets the profile's past winners (list giveaway_winners), which skip_winners keeps from joining: it can't be undone, so ask the streamer first. activity wheel: show puts it on the overlay (spins count only then); spin spins it once (spins wait their turn); hide takes it off with the spins waiting. Returns what runs: poll (its question, each platform's mode and tiktok's counts, its options with their gifts and counts, maybe fractions, seconds left, whether it ended), giveaway (prize, keyword, draw, phase: open, closed, drawing or drawn, entrants, winners by place, seconds of entries left), wheel (title, segments, the spin turning or showing its result: its segment, who spun it and how, and the spins waiting) and results (the wheel's last results, newest first), each null or empty when nothing runs. An action that would do nothing now (ending what isn't running, a redraw before the draw ends) fails and changes nothing. Names are viewers' own text.",
    input: PollsInput,
    annotations: WRITE,
    run: async (handler, { activity = "poll", action, place }) => {
      const redraw = activity === "giveaway" && action === "redraw";
      if (redraw !== (place !== undefined)) {
        return fail("place goes with the giveaway's redraw, and only there.");
      }
      if (activity === "giveaway" && action === "clear_winners") {
        const { error } = await invokeOk(
          handler,
          APP_EVENTS.CLEAR_WINNERS,
          undefined,
        );
        return error ?? ok("Cleared.");
      }
      const nothing = doesNothing(handler, activity, action, place);
      if (nothing) return fail(nothing);
      let res;
      if (activity === "giveaway" && isOf(GIVEAWAY_ACTIONS, action)) {
        res = await invokeOk(handler, APP_EVENTS.GIVEAWAY_CONTROL, {
          action,
          ...(place !== undefined && { winner: place - 1 }),
        });
      } else if (activity === "wheel" && isOf(WHEEL_ACTIONS, action)) {
        res = await invokeOk(handler, APP_EVENTS.WHEEL_CONTROL, { action });
      } else if (activity === "poll" && isOf(POLL_ACTIONS, action)) {
        res = await invokeOk(handler, APP_EVENTS.POLL_CONTROL, { action });
      } else {
        return fail(
          `${activity}'s actions are ${ACTIONS[activity].join(", ")}, not ${action}.`,
        );
      }
      return res.error ?? ok(pollsState(handler));
    },
  }),
];
