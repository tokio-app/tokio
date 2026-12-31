import { describe, expect, it, vi } from "vitest";
import { TriggerSchema } from "../schemas/profile";
import {
  STUDIO_MAX_LIST_ROWS,
  StudioElement,
  StudioElementOf,
  StudioElementSchema,
  StudioGroup,
  StudioGroupSchema,
  StudioItem,
  StudioListSource,
  StudioOverlay,
  StudioSize,
  StudioOverlaySchema,
  StudioSource,
} from "../schemas/studio";
import {
  AlertTrigger,
  ChatEvent,
  EMOTE_TRIGGER,
  Platform,
  TOKIO_EVENTS,
} from "../types/connector";
import { embedSize, embedZoom } from "../studio/stage";
import { NO_MONEY } from "./format";
import {
  fillStudioText,
  counterWarning,
  goalValue,
  inView,
  isAlertEmbed,
  layoutOther,
  listInUsd,
  listRow,
  newStudioElement,
  newStudioGroup,
  OTHER_SIZE,
  otherView,
  reactsToEvents,
  resized,
  sampleDeps,
  sampleReact,
  Samples,
  sentPicture,
  settleViews,
  SAMPLE_NUMBERS,
  studioEventVariables,
  newOverlayName,
  pictureSource,
  sourceValue,
  studioItems,
  studioNumbersFor,
  studioView,
  StudioViewDeps,
  swapItem,
  testable,
  testedItems,
  testPlays,
  usesNumbers,
  whenOf,
  withSource,
} from "./studio";
import { formatStat } from "./format";
import { generateEventSample } from "./samples";

const ID = "8f14e45f-ceea-4672-9a8e-1b2c3d4e5f60";
const box = { x: 0, y: 0, width: 100, height: 100 };
const element = (id: string, fields: object): StudioElement =>
  StudioElementSchema.parse({ id, ...box, ...fields });

// An alert trigger of the type, as the schema fills one
const triggerOf = (type: AlertTrigger) =>
  TriggerSchema.parse({ type, gifts: [] });

const chat = (content: string): ChatEvent => ({
  user: { username: "Sora", handle: "sora", profilePictures: [] },
  comment: { content, emotes: [], lang: "en" },
});

const fill = (
  template: string,
  values: ChatEvent | null,
  language = "en",
  variables = ["username", "handle", "comment"],
) =>
  fillStudioText(template, {
    numbers: SAMPLE_NUMBERS,
    counters: {},
    values,
    variables,
    language,
  });

describe("fillStudioText", () => {
  it("shows the live numbers compact, in the language", () => {
    expect(fill("{likes} likes, {viewers} watching", null)).toBe(
      "12.8K likes, 236 watching",
    );
    // Spanish spaces its unit with a no-break space
    expect(fill("{likes} me gusta", null, "es-419")).toMatch(
      /^12\.8\sK me gusta$/,
    );
  });

  it("shows the Super Chats in dollars, and a dash until the rates load", () => {
    expect(fill("{coins} {kicks} {bits} {superchats} {giftsubs}", null)).toBe(
      "4.2K 1.9K 2.5K $86.50 25",
    );
    const waiting = fillStudioText("{superchats}", {
      numbers: { ...SAMPLE_NUMBERS, superchats: null },
      counters: {},
      values: null,
      variables: [],
      language: "en",
    });
    expect(waiting).toBe(NO_MONEY);
  });

  it("fills the event's values, and a comment that says {likes} stays as typed", () => {
    expect(fill("{username}: {comment} ({likes})", chat("{likes}?"))).toBe(
      "Sora: {likes}? (12.8K)",
    );
  });

  it("reads the trigger's variables empty before the first event", () => {
    expect(fill("Last: {username}{gift}", null)).toBe("Last: {gift}");
  });

  it("leaves what isn't a number or a variable", () => {
    expect(fill("{constructor} {nope}", chat("hi"))).toBe(
      "{constructor} {nope}",
    );
  });
});

describe("goalValue", () => {
  it("reads a LIVE number but uptime, then a counter, else 0", () => {
    const counters = { roses: 7, uptime: 3 };

    expect(goalValue("likes", SAMPLE_NUMBERS, counters)).toBe(12_840);
    expect(goalValue("roses", SAMPLE_NUMBERS, counters)).toBe(7);
    // Uptime only grows: a counter of that name, else nothing
    expect(goalValue("uptime", SAMPLE_NUMBERS, counters)).toBe(3);
    expect(goalValue("uptime", SAMPLE_NUMBERS, {})).toBe(0);
    // Own keys only
    expect(goalValue("constructor", SAMPLE_NUMBERS, {})).toBe(0);
    expect(goalValue("gone", SAMPLE_NUMBERS, counters)).toBe(0);
    // Super Chats before the rates load
    expect(
      goalValue("superchats", { ...SAMPLE_NUMBERS, superchats: null }, {}),
    ).toBe(0);
  });
});

describe("usesNumbers and studioEventVariables", () => {
  it("spots a live number", () => {
    expect(usesNumbers("Goal: {coins}/5000")).toBe(true);
    expect(usesNumbers("Thanks {username}")).toBe(false);
  });

  it("gives an element its trigger's variables only while it reacts", () => {
    const text = element("t", { kind: "text" });

    expect(studioEventVariables(text)).toEqual([]);
    expect(
      studioEventVariables({
        ...text,
        when: "event",
        trigger: triggerOf(TOKIO_EVENTS.GIFT),
      }),
    ).toEqual(["username", "handle", "gift", "count"]);
  });

  it("gives a text that moves all the time no event, since it has none", () => {
    const text = element("t", { kind: "text", when: "loop" });

    expect(reactsToEvents(text)).toBe(false);
    expect(studioEventVariables(text)).toEqual([]);
    expect(reactsToEvents({ ...text, when: "event" })).toBe(true);
    expect(reactsToEvents({ ...text, when: "animate" })).toBe(true);
    expect(reactsToEvents({ ...text, when: "always" })).toBe(false);
  });

  it("gives a Like no viewer or count, its likes coming from every viewer", () => {
    const text = element("t", { kind: "text" });

    expect(
      studioEventVariables({
        ...text,
        when: "event",
        trigger: triggerOf(TOKIO_EVENTS.LIKE),
      }),
    ).toEqual([]);
  });
});

describe("studioNumbersFor", () => {
  it.each([
    [
      ["tiktok"],
      ["likes", "viewers", "followers", "shares", "coins", "gifts", "uptime"],
    ],
    [["twitch"], ["viewers", "followers", "bits", "giftsubs", "uptime"]],
    [["youtube"], ["viewers", "superchats", "gifts", "giftsubs", "uptime"]],
    [["kick"], ["viewers", "kicks", "giftsubs", "uptime"]],
  ] as const)("offers on %j only what it fills", (platforms, numbers) => {
    expect(studioNumbersFor(platforms)).toEqual(numbers);
  });

  it("offers every number the platforms fill together, in their order", () => {
    expect(studioNumbersFor(["kick", "tiktok"])).toEqual([
      "likes",
      "viewers",
      "followers",
      "shares",
      "coins",
      "kicks",
      "gifts",
      "giftsubs",
      "uptime",
    ]);
  });
});

