import { PollsSettings } from "@/common/schemas";
import {
  APP_EVENTS,
  APP_EVENTS_RESPONSE,
  CustomGift,
  PollsData,
} from "@/common/types";
import { Updater, useIpcListener, useIpcRequest } from "@/hooks";
import { useState } from "react";

// The last POLLS from main, with the performance.now() it came at, which
// the time left counts down from
export type PollsPush = { data: PollsData; at: number };

/** The polls main pushes, null until the first push. */
export function usePollsPush() {
  const [polls, setPolls] = useState<PollsPush | null>(null);

  useIpcRequest(APP_EVENTS.GET_POLLS);

  // A failed request keeps the last state shown
  useIpcListener(APP_EVENTS_RESPONSE.POLLS, (res) => {
    if (res?.success && res.data) {
      setPolls({ data: res.data, at: performance.now() });
    }
  });

  return polls;
}

/** A poll that runs now, not one that ended. */
export const pollRunning = (polls: PollsPush | null) =>
  !!polls?.data.state.poll && !polls.data.state.poll.ended;

/**
 * The ms the poll has left at `now` (a performance.now()), counted down
 * from the push. Null without a poll, a time limit, or once it ended.
 */
export function pollTimeLeft(polls: PollsPush, now: number) {
  const { poll } = polls.data.state;
  if (!poll || poll.ended || poll.remaining === null) return null;
  return Math.max(0, poll.remaining - Math.max(0, now - polls.at));
}

/** The time left as the overlay's clock shows it: "0:42", rounded up. */
export function pollClock(ms: number) {
  const seconds = Math.ceil(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

// What every tab gets: main's last push, the settings as edited, and the
// gift list, for gift votes and their pictures
export interface TabProps {
  polls: PollsPush;
  settings: PollsSettings;
  update: Updater<PollsSettings>;
  gifts: CustomGift[];
}
