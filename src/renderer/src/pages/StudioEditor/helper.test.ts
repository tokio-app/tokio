import { translate } from "@/common/i18n";
import {
  GOAL_TRIGGER,
  StudioElement,
  StudioElementOf,
  StudioElementSchema,
  StudioGroup,
  StudioItem,
  StudioSource,
  StudioTriggerSchema,
  TriggerSchema,
} from "@/common/schemas";
import { EMOTE_TRIGGER, TOKIO_EVENTS } from "@/common/types";
import { newStudioElement, newStudioGroup, studioView } from "@/common/util";
import { gift, studioOverlay } from "@test/fixtures";
import { describe, expect, it } from "vitest";
import {
  alignTo,
  alignEach,
  copyItem,
  counterWarning,
  neverPlays,
  renameCounter,
  retype,
  boxOn,
  cornerOf,
  cropDrag,
  cropOf,
  frameOf,
  pictureFrames,
  pictureSource,
  recrop,
  recropOther,
  WHOLE,
  elementName,
  kindName,
  guideAt,
  metLines,
  nearGuide,
  snapBox,
  snapLines,
  snapPoint,
  stickCorner,
  withGuide,
  findElement,
  moveElement,
  extent,
  unionBox,
  flipInFrame,
  groupFrame,
  reframe,
  pickElement,
  spanOf,
  touching,
  fitText,
  resizeBox,
  rotateCursor,
  stepElement,
  turnTo,
  toCanvas,
  moveItem,
  moveItems,
  groupElements,
  spaceEvenly,
  roundBox,
  sourceValue,
  rulerTicks,
  whenText,
  withView,
  withoutFile,
  withSound,
  messageTriggers,
  zoomStep,
} from "./helper";

const t = (
  key: Parameters<typeof translate>[1],
  params?: Parameters<typeof translate>[2],
) => translate("en", key, params);
const context = {
  gifts: [gift(5655, "Rose")],
  emotes: [{ value: "e1", label: "Emote 1", img: "https://x/e1.png" }],
  label: () => "Gift jar",
  t,
};
const element = <K extends StudioElement["kind"]>(
  kind: K,
  patch: Partial<Extract<StudioElement, { kind: K }>> = {},
) =>
  StudioElementSchema.parse({
    ...newStudioElement(kind, "portrait"),
    ...patch,
  });

const tts = (message: string) => ({
  voice: { engine: "edge", name: "Aria", lang: "en-US" },
  message,
  speed: 1,
  pitch: 1,
});

describe("elementName", () => {
  it("names an element by what it shows", () => {
    expect(
      elementName(
        element("text", { text: " Thanks\nfor the follow" }),
        context,
      ),
    ).toBe("Thanks");
    expect(elementName(element("media", { name: "Party" }), context)).toBe(
      "Party",
    );
    expect(elementName(element("gift", { gift: 5655 }), context)).toBe("Rose");
    expect(
      elementName(
        element("emote", { emote: { id: "e1", image: "https://x/e1.png" } }),
        context,
      ),
    ).toBe("Emote 1");
    expect(
      elementName(element("overlay", { source: { type: "timer" } }), context),
    ).toBe("Gift jar");
  });

  it("falls back to its kind, and calls a shape by its shape", () => {
    expect(elementName(element("text"), context)).toBe("Text");
    expect(elementName(element("gift", { gift: 1 }), context)).toBe("Gift");
    expect(elementName(element("shape"), context)).toBe("Rectangle");
    expect(elementName(element("shape", { shape: "bubble" }), context)).toBe(
      "Speech bubble",
    );
    expect(elementName(element("viewer"), context)).toBe("Viewer's picture");
    expect(elementName(element("overlay"), context)).toBe("Overlay");
    expect(elementName(element("sound"), context)).toBe("Sound");
  });

  it("names a sound by its message, else its sound", () => {
    const sound = { name: "Boom", file: "boom.mp3", start: 0, end: null };
    expect(elementName(element("sound", { sound }), context)).toBe("Boom");
    expect(
      elementName(
        element("sound", { sound, tts: tts(" Hi {username}") }),
        context,
      ),
    ).toBe("Hi {username}");
  });
});

describe("sound elements", () => {
  const boom = { name: "Boom", file: "boom.mp3" };
  const sounding = (patch: Partial<StudioElementOf<"sound">> = {}) => {
    const made = element("sound", patch);
    if (made.kind !== "sound") throw new Error("Not a sound");
    return made;
  };

  it("keeps a sound's cut for its own file, plays another whole, and drops the message", () => {
    const cut = sounding({
      sound: { ...boom, start: 1, end: 2 },
      when: "always",
    });
    expect(
      withSound(cut, { sound: { ...boom, name: "Big boom" }, tts: null }),
    ).toMatchObject({
      sound: { name: "Big boom", file: "boom.mp3", start: 1, end: 2 },
      when: "always",
    });
    expect(
      withSound(cut, {
        sound: { name: "Bell", file: "bell.mp3" },
        tts: null,
      }).sound,
    ).toEqual({ name: "Bell", file: "bell.mp3", start: 0, end: null });
    expect(
      withSound(sounding({ tts: tts("Hi") }), {
        sound: boom,
        tts: null,
      }).tts,
    ).toBeNull();
  });

  it("plays a message on its own event, never on a goal", () => {
    const goal = StudioTriggerSchema.parse({ type: GOAL_TRIGGER });
    const gift = TriggerSchema.parse({ type: TOKIO_EVENTS.GIFT, gifts: [] });
    const said = withSound(
      sounding({
        when: "always",
        sound: { ...boom, start: 0, end: null },
        trigger: goal,
        also_triggers: [gift, goal],
      }),
      { sound: null, tts: tts("Thanks") },
    );
    expect(said).toMatchObject({
      when: "event",
      sound: null,
      tts: tts("Thanks"),
      trigger: gift,
      also_triggers: [],
    });

    // With only goals, a Follow
    expect(
      messageTriggers({ trigger: goal, also_triggers: [] }).map((r) => r.type),
    ).toEqual([TOKIO_EVENTS.FOLLOW]);
  });

  it("takes a deleted sound off the elements that play it, keeping a message", () => {
    const sound = { ...boom, start: 0, end: null };
    const plays = element("sound", { sound });
    const says = element("sound", { sound, tts: tts("Hi") });
    const other = element("sound", {
      sound: { ...sound, file: "bell.mp3" },
    });
    const media = element("media", { file: "boom.mp3", name: "Boom" });
    const items: StudioItem[] = [
      plays,
      { ...newStudioGroup("G"), elements: [says, other, media] },
    ];

    const swept = withoutFile(items, "sound", "boom.mp3");
    expect(swept[0]).toMatchObject({ sound: null });
    expect(swept[1]).toMatchObject({
      elements: [
        { sound: null, tts: tts("Hi") },
        { sound: { file: "bell.mp3" } },
        { file: "boom.mp3" },
      ],
    });
    expect(withoutFile(items, "sound", "gone.mp3")).toBe(items);
    expect(withoutFile(items, "media", "boom.mp3")[1]).toMatchObject({
      elements: [{ sound }, {}, { file: "", name: "" }],
    });
  });
});