describe("studioView", () => {
  const deps = (changes: Partial<StudioViewDeps> = {}): StudioViewDeps => ({
    gifts: [
      { value: 5655, label: "Rose", img: "https://gifts/rose.png", coins: 1 },
      { value: 5655, label: "Rose", img: "https://custom/rose.png", coins: 1 },
    ],
    installed: [{ id: "gift-jar" }],
    mediaURL: (file, id) => `/alerts/media/${file}?${id}`,
    soundURL: (file, id) => `/alerts/sounds/${file}?${id}`,
    embedPath: (source) => `/${source.type}/`,
    camera: (e) => `/camera/${e.camera?.label ?? "default"}/${e.quality}`,
    text: (l) => l.text.toUpperCase(),
    viewer: () => ({ src: "", name: "Sora" }),
    sent: () => "",
    fill: () => 0.25,
    rows: () => [],
    label: (source) => source.type,
    ...changes,
  });

  // One group holding the elements
  const overlay = (elements: StudioElement[]): StudioOverlay => ({
    id: ID,
    name: "",
    size: "landscape",
    both_views: false,
    sound_view: "both",
    rulers: false,
    other_guides: { x: [], y: [], locked: false },
    guides: { x: [], y: [], locked: false },
    counters: [],
    items: [StudioGroupSchema.parse({ kind: "group", id: "l", elements })],
  });

  it("shows an embedded alert saved moving always, as the editor does", () => {
    const view = (when: string) =>
      studioView(
        overlay([
          element("a", {
            kind: "overlay",
            source: { type: "alert", id: "gifts" },
            when,
          }),
        ]),
        deps(),
      )?.layers[0].elements[0].when;

    expect(view("loop")).toBe("always");
    expect(view("animate")).toBe("always");
    expect(view("event")).toBe("event");
  });

  it("plays its sound in the view picked, an embedded alert's page muted in the other", () => {
    const alert = element("a", {
      kind: "overlay",
      source: { type: "alert", id: "a" },
    });
    // Whether each view's page plays it, and the alert's page in it
    const views = (fields: Partial<StudioOverlay>) => {
      const o = { ...overlay([alert]), both_views: true, ...fields };
      return [o, otherView(o)].map((shown) => {
        const { sound, layers } = studioView(shown, deps());
        const [embed] = layers[0].elements;
        return [sound, embed.kind === "overlay" && embed.src];
      });
    };
    const heard = [true, "/alert/"];
    const silent = [false, "/alert/?muted"];

    expect(views({})).toEqual([heard, heard]);
    expect(views({ sound_view: "landscape" })).toEqual([heard, silent]);
    expect(views({ sound_view: "portrait" })).toEqual([silent, heard]);
    // On its only canvas, whatever was picked before
    const one = views({ sound_view: "portrait", both_views: false });
    expect(one[0]).toEqual(heard);
  });

  it("resolves each kind, back to front", () => {
    const {
      width,
      height,
      layers: [{ elements: layers }],
    } = studioView(
      overlay([
        element("shape", { kind: "shape" }),
        element("text", { kind: "text", text: "hi" }),
        element("clip", {
          kind: "media",
          file: "a.MP4",
          start: 1,
          end: 3,
          loop: false,
          volume: 40,
        }),
        element("still", { kind: "media", file: "b.png" }),
        element("rose", { kind: "gift", gift: 5655 }),
        element("unknown", { kind: "gift", gift: 1 }),
        element("emote", {
          kind: "emote",
          emote: { id: "1", image: "https://e/1.webp" },
        }),
        element("viewer", { kind: "viewer", when: "event" }),
      ]),
      deps(),
    );

    expect({ width, height }).toEqual({ width: 1920, height: 1080 });
    expect(layers.map((l) => [l.id, l.z])).toEqual([
      ["shape", 0],
      ["text", 1],
      ["clip", 2],
      ["still", 3],
      ["rose", 4],
      ["unknown", 5],
      ["emote", 6],
      ["viewer", 7],
    ]);
    expect(layers[0]).toMatchObject({ color: "#18181b", radius: 24 });
    expect(layers[1]).toMatchObject({ text: "HI", size: 64, halo: true });
    expect(layers[2]).toMatchObject({
      src: "/alerts/media/a.MP4?clip",
      video: true,
      start: 1,
      end: 3,
      loop: false,
      volume: 40,
    });
    expect(layers[3]).toMatchObject({ video: false });
    expect(layers[4]).toMatchObject({ src: "https://gifts/rose.png" });
    expect(layers[5]).toMatchObject({ src: null });
    expect(layers[6]).toMatchObject({ src: "https://e/1.webp" });
    expect(layers[7]).toMatchObject({ src: "", name: "Sora", when: "event" });
  });

  it("plays a sound's cut part from its URL, or a message, which wins, with its speed and pitch", () => {
    const voice = { engine: "edge", name: "Aria", lang: "en-US" };
    const sound = { name: "Boom", file: "boom.mp3", start: 1, end: 3 };
    const {
      layers: [{ elements }],
    } = studioView(
      overlay([
        element("boom", { kind: "sound", sound, loop: true, volume: 40 }),
        element("say", {
          kind: "sound",
          sound,
          tts: { voice, message: "Hi {username}", speed: 1.5, pitch: 0.8 },
        }),
        element("none", { kind: "sound" }),
      ]),
      deps(),
    );

    expect(elements).toEqual([
      expect.objectContaining({
        kind: "sound",
        src: "/alerts/sounds/boom.mp3?boom",
        start: 1,
        end: 3,
        loop: true,
        volume: 40,
        speech: null,
      }),
      expect.objectContaining({
        src: null,
        speech: { speed: 1.5, pitch: 0.8 },
      }),
      expect.objectContaining({ src: null, start: 0, end: null, speech: null }),
    ]);
  });

  it("fills a goal bar as far as its deps say, from 0 to full", () => {
    const fills: Record<string, number> = { half: 0.5, past: 3, none: NaN };
    const {
      layers: [{ elements }],
    } = studioView(
      overlay([
        element("half", { kind: "bar", gradient: true }),
        element("past", { kind: "bar", vertical: true }),
        element("none", { kind: "bar" }),
      ]),
      deps({ fill: (e) => fills[e.id] }),
    );

    expect(elements).toMatchObject([
      {
        kind: "bar",
        fill: 0.5,
        color: "#f43f5e",
        gradient: { color: "#f1f5f9", angle: 90 },
        track: "#18181bd9",
        rounding: 50,
        vertical: false,
      },
      { fill: 1, gradient: null, vertical: true },
      { fill: 0 },
    ]);
  });

  it("keeps a list's rows, chat's newest at the bottom", () => {
    const row = (name: string) => ({
      picture: "",
      name,
      text: "",
      icon: "",
      value: "",
    });
    // Newest or biggest first, as deps give them
    const rows = () => ["a", "b", "c", "d"].map(row);
    const {
      layers: [{ elements }],
    } = studioView(
      overlay([
        element("top", { kind: "list", rows: 3 }),
        element("chat", { kind: "list", source: "chat", rows: 3 }),
      ]),
      deps({ rows }),
    );

    expect(elements[0]).toMatchObject({
      kind: "list",
      source: "gifters",
      font: "",
      size: 36,
      color: "#f1f5f9",
      value_color: "#f43f5e",
      pictures: true,
      gap: 16,
    });
    const names = (e: (typeof elements)[number]) =>
      e.kind === "list" ? e.rows.map((r) => r.name) : [];
    expect(names(elements[0])).toEqual(["a", "b", "c"]);
    expect(names(elements[1])).toEqual(["c", "b", "a"]);
  });

  it("streams a camera from where its deps say, cropped and rounded", () => {
    const camera = vi.fn((e: StudioElementOf<"camera">) =>
      e.camera ? `/camera/${e.camera.id}/${e.quality}` : null,
    );
    const crop = { left: 0.25, top: 0, right: 0.25, bottom: 0 };
    const {
      layers: [{ elements: layers }],
    } = studioView(
      overlay([
        element("desk", {
          kind: "camera",
          camera: { id: "cam-b", label: "Desk" },
          quality: "1080p",
          crop,
          rounding: 50,
        }),
        element("default", { kind: "camera" }),
      ]),
      deps({ camera }),
    );

    expect(layers[0]).toMatchObject({
      kind: "camera",
      src: "/camera/cam-b/1080p",
      crop,
      rounding: 50,
    });
    expect(layers[1]).toMatchObject({ src: null, crop: null, rounding: 0 });
    expect(camera).toHaveBeenCalledTimes(2);
  });

  it("keeps an embed that can't load in its place, with no src", () => {
    const embedPath = vi.fn((source) => `/${source.id ?? source.type}/`);
    const {
      layers: [{ elements: layers }],
    } = studioView(
      overlay([
        element("jar", {
          kind: "overlay",
          source: { type: "installed", id: "gift-jar" },
        }),
        element("gone", {
          kind: "overlay",
          source: { type: "installed", id: "removed" },
        }),
        element("timer", { kind: "overlay", source: { type: "timer" } }),
        element("none", { kind: "overlay" }),
        element("empty", { kind: "media" }),
        element("page", {
          kind: "overlay",
          source: { type: "url", url: "https://example.com/" },
        }),
        // No URL typed yet
        element("blank", { kind: "overlay", source: { type: "url", url: "" } }),
      ]),
      deps({
        embedPath: (source) =>
          source.type === "url" ? source.url : embedPath(source),
      }),
    );

    expect(layers.map((l) => ("src" in l ? l.src : undefined))).toEqual([
      "/gift-jar/",
      null,
      "/timer/",
      null,
      null,
      "https://example.com/",
      null,
    ]);
    expect(layers[1]).toMatchObject({ label: "installed", z: 1 });
    expect(layers[3]).toMatchObject({ source: null, label: "" });
    expect(layers[5]).toMatchObject({ label: "url" });
    expect(embedPath).toHaveBeenCalledTimes(2);
  });

  it("gives an embed its crop when it's cut, and none when whole", () => {
    const crop = { left: 0.25, top: 0, right: 0, bottom: 0.1 };
    const {
      layers: [{ elements }],
    } = studioView(
      overlay([
        element("whole", { kind: "overlay" }),
        element("cut", { kind: "overlay", crop, rounding: 20 }),
      ]),
      deps(),
    );

    expect(elements[0]).toMatchObject({ crop: null, rounding: 0 });
    expect(elements[1]).toMatchObject({ crop, rounding: 20 });
  });

  it("zooms no installed overlay whose info.yaml says it fills its page", () => {
    const viewport = { width: 600, height: 400 };
    const {
      layers: [{ elements }],
    } = studioView(
      overlay(
        ["fills", "sized", "unsized"].map((id) =>
          element(id, {
            kind: "overlay",
            source: { type: "installed", id },
            viewport,
          }),
        ),
      ),
      deps({
        installed: [
          { id: "fills", size: "fill" },
          { id: "sized", size: { width: 440, height: 90 } },
          { id: "unsized" },
        ],
      }),
    );

    expect(elements.map((e) => e.kind === "overlay" && e.viewport)).toEqual([
      null,
      viewport,
      viewport,
    ]);
  });

  it("zooms only the embeds that don't fill their page themselves", () => {
    const viewport = { width: 600, height: 400 };
    const {
      layers: [{ elements }],
    } = studioView(
      overlay(
        [
          { type: "installed", id: "last-gift" },
          { type: "url", url: "https://example.com/" },
          { type: "installed", id: "gift-jar" },
          { type: "timer" },
          { type: "polls" },
          { type: "games" },
          { type: "alert", id: "a" },
          null,
        ].map((source, i) =>
          element(String(i), { kind: "overlay", source, viewport }),
        ),
      ),
      deps(),
    );

    expect(elements.map((e) => e.kind === "overlay" && e.viewport)).toEqual([
      viewport,
      viewport,
      null,
      null,
      null,
      null,
      null,
      null,
    ]);
  });

  it("leaves hidden elements out, the others keeping their place", () => {
    const {
      layers: [{ elements }],
    } = studioView(
      overlay([
        element("back", { kind: "shape" }),
        element("hidden", { kind: "shape", hidden: true }),
        element("front", { kind: "shape", rotation: -45, flip_x: true }),
      ]),
      deps(),
    );

    expect(elements).toMatchObject([
      { id: "back", z: 0, rotation: 0, flip_x: false, flip_y: false },
      { id: "front", z: 2, rotation: -45, flip_x: true, flip_y: false },
    ]);
  });

  it("shows the gift its event sent on a gift element with none picked", () => {
    const {
      layers: [{ elements }],
    } = studioView(
      overlay([
        element("picked", { kind: "gift", gift: 5655 }),
        element("sent", { kind: "gift" }),
      ]),
      deps({ sent: (e) => `https://g/${e.id}.png` }),
    );

    expect(elements[0]).not.toMatchObject({ src: "https://g/picked.png" });
    expect(elements[1]).toMatchObject({ src: "https://g/sent.png" });
  });

  it("shows the emote its event sent, and a shape's fill and border or none", () => {
    const {
      layers: [{ elements }],
    } = studioView(
      overlay([
        element("sent", { kind: "emote" }),
        element("plain", { kind: "shape", color: "#112233" }),
        element("outline", {
          kind: "shape",
          fill: false,
          border: true,
          border_color: "#445566",
          border_width: 8,
        }),
      ]),
      deps({ sent: () => "https://e/1.png" }),
    );

    expect(elements).toMatchObject([
      { src: "https://e/1.png" },
      { color: "#112233", border: null },
      { color: null, border: { color: "#445566", width: 8 } },
    ]);
  });

  it("leaves hidden groups out, the others keeping their place", () => {
    const group = (id: string, hidden = false) =>
      StudioGroupSchema.parse({
        kind: "group",
        id,
        hidden,
        elements: [element(`${id}-shape`, { kind: "shape" })],
      });
    const { layers } = studioView(
      {
        ...overlay([]),
        items: [group("back"), group("middle", true), group("front")],
      },
      deps(),
    );

    expect(layers.map((l) => [l.id, l.z])).toEqual([
      ["back", 0],
      ["front", 2],
    ]);
    expect(layers[1].elements).toMatchObject([{ id: "front-shape", z: 0 }]);
  });

  it("draws an element on its own as a layer of its own, between groups", () => {
    const { layers } = studioView(
      {
        ...overlay([]),
        items: [
          StudioGroupSchema.parse({
            kind: "group",
            id: "g",
            when: "event",
            entrance: "drop",
            exit: "blur",
            elements: [element("in", { kind: "shape" })],
          }),
          element("alone", {
            kind: "shape",
            when: "loop",
            idle: "sway",
            queue_length: 4,
          }),
          element("hidden", { kind: "shape", hidden: true }),
        ],
      },
      deps(),
    );

    expect(layers).toMatchObject([
      { id: "g", z: 0, elements: [{ id: "in", z: 0 }] },
      {
        id: "alone",
        z: 1,
        elements: [{ id: "alone", z: 0, queue_length: 4 }],
      },
    ]);
    expect(layers).toHaveLength(2);
    // The group moves as a whole; the element on its own moves itself
    expect(layers[0].group).toEqual({
      when: "event",
      seconds: 5,
      queue_length: 0,
      entrance: "drop",
      exit: "blur",
      animation: "bounce",
      idle: "float",
    });
    expect(layers[1].group).toBeNull();
    expect(layers[1].elements[0]).toMatchObject({
      when: "loop",
      exit: "fade",
      idle: "sway",
    });
  });
});

