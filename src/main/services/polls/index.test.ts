import { PollsSettingsSchema } from "@/common/schemas";
import type { ChatEvent, GiftEvent, UserData } from "@/common/types";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { z } from "zod";
import { POLL_RESULT_MS, PollsService } from ".";

type PollInput = NonNullable<z.input<typeof PollsSettingsSchema>["poll"]>;

const viewer = (handle: string, extra: Partial<UserData> = {}): UserData => ({
  username: handle,
  handle,
  profilePictures: [],
  ...extra,
});

const chat = (user: UserData, content: string): ChatEvent => ({
  user,
  comment: { content, emotes: [], lang: "en" },
});

const gift = (
  user: UserData,
  id: number,
  comboCount: number,
  repeatEnd = false,
  coins = 5,
): GiftEvent => ({
  user,
  gift: {
    id: String(id),
    name: "Gift",
    coins,
    repeatEnd,
    type: 1,
    comboCount,
    image: "gift.png",
  },
});

const setup = (poll: PollInput = {}) => {
  const polls = new PollsService();
  const changes = vi.fn();
  polls.onChange(changes);
  polls.load(
    PollsSettingsSchema.parse({
      poll: {
        question: " Which game? ",
        options: [{ text: " Minecraft " }, { text: "Roblox" }],
        seconds: 0,
        ...poll,
      },
    }),
  );
  changes.mockClear();
  return { polls, changes };
};

const counts = (polls: PollsService) =>
  polls.state().poll?.options.map((option) => option.count);

