import { describe, expect, it } from "vitest";
import { EMOTE_TRIGGER, TOKIO_EVENTS } from "../types/connector";
import { defaultProfile } from "../util/constants/profile";
import {
  ALERT_TRIGGERS,
  GameActionSchema,
  GameStepSchema,
  Profile,
  ProfileSchema,
} from "./profile";

describe("ProfileSchema", () => {
  it("leaves out permissions for a platform it doesn't know, or for TikTok", () => {
    const saved = structuredClone(defaultProfile);
    const rules = {
      all: false,
      superfans: true,
      moderators: false,
      vips: false,
    };
    const platforms = { twitch: rules, rumble: rules, tiktok: rules };

    const { tts, music } = ProfileSchema.parse({
      ...saved,
      tts: {
        ...saved.tts,
        permissions: { ...saved.tts.permissions, platforms },
      },
      music: {
        ...saved.music,
        permissions: { ...saved.music.permissions, platforms },
      },
    });

    expect(tts.permissions.platforms).toEqual({ twitch: rules });
    expect(music.permissions.platforms).toEqual({ twitch: rules });
  });

  it("gives a profile saved before the countdown timer the timer's defaults", () => {
    const saved: Partial<Profile> = structuredClone(defaultProfile);
    delete saved.timer;

    const { timer } = ProfileSchema.parse(saved);

    expect(timer).toMatchObject({
      status: "idle",
      remaining: 0,
      settings: {
        start: 60,
        multiplier: 1,
        pause_on_end: true,
        seconds: { coin: 1, likes: 10, likes_every: 100, chat: 0 },
        look: { title: "", show_multiplier: true, accent_color: "#f43f5e" },
      },
    });
    expect(timer).toEqual(defaultProfile.timer);
  });

  it("keeps a voice's engine id, and loads voices saved without one", () => {
    const saved = structuredClone(defaultProfile);
    saved.tts.voice = {
      engine: "ElevenLabs",
      name: "My voice",
      lang: "mul",
      id: "abc123",
    };

    expect(ProfileSchema.parse(saved).tts.voice.id).toBe("abc123");
    expect(ProfileSchema.parse(defaultProfile).tts.voice).toEqual(
      defaultProfile.tts.voice,
    );
  });

  it("loads a poll dev builds saved, without what it dropped, and a profile without polls with their defaults", () => {
    const saved: Partial<Profile> = structuredClone(defaultProfile);
    const poll = {
      ...defaultProfile.polls.poll,
      votes: "gift",
      payments: { tiktok: "gift", gift_id: 5655, gift_counts: "gift" },
      options: [
        { text: "A", gift: 5655, gift_votes: 2 },
        { text: "B", gift: null },
      ],
    };

    const { polls } = ProfileSchema.parse({
      ...saved,
      polls: { ...defaultProfile.polls, poll },
    });

    expect(polls.poll).toEqual({
      ...defaultProfile.polls.poll,
      options: [
        { text: "A", gifts: [], color: null },
        { text: "B", gifts: [], color: null },
      ],
    });
    delete saved.polls;
    expect(ProfileSchema.parse(saved).polls).toEqual(defaultProfile.polls);
  });

  it("loads a Kick gift row, saved while Kicks were gifts, as a Kicks row", () => {
    const saved = structuredClone(defaultProfile);
    const kickGift = {
      type: TOKIO_EVENTS.GIFT,
      platform: "kick",
      gifts: [],
      min_coins: 100,
    };
    const tiktokGift = { type: TOKIO_EVENTS.GIFT, gifts: [5655] };
    const alert = {
      id: "a1",
      enabled: true,
      trigger: kickGift,
      also_triggers: [tiktokGift, kickGift],
      sound: null,
      volume: 100,
    };
    const action = { id: "g1", enabled: true, trigger: kickGift, steps: [] };
    Object.assign(saved.alerts, { items: [alert] });
    Object.assign(saved.games, { actions: [action] });

    const parsed = ProfileSchema.parse(saved);

    const kicks = {
      type: TOKIO_EVENTS.KICKS,
      platform: "kick",
      min_coins: 100,
    };
    expect(parsed.alerts.items[0].trigger).toMatchObject({
      ...kicks,
      gifts: [],
    });
    expect(parsed.alerts.items[0].also_triggers).toMatchObject([
      { type: TOKIO_EVENTS.GIFT, gifts: [5655] },
      kicks,
    ]);
    expect(parsed.games.actions[0].trigger).toMatchObject(kicks);
  });

  it("loads permissions saved before other platforms' rules with none", () => {
    const saved = structuredClone(defaultProfile);
    const permissions: Partial<Profile["tts"]["permissions"]> =
      saved.tts.permissions;
    delete permissions.platforms;
    const music: Partial<Profile["music"]["permissions"]> =
      saved.music.permissions;
    delete music.platforms;

    const parsed = ProfileSchema.parse(saved);

    expect(parsed.tts.permissions.platforms).toEqual({});
    expect(parsed.music.permissions.platforms).toEqual({});
  });

  it("fills a platform's permissions saved in part with everyone's", () => {
    const saved = structuredClone(defaultProfile);
    saved.music.permissions.platforms = {
      youtube: { all: false, superfans: true, moderators: false, vips: false },
    };
    const kick: object = { moderators: true };
    Object.assign(saved.music.permissions.platforms, { kick });

    expect(ProfileSchema.parse(saved).music.permissions.platforms).toEqual({
      youtube: { all: false, superfans: true, moderators: false, vips: false },
      kick: { all: true, superfans: false, moderators: true, vips: false },
    });
  });

  it("gives TTS settings saved before special users none", () => {
    const saved = structuredClone(defaultProfile);
    const tts: Partial<Profile["tts"]> = saved.tts;
    delete tts.user_voices;

    expect(ProfileSchema.parse(saved).tts.user_voices).toEqual([]);
  });

  it("gives a profile saved before games no game actions", () => {
    const saved: Partial<Profile> = structuredClone(defaultProfile);
    delete saved.games;

    expect(ProfileSchema.parse(saved).games).toEqual({
      actions: [],
      overlay: defaultProfile.games.overlay,
      looks: {},
    });
  });

  it("loads Roblox actions and looks, and their steps' defaults", () => {
    const saved = structuredClone(defaultProfile);
    const games: Partial<Profile["games"]> = saved.games;
    delete games.looks;
    const parsed = ProfileSchema.parse({
      ...saved,
      games: {
        ...games,
        actions: [
          {
            id: "r1",
            enabled: true,
            edition: "runner",
            trigger: { type: TOKIO_EVENTS.FOLLOW, gifts: [] },
            steps: [
              { type: "launch" },
              { type: "effect" },
              { type: "message" },
              { type: "event", event: "wall" },
            ],
          },
        ],
      },
    }).games;

    expect(parsed.looks).toEqual({});
    expect(parsed.actions[0].edition).toBe("runner");
    expect(parsed.actions[0].steps).toEqual([
      { type: "launch", height: 50 },
      { type: "effect", effect: "speed", seconds: 10 },
      { type: "message", text: "" },
      { type: "event", event: "wall", text: "" },
    ]);
    expect(
      ProfileSchema.safeParse({
        ...saved,
        games: { ...games, looks: { runner: { columns: 2 } } },
      }).data?.games.looks.runner?.columns,
    ).toBe(2);
  });

  it("loads mod game actions and looks, an amount only within bounds", () => {
    const saved = structuredClone(defaultProfile);
    const games = (step: object, looks = {}) =>
      ProfileSchema.safeParse({
        ...saved,
        games: {
          ...saved.games,
          looks,
          actions: [
            {
              id: "p1",
              enabled: true,
              edition: "playrooms",
              trigger: { type: TOKIO_EVENTS.FOLLOW, gifts: [] },
              steps: [step],
            },
          ],
        },
      }).data?.games;

    expect(games({ type: "mod", action: "sunrise" })?.actions[0]).toMatchObject(
      {
        edition: "playrooms",
        steps: [{ type: "mod", action: "sunrise", amount: 1 }],
      },
    );
    expect(
      games({ type: "mod", action: "rain_balls", amount: 100_000_000 }),
    ).toBeDefined();
    expect(
      games({ type: "mod", action: "rain_balls", amount: 100_000_001 }),
    ).toBeUndefined();
    expect(
      games({ type: "mod", action: "sunrise" }, { playrooms: { columns: 3 } })
        ?.looks.playrooms?.columns,
    ).toBe(3);
  });

  it("gives games saved before the overlay its default look", () => {
    const saved = structuredClone(defaultProfile);
    const games: Partial<Profile["games"]> = saved.games;
    delete games.overlay;

    expect(ProfileSchema.parse(saved).games.overlay).toEqual({
      layout: "list",
      format: "arrow",
      columns: 1,
      pictures_only: false,
      text_below: false,
      event_size: "small",
      count_size: "small",
      font: "",
      text_color: "#f1f5f9",
      accent_color: "#f43f5e",
      arrow_color: "#f43f5e",
    });
  });

  it("gives a look saved before the formats the arrow, in Tokio's rose", () => {
    const saved = structuredClone(defaultProfile);
    const look: Partial<Profile["games"]["overlay"]> = saved.games.overlay;
    delete look.format;
    delete look.arrow_color;

    expect(ProfileSchema.parse(saved).games.overlay).toMatchObject({
      format: "arrow",
      arrow_color: "#f43f5e",
    });
  });

  // As saved before Java and the overlay
  const oldAction = {
    id: "action-1",
    enabled: true,
    trigger: {
      type: TOKIO_EVENTS.FOLLOW,
      gifts: [],
      every_gift: false,
      emotes: [],
      keyword: "",
      user: "",
    },
    steps: [],
  };

  it("plays an alert saved before cuts whole, for anyone and any gift", () => {
    const saved = {
      ...defaultProfile,
      alerts: {
        ...defaultProfile.alerts,
        items: [
          {
            id: "alert-1",
            enabled: true,
            trigger: { ...oldAction.trigger, type: TOKIO_EVENTS.GIFT },
            sound: { name: "Ding", file: "ding.mp3" },
            media: { name: "Party", file: "party.png", duration: 5 },
            volume: 80,
          },
        ],
      },
    };

    const [alert] = ProfileSchema.parse(saved).alerts.items;

    expect(alert.sound).toEqual({
      name: "Ding",
      file: "ding.mp3",
      start: 0,
      end: null,
    });
    expect(alert.media).toMatchObject({ start: 0, end: null });
    expect(alert.trigger).toMatchObject({ min_coins: 0, roles: [] });
  });

  describe("media saved before", () => {
    const clip = { name: "Clip", file: "clip.webm", duration: 5 };
    const alert = (saved: object, volume = 80) => ({
      id: "alert-1",
      enabled: true,
      trigger: { ...oldAction.trigger, type: TOKIO_EVENTS.FOLLOW },
      sound: null,
      media: saved,
      volume,
    });
    const parse = (...items: object[]) =>
      ProfileSchema.parse({
        ...defaultProfile,
        alerts: { ...defaultProfile.alerts, items },
      }).alerts.items.map((item) => item.media);

    it("its own volume plays at the alert's", () => {
      const media = parse(alert(clip, 40), alert({ ...clip, volume: 90 }, 40));

      expect(media.map((m) => m?.volume)).toEqual([40, 90]);
    });

    it("cuts stops where its duration did, unless it matched the video", () => {
      const media = parse(
        alert(clip),
        alert({ ...clip, match_video: true }),
        alert({ ...clip, file: "party.png" }),
        alert({ ...clip, start: 1, end: null }),
      );

      expect(media.map((m) => [m?.start, m?.end])).toEqual([
        [0, 5],
        [0, null],
        [0, null],
        [1, null],
      ]);
      expect(media[1]).not.toHaveProperty("match_video");
    });
  });

  describe("alerts saved when all of them shared a queue", () => {
    const parse = (alerts: object) =>
      ProfileSchema.parse({
        ...defaultProfile,
        alerts: { ...alerts, items: [] },
      }).alerts;
    const own = { simultaneous: true, queue_length: 10_000 };

    it("take the new defaults when they had the old ones", () => {
      expect(parse({ simultaneous: false, queue_length: 100 })).toMatchObject(
        own,
      );
      expect(ProfileSchema.shape.alerts.parse(undefined)).toMatchObject(own);
    });

    it("keep what the streamer picked", () => {
      for (const picked of [
        { simultaneous: false, queue_length: 5 },
        { simultaneous: true, queue_length: 100 },
      ]) {
        expect(parse(picked)).toMatchObject(picked);
      }
    });

    it("take them once: the same picked later stays", () => {
      const now = parse({ simultaneous: false, queue_length: 100 });
      const picked = { ...now, simultaneous: false, queue_length: 100 };
      expect(parse(picked)).toEqual(picked);
    });
  });

  it("puts an alert saved before groups in none, and trims a group's name", () => {
    const item = (patch: object) => ({
      ...{ id: "a", enabled: true, sound: null, volume: 80 },
      trigger: { type: TOKIO_EVENTS.FOLLOW, gifts: [] },
      ...patch,
    });
    const { items } = ProfileSchema.shape.alerts.parse({
      items: [item({}), item({ group: " Gifts " })],
    });

    expect(items.map((a) => a.group)).toEqual(["", "Gifts"]);
  });

  it("names alerts saved before names by their place, after Room Users", () => {
    const alert = (type: string, name?: string) => ({
      id: type,
      ...(name !== undefined && { name }),
      enabled: true,
      trigger: { ...oldAction.trigger, type },
      sound: null,
      volume: 80,
    });
    const items = [
      alert(TOKIO_EVENTS.ROOM_USER),
      alert(TOKIO_EVENTS.FOLLOW),
      alert(TOKIO_EVENTS.SHARE, "Shares"),
      alert(TOKIO_EVENTS.LIKE),
    ];

    const saved = ProfileSchema.parse({
      ...defaultProfile,
      alerts: { ...defaultProfile.alerts, items },
    }).alerts.items;

    expect(saved.map((a) => a.name)).toEqual(["alert-1", "Shares", "alert-3"]);
  });

  it("makes a game action saved before Java a Bedrock one", () => {
    expect(GameActionSchema.parse(oldAction).edition).toBe("bedrock");
  });

  it("shows a game action saved before the overlay on it, without a picture", () => {
    expect(GameActionSchema.parse(oldAction).overlay).toEqual({
      show: true,
      image: null,
      picture: null,
      event: "",
      name: "",
      column: 1,
    });
  });

  it("leaves out a picture of Tokio's that only a newer one has", () => {
    const overlay = { picture: "hologram", name: "Boom" };

    expect(
      GameActionSchema.parse({ ...oldAction, overlay }).overlay,
    ).toMatchObject({ picture: null, name: "Boom" });
  });

  it("refuses more columns than the games overlay splits into", () => {
    const action = { ...oldAction, overlay: { column: 5 } };

    expect(GameActionSchema.safeParse(action).success).toBe(false);
  });

  it("refuses an overlay name longer than 40 characters", () => {
    const action = { ...oldAction, overlay: { name: "x".repeat(41) } };

    expect(GameActionSchema.safeParse(action).success).toBe(false);
  });

  it("fills a spawn step's amount and name", () => {
    const step = GameStepSchema.parse({ type: "spawn", mob: "zombie" });

    expect(step).toEqual({ type: "spawn", mob: "zombie", amount: 1, name: "" });
  });

  it("refuses a step that spawns more than the most at once", () => {
    const step = { type: "spawn", mob: "zombie", amount: 101 };

    expect(GameStepSchema.safeParse(step).success).toBe(false);
  });

  it("drops the steps of the creeper's hiss, a hazard no more", () => {
    const action = GameActionSchema.parse({
      ...oldAction,
      steps: [
        { type: "hazard", hazard: "creeper_hiss" },
        { type: "hazard", hazard: "tnt" },
      ],
    });

    expect(action.steps).toMatchObject([{ type: "hazard", hazard: "tnt" }]);
  });

  it("makes the armor sets helps no more netherite", () => {
    const action = GameActionSchema.parse({
      ...oldAction,
      steps: [{ type: "help", help: "diamond_armor" }],
    });

    expect(action.steps).toEqual([
      {
        type: "help",
        help: "netherite_armor",
        duration: 30,
        enchanted: false,
        replace: false,
      },
    ]);
  });

  it("lasts a morph until turned back unless saved with its seconds", () => {
    const step = GameStepSchema.parse({ type: "morph", mob: "zombie" });

    expect(step).toEqual({ type: "morph", mob: "zombie", seconds: null });
    for (const seconds of [0, 601, 1.5]) {
      const saved = { type: "morph", mob: "zombie", seconds };
      expect(GameStepSchema.safeParse(saved).success).toBe(false);
    }
    expect(GameStepSchema.parse({ type: "unmorph" })).toEqual({
      type: "unmorph",
    });
  });

  it("takes the Tokio mod's hazards", () => {
    for (const hazard of [
      "meteor",
      "laser",
      "super_laser",
      "super_duper_laser",
    ]) {
      expect(GameStepSchema.parse({ type: "hazard", hazard })).toMatchObject({
        hazard,
        amount: 1,
      });
    }
  });

  it("digs holes 10 blocks deep unless saved deeper, up to 64", () => {
    expect(
      GameStepSchema.parse({ type: "hazard", hazard: "hole" }),
    ).toMatchObject({ depth: 10 });
    for (const depth of [0, 65, 2.5]) {
      const saved = { type: "hazard", hazard: "hole", depth };
      expect(GameStepSchema.safeParse(saved).success).toBe(false);
    }
  });

  it("refuses a hazard Tokio doesn't have", () => {
    const step = { type: "hazard", hazard: "lava" };

    expect(GameStepSchema.safeParse(step).success).toBe(false);
  });

  it("refuses a timer color that isn't a hex color", () => {
    const saved = structuredClone(defaultProfile);
    saved.timer.settings.look.clock_color = "red; background: url(x)";

    expect(ProfileSchema.safeParse(saved).success).toBe(false);
  });

  it("refuses a games overlay color that isn't a hex color", () => {
    const saved = structuredClone(defaultProfile);
    saved.games.overlay.accent_color = "red; background: url(x)";

    expect(ProfileSchema.safeParse(saved).success).toBe(false);
    saved.games.overlay.accent_color = "#f43f5e";
    saved.games.overlay.arrow_color = "red; background: url(x)";
    expect(ProfileSchema.safeParse(saved).success).toBe(false);
  });
});

describe("ALERT_TRIGGERS", () => {
  it("lists the live events but Room Users, without the internal ones", () => {
    for (const internal of [
      TOKIO_EVENTS.CONNECTED,
      TOKIO_EVENTS.DISCONNECTED,
      TOKIO_EVENTS.MUSIC_PROCCESS_ENDED,
      TOKIO_EVENTS.ROOM_USER,
    ]) {
      expect(ALERT_TRIGGERS).not.toContain(internal);
    }
    expect(ALERT_TRIGGERS).toContain(TOKIO_EVENTS.GIFT);
    expect(ALERT_TRIGGERS).toContain(TOKIO_EVENTS.MUSIC_CHANGE);
  });

  it("puts Emote right after Chat, the event it comes from", () => {
    const chat = ALERT_TRIGGERS.indexOf(TOKIO_EVENTS.CHAT);

    expect(ALERT_TRIGGERS[chat + 1]).toBe(EMOTE_TRIGGER);
    expect(ALERT_TRIGGERS.filter((t) => t === EMOTE_TRIGGER)).toHaveLength(1);
  });
});
