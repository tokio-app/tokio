import {
  TimerProfile,
  TimerProfileSchema,
  TimerSettings,
  TimerSettingsSchema,
} from "@/common/schemas";
import { GiftEvent, Platform, TOKIO_EVENTS, UserData } from "@/common/types";
import { defaultProfile } from "@/common/util";
import { defaultStoreData } from "@/common/util/constants/store";
import type { StoreManagerService } from "@/services/store";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  type Mock,
  vi,
} from "vitest";
import { SAVE_INTERVAL_MS, TIMER_EVENTS, TimerService } from "./index";

type TimerEvent = (typeof TIMER_EVENTS)[number];

const MIN = 60_000;

const viewer = (handle: string): UserData => ({
  username: `${handle} name`,
  handle,
  profilePictures: [],
});

const gift = (
  comboCount: number,
  repeatEnd = false,
  coins = 5,
  handle = "fan",
): GiftEvent => ({
  user: viewer(handle),
  gift: {
    id: "rose",
    name: "Rose",
    coins,
    repeatEnd,
    type: 1,
    comboCount,
    image: "",
  },
});

const like = (likeCount: number) => ({
  user: viewer("fan"),
  likeCount,
  totalLikes: likeCount,
});

const chat = (handle: string, content = "hi") => ({
  user: viewer(handle),
  comment: { content, emotes: [], lang: "en" },
});

// The chat settings: a keyword and a cooldown in seconds
const chatRule = (cooldown: number, keyword = "") => ({
  chat: { keyword, cooldown },
});

// Settings with their defaults, and only the triggers asked for adding time
const settings = (
  patch: Partial<Omit<TimerSettings, "seconds">> = {},
  seconds: Partial<TimerSettings["seconds"]> = {},
): TimerSettings =>
  TimerSettingsSchema.parse({
    start: 10,
    ...patch,
    seconds: {
      coin: 0,
      likes: 0,
      superfan: 0,
      follow: 0,
      share: 0,
      sub: 0,
      gift_sub: 0,
      bit: 0,
      kick: 0,
      superchat: 0,
      ...seconds,
    },
  });

// Hands over an event whose type is only known at runtime
const handle = (timer: TimerService, event: TimerEvent, data: any) =>
  timer.handle(event, data);

const profile = (patch: Partial<TimerProfile> = {}): TimerProfile => ({
  ...TimerProfileSchema.parse({}),
  ...patch,
});