describe("resized", () => {
  const OTHER = {
    ...{ x: 5, y: 5, width: 10, height: 10, rotation: 0 },
    ...{ flip_x: false, flip_y: false, hidden: false },
  };
  const jar = (patch: Partial<StudioElementOf<"overlay">> = {}) =>
    element("jar", {
      kind: "overlay",
      x: 0,
      y: 0,
      width: 720,
      height: 360,
      ...patch,
    });

  it("keeps the room an embed's page had, once: later sizes zoom from it", () => {
    const smaller = resized(jar(), { width: 360, height: 180 }, []);
    expect(smaller).toMatchObject({
      width: 360,
      viewport: { width: 720, height: 360 },
    });
    expect(resized(smaller, { width: 1440, height: 720 }, [])).toMatchObject({
      width: 1440,
      viewport: { width: 720, height: 360 },
    });
  });

  it("counts what a crop cut off as its page's", () => {
    const crop = { left: 0.5, top: 0, right: 0, bottom: 0 };
    expect(resized(jar({ crop }), { width: 100 }, [])).toMatchObject({
      viewport: { width: 1440, height: 360 },
    });
  });

  // A Last Gift needs 440 × 340, a jar draws at any size
  const official = (id: string) => ({ type: "installed" as const, id });

  it("gives an official overlay its box cuts the room it needs", () => {
    const cut = jar({ source: official("last-gift"), width: 230, height: 500 });
    expect(resized(cut, { width: 220 }, [])).toMatchObject({
      width: 220,
      viewport: { width: 440, height: 500 },
    });
    const small = { width: 230, height: 210 };
    for (const id of ["gift-jar", "an-imported-one"]) {
      const other = jar({ source: official(id), ...small });
      expect(resized(other, { width: 100 }, [])).toMatchObject({
        viewport: small,
      });
    }
  });

  it("goes by the size its info.yaml gives, before the official list's", () => {
    const small = { width: 230, height: 210 };
    const room = { width: 600, height: 400 };
    for (const id of ["last-gift", "an-imported-one"]) {
      const cut = jar({ source: official(id), ...small });
      if (cut.kind !== "overlay") throw new Error("not an embed");
      const installed = [{ id, size: room }];
      expect(resized(cut, { width: 100 }, installed)).toMatchObject({
        viewport: room,
      });
      expect(withSource(cut, official(id), installed)).toMatchObject({
        viewport: room,
      });
    }
    const jars = [{ id: "last-gift", size: "fill" as const }];
    const cut = jar({ source: official("last-gift"), ...small });
    expect(resized(cut, { width: 100 }, jars)).toMatchObject({
      viewport: small,
    });
  });

  it("shows another source uncropped, whole in both views' boxes", () => {
    const wide = { ...OTHER, width: 1000, height: 1000 };
    const crop = { left: 0.5, top: 0, right: 0, bottom: 0 };
    const viewport = { width: 9, height: 9 };
    const small = jar({ crop, viewport, width: 200, height: 200, other: wide });
    if (small.kind !== "overlay") throw new Error("not an embed");

    const gift = official("last-gift");
    expect(withSource(small, gift, [])).toEqual({
      ...small,
      source: gift,
      crop: { ...crop, left: 0 },
      viewport: { width: 440, height: 340 },
      other: { ...wide, viewport: null },
    });
    expect(withSource(small, { type: "timer" }, [])).toMatchObject({
      viewport: null,
      width: 200,
    });
  });

  it("zooms nothing when the box shrinks by the part a crop cuts", () => {
    const crop = { left: 0.5, top: 0, right: 0, bottom: 0 };
    const cropped = resized(jar(), { ...jar({ crop }), width: 360 }, []);
    if (cropped.kind !== "overlay") throw new Error("not an embed");
    expect(cropped).toMatchObject({ width: 360, crop });
    expect(embedZoom(embedSize(cropped, crop), cropped.viewport)).toBe(1);
  });

  it("leaves a move, and every other kind, as they were", () => {
    expect(resized(jar(), { x: 50, width: 720 }, [])).toEqual(jar({ x: 50 }));
    const shape = element("s", { kind: "shape" });
    expect(resized(shape, { width: 10 }, [])).toEqual({ ...shape, width: 10 });
  });

  it("loads an embed saved before zooms as it was", () => {
    const old: Record<string, unknown> = { ...jar({ other: OTHER }) };
    delete old.viewport;
    expect(StudioElementSchema.parse(old)).toEqual({ ...old, viewport: null });
    // Main would refuse every save of a page with no room
    const flat = { ...old, viewport: { width: 0, height: 100 } };
    expect(StudioElementSchema.safeParse(flat).success).toBe(false);
  });
});

