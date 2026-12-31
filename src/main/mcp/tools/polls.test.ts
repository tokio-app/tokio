import { PollsSettingsSchema } from "@/common/schemas";
import { APP_EVENTS, type CustomGift } from "@/common/types";
import polls from "@/events/pages/polls";
import { PollsService } from "@/services/polls";
import { WHEEL_MAX_WAITING } from "@/services/polls/wheel";
import { createHandler } from "@test/handler";
import { mcpClient } from "@test/mcp";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { REGISTRY } from "../registry";

const rose: CustomGift = { value: 5655, label: "Rose", img: "r.png", coins: 1 };
const lion: CustomGift = { value: 6369, label: "Lion", img: "l.png", coins: 9 };

// The default draw's
const DRAW_MS = PollsSettingsSchema.parse({}).giveaway.draw_seconds * 1000;

const setup = () => {
  const pollsService = new PollsService();
  pollsService.initialize({
    folder: "winners",
    json: {
      loadOr: async <T>(_path: string, _schema: unknown, empty: T) => empty,
      saveFile: async () => true,
    },
  });
  pollsService.load(
    PollsSettingsSchema.parse({
      poll: {
        question: "Which game?",
        options: [{ text: "Minecraft" }, { text: "Roblox" }],
        seconds: 0,
      },
    }),
  );
  const storeManagerService = {
    getActiveProfileFile: () => "main.json",
    getProfileData: async () => ({ platforms: ["tiktok" as const] }),
    updateProfileData: vi.fn(async (..._args: [object, string?]) => true),
  };
  const h = createHandler(
    {
      pollsService,
      storeManagerService,
      overlayService: {
        getGifts: async () => [rose],
        getCustomGifts: async () => [lion],
      },
    },
    { stack: polls },
  );
  return { h, pollsService, storeManagerService };
};