describe("whenText", () => {
  it("says when an element shows, with its trigger", () => {
    expect(whenText(element("shape"), t, "en")).toBe("always on screen");
    expect(whenText(element("viewer"), t, "en")).toBe("shows on Follow");
    expect(
      whenText(
        element("shape", {
          when: "animate",
          trigger: TriggerSchema.parse({ type: TOKIO_EVENTS.GIFT, gifts: [] }),
        }),
        t,
        "en",
      ),
    ).toBe("moves on Gift");
  });

  it("says a loop moves all the time, and a group's When too", () => {
    expect(whenText(element("shape", { when: "loop" }), t, "en")).toBe(
      "moves all the time",
    );
    expect(
      whenText({ ...newStudioGroup("Group 1"), when: "event" }, t, "en"),
    ).toBe("shows on Follow");
  });

  it("says an embedded alert shows with its alert, and one saved moving always", () => {
    const alert = (when: "event" | "animate" | "loop") =>
      element("overlay", {
        source: { type: "alert", id: "party", profiles: {} },
        when,
      });

    expect(whenText(alert("event"), t, "en")).toBe(
      "shows when the alert plays",
    );
    expect(whenText(alert("animate"), t, "en")).toBe("always on screen");
    expect(whenText(alert("loop"), t, "en")).toBe("always on screen");
  });
});

describe("whenText with several triggers", () => {
  const gift = TriggerSchema.parse({ type: TOKIO_EVENTS.GIFT, gifts: [] });
  const goal = StudioTriggerSchema.parse({ type: GOAL_TRIGGER });

  it("names them all as alternatives, a goal as Goal reached", () => {
    const shape = element("shape", {
      when: "event",
      also_triggers: [gift, goal],
    });
    expect(whenText(shape, t, "en")).toBe(
      "shows on Follow, Gift, or Goal reached",
    );
    expect(whenText(shape, t, "es-419")).toBe(
      "shows on Follow, Gift o Goal reached",
    );
  });

  it("names a type once, however many rows have it", () => {
    const shape = element("shape", {
      when: "animate",
      trigger: gift,
      also_triggers: [{ ...gift, gifts: [5655] }],
    });
    expect(whenText(shape, t, "en")).toBe("moves on Gift");
  });
});

describe("retype", () => {
  const gift = TriggerSchema.parse({
    type: TOKIO_EVENTS.GIFT,
    gifts: [5655],
    min_coins: 10,
  });

  // Main's echo of each must deep-equal it, or the autosave never settles
  const shaped = (trigger: unknown) =>
    expect(StudioTriggerSchema.parse(trigger)).toEqual(trigger);

  it("keeps an alert trigger's filters", () => {
    const chat = retype(gift, TOKIO_EVENTS.CHAT);
    expect(chat).toMatchObject({ type: TOKIO_EVENTS.CHAT, gifts: [5655] });
    shaped(chat);
  });

  it("makes a goal with its defaults, nothing of the alert's left", () => {
    const goal = retype(gift, GOAL_TRIGGER);
    expect(goal).toEqual({ type: GOAL_TRIGGER, number: "likes", goal: 1000 });
    shaped(goal);
  });

  it("makes an alert trigger from a goal with the schema's defaults", () => {
    const goal = StudioTriggerSchema.parse({ type: GOAL_TRIGGER, goal: 50 });
    const emote = retype(goal, EMOTE_TRIGGER);
    expect(emote).toEqual(
      TriggerSchema.parse({ type: EMOTE_TRIGGER, gifts: [] }),
    );
    shaped(emote);
  });
});

describe("neverPlays", () => {
  const on = (
    type: StudioElement["trigger"]["type"],
    patch: object = {},
  ): StudioElement["trigger"] =>
    StudioTriggerSchema.parse(
      type === GOAL_TRIGGER ? { type } : { type, gifts: [], ...patch },
    );
  const inGroup = (
    group: Partial<StudioGroup>,
    element: Partial<StudioElementOf<"shape">>,
  ) =>
    neverPlays(
      StudioElementSchema.parse({
        ...newStudioElement("shape", "portrait"),
        when: "event",
        ...element,
      }),
      { ...newStudioGroup("G"), when: "event", ...group },
    );
  const other = "studio.group.otherEvent";

  it("says when no event sets off both an element and the group that hides it", () => {
    const { GIFT, FOLLOW, CHAT } = TOKIO_EVENTS;
    const rose = on(GIFT, { gifts: [5655] });
    expect(inGroup({ trigger: on(GIFT) }, { trigger: on(FOLLOW) })).toBe(other);
    expect(inGroup({ trigger: on(GIFT) }, { trigger: rose })).toBeNull();
    // A Rose group copied for the Lion, its elements left behind
    const lion = on(GIFT, { gifts: [6369] });
    expect(inGroup({ trigger: lion }, { trigger: rose })).toBe(other);
    expect(
      inGroup(
        { trigger: lion, also_triggers: [on(FOLLOW)] },
        { trigger: on(FOLLOW) },
      ),
    ).toBeNull();
    // An emote comes in a chat
    expect(
      inGroup({ trigger: on(CHAT) }, { trigger: on(EMOTE_TRIGGER) }),
    ).toBeNull();
    expect(
      inGroup({ trigger: on(GOAL_TRIGGER) }, { trigger: on(FOLLOW) }),
    ).toBe(other);
    expect(
      inGroup(
        { trigger: on(FOLLOW, { platform: "twitch" }) },
        { trigger: on(FOLLOW, { platform: "tiktok" }) },
      ),
    ).toBe(other);
  });

  it("says when its group leaves before its delay is over", () => {
    expect(inGroup({ seconds: 5 }, { delay: 5 })).toBe(
      "studio.group.lateDelay",
    );
    expect(inGroup({ seconds: 5 }, { delay: 4.9 })).toBeNull();
  });

  it("says nothing while the group is on screen, or for what shows with it", () => {
    const gift = { trigger: on(TOKIO_EVENTS.GIFT) };
    expect(inGroup({ ...gift, when: "animate" }, {})).toBeNull();
    expect(inGroup(gift, { when: "always" })).toBeNull();
    expect(inGroup(gift, { when: "animate" })).toBeNull();
    expect(
      neverPlays(newStudioElement("viewer", "portrait"), undefined),
    ).toBeNull();
  });
});

