import { describe, expect, it } from "vitest";
import { TOKIO_EVENTS } from "../types/connector";
import { defaultStoreData } from "../util/constants/store";
import { MOD_GAMES } from "./profile";
import { StoreZodSchema } from "./store";
import {
  STUDIO_CAMERA_MAX_LENGTH,
  STUDIO_MAX_ELEMENTS,
  STUDIO_MAX_GROUPS,
  STUDIO_MAX_GUIDES,
  STUDIO_TEXT_MAX_LENGTH,
  StoredStudioOverlaysSchema,
  StudioElementSchema,
  StudioGroupSchema,
  StudioOverlaySchema,
} from "./studio";

const ID = "8f14e45f-ceea-4672-9a8e-1b2c3d4e5f60";
const box = { x: 10, y: 20, width: 300, height: 100 };
const element = (fields: object) => ({ id: "a", ...box, ...fields });

describe("StudioElementSchema", () => {
  it("loads a Kick gift row, saved while Kicks were gifts, as a Kicks row", () => {
    const kickGift = { type: TOKIO_EVENTS.GIFT, platform: "kick", gifts: [] };

    const parsed = StudioElementSchema.parse(
      element({ kind: "text", trigger: kickGift, also_triggers: [kickGift] }),
    );

    expect(parsed.trigger).toMatchObject({
      type: TOKIO_EVENTS.KICKS,
      platform: "kick",
    });
    expect(parsed.also_triggers[0]).toMatchObject({ type: TOKIO_EVENTS.KICKS });
  });

  it("fills a text with Tokio's look and a Follow trigger", () => {
    expect(StudioElementSchema.parse(element({ kind: "text" }))).toEqual({
      id: "a",
      kind: "text",
      label: "",
      ...box,
      rotation: 0,
      flip_x: false,
      flip_y: false,
      opacity: 1,
      shadow: false,
      shadow_color: "#000000b3",
      shadow_blur: 16,
      shadow_x: 0,
      shadow_y: 8,
      blur: 0,
      locked: false,
      hidden: false,
      other: null,
      when: "always",
      trigger: expect.objectContaining({
        type: TOKIO_EVENTS.FOLLOW,
        gifts: [],
      }),
      also_triggers: [],
      delay: 0,
      likes_every: 100,
      queue_length: 0,
      seconds: 5,
      entrance: "pop",
      exit: "fade",
      animation: "bounce",
      idle: "float",
      text: "",
      font: "",
      size: 64,
      color: "#f1f5f9",
      align: "center",
      bold: true,
      halo: true,
      gradient: false,
      gradient_color: "#f43f5e",
      gradient_angle: 90,
      outline: false,
      outline_color: "#18181b",
      outline_width: 4,
      letter_spacing: 0,
      line_height: 115,
      italic: false,
      caps: false,
    });
  });

  it("keeps all of a picture with square corners, a viewer's round", () => {
    const whole = { left: 0, top: 0, right: 0, bottom: 0 };
    for (const kind of ["media", "camera", "gift", "emote", "overlay"]) {
      expect(StudioElementSchema.parse(element({ kind }))).toMatchObject({
        crop: whole,
        rounding: 0,
      });
    }
    expect(
      StudioElementSchema.parse(element({ kind: "viewer" })),
    ).toMatchObject({ crop: whole, rounding: 50 });
    // A shape or a text has neither
    expect(
      StudioElementSchema.parse(element({ kind: "shape" })),
    ).not.toHaveProperty("crop");
  });

  it("plays all of a video, looping at full volume, and refuses what can't play", () => {
    expect(StudioElementSchema.parse(element({ kind: "media" }))).toMatchObject(
      { start: 0, end: null, loop: true, volume: 100 },
    );
    const parses = (fields: object) =>
      StudioElementSchema.safeParse(element({ kind: "media", ...fields }))
        .success;

    expect(parses({ start: 1.5, end: 4, volume: 0, loop: false })).toBe(true);
    expect(parses({ start: -1 })).toBe(false);
    expect(parses({ end: -1 })).toBe(false);
    expect(parses({ volume: 101 })).toBe(false);
  });

  it("makes a shape a rectangle, and keeps a polygon's sides and a star's points to 3 to 12", () => {
    expect(StudioElementSchema.parse(element({ kind: "shape" }))).toMatchObject(
      { shape: "rectangle", sides: 3, points: 5 },
    );
    const parses = (fields: object) =>
      StudioElementSchema.safeParse(element({ kind: "shape", ...fields }))
        .success;

    expect(parses({ shape: "star", sides: 12, points: 3 })).toBe(true);
    expect(parses({ shape: "line" })).toBe(false);
    expect(parses({ sides: 2 })).toBe(false);
    expect(parses({ points: 13 })).toBe(false);
    expect(parses({ sides: 4.5 })).toBe(false);
  });

  it("refuses a crop whose sides meet, and a rounding past round", () => {
    const parses = (fields: object, kind = "media") =>
      StudioElementSchema.safeParse(element({ kind, ...fields })).success;

    expect(parses({ crop: { left: 0.4, right: 0.5, top: 0.9 } })).toBe(true);
    expect(parses({ crop: { left: 0.5, right: 0.5 } })).toBe(false);
    expect(parses({ crop: { top: 0.7, bottom: 0.4 } })).toBe(false);
    expect(parses({ crop: { left: -0.1 } })).toBe(false);
    expect(parses({ rounding: 50 })).toBe(true);
    expect(parses({ rounding: 51 })).toBe(false);
    // An embed's too
    expect(parses({ crop: { left: 0.4, right: 0.5 } }, "overlay")).toBe(true);
    expect(parses({ crop: { left: 0.5, right: 0.5 } }, "overlay")).toBe(false);
    expect(parses({ rounding: 60 }, "overlay")).toBe(false);
  });

  it("gives shapes Panel and the other kinds nothing to show", () => {
    expect(StudioElementSchema.parse(element({ kind: "shape" }))).toMatchObject(
      {
        color: "#18181b",
        radius: 24,
      },
    );
    expect(StudioElementSchema.parse(element({ kind: "media" }))).toMatchObject(
      {
        file: "",
        name: "",
      },
    );
    expect(StudioElementSchema.parse(element({ kind: "gift" }))).toMatchObject({
      gift: null,
    });
    expect(StudioElementSchema.parse(element({ kind: "emote" }))).toMatchObject(
      {
        emote: null,
      },
    );
    expect(
      StudioElementSchema.parse(element({ kind: "overlay" })),
    ).toMatchObject({
      source: null,
    });
  });

  it("fills a goal bar toward 1000 likes in Rose on Panel, a pill", () => {
    expect(StudioElementSchema.parse(element({ kind: "bar" }))).toMatchObject({
      number: "likes",
      goal: 1000,
      color: "#f43f5e",
      gradient: false,
      gradient_color: "#f1f5f9",
      track: "#18181bd9",
      rounding: 50,
      vertical: false,
    });
    for (const changes of [{ goal: 0 }, { goal: 1.5 }, { number: "{likes}" }]) {
      expect(
        StudioElementSchema.safeParse(element({ kind: "bar", ...changes }))
          .success,
      ).toBe(false);
    }
  });

  it("lists this LIVE's top 5 gifters in Paper, their values in Rose", () => {
    expect(StudioElementSchema.parse(element({ kind: "list" }))).toMatchObject({
      source: "gifters",
      rows: 5,
      font: "",
      size: 36,
      color: "#f1f5f9",
      value_color: "#f43f5e",
      pictures: true,
      gap: 16,
    });
    for (const changes of [
      { rows: 0 },
      { rows: 11 },
      { source: "likes" },
      { gap: 201 },
    ]) {
      expect(
        StudioElementSchema.safeParse(element({ kind: "list", ...changes }))
          .success,
      ).toBe(false);
    }
  });

  it("shows the default camera at 720p, and refuses another quality or a long id or name", () => {
    expect(
      StudioElementSchema.parse(element({ kind: "camera" })),
    ).toMatchObject({ camera: null, quality: "720p" });
    const parses = (fields: object) =>
      StudioElementSchema.safeParse(element({ kind: "camera", ...fields }))
        .success;
    const long = "x".repeat(STUDIO_CAMERA_MAX_LENGTH + 1);
    const most = "x".repeat(STUDIO_CAMERA_MAX_LENGTH);

    expect(
      parses({ camera: { id: most, label: most }, quality: "1080p" }),
    ).toBe(true);
    expect(parses({ quality: "4k" })).toBe(false);
    expect(parses({ camera: { id: long, label: "Desk" } })).toBe(false);
    expect(parses({ camera: { id: "a", label: long } })).toBe(false);
    expect(parses({ camera: "a" })).toBe(false);
  });

  it("plays no sound once at full volume, and takes an alert's cut sound or message", () => {
    expect(StudioElementSchema.parse(element({ kind: "sound" }))).toMatchObject(
      { sound: null, tts: null, loop: false, volume: 100 },
    );
    const parses = (fields: object) =>
      StudioElementSchema.safeParse(element({ kind: "sound", ...fields }))
        .success;
    const voice = { engine: "edge", name: "Aria", lang: "en-US" };
    const tts = (message: string) => ({ voice, message, speed: 1, pitch: 1 });

    expect(
      StudioElementSchema.parse(
        element({ kind: "sound", sound: { name: "Boom", file: "3f2a.mp3" } }),
      ),
    ).toMatchObject({
      sound: { name: "Boom", file: "3f2a.mp3", start: 0, end: null },
    });
    expect(
      parses({ sound: { name: "B", file: "a.mp3", start: 1, end: 2 } }),
    ).toBe(true);
    expect(parses({ tts: tts("x".repeat(STUDIO_TEXT_MAX_LENGTH)) })).toBe(true);
    expect(parses({ tts: tts("x".repeat(STUDIO_TEXT_MAX_LENGTH + 1)) })).toBe(
      false,
    );
    expect(parses({ tts: { ...tts("hi"), speed: 3 } })).toBe(false);
    expect(parses({ sound: { name: "B", file: "../tokio.json" } })).toBe(false);
    expect(parses({ sound: { name: "B", file: "sub/a.mp3" } })).toBe(false);
    expect(parses({ sound: { name: "B", file: "" } })).toBe(false);
    expect(parses({ volume: 101 })).toBe(false);
  });

  it("keeps an emote's picture to https", () => {
    const emote = (image: string) =>
      StudioElementSchema.safeParse(
        element({ kind: "emote", emote: { id: "1", image } }),
      ).success;

    expect(emote("https://p16.tiktokcdn.com/emote.webp")).toBe(true);
    expect(emote("http://p16.tiktokcdn.com/emote.webp")).toBe(false);
    expect(emote("javascript:alert(1)")).toBe(false);
  });

  it("takes only a media library file's bare name", () => {
    const media = (file: string) =>
      StudioElementSchema.safeParse(element({ kind: "media", file })).success;

    expect(media("3f2a.png")).toBe(true);
    expect(media("../tokio.json")).toBe(false);
    expect(media("sub/clip.mp4")).toBe(false);
    expect(media("C:\\clip.mp4")).toBe(false);
  });

  it("refuses an embed of a kind it doesn't know, or one without its id", () => {
    const embed = (source: unknown) =>
      StudioElementSchema.safeParse(element({ kind: "overlay", source }))
        .success;

    expect(embed({ type: "installed", id: "gift-jar" })).toBe(true);
    expect(embed({ type: "timer" })).toBe(true);
    expect(embed({ type: "polls" })).toBe(true);
    expect(embed({ type: "alert" })).toBe(false);
    expect(embed({ type: "page", id: "x" })).toBe(false);
  });

  it("keeps each profile's own alert in an alert's box, none in one saved before them", () => {
    const embed = (source: object) =>
      StudioElementSchema.safeParse(
        element({ kind: "overlay", source: { type: "alert", ...source } }),
      ).data;

    expect(embed({ id: "gifts" })).toMatchObject({
      source: { id: "gifts", profiles: {} },
    });
    const profiles = { "stream.json": "follows" };
    expect(embed({ id: "gifts", profiles })).toMatchObject({
      source: { id: "gifts", profiles },
    });
    expect(embed({ id: "gifts", profiles: { "a.json": "" } })).toBeUndefined();
  });

  it("takes a web page's http or https URL, or none yet", () => {
    const embed = (url: unknown) =>
      StudioElementSchema.safeParse(
        element({ kind: "overlay", source: { type: "url", url } }),
      ).success;

    expect(embed("")).toBe(true);
    expect(embed("https://example.com/chat")).toBe(true);
    expect(embed("http://192.168.1.20:8080/")).toBe(true);
    expect(embed("javascript:alert(1)")).toBe(false);
    expect(embed("file:///C:/page.html")).toBe(false);
    expect(embed("https://user:pass@example.com/")).toBe(false);
    expect(embed("http://example.com:37891/")).toBe(false);
    expect(embed("example.com")).toBe(false);
    expect(embed(undefined)).toBe(false);
  });

  it("takes any shown game's overlay, one of its columns or all of them", () => {
    const embed = (source: unknown) =>
      StudioElementSchema.safeParse(element({ kind: "overlay", source }));

    // Saved before it named its game: Minecraft's, every column
    expect(embed({ type: "games" }).data).toMatchObject({
      source: { type: "games", game: "minecraft", column: null },
    });
    for (const game of MOD_GAMES) {
      expect(embed({ type: "games", game }).data).toMatchObject({
        source: { type: "games", game, column: null },
      });
    }
    // Tokio's Roblox games are hidden for now
    expect(embed({ type: "games", game: "runner" }).success).toBe(false);
    expect(embed({ type: "games", game: "chess" }).success).toBe(false);
    expect(embed({ type: "games", column: 4 }).success).toBe(true);
    expect(embed({ type: "games", column: 5 }).success).toBe(false);
    expect(embed({ type: "games", column: 1.5 }).success).toBe(false);
  });

  it("keeps the caps", () => {
    const text = (fields: object) =>
      StudioElementSchema.safeParse(element({ kind: "text", ...fields }))
        .success;

    expect(text({ text: "a".repeat(500) })).toBe(true);
    expect(text({ text: "a".repeat(501) })).toBe(false);
    expect(text({ width: 0 })).toBe(false);
    expect(text({ seconds: 61 })).toBe(false);
    expect(text({ opacity: 1.5 })).toBe(false);
    expect(text({ rotation: -180 })).toBe(true);
    expect(text({ rotation: 181 })).toBe(false);
    expect(text({ label: "a".repeat(60) })).toBe(true);
    expect(text({ label: "a".repeat(61) })).toBe(false);
  });

  it("moves all the time, and takes every entrance, exit, animation and loop", () => {
    const moving = element({
      kind: "text",
      when: "loop",
      entrance: "slide-left",
      exit: "wipe",
      animation: "jelly",
      idle: "drift",
    });
    expect(StudioElementSchema.parse(moving)).toMatchObject(moving);
    for (const fields of [
      { when: "sometimes" },
      { exit: "explode" },
      { idle: "dance" },
    ]) {
      expect(
        StudioElementSchema.safeParse(element({ kind: "text", ...fields }))
          .success,
      ).toBe(false);
    }
  });

  it("sends back what it got, untrimmed and unrounded", () => {
    const saved = StudioElementSchema.parse(
      element({ kind: "text", text: " Thanks {username} ", x: 10.5 }),
    );

    expect(StudioElementSchema.parse(saved)).toEqual(saved);
    expect(saved).toMatchObject({ text: " Thanks {username} ", x: 10.5 });
  });
});

