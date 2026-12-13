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
      votes: poll.votes,
      tiktok: poll.tiktok,
      options: poll.options.map((option, at) => ({
        number: at + 1,
        text: option.text,
        gift: option.gift,
        // Viewers who typed its number, unless only sending counts, plus
        // what viewers sent for it at the poll's rates, maybe a fraction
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
      const { poll: stored } = handler.pollsService.settings();
      const saved = new Set([
        ...stored.options.map((o) => o.gift),
        ...stored.payments.chosen.map((c) => c.gift),
      ]);
      const chosen = values.poll.payments.chosen.map((c) => c.gift);
      // The page's picker can't choose a gift twice
      const twice = chosen.filter((gift, at) => chosen.indexOf(gift) !== at);
      if (twice.length > 0) {
        return fail(
          `Chosen twice: ${[...new Set(twice)].join(", ")}. Nothing was saved.`,
        );
      }
      const changed = guardProfile(handler);
      const known = await giftIds(handler);
      const unknown = [
        ...values.poll.options.map((option) => option.gift),
        ...chosen,
      ].filter(
        (gift): gift is number =>
          gift !== null && !saved.has(gift) && !known.has(gift),
      );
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
    notes: `The active profile's polls and giveaways (Tools → Polls and giveaways). poll is the Poll tab's setup, which the polls tool's start runs: question, 2 to 6 options (each text; gift, a TikTok gift id from list gifts, or null; and gift_votes, the votes each of that gift adds, 0 to 100000, 1 by default), votes (chat: viewers on any platform type an option's number, one vote each, their last counts; both: that, plus payments add votes; paid: only payments count, and typing a number only picks where they go), payments (what a payment adds while votes is both or paid: each rate is { every, votes }, every that many sent worth that many votes, so a payment adds sent / every × votes, fractions kept; every above 0 and votes 0 or more, both up to 100000; bit is for Twitch Bits ({ every: 100, votes: 1 } makes 100 Bits a vote), kick for Kicks, dollar for Super Chat dollars, none for a Super Chat without its dollar amount; tiktok is coins, where any gift's coins at the coin rate vote for the option the viewer last typed; chosen, where only the gifts in chosen count (a list of { gift, votes }: a TikTok gift id, each gift once, and the votes each of it adds, 0 to 100000, 1 by default), for the option the viewer last typed; or gifts, where only the options' own gifts count, each adding its gift_votes to its option; other gifts count nothing with chosen or gifts) and seconds it runs on its own (0 until it's ended). Bits, Kicks and Super Chats vote for the first option number in their message, else the option the viewer last typed; with neither they vote for nothing. On a profile with TikTok, start refuses tiktok chosen with no gift chosen, and tiktok gifts with an option without its own gift or two options sharing one; otherwise the gifts don't matter. Blank options are left out when it starts. look sets its overlay at http://tokio-app.local:37891/${POLLS_PATH}/: anchor (top or bottom, where the cards stack from), size (percent, 50 to 200), font (one installed where the streaming app runs, empty for Archivo) and card_color, text_color and accent_color (#rrggbb or #rrggbbaa).`,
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
      "Runs the active profile's polls. activity is poll, the default. start runs the poll set up in the polls section, replacing one that runs; end ends it now and shows the result on the overlay for 20 seconds; cancel takes it off at once. Returns what runs: the poll's question, its votes (chat, both or paid) and tiktok (coins, chosen or gifts, see the polls section), its options with their counts (typed votes unless paid, plus payments at the rates the poll started with, maybe fractions), the seconds left (null without a time limit or once ended) and whether it ended, or poll null.",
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
