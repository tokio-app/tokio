import { PollsSettingsSchema } from "@/common/schemas";
import {
  APP_EVENTS,
  APP_EVENTS_RESPONSE,
  FEEDBACK_CODES,
  type Platform,
  type UserData,
} from "@/common/types";
import { setLanguage } from "@/helper/i18n";
import { PollsService } from "@/services/polls";
import { createHandler } from "@test/handler";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { z } from "zod";
import polls from "./polls";

type PollInput = NonNullable<z.input<typeof PollsSettingsSchema>["poll"]>;

type PollsInput = z.input<typeof PollsSettingsSchema>;

// The default draw's
const DRAW_MS = PollsSettingsSchema.parse({}).giveaway.draw_seconds * 1000;

const settingsWith = (poll: PollInput = {}, rest: PollsInput = {}) =>
  PollsSettingsSchema.parse({
    poll: { options: [{ text: "Minecraft" }, { text: "Roblox" }], ...poll },
    ...rest,
  });

const setup = ({
  saved = true,
  winnersSaved = true,
  poll = {},
  rest = {},
  platforms = ["tiktok"],
}: {
  saved?: boolean;
  winnersSaved?: boolean;
  poll?: PollInput;
  rest?: PollsInput;
  platforms?: Platform[];
} = {}) => {
  const pollsService = new PollsService();
  const saveFile = vi.fn(async () => winnersSaved);
  pollsService.initialize({
    folder: "winners",
    json: {
      loadOr: async <T>(_path: string, _schema: unknown, empty: T) => empty,
      saveFile,
    },
  });
  pollsService.load(settingsWith(poll, rest));
  let file = "stream.json";
  const storeManagerService = {
    getActiveProfileFile: () => file,
    getProfileData: async () => ({ platforms }),
    updateProfileData: vi.fn(
      async (..._args: [object, string?]): Promise<boolean> => saved,
    ),
  };
  const h = createHandler({ pollsService, storeManagerService });
  return {
    h,
    pollsService,
    storeManagerService,
    saveFile,
    switchTo: (next: string) => (file = next),
  };
};

const joined = (pollsService: PollsService, handle: string) => {
  const user: UserData = { username: handle, handle, profilePictures: [] };
  pollsService.chat({
    user,
    comment: { content: "!join", emotes: [], lang: "en" },
  });
};