describe("views", () => {
  const at = (
    id: string,
    x: number,
    y: number,
    width: number,
    height: number,
    fields: object = {},
  ) => element(id, { kind: "shape", x, y, width, height, ...fields });
  const group = (id: string, elements: StudioElement[], fields = {}) =>
    StudioGroupSchema.parse({ kind: "group", id, elements, ...fields });
  const overlay = (
    items: StudioItem[],
    fields: Partial<StudioOverlay> = {},
  ): StudioOverlay =>
    StudioOverlaySchema.parse({ id: ID, both_views: true, items, ...fields });
  // Its box on the landscape canvas, laid out from portrait
  const landscape = (e: StudioElement) => {
    const laid = layoutOther(e, "portrait");
    return laid.kind === "group" ? null : laid.other;
  };

  it("pairs each canvas with the other", () => {
    expect(OTHER_SIZE).toEqual({
      portrait: "landscape",
      landscape: "portrait",
    });
  });

  it("keeps a unit's gap to the near edge in the outer thirds, its center's share in the middle", () => {
    expect(landscape(at("a", 40, 100, 200, 100))).toMatchObject({
      x: 40,
      y: 100,
      width: 200,
      height: 100,
    });
    expect(landscape(at("a", 840, 1720, 200, 100))).toMatchObject({
      x: 1680,
      y: 880,
    });
    expect(landscape(at("a", 440, 910, 200, 100))).toMatchObject({
      x: 860,
      y: 490,
    });
  });

  it("shrinks a unit bigger than the canvas, keeping its shape", () => {
    expect(landscape(at("a", 0, 0, 1080, 1920))).toMatchObject({
      x: 656,
      y: 0,
      width: 608,
      height: 1080,
    });
  });

  it("measures a turned unit by what it covers, and copies its turn, flips and hiding", () => {
    // Turned a quarter, it's 1900 wide and 100 tall: it fits unshrunk
    expect(
      landscape(
        at("a", 490, 10, 100, 1900, {
          rotation: 90,
          flip_x: true,
          hidden: true,
        }),
      ),
    ).toEqual({
      x: 910,
      y: -410,
      width: 100,
      height: 1900,
      rotation: 90,
      flip_x: true,
      flip_y: false,
      hidden: true,
    });
  });

  it("moves a group's elements without boxes as one, and copies the group's own", () => {
    const laid = layoutOther(
      group(
        "g",
        [
          at("a", 400, 800, 100, 100),
          at("b", 580, 1020, 100, 100),
          at("c", 0, 0, 10, 10, {
            other: {
              ...{ x: 5, y: 5, width: 10, height: 10, rotation: 0 },
              ...{ flip_x: false, flip_y: false, hidden: false },
            },
          }),
        ],
        { rotation: 30, flip_y: true, hidden: true },
      ),
      "portrait",
    );
    if (laid.kind !== "group") throw new Error("not a group");
    expect(laid.other).toEqual({
      rotation: 30,
      flip_x: false,
      flip_y: true,
      hidden: true,
    });
    expect(laid.elements.map((e) => e.other)).toMatchObject([
      { x: 820, y: 380 },
      { x: 1000, y: 600 },
      { x: 5, y: 5 },
    ]);
  });

  it("never lays out a -0", () => {
    const other = landscape(at("a", -0.4, -0.4, 100, 100));
    expect(Object.is(other?.x, 0)).toBe(true);
    expect(Object.is(other?.y, 0)).toBe(true);
  });

  it("swaps every box, the group's own and the guides, and back", () => {
    const o = settleViews(
      overlay(
        [
          at("a", 40, 100, 200, 100, { flip_x: true }),
          group("g", [at("b", 400, 800, 100, 100)], { rotation: 30 }),
        ],
        {
          guides: { x: [540], y: [], locked: false },
          other_guides: { x: [960], y: [540], locked: true },
        },
      ),
    );
    const swapped = otherView(o);
    expect(swapped).toMatchObject({
      size: "landscape",
      guides: { x: [960], y: [540], locked: true },
      other_guides: { x: [540], y: [] },
      items: [
        {
          x: 40,
          y: 100,
          flip_x: true,
          other: { x: 40, y: 100, flip_x: true },
        },
        {
          rotation: 30,
          other: { rotation: 30 },
          elements: [{ x: 750, y: 428, other: { x: 400, y: 800 } }],
        },
      ],
    });
    expect(otherView(swapped)).toEqual(o);
    // Schema-shaped both ways, so main's echo deep-equals the save
    expect(StudioOverlaySchema.parse(swapped)).toEqual(swapped);
    expect(swapItem(swapItem(o.items[1], "portrait"), "landscape")).toEqual(
      o.items[1],
    );
  });

  it("lays out the missing boxes with both views, drops them with one, and settles once", () => {
    const o = overlay([at("a", 40, 100, 200, 100), group("g", [])]);
    const settled = settleViews(o);
    expect(settled.items[0]).toMatchObject({ other: { x: 40 } });
    expect(settled.items[1]).toMatchObject({ other: { rotation: 0 } });
    expect(settleViews(settled)).toEqual(settled);

    const one = settleViews({ ...settled, both_views: false });
    expect(one.items.map((item) => item.other)).toEqual([null, null]);
    expect(settleViews(one)).toEqual(one);
  });

  it("shows each view on its canvas, each hiding its own", () => {
    const deps: StudioViewDeps = {
      gifts: [],
      installed: [],
      mediaURL: () => "",
      soundURL: () => "",
      embedPath: () => "",
      camera: () => null,
      label: () => "",
      ...sampleDeps(new Samples(), "en", {}),
    };
    const other = (hidden: boolean) => ({
      ...{ x: 40, y: 100, width: 200, height: 100, rotation: 0 },
      ...{ flip_x: false, flip_y: false, hidden },
    });
    // Hidden in landscape only, and in portrait only
    const split = overlay([
      at("a", 40, 100, 200, 100, { other: other(true) }),
      at("b", 40, 100, 200, 100, { hidden: true, other: other(false) }),
    ]);

    const portrait = studioView(inView(split, "portrait"), deps);
    const landscapeView = studioView(inView(split, "landscape"), deps);
    expect(portrait).toMatchObject({ width: 1080, height: 1920 });
    expect(portrait.layers.map((l) => l.id)).toEqual(["a"]);
    expect(landscapeView).toMatchObject({ width: 1920, height: 1080 });
    expect(landscapeView.layers.map((l) => l.id)).toEqual(["b"]);
    // One view: its only canvas, whichever is asked
    const one = { ...split, both_views: false };
    expect(inView(one, "landscape")).toBe(one);
  });
});

