import { PollsSettingsSchema } from "@/common/schemas";
import {
  APP_EVENTS,
  APP_EVENTS_RESPONSE,
  FEEDBACK_CODES,
  type Platform,
} from "@/common/types";
import { setLanguage } from "@/helper/i18n";
import { PollsService } from "@/services/polls";
import { createHandler } from "@test/handler";
import { describe, expect, it, vi } from "vitest";
import type { z } from "zod";
import polls from "./polls";

type PollInput = NonNullable<z.input<typeof PollsSettingsSchema>["poll"]>;

const settingsWith = (poll: PollInput = {}) =>
  PollsSettingsSchema.parse({
    poll: { options: [{ text: "Minecraft" }, { text: "Roblox" }], ...poll },
  });

const setup = ({
  saved = true,
  poll = {},
  platforms = ["tiktok"],
}: { saved?: boolean; poll?: PollInput; platforms?: Platform[] } = {}) => {
  const pollsService = new PollsService();
  pollsService.load(settingsWith(poll));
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
    switchTo: (next: string) => (file = next),
  };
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

    it("leaves them to the profile they were saved to after a switch", async () => {
      const { h, pollsService, storeManagerService, switchTo } = setup();
      const before = pollsService.settings();
      storeManagerService.updateProfileData.mockImplementation(async () => {
        switchTo("other.json");
        return true;
      });

      await h.invoke(polls, APP_EVENTS.SET_POLLS_SETTINGS, {
        settings: settingsWith({ question: "Old profile's" }),
      });

      expect(pollsService.settings()).toBe(before);
    });

    it("replies what main holds when the profile can't be written", async () => {
      const { h, pollsService } = setup({ saved: false });
      const before = pollsService.settings();

      await h.invoke(polls, APP_EVENTS.SET_POLLS_SETTINGS, {
        settings: settingsWith({ question: "Lost" }),
      });

      expect(pollsService.settings()).toBe(before);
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
});