describe("StudioGroupSchema", () => {
  it("makes a shown, unlocked, unfolded group without elements", () => {
    expect(StudioGroupSchema.parse({ kind: "group", id: "g" })).toEqual({
      kind: "group",
      id: "g",
      name: "",
      locked: false,
      hidden: false,
      folded: false,
      rotation: 0,
      flip_x: false,
      flip_y: false,
      opacity: 1,
      other: null,
      // Always on screen, as a group was before it could react
      when: "always",
      trigger: expect.objectContaining({
        type: TOKIO_EVENTS.FOLLOW,
        gifts: [],
      }),
      also_triggers: [],
      delay: 0,
      likes_every: 100,
      queue_length: 0,
      seconds: 5,
      entrance: "pop",
      exit: "fade",
      animation: "bounce",
      idle: "float",
      elements: [],
    });
  });

  it("reacts like an element, and refuses what an element would", () => {
    const reacting = {
      kind: "group",
      id: "g",
      when: "event",
      trigger: { type: TOKIO_EVENTS.GIFT, gifts: [] },
      entrance: "drop",
      exit: "spin",
    } as const;
    expect(StudioGroupSchema.parse(reacting)).toMatchObject(reacting);
    expect(
      StudioGroupSchema.safeParse({ ...reacting, animation: "explode" })
        .success,
    ).toBe(false);
  });

  it("refuses a long name or an element it can't parse", () => {
    const group = (fields: object) =>
      StudioGroupSchema.safeParse({ kind: "group", id: "g", ...fields })
        .success;

    expect(group({ name: "a".repeat(61) })).toBe(false);
    expect(group({ elements: [element({ kind: "hologram" })] })).toBe(false);
  });
});