describe("newStudioElement", () => {
  it("centers a new element on the canvas, with its own id", () => {
    const a = newStudioElement("text", "portrait");
    const b = newStudioElement("text", "portrait");

    expect(a).toMatchObject({ x: 180, y: 880, width: 720, height: 160 });
    expect(a.id).not.toBe(b.id);
    expect(StudioElementSchema.parse(a)).toEqual(a);
  });

  it("starts an official overlay as big as it draws, any other at the usual size", () => {
    const embed = (id: string) =>
      newStudioElement("overlay", "portrait", ["tiktok"], {
        type: "installed",
        id,
      });
    expect(embed("last-gift")).toMatchObject({
      source: { type: "installed", id: "last-gift" },
      ...{ x: 320, y: 790, width: 440, height: 340 },
      viewport: null,
    });
    for (const id of ["gift-jar", "an-imported-one"]) {
      expect(embed(id)).toMatchObject({ x: 180, width: 720, height: 720 });
    }
  });

  it("starts an installed overlay in the size its info.yaml gives, zoomed to fit the canvas", () => {
    const embed = (width: number, height: number, size: StudioSize) =>
      newStudioElement(
        "overlay",
        size,
        ["tiktok"],
        { type: "installed", id: "mine" },
        [{ id: "mine", size: { width, height } }],
      );
    expect(embed(500, 100, "portrait")).toMatchObject({
      ...{ x: 290, y: 910, width: 500, height: 100 },
      viewport: null,
    });
    // A full-screen one made for the other canvas
    expect(embed(1920, 1080, "landscape")).toMatchObject({
      ...{ x: 0, y: 0, width: 1920, height: 1080 },
      viewport: null,
    });
    expect(embed(1920, 1080, "portrait")).toMatchObject({
      ...{ x: 0, width: 1080, height: 608 },
      viewport: { width: 1920, height: 1080 },
    });
    // Never thinner than a box can be
    expect(embed(3840, 1, "portrait")).toMatchObject({ height: 1 });
  });

  it("starts on the profile's platforms: their event, and a list their first one's gifters", () => {
    expect(newStudioElement("text", "portrait")).toMatchObject({
      trigger: { type: TOKIO_EVENTS.FOLLOW },
    });
    expect(newStudioElement("text", "portrait", ["kick"])).toMatchObject({
      trigger: { type: TOKIO_EVENTS.SUBSCRIBE },
    });
    expect(
      newStudioElement("list", "portrait", ["twitch", "kick"]),
    ).toMatchObject({ platform: "twitch" });
    // The profile's first, in its order
    expect(
      newStudioElement("list", "portrait", ["kick", "tiktok"]),
    ).toMatchObject({ platform: "kick" });
    expect(newStudioElement("list", "portrait")).toMatchObject({
      platform: "tiktok",
    });
  });

  it("makes a viewer's picture and a gift wait for an event", () => {
    expect(newStudioElement("viewer", "landscape")).toMatchObject({
      when: "event",
      trigger: { type: TOKIO_EVENTS.FOLLOW },
    });
    // The gift a viewer sends
    expect(newStudioElement("gift", "landscape")).toMatchObject({
      gift: null,
      when: "event",
      trigger: { type: TOKIO_EVENTS.GIFT },
    });
    expect(newStudioElement("emote", "landscape")).toMatchObject({
      emote: null,
      when: "event",
      trigger: { type: EMOTE_TRIGGER },
    });
    expect(newStudioElement("shape", "landscape").when).toBe("always");
  });

  it("makes a sound play on an event, a small box with nothing picked", () => {
    expect(newStudioElement("sound", "portrait")).toMatchObject({
      kind: "sound",
      when: "event",
      trigger: { type: TOKIO_EVENTS.FOLLOW },
      width: 160,
      height: 160,
      sound: null,
      tts: null,
    });
  });
});

