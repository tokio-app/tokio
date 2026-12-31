import { PollsSettingsSchema } from "@/common/schemas";
import { type GiftEvent, type UserData, WHEEL_RESULTS } from "@/common/types";
import { setLanguage } from "@/helper/i18n";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { z } from "zod";
import { PollsService } from ".";
import { WHEEL_MAX_WAITING } from "./wheel";

const { randomInt } = vi.hoisted(() => ({ randomInt: vi.fn() }));
vi.mock("node:crypto", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:crypto")>();
  return { ...actual, randomInt };
});

type WheelInput = NonNullable<z.input<typeof PollsSettingsSchema>["wheel"]>;

// The default spin_seconds and result_seconds
const SPIN_MS = 6000;
const RESULT_MS = 4000;
const TURN = SPIN_MS + RESULT_MS;

const viewer = (handle: string, extra: Partial<UserData> = {}): UserData => ({
  username: `${handle} name`,
  handle,
  profilePictures: [`https://p16/${handle}.jpg`],
  ...extra,
});

const say = (polls: PollsService, user: UserData, content: string) =>
  polls.chat({ user, comment: { content, emotes: [], lang: "en" } });

const gift = (
  user: UserData,
  id: number,
  comboCount: number,
  repeatEnd = false,
): GiftEvent => ({
  user,
  gift: {
    id: String(id),
    name: "Gift",
    coins: 1,
    repeatEnd,
    type: 1,
    comboCount,
    image: "gift.png",
  },
});

const setup = (wheel: WheelInput = {}) => {
  const polls = new PollsService();
  polls.load(
    PollsSettingsSchema.parse({
      wheel: { segments: [{ text: "A" }, { text: "B" }], ...wheel },
    }),
  );
  polls.showWheel();
  const changes = vi.fn();
  polls.onChange(changes);
  return { polls, changes };
};

// Every spin that turned, waiting included, once they've all played
const spins = (polls: PollsService) => {
  vi.advanceTimersByTime(TURN * (WHEEL_MAX_WAITING + 1));
  return polls.state().results.length;
};