describe("StudioOverlaySchema", () => {
  const group = (id: string, elements: object[] = []) => ({
    kind: "group",
    id,
    elements,
  });

  it("makes a portrait overlay without items, guides or its rulers", () => {
    expect(StudioOverlaySchema.parse({ id: ID })).toEqual({
      id: ID,
      name: "",
      size: "portrait",
      both_views: false,
      sound_view: "both",
      rulers: false,
      guides: { x: [], y: [], locked: false },
      other_guides: { x: [], y: [], locked: false },
      counters: [],
      items: [],
    });
  });

  it("keeps a second view's boxes and guides as they came", () => {
    const other = {
      ...{ x: 5, y: 6, width: 7, height: 8, rotation: -30 },
      ...{ flip_x: true, flip_y: false, hidden: true },
    };
    const groupOther = {
      ...{ rotation: 45, flip_x: false, flip_y: true, hidden: false },
    };
    const overlay = StudioOverlaySchema.parse({
      id: ID,
      size: "landscape",
      both_views: true,
      other_guides: { x: [540], y: [960], locked: true },
      items: [
        {
          ...group("g", [element({ kind: "shape", other })]),
          other: groupOther,
        },
        element({ id: "b", kind: "text", other }),
      ],
    });

    expect(StudioOverlaySchema.parse(overlay)).toEqual(overlay);
    expect(overlay).toMatchObject({
      both_views: true,
      other_guides: { x: [540], y: [960], locked: true },
      items: [{ other: groupOther, elements: [{ other }] }, { other }],
    });
    // Every key, in range
    const { hidden: _, ...partial } = other;
    expect(
      StudioOverlaySchema.safeParse({
        id: ID,
        items: [element({ kind: "shape", other: partial })],
      }).success,
    ).toBe(false);
    expect(
      StudioOverlaySchema.safeParse({
        id: ID,
        items: [element({ kind: "shape", other: { ...other, width: 0 } })],
      }).success,
    ).toBe(false);
  });

  it(`keeps at most ${STUDIO_MAX_GUIDES} guides across and as many down`, () => {
    const parses = (x: number[], y: number[] = []) =>
      StudioOverlaySchema.safeParse({ id: ID, guides: { x, y } }).success;
    const guides = (count: number) =>
      Array.from({ length: count }, (_, i) => i);

    expect(parses(guides(50), guides(50))).toBe(true);
    expect(parses(guides(51))).toBe(false);
    expect(parses([], guides(51))).toBe(false);
    expect(parses([Infinity])).toBe(false);
  });

  it("holds groups and elements on their own, but no group in a group", () => {
    const parsed = StudioOverlaySchema.parse({
      id: ID,
      items: [
        element({ kind: "shape" }),
        group("g", [element({ id: "b", kind: "text" })]),
      ],
    });

    expect(parsed.items).toMatchObject([
      { id: "a", kind: "shape" },
      { id: "g", kind: "group", elements: [{ id: "b", kind: "text" }] },
    ]);
    expect(
      StudioOverlaySchema.safeParse({
        id: ID,
        items: [group("g", [group("h")])],
      }).success,
    ).toBe(false);
  });

  it("refuses an id that isn't a UUID, a long name, or one id used twice", () => {
    const parses = (items: object[]) =>
      StudioOverlaySchema.safeParse({ id: ID, items }).success;
    const shape = element({ kind: "shape" });

    expect(StudioOverlaySchema.safeParse({ id: "../x" }).success).toBe(false);
    expect(
      StudioOverlaySchema.safeParse({ id: ID, name: "a".repeat(61) }).success,
    ).toBe(false);
    expect(parses([group("g", [shape])])).toBe(true);
    // Two elements: in a group, on their own, or one of each
    expect(parses([group("g", [shape, shape])])).toBe(false);
    expect(parses([shape, shape])).toBe(false);
    expect(parses([shape, group("g", [shape])])).toBe(false);
    // Two groups, or a group and an element
    expect(parses([group("g"), group("g")])).toBe(false);
    expect(parses([group("a", [shape])])).toBe(false);
  });

  it(`holds at most ${STUDIO_MAX_GROUPS} groups and ${STUDIO_MAX_ELEMENTS} elements in all`, () => {
    const groups = (count: number) =>
      Array.from({ length: count }, (_, i) => group(`g${i}`));
    // Half on their own, half in a group
    const elements = (count: number) => [
      ...Array.from({ length: count / 2 }, (_, i) =>
        element({ id: `e${i}`, kind: "shape" }),
      ),
      group(
        "g",
        Array.from({ length: count / 2 }, (_, i) =>
          element({ id: `f${i}`, kind: "shape" }),
        ),
      ),
    ];
    const parses = (items: object[]) =>
      StudioOverlaySchema.safeParse({ id: ID, items }).success;

    expect(parses(groups(100))).toBe(true);
    expect(parses(groups(101))).toBe(false);
    expect(parses(elements(100))).toBe(true);
    expect(parses(elements(102))).toBe(false);
  });
});