describe("polls events", () => {
  it("replies the settings and what runs on GET_POLLS", async () => {
    const { h, pollsService } = setup({ poll: { seconds: 0 } });
    pollsService.startPoll(["tiktok"]);

    await h.invoke(polls, APP_EVENTS.GET_POLLS);

    expect(h.replies(APP_EVENTS_RESPONSE.POLLS)).toEqual([
      {
        success: true,
        data: {
          settings: pollsService.settings(),
          state: pollsService.state(),
          winners: [],
        },
      },
    ]);
    expect(pollsService.state().poll).not.toBeNull();
    expect(h.notices).toEqual([]);
  });

  it("loads the profile's settings once it reads, refusing edits till then", async () => {
    // Startup couldn't read the profile, so nothing loaded them
    const pollsService = new PollsService();
    const saved = settingsWith({ question: "Saved" });
    const storeManagerService = {
      getActiveProfileFile: () => "stream.json",
      getProfileData: vi.fn(async () => null as { polls: typeof saved } | null),
      updateProfileData: vi.fn(async () => true),
    };
    const h = createHandler({ pollsService, storeManagerService });

    await h.invoke(polls, APP_EVENTS.SET_POLLS_SETTINGS, {
      settings: settingsWith({ question: "Defaults plus an edit" }),
    });
    expect(storeManagerService.updateProfileData).not.toHaveBeenCalled();
    expect(h.notices).toEqual([
      expect.objectContaining({ code: FEEDBACK_CODES.SETTINGS_SAVE_FAILED }),
    ]);

    storeManagerService.getProfileData.mockResolvedValue({ polls: saved });
    await h.invoke(polls, APP_EVENTS.GET_POLLS);

    expect(h.replies(APP_EVENTS_RESPONSE.POLLS).at(-1)).toMatchObject({
      success: true,
      data: { settings: saved },
    });
    expect(pollsService.settings()).toBe(saved);
  });

  describe("SET_POLLS_SETTINGS", () => {
    it("saves them to the active profile, then holds them", async () => {
      const { h, pollsService, storeManagerService } = setup();
      const settings = settingsWith({ question: "Which game?" });

      await h.invoke(polls, APP_EVENTS.SET_POLLS_SETTINGS, { settings });

      expect(storeManagerService.updateProfileData).toHaveBeenCalledWith(
        { polls: settings },
        "stream.json",
      );
      expect(pollsService.settings()).toEqual(settings);
      // The service's push answers it
      expect(h.replies(APP_EVENTS_RESPONSE.POLLS)).toEqual([]);
      expect(h.notices).toEqual([]);
    });

    it("lets a switch's load during the write win", async () => {
      const { h, pollsService, storeManagerService } = setup();
      const other = settingsWith({ question: "Other profile's" });
      // A switch waits for the write, then loads the new profile
      storeManagerService.updateProfileData.mockImplementation(async () => {
        pollsService.load(other);
        return true;
      });

      await h.invoke(polls, APP_EVENTS.SET_POLLS_SETTINGS, {
        settings: settingsWith({ question: "Old profile's" }),
      });

      expect(pollsService.settings()).toBe(other);
    });

    it("holds them before the write ends", async () => {
      const { h, pollsService, storeManagerService } = setup();
      let written: (saved: boolean) => void = () => {};
      storeManagerService.updateProfileData.mockImplementation(
        () => new Promise<boolean>((resolve) => (written = resolve)),
      );
      const settings = settingsWith(
        { question: "New" },
        { giveaway: { prize: "New prize" }, wheel: { title: "New wheel" } },
      );

      const saving = h.invoke(polls, APP_EVENTS.SET_POLLS_SETTINGS, {
        settings,
      });
      // What the page sends right after its save
      await h.invoke(polls, APP_EVENTS.POLL_CONTROL, { action: "start" });
      await h.invoke(polls, APP_EVENTS.GIVEAWAY_CONTROL, { action: "open" });
      await h.invoke(polls, APP_EVENTS.WHEEL_CONTROL, { action: "show" });
      written(true);
      await saving;

      const { poll, giveaway, wheel } = pollsService.state();
      expect(poll?.question).toBe("New");
      expect(giveaway?.prize).toBe("New prize");
      expect(wheel?.title).toBe("New wheel");
      pollsService.load(settings);
    });

    it("keeps a newer save's when the write fails", async () => {
      const { h, pollsService, storeManagerService } = setup();
      let failed: (saved: boolean) => void = () => {};
      storeManagerService.updateProfileData.mockImplementationOnce(
        () =>
          new Promise<boolean>((resolve) => (failed = () => resolve(false))),
      );
      const newer = settingsWith({ question: "Newer" });

      const first = h.invoke(polls, APP_EVENTS.SET_POLLS_SETTINGS, {
        settings: settingsWith({ question: "First" }),
      });
      await h.invoke(polls, APP_EVENTS.SET_POLLS_SETTINGS, { settings: newer });
      failed(false);
      await first;

      expect(pollsService.settings()).toEqual(newer);
    });

    it("replies what main holds when the profile can't be written", async () => {
      const { h, pollsService } = setup({ saved: false });
      const before = pollsService.settings();

      await h.invoke(polls, APP_EVENTS.SET_POLLS_SETTINGS, {
        settings: settingsWith({ question: "Lost" }),
      });

      expect(pollsService.settings()).toEqual(before);
      expect(h.replies(APP_EVENTS_RESPONSE.POLLS)).toEqual([
        {
          success: true,
          data: {
            settings: before,
            state: { poll: null, giveaway: null, wheel: null, results: [] },
            winners: [],
          },
        },
        expect.objectContaining({
          success: false,
          error: expect.objectContaining({
            code: FEEDBACK_CODES.SETTINGS_SAVE_FAILED,
          }),
        }),
      ]);
      expect(h.notices).toEqual([
        expect.objectContaining({ code: FEEDBACK_CODES.SETTINGS_SAVE_FAILED }),
      ]);
    });

    it("refuses settings the schema doesn't take", async () => {
      const { h, storeManagerService } = setup();

      // What a page could send, whatever the types say
      const data: any = {
        settings: { ...settingsWith(), look: { size: 999 } },
      };
      await h.invoke(polls, APP_EVENTS.SET_POLLS_SETTINGS, data);

      expect(storeManagerService.updateProfileData).not.toHaveBeenCalled();
      expect(h.replies(APP_EVENTS_RESPONSE.POLLS)).toEqual([
        expect.objectContaining({ success: false }),
      ]);
      expect(h.notices).toEqual([
        expect.objectContaining({
          code: FEEDBACK_CODES.POLLS_FAILED,
          message: "Unable to update the poll.",
        }),
      ]);
    });
  });

  describe("POLL_CONTROL", () => {
    it("starts, ends and cancels the poll", async () => {
      const { h, pollsService } = setup();

      await h.invoke(polls, APP_EVENTS.POLL_CONTROL, { action: "start" });
      expect(pollsService.state().poll).toMatchObject({ ended: false });

      await h.invoke(polls, APP_EVENTS.POLL_CONTROL, { action: "end" });
      expect(pollsService.state().poll).toMatchObject({ ended: true });

      await h.invoke(polls, APP_EVENTS.POLL_CONTROL, { action: "cancel" });
      expect(pollsService.state()).toEqual({
        poll: null,
        giveaway: null,
        wheel: null,
        results: [],
      });

      expect(h.replies(APP_EVENTS_RESPONSE.POLLS)).toEqual([]);
      expect(h.notices).toEqual([]);
    });

    const cantStart: [PollInput, string][] = [
      [
        { options: [{ text: "One" }, { text: "" }] },
        "Write at least two options.",
      ],
      [
        {
          tiktok: { mode: "gifts" },
          options: [
            { text: "A", gifts: [{ gift: 1 }] },
            { text: "B", gifts: [{ gift: 2 }, { gift: 1 }] },
          ],
        },
        "A gift can count for only one option.",
      ],
      [
        {
          tiktok: { mode: "gifts" },
          options: [{ text: "A", gifts: [{ gift: 1 }] }, { text: "B" }],
        },
        "Pick at least one gift for each option.",
      ],
      [
        { tiktok: { mode: "both", counts: "chosen" } },
        "Choose the gifts that count.",
      ],
    ];

    it.each(cantStart)(
      "warns when it can't start: %j",
      async (poll, message) => {
        const { h, pollsService } = setup({ poll });

        await h.invoke(polls, APP_EVENTS.POLL_CONTROL, { action: "start" });

        expect(pollsService.state()).toEqual({
          poll: null,
          giveaway: null,
          wheel: null,
          results: [],
        });
        expect(h.replies(APP_EVENTS_RESPONSE.POLLS)).toEqual([
          {
            success: false,
            error: { code: FEEDBACK_CODES.POLL_START_FAILED, message },
          },
        ]);
        expect(h.notices).toEqual([
          expect.objectContaining({
            level: "warning",
            code: FEEDBACK_CODES.POLL_START_FAILED,
            message,
          }),
        ]);
      },
    );

    it("checks gifts per option only on a profile with TikTok", async () => {
      const { h, pollsService } = setup({
        platforms: ["twitch", "kick"],
        poll: {
          tiktok: { mode: "gifts" },
          options: [{ text: "A" }, { text: "B" }],
        },
      });

      await h.invoke(polls, APP_EVENTS.POLL_CONTROL, { action: "start" });

      expect(pollsService.state().poll).toMatchObject({ ended: false });
      expect(h.notices).toEqual([]);
    });

    it("says why in the user's language", async () => {
      setLanguage("es-419");
      const { h } = setup({ poll: { options: [{ text: "" }, { text: "" }] } });

      await h.invoke(polls, APP_EVENTS.POLL_CONTROL, { action: "start" });

      expect(h.notices).toEqual([
        expect.objectContaining({ message: "Escribe al menos dos opciones." }),
      ]);
    });

    it("refuses an unknown action", async () => {
      const { h, pollsService } = setup();

      const data: any = { action: "pause" };
      await h.invoke(polls, APP_EVENTS.POLL_CONTROL, data);

      expect(pollsService.state()).toEqual({
        poll: null,
        giveaway: null,
        wheel: null,
        results: [],
      });
      expect(h.notices).toEqual([
        expect.objectContaining({ code: FEEDBACK_CODES.POLLS_FAILED }),
      ]);
    });
  });

  describe("GIVEAWAY_CONTROL", () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it("opens, closes, draws, redraws and cancels the giveaway", async () => {
      const { h, pollsService, saveFile } = setup({
        rest: { giveaway: { winners: 1 } },
      });
      await pollsService.loadWinners("stream.json");

      await h.invoke(polls, APP_EVENTS.GIVEAWAY_CONTROL, { action: "open" });
      expect(pollsService.state().giveaway?.phase).toBe("open");
      joined(pollsService, "ana");
      joined(pollsService, "bo");

      await h.invoke(polls, APP_EVENTS.GIVEAWAY_CONTROL, { action: "close" });
      expect(pollsService.state().giveaway?.phase).toBe("closed");

      await h.invoke(polls, APP_EVENTS.GIVEAWAY_CONTROL, { action: "draw" });
      expect(pollsService.state().giveaway?.phase).toBe("drawing");
      const [first] = pollsService.state().giveaway!.winners;
      expect(saveFile).toHaveBeenCalledOnce();

      vi.advanceTimersByTime(DRAW_MS);
      await h.invoke(polls, APP_EVENTS.GIVEAWAY_CONTROL, {
        action: "redraw",
        winner: 0,
      });
      expect(pollsService.state().giveaway?.winners[0]).not.toEqual(first);
      expect(pollsService.winners()).toHaveLength(1);

      await h.invoke(polls, APP_EVENTS.GIVEAWAY_CONTROL, { action: "cancel" });
      expect(pollsService.state().giveaway).toBeNull();

      // The POLLS push answers them, and the page shows what runs
      expect(h.replies(APP_EVENTS_RESPONSE.POLLS)).toEqual([]);
      expect(h.notices).toEqual([]);
    });

    const cantRun: ["open" | "draw", PollsInput, string][] = [
      [
        "open",
        { giveaway: { keyword: " " } },
        "Write what viewers type to join.",
      ],
      ["draw", {}, "Nobody has joined yet."],
    ];

    it.each(cantRun)(
      "warns when it can't %s",
      async (action, rest, message) => {
        const { h, pollsService } = setup({ rest });
        if (action === "draw") pollsService.openGiveaway();

        await h.invoke(polls, APP_EVENTS.GIVEAWAY_CONTROL, {
          action,
        });

        expect(h.replies(APP_EVENTS_RESPONSE.POLLS)).toEqual([
          {
            success: false,
            error: { code: FEEDBACK_CODES.GIVEAWAY_FAILED, message },
          },
        ]);
        expect(h.notices).toEqual([
          expect.objectContaining({
            level: "warning",
            code: FEEDBACK_CODES.GIVEAWAY_FAILED,
            message,
          }),
        ]);
      },
    );

    it("warns when nobody is left to redraw", async () => {
      const { h, pollsService } = setup();
      await pollsService.loadWinners("stream.json");
      pollsService.openGiveaway();
      joined(pollsService, "ana");
      await pollsService.drawGiveaway();
      vi.advanceTimersByTime(DRAW_MS);

      await h.invoke(polls, APP_EVENTS.GIVEAWAY_CONTROL, {
        action: "redraw",
        winner: 0,
      });

      expect(h.notices).toEqual([
        expect.objectContaining({
          level: "warning",
          message: "Everyone who joined has already won.",
        }),
      ]);
    });

    it("draws but says so when the winners can't be saved", async () => {
      const { h, pollsService } = setup({ winnersSaved: false });
      await pollsService.loadWinners("stream.json");
      pollsService.openGiveaway();
      joined(pollsService, "ana");

      await h.invoke(polls, APP_EVENTS.GIVEAWAY_CONTROL, { action: "draw" });

      expect(pollsService.state().giveaway?.phase).toBe("drawing");
      expect(h.notices).toEqual([
        expect.objectContaining({ code: FEEDBACK_CODES.SETTINGS_SAVE_FAILED }),
      ]);
    });

    it("refuses an unknown action and a redraw without its place", async () => {
      const { h } = setup();

      const pause: any = { action: "pause" };
      await h.invoke(polls, APP_EVENTS.GIVEAWAY_CONTROL, pause);
      await h.invoke(polls, APP_EVENTS.GIVEAWAY_CONTROL, { action: "redraw" });
      await h.invoke(polls, APP_EVENTS.GIVEAWAY_CONTROL, {
        action: "redraw",
        winner: 1.5,
      });

      expect(h.replies(APP_EVENTS_RESPONSE.POLLS)).toEqual(
        Array(3).fill(expect.objectContaining({ success: false })),
      );
      // The same failure again is dropped within the notices' window
      expect(h.notices).toEqual([
        expect.objectContaining({
          code: FEEDBACK_CODES.POLLS_FAILED,
          message: "Unable to update the giveaway.",
        }),
      ]);
    });
  });

  describe("WHEEL_CONTROL", () => {
    it("shows, spins and hides the wheel", async () => {
      vi.useFakeTimers();
      const { h, pollsService } = setup();

      await h.invoke(polls, APP_EVENTS.WHEEL_CONTROL, { action: "show" });
      expect(pollsService.state().wheel).toMatchObject({ spin: null });
      await h.invoke(polls, APP_EVENTS.WHEEL_CONTROL, { action: "spin" });
      expect(pollsService.state().wheel?.spin).toMatchObject({ via: "button" });
      await h.invoke(polls, APP_EVENTS.WHEEL_CONTROL, { action: "hide" });
      expect(pollsService.state().wheel).toBeNull();

      expect(h.replies(APP_EVENTS_RESPONSE.POLLS)).toEqual([]);
      expect(h.notices).toEqual([]);
      vi.useRealTimers();
    });

    it("refuses an unknown action", async () => {
      const { h } = setup();

      const data: any = { action: "stop" };
      await h.invoke(polls, APP_EVENTS.WHEEL_CONTROL, data);

      expect(h.notices).toEqual([
        expect.objectContaining({
          code: FEEDBACK_CODES.POLLS_FAILED,
          message: "Unable to update the wheel.",
        }),
      ]);
    });
  });

  describe("CLEAR_WINNERS", () => {
    it("forgets the profile's winners, saved", async () => {
      const { h, pollsService, saveFile } = setup();
      await pollsService.loadWinners("stream.json");
      pollsService.openGiveaway();
      joined(pollsService, "ana");
      await pollsService.drawGiveaway();
      saveFile.mockClear();

      await h.invoke(polls, APP_EVENTS.CLEAR_WINNERS);

      expect(pollsService.winners()).toEqual([]);
      expect(saveFile).toHaveBeenCalledExactlyOnceWith(
        expect.stringContaining("stream.json"),
        expect.anything(),
        { winners: [] },
      );
      expect(h.notices).toEqual([]);
    });

    it("says so when that can't be saved", async () => {
      const { h, pollsService } = setup({ winnersSaved: false });
      await pollsService.loadWinners("stream.json");

      await h.invoke(polls, APP_EVENTS.CLEAR_WINNERS);

      expect(h.replies(APP_EVENTS_RESPONSE.POLLS)).toEqual([
        expect.objectContaining({
          success: false,
          error: expect.objectContaining({
            code: FEEDBACK_CODES.SETTINGS_SAVE_FAILED,
          }),
        }),
      ]);
    });
  });
});
