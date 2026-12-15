import {
  GIVEAWAY_ACTIONS,
  GIVEAWAY_MAX_WINNERS,
  POLL_ACTIONS,
  PollsSettingsSchema,
  WHEEL_ACTIONS,
} from "@/common/schemas";
import {
  APP_EVENTS,
  APP_EVENTS_RESPONSE,
  FEEDBACK_CODES,
} from "@/common/types";
import { createStack, replyFailure } from "@/helper/events";
import { AppFailure, saveFailure } from "@/helper/feedback";
import { t } from "@/helper/i18n";
import type { GiveawayError, PollStartError } from "@/services/polls";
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

const GIVEAWAY_ERRORS = {
  keyword: "main.polls.noKeyword",
  entrants: "main.polls.noEntrants",
  left: "main.polls.nobodyLeft",
} as const satisfies Record<Exclude<GiveawayError, "unsaved">, string>;

const replyPolls = ({ pollsService }: AppHandlerVariables, e: ReplyEvent) =>
  e.reply(APP_EVENTS_RESPONSE.POLLS, {
    success: true,
    data: {
      settings: pollsService.settings(),
      state: pollsService.state(),
      winners: pollsService.winners(),
    },
  });

// A redraw's place, from 0
const PlaceSchema = z
  .number()
  .int()
  .min(0)
  .max(GIVEAWAY_MAX_WINNERS - 1);

events.push(
  APP_EVENTS.GET_POLLS,
  async (services, e) => {
    await services.pollsService.ready(services.storeManagerService);
    replyPolls(services, e);
  },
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
    // The page shows the defaults until the profile's load: saved, they'd
    // replace the profile's setup
    if (!(await pollsService.ready(store))) {
      replyPolls(services, e);
      throw saveFailure();
    }
    // Held before the write, as the timer's, so a Start or an MCP read
    // right after the page's save gets them. A switch waits for the write,
    // then its load wins.
    const before = pollsService.settings();
    pollsService.setSettings(settings);
    const held = pollsService.settings();
    const file = store.getActiveProfileFile();
    if (!(await store.updateProfileData({ polls: settings }, file))) {
      // Unless a newer save or a switch replaced them meanwhile
      if (pollsService.settings() === held) pollsService.setSettings(before);
      // The page takes back what main holds
      replyPolls(services, e);
      throw saveFailure();
    }
  },
  pollsOptions,
);

events.push(
  APP_EVENTS.GIVEAWAY_CONTROL,
  async ({ pollsService, storeManagerService }, _e, data) => {
    const action = z.enum(GIVEAWAY_ACTIONS).parse(data.action);
    await pollsService.ready(storeManagerService);
    let res;
    switch (action) {
      case "open":
        res = pollsService.openGiveaway();
        break;
      case "close":
        return pollsService.closeGiveaway();
      case "draw":
        res = await pollsService.drawGiveaway();
        break;
      case "redraw":
        res = await pollsService.redrawGiveaway(PlaceSchema.parse(data.winner));
        break;
      case "cancel":
        return pollsService.cancelGiveaway();
    }
    if (res.success) return;
    // The draw stands; only its winners list didn't save
    if (res.error === "unsaved") throw saveFailure();
    throw new AppFailure(
      FEEDBACK_CODES.GIVEAWAY_FAILED,
      t(GIVEAWAY_ERRORS[res.error]),
      { level: "warning" },
    );
  },
  {
    ...pollsOptions,
    failure: {
      code: FEEDBACK_CODES.POLLS_FAILED,
      message: "main.failure.giveaway",
    },
  },
);

events.push(
  APP_EVENTS.WHEEL_CONTROL,
  async ({ pollsService, storeManagerService }, _e, data) => {
    const action = z.enum(WHEEL_ACTIONS).parse(data.action);
    await pollsService.ready(storeManagerService);
    if (action === "show") pollsService.showWheel();
    else if (action === "spin") pollsService.spinWheel();
    else pollsService.hideWheel();
  },
  {
    ...pollsOptions,
    failure: {
      code: FEEDBACK_CODES.POLLS_FAILED,
      message: "main.failure.wheel",
    },
  },
);

events.push(
  APP_EVENTS.CLEAR_WINNERS,
  async ({ pollsService }) => {
    if (!(await pollsService.clearWinners())) throw saveFailure();
  },
  {
    ...pollsOptions,
    failure: {
      code: FEEDBACK_CODES.POLLS_FAILED,
      message: "main.failure.clearWinners",
    },
  },
);

events.push(
  APP_EVENTS.POLL_CONTROL,
  async ({ pollsService, storeManagerService }, _e, data) => {
    const action = z.enum(POLL_ACTIONS).parse(data.action);
    await pollsService.ready(storeManagerService);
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
