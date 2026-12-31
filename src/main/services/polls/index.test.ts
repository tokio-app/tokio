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
import { PollsService } from ".";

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
      twitch: { mode: "both" },
    });

    expect(polls.startPoll(ALL)).toEqual({ success: true });

    expect(polls.state()).toEqual({
      poll: {
        id: expect.any(String),
        question: "Which game?",
        modes: {
          tiktok: "chat",
          twitch: "both",
          youtube: "chat",
          kick: "chat",
        },
        help: null,
        tiktok: "coins",
        tiktokGifts: [],
        options: [
          { text: "Minecraft", gifts: [], color: null, count: 0 },
          { text: "Roblox", gifts: [], color: null, count: 0 },
        ],
        sort: false,
        remaining: null,
        ended: false,
      },
      giveaway: null,
      wheel: null,
      results: [],
    });
    expect(changes).toHaveBeenCalledOnce();
  });

  it("shows the instructions it was set up with", () => {
    const own = setup({ help: " Roses for 1! " });
    own.polls.startPoll(ALL);
    const hidden = setup({ help: "Roses for 1!", show_help: false });
    hidden.polls.startPoll(ALL);

    expect(own.polls.state().poll?.help).toBe("Roses for 1!");
    expect(hidden.polls.state().poll?.help).toBe("");
  });

  it("refuses fewer than two options with text", () => {
    const { polls, changes } = setup({
      options: [{ text: "Minecraft" }, { text: " " }],
    });

    expect(polls.startPoll(ALL)).toEqual({ success: false, error: "options" });
    expect(polls.state()).toEqual({
      poll: null,
      giveaway: null,
      wheel: null,
      results: [],
    });
    expect(changes).not.toHaveBeenCalled();
  });

  it.each([
    ["an option without gifts", [[5655], []], "gift"],
    ["a gift on two options", [[5655], [5827, 5655]], "gifts"],
    // A blank option needs none
    ["gifts on each option with text", [[5655], [5827], []], undefined],
  ] as const)("with TikTok on gifts, %s: %s", (_, gifts, error) => {
    const { polls } = setup({
      tiktok: { mode: "gifts" },
      options: gifts.map((ids, at) => ({
        text: at < 2 ? `${at}` : "",
        gifts: ids.map((gift) => ({ gift })),
      })),
    });

    expect(polls.startPoll(ALL)).toEqual(
      error ? { success: false, error } : { success: true },
    );
  });

  it("refuses chosen gifts with none chosen, on a profile with TikTok", () => {
    const { polls } = setup({ tiktok: { mode: "both", counts: "chosen" } });

    expect(polls.startPoll(ALL)).toEqual({ success: false, error: "chosen" });
    expect(polls.startPoll(["kick"])).toEqual({ success: true });
  });

  it.each<[string, PollInput, Platform[]]>([
    ["no TikTok", { tiktok: { mode: "gifts" } }, ["kick"]],
    ["TikTok typing", { tiktok: { mode: "chat", counts: "chosen" } }, ALL],
    ["TikTok on coins", { tiktok: { mode: "both" } }, ALL],
  ])("starts without gifts with %s", (_, poll, platforms) => {
    const { polls } = setup(poll);

    expect(polls.startPoll(platforms)).toEqual({ success: true });
  });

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

  it("takes full-width digits, as Japanese and Chinese keyboards type them", () => {
    const { polls } = setup({
      youtube: { mode: "both" },
      options: [{ text: "A" }, { text: "B" }, { text: "C" }],
    });
    polls.startPoll(ALL);

    polls.chat(chat(viewer("ana"), "２"));
    // A Super Chat's message names an option the same way, $1 at the
    // default rate
    polls.superchat(superchat(viewer("bo"), 1, "３ please"));

    expect(counts(polls)).toEqual([0, 1, 100]);
  });

  // What Twitch chat apps add to the same message sent twice in a row
  it("takes a number with a character that never shows", () => {
    const { polls } = setup();
    polls.startPoll(ALL);

    polls.chat(chat(viewer("ana"), "2 \u{E0000}"));

    expect(counts(polls)?.[1]).toBe(1);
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

  it("takes no typing on TikTok while it's on gifts, and the other platforms'", () => {
    const { polls, changes } = setup({ tiktok: { mode: "gifts" } });
    polls.startPoll(["twitch"]);
    changes.mockClear();

    polls.chat(chat(viewer("ana"), "1"));
    expect(changes).not.toHaveBeenCalled();
    polls.chat(chat(viewer("bo", { platform: "twitch" }), "2"));

    expect(counts(polls)).toEqual([0, 1]);
  });

  it("adds any gift's coins at its rate to the typed option, on both with coins", () => {
    const { polls } = setup({
      tiktok: { mode: "both", rate: { every: 2, votes: 1 } },
      // An option's gifts don't pick it
      options: [
        { text: "A", gifts: [{ gift: 1 }] },
        { text: "B", gifts: [{ gift: 2 }] },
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

    // ana's typed vote, then 5 coins and 3 at 2 a vote
    expect(counts(polls)).toEqual([0, 5]);
  });

  it("counts only the chosen gifts, each at its votes, for the option the viewer typed", () => {
    const { polls } = setup({
      tiktok: {
        mode: "both",
        counts: "chosen",
        chosen: [{ gift: 7 }, { gift: 8, votes: 0.5 }],
      },
    });
    polls.startPoll(ALL);
    const ana = viewer("ana");
    polls.chat(chat(ana, "2"));

    polls.gift(gift(ana, 7, 3, true));
    polls.gift(gift(ana, 8, 5, true, 100));
    // Another gift counts nothing, nor a chosen one from a viewer who typed none
    polls.gift(gift(ana, 9, 1, true, 50));
    polls.gift(gift(viewer("bo"), 7, 1, true));

    // ana's typed vote, then 3 × 1 and 5 × 0.5
    expect(counts(polls)).toEqual([0, 6.5]);
    expect(polls.state().poll).toMatchObject({
      tiktok: "chosen",
      tiktokGifts: [7, 8],
    });
  });

  it("counts each option's gifts at their votes for it, whatever was typed, on gifts", () => {
    const { polls } = setup({
      tiktok: { mode: "gifts" },
      options: [
        { text: "A", gifts: [{ gift: 1 }, { gift: 3, votes: 10 }] },
        { text: "B", gifts: [{ gift: 2, votes: 50 }] },
      ],
    });
    const ana = viewer("ana");
    polls.gift(gift(ana, 1, 2));
    polls.startPoll(ALL);
    polls.chat(chat(ana, "2"));

    // Each gift of a streak once
    polls.gift(gift(ana, 1, 3));
    polls.gift(gift(ana, 1, 3, true));
    polls.gift(gift(ana, 3, 2, true));
    polls.gift(gift(viewer("bo"), 2, 2, true, 100));
    // A gift on no option counts nothing
    polls.gift(gift(ana, 9, 1, true, 50));

    expect(counts(polls)).toEqual([21, 100]);
    expect(polls.state().poll?.options.map((o) => o.gifts)).toEqual([
      [1, 3],
      [2],
    ]);
  });

  it("takes no TikTok gifts while TikTok types", () => {
    const { polls } = setup({
      tiktok: { counts: "chosen", chosen: [{ gift: 1 }] },
      options: [{ text: "A", gifts: [{ gift: 1 }] }, { text: "B" }],
    });
    polls.startPoll(ALL);
    const ana = viewer("ana");
    polls.chat(chat(ana, "2"));

    polls.gift(gift(ana, 1, 1, true, 100));

    expect(counts(polls)).toEqual([0, 1]);
  });

  it("takes nothing from YouTube's gifts, which have no coins", () => {
    const { polls } = setup({
      tiktok: { mode: "both" },
      youtube: { mode: "both" },
    });
    polls.startPoll(ALL);
    const ana = viewer("ana", { platform: "youtube" });
    polls.chat(chat(ana, "1"));

    polls.gift(gift(ana, 1, 1, true));

    expect(counts(polls)).toEqual([1, 0]);
  });

  it("takes nothing sent where only typing counts", () => {
    const { polls } = setup({
      options: [{ text: "A", gifts: [{ gift: 1 }] }, { text: "B" }],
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
        [platform]: { mode: "both" },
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

      expect(counts(polls)).toEqual([251, 0, 250]);
    },
  );

  it("counts each platform at its own rate, in fractions", () => {
    const { polls } = setup({
      tiktok: { mode: "both", rate: { every: 10, votes: 1 } },
      // "100 Bits will be 1 vote"
      twitch: { mode: "both", rate: { every: 100, votes: 1 } },
      kick: { mode: "both", rate: { every: 1, votes: 2 } },
      youtube: { mode: "both", rate: { every: 1, votes: 10 } },
      options: [{ text: "A" }, { text: "B" }, { text: "C" }, { text: "D" }],
    });
    polls.startPoll(ALL);
    const ana = viewer("ana");
    polls.chat(chat(ana, "1"));

    polls.gift(gift(ana, 9, 1, true, 5));
    polls.cheer(cheer(ana, 250, "2"));
    polls.kicks(kicks(ana, 3, "3"));
    polls.superchat(superchat(ana, 1.25, "4"));

    expect(counts(polls)).toEqual([1.5, 2.5, 6, 12.5]);
  });

  it("ties equal payments however they were split", () => {
    const { polls } = setup({
      twitch: { mode: "both", rate: { every: 100, votes: 1 } },
    });
    polls.startPoll(ALL);
    const ana = viewer("ana", { platform: "twitch" });

    for (let i = 0; i < 3; i++) polls.cheer(cheer(ana, 10, "1"));
    polls.cheer(cheer(viewer("bo"), 30, "2"));

    expect(counts(polls)).toEqual([0.3, 0.3]);
  });

  it("takes nothing from a payment that adds no votes", () => {
    const { polls, changes } = setup({
      tiktok: { mode: "both" },
      twitch: { mode: "both", rate: { every: 1, votes: 0 } },
      youtube: { mode: "both" },
      kick: { mode: "both" },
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

  it("keeps the ways to vote it started with when the settings change", () => {
    const { polls } = setup({ twitch: { mode: "both" } });
    polls.startPoll(ALL);
    const ana = viewer("ana", { platform: "twitch" });
    polls.chat(chat(ana, "1"));

    polls.setSettings(
      PollsSettingsSchema.parse({
        poll: {
          tiktok: { mode: "both" },
          twitch: { mode: "both", rate: { every: 1, votes: 9 } },
        },
      }),
    );
    polls.cheer(cheer(ana, 2, "1"));
    polls.gift(gift(viewer("bo"), 9, 1, true, 3));

    expect(counts(polls)).toEqual([3, 0]);
    expect(polls.state().poll?.modes.tiktok).toBe("chat");
  });

  it("takes nothing sent before it starts or after it ends", () => {
    const { polls } = setup({
      twitch: { mode: "both" },
      kick: { mode: "both" },
    });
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
    vi.advanceTimersByTime(20_000 - 1);
    expect(polls.state().poll).toMatchObject({ ended: true });
    expect(counts(polls)).toEqual([0, 1]);

    changes.mockClear();
    vi.advanceTimersByTime(1);
    expect(polls.state()).toEqual({
      poll: null,
      giveaway: null,
      wheel: null,
      results: [],
    });
    expect(changes).toHaveBeenCalledOnce();
  });

  it("keeps the result the seconds it's set up with, or until it's hidden", () => {
    const { polls } = setup({ result_seconds: 5 });
    polls.startPoll(ALL);
    polls.endPoll();
    vi.advanceTimersByTime(4_999);
    expect(polls.state().poll).toMatchObject({ ended: true });
    vi.advanceTimersByTime(1);
    expect(polls.state()).toEqual({
      poll: null,
      giveaway: null,
      wheel: null,
      results: [],
    });

    const kept = setup({ result_seconds: 0 });
    kept.polls.startPoll(ALL);
    kept.polls.endPoll();
    vi.advanceTimersByTime(600_000);
    expect(kept.polls.state().poll).toMatchObject({ ended: true });
    kept.polls.cancelPoll();
    expect(kept.polls.state()).toEqual({
      poll: null,
      giveaway: null,
      wheel: null,
      results: [],
    });
  });

  it("colors the options by place, before the blank ones leave", () => {
    const options = [
      { text: "A" },
      { text: " " },
      { text: "C", color: "#000000" },
      { text: "D" },
    ];
    const colored = setup({ option_colors: true, sort: true, options });
    colored.polls.startPoll(ALL);
    const plain = setup({ options });
    plain.polls.startPoll(ALL);

    expect(colored.polls.state().poll).toMatchObject({ sort: true });
    expect(colored.polls.state().poll?.options.map((o) => o.color)).toEqual([
      "#f43f5e",
      "#000000",
      "#22c55e",
    ]);
    expect(plain.polls.state().poll?.options.map((o) => o.color)).toEqual([
      null,
      null,
      null,
    ]);
  });

  it("cancels at once", () => {
    const { polls, changes } = setup({ seconds: 30 });
    polls.startPoll(ALL);
    changes.mockClear();

    polls.cancelPoll();

    expect(polls.state()).toEqual({
      poll: null,
      giveaway: null,
      wheel: null,
      results: [],
    });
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

    expect(polls.state()).toEqual({
      poll: null,
      giveaway: null,
      wheel: null,
      results: [],
    });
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
