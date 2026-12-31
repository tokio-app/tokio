import { PollsSettingsSchema } from "@/common/schemas";
import {
  GIVEAWAY_JOINS,
  GIVEAWAY_SHOWN_NAMES,
  type UserData,
} from "@/common/types";
import { settle } from "@/helper/quit";
import Logger from "@/logger";
import { JSONManagerService } from "@/services/json";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { z } from "zod";
import { PollsService } from ".";

const { randomInt } = vi.hoisted(() => ({ randomInt: vi.fn() }));
vi.mock("node:crypto", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:crypto")>();
  return { ...actual, randomInt };
});

type GiveawayInput = NonNullable<
  z.input<typeof PollsSettingsSchema>["giveaway"]
>;

const viewer = (handle: string, extra: Partial<UserData> = {}): UserData => ({
  username: `${handle} name`,
  handle,
  profilePictures: [`https://p16/${handle}.jpg`],
  ...extra,
});

const join_ = (polls: PollsService, user: UserData, content = "!join") =>
  polls.chat({ user, comment: { content, emotes: [], lang: "en" } });

// The default draw_seconds
const DRAW_MS = 10_000;

const enter = (polls: PollsService, count: number) => {
  for (let i = 0; i < count; i++) join_(polls, viewer(`v${i}`));
};