describe("sentPicture", () => {
  const gift = element("g", { kind: "gift" });
  const emote = (emotes: string[] = []) =>
    element("e", {
      kind: "emote",
      trigger: { type: EMOTE_TRIGGER, gifts: [], emotes },
    });
  const chat = (...ids: string[]): ChatEvent => ({
    user: { username: "Ana", handle: "ana", profilePictures: [] },
    comment: {
      content: "",
      lang: "en",
      emotes: ids.map((id, index) => ({
        emoteID: id,
        index,
        images: [`https://e/${id}.png`],
      })),
    },
  });

  it("reads the picture of the gift an event sent", () => {
    const sent = generateEventSample(TOKIO_EVENTS.GIFT).data;

    expect(sentPicture(gift, sent)).toBe(sent.gift.image);
    expect(sentPicture(gift, chat("1"))).toBe("");
    expect(sentPicture(gift, null)).toBe("");
  });

  it("reads the emote its trigger names, else the message's first", () => {
    expect(sentPicture(emote(["2"]), chat("1", "2"))).toBe("https://e/2.png");
    expect(sentPicture(emote(), chat("1", "2"))).toBe("https://e/1.png");
    expect(sentPicture(emote(), chat())).toBe("");
  });
});

describe("newStudioGroup", () => {
  it("makes an empty group with the name and its own id", () => {
    const a = newStudioGroup("Group 1");

    expect(a).toMatchObject({
      kind: "group",
      name: "Group 1",
      locked: false,
      hidden: false,
      elements: [],
    });
    expect(a.id).not.toBe(newStudioGroup("Group 1").id);
  });
});

// A new element of the kind, as the editor adds it
const made = <K extends StudioElement["kind"]>(
  kind: K,
  patch: Partial<Extract<StudioElement, { kind: K }>> = {},
) =>
  StudioElementSchema.parse({
    ...newStudioElement(kind, "portrait"),
    ...patch,
  });

