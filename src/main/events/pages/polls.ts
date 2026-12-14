import { POLL_ACTIONS, PollsSettingsSchema } from "@/common/schemas";
import {
  APP_EVENTS,
  APP_EVENTS_RESPONSE,
  FEEDBACK_CODES,
} from "@/common/types";
import { createStack, replyFailure } from "@/helper/events";
import { AppFailure, saveFailure } from "@/helper/feedback";
import { t } from "@/helper/i18n";
import type { PollStartError } from "@/services/polls";
import type { AppHandlerVariables, ReplyEvent } from "@/types";
import { z } from "zod";

const events = createStack("system");

// Polls and giveaways' requests are answered by its POLLS push (see
// registerPolls in init.ts). No success notices: the settings autosave, and
// the page shows what runs.
const pollsOptions = {
  failure: {
    code: FEEDBACK_CODES.POLLS_FAILED,
    message: "main.failure.polls",
  },
  onError: replyFailure(APP_EVENTS_RESPONSE.POLLS),
} as const;

const START_ERRORS = {
  options: "main.polls.fewOptions",
  gift: "main.polls.noGift",
  gifts: "main.polls.sameGift",
  chosen: "main.polls.noChosen",
} as const satisfies Record<PollStartError, string>;

const replyPolls = ({ pollsService }: AppHandlerVariables, e: ReplyEvent) =>
  e.reply(APP_EVENTS_RESPONSE.POLLS, {
    success: true,
    data: {
      settings: pollsService.settings(),
      state: pollsService.state(),
      winners: [],
    },
  });

events.push(
  APP_EVENTS.GET_POLLS,
  async (services, e) => replyPolls(services, e),
  {
    ...pollsOptions,
    failure: {
      code: FEEDBACK_CODES.POLLS_FAILED,
      message: "main.failure.getPolls",
    },
  },
);

events.push(
  APP_EVENTS.SET_POLLS_SETTINGS,
  async (services, e, data) => {
    const { storeManagerService: store, pollsService } = services;
    const settings = PollsSettingsSchema.parse(data.settings);
    // Taken before the write, so a switch meanwhile can't get these settings
    const file = store.getActiveProfileFile();
    if (!(await store.updateProfileData({ polls: settings }, file))) {
      // The page takes back what main holds
      replyPolls(services, e);
      throw saveFailure();
    }
    if (file === store.getActiveProfileFile()) {
      pollsService.setSettings(settings);
    }
  },
  pollsOptions,
);

// Placeholders until the giveaway and the wheel land in PollsService
for (const event of [
  APP_EVENTS.GIVEAWAY_CONTROL,
  APP_EVENTS.WHEEL_CONTROL,
  APP_EVENTS.CLEAR_WINNERS,
] as const) {
  events.push(event, async () => {}, pollsOptions);
}

events.push(
  APP_EVENTS.POLL_CONTROL,
  async ({ pollsService, storeManagerService }, _e, data) => {
    const action = z.enum(POLL_ACTIONS).parse(data.action);
    if (action === "end") return pollsService.endPoll();
    if (action === "cancel") return pollsService.cancelPoll();
    // Gifts per option need checking only on a profile with TikTok
    const profile = await storeManagerService.getProfileData();
    const res = pollsService.startPoll(profile?.platforms ?? ["tiktok"]);
    if (!res.success) {
      throw new AppFailure(
        FEEDBACK_CODES.POLL_START_FAILED,
        t(START_ERRORS[res.error ?? "options"]),
        { level: "warning" },
      );
    }
  },
  pollsOptions,
);

export default events;
