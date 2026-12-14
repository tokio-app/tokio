import { POLL_ACTIONS, PollsSettingsSchema } from "@/common/schemas";
import { APP_EVENTS } from "@/common/types";
import { POLLS_PATH } from "@/common/util";
import { z } from "zod";
import { fail, guardProfile, invokeOk, ok } from "../common";
import {
  defineSection,
  defineTool,
  type Handler,
  type Kinds,
  type Sections,
  type ToolDef,
  WRITE,
} from "../defs";

// What runs now, as the Poll tab shows it. The question and options are the
// streamer's own text.
export const pollsState = ({ pollsService }: Handler) => {
  const { poll } = pollsService.state();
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
      secondsLeft:
        poll.remaining === null ? null : Math.round(poll.remaining / 1000),
      ended: poll.ended,
    },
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
    // From the service, which holds the profile's settings
    read: ({ pollsService }) =>
      PollsSettingsSchema.parse(pollsService.settings()),
    write: async (handler, values) => {
      // A gift the picker doesn't offer. Gifts already saved pass, so a gift
      // TikTok dropped from its list doesn't block every other change.
      const lists = ({ options, tiktok }: typeof values.poll) =>
        [...options.map((o) => o.gifts), tiktok.chosen].map((list) =>
          list.map((g) => g.gift),
        );
      const saved = new Set(lists(handler.pollsService.settings().poll).flat());
      // The page's pickers can't take a gift twice in one list
      const twice = lists(values.poll).flatMap((ids) =>
        ids.filter((gift, at) => ids.indexOf(gift) !== at),
      );
      if (twice.length > 0) {
        return fail(
          `Listed twice: ${[...new Set(twice)].join(", ")}. Nothing was saved.`,
        );
      }
      const changed = guardProfile(handler);
      const known = await giftIds(handler);
      const unknown = lists(values.poll)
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
    notes: `The active profile's polls and giveaways (Tools → Polls and giveaways). poll is the Poll tab's setup, which the polls tool's start runs: question, 2 to 6 options (each text; color, its own #rrggbb or #rrggbbaa while option_colors is true, or null for its place's; and gifts: the TikTok gifts that vote for it while TikTok's mode is gifts, a list of { gift, votes }: a gift id from list gifts, each once, and the votes each of it adds, 0 to 100000, 1 by default), seconds it runs on its own (0 until it's ended), help (the instructions under the options while it runs, up to 100 characters, empty for the automatic ones) and show_help (false shows none; who won still shows once it ends), option_colors (true draws each option's number and bar in its own color), sort (true moves the options by their votes, the leader first; their numbers stay), result_seconds (how long the result stays once it ends, up to 300, 0 until cancel), and how each platform's viewers vote, in tiktok, twitch, youtube and kick. Each has mode and rate. mode chat: viewers type an option's number, one vote each, their last counting; both: that, plus what they send adds votes for the option they typed (Bits, Kicks and Super Chats for the first option number in their message, if any); gifts, TikTok only: each option's gifts add their votes to it, whatever was typed, and typing counts nothing on TikTok. rate is { every, votes }: every that many sent are worth that many votes, so a payment adds sent / every × votes, fractions kept; every above 0 and votes 0 or more, both up to 100000. twitch's rate counts Bits ({ every: 100, votes: 1 } makes 100 Bits a vote), kick's Kicks, youtube's Super Chat dollars (a Super Chat without its dollar amount adds nothing). tiktok also has counts, what adds votes on both: coins, any gift's coins at its rate; or chosen, only the gifts in chosen, a list of { gift, votes } like an option's gifts, each adding its votes; other gifts count nothing. On a profile with TikTok, start refuses mode both with counts chosen and nothing chosen, and mode gifts with an option without gifts or a gift on two options; otherwise the gifts don't matter. Blank options are left out when it starts. look sets its overlay at http://tokio-app.local:37891/${POLLS_PATH}/: anchor (top or bottom, where the cards stack from), size (percent, 50 to 200), font (one installed where the streaming app runs, empty for Archivo) card_color, text_color, accent_color, bar_color (the bars not in the lead), track_color (every bar's empty part) and border_color (#rrggbb or #rrggbbaa), corners (0 square, 50 as it comes, 100 twice as round), border (its width, 0 to 10, 0 for none), bar_size (percent of the bars' height, 50 to 300), spacing (compact, normal or roomy), show_title, show_time and show_total (false hides the question, the time left or the total) and numbers (what each option shows: percent, votes or both).`,
  }),
};

export const kinds: Kinds = {};

const PollsInput = z
  .object({
    // Only polls for now; giveaways, the wheel and predictions join later
    activity: z.enum(["poll"]).optional(),
    action: z.enum(POLL_ACTIONS),
  })
  .strict();

export const tools: ToolDef<any>[] = [
  defineTool({
    name: "polls",
    title: "Polls and giveaways",
    description:
      "Runs the active profile's polls. activity is poll, the default. start runs the poll set up in the polls section, replacing one that runs; end ends it now and shows the result on the overlay for the setup's result_seconds (until cancel with 0); cancel takes it off at once. Returns what runs: the poll's question, each platform's mode (chat, both or gifts) and tiktok's counts (coins or chosen, see the polls section), its options with their gifts and counts (typed votes where typing counts, plus payments at the rates and gift votes the poll started with, maybe fractions), the seconds left (null without a time limit or once ended) and whether it ended, or poll null.",
    input: PollsInput,
    annotations: WRITE,
    run: async (handler, { action }) => {
      const { error } = await invokeOk(handler, APP_EVENTS.POLL_CONTROL, {
        action,
      });
      return error ?? ok(pollsState(handler));
    },
  }),
];
