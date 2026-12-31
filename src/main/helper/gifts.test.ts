import {
  GOAL_TRIGGER,
  Profile,
  ProfileSchema,
  StudioOverlaySchema,
} from "@/common/schemas";
import {
  APP_EVENTS_RESPONSE,
  FEEDBACK_CODES,
  TOKIO_EVENTS,
} from "@/common/types";
import {
  defaultProfile,
  newStudioElement,
  newStudioGroup,
} from "@/common/util";
import { createHandler } from "@test/handler";
import { describe, expect, it, vi } from "vitest";
import { sendGamesOverlay } from "./games";
import { giftsFetched, refreshTikTokGifts, usesTikTok } from "./gifts";
import { sendStudioOverlays } from "./studio";

vi.mock("./games", () => ({ sendGamesOverlay: vi.fn(async () => {}) }));
vi.mock("./studio", () => ({ sendStudioOverlays: vi.fn(async () => {}) }));

const rose = { id: 5655, name: "Rose", coins: 1, image: "rose.png" };
const overlayRose = { value: 5655, label: "Rose", img: "rose.png", coins: 1 };
const overlayLion = { value: 6369, label: "Lion", img: "lion.png", coins: 9 };

function setup() {
  const connectorService = {
    fetchGifts: vi.fn(async () => ({ success: true, data: [rose] })),
  };
  const overlayService = {
    refreshGifts: vi.fn(
      async (_gifts: unknown, _shown?: ReadonlySet<number>) => {},
    ),
    getGifts: vi.fn(async () => [overlayRose]),
    getCustomGifts: vi.fn(async () => [overlayLion]),
  };
  // One gift picked, in a group, and one that shows what's sent
  const gift = (picked: number | null) => ({
    ...newStudioElement("gift", "portrait"),
    gift: picked,
  });
  const overlay = StudioOverlaySchema.parse({
    id: "6f1d2c1e-4b5a-4c3d-9e8f-0a1b2c3d4e5f",
    name: "Main",
    items: [
      { ...newStudioGroup("G"), elements: [gift(5655)] },
      gift(null),
      newStudioElement("text", "portrait"),
    ],
  });
  const storeManagerService = {
    getStudio: vi.fn(() => [overlay]),
    getProfileData: vi.fn(async (): Promise<Profile | null> => defaultProfile),
  };
  const h = createHandler({
    connectorService,
    overlayService,
    storeManagerService,
  });
  return { h, connectorService, overlayService, storeManagerService };
}