describe("StoredStudioOverlaysSchema", () => {
  it("drops the elements, groups and overlays that don't parse, keeping the rest", () => {
    const stored = StoredStudioOverlaysSchema.parse([
      {
        id: ID,
        items: [
          {
            kind: "group",
            id: "g",
            elements: [
              element({ kind: "shape" }),
              element({ id: "b", kind: "hologram" }),
              element({ id: "c", kind: "text", text: 4 }),
            ],
          },
          { kind: "group", id: "m", name: 4 },
          element({ id: "d", kind: "hologram" }),
          element({ id: "e", kind: "shape" }),
        ],
      },
      { id: "not-a-uuid" },
      "junk",
    ]);

    expect(stored).toEqual([
      {
        id: ID,
        name: "",
        size: "portrait",
        both_views: false,
        sound_view: "both",
        rulers: false,
        guides: { x: [], y: [], locked: false },
        other_guides: { x: [], y: [], locked: false },
        counters: [],
        items: [
          expect.objectContaining({
            kind: "group",
            id: "g",
            elements: [expect.objectContaining({ id: "a", kind: "shape" })],
          }),
          expect.objectContaining({ id: "e", kind: "shape" }),
        ],
      },
    ]);
  });

  it("keeps a group, and its elements, whose reaction it can't read", () => {
    const [stored] = StoredStudioOverlaysSchema.parse([
      {
        id: ID,
        items: [
          {
            kind: "group",
            id: "g",
            // A newer Tokio's
            when: "sometimes",
            animation: "explode",
            queue_length: -1,
            seconds: 5,
            elements: [element({ kind: "shape" })],
          },
        ],
      },
    ]);

    expect(stored.items).toEqual([
      expect.objectContaining({
        id: "g",
        when: "always",
        animation: "bounce",
        queue_length: 0,
        seconds: 5,
        elements: [expect.objectContaining({ id: "a", kind: "shape" })],
      }),
    ]);
  });

  it("keeps an overlay whose guides it can't read, without them", () => {
    const [stored] = StoredStudioOverlaysSchema.parse([
      {
        id: ID,
        rulers: true,
        guides: { x: "540", y: [960] },
        items: [element({ kind: "shape" })],
      },
    ]);

    expect(stored.guides).toEqual({ x: [], y: [], locked: false });
    expect(stored.rulers).toBe(true);
    expect(stored.items).toHaveLength(1);
  });

  it("keeps an overlay whose other view's guides it can't read, without them", () => {
    const [stored] = StoredStudioOverlaysSchema.parse([
      {
        id: ID,
        both_views: true,
        guides: { x: [540] },
        other_guides: { x: "960" },
      },
    ]);

    expect(stored.other_guides).toEqual({ x: [], y: [], locked: false });
    expect(stored.guides).toMatchObject({ x: [540] });
    expect(stored.both_views).toBe(true);
  });

  it("keeps a group, and its elements, whose other view it can't read, and drops such an element", () => {
    const [stored] = StoredStudioOverlaysSchema.parse([
      {
        id: ID,
        both_views: true,
        items: [
          {
            kind: "group",
            id: "g",
            other: { rotation: 400 },
            elements: [
              element({ kind: "shape" }),
              element({ id: "b", kind: "shape", other: { x: 1 } }),
            ],
          },
        ],
      },
    ]);

    expect(stored.items).toEqual([
      expect.objectContaining({
        id: "g",
        other: null,
        elements: [expect.objectContaining({ id: "a", other: null })],
      }),
    ]);
  });

  it("makes each layer of an overlay saved before groups a group", () => {
    const [stored] = StoredStudioOverlaysSchema.parse([
      {
        id: ID,
        layers: [
          {
            id: "l",
            name: "Intro",
            locked: true,
            elements: [element({ kind: "shape" })],
          },
        ],
      },
    ]);

    expect(stored.items).toEqual([
      expect.objectContaining({
        kind: "group",
        id: "l",
        name: "Intro",
        locked: true,
        elements: [expect.objectContaining({ id: "a", kind: "shape" })],
      }),
    ]);
    expect(stored).not.toHaveProperty("layers");
  });

  it("loads a store saved before Overlay Studio, with no overlays", () => {
    const saved = structuredClone(defaultStoreData);
    delete (saved.settings as Partial<typeof saved.settings>).studio;

    expect(StoreZodSchema.parse(saved).settings.studio).toEqual([]);
  });

  it("loads a store whose overlays are broken without failing it", () => {
    const saved = structuredClone(defaultStoreData) as {
      settings: Record<string, unknown>;
    };
    // Saved now, and before groups
    saved.settings.studio = [
      { id: ID, items: "lots" },
      { id: ID, layers: "lots" },
    ];

    expect(StoreZodSchema.parse(saved).settings.studio).toEqual([]);
  });
});