describe("TimerService", () => {
  let timer: TimerService;
  let updateProfileData: Mock<StoreManagerService["updateProfileData"]>;
  let getProfileData: Mock<StoreManagerService["getProfileData"]>;
  // The store's active profile file
  let active: string;
  let changes: number[];

  const left = () => timer.get().state.remaining;
  const status = () => timer.get().state.status;

  // A loaded timer, started when asked
  const ready = (s: TimerSettings = settings(), start = true) => {
    timer.load(profile({ settings: s }), "stream.json");
    if (start) timer.control("start");
    changes.length = 0;
  };

  beforeEach(() => {
    vi.useFakeTimers();
    timer = new TimerService();
    updateProfileData = vi.fn(async () => true);
    getProfileData = vi.fn(async () => null);
    active = "stream.json";
    timer.initialize({
      store: {
        updateProfileData,
        getProfileData,
        getSettings: () => ({
          ...defaultStoreData.settings,
          activeProfile: { name: "Stream", file: active },
        }),
      },
    });
    changes = [];
    timer.onChange((delta) => changes.push(delta));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe("controls", () => {
    it("starts from the starting time, pauses, stops and resets", () => {
      ready(settings(), false);
      expect(timer.get().state).toEqual({
        status: "idle",
        remaining: 10 * MIN,
      });

      timer.control("start");
      vi.advanceTimersByTime(MIN);
      expect(timer.get().state).toEqual({
        status: "running",
        remaining: 9 * MIN,
      });

      timer.control("pause");
      vi.advanceTimersByTime(MIN);
      expect(timer.get().state).toEqual({
        status: "paused",
        remaining: 9 * MIN,
      });

      timer.control("start");
      vi.advanceTimersByTime(MIN);
      timer.control("stop");
      vi.advanceTimersByTime(MIN);
      expect(timer.get().state).toEqual({
        status: "stopped",
        remaining: 8 * MIN,
      });

      // Start carries on after a stop
      timer.control("start");
      expect(status()).toBe("running");

      timer.control("reset");
      expect(timer.get().state).toEqual({
        status: "idle",
        remaining: 10 * MIN,
      });
      expect(changes.every((delta) => delta === 0)).toBe(true);
    });

    it("follows the starting time while idle", () => {
      ready(settings(), false);

      timer.setSettings(settings({ start: 30 }));
      expect(left()).toBe(30 * MIN);

      timer.control("start");
      timer.setSettings(settings({ start: 5 }));
      expect(left()).toBe(30 * MIN);
    });

    it("refuses Start at 0", () => {
      ready();
      timer.adjust(-20 * MIN);
      expect(timer.get().state).toEqual({ status: "stopped", remaining: 0 });

      timer.control("start");

      expect(timer.get().state).toEqual({ status: "stopped", remaining: 0 });
    });

    it("ends at 0", () => {
      ready();

      vi.advanceTimersByTime(10 * MIN);

      expect(timer.get().state).toEqual({ status: "stopped", remaining: 0 });
      expect(changes).toEqual([0]);
    });

    it("waits for an end further than a timeout can, in steps", () => {
      // Without the save interval: 30 days of saves take seconds to run
      vi.clearAllTimers();
      ready(settings({ start: 30 * 24 * 60 }));

      vi.advanceTimersByTime(2 ** 31);
      expect(status()).toBe("running");

      vi.advanceTimersByTime(30 * 24 * 60 * MIN - 2 ** 31);
      expect(timer.get().state).toEqual({ status: "stopped", remaining: 0 });
    });

    it("ends an overdue clock before a late gift adds to it", () => {
      ready(settings({}, { coin: 60 }));
      // The end's timeout hasn't run yet, as when the event loop is busy
      vi.setSystemTime(Date.now() + 10 * MIN);
      vi.spyOn(performance, "now").mockReturnValue(
        performance.now() + 10 * MIN,
      );

      timer.handle(TOKIO_EVENTS.GIFT, gift(1, true));

      expect(timer.get().state).toEqual({ status: "stopped", remaining: 0 });
    });
  });

  describe("adding time", () => {
    it("adds time only while running or paused", () => {
      ready(settings({}, { follow: 30 }), false);
      const follow = (handle: string) =>
        timer.handle(TOKIO_EVENTS.FOLLOW, { user: viewer(handle) });

      follow("a");
      expect(left()).toBe(10 * MIN);

      timer.control("start");
      follow("b");
      expect(left()).toBe(10 * MIN + 30_000);

      timer.control("pause");
      follow("c");
      expect(left()).toBe(10 * MIN + 60_000);

      timer.control("stop");
      follow("d");
      expect(left()).toBe(10 * MIN + 60_000);
      expect(changes.filter(Boolean)).toEqual([30_000, 30_000]);
    });

    it("multiplies the seconds", () => {
      ready(settings({ multiplier: 1.5 }, { superfan: 10 }));

      timer.handle(TOKIO_EVENTS.SUPER_FAN, { user: viewer("a") });

      expect(changes).toEqual([15_000]);
    });

    it.each([
      [TOKIO_EVENTS.SUPER_FAN, "superfan", { user: viewer("a") }],
      [TOKIO_EVENTS.FOLLOW, "follow", { user: viewer("a") }],
      [TOKIO_EVENTS.SHARE, "share", { user: viewer("a"), shareCount: 1 }],
      [TOKIO_EVENTS.CHAT, "chat", chat("a")],
      [
        TOKIO_EVENTS.SUBSCRIBE,
        "sub",
        { user: viewer("a"), tier: "1000", months: 3, message: "" },
      ],
      [
        TOKIO_EVENTS.SUPER_CHAT,
        "superchat",
        { user: viewer("a"), amount: "$100.00", message: "", sticker: "" },
      ],
    ] as const)("adds the seconds of %s", (event, key, data) => {
      ready(settings({}, { [key]: 7 }));

      handle(timer, event, data);

      expect(changes).toEqual([7000]);
    });

    it("adds the seconds per gifted sub and per Bit", () => {
      ready(settings({}, { gift_sub: 60, bit: 0.5 }));

      timer.handle(TOKIO_EVENTS.GIFT_SUB, {
        user: viewer("a"),
        count: 5,
        tier: "1000",
      });
      timer.handle(TOKIO_EVENTS.CHEER, {
        user: viewer("a"),
        bits: 100,
        message: "",
      });

      expect(changes).toEqual([300_000, 50_000]);
    });

    it("adds nothing for a trigger at 0", () => {
      ready();

      for (const event of TIMER_EVENTS) {
        handle(
          timer,
          event,
          event === TOKIO_EVENTS.GIFT
            ? gift(1, true)
            : event === TOKIO_EVENTS.LIKE
              ? like(1000)
              : chat("a"),
        );
      }

      expect(changes).toEqual([]);
    });

    it("adds the coins of the gifts a streak adds, including one begun before Start", () => {
      ready(settings({}, { coin: 2 }), false);
      timer.handle(TOKIO_EVENTS.GIFT, gift(3));
      timer.control("start");
      changes.length = 0;

      timer.handle(TOKIO_EVENTS.GIFT, gift(5));
      timer.handle(TOKIO_EVENTS.GIFT, gift(5, true));
      timer.handle(TOKIO_EVENTS.GIFT, gift(1, true, -1, "other"));

      // 2 more Roses of 5 coins, 2 s each
      expect(changes).toEqual([20_000]);
    });

    it("counts Kick's Kicks per Kick, and nothing for a YouTube gift", () => {
      ready(settings({}, { coin: 2, kick: 0.5 }));
      const youtube = gift(1, true, 100, "y");

      timer.handle(TOKIO_EVENTS.KICKS, {
        user: { ...viewer("k"), platform: "kick" },
        kicks: 100,
        message: "",
      });
      timer.handle(TOKIO_EVENTS.GIFT, {
        ...youtube,
        user: { ...youtube.user, platform: "youtube" },
      });

      expect(changes).toEqual([50_000]);
    });

    it("adds the like cycles and carries the rest over", () => {
      ready(settings({}, { likes: 10, likes_every: 100 }));

      timer.handle(TOKIO_EVENTS.LIKE, like(150));
      timer.handle(TOKIO_EVENTS.LIKE, like(40));
      timer.handle(TOKIO_EVENTS.LIKE, like(220));

      expect(changes).toEqual([10_000, 30_000]);
    });

    it("adds one cycle at most for the likes kept from a higher count", () => {
      ready(settings({}, { likes: 10, likes_every: 1000 }));
      timer.handle(TOKIO_EVENTS.LIKE, like(950));
      timer.setSettings(settings({}, { likes: 10, likes_every: 10 }));
      timer.handle(TOKIO_EVENTS.LIKE, like(1));

      // The new settings push too, adding nothing
      expect(changes).toEqual([0, 10_000]);
    });

    it("adds a viewer's chat once per cooldown, and every follow and share", () => {
      ready(settings(chatRule(30), { chat: 1, follow: 5, share: 2 }));
      const share = { user: viewer("a"), shareCount: 1 };

      timer.handle(TOKIO_EVENTS.CHAT, chat("a"));
      timer.handle(TOKIO_EVENTS.CHAT, chat("a"));
      timer.handle(TOKIO_EVENTS.CHAT, chat("b"));
      timer.handle(TOKIO_EVENTS.FOLLOW, { user: viewer("a") });
      timer.handle(TOKIO_EVENTS.FOLLOW, { user: viewer("a") });
      timer.handle(TOKIO_EVENTS.SHARE, share);
      timer.handle(TOKIO_EVENTS.SHARE, share);
      expect(changes).toEqual([1000, 1000, 5000, 5000, 2000, 2000]);

      vi.advanceTimersByTime(30_000);
      timer.handle(TOKIO_EVENTS.CHAT, chat("a"));
      expect(changes.at(-1)).toBe(1000);
    });

    it("keeps a cooldown per viewer, not per handle", () => {
      ready(settings(chatRule(30), { chat: 1 }));
      const on = (platform: Platform, userId?: string) => ({
        ...chat("sam"),
        user: { ...viewer("sam"), platform, userId },
      });

      timer.handle(TOKIO_EVENTS.CHAT, on("tiktok", "1"));
      timer.handle(TOKIO_EVENTS.CHAT, on("twitch", "twitch:1"));
      timer.handle(TOKIO_EVENTS.CHAT, on("kick"));
      timer.handle(TOKIO_EVENTS.CHAT, on("youtube"));
      timer.handle(TOKIO_EVENTS.CHAT, on("twitch", "twitch:1"));

      expect(changes).toEqual([1000, 1000, 1000, 1000]);
    });

    it("adds only the chat that has the keyword, matched like chat alerts", () => {
      ready(settings(chatRule(0, "!time"), { chat: 3 }));

      timer.handle(TOKIO_EVENTS.CHAT, chat("a", "hi"));
      timer.handle(TOKIO_EVENTS.CHAT, chat("a", "go !time"));
      timer.handle(TOKIO_EVENTS.CHAT, chat("b", "!TIME please"));
      timer.handle(TOKIO_EVENTS.CHAT, chat("c", "!timeout"));

      expect(changes).toEqual([3000, 3000]);
    });

    it("doesn't start a viewer's cooldown with a message that adds nothing", () => {
      ready(settings(chatRule(30, "!time"), { chat: 3 }));

      timer.handle(TOKIO_EVENTS.CHAT, chat("a", "hi"));
      timer.handle(TOKIO_EVENTS.CHAT, chat("a", "!time"));

      expect(changes).toEqual([3000]);
    });

    it("forgets the cooldowns on Reset and on a disconnect", () => {
      ready(settings(chatRule(30), { chat: 1 }));
      timer.handle(TOKIO_EVENTS.CHAT, chat("a"));

      timer.disconnected();
      timer.control("start");
      timer.handle(TOKIO_EVENTS.CHAT, chat("a"));

      timer.control("reset");
      timer.control("start");
      timer.handle(TOKIO_EVENTS.CHAT, chat("a"));

      expect(changes.filter(Boolean)).toEqual([1000, 1000, 1000]);
    });

    it("counts every chat without a cooldown", () => {
      ready(settings(chatRule(0), { chat: 1 }));

      timer.handle(TOKIO_EVENTS.CHAT, chat("a"));
      timer.handle(TOKIO_EVENTS.CHAT, chat("a"));

      expect(changes).toEqual([1000, 1000]);
    });

    it("stops added time at the cap, without cutting the start", () => {
      ready(settings({ start: 10, cap: 11 }, { superfan: 45 }));
      const superfan = () =>
        timer.handle(TOKIO_EVENTS.SUPER_FAN, { user: viewer("a") });

      superfan();
      superfan();
      expect(left()).toBe(11 * MIN);
      expect(changes).toEqual([45_000, 15_000]);

      timer.adjust(5 * MIN);
      expect(left()).toBe(11 * MIN);

      timer.setSettings(settings({ start: 10, cap: 5 }, { superfan: 45 }));
      superfan();
      expect(left()).toBe(11 * MIN);
    });

    it("adds and removes time by hand, exactly, down to 0", () => {
      ready(settings({ multiplier: 3 }));

      timer.adjust(5 * MIN);
      expect(left()).toBe(15 * MIN);

      timer.control("pause");
      timer.adjust(-20 * MIN);
      expect(timer.get().state).toEqual({ status: "paused", remaining: 0 });
      expect(changes).toEqual([5 * MIN, 0, -15 * MIN]);
    });

    it("ends a running clock removed down to 0", () => {
      ready();

      timer.adjust(-11 * MIN);

      expect(timer.get().state).toEqual({ status: "stopped", remaining: 0 });
      expect(changes).toContain(-10 * MIN);
    });

    it("keeps the clock finite and savable after an absurd amount", async () => {
      ready();

      timer.adjust(1e306 * 1000);

      expect(Number.isFinite(left())).toBe(true);
      expect(await timer.save()).toBe(true);
      const [[{ timer: saved }]] = updateProfileData.mock.calls;
      expect(TimerProfileSchema.safeParse(saved).success).toBe(true);
    });

    it("leaves an idle clock alone", () => {
      ready(settings(), false);

      timer.adjust(MIN);

      expect(left()).toBe(10 * MIN);
      expect(changes).toEqual([]);
    });
  });

  describe("profiles and saving", () => {
    it("loads a running timer paused, with the time it had", () => {
      timer.load(
        profile({ settings: settings(), status: "running", remaining: 90_000 }),
        "stream.json",
      );

      expect(timer.get().state).toEqual({
        status: "paused",
        remaining: 90_000,
      });
      expect(changes).toEqual([0]);
    });

    it("pauses on a disconnect when pause_on_end is on", () => {
      ready();
      vi.advanceTimersByTime(MIN);

      expect(timer.disconnected()).toBe(true);
      expect(timer.get().state).toEqual({
        status: "paused",
        remaining: 9 * MIN,
      });
      expect(timer.disconnected()).toBe(false);
    });

    it("keeps running on a disconnect when pause_on_end is off", () => {
      ready(settings({ pause_on_end: false }));

      expect(timer.disconnected()).toBe(false);
      expect(status()).toBe("running");
    });

    it("saves into the file it was loaded from, as it was when asked", async () => {
      ready();
      vi.advanceTimersByTime(MIN);
      updateProfileData.mockClear();

      const saving = timer.save();
      timer.load(profile(), "other.json");
      expect(await saving).toBe(true);

      expect(updateProfileData).toHaveBeenCalledExactlyOnceWith(
        {
          timer: {
            settings: settings(),
            status: "running",
            remaining: 9 * MIN,
          },
        },
        "stream.json",
      );
    });

    it("saves nothing before a load", async () => {
      expect(await timer.save()).toBe(true);
      expect(updateProfileData).not.toHaveBeenCalled();
    });

    it("loads on a tick once the profile reads, when startup's read failed", async () => {
      const saved = profile({ settings: settings({ start: 25 }) });
      const load = vi.spyOn(timer, "load");

      await vi.advanceTimersByTimeAsync(SAVE_INTERVAL_MS);
      expect(load).not.toHaveBeenCalled();

      getProfileData.mockResolvedValue({
        ...defaultProfile,
        timer: saved,
        platforms: ["kick"],
      });
      await vi.advanceTimersByTimeAsync(SAVE_INTERVAL_MS);
      await vi.advanceTimersByTimeAsync(SAVE_INTERVAL_MS);
      // With its platforms, as a switch's load gets them
      expect(load).toHaveBeenCalledExactlyOnceWith(saved, "stream.json", [
        "kick",
      ]);
      expect(left()).toBe(25 * MIN);
      // Saved into that file from then on
      timer.control("start");
      expect(await timer.save()).toBe(true);
      expect(updateProfileData).toHaveBeenCalledWith(
        expect.anything(),
        "stream.json",
      );
    });

    it("leaves a switch's load during that read as it is", async () => {
      let read = (_: Awaited<ReturnType<typeof getProfileData>>) => {};
      getProfileData.mockReturnValue(new Promise((r) => (read = r)));

      await vi.advanceTimersByTimeAsync(SAVE_INTERVAL_MS);
      expect(getProfileData).toHaveBeenCalledOnce();
      // One read at a time
      await vi.advanceTimersByTimeAsync(SAVE_INTERVAL_MS);
      expect(getProfileData).toHaveBeenCalledOnce();

      timer.load(profile({ settings: settings({ start: 5 }) }), "other.json");
      active = "other.json";
      read({ ...defaultProfile, timer: profile() });
      await vi.advanceTimersByTimeAsync(0);
      expect(left()).toBe(5 * MIN);
      timer.control("start");
      await timer.save();
      expect(updateProfileData).toHaveBeenCalledWith(
        expect.anything(),
        "other.json",
      );
    });

    it("reports a save that failed", async () => {
      ready();
      updateProfileData.mockResolvedValueOnce(false);

      expect(await timer.save()).toBe(false);
    });

    it("tells its listener when an interval save fails", async () => {
      const failed = vi.fn();
      timer.onSaveFailed(failed);
      ready();
      updateProfileData.mockResolvedValueOnce(false);

      await vi.advanceTimersByTimeAsync(SAVE_INTERVAL_MS);
      expect(failed).toHaveBeenCalledOnce();
      await vi.advanceTimersByTimeAsync(SAVE_INTERVAL_MS);
      expect(failed).toHaveBeenCalledOnce();
    });

    it("saves on the interval only when time was added or the clock runs", async () => {
      ready(settings({}, { follow: 30 }), false);
      await vi.advanceTimersByTimeAsync(SAVE_INTERVAL_MS);
      expect(updateProfileData).not.toHaveBeenCalled();

      timer.control("start");
      await vi.advanceTimersByTimeAsync(SAVE_INTERVAL_MS);
      expect(updateProfileData).toHaveBeenCalledOnce();

      timer.control("pause");
      await timer.save();
      updateProfileData.mockClear();
      await vi.advanceTimersByTimeAsync(SAVE_INTERVAL_MS);
      expect(updateProfileData).not.toHaveBeenCalled();

      timer.handle(TOKIO_EVENTS.FOLLOW, { user: viewer("a") });
      await vi.advanceTimersByTimeAsync(SAVE_INTERVAL_MS);
      await vi.advanceTimersByTimeAsync(SAVE_INTERVAL_MS);
      expect(updateProfileData).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          timer: expect.objectContaining({
            status: "paused",
            remaining: 10 * MIN - SAVE_INTERVAL_MS + 30_000,
          }),
        }),
        "stream.json",
      );
    });

    it("saves the end of a clock that ran out", async () => {
      ready();
      vi.advanceTimersByTime(10 * MIN - 1000);
      updateProfileData.mockClear();

      await vi.advanceTimersByTimeAsync(SAVE_INTERVAL_MS);

      expect(updateProfileData).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          timer: expect.objectContaining({ status: "stopped", remaining: 0 }),
        }),
        "stream.json",
      );
    });

    it("prunes the cooldowns that ended", async () => {
      ready(settings(chatRule(1), { chat: 1 }));
      timer.handle(TOKIO_EVENTS.CHAT, chat("a"));

      await vi.advanceTimersByTimeAsync(SAVE_INTERVAL_MS);

      expect(timer["_cooldowns"].size).toBe(0);
    });
  });
});
