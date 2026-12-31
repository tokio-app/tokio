import { PollsSettings } from "@/common/schemas";
import {
  APP_EVENTS,
  APP_EVENTS_RESPONSE,
  CustomGift,
  PollsData,
  PollsState,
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

/** A giveaway taking entries, closed or drawing, not one drawn. */
export const giveawayRunning = (polls: PollsPush | null) =>
  !!polls?.data.state.giveaway && polls.data.state.giveaway.phase !== "drawn";

/** The wheel on stream. */
export const wheelShown = (polls: PollsPush | null) =>
  !!polls?.data.state.wheel;

// The ms of `remaining` left at `now`, counted down from the push
const countdown = (polls: PollsPush, remaining: number | null, now: number) =>
  remaining === null
    ? null
    : Math.max(0, remaining - Math.max(0, now - polls.at));

/**
 * The ms the poll has left at `now` (a performance.now()), counted down
 * from the push. Null without a poll, a time limit, or once it ended.
 */
export function pollTimeLeft(polls: PollsPush, now: number) {
  const { poll } = polls.data.state;
  return poll && !poll.ended ? countdown(polls, poll.remaining, now) : null;
}

/** The ms of entries the giveaway has left, null unless open with a time. */
export function giveawayTimeLeft(polls: PollsPush, now: number) {
  const { giveaway } = polls.data.state;
  return giveaway?.phase === "open"
    ? countdown(polls, giveaway.remaining, now)
    : null;
}

/**
 * What runs as it is at `now`: main says how far it was only when it changes.
 */
export function stateAt(polls: PollsPush, now: number): PollsState {
  const { poll, giveaway, wheel, results } = polls.data.state;
  const since = Math.max(0, now - polls.at);
  const spin = wheel?.spin;
  return {
    poll: poll && { ...poll, remaining: pollTimeLeft(polls, now) },
    giveaway: giveaway && {
      ...giveaway,
      remaining: giveawayTimeLeft(polls, now),
      elapsed: giveaway.elapsed + since,
    },
    wheel: wheel && {
      ...wheel,
      spin: spin ? { ...spin, elapsed: spin.elapsed + since } : null,
    },
    results,
  };
}

// The cards a tab's preview shows
export type PollsCard = "poll" | "giveaway" | "wheel";

// What every tab gets: main's last push, the settings as edited, and the
// gift list, for gift votes and their pictures
export interface TabProps {
  polls: PollsPush;
  settings: PollsSettings;
  update: Updater<PollsSettings>;
  gifts: CustomGift[];
}
