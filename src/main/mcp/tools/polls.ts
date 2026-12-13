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
      options: poll.options.map((option, at) => ({
        number: at + 1,
        text: option.text,
        gift: option.gift,
        // Viewers who typed its number, unless only sending counts, plus
        // what viewers sent for it, about a cent a vote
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
      const saved = new Set(
        handler.pollsService.settings().poll.options.map((o) => o.gift),
      );
      const changed = guardProfile(handler);
      const known = await giftIds(handler);
      const unknown = values.poll.options
        .map((option) => option.gift)
        .filter(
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
    notes: `The active profile's polls and giveaways (Tools → Polls and giveaways). poll is the Poll tab's setup, which the polls tool's start runs: question, 2 to 6 options (each text, and gift: a TikTok gift id from list gifts, or null), votes (chat: viewers on any platform type an option's number, one vote each, their last counts; both: that, plus what viewers send adds votes; paid: only what viewers send counts, and typing a number only picks where it goes). What viewers send is about a cent a vote: a TikTok coin, a Twitch Bit or a Kick each 1 vote, a Super Chat dollar 100. Bits, Kicks and Super Chats vote for the first option number in their message, else the option the viewer last typed; a TikTok gift votes for the option whose gift it is, else the one the viewer last typed; with neither it votes for nothing. An option's gift is optional, but two options can't share one and seconds it runs on its own (0 until it's ended). Blank options are left out when it starts. look sets its overlay at http://tokio-app.local:37891/${POLLS_PATH}/: anchor (top or bottom, where the cards stack from), size (percent, 50 to 200), font (one installed where the streaming app runs, empty for Archivo) and card_color, text_color and accent_color (#rrggbb or #rrggbbaa).`,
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
      "Runs the active profile's polls. activity is poll, the default. start runs the poll set up in the polls section, replacing one that runs; end ends it now and shows the result on the overlay for 20 seconds; cancel takes it off at once. Returns what runs: the poll's question, its votes (chat, both or paid, see the polls section), its options with their counts (typed votes unless paid, plus what viewers sent at about a cent a vote), the seconds left (null without a time limit or once ended) and whether it ended, or poll null.",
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
