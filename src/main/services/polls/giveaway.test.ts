import { PollsSettingsSchema } from "@/common/schemas";
import {
  GIVEAWAY_DRAW_MS,
  GIVEAWAY_SHOWN_NAMES,
  type UserData,
} from "@/common/types";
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
      names: [],
      winners: [],
      draw: "wheel",
      drawId: null,
      drawn: [],
      elapsed: 0,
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

    expect(polls.state().giveaway?.entrants).toBe(3);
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
    expect([...(drawing?.names ?? [])].sort()).toEqual([
      "ana name",
      "bo",
      "v0 name",
      "v1 name",
    ]);

    vi.advanceTimersByTime(GIVEAWAY_DRAW_MS - 1);
    expect(polls.state().giveaway).toMatchObject({
      phase: "drawing",
      elapsed: GIVEAWAY_DRAW_MS - 1,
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
    expect(run?.names).toHaveLength(GIVEAWAY_SHOWN_NAMES);
    expect(new Set(run?.names).size).toBe(GIVEAWAY_SHOWN_NAMES);
    for (const winner of run?.winners ?? []) {
      expect(run?.names).toContain(winner.name);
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
    vi.advanceTimersByTime(GIVEAWAY_DRAW_MS);
    const before = polls.state().giveaway;

    expect(await polls.redrawGiveaway(0)).toEqual({ success: true });

    const after = polls.state().giveaway;
    expect(after).toMatchObject({ phase: "drawing", drawn: [0] });
    expect(after?.drawId).not.toBe(before?.drawId);
    expect(after?.winners.map((w) => w.name)).toEqual(["v2 name", "v1 name"]);
    expect(after?.names).toContain("v2 name");
    // The new winner takes the replaced one's entry
    expect(polls.winners().map((w) => w.handle)).toEqual(["v2", "v1"]);
    expect((await saved()).map((w: { handle: string }) => w.handle)).toEqual([
      "v2",
      "v1",
    ]);

    // v0 won it too, so only v3 is left, then nobody
    vi.advanceTimersByTime(GIVEAWAY_DRAW_MS);
    await polls.redrawGiveaway(1);
    expect(polls.state().giveaway?.winners[1].name).toBe("v3 name");
    vi.advanceTimersByTime(GIVEAWAY_DRAW_MS);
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
    vi.advanceTimersByTime(GIVEAWAY_DRAW_MS);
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
});