describe("PollsService", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("starts the saved setup, trimmed and without blank options", () => {
    const { polls, changes } = setup({
      options: [{ text: " Minecraft " }, { text: "  " }, { text: "Roblox" }],
    });

    expect(polls.startPoll()).toEqual({ success: true });

    expect(polls.state()).toEqual({
      poll: {
        id: expect.any(String),
        question: "Which game?",
        votes: "chat",
        options: [
          { text: "Minecraft", gift: null, count: 0 },
          { text: "Roblox", gift: null, count: 0 },
        ],
        remaining: null,
        ended: false,
      },
    });
    expect(changes).toHaveBeenCalledOnce();
  });

  it("refuses fewer than two options with text", () => {
    const { polls, changes } = setup({
      options: [{ text: "Minecraft" }, { text: " " }],
    });

    expect(polls.startPoll()).toEqual({ success: false, error: "options" });
    expect(polls.state()).toEqual({ poll: null });
    expect(changes).not.toHaveBeenCalled();
  });

  it.each([
    ["gift", [5655, null]],
    ["gifts", [5655, 5655]],
  ])("refuses gift votes without a gift each: %s", (error, gifts) => {
    const { polls } = setup({
      votes: "gift",
      options: gifts.map((id, at) => ({ text: `Option ${at}`, gift: id })),
    });

    expect(polls.startPoll()).toEqual({ success: false, error });
  });

  it("takes a chat vote per viewer, their last one, from any platform", () => {
    const { polls, changes } = setup({
      options: [{ text: "A" }, { text: "B" }, { text: "C" }],
    });
    polls.startPoll();
    changes.mockClear();

    polls.chat(chat(viewer("ana"), " 1 "));
    polls.chat(chat(viewer("ana"), "3"));
    polls.chat(chat(viewer("bo"), "3"));
    // The same handle on another platform is someone else
    polls.chat(chat(viewer("bo", { platform: "kick" }), "2"));
    // An id wins over the handle
    polls.chat(chat(viewer("cy", { userId: "twitch:1" }), "2"));
    polls.chat(chat(viewer("cy2", { userId: "twitch:1" }), "1"));

    expect(counts(polls)).toEqual([1, 1, 2]);
    expect(changes).toHaveBeenCalledTimes(6);
  });

  it("ignores messages that aren't only an option's number", () => {
    const { polls, changes } = setup();
    polls.startPoll();
    changes.mockClear();

    for (const text of ["0", "3", "1 please", "#1", "-1", "1.5", ""]) {
      polls.chat(chat(viewer("ana"), text));
    }
    // The same vote again changes nothing
    polls.chat(chat(viewer("ana"), "1"));
    polls.chat(chat(viewer("ana"), "1"));

    expect(counts(polls)).toEqual([1, 0]);
    expect(changes).toHaveBeenCalledOnce();
  });

  it("takes no votes before it starts or after it ends", () => {
    const { polls } = setup();
    polls.chat(chat(viewer("ana"), "1"));
    polls.startPoll();
    polls.endPoll();

    polls.chat(chat(viewer("bo"), "2"));

    expect(counts(polls)).toEqual([0, 0]);
  });

  it("adds an option's gift's coins, each gift of a streak once", () => {
    const { polls } = setup({
      votes: "gift",
      options: [
        { text: "A", gift: 1 },
        { text: "B", gift: 2 },
      ],
    });
    const ana = viewer("ana");
    // A streak begun before the start counts only what comes after
    polls.gift(gift(ana, 1, 2));
    polls.startPoll();

    polls.gift(gift(ana, 1, 3));
    polls.gift(gift(ana, 1, 3, true));
    polls.gift(gift(viewer("bo"), 2, 1, true, 100));
    // Not an option's gift
    polls.gift(gift(ana, 9, 1, true));
    // Chat doesn't vote
    polls.chat(chat(ana, "1"));

    expect(counts(polls)).toEqual([5, 100]);
  });

  it("takes nothing from YouTube's gifts, which have no coins", () => {
    const { polls } = setup({
      votes: "gift",
      options: [
        { text: "A", gift: 1 },
        { text: "B", gift: 2 },
      ],
    });
    polls.startPoll();

    polls.gift(gift(viewer("ana", { platform: "youtube" }), 1, 1, true));

    expect(counts(polls)).toEqual([0, 0]);
  });

  it("ends on its own after its seconds, and counts them down", () => {
    const { polls, changes } = setup({ seconds: 30 });
    polls.startPoll();

    vi.advanceTimersByTime(10_000);
    expect(polls.state().poll?.remaining).toBe(20_000);

    changes.mockClear();
    vi.advanceTimersByTime(20_000);
    expect(polls.state().poll).toMatchObject({ ended: true, remaining: null });
    expect(changes).toHaveBeenCalledOnce();
  });

  it("keeps an ended poll's result 20 s, then clears it", () => {
    const { polls, changes } = setup({ seconds: 30 });
    polls.startPoll();
    polls.chat(chat(viewer("ana"), "2"));

    polls.endPoll();
    // Its time limit doesn't fire again
    vi.advanceTimersByTime(POLL_RESULT_MS - 1);
    expect(polls.state().poll).toMatchObject({ ended: true });
    expect(counts(polls)).toEqual([0, 1]);

    changes.mockClear();
    vi.advanceTimersByTime(1);
    expect(polls.state()).toEqual({ poll: null });
    expect(changes).toHaveBeenCalledOnce();
  });

  it("cancels at once", () => {
    const { polls, changes } = setup({ seconds: 30 });
    polls.startPoll();
    changes.mockClear();

    polls.cancelPoll();

    expect(polls.state()).toEqual({ poll: null });
    expect(changes).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(60_000);
    expect(changes).toHaveBeenCalledOnce();
  });

  it("replaces a poll that runs with a new one", () => {
    const { polls } = setup({ seconds: 30 });
    polls.startPoll();
    const first = polls.state().poll?.id;
    polls.chat(chat(viewer("ana"), "1"));

    polls.startPoll();

    expect(polls.state().poll?.id).not.toBe(first);
    expect(counts(polls)).toEqual([0, 0]);
    expect(polls.state().poll?.remaining).toBe(30_000);
  });

  it("cancels the poll when another profile loads", () => {
    const { polls, changes } = setup({ seconds: 30 });
    polls.startPoll();
    changes.mockClear();
    const other = PollsSettingsSchema.parse({ look: { size: 150 } });

    polls.load(other);

    expect(polls.state()).toEqual({ poll: null });
    expect(polls.settings()).toBe(other);
    expect(changes).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(60_000);
    expect(changes).toHaveBeenCalledOnce();
  });

  it("keeps a running poll's setup when the settings change", () => {
    const { polls, changes } = setup();
    polls.startPoll();
    changes.mockClear();

    polls.setSettings(
      PollsSettingsSchema.parse({
        poll: { options: [{ text: "X" }, { text: "Y" }] },
      }),
    );

    expect(polls.state().poll?.options.map((o) => o.text)).toEqual([
      "Minecraft",
      "Roblox",
    ]);
    expect(polls.settings().poll.options[0].text).toBe("X");
    expect(changes).toHaveBeenCalledOnce();
  });
});