describe("renameCounter", () => {
  const trigger = TriggerSchema.parse({ type: TOKIO_EVENTS.GIFT, gifts: [] });
  const withText = (text: string, ...names: string[]) =>
    studioOverlay("Main", {
      counters: names.map((name) => ({ name, trigger })),
      items: [
        StudioElementSchema.parse({
          ...newStudioElement("text", "portrait"),
          text,
        }),
      ],
    });
  const words = ({ items: [item] }: ReturnType<typeof withText>) =>
    item.kind === "text" ? item.text : null;

  it("leaves the texts when the name wasn't the counter's alone, or the new one can't work", () => {
    // {likes} is the LIVE's, not the counter's
    expect(words(renameCounter(withText("{likes}", "likes"), 0, "taps"))).toBe(
      "{likes}",
    );
    expect(words(renameCounter(withText("{a}", "a", "a"), 0, "b"))).toBe("{a}");
    expect(words(renameCounter(withText("{a}", "a"), 0, ""))).toBe("{a}");
    expect(words(renameCounter(withText("{a}", "a", "b"), 0, "b"))).toBe("{a}");
  });

  it("keeps a text main would refuse for its length as it was", () => {
    const long = "{a}".repeat(100);
    const renamed = renameCounter(withText(long, "a"), 0, "counter");
    expect(renamed.counters[0].name).toBe("counter");
    expect(words(renamed)).toBe(long);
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

describe("kindName", () => {
  it("tells a web page from the overlays, which are saved as one kind", () => {
    const page = { type: "url", url: "" } as const;
    expect(t(kindName(element("overlay", { source: page })))).toBe("Web page");
    const timer = { type: "timer" } as const;
    expect(t(kindName(element("overlay", { source: timer })))).toBe("Overlay");
    expect(t(kindName(element("overlay")))).toBe("Overlay");
    expect(t(kindName(element("bar")))).toBe("Goal bar");
  });
});

describe("moveItem", () => {
  it("moves one item, and nothing out of range", () => {
    expect(moveItem(["a", "b", "c"], 0, 2)).toEqual(["b", "c", "a"]);
    expect(moveItem(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"]);
    const same = ["a", "b"];
    expect(moveItem(same, 1, 2)).toBe(same);
    expect(moveItem(same, 0, -1)).toBe(same);
  });
});

describe("roundBox", () => {
  it("keeps whole px and a size of at least 1", () => {
    expect(roundBox({ x: 1.4, y: -2.6, width: 0.2, height: -40 })).toEqual({
      x: 1,
      y: -3,
      width: 1,
      height: 1,
    });
  });
});

describe("rotateCursor", () => {
  it("turns the cursor in steps of 5 degrees, around its middle", () => {
    expect(rotateCursor(-90)).toContain(
      encodeURIComponent("rotate(270 16 16)"),
    );
    expect(rotateCursor(362)).toBe(rotateCursor(0));
    expect(rotateCursor(43)).toBe(rotateCursor(45));
  });

  it("draws it at 1x and 2x, held at its middle, grab without it", () => {
    expect(rotateCursor(0)).toMatch(
      /^image-set\(url\("data:image\/svg\+xml,.+"\) 1x, url\(".+"\) 2x\) 16 16, grab$/,
    );
  });
});

describe("fitText", () => {
  const box = { x: 100, y: 200, width: 300, height: 100, rotation: 0 };
  const lines = (height: number) => () => height;

  it("leaves a box its words fit", () => {
    expect(fitText(box, "center", 200, lines(100))).toBeNull();
  });

  it("grows around where its words show: across from their side, from the middle", () => {
    expect(fitText(box, "center", 400, lines(160))).toEqual({
      x: 50,
      y: 170,
      width: 400,
      height: 160,
    });
    expect(fitText(box, "left", 400, lines(160))).toMatchObject({
      x: 100,
      y: 170,
    });
    expect(fitText(box, "right", 400, lines(160))).toMatchObject({
      x: 0,
      y: 170,
    });
  });

  it("grows from the middle by whole px on each side", () => {
    expect(fitText(box, "center", 301, lines(101))).toEqual({
      x: 99,
      y: 199,
      width: 302,
      height: 102,
    });
    expect(fitText(box, "left", 301, lines(100))).toEqual({
      x: 100,
      y: 200,
      width: 301,
      height: 100,
    });
  });

  it("asks the height at the width it gets", () => {
    const asked: number[] = [];
    fitText(box, "center", 500, (width) => {
      asked.push(width);
      return 1;
    });

    expect(asked).toEqual([500]);
  });

  it("keeps a turned box's own side where it was", () => {
    // A quarter turn: its left side is its top on the canvas, at 250, 100
    const grown = fitText({ ...box, rotation: 90 }, "left", 400, lines(100))!;

    expect(grown).toEqual({ x: 50, y: 250, width: 400, height: 100 });
    expect(grown.y + grown.height / 2 - grown.width / 2).toBe(100);
  });
});

describe("resizeBox", () => {
  const box = { x: 100, y: 200, width: 300, height: 100 };

  it("resizes from each corner, keeping the opposite one", () => {
    expect(resizeBox(box, "se", 20.4, -10)).toEqual({
      x: 100,
      y: 200,
      width: 320,
      height: 90,
    });
    expect(resizeBox(box, "nw", 20, 10)).toEqual({
      x: 120,
      y: 210,
      width: 280,
      height: 90,
    });
    expect(resizeBox(box, "ne", 20, 10)).toEqual({
      x: 100,
      y: 210,
      width: 320,
      height: 90,
    });
    expect(resizeBox(box, "sw", -20, 10)).toEqual({
      x: 80,
      y: 200,
      width: 320,
      height: 110,
    });
  });

  it("resizes a turned box along its own sides, its opposite corner kept", () => {
    // A quarter turn: the pointer going down stretches its width
    const turned = roundBox(resizeBox(box, "se", 0, 50, { rotation: 90 }));

    expect(turned).toEqual({ x: 75, y: 225, width: 350, height: 100 });
    // Its own top left corner is where it was on the canvas: 300, 100
    const corner = (b: typeof turned) => ({
      x: b.x + b.width / 2 + b.height / 2,
      y: b.y + b.height / 2 - b.width / 2,
    });
    expect(corner(turned)).toEqual(corner(box));
  });

  it("keeps an even box's proportions, along its diagonal", () => {
    expect(resizeBox(box, "se", 30, 0, { even: true })).toEqual({
      x: 100,
      y: 200,
      width: 327,
      height: 109,
    });
    expect(resizeBox(box, "nw", 60, 20, { even: true })).toEqual({
      x: 160,
      y: 220,
      width: 240,
      height: 80,
    });
    // As small as it gets, still three times as wide
    expect(resizeBox(box, "se", -1000, -1000, { even: true })).toMatchObject({
      width: 3,
      height: 1,
    });
    expect(
      resizeBox(box, "se", -1000, -1000, { even: true, minWidth: 150 }),
    ).toMatchObject({ width: 150, height: 50 });
  });

  it("stops at the least size, the dragged corner held there", () => {
    // Past the opposite corner: 1 px wide, and as tall as the text
    const heights: number[] = [];
    const words = (width: number) => {
      heights.push(width);
      return 60;
    };

    expect(resizeBox(box, "nw", 500, 500, { minHeight: words })).toEqual({
      x: 399,
      y: 240,
      width: 1,
      height: 60,
    });
    expect(resizeBox(box, "se", -500, -500)).toMatchObject({
      width: 1,
      height: 1,
    });
    // Asked at the width it gets
    expect(heights).toEqual([1]);
  });

  it("stops at the least width, a text's longest word, its height asked there", () => {
    const heights: number[] = [];
    const words = (width: number) => {
      heights.push(width);
      return 150;
    };

    // From the left, the right side kept at 400
    expect(
      resizeBox(box, "sw", 500, 0, { minWidth: 120, minHeight: words }),
    ).toEqual({ x: 280, y: 200, width: 120, height: 150 });
    expect(heights).toEqual([120]);
  });
});

describe("unionBox", () => {
  it("takes the box around several, none for none", () => {
    expect(
      unionBox([
        { x: 10, y: 40, width: 20, height: 10 },
        { x: -5, y: 50, width: 10, height: 30 },
      ]),
    ).toEqual({ x: -5, y: 40, width: 35, height: 40 });
    expect(unionBox([{ x: 1, y: 2, width: 3, height: 4 }])).toEqual({
      x: 1,
      y: 2,
      width: 3,
      height: 4,
    });
    expect(unionBox([])).toBeNull();
  });
});

describe("alignTo", () => {
  const canvas = { width: 1080, height: 1920 };
  const box = { x: 100, y: 200, width: 300, height: 100, rotation: 0 };

  it("lines a box up with each edge and middle, the other way kept", () => {
    expect(alignTo(box, canvas, "left")).toEqual({ x: 0, y: 200 });
    expect(alignTo(box, canvas, "center")).toEqual({ x: 390, y: 200 });
    expect(alignTo(box, canvas, "right")).toEqual({ x: 780, y: 200 });
    expect(alignTo(box, canvas, "top")).toEqual({ x: 100, y: 0 });
    expect(alignTo(box, canvas, "middle")).toEqual({ x: 100, y: 910 });
    expect(alignTo(box, canvas, "bottom")).toEqual({ x: 100, y: 1820 });
  });

  it("lines a turned box up by how it shows", () => {
    // A quarter turn: it shows 100 wide and 300 tall, from 200, 100
    const turned = { ...box, rotation: 90 };

    expect(alignTo(turned, canvas, "left")).toEqual({ x: -100, y: 200 });
    expect(alignTo(turned, canvas, "top")).toEqual({ x: 100, y: 100 });
    expect(alignTo(turned, canvas, "bottom")).toEqual({ x: 100, y: 1720 });
  });
});

describe("alignEach", () => {
  // Around them all: 0, 0 to 300, 200
  const boxes = [
    { x: 0, y: 50, width: 100, height: 50 },
    { x: 200, y: 0, width: 100, height: 200 },
    { x: 101, y: 120, width: 50, height: 25 },
  ];

  it("lines each box up with an edge or middle of the box around them all", () => {
    expect(alignEach(boxes, "left")).toEqual([
      { x: 0, y: 0 },
      { x: -200, y: 0 },
      { x: -101, y: 0 },
    ]);
    // Their middles to 150, in whole px
    expect(alignEach(boxes, "center")).toEqual([
      { x: 100, y: 0 },
      { x: -100, y: 0 },
      { x: 24, y: 0 },
    ]);
    expect(alignEach(boxes, "right").map((p) => p.x)).toEqual([200, 0, 149]);
    expect(alignEach(boxes, "top").map((p) => p.y)).toEqual([-50, 0, -120]);
    // -32.5 rounds up, as Math.round does
    expect(alignEach(boxes, "middle").map((p) => p.y)).toEqual([25, 0, -32]);
    expect(alignEach(boxes, "bottom")).toEqual([
      { x: 0, y: 100 },
      { x: 0, y: 0 },
      { x: 0, y: 55 },
    ]);
  });
});

describe("spaceEvenly", () => {
  const at = (x: number, width = 100) => ({ x, y: 0, width, height: 10 });

  it("gives the ones between the outermost two equal gaps, in whole px", () => {
    // 0–100 and 900–1000 stay, and the 200 and 100 wide ones between leave
    // 500 px: gaps of 166.67, so they start at 266.67 and 633.33
    expect(
      spaceEvenly([at(900), at(500), at(0), at(100, 200)], "x").map((p) => p.x),
    ).toEqual([0, 133, 0, 167]);
  });

  it("spaces down too, by their middles", () => {
    const down = (y: number, height: number) => ({
      x: 0,
      y,
      width: 10,
      height,
    });
    // The tall one starts before the one at 20, but its middle comes after
    expect(
      spaceEvenly(
        [down(0, 10), down(5, 100), down(300, 10), down(20, 10)],
        "y",
      ),
    ).toEqual([
      { x: 0, y: 0 },
      // 290 px of room less 110 taken: three gaps of 60
      { x: 0, y: 135 },
      { x: 0, y: 0 },
      { x: 0, y: 50 },
    ]);
  });

  it("moves none with fewer than 3", () => {
    expect(spaceEvenly([at(0), at(500)], "x")).toEqual([
      { x: 0, y: 0 },
      { x: 0, y: 0 },
    ]);
  });
});

// A group holding the elements, back to front
const groupWith = (
  name: string,
  elements: StudioElement[] = [],
  patch: Partial<StudioGroup> = {},
): StudioGroup => ({ ...newStudioGroup(name), elements, ...patch });
// A group's elements, none for an element
const elementsOf = (item: StudioItem) =>
  item.kind === "group" ? item.elements : [];

describe("moveItems", () => {
  const shape = (patch: Partial<StudioElement> = {}) =>
    StudioElementSchema.parse({
      ...newStudioElement("shape", "portrait"),
      x: 10,
      y: 10,
      ...patch,
    });

  it("moves each by its own step, a group with its locked elements too", () => {
    const alone = shape();
    const locked = shape({ locked: true });
    const inside = shape({ locked: true });
    const frame = groupWith("Frame", [inside]);
    const other = shape();
    const items = [alone, locked, frame, groupWith("Other", [other])];

    const moved = moveItems(
      items,
      new Map([
        [alone.id, { x: 5, y: 0 }],
        [locked.id, { x: 5, y: 0 }],
        [frame.id, { x: 0, y: -3 }],
        [other.id, { x: 1, y: 1 }],
      ]),
    );

    expect(moved[0]).toMatchObject({ x: 15, y: 10 });
    expect(moved[1]).toBe(locked);
    expect(elementsOf(moved[2])[0]).toMatchObject({
      x: 10,
      y: 7,
    });
    expect(elementsOf(moved[3])[0]).toMatchObject({
      x: 11,
      y: 11,
    });
  });

  it("leaves a locked group's elements, and a group's locked one", () => {
    const a = shape();
    const b = shape({ locked: true });
    const shut = groupWith("Shut", [a], { locked: true });
    const open = groupWith("Open", [b]);
    const step = { x: 5, y: 5 };

    const moved = moveItems(
      [shut, open],
      new Map([
        [shut.id, step],
        [a.id, step],
        [b.id, step],
      ]),
    );

    expect(moved[0]).toBe(shut);
    expect(elementsOf(moved[1])[0]).toEqual(b);
  });
});

describe("groupElements", () => {
  const a = element("shape");
  const b = element("text");
  const c = element("emote");
  const d = element("gift");
  const added = groupWith("Group 2");

  it("puts them in the group in the front-most one's place, back to front", () => {
    const items: StudioItem[] = [a, b, c, d];

    expect(groupElements(items, [c.id, a.id], added)).toEqual([
      b,
      { ...added, elements: [a, c] },
      d,
    ]);
  });

  it("takes them out of their groups, in front of the front-most one's", () => {
    const back = groupWith("Back", [a, b]);
    const front = groupWith("Front", [c]);

    expect(groupElements([back, d, front], [b.id, d.id, c.id], added)).toEqual([
      { ...back, elements: [a] },
      { ...front, elements: [] },
      { ...added, elements: [b, d, c] },
    ]);
  });
});

describe("groupFrame, reframe and flipInFrame", () => {
  const a = { x: 0, y: 0, width: 100, height: 50, rotation: 0 };
  const b = { x: 200, y: 100, width: 100, height: 100, rotation: 0 };

  it("frames the elements, turned by the group's rotation", () => {
    expect(groupFrame([a, b], 0)).toEqual({
      x: 0,
      y: 0,
      width: 300,
      height: 200,
      rotation: 0,
    });
    expect(groupFrame([], 0)).toBeNull();
    // A quarter turn: its sides swap
    const turned = groupFrame([a, b], 90)!;
    expect(roundBox(turned)).toEqual({
      x: 50,
      y: -50,
      width: 200,
      height: 300,
    });
    expect(turned.rotation).toBe(90);
  });

  it("scales the elements with the frame, each in its place", () => {
    const from = groupFrame([a, b], 0)!;

    expect(reframe([a, b], from, { ...from, width: 600, height: 400 })).toEqual(
      [
        { x: 0, y: 0, width: 200, height: 100, rotation: 0 },
        { x: 400, y: 200, width: 200, height: 200, rotation: 0 },
      ],
    );
  });

  it("turns the elements around the frame's center", () => {
    const from = groupFrame([a, b], 0)!;

    // Around (150, 100): a's center (50, 25) goes to (225, 0)
    expect(reframe([a], from, { ...from, rotation: 90 })).toEqual([
      { x: 175, y: -25, width: 100, height: 50, rotation: 90 },
    ]);
  });

  it("mirrors the elements across the frame, flipping each", () => {
    const from = groupFrame([a, b], 0)!;
    const flips = { flip_x: false, flip_y: false };

    expect(
      flipInFrame(
        [
          { ...a, ...flips },
          { ...b, ...flips },
        ],
        from,
        "flip_x",
      ),
    ).toEqual([
      { ...a, x: 200, flip_x: true, flip_y: false },
      { ...b, x: 0, flip_x: true, flip_y: false },
    ]);
  });
});

describe("turnTo and extent", () => {
  const center = { x: 0, y: 0 };

  it("turns a box's top toward the pointer, in whole degrees", () => {
    expect(turnTo(center, { x: 0, y: -10 })).toBe(0);
    expect(turnTo(center, { x: 10, y: 0 })).toBe(90);
    expect(turnTo(center, { x: 0, y: 10 })).toBe(180);
    expect(turnTo(center, { x: -10, y: 0 })).toBe(-90);
    expect(turnTo(center, { x: 10, y: -10.4 })).toBe(44);
  });

  it("snaps to steps of 15", () => {
    expect(turnTo(center, { x: 10, y: -10.4 }, true)).toBe(45);
    // Never -0, which main would save as 0
    expect(turnTo(center, { x: -1, y: -10 }, true)).toBe(0);
  });

  it("boxes a turned box", () => {
    expect(
      roundBox(
        extent({ x: 100, y: 200, width: 300, height: 100, rotation: 90 }),
      ),
    ).toEqual({ x: 200, y: 100, width: 100, height: 300 });
    expect(extent({ x: 1, y: 2, width: 3, height: 4, rotation: 0 })).toEqual({
      x: 1,
      y: 2,
      width: 3,
      height: 4,
    });
  });
});

// A group holding shapes with these ids, back to front
const groupOf = (id: string, ...ids: string[]): StudioGroup => ({
  ...newStudioGroup(id),
  id,
  elements: ids.map(shapeOf),
});
const shapeOf = (id: string): StudioElement => ({ ...element("shape"), id });
// Each item's id, a group's with its elements'
const ids = (items: StudioItem[]) =>
  items.map((item) =>
    item.kind === "group"
      ? [item.id, ...item.elements.map((e) => e.id)]
      : item.id,
  );

describe("moveElement and stepElement", () => {
  const items: StudioItem[] = [
    groupOf("back", "a", "b"),
    shapeOf("alone"),
    groupOf("front", "c"),
  ];

  it("finds an element in its group, or on its own", () => {
    expect(findElement(items, "b")).toEqual({ group: 0, index: 1 });
    expect(findElement(items, "alone")).toEqual({ group: null, index: 1 });
    expect(findElement(items, "back")).toBeNull();
  });

  it("moves an element into another group, which unfolds, or on its own", () => {
    const folded = [items[0], items[1], { ...items[2], folded: true }];
    const moved = moveElement(folded, "a", "front", 1);

    expect(ids(moved)).toEqual([["back", "b"], "alone", ["front", "c", "a"]]);
    expect(moved[2]).toMatchObject({ folded: false });
    expect(ids(moveElement(items, "b", null, 3))).toEqual([
      ["back", "a"],
      "alone",
      ["front", "c"],
      "b",
    ]);
    expect(ids(moveElement(items, "alone", "back", 0))).toEqual([
      ["back", "alone", "a", "b"],
      ["front", "c"],
    ]);
    // Nowhere to go
    expect(moveElement(items, "a", "gone", 0)).toBe(items);
    expect(moveElement(items, "a", "alone", 0)).toBe(items);
  });

  it("steps within its group, then out of it, right next to it", () => {
    expect(ids(stepElement(items, "a", 1))).toEqual([
      ["back", "b", "a"],
      "alone",
      ["front", "c"],
    ]);
    expect(ids(stepElement(items, "b", 1))).toEqual([
      ["back", "a"],
      "b",
      "alone",
      ["front", "c"],
    ]);
    expect(ids(stepElement(items, "c", -1))).toEqual([
      ["back", "a", "b"],
      "alone",
      "c",
      ["front"],
    ]);
  });

  it("steps on its own past an element, and into a group at its near edge", () => {
    // Toward the front, the group's back-most
    expect(ids(stepElement(items, "alone", 1))).toEqual([
      ["back", "a", "b"],
      ["front", "alone", "c"],
    ]);
    // Toward the back, its front-most
    expect(ids(stepElement(items, "alone", -1))).toEqual([
      ["back", "a", "b", "alone"],
      ["front", "c"],
    ]);
    const two = [shapeOf("x"), shapeOf("y")];
    expect(ids(stepElement(two, "x", 1))).toEqual(["y", "x"]);
    // Past the edge, nothing moves
    expect(stepElement(two, "y", 1)).toBe(two);
    expect(stepElement(two, "x", -1)).toBe(two);
  });
});

describe("the canvas's geometry", () => {
  const box = (id: string, x: number, y: number, size = 100) => ({
    ...element("shape"),
    id,
    x,
    y,
    width: size,
    height: size,
  });
  const overlay = {
    id: "o",
    name: "",
    size: "portrait" as const,
    both_views: false,
    sound_view: "both" as const,
    rulers: false,
    other_guides: { x: [], y: [], locked: false },
    guides: { x: [], y: [], locked: false },
    counters: [],
    items: [
      { ...newStudioGroup("Back"), id: "back", elements: [box("under", 0, 0)] },
      {
        ...newStudioGroup("Front"),
        id: "front",
        elements: [box("low", 50, 50), box("high", 60, 60, 20)],
      },
    ],
  };
  // A shape on its own in front of both groups
  const alone = {
    ...overlay,
    items: [...overlay.items, box("alone", 0, 0, 30)],
  };
  const deps = {
    gifts: [],
    served: () => true,
    mediaURL: (file: string) => file,
    soundURL: (file: string) => file,
    embedPath: () => "",
    camera: () => null,
    text: () => "",
    viewer: () => ({ src: "", name: "" }),
    sent: () => "",
    fill: () => 0,
    rows: () => [],
    label: () => "",
  };
  const view = studioView(overlay, deps);

  it("turns screen px into the canvas's", () => {
    expect(
      toCanvas(
        { x: 110, y: 70 },
        { left: 10, top: 20 },
        { scale: 0.5, left: 50, top: 0 },
      ),
    ).toEqual({ x: 100, y: 100 });
  });

  it("picks a turned element where it shows, and goes through a locked one", () => {
    // A bar 200 wide and 20 tall, turned upright around its center (100, 10)
    const [under] = view.layers[0].elements;
    const bar = { ...under, id: "bar", width: 200, height: 20, rotation: 90 };
    const turned = {
      ...view,
      layers: [{ id: "only", z: 0, opacity: 1, group: null, elements: [bar] }],
    };

    expect(pickElement(turned, new Set(), { x: 100, y: 80 })).toBe("bar");
    expect(pickElement(turned, new Set(), { x: 150, y: 10 })).toBeNull();
    expect(pickElement(view, new Set(["high"]), { x: 65, y: 65 })).toBe("low");
  });

  it("picks the front-most element under the point", () => {
    expect(pickElement(view, new Set(), { x: 65, y: 65 })).toBe("high");
    expect(pickElement(view, new Set(), { x: 90, y: 90 })).toBe("low");
    expect(pickElement(view, new Set(), { x: 10, y: 10 })).toBe("under");
    expect(pickElement(view, new Set(), { x: 500, y: 500 })).toBeNull();
  });

  it("goes through a locked group to what's under it", () => {
    expect(pickElement(view, new Set(["front"]), { x: 65, y: 65 })).toBe(
      "under",
    );
  });

  it("picks an element on its own, and goes through it locked", () => {
    const shown = studioView(alone, deps);
    expect(pickElement(shown, new Set(), { x: 10, y: 10 })).toBe("alone");
    expect(pickElement(shown, new Set(["alone"]), { x: 10, y: 10 })).toBe(
      "under",
    );
  });

  it("spans a box select's drag either way", () => {
    expect(spanOf({ x: 50, y: 10 }, { x: 20, y: 40 })).toEqual({
      x: 20,
      y: 10,
      width: 30,
      height: 30,
    });
  });

  it("box selects what it touches, back to front, edges too", () => {
    const span = { x: 140, y: 140, width: 100, height: 100 };
    expect(touching(view, new Set(), span)).toEqual(["low"]);
    expect(
      touching(view, new Set(), { x: 70, y: 70, width: 5, height: 5 }),
    ).toEqual(["under", "low", "high"]);
    // Under's corner only
    expect(
      touching(view, new Set(), { x: 100, y: 100, width: 10, height: 10 }),
    ).toEqual(["under", "low"]);
    expect(
      touching(view, new Set(), { x: 300, y: 300, width: 10, height: 10 }),
    ).toEqual([]);
  });

  it("box selects a turned element by how it shows, never a locked one", () => {
    // A bar 200 wide and 20 tall, turned upright: it shows from 90 to 110
    const [under] = view.layers[0].elements;
    const bar = { ...under, id: "bar", width: 200, height: 20, rotation: 90 };
    const turned = {
      ...view,
      layers: [{ id: "only", z: 0, opacity: 1, group: null, elements: [bar] }],
    };
    const corner = { x: 150, y: 0, width: 40, height: 5 };
    expect(touching(turned, new Set(), corner)).toEqual([]);
    expect(
      touching(turned, new Set(), { x: 105, y: -50, width: 5, height: 5 }),
    ).toEqual(["bar"]);

    const all = { x: 0, y: 0, width: 200, height: 200 };
    expect(touching(view, new Set(["front"]), all)).toEqual(["under"]);
    expect(touching(view, new Set(["low"]), all)).toEqual(["under", "high"]);
  });
});

describe("the history and the view", () => {
  it("keeps each group folded as it is now, in a step it goes back to", () => {
    const shape = StudioElementSchema.parse(
      newStudioElement("shape", "portrait"),
    );
    const open = { ...newStudioGroup("Open"), elements: [shape] };
    const shut = { ...newStudioGroup("Shut"), folded: true };
    const was = studioOverlay("Main", { items: [open, shut] });
    const now = studioOverlay("Main", {
      items: [{ ...open, folded: true, name: "Renamed" }],
    });

    const back = withView(was, now);
    expect(back.items).toEqual([{ ...open, folded: true }, shut]);
    // Nothing to change, the same overlay's items
    expect(withView(was, was).items[1]).toBe(shut);
  });

  it("keeps the rulers as they are now, in a step it goes back to", () => {
    const was = studioOverlay("Main", { rulers: false, name: "Old" });
    const now = studioOverlay("Main", { rulers: true });

    expect(withView(was, now)).toMatchObject({ rulers: true, name: "Old" });
  });

  it("copies an element or a group with new ids, moved down and right", () => {
    const shape = StudioElementSchema.parse({
      ...newStudioElement("shape", "portrait"),
      x: 100,
      y: 50,
      label: "Badge",
    });
    const copy = copyItem(shape, 20);
    expect(copy).toEqual({ ...shape, id: copy.id, x: 120, y: 70 });
    expect(copy.id).not.toBe(shape.id);

    const group = { ...newStudioGroup("Frame"), elements: [shape] };
    const pasted = copyItem(group, 0);
    if (pasted.kind !== "group") throw new Error("not a group");
    expect(pasted).toMatchObject({ name: "Frame", rotation: group.rotation });
    expect(pasted.id).not.toBe(group.id);
    expect(pasted.elements[0]).toEqual({
      ...shape,
      id: pasted.elements[0].id,
    });
    expect(pasted.elements[0].id).not.toBe(shape.id);
  });

  it("moves a copy in both views", () => {
    const other = {
      x: 500,
      y: 300,
      width: 100,
      height: 100,
      rotation: 0,
      flip_x: false,
      flip_y: false,
      hidden: true,
    };
    const shape = StudioElementSchema.parse({
      ...newStudioElement("shape", "portrait"),
      x: 100,
      y: 50,
      other,
    });
    expect(copyItem(shape, 20)).toMatchObject({
      x: 120,
      y: 70,
      other: { ...other, x: 520, y: 320 },
    });
  });

  it("steps the zoom through its stops, from wherever it is", () => {
    expect(zoomStep(0.32, 1)).toBe(0.5);
    expect(zoomStep(0.32, -1)).toBe(0.25);
    expect(zoomStep(1, 1)).toBe(1.5);
    expect(zoomStep(1, -1)).toBe(0.75);
    expect(zoomStep(4, 1)).toBeNull();
    expect(zoomStep(0.1, -1)).toBeNull();
    // Under the first, the first; past the last, the last
    expect(zoomStep(0.05, 1)).toBe(0.1);
    expect(zoomStep(5, -1)).toBe(4);
  });

  it("numbers a ruler at least 60 px apart, with a tick every tenth", () => {
    // Fitted at a third: a number every 200 canvas px, 66 screen px apart
    const ticks = rulerTicks(40, 1 / 3, 400);
    const numbers = ticks.filter((tick) => tick.size === "number");
    expect(numbers.map((tick) => tick.value)).toEqual([
      0, 200, 400, 600, 800, 1000,
    ]);
    expect(numbers[0].at).toBe(40);
    expect(ticks[0].at).toBeGreaterThanOrEqual(0);
    expect(ticks.at(-1)!.at).toBeLessThanOrEqual(400);
    // A tick every 20 from the ruler's start, the longer one halfway
    expect(ticks.slice(0, 7).map((tick) => [tick.value, tick.size])).toEqual([
      [-120, "tick"],
      [-100, "half"],
      [-80, "tick"],
      [-60, "tick"],
      [-40, "tick"],
      [-20, "tick"],
      [0, "number"],
    ]);

    // At 400%, every 20 px; at 10%, every 1000
    expect(
      rulerTicks(0, 4, 200)
        .filter((t) => t.size === "number")
        .map((t) => t.value),
    ).toEqual([0, 20, 40]);
    expect(
      rulerTicks(0, 0.1, 290)
        .filter((t) => t.size === "number")
        .map((t) => t.value),
    ).toEqual([0, 1000, 2000]);
    // Scrolled past the canvas's edge
    expect(
      rulerTicks(-500, 1, 100).find((t) => t.size === "number")?.value,
    ).toBe(500);
    expect(rulerTicks(0, 0, 100)).toEqual([]);
  });
});

describe("sticking and guides", () => {
  const canvas = { width: 1080, height: 1920 };
  const turned = (x: number, y: number, width: number, height: number) => ({
    x,
    y,
    width,
    height,
    rotation: 0,
  });
  // A box at 100–300 across and 200–300 down, and a guide at x 700
  const lines = snapLines(canvas, [turned(100, 200, 200, 100)], {
    x: [700],
    y: [],
    locked: false,
  });

  it("lines up the canvas's edges and middle, each box's, and the guides", () => {
    expect(lines.x.map((line) => line.at)).toEqual([
      0, 540, 1080, 100, 200, 300, 700,
    ]);
    expect(lines.y.map((line) => line.at)).toEqual([
      0, 960, 1920, 200, 250, 300,
    ]);
    // Each runs along what it's from, a guide across everything
    expect(lines.x[0]).toEqual({ at: 0, from: 0, to: 1920 });
    expect(lines.x[3]).toEqual({ at: 100, from: 200, to: 300 });
    expect(lines.x[6]).toEqual({ at: 700, from: -Infinity, to: Infinity });
  });

  it("moves a box to the nearest line its edges or middle are near", () => {
    // Its left edge 7 from the guide
    expect(snapBox(turned(693, 1000, 100, 50), lines, 10)).toEqual({
      x: 7,
      y: 0,
    });
    expect(snapBox(turned(693, 1000, 100, 50), lines, 5)).toEqual({
      x: 0,
      y: 0,
    });
    // Its middle, 535, to the canvas's
    expect(snapBox(turned(485, 1000, 100, 50), lines, 6).x).toBe(5);
    // Of its left edge 4 away and its right edge 2 away, the right one
    expect(snapBox(turned(104, 1000, 594, 50), lines, 6).x).toBe(2);
    // Down, its top to the canvas's middle
    expect(snapBox(turned(600, 963, 10, 10), lines, 6).y).toBe(-3);
  });

  it("goes by how a turned box shows", () => {
    // Upright, it shows 102–122 across: its left edge 2 from the line at 100
    const bar = { ...turned(12, 500, 200, 20), rotation: 90 };
    expect(snapBox(bar, lines, 5).x).toBeCloseTo(-2);
  });

  it("moves a point to the nearest line on each axis", () => {
    expect(snapPoint({ x: 538, y: 1915 }, lines, 6)).toEqual({ x: 2, y: 5 });
    expect(snapPoint({ x: 620, y: 600 }, lines, 6)).toEqual({ x: 0, y: 0 });
  });

  it("draws a line where a box meets others, across all of them", () => {
    const met = snapLines(
      canvas,
      [turned(100, 200, 200, 100), turned(100, 1000, 50, 50)],
      { x: [], y: [450], locked: false },
    );
    // Its left edge on both boxes', its middle down on the guide
    expect(metLines(turned(100, 400, 80, 100), met)).toEqual([
      { axis: "x", at: 100, from: 200, to: 1050 },
      { axis: "y", at: 450, from: -Infinity, to: Infinity },
    ]);
    expect(metLines(turned(400, 600, 80, 100), met)).toEqual([]);
  });

  it("finds a corner where it shows, turned too", () => {
    const box = turned(10, 20, 100, 50);
    expect(cornerOf(box, "nw")).toEqual({ x: 10, y: 20 });
    expect(cornerOf(box, "se")).toEqual({ x: 110, y: 70 });
    // A quarter turn clockwise around its middle (60, 45)
    const nw = cornerOf({ ...box, rotation: 90 }, "nw");
    expect(nw.x).toBeCloseTo(85);
    expect(nw.y).toBeCloseTo(-5);
  });

  it("sticks a dragged corner, along the diagonal with Link on", () => {
    const near = snapLines(canvas, [turned(200, 600, 10, 10)], null);
    const box = turned(0, 0, 100, 100);
    const resized = { ...resizeBox(box, "se", 95, 40), rotation: 0 };
    // Its corner at 195 across, 5 from the box at 200
    expect(
      stickCorner(box, resized, "se", { x: 95, y: 40 }, near, 6, false),
    ).toEqual({ x: 100, y: 40 });

    const wide = turned(0, 0, 100, 50);
    const linked = {
      ...resizeBox(wide, "se", 96, 48, { even: true }),
      rotation: 0,
    };
    // At 196 × 98, 4 short of 200 across: the diagonal takes it there
    const move = stickCorner(
      wide,
      linked,
      "se",
      { x: 96, y: 48 },
      near,
      6,
      true,
    );
    expect(move.x).toBeCloseTo(100);
    expect(move.y).toBeCloseTo(50);
    expect(resizeBox(wide, "se", move.x, move.y, { even: true })).toEqual({
      x: 0,
      y: 0,
      width: 200,
      height: 100,
    });
  });

  it("finds the guide nearest a point", () => {
    const guides = { x: [100, 300], y: [205], locked: false };
    expect(nearGuide({ x: 103, y: 200 }, guides, 4)).toEqual({
      axis: "x",
      index: 0,
    });
    expect(nearGuide({ x: 290, y: 204 }, guides, 4)).toEqual({
      axis: "y",
      index: 0,
    });
    expect(nearGuide({ x: 500, y: 500 }, guides, 4)).toBeNull();
  });

  it("moves, adds and removes a guide", () => {
    const guides = { x: [100, 300], y: [205], locked: true };
    expect(withGuide(guides, "x", 1, 320)).toEqual({
      ...guides,
      x: [100, 320],
    });
    expect(withGuide(guides, "y", null, 960)).toEqual({
      ...guides,
      y: [205, 960],
    });
    expect(withGuide(guides, "x", 0, null)).toEqual({ ...guides, x: [300] });
    // Off the view before it was ever dropped: nothing
    expect(withGuide(guides, "y", null, null)).toEqual(guides);
  });

  it("places a dragged guide on whole px, stuck to a line near it", () => {
    expect(guideAt(537.6, lines.x, 6)).toBe(540);
    expect(guideAt(620.4, lines.x, 6)).toBe(620);
    expect(Object.is(guideAt(-0.4, [], 6), 0)).toBe(true);
  });
});

describe("cropping", () => {
  // A 300 × 200 box, unturned, unflipped
  const pictured = (crop = WHOLE, patch = {}) => ({
    x: 0,
    y: 0,
    width: 300,
    height: 200,
    rotation: 0,
    flip_x: false,
    flip_y: false,
    crop,
    ...patch,
  });
  // A tenth off the left, three tenths off the right, the bottom half off
  const CROP = { left: 0.1, top: 0, right: 0.3, bottom: 0.5 };
  // A rect's numbers without floating point's last digits
  const near = (rect: Record<string, number>) =>
    Object.fromEntries(
      Object.entries(rect).map(([key, n]) => [key, Math.round(n * 1e6) / 1e6]),
    );

  it("finds a picture and the part it keeps in its box, as contain fits it", () => {
    // 400 × 200 whole: at 0.75 to fit 300 wide, 25 down
    expect(pictureFrames(pictured(), { width: 400, height: 200 })).toEqual({
      picture: { x: 0, y: 25, width: 300, height: 150 },
      frame: { x: 0, y: 25, width: 300, height: 150 },
    });
    // 240 × 100 kept, at 1.25: all of it 500 × 250, its left tenth past the
    // box's edge
    const frames = pictureFrames(pictured(CROP), { width: 400, height: 200 });
    expect(near(frames.frame)).toEqual({
      x: 0,
      y: 37.5,
      width: 300,
      height: 125,
    });
    expect(near(frames.picture)).toEqual({
      x: -50,
      y: 37.5,
      width: 500,
      height: 250,
    });
    // Flipped, its right side shows on the left
    expect(
      pictureFrames(pictured(CROP, { flip_x: true }), {
        width: 400,
        height: 200,
      }).picture.x,
    ).toBeCloseTo(-150);
  });

  it("turns a crop into the part it keeps and back, flipped too", () => {
    const picture = { x: -50, y: 10, width: 500, height: 250 };
    for (const flips of [
      { flip_x: false, flip_y: false },
      { flip_x: true, flip_y: true },
    ]) {
      const frame = frameOf(picture, CROP, flips);
      expect(frame.width).toBeCloseTo(300);
      expect(frame.height).toBeCloseTo(125);
      expect(cropOf(picture, frame, flips)).toEqual(CROP);
    }
    expect(
      near(frameOf(picture, CROP, { flip_x: true, flip_y: true })),
    ).toEqual({ x: 100, y: 135, width: 300, height: 125 });
  });

  it("puts a rect of a turned box on the canvas around the box's middle", () => {
    // The left half of a 200 × 100 box turned a quarter, which shows on top
    const left = boxOn(
      { x: 100, y: 100, width: 200, height: 100, rotation: 90 },
      { x: 0, y: 0, width: 100, height: 100 },
    );
    expect(left.x).toBeCloseTo(150);
    expect(left.y).toBeCloseTo(50);
    expect(left).toMatchObject({ width: 100, height: 100, rotation: 90 });
  });

  it("trims a box to a new crop, the picture kept in place", () => {
    const own = { width: 400, height: 200 };
    // The right half kept: the box loses its left half and its empty bands
    expect(recrop(pictured(), own, { ...WHOLE, left: 0.5 })).toEqual({
      x: 150,
      y: 25,
      width: 150,
      height: 150,
      crop: { ...WHOLE, left: 0.5 },
    });
    // And all of it back, as big as it was
    const right = { ...pictured({ ...WHOLE, left: 0.5 }), x: 150, y: 25 };
    expect(recrop({ ...right, width: 150, height: 150 }, own, WHOLE)).toEqual({
      x: 0,
      y: 25,
      width: 300,
      height: 150,
      crop: WHOLE,
    });
  });

  it("trims the other view's box to a new crop as well, none in one view", () => {
    const own = { width: 400, height: 200 };
    const box = pictured();
    const other = {
      x: box.x + 1000,
      y: box.y + 500,
      width: box.width,
      height: box.height,
      rotation: box.rotation,
      flip_x: false,
      flip_y: false,
      hidden: true,
    };
    const media = { ...box, kind: "media" as const };
    expect(
      recropOther({ ...media, other }, own, { ...WHOLE, left: 0.5 }),
    ).toEqual({ ...other, x: 1150, y: 525, width: 150, height: 150 });
    expect(recropOther({ ...media, other: null }, own, WHOLE)).toBeNull();
  });

  it("trims an embed's other box to the part its own whole keeps", () => {
    // Shown 300 × 200, a square in the other view: each its own page
    const embed = { ...pictured(), kind: "overlay" as const };
    const other = {
      ...{ x: 1000, y: 500, width: 200, height: 200, rotation: 0 },
      ...{ flip_x: false, flip_y: false, hidden: false },
    };
    // The shown view's whole, which the other view's page isn't
    const own = { width: 300, height: 200 };

    const kept = recropOther({ ...embed, other }, own, {
      ...WHOLE,
      left: 0.25,
    });
    // The square page's right three quarters, unscaled where it was
    expect(kept).toEqual({ ...other, x: 1050, width: 150, height: 200 });
  });

  it("drags a crop's sides within the picture, and the picture under it", () => {
    const frames = {
      picture: { x: -50, y: 0, width: 500, height: 250 },
      frame: { x: 0, y: 0, width: 300, height: 125 },
    };
    // Its right side out, no further than the picture
    expect(cropDrag(frames, "e", 500, 0, 0).frame).toEqual({
      x: 0,
      y: 0,
      width: 450,
      height: 125,
    });
    // Its top left corner in, never closer than 8 to its other sides
    expect(cropDrag(frames, "nw", 400, 400, 0).frame).toEqual({
      x: 292,
      y: 117,
      width: 8,
      height: 8,
    });
    // Turned a half turn, a drag left moves its left side right
    expect(cropDrag(frames, "w", -20, 0, 180).frame.x).toBeCloseTo(20);
    // The picture moves, as far as the frame stays in it
    expect(cropDrag(frames, null, 30, -500, 0)).toEqual({
      picture: { x: -20, y: -125, width: 500, height: 250 },
      frame: frames.frame,
    });
  });

  it("knows what a picture shows, to reset its crop when it changes", () => {
    expect(pictureSource(element("media", { file: "a.png" }))).toBe("a.png");
    expect(pictureSource(element("gift", { gift: 5655 }))).toBe(5655);
    expect(pictureSource(element("emote"))).toBeNull();
    const timer = element("overlay", { source: { type: "timer" } });
    expect(pictureSource(timer)).toBe(sourceValue({ type: "timer" }));
    expect(pictureSource(element("overlay"))).toBeNull();
    expect(pictureSource(element("shape"))).toBeNull();
  });
});
