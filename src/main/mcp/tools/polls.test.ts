import { PollsSettingsSchema } from "@/common/schemas";
import type { CustomGift } from "@/common/types";
import polls from "@/events/pages/polls";
import { PollsService } from "@/services/polls";
import { createHandler } from "@test/handler";
import { mcpClient } from "@test/mcp";
import { describe, expect, it, vi } from "vitest";
import { REGISTRY } from "../registry";

const rose: CustomGift = { value: 5655, label: "Rose", img: "r.png", coins: 1 };
const lion: CustomGift = { value: 6369, label: "Lion", img: "l.png", coins: 9 };

const setup = () => {
  const pollsService = new PollsService();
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
    ).toEqual({ poll: null });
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

  it("refuses an activity it doesn't run yet", async () => {
    const { h } = setup();
    const { call } = await mcpClient(h.handler);

    const res = await call("polls", { activity: "wheel", action: "start" });

    expect(res.isError).toBe(true);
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