describe("polls MCP tools", () => {
  it("refuses a field a wheel's segment doesn't have, saving nothing", async () => {
    const { h, storeManagerService } = setup();
    const { call } = await mcpClient(h.handler);
    const save = (segments: object[]) =>
      call("update_settings", {
        section: "polls",
        changes: { wheel: { segments } },
      });

    const res = await save([
      { text: "Jackpot", weight: 0.1 },
      { text: "Nothing", chance: 99 },
    ]);

    expect(res).toMatchObject({
      isError: true,
      text: "Unknown settings: wheel.segments.0.weight. Nothing was saved: see describe for the fields.",
    });
    expect(storeManagerService.updateProfileData).not.toHaveBeenCalled();
    expect((await save([{ chance: 0.1 }, { chance: 99 }])).isError).toBe(false);
  });

  it("takes the section's own answer sent straight back", async () => {
    const { h, pollsService } = setup();
    const before = pollsService.settings();
    const { call } = await mcpClient(h.handler);
    const { value } = await call("get_settings", { section: "polls" });

    const res = await call("update_settings", {
      section: "polls",
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- its answer
      changes: (value as { values: object }).values,
    });

    expect(res.isError).toBe(false);
    expect(pollsService.settings()).toEqual(before);
  });

  it("starts the poll set up and gives what runs", async () => {
    const { h } = setup();
    const { call } = await mcpClient(h.handler);

    const res = await call("polls", { action: "start" });

    expect(res.value).toEqual({
      poll: {
        question: "Which game?",
        modes: {
          tiktok: "chat",
          twitch: "chat",
          youtube: "chat",
          kick: "chat",
        },
        tiktok: "coins",
        options: [
          { number: 1, text: "Minecraft", gifts: [], count: 0 },
          { number: 2, text: "Roblox", gifts: [], count: 0 },
        ],
        secondsLeft: null,
        ended: false,
      },
      giveaway: null,
      wheel: null,
      results: [],
    });
  });

  it("ends and cancels it", async () => {
    const { h, pollsService } = setup();
    pollsService.startPoll(["tiktok"]);
    const { call } = await mcpClient(h.handler);

    expect((await call("polls", { action: "end" })).value).toMatchObject({
      poll: { ended: true },
    });
    expect(
      (await call("polls", { activity: "poll", action: "cancel" })).value,
    ).toEqual({ poll: null, giveaway: null, wheel: null, results: [] });
  });

  it("counts what viewers sent in each option's votes", async () => {
    const { h, pollsService } = setup();
    pollsService.setSettings(
      PollsSettingsSchema.parse({
        poll: {
          twitch: { mode: "both" },
          options: [{ text: "A" }, { text: "B" }],
        },
      }),
    );
    pollsService.startPoll(["tiktok"]);
    const ana = {
      username: "ana",
      handle: "ana",
      profilePictures: [],
      platform: "twitch" as const,
    };
    pollsService.chat({
      user: ana,
      comment: { content: "1", emotes: [], lang: "en" },
    });
    pollsService.cheer({ user: ana, bits: 100, message: "2" });
    const { call } = await mcpClient(h.handler);

    const res = await call("polls", { action: "end" });

    expect(res.value).toMatchObject({
      poll: {
        modes: { twitch: "both" },
        options: [{ count: 1 }, { count: 100 }],
        ended: true,
      },
    });
  });

  it("gives the handler's message when it can't start", async () => {
    const { h, pollsService } = setup();
    pollsService.setSettings(
      PollsSettingsSchema.parse({ poll: { options: [{}, {}] } }),
    );
    const { call } = await mcpClient(h.handler);

    const res = await call("polls", { action: "start" });

    expect(res).toMatchObject({
      isError: true,
      text: "Write at least two options.",
    });
  });

  it("refuses an option without gifts while TikTok is on gifts", async () => {
    const { h, pollsService } = setup();
    pollsService.setSettings(
      PollsSettingsSchema.parse({
        poll: {
          tiktok: { mode: "gifts" },
          options: [{ text: "A", gifts: [{ gift: 5655 }] }, { text: "B" }],
        },
      }),
    );
    const { call } = await mcpClient(h.handler);

    const res = await call("polls", { action: "start" });

    expect(res).toMatchObject({
      isError: true,
      text: "Pick at least one gift for each option.",
    });
  });

  it("refuses an action of another activity", async () => {
    const { h, pollsService } = setup();
    const { call } = await mcpClient(h.handler);

    const wheel = await call("polls", { activity: "wheel", action: "start" });
    const poll = await call("polls", { action: "draw" });

    expect(wheel).toMatchObject({
      isError: true,
      text: "wheel's actions are show, spin, hide, not start.",
    });
    expect(poll.isError).toBe(true);
    expect(pollsService.state().poll).toBeNull();
  });

  it("opens a giveaway, draws it and redraws a place", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    onTestFinished(() => void vi.useRealTimers());
    const { h, pollsService } = setup();
    pollsService.setSettings(
      PollsSettingsSchema.parse({
        giveaway: { prize: "A hoodie", winners: 2, draw: "eliminations" },
      }),
    );
    await pollsService.loadWinners("main.json");
    const { call } = await mcpClient(h.handler);

    const opened = await call("polls", {
      activity: "giveaway",
      action: "open",
    });
    expect(opened.value).toMatchObject({
      giveaway: {
        prize: "A hoodie",
        keyword: "!join",
        draw: "eliminations",
        phase: "open",
        entrants: 0,
        winners: [],
        secondsLeft: null,
      },
    });
    for (const handle of ["ana", "bo", "cy"]) {
      pollsService.chat({
        user: { username: handle, handle, profilePictures: [] },
        comment: { content: "!join", emotes: [], lang: "en" },
      });
    }

    const drawn = await call("polls", { activity: "giveaway", action: "draw" });
    expect(drawn.value).toMatchObject({
      giveaway: {
        phase: "drawing",
        entrants: 3,
        winners: [
          { place: 1, platform: "tiktok" },
          { place: 2, platform: "tiktok" },
        ],
      },
    });
    expect(pollsService.winners()).toHaveLength(2);

    // Not while the draw plays, nor past its winners
    const winners = () =>
      pollsService.state().giveaway?.winners.map((w) => w.name);
    const [first, second] = winners()!;
    expect(
      await call("polls", { activity: "giveaway", action: "redraw", place: 2 }),
    ).toMatchObject({
      isError: true,
      text: "The draw is still playing: redraw once it's drawn.",
    });
    vi.advanceTimersByTime(DRAW_MS);
    expect(
      await call("polls", { activity: "giveaway", action: "redraw", place: 3 }),
    ).toMatchObject({ isError: true, text: "The giveaway has 2 winners." });
    expect(winners()).toEqual([first, second]);

    // Places count from 1 here, from 0 in the request
    const redraw = vi.spyOn(pollsService, "redrawGiveaway");
    const redrawn = await call("polls", {
      activity: "giveaway",
      action: "redraw",
      place: 2,
    });
    expect(redraw).toHaveBeenCalledExactlyOnceWith(1);
    expect(redrawn.isError).toBe(false);
    // The one entrant who hadn't won
    expect(winners()).toEqual([
      first,
      ["ana", "bo", "cy"].find((name) => name !== first && name !== second),
    ]);
  });

  it.each([
    ["poll", "end", "No poll is running."],
    ["poll", "cancel", "No poll is on."],
    ["giveaway", "close", "No giveaway takes entries."],
    ["giveaway", "draw", "No giveaway is open."],
    ["giveaway", "cancel", "No giveaway is on."],
    ["wheel", "spin", "The wheel isn't shown: show it first."],
    ["wheel", "hide", "The wheel isn't shown: show it first."],
  ])(
    "refuses %s's %s when it would do nothing",
    async (activity, action, text) => {
      const { h } = setup();
      const { call } = await mcpClient(h.handler);

      expect(await call("polls", { activity, action })).toMatchObject({
        isError: true,
        text,
      });
    },
  );

  it("ends a poll only while it runs, and hides an ended one", async () => {
    const { h, pollsService } = setup();
    pollsService.startPoll(["tiktok"]);
    pollsService.endPoll();
    const { call } = await mcpClient(h.handler);

    expect((await call("polls", { action: "end" })).isError).toBe(true);
    expect((await call("polls", { action: "cancel" })).isError).toBe(false);
    expect(pollsService.state().poll).toBeNull();
  });

  it("lists the past winners and clears them", async () => {
    const { h, pollsService } = setup();
    pollsService.setSettings(
      PollsSettingsSchema.parse({ giveaway: { winners: 2 } }),
    );
    await pollsService.loadWinners("main.json");
    pollsService.openGiveaway();
    for (const handle of ["ana", "bo"]) {
      pollsService.chat({
        user: { username: `${handle} name`, handle, profilePictures: [] },
        comment: { content: "!join", emotes: [], lang: "en" },
      });
    }
    await pollsService.drawGiveaway();
    const { call } = await mcpClient(h.handler);

    const listed = await call("list", {
      kind: "giveaway_winners",
      query: "@an",
    });
    expect(listed.value).toEqual({
      total: 1,
      winners: [
        {
          nickname: "ana name",
          handle: "ana",
          platform: "tiktok",
          prize: "",
          wonAt: expect.any(String),
        },
      ],
    });

    // Through the tool marked destructive, never the polls tool
    expect(
      (await call("polls", { activity: "giveaway", action: "clear_winners" }))
        .isError,
    ).toBe(true);
    expect(pollsService.winners()).toHaveLength(2);
    const cleared = await call("clear_history", { of: "winners" });
    expect(cleared).toMatchObject({ isError: false, value: "Cleared." });
    expect(pollsService.winners()).toEqual([]);
    pollsService.cancelGiveaway();
  });

  it("refuses place anywhere but a redraw, and a redraw without it", async () => {
    const { h } = setup();
    const { call } = await mcpClient(h.handler);

    const draw = await call("polls", {
      activity: "giveaway",
      action: "draw",
      place: 1,
    });
    const redraw = await call("polls", {
      activity: "giveaway",
      action: "redraw",
    });

    expect(draw.isError).toBe(true);
    expect(redraw.isError).toBe(true);
  });

  it("gives the handler's message when a giveaway can't draw", async () => {
    const { h, pollsService } = setup();
    pollsService.openGiveaway();
    const { call } = await mcpClient(h.handler);

    const res = await call("polls", { activity: "giveaway", action: "draw" });

    expect(res).toMatchObject({
      isError: true,
      text: "Nobody has joined yet.",
    });
  });

  it("shows, spins and hides the wheel", async () => {
    const { h, pollsService } = setup();
    pollsService.setSettings(
      PollsSettingsSchema.parse({
        wheel: {
          title: " Workout ",
          segments: [{ text: "Squats" }, { text: "", chance: 2 }],
        },
      }),
    );
    const { call } = await mcpClient(h.handler);

    expect(
      (await call("polls", { activity: "wheel", action: "show" })).value,
    ).toMatchObject({
      wheel: {
        title: "Workout",
        segments: [
          { number: 1, text: "Squats", chance: 1 },
          { number: 2, text: "Segment 2", chance: 2 },
        ],
        spin: null,
        waiting: 0,
      },
      results: [],
    });
    const spun = await call("polls", { activity: "wheel", action: "spin" });
    expect(spun.value).toMatchObject({
      wheel: { spin: { by: null, via: "button" }, waiting: 0 },
    });
    expect(
      (await call("polls", { activity: "wheel", action: "hide" })).value,
    ).toMatchObject({ wheel: null });
  });

  it("refuses a spin past the most that wait", async () => {
    const { h, pollsService } = setup();
    pollsService.showWheel();
    onTestFinished(() => pollsService.hideWheel());
    // One turns, the rest wait
    for (let i = 0; i <= WHEEL_MAX_WAITING; i++) pollsService.spinWheel();
    const { call } = await mcpClient(h.handler);

    const res = await call("polls", { activity: "wheel", action: "spin" });

    expect(res).toMatchObject({
      isError: true,
      text: "50 spins wait already, the most it keeps: spin once some have turned.",
    });
  });

  it("sets every annotation", () => {
    const tool = REGISTRY.tools.find((t) => t.name === "polls");

    expect(tool?.annotations).toEqual({
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    });
  });

  describe("the polls section", () => {
    it("saves its settings through SET_POLLS_SETTINGS", async () => {
      const { h, pollsService, storeManagerService } = setup();
      const { call } = await mcpClient(h.handler);

      const res = await call("update_settings", {
        section: "polls",
        changes: {
          look: { anchor: "bottom" },
          poll: {
            tiktok: { mode: "gifts", chosen: [{ gift: 5655, votes: 2 }] },
            twitch: { mode: "both", rate: { every: 100, votes: 1 } },
            options: [
              { text: "A", gifts: [{ gift: 5655 }] },
              { text: "B", gifts: [{ gift: 6369, votes: 10 }] },
            ],
          },
        },
      });

      expect(res.value).toEqual({ saved: true });
      expect(storeManagerService.updateProfileData).toHaveBeenCalledOnce();
      expect(pollsService.settings()).toMatchObject({
        look: { anchor: "bottom", size: 100 },
        poll: {
          question: "Which game?",
          tiktok: { mode: "gifts", chosen: [{ gift: 5655, votes: 2 }] },
          twitch: { mode: "both", rate: { every: 100, votes: 1 } },
          options: [
            { text: "A", gifts: [{ gift: 5655, votes: 1 }] },
            { text: "B", gifts: [{ gift: 6369, votes: 10 }] },
          ],
        },
      });
      expect(
        (await call("get_settings", { section: "polls" })).value,
      ).toMatchObject({ values: { look: { anchor: "bottom" } } });
    });

    it("saves and reads the giveaway's and the wheel's options", async () => {
      const { h, pollsService } = setup();
      const { call } = await mcpClient(h.handler);
      const changes = {
        giveaway: {
          draw: "eliminations",
          draw_seconds: 20,
          result_seconds: 30,
          auto_draw: true,
          skip_winners: true,
          help: "Type it to win",
          show_joins: false,
        },
        wheel: {
          title: "Workout",
          remove: true,
          spin_seconds: 10,
          result_seconds: 2,
          only_spinning: true,
          show_help: false,
        },
        look: { show_total: false },
      };

      const res = await call("update_settings", { section: "polls", changes });

      expect(res.value).toEqual({ saved: true });
      expect(pollsService.settings()).toMatchObject(changes);
      expect(
        (await call("get_settings", { section: "polls" })).value,
      ).toMatchObject({ values: changes });

      const long = await call("update_settings", {
        section: "polls",
        changes: { giveaway: { draw_seconds: 61 } },
      });
      expect(long.isError).toBe(true);
    });

    it("refuses a gift the picker doesn't offer", async () => {
      const { h, storeManagerService } = setup();
      const { call } = await mcpClient(h.handler);

      const res = await call("update_settings", {
        section: "polls",
        changes: {
          poll: {
            options: [
              { text: "A", gifts: [{ gift: 5655 }] },
              { text: "B", gifts: [{ gift: 1 }] },
            ],
          },
        },
      });

      expect(res.isError).toBe(true);
      expect(res.text).toContain("Unknown gifts: 1.");
      expect(storeManagerService.updateProfileData).not.toHaveBeenCalled();

      // The chosen gifts too
      const chosen = await call("update_settings", {
        section: "polls",
        changes: {
          poll: { tiktok: { counts: "chosen", chosen: [{ gift: 2 }] } },
        },
      });
      expect(chosen.isError).toBe(true);
      expect(chosen.text).toContain("Unknown gifts: 2.");
      expect(storeManagerService.updateProfileData).not.toHaveBeenCalled();
    });

    it("refuses a gift twice in one list, not on two options", async () => {
      const { h, storeManagerService } = setup();
      const { call } = await mcpClient(h.handler);

      const res = await call("update_settings", {
        section: "polls",
        changes: {
          poll: {
            tiktok: {
              chosen: [
                { gift: 5655 },
                { gift: 6369 },
                { gift: 5655, votes: 3 },
              ],
            },
          },
        },
      });
      const option = await call("update_settings", {
        section: "polls",
        changes: {
          poll: {
            options: [
              { text: "A", gifts: [{ gift: 6369 }, { gift: 6369 }] },
              { text: "B" },
            ],
          },
        },
      });

      expect(res.isError).toBe(true);
      expect(res.text).toContain("Listed twice: 5655.");
      expect(option.text).toContain("Listed twice: 6369.");
      expect(storeManagerService.updateProfileData).not.toHaveBeenCalled();

      // On two options it's start that refuses it
      const shared = await call("update_settings", {
        section: "polls",
        changes: {
          poll: {
            options: [
              { text: "A", gifts: [{ gift: 6369 }] },
              { text: "B", gifts: [{ gift: 6369 }] },
            ],
          },
        },
      });
      expect(shared.value).toEqual({ saved: true });
    });

    it("refuses an unknown or repeated gift on the wheel", async () => {
      const { h, storeManagerService } = setup();
      const { call } = await mcpClient(h.handler);

      const unknown = await call("update_settings", {
        section: "polls",
        changes: { wheel: { tiktok: [{ gift: 3 }] } },
      });
      const twice = await call("update_settings", {
        section: "polls",
        changes: { wheel: { tiktok: [{ gift: 5655 }, { gift: 5655 }] } },
      });

      expect(unknown.text).toContain("Unknown gifts: 3.");
      expect(twice.text).toContain("Listed twice: 5655.");
      expect(storeManagerService.updateProfileData).not.toHaveBeenCalled();

      const saved = await call("update_settings", {
        section: "polls",
        changes: {
          giveaway: { prize: "A hoodie", roles: ["follower"] },
          wheel: { tiktok: [{ gift: 6369, spins: 3 }], reward: "Spin" },
        },
      });
      expect(saved.value).toEqual({ saved: true });
    });

    it("gives no defaults while the profile hasn't loaded", async () => {
      // Startup couldn't read the profile, and it still can't be read
      const storeManagerService = {
        getProfileData: vi.fn(async () => null),
        updateProfileData: vi.fn(async () => true),
      };
      const h = createHandler(
        { pollsService: new PollsService(), storeManagerService },
        { stack: polls },
      );
      const { call } = await mcpClient(h.handler);

      const read = await call("get_settings", { section: "polls" });
      const write = await call("update_settings", {
        section: "polls",
        changes: { look: { size: 150 } },
      });

      expect(read.isError).toBe(true);
      expect(write.isError).toBe(true);
      expect(storeManagerService.updateProfileData).not.toHaveBeenCalled();
    });

    it("keeps the page's save still writing", async () => {
      const { h, pollsService, storeManagerService } = setup();
      // The file write takes a moment, as on disk
      storeManagerService.updateProfileData.mockImplementation(
        () => new Promise<boolean>((resolve) => setTimeout(resolve, 30, true)),
      );
      const { call } = await mcpClient(h.handler);
      const page = PollsSettingsSchema.parse({
        poll: { question: "From the page" },
      });

      // The page's autosave, sent as the flush asks
      const saving = h.invoke(polls, APP_EVENTS.SET_POLLS_SETTINGS, {
        settings: page,
      });
      const res = await call("update_settings", {
        section: "polls",
        changes: { look: { size: 150 } },
      });
      await saving;

      expect(res.isError).toBe(false);
      expect(pollsService.settings()).toMatchObject({
        poll: { question: "From the page" },
        look: { size: 150 },
      });
    });

    it("refuses an unknown setting and a value out of range", async () => {
      const { h, storeManagerService } = setup();
      const { call } = await mcpClient(h.handler);

      const unknown = await call("update_settings", {
        section: "polls",
        changes: { look: { colour: "#ffffff" } },
      });
      const big = await call("update_settings", {
        section: "polls",
        changes: { poll: { seconds: 99_999 } },
      });

      expect(unknown.text).toContain("look.colour");
      expect(big.isError).toBe(true);
      expect(storeManagerService.updateProfileData).not.toHaveBeenCalled();
    });
  });
});