describe("the wheel", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    randomInt.mockImplementation(() => 0);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("shows the saved setup, its texts trimmed and blank ones named", () => {
    setLanguage("en");
    const { polls } = setup({
      title: " Workout ",
      segments: [
        { text: " Squats " },
        { text: " ", chance: 2, color: "#000000" },
        { text: "Push-ups", chance: 0.5 },
      ],
      command: { on: true, keyword: " !Spin " },
      tiktok: [{ gift: 5655, spins: 2 }],
      twitch: { on: true },
      kick: { on: true },
      reward: " Spin the wheel ",
    });

    expect(polls.state().wheel).toEqual({
      id: expect.any(String),
      title: "Workout",
      segments: [
        { text: "Squats", chance: 1, color: "#f43f5e" },
        { text: "Segment 2", chance: 2, color: "#000000" },
        { text: "Push-ups", chance: 0.5, color: "#f59e0b" },
      ],
      command: "!Spin",
      gifts: [5655],
      sends: ["twitch", "kick"],
      reward: "Spin the wheel",
      help: null,
      spin: null,
      waiting: 0,
      spinMs: SPIN_MS,
      resultMs: RESULT_MS,
      away: false,
    });
  });

  it("names a blank segment in the app's language", () => {
    setLanguage("es-419");
    const { polls } = setup({ segments: [{ text: "A" }, { text: "" }] });

    expect(polls.state().wheel?.segments[1].text).toBe("Segmento 2");
  });

  it("spins from the button: it turns, shows its result, then the next", () => {
    const { polls } = setup();
    randomInt.mockReturnValueOnce(1_500_000);

    polls.spinWheel();
    polls.spinWheel();

    expect(polls.state().wheel).toMatchObject({
      spin: { at: 1, by: null, via: "button", gift: null, elapsed: 0 },
      waiting: 1,
    });
    const first = polls.state().wheel?.spin?.id;
    vi.setSystemTime(5000);
    vi.advanceTimersByTime(SPIN_MS);
    expect(polls.state().results).toEqual([
      {
        text: "B",
        by: null,
        via: "button",
        gift: null,
        at: 5000 + SPIN_MS,
      },
    ]);
    expect(polls.state().wheel?.spin).toMatchObject({
      id: first,
      elapsed: SPIN_MS,
    });

    vi.advanceTimersByTime(RESULT_MS);
    expect(polls.state().wheel?.spin?.id).not.toBe(first);
    expect(polls.state().wheel).toMatchObject({ spin: { at: 0 }, waiting: 0 });
    vi.advanceTimersByTime(TURN);
    expect(polls.state().wheel?.spin).toBeNull();
    expect(polls.state().results.map((r) => r.text)).toEqual(["A", "B"]);
  });

  it("lands by the segments' chances, in millionths", () => {
    const { polls } = setup({
      segments: [{ text: "A" }, { text: "B", chance: 2 }, { text: "C" }],
    });
    randomInt.mockReturnValueOnce(2_999_999);

    polls.spinWheel();

    expect(randomInt).toHaveBeenCalledWith(4_000_000);
    expect(polls.state().wheel?.spin?.at).toBe(1);
  });

  it("keeps a chance set outside the page's 0.01 to its size", () => {
    const { polls } = setup({
      segments: [{ text: "A" }, { text: "B", chance: 0.0001 }],
    });
    // Past A's million, B's hundred
    randomInt.mockReturnValueOnce(1_000_000);

    polls.spinWheel();

    expect(randomInt).toHaveBeenCalledWith(1_000_100);
    expect(polls.state().wheel?.spin?.at).toBe(1);
  });

  it("keeps the last 20 results, newest first", () => {
    const { polls } = setup();
    for (let i = 0; i < WHEEL_RESULTS + 5; i++) polls.spinWheel();

    expect(spins(polls)).toBe(WHEEL_RESULTS);
  });

  it("lets 50 spins wait, dropping more", () => {
    const { polls } = setup({ tiktok: [{ gift: 5655, spins: 100 }] });

    polls.gift(gift(viewer("ana"), 5655, 1));

    expect(polls.state().wheel?.waiting).toBe(WHEEL_MAX_WAITING - 1);
  });

  it("spins from the command alone, in any case, once per cooldown", () => {
    const { polls } = setup({ command: { on: true, cooldown: 60 } });

    say(polls, viewer("ana"), " !SPIN ");
    say(polls, viewer("ana"), "!spin");
    say(polls, viewer("bo"), "!spin now");
    expect(polls.state().wheel?.spin).toMatchObject({
      via: "command",
      by: {
        name: "ana name",
        picture: "https://p16/ana.jpg",
        platform: "tiktok",
      },
    });
    expect(polls.state().wheel?.waiting).toBe(0);

    vi.advanceTimersByTime(60_000);
    expect(polls.state().wheel?.spin).toBeNull();
    say(polls, viewer("ana"), "!spin");
    expect(polls.state().wheel?.spin).toMatchObject({ via: "command" });
  });

  it("takes the command without a cooldown at 0, and only from its roles", () => {
    const { polls } = setup({
      command: { on: true, cooldown: 0, roles: ["vip"] },
    });

    say(polls, viewer("ana"), "!spin");
    say(polls, viewer("bo", { vip: true, platform: "twitch" }), "!spin");
    say(polls, viewer("bo", { vip: true, platform: "twitch" }), "!spin");

    expect(polls.state().wheel).toMatchObject({ waiting: 1 });
  });

  it("starts no cooldown for a command whose spin didn't fit", () => {
    const { polls } = setup({
      command: { on: true, cooldown: 60 },
      tiktok: [{ gift: 5655, spins: 100 }],
    });
    // One turning, 50 waiting
    polls.gift(gift(viewer("bo"), 5655, 1));
    polls.spinWheel();

    say(polls, viewer("ana"), "!spin");
    expect(polls.state().wheel?.waiting).toBe(WHEEL_MAX_WAITING);
    // A spin's room, and ana tries again
    vi.advanceTimersByTime(TURN);
    say(polls, viewer("ana"), "!spin");

    expect(polls.state().wheel?.waiting).toBe(WHEEL_MAX_WAITING);
    vi.advanceTimersByTime(TURN * (WHEEL_MAX_WAITING + 1));
    expect(polls.state().results[0].by?.name).toBe("ana name");
  });

  it("takes the command typed full width", () => {
    const { polls } = setup({ command: { on: true } });

    say(polls, viewer("ana"), "！spin");

    expect(polls.state().wheel?.spin).toMatchObject({ via: "command" });
  });

  it("takes the command sent twice in a row from some Twitch chat apps", () => {
    const { polls } = setup({ command: { on: true } });

    say(polls, viewer("ana"), "!spin \u{E0000}");

    expect(polls.state().wheel?.spin).toMatchObject({ via: "command" });
  });

  it("takes no message for a command of only spaces", () => {
    const { polls } = setup({ command: { on: true, keyword: " " } });

    say(polls, viewer("ana"), " ");

    expect(polls.state().wheel).toMatchObject({ command: null, spin: null });
  });

  it("takes no command while it's off", () => {
    const { polls } = setup({ command: { on: false } });

    say(polls, viewer("ana"), "!spin");

    expect(polls.state().wheel?.spin).toBeNull();
  });

  it("spins each chosen gift's spins, each of a streak once", () => {
    const { polls } = setup({ tiktok: [{ gift: 5655, spins: 2 }] });
    const ana = viewer("ana");

    polls.gift(gift(ana, 5655, 1));
    polls.gift(gift(ana, 5655, 3));
    polls.gift(gift(ana, 5655, 3, true));
    polls.gift(gift(ana, 6369, 1));
    // YouTube's gifts have no price
    polls.gift(gift({ ...ana, platform: "youtube" }, 5655, 1));

    expect(polls.state().wheel).toMatchObject({
      spin: { via: "gift", gift: 5655, by: { name: "ana name" } },
      waiting: 5,
    });
    vi.advanceTimersByTime(SPIN_MS);
    expect(polls.state().results).toEqual([
      expect.objectContaining({ via: "gift", gift: 5655 }),
    ]);
  });

  it("spins at a rate, each viewer's remainder kept for their next payment", () => {
    const { polls } = setup({
      twitch: { on: true, every: 100, spins: 1 },
      youtube: { on: true, every: 5, spins: 2 },
      kick: { on: true, every: 0.1 },
    });
    const ana = viewer("ana");

    polls.cheer({ user: ana, bits: 150, message: "" });
    expect(polls.state().wheel).toMatchObject({
      spin: { via: "bits" },
      waiting: 0,
    });
    // Another viewer's carry is their own
    polls.cheer({ user: viewer("bo"), bits: 50, message: "" });
    expect(polls.state().wheel?.waiting).toBe(0);
    polls.cheer({ user: ana, bits: 50, message: "" });
    expect(polls.state().wheel?.waiting).toBe(1);

    polls.superchat({
      user: ana,
      amount: "$5",
      message: "",
      sticker: "",
      usd: 5,
    });
    polls.superchat({
      user: ana,
      amount: "MX$5",
      message: "",
      sticker: "",
      usd: null,
    });
    expect(polls.state().wheel?.waiting).toBe(3);

    // 0.1 × 3 lands just under a whole number in floats
    polls.kicks({ user: ana, kicks: 0.3, message: "" });
    expect(polls.state().wheel?.waiting).toBe(6);
  });

  it("takes nothing sent while its rate is off", () => {
    const { polls } = setup();

    polls.cheer({ user: viewer("ana"), bits: 10_000, message: "" });
    polls.kicks({ user: viewer("ana"), kicks: 10_000, message: "" });

    expect(polls.state().wheel?.spin).toBeNull();
  });

  it("spins from a reward whose title matches, in any case", () => {
    const { polls } = setup({ reward: "Spin the wheel" });
    const redeem = (title: string) =>
      polls.redeem({
        user: viewer("ana", { platform: "twitch" }),
        reward: { id: "r1", title, cost: 100 },
        input: "",
      });

    redeem(" spin THE wheel ");
    redeem("Hydrate");

    expect(polls.state().wheel).toMatchObject({
      spin: { via: "reward" },
      waiting: 0,
    });
  });

  it("takes no reward while it has none", () => {
    const { polls } = setup({ reward: "" });

    polls.redeem({
      user: viewer("ana"),
      reward: { id: "r1", title: "", cost: 1 },
      input: "",
    });

    expect(polls.state().wheel?.spin).toBeNull();
  });

  it("takes spins only while shown, and hiding drops the ones waiting", () => {
    const { polls, changes } = setup({ command: { on: true } });
    polls.spinWheel();
    polls.spinWheel();

    changes.mockClear();
    polls.hideWheel();
    expect(polls.state().wheel).toBeNull();
    expect(changes).toHaveBeenCalledOnce();

    polls.spinWheel();
    say(polls, viewer("ana"), "!spin");
    vi.advanceTimersByTime(TURN * 3);
    expect(polls.state().results).toEqual([]);
    expect(changes).toHaveBeenCalledOnce();
  });

  it("starts its results over when it shows again", () => {
    const { polls } = setup();
    polls.spinWheel();
    vi.advanceTimersByTime(TURN);

    polls.hideWheel();
    expect(polls.state().results).toHaveLength(1);
    polls.showWheel();

    expect(polls.state().results).toEqual([]);
  });

  it("goes with its results when another profile loads", () => {
    const { polls } = setup();
    polls.spinWheel();
    vi.advanceTimersByTime(TURN);

    polls.load(PollsSettingsSchema.parse({}));

    expect(polls.state().wheel).toBeNull();
    expect(polls.state().results).toEqual([]);
  });

  it("turns and shows its result for the setup's seconds", () => {
    const { polls } = setup({ spin_seconds: 3, result_seconds: 1 });
    polls.spinWheel();
    polls.spinWheel();
    const first = polls.state().wheel?.spin?.id;

    expect(polls.state().wheel).toMatchObject({
      spinMs: 3000,
      resultMs: 1000,
    });
    vi.advanceTimersByTime(2999);
    expect(polls.state().results).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(polls.state().results).toHaveLength(1);
    vi.advanceTimersByTime(999);
    expect(polls.state().wheel?.spin?.id).toBe(first);
    vi.advanceTimersByTime(1);
    expect(polls.state().wheel?.spin?.id).not.toBe(first);
  });

  it("takes off each segment it lands on once its result showed, never the last", () => {
    const { polls } = setup({
      segments: [{ text: "A" }, { text: "B" }, { text: "C" }],
      remove: true,
    });
    const colors = polls.state().wheel!.segments.map((s) => s.color);
    const texts = () => polls.state().wheel?.segments.map((s) => s.text);
    for (let i = 0; i < 4; i++) polls.spinWheel();

    vi.advanceTimersByTime(SPIN_MS);
    expect(texts()).toEqual(["A", "B", "C"]);
    vi.advanceTimersByTime(RESULT_MS);
    expect(texts()).toEqual(["B", "C"]);
    expect(polls.state().wheel?.segments[0].color).toBe(colors[1]);
    vi.advanceTimersByTime(TURN * 3);

    expect(texts()).toEqual(["C"]);
    // Each result keeps the text it landed on
    expect(polls.state().results.map((r) => r.text)).toEqual([
      "C",
      "C",
      "B",
      "A",
    ]);

    polls.hideWheel();
    polls.showWheel();
    expect(texts()).toEqual(["A", "B", "C"]);
  });

  it("keeps every segment without remove", () => {
    const { polls } = setup();
    polls.spinWheel();

    vi.advanceTimersByTime(TURN);

    expect(polls.state().wheel?.segments).toHaveLength(2);
  });

  it("is away from the overlay between spins with only_spinning", () => {
    const { polls } = setup({ only_spinning: true });
    expect(polls.state().wheel?.away).toBe(true);

    polls.spinWheel();
    expect(polls.state().wheel?.away).toBe(false);
    vi.advanceTimersByTime(TURN - 1);
    expect(polls.state().wheel?.away).toBe(false);
    vi.advanceTimersByTime(1);

    expect(polls.state().wheel?.away).toBe(true);
  });

  it.each([
    [{ help: " Spin it " }, "Spin it"],
    [{ help: "Spin it", show_help: false }, ""],
  ])("gives its help (%o)", (wheel, help) => {
    const { polls } = setup(wheel);

    expect(polls.state().wheel?.help).toBe(help);
  });
});
