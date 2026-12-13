import { PollsSettingsSchema } from "@/common/schemas";
import type {
  ChatEvent,
  CheerEvent,
  GiftEvent,
  KicksEvent,
  Platform,
  SuperChatEvent,
  UserData,
} from "@/common/types";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { z } from "zod";
import { POLL_RESULT_MS, PollsService } from ".";

type PollInput = NonNullable<z.input<typeof PollsSettingsSchema>["poll"]>;

const ALL: Platform[] = ["tiktok", "twitch", "youtube", "kick"];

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

    expect(polls.startPoll(ALL)).toEqual({ success: true });

    expect(polls.state()).toEqual({
      poll: {
        id: expect.any(String),
        question: "Which game?",
        votes: "chat",
        tiktok: "coins",
        tiktokGift: null,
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

    expect(polls.startPoll(ALL)).toEqual({ success: false, error: "options" });
    expect(polls.state()).toEqual({ poll: null });
    expect(changes).not.toHaveBeenCalled();
  });

  it.each([
    ["both", [5655, null], "gift"],
    ["paid", [5655, 5655], "gifts"],
    // A blank option needs none
    ["paid", [5655, 5827, null], undefined],
  ] as const)(
    "with TikTok on a gift per option, %s votes with gifts %j: %s",
    (votes, gifts, error) => {
      const { polls } = setup({
        votes,
        payments: { tiktok: "gifts" },
        options: gifts.map((gift, at) => ({
          text: at < 2 ? `${at}` : "",
          gift,
        })),
      });

      expect(polls.startPoll(ALL)).toEqual(
        error ? { success: false, error } : { success: true },
      );
    },
  );

  it.each<[string, PollInput, Platform[]]>([
    ["chat votes", { votes: "chat", payments: { tiktok: "gifts" } }, ALL],
    ["TikTok on coins", { votes: "paid" }, ALL],
    ["no TikTok", { votes: "paid", payments: { tiktok: "gifts" } }, ["kick"]],
  ])(
    "starts without gifts, or with one shared, with %s",
    (_, poll, platforms) => {
      for (const gifts of [
        [null, null],
        [5655, 5655],
      ]) {
        const { polls } = setup({
          ...poll,
          options: gifts.map((gift, at) => ({ text: `${at}`, gift })),
        });

        expect(polls.startPoll(platforms)).toEqual({ success: true });
      }
    },
  );

  it("takes a chat vote per viewer, their last one, from any platform", () => {
    const { polls, changes } = setup({
      options: [{ text: "A" }, { text: "B" }, { text: "C" }],
    });
    polls.startPoll(ALL);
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
    polls.startPoll(ALL);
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
    polls.startPoll(ALL);
    polls.endPoll();

    polls.chat(chat(viewer("bo"), "2"));

    expect(counts(polls)).toEqual([0, 0]);
  });

  it("adds any gift's coins at the coin rate to the typed option, with coins", () => {
    const { polls } = setup({
      votes: "paid",
      payments: { tiktok: "coins", coin: { every: 2, votes: 1 } },
      // An option's own gift doesn't pick it
      options: [
        { text: "A", gift: 1 },
        { text: "B", gift: 2 },
      ],
    });
    const ana = viewer("ana");
    // A streak begun before the start counts only what comes after
    polls.gift(gift(ana, 1, 2));
    polls.startPoll(ALL);
    polls.chat(chat(ana, "2"));

    polls.gift(gift(ana, 1, 3));
    polls.gift(gift(ana, 1, 3, true));
    polls.gift(gift(ana, 9, 1, true, 3));
    // bo typed nothing
    polls.gift(gift(viewer("bo"), 2, 1, true, 100));

    expect(counts(polls)).toEqual([0, 4]);
  });

  it("counts only the options' own gifts, by their coins, with a gift per option", () => {
    const { polls } = setup({
      votes: "paid",
      payments: {
        tiktok: "gifts",
        gift_counts: "coin",
        coin: { every: 1, votes: 2 },
      },
      options: [
        { text: "A", gift: 1 },
        { text: "B", gift: 2 },
      ],
    });
    const ana = viewer("ana");
    polls.gift(gift(ana, 1, 2));
    polls.startPoll(ALL);
    polls.chat(chat(ana, "2"));

    // Its own option, whatever ana typed, each gift of a streak once
    polls.gift(gift(ana, 1, 3));
    polls.gift(gift(ana, 1, 3, true));
    polls.gift(gift(viewer("bo"), 2, 1, true, 100));
    // Another gift counts nothing, even from a viewer who typed
    polls.gift(gift(ana, 9, 1, true, 50));

    expect(counts(polls)).toEqual([10, 200]);
  });

  it("refuses a specific gift that isn't picked, on a profile with TikTok", () => {
    const { polls } = setup({ votes: "paid", payments: { tiktok: "gift" } });

    expect(polls.startPoll(ALL)).toEqual({ success: false, error: "oneGift" });
    expect(polls.startPoll(["kick"])).toEqual({ success: true });
  });

  it("counts only the specific gift, by its coins, for the option the viewer typed", () => {
    const { polls } = setup({
      votes: "paid",
      payments: {
        tiktok: "gift",
        gift_id: 7,
        gift_counts: "coin",
        coin: { every: 1, votes: 2 },
      },
    });
    polls.startPoll(ALL);
    const ana = viewer("ana");
    polls.chat(chat(ana, "2"));

    polls.gift(gift(ana, 7, 3, true));
    // Another gift counts nothing, nor the gift from a viewer who typed none
    polls.gift(gift(ana, 9, 1, true, 50));
    polls.gift(gift(viewer("bo"), 7, 1, true));

    expect(counts(polls)).toEqual([0, 30]);
    expect(polls.state().poll).toMatchObject({ tiktok: "gift", tiktokGift: 7 });
  });

  it("counts the specific gift at the gift rate", () => {
    const { polls } = setup({
      votes: "both",
      payments: {
        tiktok: "gift",
        gift_id: 7,
        gift_counts: "gift",
        gift: { every: 1, votes: 10 },
      },
    });
    polls.startPoll(ALL);
    const ana = viewer("ana");
    polls.chat(chat(ana, "1"));

    polls.gift(gift(ana, 7, 2, true, 100));

    expect(counts(polls)).toEqual([21, 0]);
  });

  it("counts an option's own gifts at the gift rate", () => {
    const { polls } = setup({
      votes: "both",
      payments: {
        tiktok: "gifts",
        gift_counts: "gift",
        gift: { every: 2, votes: 5 },
      },
      options: [
        { text: "A", gift: 1 },
        { text: "B", gift: 2 },
      ],
    });
    polls.startPoll(ALL);
    const ana = viewer("ana");
    polls.chat(chat(ana, "1"));

    polls.gift(gift(ana, 2, 3, true, 100));
    polls.gift(gift(ana, 9, 1, true, 100));

    expect(counts(polls)).toEqual([1, 7.5]);
  });

  it("takes nothing from YouTube's gifts, which have no coins", () => {
    const { polls } = setup({ votes: "paid" });
    polls.startPoll(ALL);
    const ana = viewer("ana", { platform: "youtube" });
    polls.chat(chat(ana, "1"));

    polls.gift(gift(ana, 1, 1, true));

    expect(counts(polls)).toEqual([0, 0]);
  });

  it("adds what viewers send to their free votes with both", () => {
    const { polls, changes } = setup({
      votes: "both",
      options: [{ text: "A" }, { text: "B", gift: 2 }, { text: "C" }],
    });
    polls.startPoll(ALL);
    changes.mockClear();
    const ana = viewer("ana");

    polls.chat(chat(ana, "1"));
    polls.chat(chat(viewer("bo"), "3"));
    // With coins, every gift goes to the option ana typed
    polls.gift(gift(ana, 9, 1, true, 10));
    polls.gift(gift(ana, 2, 1, true, 7));

    expect(counts(polls)).toEqual([18, 0, 1]);
    expect(changes).toHaveBeenCalledTimes(4);
  });

  it("counts only what viewers send with paid, routed by what they typed", () => {
    const { polls, changes } = setup({ votes: "paid" });
    polls.startPoll(ALL);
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
    polls.startPoll(ALL);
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
      polls.startPoll(ALL);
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

  it("counts each platform at its own rate, in fractions", () => {
    const { polls } = setup({
      votes: "paid",
      payments: {
        coin: { every: 10, votes: 1 },
        // "100 Bits will be 1 vote"
        bit: { every: 100, votes: 1 },
        kick: { every: 1, votes: 2 },
        dollar: { every: 1, votes: 10 },
      },
      options: [{ text: "A" }, { text: "B" }, { text: "C" }, { text: "D" }],
    });
    polls.startPoll(ALL);
    const ana = viewer("ana");
    polls.chat(chat(ana, "1"));

    polls.gift(gift(ana, 9, 1, true, 5));
    polls.cheer(cheer(ana, 250, "2"));
    polls.kicks(kicks(ana, 3, "3"));
    polls.superchat(superchat(ana, 1.25, "4"));

    expect(counts(polls)).toEqual([0.5, 2.5, 6, 12.5]);
  });

  it("takes nothing from a payment that adds no votes", () => {
    const { polls, changes } = setup({
      votes: "paid",
      payments: { bit: { every: 1, votes: 0 } },
    });
    polls.startPoll(ALL);
    changes.mockClear();
    const ana = viewer("ana");

    polls.cheer(cheer(ana, 100, "1"));
    polls.kicks(kicks(ana, -5, "1"));
    polls.gift(gift(ana, 9, 1, true, Number.NaN));
    for (const usd of [null, undefined, 0, -1, Number.NaN]) {
      polls.superchat(superchat(ana, usd, "1"));
    }
    expect(changes).not.toHaveBeenCalled();

    polls.superchat(superchat(ana, 0.004, "2"));
    expect(counts(polls)).toEqual([0, 0.4]);
  });

  it("keeps the payments it started with when the settings change", () => {
    const { polls } = setup({ votes: "paid" });
    polls.startPoll(ALL);
    const ana = viewer("ana");
    polls.chat(chat(ana, "1"));

    polls.setSettings(
      PollsSettingsSchema.parse({
        poll: {
          votes: "paid",
          payments: {
            tiktok: "gifts",
            coin: { every: 1, votes: 9 },
            bit: { every: 1, votes: 9 },
          },
        },
      }),
    );
    polls.cheer(cheer(ana, 2, "1"));
    polls.gift(gift(ana, 9, 1, true, 3));

    expect(counts(polls)).toEqual([5, 0]);
    expect(polls.state().poll?.tiktok).toBe("coins");
  });

  it("takes nothing sent before it starts or after it ends", () => {
    const { polls } = setup({ votes: "both" });
    const ana = viewer("ana");
    polls.cheer(cheer(ana, 100, "1"));
    polls.startPoll(ALL);
    polls.endPoll();

    polls.cheer(cheer(ana, 100, "1"));
    polls.kicks(kicks(ana, 100, "2"));

    expect(counts(polls)).toEqual([0, 0]);
  });

  it("ends on its own after its seconds, and counts them down", () => {
    const { polls, changes } = setup({ seconds: 30 });
    polls.startPoll(ALL);

    vi.advanceTimersByTime(10_000);
    expect(polls.state().poll?.remaining).toBe(20_000);

    changes.mockClear();
    vi.advanceTimersByTime(20_000);
    expect(polls.state().poll).toMatchObject({ ended: true, remaining: null });
    expect(changes).toHaveBeenCalledOnce();
  });

  it("keeps an ended poll's result 20 s, then clears it", () => {
    const { polls, changes } = setup({ seconds: 30 });
    polls.startPoll(ALL);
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
    polls.startPoll(ALL);
    changes.mockClear();

    polls.cancelPoll();

    expect(polls.state()).toEqual({ poll: null });
    expect(changes).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(60_000);
    expect(changes).toHaveBeenCalledOnce();
  });

  it("replaces a poll that runs with a new one", () => {
    const { polls } = setup({ seconds: 30 });
    polls.startPoll(ALL);
    const first = polls.state().poll?.id;
    polls.chat(chat(viewer("ana"), "1"));

    polls.startPoll(ALL);

    expect(polls.state().poll?.id).not.toBe(first);
    expect(counts(polls)).toEqual([0, 0]);
    expect(polls.state().poll?.remaining).toBe(30_000);
  });

  it("cancels the poll when another profile loads", () => {
    const { polls, changes } = setup({ seconds: 30 });
    polls.startPoll(ALL);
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
    polls.startPoll(ALL);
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
