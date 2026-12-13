import { PollsSettingsSchema } from "@/common/schemas";
import type {
  ChatEvent,
  CheerEvent,
  GiftEvent,
  KicksEvent,
  SuperChatEvent,
  UserData,
} from "@/common/types";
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

const cheer = (user: UserData, bits: number, message = ""): CheerEvent => ({
  user: { ...user, platform: "twitch" },
  bits,
  message,
});

const kicks = (user: UserData, kicks: number, message = ""): KicksEvent => ({
  user: { ...user, platform: "kick" },
  kicks,
  message,
});

const superchat = (
  user: UserData,
  usd: number | null | undefined,
  message = "",
): SuperChatEvent => ({
  user: { ...user, platform: "youtube" },
  amount: "$1.00",
  message,
  sticker: "",
  usd,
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

  it.each(["both", "paid"] as const)(
    "refuses two options with the same gift while sending counts: %s",
    (votes) => {
      const { polls } = setup({
        votes,
        options: [
          { text: "A", gift: 5655 },
          { text: "B", gift: 5655 },
        ],
      });

      expect(polls.startPoll()).toEqual({ success: false, error: "gifts" });
    },
  );

  it.each([
    ["chat", [5655, 5655]],
    ["both", [5655, null, null]],
    ["paid", [null, null]],
  ] as const)("starts %s votes with gifts %j", (votes, gifts) => {
    const { polls } = setup({
      votes,
      options: gifts.map((id, at) => ({ text: `Option ${at}`, gift: id })),
    });

    expect(polls.startPoll()).toEqual({ success: true });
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
      votes: "paid",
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
    // Not an option's gift, from a viewer who typed nothing
    polls.gift(gift(ana, 9, 1, true));

    expect(counts(polls)).toEqual([5, 100]);
  });

  it("takes nothing from YouTube's gifts, which have no coins", () => {
    const { polls } = setup({
      votes: "paid",
      options: [
        { text: "A", gift: 1 },
        { text: "B", gift: 2 },
      ],
    });
    polls.startPoll();

    polls.gift(gift(viewer("ana", { platform: "youtube" }), 1, 1, true));

    expect(counts(polls)).toEqual([0, 0]);
  });

  it("adds what viewers send to their free votes with both", () => {
    const { polls, changes } = setup({
      votes: "both",
      options: [{ text: "A" }, { text: "B", gift: 2 }, { text: "C" }],
    });
    polls.startPoll();
    changes.mockClear();
    const ana = viewer("ana");

    polls.chat(chat(ana, "1"));
    polls.chat(chat(viewer("bo"), "3"));
    // Another gift goes to the option ana typed, an option's own to it
    polls.gift(gift(ana, 9, 1, true, 10));
    polls.gift(gift(ana, 2, 1, true, 7));

    expect(counts(polls)).toEqual([11, 7, 1]);
    expect(changes).toHaveBeenCalledTimes(4);
  });

  it("counts only what viewers send with paid, routed by what they typed", () => {
    const { polls, changes } = setup({ votes: "paid" });
    polls.startPoll();
    changes.mockClear();
    const ana = viewer("ana");

    polls.chat(chat(ana, "2"));
    polls.chat(chat(viewer("bo"), "1"));
    // A typed vote alone changes nothing on the board
    expect(counts(polls)).toEqual([0, 0]);
    expect(changes).not.toHaveBeenCalled();

    polls.gift(gift(ana, 9, 1, true, 3));
    // Typing again moves what comes next, not what was sent
    polls.chat(chat(ana, "1"));
    polls.gift(gift(ana, 9, 1, true, 4));

    expect(counts(polls)).toEqual([4, 3]);
    expect(changes).toHaveBeenCalledTimes(2);
  });

  it("takes nothing sent with chat votes", () => {
    const { polls } = setup({
      options: [{ text: "A", gift: 1 }, { text: "B" }],
    });
    polls.startPoll();
    const ana = viewer("ana");
    polls.chat(chat(ana, "2"));

    polls.gift(gift(ana, 1, 1, true, 100));
    polls.cheer(cheer(ana, 100, "1"));
    polls.kicks(kicks(ana, 100, "1"));
    polls.superchat(superchat(ana, 5, "1"));

    expect(counts(polls)).toEqual([0, 1]);
  });

  type Send = (polls: PollsService, user: UserData, message: string) => void;
  it.each<[string, "twitch" | "kick" | "youtube", Send]>([
    ["a cheer's Bits", "twitch", (p, u, m) => p.cheer(cheer(u, 250, m))],
    ["Kick's Kicks", "kick", (p, u, m) => p.kicks(kicks(u, 250, m))],
    [
      "a Super Chat's dollars",
      "youtube",
      (p, u, m) => p.superchat(superchat(u, 2.5, m)),
    ],
  ])(
    "counts %s, 250 votes, for the number in its message",
    (_, platform, send) => {
      const { polls } = setup({
        votes: "paid",
        options: [{ text: "A" }, { text: "B" }, { text: "C" }],
      });
      polls.startPoll();
      const ana = viewer("ana");
      polls.chat(chat({ ...ana, platform }, "1"));

      // The first number naming an option wins over what ana typed
      send(polls, ana, "$1.50 for 7 or 3, then 2");
      // Without one, what ana typed
      send(polls, ana, "go go");
      // bo typed nothing: it votes for nothing
      send(polls, viewer("bo"), "no number");

      expect(counts(polls)).toEqual([250, 0, 250]);
    },
  );

  it("takes nothing from a Super Chat without its dollars", () => {
    const { polls } = setup({ votes: "paid" });
    polls.startPoll();
    const ana = viewer("ana");

    for (const usd of [null, undefined, 0, -1, 0.004, Number.NaN]) {
      polls.superchat(superchat(ana, usd, "1"));
    }
    polls.superchat(superchat(ana, 0.999, "2"));

    expect(counts(polls)).toEqual([0, 100]);
  });

  it("takes nothing sent before it starts or after it ends", () => {
    const { polls } = setup({ votes: "both" });
    const ana = viewer("ana");
    polls.cheer(cheer(ana, 100, "1"));
    polls.startPoll();
    polls.endPoll();

    polls.cheer(cheer(ana, 100, "1"));
    polls.kicks(kicks(ana, 100, "2"));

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