describe("Samples", () => {
  it("makes each trigger's sample once, an emote's from chat", () => {
    const samples = new Samples();
    const follow = { type: TOKIO_EVENTS.FOLLOW } as const;

    expect(samples.of(follow)).toBe(samples.of(follow));
    expect(samples.of({ type: EMOTE_TRIGGER })).toMatchObject({
      comment: { emotes: expect.arrayContaining([expect.anything()]) },
    });
  });

  it("samples each row on its platform, else the profile's first sending it", () => {
    const samples = new Samples(["kick", "youtube", "twitch"]);
    const platformOf = (row: { type: AlertTrigger; platform?: Platform }) => {
      const sample = samples.of(row);
      return sample && typeof sample === "object" && "user" in sample
        ? sample.user.platform
        : undefined;
    };

    expect(platformOf({ type: TOKIO_EVENTS.CHAT })).toBe("kick");
    expect(platformOf({ type: TOKIO_EVENTS.GIFT })).toBe("youtube");
    expect(platformOf({ type: TOKIO_EVENTS.FOLLOW })).toBe("twitch");
    expect(platformOf({ type: TOKIO_EVENTS.CHAT, platform: "twitch" })).toBe(
      "twitch",
    );
    // Its own and the first row's are kept apart
    expect(
      samples.of({ type: TOKIO_EVENTS.CHAT, platform: "twitch" }),
    ).not.toBe(samples.of({ type: TOKIO_EVENTS.CHAT }));
  });

  it("plays a text with its trigger's values and a viewer with its picture", () => {
    const samples = new Samples();
    const text = made("text", { text: "Hi {username}", when: "event" });
    const viewer = made("viewer");
    const follow = samples.of({ type: TOKIO_EVENTS.FOLLOW });
    const username =
      typeof follow === "object" && follow && "user" in follow
        ? follow.user.username
        : "";

    expect(username).not.toBe("");
    expect(sampleReact(text, samples, "en", {})).toEqual({
      element: text.id,
      text: `Hi ${username}`,
    });
    expect(sampleReact(viewer, samples, "en", {})).toMatchObject({
      element: viewer.id,
      name: username,
    });
    expect(sampleReact(made("shape"), samples, "en", {})).toEqual({
      element: expect.any(String),
    });
  });

  it("takes no sample for one that moves all the time", () => {
    const samples = new Samples();
    const trigger = triggerOf(TOKIO_EVENTS.GIFT);

    const sends = made("gift", { gift: null, when: "event", trigger });
    const loops = made("gift", { gift: null, when: "loop", trigger });

    expect(sampleReact(sends, samples, "en", {}).picture).toMatch(/^https:/);
    expect(sampleReact(loops, samples, "en", {}).picture).toBe("");
  });

  it("gives a view the same samples Test plays", () => {
    const samples = new Samples();
    const deps = sampleDeps(samples, "en", {});
    const text = made("text", { text: "Hi {username} {likes}", when: "event" });
    const viewer = made("viewer");
    const gift = made("gift", {
      gift: null,
      when: "event",
      trigger: triggerOf(TOKIO_EVENTS.GIFT),
    });
    if (
      text.kind !== "text" ||
      viewer.kind !== "viewer" ||
      gift.kind !== "gift"
    ) {
      throw new Error("made the wrong kind");
    }

    expect(deps.text(text)).toBe(sampleReact(text, samples, "en", {}).text);
    expect(deps.text(text)).toContain(String(SAMPLE_NUMBERS.likes).slice(0, 2));
    expect(deps.viewer(viewer)).toEqual({
      src: sampleReact(viewer, samples, "en", {}).picture,
      name: sampleReact(viewer, samples, "en", {}).name,
    });
    expect(deps.sent(gift)).toBe(sampleReact(gift, samples, "en", {}).picture);
    expect(deps.sent(gift)).toMatch(/^https:/);
  });

  it("makes each list's rows once, values written in the language", () => {
    const samples = new Samples();
    const rows = (source: StudioListSource, language = "en") => {
      const list = made("list", { source });
      if (list.kind !== "list") throw new Error("made the wrong kind");
      return sampleDeps(samples, language, {}).rows(list);
    };

    const gifters = rows("gifters");
    expect(gifters).toHaveLength(STUDIO_MAX_LIST_ROWS);
    // The same names on every render
    expect(rows("gifters")).toEqual(gifters);
    // Biggest first
    expect(gifters.slice(0, 2).map((r) => r.value)).toEqual(["12.4K", "4.4K"]);
    expect(rows("gifters", "es-419")[0].value).toBe(
      formatStat(12_400, "es-419").short,
    );
    expect(gifters[0]).toMatchObject({ text: "", icon: "" });
    expect(gifters[0].name).not.toBe("");

    const [gift] = rows("gifts");
    expect(gift.icon).toMatch(/^https:/);
    expect(gift.value).toMatch(/^×\d/);
    expect(rows("followers")[0]).toMatchObject({ text: "", value: "" });
    const [chat] = rows("chat");
    expect(chat.text).not.toBe("");
    expect(chat.value).toBe("");
  });

  it("ranks a gifters list's own platform's gifters, in its currency", () => {
    const samples = new Samples(["kick", "youtube"]);
    const rows = (platform: Platform) => {
      const list = made("list", { source: "gifters", platform });
      if (list.kind !== "list") throw new Error("made the wrong kind");
      return sampleDeps(samples, "en", {}).rows(list);
    };

    expect(
      rows("youtube")
        .slice(0, 2)
        .map((r) => r.value),
    ).toEqual(["$124.00", "$43.84"]);
    expect(rows("kick")[0].value).toBe("12.4K");
    expect(rows("kick")).not.toEqual(rows("youtube"));
  });

  it("ranks a gifted subs list's sub gifters by their count", () => {
    const samples = new Samples(["twitch"]);
    const list = made("list", { source: "giftsubs", platform: "twitch" });
    if (list.kind !== "list") throw new Error("made the wrong kind");

    const rows = sampleDeps(samples, "en", {}).rows(list);

    expect(rows.slice(0, 3).map((r) => r.value)).toEqual(["25", "9", "5"]);
    expect(rows[0]).toMatchObject({ text: "", icon: "" });
    // Not the money list's rows
    const money = made("list", { source: "gifters", platform: "twitch" });
    if (money.kind !== "list") throw new Error("made the wrong kind");
    expect(sampleDeps(samples, "en", {}).rows(money)).not.toEqual(rows);
  });
});

describe("listRow", () => {
  it("writes a gifter's coins, and a gift's count after ×", () => {
    const entry = { picture: "", name: "Ana", text: "", icon: "", value: 1234 };

    expect(listRow(entry, "en").value).toBe("1.2K");
    expect(listRow({ ...entry, icon: "rose.png" }, "en").value).toBe("×1.2K");
    expect(listRow({ ...entry, value: null }, "en").value).toBe("");
  });

  it("writes US dollars for YouTube's top gifters only", () => {
    const entry = { picture: "", name: "Ana", text: "", icon: "", value: 57.4 };

    expect(listRow(entry, "en", true).value).toBe("$57.40");
    expect(listInUsd({ source: "gifters", platform: "youtube" })).toBe(true);
    expect(listInUsd({ source: "gifters", platform: "twitch" })).toBe(false);
    expect(listInUsd({ source: "chat", platform: "youtube" })).toBe(false);
  });
});