describe("refreshTikTokGifts", () => {
  it("updates the overlays and the open pages with TikTok's gifts", async () => {
    const { h, overlayService } = setup();

    await refreshTikTokGifts(h.handler);

    // With the ones Overlay Studio shows, to keep if TikTok dropped them
    expect(overlayService.refreshGifts).toHaveBeenCalledExactlyOnceWith(
      [overlayRose],
      new Set([5655]),
    );
    expect(sendGamesOverlay).toHaveBeenCalledWith(h.handler);
    expect(sendStudioOverlays).toHaveBeenCalledWith(h.handler);
    expect(h.pushed(APP_EVENTS_RESPONSE.GET_GIFTS)).toEqual([
      { data: [overlayRose] },
    ]);
    expect(h.pushed(APP_EVENTS_RESPONSE.CUSTOM_GIFTS)).toEqual([
      { data: [overlayLion] },
    ]);
  });

  it("keeps the gifts Overlay Studio's triggers pick", async () => {
    const { h, overlayService, storeManagerService } = setup();
    const trigger = (gift: number) => ({
      type: TOKIO_EVENTS.GIFT,
      gifts: [gift],
    });
    const text = newStudioElement("text", "portrait");
    storeManagerService.getStudio.mockReturnValue([
      StudioOverlaySchema.parse({
        id: "6f1d2c1e-4b5a-4c3d-9e8f-0a1b2c3d4e5f",
        counters: [{ name: "roses", trigger: trigger(1) }],
        items: [
          {
            ...newStudioGroup("G"),
            trigger: trigger(2),
            elements: [{ ...text, trigger: trigger(3) }],
          },
          {
            ...text,
            id: "other",
            trigger: { type: GOAL_TRIGGER, number: "likes", goal: 5 },
            also_triggers: [trigger(4)],
          },
        ],
      }),
    ]);

    await refreshTikTokGifts(h.handler);

    expect(overlayService.refreshGifts).toHaveBeenCalledExactlyOnceWith(
      [overlayRose],
      new Set([1, 2, 3, 4]),
    );
  });

  it("keeps the gifts the profile's alerts, game actions, polls and wheel pick", async () => {
    const { h, overlayService, storeManagerService } = setup();
    const trigger = (...gifts: number[]) => ({
      type: TOKIO_EVENTS.GIFT,
      gifts,
    });
    const { games, polls } = defaultProfile;
    storeManagerService.getProfileData.mockResolvedValue(
      ProfileSchema.parse({
        ...defaultProfile,
        alerts: {
          ...defaultProfile.alerts,
          items: [
            {
              id: "a",
              name: "A",
              enabled: true,
              trigger: trigger(1, 2),
              also_triggers: [trigger(3)],
              sound: null,
              media: null,
              volume: 100,
            },
          ],
        },
        games: {
          ...games,
          actions: [{ id: "g", enabled: true, trigger: trigger(4), steps: [] }],
        },
        polls: {
          ...polls,
          poll: {
            ...polls.poll,
            options: [{ gifts: [{ gift: 5 }] }, { gifts: [{ gift: 6 }] }],
            tiktok: { chosen: [{ gift: 7 }] },
          },
          wheel: { ...polls.wheel, tiktok: [{ gift: 8 }] },
        },
      }),
    );

    await refreshTikTokGifts(h.handler);

    expect(overlayService.refreshGifts).toHaveBeenCalledExactlyOnceWith(
      [overlayRose],
      new Set([5655, 1, 2, 3, 4, 5, 6, 7, 8]),
    );
  });

  it("asks TikTok once a run, however many times it's called", async () => {
    const { h, connectorService } = setup();

    await Promise.all([
      refreshTikTokGifts(h.handler),
      refreshTikTokGifts(h.handler),
    ]);
    await refreshTikTokGifts(h.handler);

    expect(connectorService.fetchGifts).toHaveBeenCalledOnce();
  });

  it("doesn't ask again after startup fetched them", async () => {
    const { h, connectorService } = setup();

    giftsFetched(h.handler);
    await refreshTikTokGifts(h.handler);

    expect(connectorService.fetchGifts).not.toHaveBeenCalled();
  });

  it("asks again next time when TikTok sent none, without a notice", async () => {
    const { h, connectorService, overlayService } = setup();
    connectorService.fetchGifts.mockResolvedValueOnce({
      success: false,
      data: [],
    });

    await refreshTikTokGifts(h.handler);
    expect(overlayService.refreshGifts).not.toHaveBeenCalled();
    expect(h.notices).toEqual([]);

    await refreshTikTokGifts(h.handler);
    expect(connectorService.fetchGifts).toHaveBeenCalledTimes(2);
    expect(overlayService.refreshGifts).toHaveBeenCalledOnce();
  });

  it("warns when the new gifts can't be saved, and tries again next time", async () => {
    const { h, connectorService, overlayService } = setup();
    overlayService.refreshGifts.mockRejectedValueOnce(new Error("EACCES"));

    await refreshTikTokGifts(h.handler);

    expect(h.notices).toEqual([
      expect.objectContaining({
        level: "warning",
        source: "overlays",
        code: FEEDBACK_CODES.GIFTS_FETCH_FAILED,
      }),
    ]);
    await refreshTikTokGifts(h.handler);
    expect(connectorService.fetchGifts).toHaveBeenCalledTimes(2);
  });
});

describe("usesTikTok", () => {
  it("is a profile with TikTok among its platforms", () => {
    expect(usesTikTok(["kick", "tiktok"])).toBe(true);
    expect(usesTikTok(["twitch", "youtube", "kick"])).toBe(false);
  });
});