describe("giveaways", () => {
  let dir: string;
  let json: JSONManagerService;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "tokio-test-"));
    json = new JSONManagerService();
    vi.useFakeTimers({
      toFake: ["setTimeout", "clearTimeout", "performance", "Date"],
    });
    // The first entrants in order, unless a test says otherwise
    randomInt.mockImplementation((min: number, max?: number) =>
      max === undefined ? 0 : min,
    );
  });

  afterEach(async () => {
    vi.useRealTimers();
    // A draw may still be saving its winners: without its folder that would
    // fail, and warn in the next test
    await settle(5000);
    await rm(dir, { recursive: true, force: true });
  });

  const setup = async (giveaway: GiveawayInput = {}, file = "stream.json") => {
    const polls = new PollsService();
    polls.initialize({ json, folder: dir });
    polls.load(
      PollsSettingsSchema.parse({
        giveaway: { prize: " A hoodie ", ...giveaway },
      }),
    );
    expect(await polls.loadWinners(file)).toBe(true);
    const changes = vi.fn();
    polls.onChange(changes);
    return { polls, changes };
  };

  const saved = async (file = "stream.json") =>
    JSON.parse(await readFile(join(dir, file), "utf-8")).winners;

  it("opens the saved setup, trimmed", async () => {
    const { polls, changes } = await setup({
      keyword: " !Join ",
      draw: "wheel",
    });

    expect(polls.openGiveaway()).toEqual({ success: true });

    expect(polls.state().giveaway).toEqual({
      id: expect.any(String),
      prize: "A hoodie",
      keyword: "!Join",
      phase: "open",
      entrants: 0,
      help: null,
      joins: [],
      shown: [],
      picks: [],
      out: [],
      pool: 0,
      winners: [],
      draw: "wheel",
      drawId: null,
      drawn: [],
      elapsed: 0,
      drawMs: DRAW_MS,
      remaining: null,
    });
    expect(changes).toHaveBeenCalledOnce();
  });

  it("refuses a blank keyword", async () => {
    const { polls, changes } = await setup({ keyword: "  " });

    expect(polls.openGiveaway()).toEqual({ success: false, error: "keyword" });
    expect(polls.state().giveaway).toBeNull();
    expect(changes).not.toHaveBeenCalled();
  });

  it("enters each viewer once by the keyword alone, in any case", async () => {
    const { polls } = await setup();
    polls.openGiveaway();

    join_(polls, viewer("ana"), " !JOIN ");
    join_(polls, viewer("ana"));
    join_(polls, viewer("bo"), "!join please");
    join_(polls, viewer("cy"), "join");
    // Another platform's viewer with the same handle is someone else
    join_(polls, viewer("ana", { platform: "kick" }));
    // An id keys them even when the handle changes
    join_(polls, viewer("dee", { userId: "7" }));
    join_(polls, viewer("dee2", { userId: "7" }));
    // Typed full width, as Japanese and Chinese keyboards do
    join_(polls, viewer("eri"), "！ｊｏｉｎ");
    // Sent twice in a row from some Twitch chat apps
    join_(polls, viewer("fay"), "!join \u{E0000}");

    expect(polls.state().giveaway?.entrants).toBe(5);
  });

  it("takes only the roles it asks for, while that's set", async () => {
    const { polls } = await setup({ roles: ["follower", "moderator"] });
    polls.openGiveaway();

    join_(polls, viewer("ana"));
    join_(polls, viewer("bo", { follower: true }));
    join_(polls, viewer("cy", { moderator: true, platform: "twitch" }));
    join_(polls, viewer("dee", { superfan: true }));

    expect(polls.state().giveaway?.entrants).toBe(2);
  });

  it("takes entries only while open", async () => {
    const { polls } = await setup();
    join_(polls, viewer("early"));
    polls.openGiveaway();
    join_(polls, viewer("ana"));
    polls.closeGiveaway();
    join_(polls, viewer("late"));

    expect(polls.state().giveaway).toMatchObject({
      phase: "closed",
      entrants: 1,
    });
  });

  it("closes its entries on its own after its seconds", async () => {
    const { polls } = await setup({ seconds: 30 });
    polls.openGiveaway();

    vi.advanceTimersByTime(10_000);
    expect(polls.state().giveaway?.remaining).toBe(20_000);
    vi.advanceTimersByTime(20_000);

    expect(polls.state().giveaway).toMatchObject({
      phase: "closed",
      remaining: null,
    });
  });

  it("refuses to draw without entrants", async () => {
    const { polls } = await setup();
    polls.openGiveaway();

    expect(await polls.drawGiveaway()).toEqual({
      success: false,
      error: "entrants",
    });
    expect(polls.state().giveaway?.phase).toBe("open");
  });

  it("draws different winners fairly, plays the draw, then shows them", async () => {
    const { polls } = await setup({ winners: 3 });
    polls.openGiveaway();
    join_(polls, viewer("ana", { platform: "twitch" }));
    join_(polls, { username: "", handle: "bo", profilePictures: [] });
    enter(polls, 2);
    randomInt.mockClear();

    expect(await polls.drawGiveaway()).toEqual({ success: true });

    // node:crypto's, never Math.random
    expect(randomInt).toHaveBeenCalled();
    const drawing = polls.state().giveaway;
    expect(drawing).toMatchObject({
      phase: "drawing",
      entrants: 4,
      drawId: expect.any(String),
      drawn: [0, 1, 2],
      elapsed: 0,
      winners: [
        {
          name: "ana name",
          picture: "https://p16/ana.jpg",
          platform: "twitch",
        },
        // The handle without a nickname, no picture
        { name: "bo", picture: "", platform: "tiktok" },
        { name: "v0 name", picture: "https://p16/v0.jpg", platform: "tiktok" },
      ],
    });
    expect(drawing?.shown.map((s) => s.name).sort()).toEqual([
      "ana name",
      "bo",
      "v0 name",
      "v1 name",
    ]);
    expect(drawing?.shown).toContainEqual({
      name: "ana name",
      picture: "https://p16/ana.jpg",
      platform: "twitch",
    });

    vi.advanceTimersByTime(DRAW_MS - 1);
    expect(polls.state().giveaway).toMatchObject({
      phase: "drawing",
      elapsed: DRAW_MS - 1,
    });
    vi.advanceTimersByTime(1);
    expect(polls.state().giveaway?.phase).toBe("drawn");
  });

  it("draws while open, closing its entries first", async () => {
    const { polls } = await setup({ seconds: 30 });
    polls.openGiveaway();
    enter(polls, 1);

    await polls.drawGiveaway();
    join_(polls, viewer("late"));
    vi.advanceTimersByTime(60_000);

    expect(polls.state().giveaway).toMatchObject({
      phase: "drawn",
      entrants: 1,
      remaining: null,
    });
  });

  it("draws everyone when fewer entered than its winners", async () => {
    const { polls } = await setup({ winners: 5 });
    polls.openGiveaway();
    enter(polls, 2);

    await polls.drawGiveaway();

    expect(polls.state().giveaway?.winners).toHaveLength(2);
  });

  it("rolls through at most 24 names, every winner among them", async () => {
    const { polls } = await setup({ winners: 10 });
    polls.openGiveaway();
    enter(polls, 100);
    // The last entrants win
    randomInt.mockImplementation((_min: number, max?: number) =>
      max === undefined ? 0 : max - 1,
    );

    await polls.drawGiveaway();

    const run = polls.state().giveaway;
    const names = run?.shown.map((s) => s.name);
    expect(names).toHaveLength(GIVEAWAY_SHOWN_NAMES);
    expect(new Set(names).size).toBe(GIVEAWAY_SHOWN_NAMES);
    for (const winner of run?.winners ?? []) {
      expect(names).toContain(winner.name);
    }
  });

  it("keeps each winner in the profile's winners file, newest first", async () => {
    const { polls } = await setup({ winners: 2 });
    polls.openGiveaway();
    enter(polls, 3);
    vi.setSystemTime(1000);
    await polls.drawGiveaway();

    const first = [
      {
        name: "v0 name",
        handle: "v0",
        picture: "https://p16/v0.jpg",
        platform: "tiktok",
        prize: "A hoodie",
        at: 1000,
      },
      expect.objectContaining({ handle: "v1" }),
    ];
    expect(polls.winners()).toEqual(first);
    expect(await saved()).toEqual(first);

    polls.openGiveaway();
    join_(polls, viewer("ana"));
    await polls.drawGiveaway();

    expect(polls.winners().map((w) => w.handle)).toEqual(["ana", "v0", "v1"]);
    expect((await saved()).map((w: { handle: string }) => w.handle)).toEqual([
      "ana",
      "v0",
      "v1",
    ]);
  });

  it("redraws a place once drawn, from those who haven't won it", async () => {
    const { polls } = await setup({ winners: 2 });
    polls.openGiveaway();
    enter(polls, 4);
    await polls.drawGiveaway();

    // Not while the draw plays
    expect(await polls.redrawGiveaway(0)).toEqual({ success: true });
    expect(polls.state().giveaway?.winners[0].name).toBe("v0 name");
    vi.advanceTimersByTime(DRAW_MS);
    const before = polls.state().giveaway;

    expect(await polls.redrawGiveaway(0)).toEqual({ success: true });

    const after = polls.state().giveaway;
    expect(after).toMatchObject({ phase: "drawing", drawn: [0] });
    expect(after?.drawId).not.toBe(before?.drawId);
    expect(after?.winners.map((w) => w.name)).toEqual(["v2 name", "v1 name"]);
    expect(after?.shown.map((s) => s.name)).toContain("v2 name");
    // The new winner takes the replaced one's entry
    expect(polls.winners().map((w) => w.handle)).toEqual(["v2", "v1"]);
    expect((await saved()).map((w: { handle: string }) => w.handle)).toEqual([
      "v2",
      "v1",
    ]);

    // v0 won it too, so only v3 is left, then nobody
    vi.advanceTimersByTime(DRAW_MS);
    await polls.redrawGiveaway(1);
    expect(polls.state().giveaway?.winners[1].name).toBe("v3 name");
    vi.advanceTimersByTime(DRAW_MS);
    expect(await polls.redrawGiveaway(0)).toEqual({
      success: false,
      error: "left",
    });
    expect(polls.state().giveaway?.phase).toBe("drawn");
  });

  it("adds a redraw's winner when the list no longer has the replaced one", async () => {
    const { polls } = await setup();
    polls.openGiveaway();
    enter(polls, 2);
    await polls.drawGiveaway();
    vi.advanceTimersByTime(DRAW_MS);
    await polls.clearWinners();

    await polls.redrawGiveaway(0);

    expect(polls.winners().map((w) => w.handle)).toEqual(["v1"]);
  });

  it("keeps the newest 500 winners", async () => {
    const { polls } = await setup({ winners: 10 });
    for (let round = 0; round < 51; round++) {
      polls.openGiveaway();
      enter(polls, 10);
      await polls.drawGiveaway();
    }

    expect(polls.winners()).toHaveLength(500);
    expect(await saved()).toHaveLength(500);
  });

  it("clears the winners, saved", async () => {
    const { polls, changes } = await setup();
    polls.openGiveaway();
    enter(polls, 1);
    await polls.drawGiveaway();
    changes.mockClear();

    expect(await polls.clearWinners()).toBe(true);

    expect(polls.winners()).toEqual([]);
    expect(await saved()).toEqual([]);
    expect(changes).toHaveBeenCalledOnce();
  });

  it("says when the winners couldn't be saved, and the draw still stands", async () => {
    const { polls } = await setup();
    polls.openGiveaway();
    enter(polls, 1);
    vi.spyOn(json, "saveFile").mockResolvedValueOnce(false);

    expect(await polls.drawGiveaway()).toEqual({
      success: false,
      error: "unsaved",
    });
    expect(polls.state().giveaway?.phase).toBe("drawing");
  });

  it("saves a winner whose save failed again before a switch", async () => {
    const { polls } = await setup({}, "a.json");
    polls.openGiveaway();
    enter(polls, 1);
    // Held by an antivirus during the draw
    vi.spyOn(json, "saveFile").mockResolvedValueOnce(false);
    expect((await polls.drawGiveaway()).success).toBe(false);

    // What a switch does before it loads the next profile
    expect(await polls.saveWinners()).toBe(true);
    await polls.loadWinners("b.json");
    await polls.loadWinners("a.json");

    expect(polls.winners().map((w) => w.handle)).toEqual(["v0"]);
    // Nothing left to save, from a profile whose winners didn't load too
    expect(await polls.saveWinners()).toBe(true);
    const { writeFile } = await import("node:fs/promises");
    await writeFile(join(dir, "broken.json"), "{");
    expect(await polls.loadWinners("broken.json")).toBe(false);
    expect(await polls.saveWinners()).toBe(true);
  });

  it("loads each profile's own winners, and saves none from a file that didn't load", async () => {
    const { polls } = await setup({}, "a.json");
    polls.openGiveaway();
    enter(polls, 1);
    await polls.drawGiveaway();

    expect(await polls.loadWinners("b.json")).toBe(true);
    expect(polls.winners()).toEqual([]);
    expect(await polls.loadWinners("a.json")).toBe(true);
    expect(polls.winners().map((w) => w.handle)).toEqual(["v0"]);

    const { writeFile } = await import("node:fs/promises");
    await writeFile(join(dir, "broken.json"), "{");
    expect(await polls.loadWinners("broken.json")).toBe(false);
    expect(polls.winners()).toEqual([]);
    expect(await polls.clearWinners()).toBe(false);
    expect(await readFile(join(dir, "broken.json"), "utf-8")).toBe("{");
  });

  it("cancels, and a new giveaway replaces the one that runs", async () => {
    const { polls, changes } = await setup({ seconds: 30 });
    polls.openGiveaway();
    enter(polls, 2);
    const { id } = polls.state().giveaway!;

    polls.openGiveaway();
    expect(polls.state().giveaway).toMatchObject({ entrants: 0 });
    expect(polls.state().giveaway?.id).not.toBe(id);

    changes.mockClear();
    polls.cancelGiveaway();
    expect(polls.state().giveaway).toBeNull();
    expect(changes).toHaveBeenCalledOnce();
    // Its timer went with it
    vi.advanceTimersByTime(60_000);
    expect(changes).toHaveBeenCalledOnce();
  });

  it("goes when another profile loads", async () => {
    const { polls } = await setup();
    polls.openGiveaway();

    polls.load(PollsSettingsSchema.parse({}));

    expect(polls.state().giveaway).toBeNull();
  });
  // A fair-looking shuffle that repeats
  const shuffled = () => {
    let seed = 7;
    randomInt.mockImplementation((min: number, max?: number) => {
      seed = (seed * 1103515245 + 12345) % 2 ** 31;
      return max === undefined ? seed % min : min + (seed % (max - min));
    });
  };

  // Every index once, in any order
  const indexes = (count: number) => Array.from({ length: count }, (_, i) => i);
  const sorted = (list: number[] = []) => [...list].sort((a, b) => a - b);

  it("shows the winners and others at random, where its winners are and the order they go out", async () => {
    const { polls } = await setup({ winners: 3 });
    polls.openGiveaway();
    enter(polls, 40);
    shuffled();

    await polls.drawGiveaway();

    const run = polls.state().giveaway!;
    expect(run.pool).toBe(40);
    expect(run.shown).toHaveLength(GIVEAWAY_SHOWN_NAMES);
    expect(new Set(run.shown.map((s) => s.name)).size).toBe(
      GIVEAWAY_SHOWN_NAMES,
    );
    expect(run.picks.map((at) => run.shown[at])).toEqual(run.winners);
    expect(sorted([...run.picks, ...run.out])).toEqual(
      indexes(GIVEAWAY_SHOWN_NAMES),
    );
    // Shuffled, not the winners first
    expect(run.picks).not.toEqual([0, 1, 2]);
  });

  it("points at its winner by who they are, not their name", async () => {
    const { polls } = await setup();
    polls.openGiveaway();
    join_(polls, viewer("a", { username: "Sam" }));
    join_(polls, viewer("b", { username: "Sam" }));
    // The second wins, and shows second
    randomInt.mockImplementation((_min: number, max?: number) =>
      max === undefined ? 0 : max - 1,
    );

    await polls.drawGiveaway();

    expect(polls.state().giveaway).toMatchObject({
      shown: [
        { name: "Sam", picture: "https://p16/a.jpg" },
        { name: "Sam", picture: "https://p16/b.jpg" },
      ],
      picks: [1],
      out: [0],
      winners: [{ picture: "https://p16/b.jpg" }],
    });
  });

  it("shows only entrants who never won it in a redraw", async () => {
    const { polls } = await setup({ winners: 2 });
    polls.openGiveaway();
    enter(polls, 10);
    shuffled();
    await polls.drawGiveaway();
    vi.advanceTimersByTime(DRAW_MS);
    const before = polls.state().giveaway!.winners.map((w) => w.name);

    await polls.redrawGiveaway(0);

    const run = polls.state().giveaway!;
    const names = run.shown.map((s) => s.name);
    expect(run.pool).toBe(8);
    expect(names).toHaveLength(8);
    // Neither the replaced winner nor the other place's
    for (const name of before) expect(names).not.toContain(name);
    expect(run.picks).toHaveLength(1);
    expect(run.shown[run.picks[0]]).toEqual(run.winners[0]);
    expect(sorted([...run.picks, ...run.out])).toEqual(indexes(8));
  });

  it("plays its draw for the setup's draw_seconds", async () => {
    const { polls } = await setup({ draw_seconds: 3 });
    polls.openGiveaway();
    enter(polls, 2);

    await polls.drawGiveaway();

    expect(polls.state().giveaway?.drawMs).toBe(3000);
    vi.advanceTimersByTime(2999);
    expect(polls.state().giveaway?.phase).toBe("drawing");
    vi.advanceTimersByTime(1);
    expect(polls.state().giveaway?.phase).toBe("drawn");
  });

  it("draws when its entries' time runs out with auto_draw", async () => {
    const { polls } = await setup({ seconds: 30, auto_draw: true });
    polls.openGiveaway();
    enter(polls, 2);

    vi.advanceTimersByTime(30_000);

    expect(polls.state().giveaway).toMatchObject({
      phase: "drawing",
      winners: [{ name: "v0 name" }],
      remaining: null,
    });
    expect(polls.winners().map((w) => w.handle)).toEqual(["v0"]);
  });

  it("only closes when nobody entered, auto_draw or not", async () => {
    const { polls } = await setup({ seconds: 30, auto_draw: true });
    polls.openGiveaway();

    vi.advanceTimersByTime(30_000);

    expect(polls.state().giveaway?.phase).toBe("closed");
  });

  it("logs a draw on time whose winners didn't save", async () => {
    const { polls } = await setup({ seconds: 30, auto_draw: true });
    polls.openGiveaway();
    enter(polls, 1);
    vi.spyOn(json, "saveFile").mockResolvedValueOnce(false);
    const warn = vi.spyOn(Logger, "warn").mockImplementation(() => {});

    await vi.advanceTimersByTimeAsync(30_000);

    await vi.waitFor(() => expect(warn).toHaveBeenCalledOnce());
    expect(warn.mock.lastCall?.[0]).toContain("didn't save");
    expect(polls.state().giveaway?.phase).toBe("drawing");
  });

  it("takes the winners off after the setup's result_seconds", async () => {
    const { polls, changes } = await setup({ result_seconds: 5 });
    polls.openGiveaway();
    enter(polls, 2);
    await polls.drawGiveaway();
    vi.advanceTimersByTime(DRAW_MS);
    expect(polls.state().giveaway?.phase).toBe("drawn");

    vi.advanceTimersByTime(4999);
    expect(polls.state().giveaway).not.toBeNull();
    changes.mockClear();
    vi.advanceTimersByTime(1);

    expect(polls.state().giveaway).toBeNull();
    expect(changes).toHaveBeenCalledOnce();
  });

  it("starts the result's time over once a redraw has played", async () => {
    const { polls } = await setup({ result_seconds: 5 });
    polls.openGiveaway();
    enter(polls, 3);
    await polls.drawGiveaway();
    vi.advanceTimersByTime(DRAW_MS + 3000);

    await polls.redrawGiveaway(0);
    vi.advanceTimersByTime(DRAW_MS + 4999);
    expect(polls.state().giveaway?.phase).toBe("drawn");
    vi.advanceTimersByTime(1);

    expect(polls.state().giveaway).toBeNull();
  });

  it("keeps the winners until hidden with result_seconds 0", async () => {
    const { polls } = await setup({ result_seconds: 0 });
    polls.openGiveaway();
    enter(polls, 2);
    await polls.drawGiveaway();

    vi.advanceTimersByTime(DRAW_MS + 3_600_000);

    expect(polls.state().giveaway?.phase).toBe("drawn");
  });

  it("keeps the profile's past winners out with skip_winners", async () => {
    const { polls } = await setup({ skip_winners: true });
    polls.openGiveaway();
    join_(polls, viewer("ana"));
    await polls.drawGiveaway();

    polls.openGiveaway();
    join_(polls, viewer("ANA"));
    // Someone else on another platform
    join_(polls, viewer("ana", { platform: "kick" }));
    join_(polls, viewer("bo"));

    expect(polls.state().giveaway?.entrants).toBe(2);
  });

  it("lets past winners join without skip_winners", async () => {
    const { polls } = await setup();
    polls.openGiveaway();
    join_(polls, viewer("ana"));
    await polls.drawGiveaway();

    polls.openGiveaway();
    join_(polls, viewer("ana"));

    expect(polls.state().giveaway?.entrants).toBe(1);
  });

  it.each([
    [{ help: " Type it to win " }, "Type it to win"],
    [{ help: "  " }, null],
    [{ help: "Type it", show_help: false }, ""],
  ])("gives its help (%o)", async (giveaway, help) => {
    const { polls } = await setup(giveaway);

    polls.openGiveaway();

    expect(polls.state().giveaway?.help).toBe(help);
  });

  it("shows the newest entrants, newest first, while open", async () => {
    const { polls } = await setup();
    polls.openGiveaway();
    join_(polls, viewer("ana", { platform: "twitch" }));
    enter(polls, 4);

    expect(polls.state().giveaway?.joins).toHaveLength(GIVEAWAY_JOINS);
    expect(polls.state().giveaway?.joins).toEqual([
      {
        name: "v3 name",
        picture: "https://p16/v3.jpg",
        platform: "tiktok",
        entry: 5,
      },
      expect.objectContaining({ name: "v2 name", entry: 4 }),
      expect.objectContaining({ name: "v1 name", entry: 3 }),
    ]);

    polls.closeGiveaway();
    expect(polls.state().giveaway?.joins).toEqual([]);
  });

  it("shows no entrants with show_joins off", async () => {
    const { polls } = await setup({ show_joins: false });
    polls.openGiveaway();

    enter(polls, 2);

    expect(polls.state().giveaway?.joins).toEqual([]);
  });
});
