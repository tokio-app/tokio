import {
  APP_EVENTS,
  APP_EVENTS_RESPONSE,
  FEEDBACK_CODES,
} from "@/common/types";
import { createStack } from "@/helper/events";
import { AppFailure, reportPlace } from "@/helper/feedback";
import { t } from "@/helper/i18n";

const events = createStack("system");

events.push(
  APP_EVENTS.GET_LIVES,
  ({ historyService }, e) => {
    e.reply(APP_EVENTS_RESPONSE.LIVES, { data: historyService.getHistory() });
  },
  { notify: false },
);

events.push(
  APP_EVENTS.GET_LIVE,
  async ({ historyService }, e, { startedAt }) => {
    const live = await historyService.getLive(startedAt);
    if (!live) {
      throw new AppFailure(
        FEEDBACK_CODES.LIVE_LOAD_FAILED,
        t("main.lives.loadFailed"),
        { level: "warning" },
      );
    }
    // The page has no use for the minutes, half of a big LIVE
    const { minutes: _minutes, ...data } = live;
    e.reply(APP_EVENTS_RESPONSE.LIVE, { success: true, startedAt, data });
  },
  {
    failure: {
      code: FEEDBACK_CODES.LIVE_LOAD_FAILED,
      message: "main.failure.getLive",
    },
    // So the page ignores a late failure for another LIVE
    onError: (e, error, { startedAt }) =>
      e.reply(APP_EVENTS_RESPONSE.LIVE, { success: false, startedAt, error }),
  },
);

// The read of the page's dates and of its search, each stopped by the next
// one of its kind, whose reply replaces it
const reading: Partial<Record<"dates" | "search", AbortController>> = {};

// The page's totals and top gifters for the dates it filters by, and its
// gifter search. Dates get their totals first, which read at most the LIVEs
// they cut, then again with the gifters, which read every LIVE in them.
events.push(
  APP_EVENTS.GET_GIFTERS,
  async ({ historyService }, e, { from, to, query }) => {
    const kind = query ? "search" : "dates";
    reading[kind]?.abort();
    const { signal } = (reading[kind] = new AbortController());
    const totals = query
      ? undefined
      : await historyService.getTotals({ from, to });
    // Another profile loaded meanwhile, whose reply the page asks for
    if (totals === null) return;
    if (totals) {
      e.reply(APP_EVENTS_RESPONSE.GIFTERS, {
        success: true,
        from,
        to,
        totals,
      });
    }
    const lists = await historyService.getGifters({ from, to, query, signal });
    if (lists === null) return;
    e.reply(APP_EVENTS_RESPONSE.GIFTERS, {
      success: true,
      from,
      to,
      query,
      totals,
      data: lists.gifters,
      subGifters: lists.subGifters,
    });
  },
  {
    failure: {
      code: FEEDBACK_CODES.LIVE_LOAD_FAILED,
      message: "main.failure.getGifters",
    },
    // So the page ignores a late failure for other dates or another search
    onError: (e, error, { from, to, query }) =>
      e.reply(APP_EVENTS_RESPONSE.GIFTERS, {
        success: false,
        from,
        to,
        query,
        error,
      }),
  },
);

// Both reply what main holds, failures included: a LIVE deleted from memory
// stays deleted, and the next save tries again.
events.push(
  APP_EVENTS.DELETE_LIVE,
  async ({ historyService, notifier }, e, { startedAt }) => {
    const saved = await historyService.deleteLive(startedAt);
    e.reply(APP_EVENTS_RESPONSE.LIVES, { data: historyService.getHistory() });
    if (!saved) {
      throw new AppFailure(
        FEEDBACK_CODES.HISTORY_SAVE_FAILED,
        t("main.lives.saveFailed", reportPlace()),
        { logged: true },
      );
    }
    notifier.success(
      "system",
      FEEDBACK_CODES.LIVE_DELETED,
      t("main.lives.deleted"),
    );
  },
  {
    failure: {
      code: FEEDBACK_CODES.HISTORY_SAVE_FAILED,
      message: "main.failure.deleteLive",
    },
  },
);

events.push(
  APP_EVENTS.CLEAR_LIVES,
  async ({ historyService, notifier }, e) => {
    const cleared = await historyService.clear();
    e.reply(APP_EVENTS_RESPONSE.LIVES, { data: historyService.getHistory() });
    if (!cleared) {
      throw new AppFailure(
        FEEDBACK_CODES.HISTORY_CLEAR_FAILED,
        t("main.lives.clearFailed"),
        { logged: true },
      );
    }
    notifier.success(
      "system",
      FEEDBACK_CODES.HISTORY_CLEARED,
      t("main.lives.cleared"),
    );
  },
  {
    failure: {
      code: FEEDBACK_CODES.HISTORY_CLEAR_FAILED,
      message: "main.failure.clearLives",
    },
  },
);

export default events;