describe("testedItems and testable", () => {
  const overlay = (groupWhen: "event" | "animate" | "always" = "event") =>
    StudioOverlaySchema.parse({
      id: ID,
      name: "Main",
      items: [
        {
          kind: "group",
          id: "g",
          when: groupWhen,
          elements: [
            element("a", { kind: "shape", when: "event" }),
            element("b", { kind: "shape", when: "loop" }),
          ],
        },
        element("c", { kind: "shape", when: "event" }),
      ],
    });
  const ids = (items: { id: string }[]) => items.map((i) => i.id);
  const groupOf = (o: StudioOverlay) => StudioGroupSchema.parse(o.items[0]);

  it("lists the whole overlay, each group before its elements", () => {
    expect(ids(studioItems(overlay()))).toEqual(["g", "a", "b", "c"]);
    expect(ids(testedItems(overlay()))).toEqual(["g", "a", "b", "c"]);
  });

  it("lists an element alone, or a group with its elements", () => {
    expect(ids(testedItems(overlay(), "c"))).toEqual(["c"]);
    expect(ids(testedItems(overlay("always"), "g"))).toEqual(["g", "a", "b"]);
  });

  it("adds the group of an element when it waits for an event, which hides it", () => {
    expect(ids(testedItems(overlay("event"), "a"))).toEqual(["g", "a"]);
    expect(ids(testedItems(overlay("animate"), "a"))).toEqual(["a"]);
    expect(ids(testedItems(overlay("always"), "a"))).toEqual(["a"]);
  });

  it("lists nothing for an id the overlay doesn't hold", () => {
    expect(testedItems(overlay(), "nope")).toEqual([]);
  });

  it("is on for what reacts and shows, and a group with such an element", () => {
    const g = groupOf(overlay("always"));

    expect(testable(g.elements[0], g)).toBe(true);
    expect(testable(g)).toBe(true);
    // A loop and an always element wait for no event
    expect(testable(g.elements[1], g)).toBe(false);
    expect(testable({ ...g.elements[0], when: "always" }, g)).toBe(false);
  });

  it("is off for a hidden element, one in a hidden group, and a group with nothing to play", () => {
    const g = groupOf(overlay("event"));
    const [a, b] = g.elements;

    expect(testable({ ...a, hidden: true }, g)).toBe(false);
    expect(testable(a, { ...g, hidden: true })).toBe(false);
    expect(testable({ ...g, hidden: true })).toBe(false);
    expect(testable({ ...g, when: "always", elements: [b] })).toBe(false);
    expect(
      testable({ ...g, when: "always", elements: [{ ...a, hidden: true }] }),
    ).toBe(false);
  });

  it("is on for a shown sound with something to play, whatever its When", () => {
    const sound = { file: "boom.mp3", name: "Boom" };
    const tts = {
      voice: { engine: "edge", name: "Aria", lang: "en-US" },
      message: "Hi",
      speed: 1,
      pitch: 1,
    };
    const boom = element("s", { kind: "sound", sound, when: "always" });

    expect(testable(boom)).toBe(true);
    expect(testable({ ...boom, when: "event" })).toBe(true);
    expect(testable(element("m", { kind: "sound", tts, when: "event" }))).toBe(
      true,
    );
    // Nothing to play, hidden, or a message with no event to fill it
    expect(testable(element("n", { kind: "sound", when: "event" }))).toBe(
      false,
    );
    expect(testable({ ...boom, hidden: true })).toBe(false);
    expect(testable(element("m", { kind: "sound", tts, when: "always" }))).toBe(
      false,
    );
  });

  it("plays what reacts, and a sound on its own Test whatever its When", () => {
    const boom = element("s", { kind: "sound", when: "always" });
    const shape = element("c", { kind: "shape", when: "always" });

    expect(testPlays(boom)).toBe(false);
    expect(testPlays(boom, "s")).toBe(true);
    expect(testPlays(shape, "c")).toBe(false);
    expect(testPlays({ ...shape, when: "event" })).toBe(true);
  });

  it("tests and plays an embedded alert whatever its When, other embeds as they react", () => {
    const alert = element("a", {
      kind: "overlay",
      source: { type: "alert", id: "gifts" },
      when: "always",
    });
    const timer = element("t", {
      kind: "overlay",
      source: { type: "timer" },
      when: "always",
    });
    const group = (elements: StudioElement[]): StudioGroup => ({
      ...groupOf(overlay("event")),
      when: "always",
      elements,
    });

    expect(isAlertEmbed(alert)).toBe(true);
    expect(isAlertEmbed(timer)).toBe(false);
    expect(testable(alert)).toBe(true);
    expect(testable({ ...alert, when: "loop" })).toBe(true);
    expect(testable({ ...alert, hidden: true })).toBe(false);
    expect(testable(timer)).toBe(false);
    // A group whose only shown element is an embedded alert
    expect(testable(group([alert]))).toBe(true);
    expect(testable(group([{ ...alert, hidden: true }]))).toBe(false);
    // The header's Test, a group's and its own
    expect(testPlays(alert)).toBe(true);
    expect(testPlays(alert, "g")).toBe(true);
    expect(testPlays(alert, "a")).toBe(true);
    expect(testPlays(timer)).toBe(false);
  });

  it("tests an installed overlay whatever its When, with its own events, not a react", () => {
    const jar = element("j", {
      kind: "overlay",
      source: { type: "installed", id: "gift-jar" },
      when: "always",
    });
    const g = { ...groupOf(overlay("event")), when: "always" as const };

    expect(testable(jar)).toBe(true);
    expect(testable({ ...jar, hidden: true })).toBe(false);
    expect(testable(jar, { ...g, hidden: true })).toBe(false);
    expect(testable({ ...g, elements: [jar] })).toBe(true);
    expect(testPlays(jar)).toBe(false);
    expect(testPlays(jar, "j")).toBe(false);
  });

  it("lets an embedded alert follow its alert, never its own triggers, and shows one saved moving always", () => {
    const alert = element("a", {
      kind: "overlay",
      source: { type: "alert", id: "gifts" },
      when: "event",
    });
    const timer = element("t", {
      kind: "overlay",
      source: { type: "timer" },
      when: "animate",
    });

    expect(reactsToEvents(alert)).toBe(false);
    expect(reactsToEvents({ ...alert, when: "animate" })).toBe(false);
    expect(whenOf(alert)).toBe("event");
    expect(whenOf({ ...alert, when: "animate" })).toBe("always");
    expect(whenOf({ ...alert, when: "loop" })).toBe("always");
    // Other embeds keep their own
    expect(reactsToEvents(timer)).toBe(true);
    expect(whenOf({ ...timer, when: "loop" })).toBe("loop");
  });
});

describe("newOverlayName", () => {
  const name = (n: number) => `Overlay ${n}`;
  const named = (name: string) => ({ name });

  it("starts at 1", () => {
    expect(newOverlayName([], name)).toBe("Overlay 1");
  });

  it("takes the first number no overlay's name uses", () => {
    const overlays = [
      named("Overlay 1"),
      named("Overlay 3"),
      named("Main scene"),
    ];

    expect(newOverlayName(overlays, name)).toBe("Overlay 2");
  });

  it("counts a name typed with spaces around it as taken", () => {
    expect(newOverlayName([named(" Overlay 1 ")], name)).toBe("Overlay 2");
  });
});

describe("counterWarning", () => {
  const counter = (name: string) => ({
    name,
    trigger: TriggerSchema.parse({ type: TOKIO_EVENTS.GIFT, gifts: [] }),
  });

  it("warns about an empty name, a taken one and a reserved one", () => {
    const counters = ["roses", "", "roses", "likes", "username", "lions"].map(
      counter,
    );
    expect(counters.map((_, i) => counterWarning(counters, i))).toEqual([
      "studio.counters.taken",
      "studio.counters.noName",
      "studio.counters.taken",
      "studio.counters.reserved",
      "studio.counters.reserved",
      null,
    ]);
  });
});

describe("sourceValue", () => {
  it("tells every source apart, a game's by its column and a page by its URL", () => {
    const sources: StudioSource[] = [
      { type: "installed", id: "gift-jar" },
      { type: "alert", id: "gift-jar", profiles: {} },
      { type: "timer" },
      { type: "polls" },
      { type: "games", game: "minecraft", column: null },
      { type: "games", game: "minecraft", column: 2 },
      { type: "games", game: "peak", column: null },
      { type: "games", game: "peak", column: 2 },
      { type: "url", url: "" },
      { type: "url", url: "https://example.com/" },
    ];
    expect(new Set(sources.map(sourceValue)).size).toBe(sources.length);
    expect(sourceValue(null)).toBeNull();
  });
});

describe("pictureSource", () => {
  it("knows what a picture shows, to reset its crop when it changes", () => {
    const shown = (kind: string, fields: object = {}) =>
      pictureSource(element("e", { kind, ...fields }));

    expect(shown("media", { file: "a.png" })).toBe("a.png");
    expect(shown("gift", { gift: 5655 })).toBe(5655);
    expect(shown("emote")).toBeNull();
    expect(shown("overlay", { source: { type: "timer" } })).toBe("timer");
    expect(shown("overlay")).toBeNull();
    expect(shown("shape")).toBeNull();
  });
});
