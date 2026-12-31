// @vitest-environment jsdom
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  MockInstance,
  vi,
} from "vitest";
import type { StudioMotion } from "../schemas/studio";
import type {
  AlertMediaShow,
  StudioElementView,
  StudioLayerView,
  StudioReact,
  StudioView,
} from "../types/studio";
import {
  createStage,
  EXIT_MS,
  Figure,
  KEEP_DRAWN_MS,
  LATE_MS,
  LOAD_RETRY_MS,
  playGrains,
  LIKE_QUEUE,
  shapePath,
  Stage,
  STALL_MS,
  WEB_FRAME_ALLOW,
  WEB_FRAME_SANDBOX,
} from "./stage";

type TextView = Extract<StudioElementView, { kind: "text" }>;
type ShapeView = Extract<StudioElementView, { kind: "shape" }>;
type BarView = Extract<StudioElementView, { kind: "bar" }>;

const BASE: Omit<TextView, "id" | "kind" | keyof typeof TEXT> = {
  x: 10,
  y: 20,
  width: 300,
  height: 200,
  rotation: 0,
  flip_x: false,
  flip_y: false,
  z: 0,
  opacity: 1,
  shadow: null,
  blur: 0,
  when: "always",
  seconds: 5,
  queue_length: 0,
  entrance: "pop",
  exit: "fade",
  animation: "bounce",
  idle: "float",
};

const TEXT = {
  text: "Hi",
  font: "",
  size: 64,
  color: "#f1f5f9",
  align: "center",
  bold: true,
  halo: true,
  gradient: null,
  outline: null,
  letter_spacing: 0,
  line_height: 115,
  italic: false,
  caps: false,
} as const;

// What a picture element draws when it keeps all of itself
const PICTURE = { crop: null, rounding: 0 };
// A shape element's rectangle
const RECTANGLE = {
  shape: "rectangle",
  sides: 3,
  points: 5,
  gradient: null,
} as const;

// A media element's whole video, looping at full volume
const MEDIA = { start: 0, end: null, loop: true, volume: 100 };

const text = (id: string, fields: Partial<TextView> = {}): TextView => ({
  ...BASE,
  ...TEXT,
  id,
  kind: "text",
  ...fields,
});

// A canvas of layers, back to front
const layered = (...layers: StudioLayerView[]): StudioView => ({
  width: 1080,
  height: 1920,
  sound: true,
  layers,
});

// A canvas of one layer holding the elements
const view = (...elements: StudioElementView[]): StudioView =>
  layered({ id: "l", z: 0, opacity: 1, group: null, elements });

let root: HTMLElement;
let stage: Stage;
const el = (id: string) =>
  root.querySelector<HTMLElement>(`[data-element="${id}"]`)!;
const layerNode = (id: string) =>
  root.querySelector<HTMLElement>(`[data-layer="${id}"]`)!;
const draw = (v: StudioView | null) => stage.update(v);

const body = (id: string) => el(id).querySelector<HTMLElement>(".studio-body")!;

let play: MockInstance;
let load: MockInstance;

beforeEach(() => {
  play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  load = vi
    .spyOn(HTMLMediaElement.prototype, "load")
    .mockImplementation(() => {});
  root = document.createElement("div");
  document.body.append(root);
});

afterEach(() => {
  stage.destroy();
  root.remove();
  vi.useRealTimers();
});

describe("on stream", () => {
  beforeEach(() => {
    stage = createStage(root);
  });

  it("draws each element in its box, stacked by z", () => {
    draw(
      view(
        {
          ...BASE,
          id: "shape",
          kind: "shape",
          ...RECTANGLE,
          color: "#18181b",
          radius: 24,
          border: null,
        },
        text("text", { z: 1, opacity: 0.5, text: "<b>{username}</b>" }),
      ),
    );

    const shape = el("shape");
    expect(shape).toHaveProperty("className", "studio-element studio-shape");
    expect(shape.style.left).toBe("10px");
    expect(shape.style.getPropertyValue("--studio-radius")).toBe("24px");
    const label = el("text");
    expect(label.style.zIndex).toBe("1");
    expect(label.style.opacity).toBe("0.5");
    const words = label.querySelector<HTMLElement>(".studio-text")!;
    expect(words.textContent).toBe("<b>{username}</b>");
    expect(words.querySelector("b")).toBeNull();
    expect(words.className).toBe("studio-text studio-bold studio-halo");
  });

  it("turns an element around its center, and back", () => {
    draw(view(text("t", { rotation: 30 })));
    expect(el("t").style.transform).toBe("rotate(30deg)");

    draw(view(text("t")));
    expect(el("t").style.transform).toBe("");
  });

  it("flips an element along its own sides, before it turns", () => {
    draw(view(text("t", { flip_x: true })));
    expect(el("t").style.transform).toBe("scale(-1, 1)");

    draw(view(text("t", { flip_y: true, rotation: 30 })));
    expect(el("t").style.transform).toBe("rotate(30deg) scale(1, -1)");

    draw(view(text("t")));
    expect(el("t").style.transform).toBe("");
  });

  it("sets a font as one quoted name, Archivo for none", () => {
    draw(view(text("named", { font: 'Comic"; color: red' }), text("plain")));

    const font = (id: string) =>
      el(id).querySelector<HTMLElement>(".studio-text")!.style.fontFamily;
    expect(font("named")).toContain('"Comic\\"; color: red"');
    expect(font("plain")).toContain("Archivo Variable");
  });

  it("draws a text's words in one span, copied plain for its underlay", () => {
    draw(view(text("t", { text: "<b>{username}</b>" })));
    const shown = el("t").querySelector<HTMLElement>(".studio-text")!;
    const words = shown.querySelector<HTMLElement>(".studio-words")!;
    expect(shown.children).toHaveLength(1);
    expect(words.textContent).toBe("<b>{username}</b>");
    expect(shown.dataset.text).toBe("<b>{username}</b>");

    // The same span, its words and copy rewritten
    draw(view(text("t", { text: "Thanks" })));
    expect(shown.querySelector(".studio-words")).toBe(words);
    expect(words.textContent).toBe("Thanks");
    expect(shown.dataset.text).toBe("Thanks");
  });

  it("styles a text's words, and clears each style it drops", () => {
    draw(
      view(
        text("t", {
          align: "right",
          halo: false,
          outline: { color: "#18181b", width: 4 },
          gradient: { color: "#f43f5e", angle: 45 },
          letter_spacing: 10,
          line_height: 150,
          italic: true,
          caps: true,
        }),
      ),
    );
    const shown = el("t").querySelector<HTMLElement>(".studio-text")!;
    const variable = (name: string) => el("t").style.getPropertyValue(name);
    expect(shown.className).toBe(
      "studio-text studio-bold studio-outline studio-gradient",
    );
    expect(shown.style.letterSpacing).toBe("0.1em");
    expect(shown.style.lineHeight).toBe("1.5");
    expect(shown.style.fontStyle).toBe("italic");
    expect(shown.style.textTransform).toBe("uppercase");
    expect(shown.style.textAlign).toBe("right");
    expect(shown.style.justifyItems).toBe("right");
    expect(variable("--studio-outline-color")).toBe("#18181b");
    expect(variable("--studio-outline-width")).toBe("4px");
    expect(variable("--studio-color-2")).toBe("#f43f5e");
    expect(variable("--studio-angle")).toBe("45deg");

    // The halo alone keeps the underlay; the rest goes
    draw(view(text("t")));
    expect(shown.className).toBe("studio-text studio-bold studio-halo");
    expect(shown.style.letterSpacing).toBe("0em");
    expect(shown.style.lineHeight).toBe("1.15");
    expect(shown.style.fontStyle).toBe("");
    expect(shown.style.textTransform).toBe("");
    expect(shown.style.justifyItems).toBe("center");
    for (const name of [
      "--studio-outline-color",
      "--studio-outline-width",
      "--studio-color-2",
      "--studio-angle",
    ]) {
      expect(variable(name)).toBe("");
    }

    // Neither: no underlay
    draw(view(text("t", { halo: false, bold: false })));
    expect(shown.className).toBe("studio-text");
  });

  it("stacks each layer over the whole canvas, its elements inside it", () => {
    draw(
      layered(
        { id: "back", z: 0, opacity: 1, group: null, elements: [text("a")] },
        {
          id: "front",
          z: 2,
          opacity: 1,
          group: null,
          elements: [text("b"), text("c", { z: 1 })],
        },
      ),
    );

    expect(layerNode("back").style.zIndex).toBe("0");
    expect(layerNode("front").style.zIndex).toBe("2");
    expect(layerNode("front").className).toBe("studio-layer");
    expect(el("a").parentElement).toBe(layerNode("back"));
    expect(el("c").parentElement).toBe(layerNode("front"));
    expect(el("c").style.zIndex).toBe("1");
  });

  it("moves an element into its new layer, and a layer that goes takes its elements", () => {
    const clip: StudioElementView = {
      ...BASE,
      id: "clip",
      kind: "media",
      ...MEDIA,
      ...PICTURE,
      src: "/m/a.mp4",
      video: true,
    };
    draw(
      layered(
        { id: "back", z: 0, opacity: 1, group: null, elements: [text("a")] },
        { id: "front", z: 1, opacity: 1, group: null, elements: [clip] },
      ),
    );
    const a = el("a");

    draw(
      layered(
        { id: "back", z: 0, opacity: 1, group: null, elements: [] },
        {
          id: "front",
          z: 1,
          opacity: 1,
          group: null,
          elements: [clip, text("a")],
        },
      ),
    );
    expect(el("a")).toBe(a);
    expect(a.parentElement).toBe(layerNode("front"));

    const video = root.querySelector("video")!;
    draw(layered({ id: "back", z: 0, opacity: 1, group: null, elements: [] }));

    expect(root.querySelector("[data-layer='front']")).toBeNull();
    expect(root.querySelectorAll(".studio-element")).toHaveLength(0);
    expect(video.hasAttribute("src")).toBe(false);
  });

  it("keeps each element and an embed's iframe through updates and reorders", () => {
    const jar: StudioElementView = {
      ...BASE,
      id: "jar",
      kind: "overlay",
      crop: null,
      rounding: 0,
      source: { type: "installed", id: "gift-jar" },
      src: "/gift-jar/",
      label: "Gift Jar",
      viewport: null,
    };
    draw(view(jar, text("text", { z: 1 })));
    const frame = root.querySelector("iframe")!;
    const before = el("jar");

    draw(view(text("text", { z: 0, text: "Moved" }), { ...jar, z: 1 }));

    expect(root.querySelector("iframe")).toBe(frame);
    expect(el("jar")).toBe(before);
    expect(frame.getAttribute("src")).toBe("/gift-jar/");
    expect(before.style.zIndex).toBe("1");
  });

  it("sandboxes a web page's frame before its src, and swaps frames between a web page and Tokio's own", () => {
    // The sandbox each src was set under
    const sandboxes: (string | null)[] = [];
    const set = vi
      .spyOn(HTMLIFrameElement.prototype, "src", "set")
      .mockImplementation(function (this: HTMLIFrameElement, src: string) {
        sandboxes.push(this.getAttribute("sandbox"));
        this.setAttribute("src", src);
      });
    const page: StudioElementView = {
      ...BASE,
      id: "page",
      kind: "overlay",
      crop: null,
      rounding: 0,
      source: { type: "url", url: "https://example.com/" },
      src: "https://example.com/",
      label: "",
      viewport: null,
    };
    draw(view(page));
    const frame = root.querySelector("iframe")!;
    expect(frame.getAttribute("sandbox")).toBe(WEB_FRAME_SANDBOX);
    expect(frame.getAttribute("allow")).toBe(WEB_FRAME_ALLOW);
    // Set once, with the sandbox already on
    expect(set).toHaveBeenCalledTimes(1);
    expect(set.mock.contexts[0]).toBe(frame);
    expect(sandboxes).toEqual([WEB_FRAME_SANDBOX]);

    // Another page keeps the frame and its sandbox
    const other = { type: "url", url: "https://example.org/" } as const;
    draw(view({ ...page, source: other, src: other.url }));
    expect(root.querySelector("iframe")).toBe(frame);
    expect(frame.getAttribute("src")).toBe(other.url);

    // Tokio's own gets a new frame without one
    const timer = { type: "timer" } as const;
    draw(view({ ...page, source: timer, src: "/timer/" }));
    const own = root.querySelector("iframe")!;
    expect(own).not.toBe(frame);
    expect(own.hasAttribute("sandbox")).toBe(false);
    expect(own.hasAttribute("allow")).toBe(false);

    // And back
    draw(view(page));
    const again = root.querySelector("iframe")!;
    expect(again).not.toBe(own);
    expect(again.getAttribute("sandbox")).toBe(WEB_FRAME_SANDBOX);
    expect(root.querySelectorAll("iframe")).toHaveLength(1);
    expect(sandboxes).toEqual([
      WEB_FRAME_SANDBOX,
      WEB_FRAME_SANDBOX,
      null,
      WEB_FRAME_SANDBOX,
    ]);
  });

  it("draws an embed that can't load as nothing, and makes a new element for a new kind", () => {
    draw(
      view({
        ...BASE,
        id: "a",
        kind: "overlay",
        crop: null,
        rounding: 0,
        source: null,
        src: null,
        label: "",
        viewport: null,
      }),
    );
    expect(root.querySelector("iframe")).toBeNull();
    const before = el("a");

    draw(view(text("a")));

    expect(root.querySelector(".studio-element")).not.toBe(before);
    expect(root.querySelectorAll(".studio-element")).toHaveLength(1);
  });

  it("hides a picture that fails, and shows a new one", () => {
    draw(
      view({
        ...BASE,
        id: "g",
        kind: "gift",
        ...PICTURE,
        src: "https://g/rose.png",
      }),
    );
    const img = root.querySelector("img")!;

    img.dispatchEvent(new Event("error"));
    expect(img.classList).toContain("studio-failed");

    draw(
      view({
        ...BASE,
        id: "g",
        kind: "gift",
        ...PICTURE,
        src: "https://g/lion.png",
      }),
    );
    expect(img.classList).not.toContain("studio-failed");
    expect(img.getAttribute("src")).toBe("https://g/lion.png");
    // The browser keeps the last one, the Rose, until it loads
    expect(img.classList).toContain("studio-loading");
    img.dispatchEvent(new Event("load"));
    expect(img.classList).not.toContain("studio-loading");
  });

  it("tries a picture that failed again a while later, not on every view", () => {
    vi.useFakeTimers();
    const gift = () =>
      draw(
        view({
          ...BASE,
          id: "g",
          kind: "gift",
          ...PICTURE,
          src: "https://g/rose.png",
        }),
      );
    gift();
    const img = root.querySelector("img")!;
    const sets = vi.spyOn(img, "src", "set");
    img.dispatchEvent(new Event("error"));

    vi.advanceTimersByTime(LOAD_RETRY_MS - 1);
    gift();
    expect(sets).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    gift();
    gift();
    expect(sets).toHaveBeenCalledExactlyOnceWith("https://g/rose.png");

    img.dispatchEvent(new Event("load"));
    vi.advanceTimersByTime(LOAD_RETRY_MS);
    gift();
    expect(sets).toHaveBeenCalledOnce();
  });

  it("starts a GIF over on each of its events, so one that plays once plays again", () => {
    vi.useFakeTimers();
    const gif = (when: "event" | "animate" | "always") =>
      draw(
        view({
          ...BASE,
          id: "g",
          kind: "media",
          ...MEDIA,
          ...PICTURE,
          src: "/alerts/media/dance.gif",
          video: false,
          when,
        }),
      );
    gif("event");
    const img = root.querySelector("img")!;
    const src = () => img.getAttribute("src");
    img.dispatchEvent(new Event("load"));

    // Chromium starts the animation over for another file only
    stage.react({ element: "g" });
    expect(src()).toBe("/alerts/media/dance.gif?n=1");
    // Not on the views that come while it shows
    gif("event");
    expect(src()).toBe("/alerts/media/dance.gif?n=1");

    // The last picture shows until the new one is there
    expect(img.classList).not.toContain("studio-loading");
  });

  // An animation file's marks, then the bytes that say how often it plays
  const marked = (mark: string, ...bytes: number[]) =>
    new Uint8Array(Array.from(mark, (c) => c.charCodeAt(0)).concat(bytes));
  it.each([
    ["a GIF with no count", "a.gif", marked("GIF89a..."), true],
    [
      "a GIF that plays twice",
      "b.gif",
      marked("GIF89a.NETSCAPE2.0", 3, 1, 2, 0),
      true,
    ],
    [
      "a GIF that loops",
      "c.gif",
      marked("GIF89a.NETSCAPE2.0", 3, 1, 0, 0),
      false,
    ],
    [
      "a WebP that plays once",
      "d.webp",
      marked("RIFF....WEBPVP8X.ANIM", 6, 0, 0, 0, 0, 0, 0, 0, 1, 0),
      true,
    ],
    [
      "a WebP that loops",
      "e.webp",
      marked("RIFF....WEBPVP8X.ANIM", 6, 0, 0, 0, 0, 0, 0, 0, 0, 0),
      false,
    ],
    [
      "a PNG that plays once",
      "f.png",
      marked(".PNG..acTL", 0, 0, 0, 9, 0, 0, 0, 1),
      true,
    ],
    [
      "a PNG that loops",
      "g.png",
      marked(".PNG..acTL", 0, 0, 0, 9, 0, 0, 0, 0),
      false,
    ],
    ["a still PNG", "h.png", marked(".PNG..IDAT"), false],
  ])(
    "plays %s again on the events it moves on, unless it loops",
    async (_, name, file, again) => {
      const src = `/alerts/media/${name}`;
      const read = vi.fn(async (_src: string) => new Response(file));
      vi.stubGlobal("fetch", read);
      const gif = view({
        ...BASE,
        id: "g",
        kind: "media",
        ...MEDIA,
        ...PICTURE,
        src,
        video: false,
        when: "animate",
      });
      draw(gif);
      const img = root.querySelector("img")!;
      img.dispatchEvent(new Event("load"));

      for (let i = 0; i < 3; i++) {
        stage.react({ element: "g" });
        // Its bytes are read and checked
        await vi.waitFor(
          async () => (await read.mock.results[0].value) && true,
        );
        await new Promise((resolve) => setTimeout(resolve));
      }
      vi.unstubAllGlobals();

      expect(img.getAttribute("src")).toBe(again ? `${src}?n=3` : src);
      // Its bytes are read once
      expect(read.mock.calls).toEqual([[src]]);

      // A Test in the editor plays any of them again, unread
      stage.destroy();
      stage = createStage(root, { editing: true });
      draw(gif);
      const tested = root.querySelector("img")!;
      tested.dispatchEvent(new Event("load"));
      stage.react({ element: "g" });
      await Promise.resolve();
      expect(tested.getAttribute("src")).toBe(`${src}?n=1`);
    },
  );

  it("leaves a picture that never moves, or isn't Tokio's, as it is", () => {
    const shows = (src: string) => {
      draw(
        view({
          ...BASE,
          id: "g",
          kind: "media",
          ...MEDIA,
          ...PICTURE,
          src,
          video: false,
          when: "event",
        }),
      );
      const img = root.querySelector("img")!;
      img.dispatchEvent(new Event("load"));
      stage.react({ element: "g" });
      return img.getAttribute("src");
    };
    expect(shows("/alerts/media/photo.jpg")).toBe("/alerts/media/photo.jpg");
    expect(shows("https://cdn/a.gif")).toBe("https://cdn/a.gif");
  });

  it("shows the next viewers' pictures after one that failed", () => {
    const viewer = (name: string) =>
      draw(
        view({
          ...BASE,
          id: "v",
          kind: "viewer",
          ...PICTURE,
          src: `https://p/${name}.webp`,
          name,
        }),
      );
    viewer("sora");
    const img = root.querySelector("img")!;
    img.dispatchEvent(new Event("error"));

    viewer("kai");
    img.dispatchEvent(new Event("load"));

    expect(img.classList).not.toContain("studio-failed");
    expect(root.querySelector(".studio-avatar")!.classList).toContain(
      "studio-has-picture",
    );
  });

  it("draws no circle before its first viewer, when it's on screen already", () => {
    const viewer = (name: string) =>
      draw(
        view({
          ...BASE,
          id: "v",
          kind: "viewer",
          ...PICTURE,
          src: "",
          name,
          when: "animate",
        }),
      );
    viewer("");
    const { classList } = root.querySelector(".studio-avatar")!;
    expect(classList).toContain("studio-nobody");
    viewer("sora");
    expect(classList).not.toContain("studio-nobody");
  });

  it("shows a viewer's initial without a picture or once it fails", () => {
    const viewer = (src: string, name = "🌸sora"): StudioElementView => ({
      ...BASE,
      id: "v",
      kind: "viewer",
      ...PICTURE,
      src,
      name,
    });
    draw(view(viewer("")));
    const avatar = root.querySelector<HTMLElement>(".studio-avatar")!;

    expect(avatar.querySelector(".studio-initial")!.textContent).toBe("🌸");
    expect(avatar.classList).not.toContain("studio-has-picture");
    expect(avatar.style.width).toBe("200px");

    draw(view(viewer("https://p/sora.webp", "sora")));
    // The initial until the picture loads
    expect(avatar.classList).not.toContain("studio-has-picture");
    avatar.querySelector("img")!.dispatchEvent(new Event("load"));
    expect(avatar.classList).toContain("studio-has-picture");
    avatar.querySelector("img")!.dispatchEvent(new Event("error"));
    expect(avatar.classList).not.toContain("studio-has-picture");
    expect(avatar.querySelector(".studio-initial")!.textContent).toBe("S");
  });

  describe("a list", () => {
    type ListView = Extract<StudioElementView, { kind: "list" }>;
    const row = (name: string, fields: object = {}) => ({
      picture: `https://p/${name}.webp`,
      name,
      text: "",
      icon: "",
      value: "",
      ...fields,
    });
    const list = (fields: Partial<ListView> = {}): ListView => ({
      ...BASE,
      id: "l",
      kind: "list",
      source: "gifters",
      rows: [],
      font: "",
      size: 36,
      color: "#f1f5f9",
      value_color: "#f43f5e",
      pictures: true,
      gap: 16,
      ...fields,
    });
    const rows = () => Array.from(root.querySelectorAll(".studio-row"));
    const names = () =>
      rows().map((r) => r.querySelector(".studio-name")!.textContent);

    it("draws a row per viewer: picture, name, message and value", () => {
      draw(
        view(
          list({
            source: "gifts",
            font: "Comic Sans MS",
            gap: 8,
            rows: [
              row("ana", { icon: "https://g/rose.png", value: "×5" }),
              row("bo", { picture: "" }),
            ],
          }),
        ),
      );
      const node = root.querySelector<HTMLElement>(".studio-rows")!;

      expect(node.style.fontFamily).toContain('"Comic Sans MS"');
      expect(node.style.fontSize).toBe("36px");
      expect(node.style.gap).toBe("8px");
      expect(node.style.getPropertyValue("--studio-value-color")).toBe(
        "#f43f5e",
      );
      expect(node.classList).not.toContain("studio-chat");
      expect(names()).toEqual(["ana", "bo"]);
      const [ana, bo] = rows();
      expect(ana.querySelector("img")!.getAttribute("src")).toBe(
        "https://p/ana.webp",
      );
      const icon = ana.querySelector<HTMLImageElement>(".studio-icon")!;
      expect(icon.hidden).toBe(false);
      expect(icon.getAttribute("src")).toBe("https://g/rose.png");
      expect(ana.querySelector(".studio-number")!.textContent).toBe("×5");
      // No picture: the initial
      expect(bo.querySelector(".studio-initial")!.textContent).toBe("B");
      expect(bo.querySelector("img")!.hasAttribute("src")).toBe(false);
      expect(bo.querySelector<HTMLImageElement>(".studio-icon")!.hidden).toBe(
        true,
      );
    });

    it("keeps each viewer's row as rows move, adding and dropping the rest", () => {
      draw(view(list({ rows: [row("ana"), row("bo"), row("cy")] })));
      const [ana, bo] = rows();
      const picture = ana.querySelector("img")!;
      picture.dispatchEvent(new Event("load"));

      draw(
        view(
          list({
            rows: [row("dee"), row("ana", { value: "12" }), row("bo")],
          }),
        ),
      );

      expect(names()).toEqual(["dee", "ana", "bo"]);
      expect(rows()[1]).toBe(ana);
      expect(rows()[2]).toBe(bo);
      // The same picture, still shown
      expect(ana.querySelector("img")).toBe(picture);
      expect(ana.querySelector(".studio-avatar")!.classList).toContain(
        "studio-has-picture",
      );
      expect(ana.querySelector(".studio-number")!.textContent).toBe("12");
    });

    it("puts chat at the bottom, a message after its name", () => {
      draw(
        view(
          list({
            source: "chat",
            rows: [row("ana", { text: "hi" }), row("bo", { text: "hey" })],
          }),
        ),
      );

      expect(root.querySelector(".studio-rows")!.classList).toContain(
        "studio-chat",
      );
      expect(rows()[1].querySelector(".studio-message")!.textContent).toBe(
        "hey",
      );
    });

    it("loads no pictures with them off", () => {
      draw(view(list({ pictures: false, rows: [row("ana")] })));

      expect(root.querySelector(".studio-rows")!.classList).toContain(
        "studio-no-pictures",
      );
      expect(rows()[0].querySelector("img")!.hasAttribute("src")).toBe(false);
      expect(rows()[0].querySelector(".studio-initial")!.textContent).toBe("A");
    });
  });

  it("frees a video's player when its element goes", () => {
    draw(
      view({
        ...BASE,
        id: "clip",
        kind: "media",
        ...MEDIA,
        ...PICTURE,
        src: "/m/a.mp4",
        video: true,
      }),
    );
    const video = root.querySelector("video")!;
    expect(video.getAttribute("src")).toBe("/m/a.mp4");

    draw(view());

    expect(video.hasAttribute("src")).toBe(false);
    expect(load).toHaveBeenCalled();
  });

  it("shows an element on its event for its seconds, then plays its exit and hides it", () => {
    vi.useFakeTimers();
    const shows = { when: "event", seconds: 3, exit: "wipe" } as const;
    draw(view(text("t", { ...shows, entrance: "slide" })));
    expect(body("t").classList).toContain("studio-hidden");

    stage.react({ element: "t", text: "Thanks Sora" });
    expect(body("t").className).toBe("studio-body studio-enter-slide");
    expect(el("t").textContent).toBe("Thanks Sora");

    // Updates while it shows keep it on screen
    vi.advanceTimersByTime(2000);
    draw(view(text("t", { ...shows, text: "Thanks Sora" })));
    expect(body("t").classList).not.toContain("studio-hidden");

    vi.advanceTimersByTime(1000);
    expect(body("t").className).toBe("studio-body studio-exit-wipe");

    vi.advanceTimersByTime(EXIT_MS);
    expect(body("t").className).toBe("studio-body studio-hidden");
  });

  it("gives each event its own turn, in order, once the one before has left", () => {
    vi.useFakeTimers();
    const shows = { when: "event", seconds: 3, exit: "wipe" } as const;
    draw(view(text("t", shows)));
    stage.react({ element: "t", text: "Thanks Sora" });

    vi.advanceTimersByTime(2000);
    stage.react({ element: "t", text: "Thanks Kai" });
    stage.react({ element: "t", text: "Thanks Mia" });
    // A view has the newest event's words: the one on screen keeps its own
    draw(view(text("t", { ...shows, text: "Thanks Mia" })));
    expect(el("t").textContent).toBe("Thanks Sora");

    // Its seconds don't start over, and its exit is its turn too
    vi.advanceTimersByTime(1000);
    expect(body("t").className).toBe("studio-body studio-exit-wipe");
    expect(el("t").textContent).toBe("Thanks Sora");
    vi.advanceTimersByTime(EXIT_MS);
    expect(body("t").className).toBe("studio-body studio-enter-pop");
    expect(el("t").textContent).toBe("Thanks Kai");
    draw(view(text("t", { ...shows, text: "Thanks Mia" })));
    expect(el("t").textContent).toBe("Thanks Kai");

    vi.advanceTimersByTime(3000 + EXIT_MS);
    expect(body("t").className).toBe("studio-body studio-enter-pop");
    expect(el("t").textContent).toBe("Thanks Mia");

    vi.advanceTimersByTime(3000 + EXIT_MS);
    expect(body("t").className).toBe("studio-body studio-hidden");
  });

  it("queues every event with no queue length, but a Like's only while fewer than LIKE_QUEUE wait", () => {
    vi.useFakeTimers();
    draw(view(text("t", { when: "event", seconds: 1 })));
    stage.react({ element: "t", text: "0" });
    // A Like's waits behind a short queue
    stage.react({ element: "t", text: "like", like: true });
    for (let i = 1; i <= LIKE_QUEUE + 5; i++) {
      stage.react({ element: "t", text: `${i}` });
    }
    // Not behind a long one
    stage.react({ element: "t", text: "late like", like: true });

    vi.advanceTimersByTime(1000 + EXIT_MS);
    expect(el("t").textContent).toBe("like");
    for (let i = 1; i <= LIKE_QUEUE + 5; i++) {
      vi.advanceTimersByTime(1000 + EXIT_MS);
      expect(el("t").textContent).toBe(`${i}`);
    }
    vi.advanceTimersByTime(1000 + EXIT_MS);
    expect(body("t").classList).toContain("studio-hidden");
  });

  it("drops every event past its queue length, a Like's too", () => {
    vi.useFakeTimers();
    draw(view(text("t", { when: "event", seconds: 1, queue_length: 2 })));
    for (const name of ["0", "1", "2", "3"]) {
      stage.react({ element: "t", text: name });
    }
    stage.react({ element: "t", text: "like", like: true });

    vi.advanceTimersByTime(1000 + EXIT_MS);
    expect(el("t").textContent).toBe("1");
    vi.advanceTimersByTime(1000 + EXIT_MS);
    expect(el("t").textContent).toBe("2");
    vi.advanceTimersByTime(1000 + EXIT_MS);
    expect(body("t").classList).toContain("studio-hidden");
  });

  it("forgets the events waiting when its When changes", () => {
    vi.useFakeTimers();
    draw(view(text("t", { when: "event", seconds: 1 })));
    stage.react({ element: "t", text: "Sora" });
    stage.react({ element: "t", text: "Kai" });

    draw(view(text("t", { when: "always", seconds: 1 })));
    draw(view(text("t", { when: "event", seconds: 1 })));
    vi.advanceTimersByTime(1000 + EXIT_MS);

    expect(body("t").classList).toContain("studio-hidden");
  });

  it("starts an element over on each event in the editor, so a Test shows at once", () => {
    vi.useFakeTimers();
    stage = createStage(root, { editing: true });
    draw(view(text("t", { when: "event", seconds: 3 })));
    stage.react({ element: "t", text: "Thanks Sora" });

    vi.advanceTimersByTime(2000);
    stage.react({ element: "t", text: "Thanks Kai" });
    expect(el("t").textContent).toBe("Thanks Kai");
    // A view shows its words at once, as they're typed
    draw(view(text("t", { when: "event", seconds: 3, text: "Hi {username}" })));
    expect(el("t").textContent).toBe("Hi {username}");

    // Its seconds started over
    vi.advanceTimersByTime(2000);
    expect(body("t").classList).toContain("studio-enter-pop");
    vi.advanceTimersByTime(1000);
    expect(body("t").classList).toContain("studio-exit-fade");
  });

  it("starts a video over each time its element shows", () => {
    draw(
      view({
        ...BASE,
        id: "clip",
        kind: "media",
        ...MEDIA,
        ...PICTURE,
        src: "/m/a.mp4",
        video: true,
        when: "event",
      }),
    );
    const video = root.querySelector("video")!;
    video.currentTime = 4;

    stage.react({ element: "clip" });

    expect(video.currentTime).toBe(0);
    expect(play).toHaveBeenCalled();
  });

  it("plays a moving element's animation again on each event, with the new picture", () => {
    draw(
      view({
        ...BASE,
        id: "v",
        kind: "viewer",
        ...PICTURE,
        src: "",
        name: "",
        when: "animate",
        animation: "shake",
      }),
    );

    stage.react({ element: "v", picture: "https://p/kai.webp", name: "Kai" });
    expect(body("v").className).toBe("studio-body studio-play-shake");
    expect(root.querySelector("img")!.getAttribute("src")).toBe(
      "https://p/kai.webp",
    );

    body("v").classList.add("studio-enter-pop");
    stage.react({ element: "v" });
    expect(body("v").className).toBe("studio-body studio-play-shake");
    expect(body("v").classList).not.toContain("studio-hidden");
  });

  it("fades a group's layer by its opacity", () => {
    draw(
      layered({
        id: "g",
        z: 0,
        opacity: 0.5,
        group: null,
        elements: [text("t")],
      }),
    );

    expect(layerNode("g").style.opacity).toBe("0.5");
  });

  it("draws a shape's border inside it, and no fill when it has none", () => {
    draw(
      view({
        ...BASE,
        id: "s",
        kind: "shape",
        ...RECTANGLE,
        color: null,
        radius: 0,
        border: { color: "#445566", width: 8 },
      }),
    );

    expect(el("s").style.getPropertyValue("--studio-color")).toBe(
      "transparent",
    );
    expect(el("s").style.getPropertyValue("--studio-border")).toBe(
      "8px solid #445566",
    );
  });

  it("draws an ellipse as its painted body, and the other shapes as one path", () => {
    const shape = (fields: Partial<ShapeView>): ShapeView => ({
      ...BASE,
      id: "s",
      kind: "shape",
      ...RECTANGLE,
      color: "#18181b",
      radius: 24,
      border: null,
      ...fields,
    });
    draw(view(shape({ shape: "ellipse" })));
    expect(el("s").style.getPropertyValue("--studio-radius")).toBe("50%");
    expect(el("s").querySelector("svg")).toBeNull();

    // A triangle in its 300 × 200 box, bordered inside its edge
    draw(
      view(
        shape({
          shape: "polygon",
          sides: 3,
          border: { color: "#445566", width: 8 },
        }),
      ),
    );
    const figure = el("s").querySelector("svg")!;
    const path = figure.querySelector("path")!;
    expect(figure.getAttribute("class")).toBe("studio-figure");
    expect(figure.getAttribute("viewBox")).toBe("0 0 300 200");
    expect(path.getAttribute("d")).toBe("M150 0L300 200L0 200Z");
    expect(path.getAttribute("fill")).toBe("#18181b");
    expect(path.getAttribute("stroke")).toBe("#445566");
    expect(path.getAttribute("stroke-width")).toBe("16");
    expect(figure.style.clipPath).toBe('path("M150 0L300 200L0 200Z")');
    // The body's own paint stays off
    expect(el("s").style.getPropertyValue("--studio-color")).toBe(
      "transparent",
    );
    expect(el("s").style.getPropertyValue("--studio-border")).toBe("none");

    draw(view(shape({ shape: "heart", color: null })));
    expect(el("s").querySelector("svg")).toBe(figure);
    expect(path.getAttribute("fill")).toBe("none");
    expect(path.getAttribute("stroke")).toBe("none");

    draw(view(shape({ shape: "rectangle" })));
    expect(el("s").querySelector("svg")).toBeNull();
    expect(el("s").style.getPropertyValue("--studio-radius")).toBe("24px");
  });

  it("paints a shape's gradient on its body, or on its figure under an unfilled path", () => {
    const shape = (fields: Partial<ShapeView>): ShapeView => ({
      ...BASE,
      id: "s",
      kind: "shape",
      ...RECTANGLE,
      color: "#18181b",
      gradient: { color: "#f43f5e", angle: 45 },
      radius: 0,
      border: null,
      ...fields,
    });
    draw(view(shape({})));
    expect(el("s").classList).toContain("studio-gradient");
    expect(el("s").style.getPropertyValue("--studio-color")).toBe("#18181b");
    expect(el("s").style.getPropertyValue("--studio-color-2")).toBe("#f43f5e");
    expect(el("s").style.getPropertyValue("--studio-angle")).toBe("45deg");

    draw(view(shape({ shape: "star", border: { color: "#fff", width: 4 } })));
    const figure = el("s").querySelector("svg")!;
    const path = figure.querySelector("path")!;
    // The figure paints it: the body stays clear
    expect(el("s").classList).not.toContain("studio-gradient");
    expect(figure.classList).toContain("studio-gradient");
    expect(figure.style.getPropertyValue("--studio-color")).toBe("#18181b");
    expect(path.getAttribute("fill")).toBe("none");
    expect(path.getAttribute("stroke")).toBe("#fff");

    // Without a fill there's no gradient (the view's is null)
    draw(view(shape({ shape: "star", color: null, gradient: null })));
    expect(figure.classList).not.toContain("studio-gradient");
    expect(path.getAttribute("fill")).toBe("none");
    draw(view(shape({ color: null, gradient: null })));
    expect(el("s").classList).not.toContain("studio-gradient");
  });

  it("draws a goal bar's track and fill, and fills it in place", () => {
    const bar = (fields: Partial<BarView> = {}): BarView => ({
      ...BASE,
      id: "b",
      kind: "bar",
      width: 720,
      height: 56,
      fill: 0.25,
      color: "#f43f5e",
      gradient: null,
      track: "#18181bd9",
      rounding: 50,
      vertical: false,
      ...fields,
    });
    draw(view(bar()));
    const fill = body("b").querySelector<HTMLElement>(".studio-bar-fill")!;
    expect(body("b").children).toHaveLength(1);
    expect(fill.style.width).toBe("25%");
    expect(fill.style.height).toBe("100%");
    // The gradient spans the whole track, whatever the fill
    expect(fill.style.backgroundSize).toBe("720px 56px");
    expect(el("b").style.getPropertyValue("--studio-color")).toBe("#f43f5e");
    expect(el("b").style.getPropertyValue("--studio-track")).toBe("#18181bd9");
    // Half the shorter side: a pill
    expect(el("b").style.getPropertyValue("--studio-radius")).toBe("28px");
    expect(el("b").classList).not.toContain("studio-gradient");

    draw(
      view(
        bar({
          fill: 1,
          rounding: 25,
          gradient: { color: "#f1f5f9", angle: 90 },
        }),
      ),
    );
    // The same node, so its length eases
    expect(body("b").querySelector(".studio-bar-fill")).toBe(fill);
    expect(fill.style.width).toBe("100%");
    expect(el("b").style.getPropertyValue("--studio-radius")).toBe("14px");
    expect(el("b").classList).toContain("studio-gradient");
    expect(el("b").style.getPropertyValue("--studio-color-2")).toBe("#f1f5f9");
    expect(el("b").style.getPropertyValue("--studio-angle")).toBe("90deg");

    // From the bottom up
    draw(view(bar({ width: 56, height: 720, fill: 0.6, vertical: true })));
    expect(fill.style.width).toBe("100%");
    expect(fill.style.height).toBe("60%");
    expect(fill.style.backgroundSize).toBe("56px 720px");
    expect(el("b").classList).not.toContain("studio-gradient");
    expect(el("b").style.getPropertyValue("--studio-color-2")).toBe("");
  });

  it("shows on an emote element the emote its event sent", () => {
    draw(
      view({
        ...BASE,
        id: "e",
        kind: "emote",
        ...PICTURE,
        src: null,
        when: "event",
      }),
    );

    stage.react({ element: "e", picture: "https://e/1.png" });
    expect(root.querySelector("img")!.getAttribute("src")).toBe(
      "https://e/1.png",
    );
  });

  it("shows on a gift element the gift its event sent", () => {
    draw(
      view({
        ...BASE,
        id: "g",
        kind: "gift",
        ...PICTURE,
        src: null,
        when: "event",
      }),
    );

    stage.react({ element: "g", picture: "https://g/lion.png" });
    expect(root.querySelector("img")!.getAttribute("src")).toBe(
      "https://g/lion.png",
    );
  });

  it("scales the canvas to fit the root, centered, and again on resize", () => {
    const size = { width: 540, height: 1080 };
    Object.defineProperty(root, "clientWidth", { get: () => size.width });
    Object.defineProperty(root, "clientHeight", { get: () => size.height });
    draw(view());

    expect(stage.fit()).toEqual({ scale: 0.5, left: 0, top: 60 });

    size.width = 1000;
    window.dispatchEvent(new Event("resize"));

    expect(stage.fit()).toEqual({ scale: 0.5625, left: 196.25, top: 0 });
    expect(root.querySelector<HTMLElement>(".studio-canvas")!.style).toEqual(
      expect.objectContaining({
        width: "1080px",
        transform: "translate(196.25px, 0px) scale(0.5625)",
      }),
    );
  });

  it("clears for a null view, and destroy takes everything away", () => {
    draw(view(text("t")));
    draw(null);
    expect(root.querySelectorAll(".studio-layer")).toHaveLength(0);
    expect(root.querySelectorAll(".studio-element")).toHaveLength(0);

    stage.destroy();
    expect(root.innerHTML).toBe("");
    expect(root.classList).not.toContain("studio-stage");
  });
});

describe("effects", () => {
  beforeEach(() => {
    stage = createStage(root);
  });

  const SHADOW = { color: "#ff00ff", blur: 12, x: 10, y: 0 };

  it("blurs and shadows the element's node, not its body, and clears them", () => {
    draw(view(text("t", { blur: 4, shadow: SHADOW })));
    expect(el("t").style.filter).toBe(
      "blur(4px) drop-shadow(10px 0px 12px var(--studio-shadow))",
    );
    expect(el("t").style.getPropertyValue("--studio-shadow")).toBe("#ff00ff");
    expect(body("t").style.filter).toBe("");

    draw(view(text("t", { shadow: { ...SHADOW, x: 0, y: 0 } })));
    // A glow: no offset, and no blur of its own
    expect(el("t").style.filter).toBe(
      "drop-shadow(0px 0px 12px var(--studio-shadow))",
    );

    draw(view(text("t")));
    expect(el("t").style.filter).toBe("");
    expect(el("t").style.getPropertyValue("--studio-shadow")).toBe("");
  });

  it("turns the offset back for a rotated or flipped element, so it falls the same way", () => {
    // Turned a quarter clockwise, its own up is the screen's right
    draw(view(text("t", { rotation: 90, shadow: SHADOW })));
    expect(el("t").style.filter).toBe(
      "drop-shadow(0px -10px 12px var(--studio-shadow))",
    );

    // Mirrored, its own left is the screen's right
    draw(view(text("t", { flip_x: true, shadow: SHADOW })));
    expect(el("t").style.filter).toBe(
      "drop-shadow(-10px 0px 12px var(--studio-shadow))",
    );

    draw(view(text("t", { rotation: 90, flip_y: true, shadow: SHADOW })));
    expect(el("t").style.filter).toBe(
      "drop-shadow(0px 10px 12px var(--studio-shadow))",
    );
  });
});

describe("cropped and rounded pictures", () => {
  beforeEach(() => {
    stage = createStage(root);
  });

  // A picture's own size, as it reads once it loads
  const ownSize = (media: Element, width: number, height: number) => {
    const [w, h] =
      media instanceof HTMLVideoElement
        ? ["videoWidth", "videoHeight"]
        : ["naturalWidth", "naturalHeight"];
    Object.defineProperty(media, w, { value: width, configurable: true });
    Object.defineProperty(media, h, { value: height, configurable: true });
  };
  // Its left half and its bottom half cut away, in a 300 × 200 box
  const CROP = { left: 0.25, top: 0, right: 0.25, bottom: 0.5 };
  const placed = (media: HTMLElement) => {
    const { left, top, width, height, clipPath, visibility } = media.style;
    return { left, top, width, height, clipPath, visibility };
  };

  it("keeps a picture in its place while its own file loads again, not another's", () => {
    vi.useFakeTimers();
    const shows = (src: string) =>
      draw(
        view({
          ...BASE,
          id: "m",
          kind: "media",
          ...MEDIA,
          src,
          video: false,
          when: "event",
          crop: CROP,
          rounding: 0,
        }),
      );
    shows("/alerts/media/m.gif");
    const img = el("m").querySelector("img")!;
    ownSize(img, 300, 200);
    img.dispatchEvent(new Event("load"));
    expect(placed(img).visibility).toBe("");

    // Its event starts it over, and a view comes before it's back
    stage.react({ element: "m" });
    ownSize(img, 0, 0);
    shows("/alerts/media/m.gif");
    expect(placed(img)).toMatchObject({ visibility: "", width: "600px" });

    shows("/alerts/media/other.gif");
    expect(placed(img).visibility).toBe("hidden");
  });

  it("lays a cropped picture out once its size is read, clipped to what it keeps", () => {
    draw(
      view({
        ...BASE,
        id: "m",
        kind: "media",
        ...MEDIA,
        src: "/media/m.png",
        video: false,
        crop: CROP,
        rounding: 10,
      }),
    );
    const img = el("m").querySelector("img")!;

    // Never uncut, not even before it loads
    expect(img.classList).toContain("studio-cut");
    expect(img.style.visibility).toBe("hidden");
    expect(stage.picture("m")).toBeNull();

    ownSize(img, 400, 200);
    img.dispatchEvent(new Event("load"));
    // The 200 × 100 it keeps, at 1.5 to fit 300 wide, 25 down to center it
    expect(placed(img)).toEqual({
      left: "-150px",
      top: "25px",
      width: "600px",
      height: "300px",
      clipPath: "inset(0px 150px 150px 150px round 15px)",
      visibility: "",
    });
    expect(stage.picture("m")).toEqual({ width: 400, height: 200 });

    // Uncut again, the stylesheet's contain
    draw(
      view({
        ...BASE,
        id: "m",
        kind: "media",
        ...MEDIA,
        src: "/media/m.png",
        video: false,
        ...PICTURE,
      }),
    );
    expect(img.classList).not.toContain("studio-cut");
    expect(img.hasAttribute("style")).toBe(false);
  });

  // A 300 x 200 embed, whole unless the fields cut it
  const embed = (
    fields: Partial<Extract<StudioElementView, { kind: "overlay" }>> = {},
  ): StudioElementView => ({
    ...BASE,
    id: "jar",
    kind: "overlay",
    ...PICTURE,
    source: { type: "installed", id: "gift-jar" },
    src: "/gift-jar/",
    label: "Gift Jar",
    viewport: null,
    ...fields,
  });

  it("lays an embed's iframe out at the box it would have uncropped, clipped in place", () => {
    draw(
      view(
        embed({
          crop: { left: 0.25, top: 0, right: 0, bottom: 0 },
          rounding: 10,
        }),
      ),
    );
    const frame = root.querySelector("iframe")!;

    // Never scaled: 300 / 0.75 wide, the cut part left of the box
    expect(frame.classList).toContain("studio-cut");
    expect(placed(frame)).toEqual({
      left: "-100px",
      top: "0px",
      width: "400px",
      height: "200px",
      clipPath: "inset(0px 0px 0px 100px round 20px)",
      visibility: "",
    });

    // A new crop moves the same iframe, which would reload otherwise
    draw(view(embed({ crop: { left: 0, top: 0.5, right: 0, bottom: 0 } })));
    expect(root.querySelector("iframe")).toBe(frame);
    expect(frame.getAttribute("src")).toBe("/gift-jar/");
    expect(placed(frame)).toMatchObject({
      left: "0px",
      top: "-200px",
      width: "300px",
      height: "400px",
    });

    draw(view(embed()));
    expect(root.querySelector("iframe")).toBe(frame);
    expect(frame.classList).not.toContain("studio-cut");
    expect(frame.hasAttribute("style")).toBe(false);
  });

  it("zooms an embed's page to its box, laid out in its own px in the same iframe", () => {
    draw(view(embed({ viewport: { width: 600, height: 400 } })));
    const frame = root.querySelector("iframe")!;
    expect(placed(frame)).toMatchObject({
      left: "0px",
      top: "0px",
      width: "600px",
      height: "400px",
    });
    expect(frame.style.transform).toBe("scale(0.5)");

    // A box of another shape fills up: the page gets more room, never less
    draw(view(embed({ viewport: { width: 600, height: 200 } })));
    expect(root.querySelector("iframe")).toBe(frame);
    expect(placed(frame)).toMatchObject({ width: "600px", height: "400px" });

    // Bigger than its page, it zooms in
    draw(view(embed({ viewport: { width: 150, height: 100 } })));
    expect(placed(frame)).toMatchObject({ width: "150px", height: "100px" });
    expect(frame.style.transform).toBe("scale(2)");

    draw(view(embed()));
    expect(frame.hasAttribute("style")).toBe(false);
  });

  it("crops and rounds a zoomed embed where it would an unscaled one", () => {
    draw(
      view(
        embed({
          crop: { left: 0.25, top: 0, right: 0, bottom: 0 },
          rounding: 10,
          viewport: { width: 800, height: 400 },
        }),
      ),
    );
    const frame = root.querySelector("iframe")!;
    // 400 x 200 of the canvas, the cut 100 px and the 20 px corners of it
    // twice as many in the page
    expect(placed(frame)).toMatchObject({
      left: "-100px",
      width: "800px",
      height: "400px",
      clipPath: "inset(0px 0px 0px 200px round 40px)",
    });
    expect(frame.style.transform).toBe("scale(0.5)");
    expect(stage.picture("jar")).toEqual({ width: 400, height: 200 });
  });

  // An embedded alert, and what a Test shows in it
  const alertEmbed = (
    fields: Partial<Extract<StudioElementView, { kind: "overlay" }>> = {},
  ) =>
    embed({
      source: { type: "alert", id: "gifts", profiles: {} },
      src: "/alerts/gifts/",
      label: "Gifts",
      ...fields,
    });
  const media: AlertMediaShow = {
    src: "/alerts/media/clip.mp4",
    kind: "video",
    duration: 5,
    volume: 80,
    start: 0,
    end: null,
  };

  it("hands an embedded alert's Test media to its page, on stream", () => {
    draw(view(alertEmbed()));
    const frame = root.querySelector("iframe")!;
    const post = vi.spyOn(frame.contentWindow!, "postMessage");

    stage.react({ element: "jar", media });
    expect(post).toHaveBeenCalledExactlyOnceWith(
      { type: "tokio:alert:media", data: media },
      location.origin,
    );

    // A react without media hands nothing
    stage.react({ element: "jar" });
    expect(post).toHaveBeenCalledOnce();
  });

  it("keeps an embedded alert in for its react's seconds, its alert's media's, not its own", () => {
    vi.useFakeTimers();
    draw(view(alertEmbed({ when: "event", seconds: 2, exit: "fade" })));
    expect(body("jar").classList).toContain("studio-hidden");

    stage.react({ element: "jar", seconds: 5 });
    vi.advanceTimersByTime(4999 - EXIT_MS);
    expect(body("jar").className).toBe("studio-body studio-enter-pop");
    vi.advanceTimersByTime(1);
    expect(body("jar").className).toBe("studio-body studio-exit-fade");
    // Its media goes at 5 s, as the exit ends
    vi.advanceTimersByTime(EXIT_MS);
    expect(body("jar").classList).toContain("studio-hidden");
  });

  it("brings an embedded alert in again with its alert's next media, without waiting", () => {
    vi.useFakeTimers();
    draw(view(alertEmbed({ when: "event", seconds: 2, exit: "fade" })));
    stage.react({ element: "jar", seconds: 5 });

    // Its alert queues its media already: it comes in with the next one
    vi.advanceTimersByTime(4000);
    stage.react({ element: "jar", seconds: 5 });
    vi.advanceTimersByTime(4999 - EXIT_MS);
    expect(body("jar").className).toBe("studio-body studio-enter-pop");
    vi.advanceTimersByTime(1);
    expect(body("jar").className).toBe("studio-body studio-exit-fade");
  });

  it("leaves an embedded alert's media to the editor's own preview", () => {
    stage = createStage(root, { slots: true, editing: true });
    draw(view(alertEmbed()));

    expect(() => stage.react({ element: "jar", media })).not.toThrow();
    expect(root.querySelector("iframe")).toBeNull();
    expect(stage.slot("jar")?.childElementCount).toBe(0);
  });

  it("lays an editor's slot out the same, and answers an embed's whole before any picture inside it", () => {
    stage = createStage(root, { slots: true, editing: true });
    draw(
      view(
        embed({
          crop: { left: 0.25, top: 0, right: 0, bottom: 0 },
          rounding: 10,
        }),
      ),
    );
    const slot = stage.slot("jar")!;
    // A games preview's picture, which would be read as the embed's own
    const img = document.createElement("img");
    ownSize(img, 10, 10);
    slot.append(img);

    expect(slot.classList).toContain("studio-cut");
    expect(placed(slot)).toMatchObject({
      left: "-100px",
      width: "400px",
      height: "200px",
      clipPath: "inset(0px 0px 0px 100px round 20px)",
    });
    expect(stage.picture("jar")).toEqual({ width: 400, height: 200 });

    draw(view(embed()));
    expect(stage.slot("jar")).toBe(slot);
    expect(stage.picture("jar")).toEqual({ width: 300, height: 200 });
  });

  it("rounds a whole picture's corners, and lays out a video once it knows its size", () => {
    draw(
      view({
        ...BASE,
        id: "v",
        kind: "media",
        ...MEDIA,
        src: "/media/v.webm",
        video: true,
        crop: null,
        rounding: 50,
      }),
    );
    const video = el("v").querySelector("video")!;
    ownSize(video, 200, 200);
    video.dispatchEvent(new Event("loadedmetadata"));

    // Square in a 300 × 200 box: 200 wide, 50 in, a circle
    expect(placed(video)).toMatchObject({
      left: "50px",
      top: "0px",
      width: "200px",
      clipPath: "inset(0px 0px 0px 0px round 100px)",
    });
  });

  it("lays a gift out again when the one a viewer sends loads", () => {
    draw(
      view({
        ...BASE,
        id: "g",
        kind: "gift",
        src: null,
        when: "event",
        crop: CROP,
        rounding: 0,
      }),
    );
    const img = el("g").querySelector("img")!;
    stage.react({ element: "g", picture: "https://g/lion.png" });
    expect(img.style.visibility).toBe("hidden");

    ownSize(img, 200, 200);
    img.dispatchEvent(new Event("load"));
    // 100 × 100 kept, at 2 to fit 200 tall, centered 50 in
    expect(placed(img)).toMatchObject({
      left: "-50px",
      top: "0px",
      width: "400px",
      height: "400px",
    });
  });

  it("rounds a viewer's circle by its rounding, and covers it with what it keeps", () => {
    draw(
      view({
        ...BASE,
        id: "v",
        kind: "viewer",
        src: "https://p/sora.webp",
        name: "sora",
        crop: { left: 0.5, top: 0, right: 0, bottom: 0 },
        rounding: 25,
      }),
    );
    const avatar = root.querySelector<HTMLElement>(".studio-avatar")!;
    const img = avatar.querySelector("img")!;
    // A quarter of its 200 px side
    expect(avatar.style.borderRadius).toBe("50px");

    ownSize(img, 100, 100);
    img.dispatchEvent(new Event("load"));
    // Its right half, 50 × 100, covering 200 × 200 at 4
    expect(placed(img)).toMatchObject({
      left: "-200px",
      top: "-100px",
      width: "400px",
      height: "400px",
    });
  });
});

// What the stage reads of a video's playback, which play, pause and a seek
// change as a browser would
type Playback = {
  paused: boolean;
  ended: boolean;
  duration: number;
  currentTime: number;
};
const playbacks = new WeakMap<HTMLMediaElement, Playback>();
const playbackOf = (media: HTMLMediaElement) => {
  let state = playbacks.get(media);
  if (!state) {
    state = { paused: true, ended: false, duration: NaN, currentTime: 0 };
    playbacks.set(media, state);
  }
  return state;
};

const fakePlayers = () => {
  for (const key of ["paused", "ended", "duration"] as const) {
    vi.spyOn(HTMLMediaElement.prototype, key, "get").mockImplementation(
      function (this: HTMLMediaElement) {
        return playbackOf(this)[key];
      },
    );
  }
  vi.spyOn(HTMLMediaElement.prototype, "currentTime", "get").mockImplementation(
    function (this: HTMLMediaElement) {
      return playbackOf(this).currentTime;
    },
  );
  vi.spyOn(HTMLMediaElement.prototype, "currentTime", "set").mockImplementation(
    function (this: HTMLMediaElement, time: number) {
      Object.assign(playbackOf(this), { currentTime: time, ended: false });
    },
  );
  play.mockImplementation(function (this: HTMLMediaElement) {
    Object.assign(playbackOf(this), { paused: false, ended: false });
    return Promise.resolve();
  });
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(function (
    this: HTMLMediaElement,
  ) {
    playbackOf(this).paused = true;
  });
};

describe("cameras", () => {
  type CameraView = Extract<StudioElementView, { kind: "camera" }>;
  const SRC = "/studio/camera/key?device=&label=&quality=720p";
  // Where the stream opens: the src resolved against the page
  const ws = (src: string) => `ws://${location.host}${src}`;
  const TYPE = 'video/mp4; codecs="avc1.42e01f"';
  const camera = (fields: Partial<CameraView> = {}): CameraView => ({
    ...BASE,
    ...PICTURE,
    id: "c",
    kind: "camera",
    src: SRC,
    ...fields,
  });
  const videoOf = () => el("c").querySelector("video")!;
  const bytes = (n: number) => new Uint8Array([n]);

  class FakeBuffer extends EventTarget {
    mode = "segments";
    updating = false;
    appended: number[] = [];
    removed: [number, number][] = [];
    ranges: [number, number][] = [];
    buffered = {
      length: 0,
      start: (i: number) => this.ranges[i][0],
      end: (i: number) => this.ranges[i][1],
    };
    constructor(public type: string) {
      super();
    }
    appendBuffer(data: ArrayBuffer) {
      if (this.updating) throw new DOMException("", "InvalidStateError");
      this.updating = true;
      this.appended.push(new Uint8Array(data)[0]);
    }
    remove(start: number, end: number) {
      this.updating = true;
      this.removed.push([start, end]);
    }
    // The append or removal finished, with what's buffered now
    done(...ranges: [number, number][]) {
      if (ranges.length) this.ranges = ranges;
      this.buffered.length = this.ranges.length;
      this.updating = false;
      this.dispatchEvent(new Event("updateend"));
    }
  }
  class FakeSource extends EventTarget {
    static made: FakeSource[] = [];
    static supported = true;
    static isTypeSupported = (type: string) =>
      FakeSource.supported && type === TYPE;
    buffers: FakeBuffer[] = [];
    constructor() {
      super();
      FakeSource.made.push(this);
    }
    addSourceBuffer(type: string) {
      const buffer = new FakeBuffer(type);
      this.buffers.push(buffer);
      return buffer;
    }
    open() {
      this.dispatchEvent(new Event("sourceopen"));
      return this.buffers[0];
    }
  }

  // Each stream opened, which a test feeds and ends as main would
  class FakeSocket {
    binaryType = "blob";
    closed = false;
    onmessage: ((event: { data: ArrayBuffer | string }) => void) | null = null;
    onclose: ((event: { code: number }) => void) | null = null;
    constructor(public url: string) {
      feeds.push(this);
      queueMicrotask(() => opening(this));
    }
    close() {
      this.closed = true;
    }
    message(data: ArrayBuffer | string) {
      if (!this.closed) this.onmessage?.({ data });
    }
    send(chunk: Uint8Array) {
      this.message(chunk.slice().buffer);
    }
    end(code = 1006) {
      this.closed = true;
      this.onclose?.({ code });
    }
  }
  // Main sends the stream's type first
  const start = (socket: FakeSocket) => socket.message(TYPE);
  let opening: (socket: FakeSocket) => void;
  let feeds: FakeSocket[];
  let revoked: string[];

  // Lets the stream's reads and the player's awaits run
  const flush = async () => {
    for (let i = 0; i < 10; i++) await vi.advanceTimersByTimeAsync(0);
  };

  beforeEach(() => {
    vi.useFakeTimers();
    fakePlayers();
    feeds = [];
    revoked = [];
    opening = start;
    FakeSource.made = [];
    FakeSource.supported = true;
    vi.stubGlobal("MediaSource", FakeSource);
    vi.spyOn(URL, "createObjectURL").mockImplementation(
      () => `blob:${FakeSource.made.length}`,
    );
    vi.spyOn(URL, "revokeObjectURL").mockImplementation((url) => {
      revoked.push(url);
    });
    vi.stubGlobal("WebSocket", FakeSocket);
    stage = createStage(root);
  });

  it("appends its stream to a MediaSource in order, and plays it muted", async () => {
    draw(view(camera()));
    await flush();

    const video = videoOf();
    expect(video.classList).toContain("studio-fill");
    expect(video.dataset.src).toBe(SRC);
    expect(video.muted).toBe(true);
    expect(video.hasAttribute("playsinline")).toBe(true);
    expect(feeds[0]).toMatchObject({
      url: ws(SRC),
      binaryType: "arraybuffer",
    });
    expect(video.getAttribute("src")).toBe("blob:1");
    expect(play).toHaveBeenCalled();

    // What comes before the source opens waits for it
    feeds[0].send(bytes(1));
    const buffer = FakeSource.made[0].open();
    expect(buffer).toMatchObject({ type: TYPE, mode: "sequence" });
    feeds[0].send(bytes(2));
    feeds[0].send(bytes(3));
    await flush();
    // One at a time, each once the last is in
    expect(buffer.appended).toEqual([1]);
    buffer.done([0, 0.1]);
    expect(buffer.appended).toEqual([1, 2]);
    buffer.done([0, 0.2]);
    buffer.done([0, 0.3]);
    expect(buffer.appended).toEqual([1, 2, 3]);
  });

  // Its stream, its first frame appended and played from
  const playing = async () => {
    draw(view(camera()));
    await flush();
    const buffer = FakeSource.made[0].open();
    const video = videoOf();
    feeds[0].send(bytes(1));
    await flush();
    // It starts where main's timestamps do
    buffer.done([100, 100.033]);
    return { buffer, video };
  };
  // A chunk comes, and its append ends with what's buffered
  const append = async (buffer: FakeBuffer, end: number) => {
    feeds[0].send(bytes(9));
    await flush();
    buffer.done([100, end]);
  };

  it("skips to its stream's end when more than 1 s behind", async () => {
    const { buffer, video } = await playing();
    expect(video.currentTime).toBe(100);

    await append(buffer, 101.5);
    expect(video.currentTime).toBeCloseTo(101.4);

    // Not while the skip still decodes
    const seeking = vi
      .spyOn(HTMLMediaElement.prototype, "seeking", "get")
      .mockReturnValue(true);
    await append(buffer, 103);
    expect(video.currentTime).toBeCloseTo(101.4);
    expect(video.playbackRate).toBe(1);
    seeking.mockReturnValue(false);
    await append(buffer, 103.1);
    expect(video.currentTime).toBeCloseTo(102.9);
  });

  it("plays faster while behind, until it's caught up", async () => {
    const { buffer, video } = await playing();

    // 0.1 s behind is a steady 30 fps's own: no faster
    await append(buffer, 100.1);
    expect(video.playbackRate).toBe(1);
    await append(buffer, 100.4);
    expect(video.playbackRate).toBe(1.5);
    expect(video.currentTime).toBe(100);

    video.currentTime = 100.3;
    await append(buffer, 100.43);
    expect(video.playbackRate).toBe(1.5);
    video.currentTime = 100.38;
    await append(buffer, 100.44);
    expect(video.playbackRate).toBe(1);
  });

  it("trims what it played", async () => {
    const { buffer, video } = await playing();

    // Played for half a minute
    buffer.ranges = [[100, 131.2]];
    video.currentTime = 131;
    feeds[0].send(bytes(3));
    await flush();
    expect(buffer.removed).toEqual([[0, 121]]);
    expect(buffer.appended).toEqual([1]);
    // Appends go on once it's trimmed
    buffer.done([121, 131.2]);
    expect(buffer.appended).toEqual([1, 3]);
    expect(buffer.removed).toHaveLength(1);
  });

  it("lays itself out once its size is read", async () => {
    const crop = { left: 0.25, top: 0, right: 0.25, bottom: 0.5 };
    draw(view(camera({ crop, rounding: 10 })));
    await flush();
    const video = videoOf();
    expect(video.style.visibility).toBe("hidden");
    expect(stage.picture("c")).toBeNull();

    Object.defineProperty(video, "videoWidth", { value: 400 });
    Object.defineProperty(video, "videoHeight", { value: 200 });
    video.dispatchEvent(new Event("loadedmetadata"));

    expect(stage.picture("c")).toEqual({ width: 400, height: 200 });
    const { left, top, width, height, clipPath, visibility } = video.style;
    expect({ left, top, width, height, clipPath, visibility }).toEqual({
      left: "-150px",
      top: "25px",
      width: "600px",
      height: "300px",
      clipPath: "inset(0px 150px 150px 150px round 15px)",
      visibility: "",
    });
  });

  it("opens its stream again 2 s after it ends or fails", async () => {
    draw(view(camera()));
    await flush();
    FakeSource.made[0].open();

    feeds[0].end();
    await flush();
    expect(revoked).toEqual(["blob:1"]);
    expect(videoOf().hasAttribute("src")).toBe(false);
    await vi.advanceTimersByTimeAsync(1999);
    expect(feeds).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    await flush();
    expect(feeds[1].url).toBe(ws(SRC));
    expect(videoOf().getAttribute("src")).toBe("blob:2");

    // The next one can't connect
    opening = (socket) => {
      opening = start;
      socket.end();
    };
    FakeSource.made[1].open();
    feeds[1].end();
    await flush();
    await vi.advanceTimersByTimeAsync(2000);
    await flush();
    await vi.advanceTimersByTimeAsync(2000);
    expect(feeds).toHaveLength(4);
  });

  it.each([
    ["it's refused", () => (opening = (socket) => socket.end(1008))],
    ["its type can't play", () => (FakeSource.supported = false)],
  ])("plays nothing when %s, and doesn't try again", async (_, set) => {
    set();
    draw(view(camera()));
    await flush();

    expect(FakeSource.made).toHaveLength(0);
    expect(videoOf().hasAttribute("src")).toBe(false);
    expect(feeds[0].closed).toBe(true);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(feeds).toHaveLength(1);
  });

  it("plays nothing without MediaSource", async () => {
    vi.stubGlobal("MediaSource", undefined);
    draw(view(camera()));
    await flush();

    expect(feeds).toHaveLength(0);
    expect(videoOf().hasAttribute("src")).toBe(false);
    expect(videoOf().dataset.src).toBe(SRC);
  });

  it("plays a new stream when its src changes, and none for null", async () => {
    draw(view(camera()));
    await flush();
    const video = videoOf();

    const other = `${SRC}&device=b`;
    draw(view(camera({ src: other })));
    await flush();
    expect(feeds[0].closed).toBe(true);
    expect(revoked).toEqual(["blob:1"]);
    expect(feeds[1].url).toBe(ws(other));
    expect(videoOf()).toBe(video);
    expect(video.dataset.src).toBe(other);
    expect(video.getAttribute("src")).toBe("blob:2");

    // No stream, as in the editor with the overlay server off
    draw(view(camera({ src: null })));
    await flush();
    expect(feeds[1].closed).toBe(true);
    expect(video.hasAttribute("src")).toBe(false);
    expect(video.hasAttribute("data-src")).toBe(false);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(feeds).toHaveLength(2);
  });

  it("stops its stream when its element goes, and when the stage does", async () => {
    draw(view(camera(), camera({ id: "d" })));
    await flush();

    draw(view(camera({ id: "d" })));
    expect(feeds[0].closed).toBe(true);
    expect(feeds[1].closed).toBe(false);

    stage.destroy();
    expect(feeds[1].closed).toBe(true);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(feeds).toHaveLength(2);
    stage = createStage(root);
  });

  it("keeps its camera out of the editor's sound", async () => {
    stage.destroy();
    stage = createStage(root, { slots: true, editing: true });
    draw(view(camera()));
    await flush();

    stage.sound(true);
    expect(videoOf().muted).toBe(true);
  });

  it("shows the editor's camera through its own function, not the stream", async () => {
    const stops: ReturnType<typeof vi.fn>[] = [];
    const show = vi.fn((_video: HTMLVideoElement, _src: string) => {
      const stop = vi.fn();
      stops.push(stop);
      return stop;
    });
    stage.destroy();
    stage = createStage(root, { editing: true, camera: show });

    draw(view(camera()));
    await flush();
    expect(show).toHaveBeenCalledWith(videoOf(), SRC);
    expect(feeds).toHaveLength(0);

    // Another camera starts over; the same one doesn't
    draw(view(camera()));
    const other = SRC.replace("quality=720p", "quality=1080p");
    draw(view(camera({ src: other })));
    expect(show).toHaveBeenCalledTimes(2);
    expect(stops[0]).toHaveBeenCalled();

    draw(view());
    expect(stops[1]).toHaveBeenCalled();
  });
});

type MediaView = Extract<StudioElementView, { kind: "media" }>;

// A video element, its src by its id
const clip = (id: string, fields: Partial<MediaView> = {}): MediaView => ({
  ...BASE,
  ...MEDIA,
  ...PICTURE,
  id,
  kind: "media",
  src: `/m/${id}.webm`,
  video: true,
  ...fields,
});

const videoOf = (id: string) => el(id).querySelector("video")!;

// Its length read, then playing, as the browser tells it
const loaded = (video: HTMLMediaElement, duration: number) => {
  playbackOf(video).duration = duration;
  video.dispatchEvent(new Event("loadedmetadata"));
  video.dispatchEvent(new Event("playing"));
};

// At its own end: paused there, then `ended`
const ends = (video: HTMLMediaElement) => {
  const state = playbackOf(video);
  Object.assign(state, {
    currentTime: state.duration,
    paused: true,
    ended: true,
  });
  video.dispatchEvent(new Event("ended"));
};

describe("videos", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    fakePlayers();
    stage = createStage(root);
  });

  it("starts at its cut, and plays it again at its end, by its own clock", () => {
    draw(view(clip("c", { start: 2, end: 5 })));
    const video = videoOf("c");
    expect(video.currentTime).toBe(2);
    // The browser's own loop would go back to 0
    expect(video.loop).toBe(false);

    loaded(video, 10);
    // Its clock lags behind the timer: it waits for the rest
    playbackOf(video).currentTime = 4.5;
    vi.advanceTimersByTime(3000);
    expect(video.currentTime).toBe(4.5);

    playbackOf(video).currentTime = 5;
    vi.advanceTimersByTime(500);
    expect(video.currentTime).toBe(2);
    expect(video.paused).toBe(false);
  });

  it("loops an uncut video as the browser does, and a cut to its end on ended", () => {
    draw(view(clip("c")));
    const video = videoOf("c");
    expect(video.loop).toBe(true);

    draw(view(clip("c", { start: 3 })));
    expect(video.loop).toBe(false);
    loaded(video, 10);
    // Its end is the video's own, so no timer waits for it: the one there
    // draws the stage's videos (keepDrawn)
    expect(vi.getTimerCount()).toBe(1);

    ends(video);
    expect(video.currentTime).toBe(3);
    expect(video.paused).toBe(false);
  });

  it("times nothing for a video of unknown length", () => {
    draw(view(clip("c", { start: 1 })));
    loaded(videoOf("c"), Infinity);

    // Only the one that draws the stage's videos (keepDrawn)
    expect(vi.getTimerCount()).toBe(1);
  });

  it("without loop, stops at its cut's end until the cut or loop changes", () => {
    draw(view(clip("c", { start: 1, end: 4, loop: false })));
    const video = videoOf("c");
    loaded(video, 10);
    playbackOf(video).currentTime = 4;
    vi.advanceTimersByTime(3000);
    expect(video.paused).toBe(true);
    expect(video.currentTime).toBe(4);

    // Every update leaves it there
    play.mockClear();
    draw(view(clip("c", { start: 1, end: 4, loop: false })));
    expect(play).not.toHaveBeenCalled();

    draw(view(clip("c", { start: 1, end: 3, loop: false })));
    expect(video.currentTime).toBe(1);
    expect(play).toHaveBeenCalledTimes(1);

    ends(video);
    draw(view(clip("c", { start: 1, end: 3 })));
    expect(video.currentTime).toBe(1);
    expect(play).toHaveBeenCalledTimes(2);
  });

  it("shows an event's video without loop until its cut ends, past its seconds", () => {
    draw(view(clip("c", { when: "event", seconds: 2, end: 6, loop: false })));
    const video = videoOf("c");
    playbackOf(video).duration = 10;
    video.dispatchEvent(new Event("loadedmetadata"));
    expect(body("c").classList).toContain("studio-hidden");
    expect(video.paused).toBe(true);

    stage.react({ element: "c" });
    video.dispatchEvent(new Event("playing"));
    vi.advanceTimersByTime(2000);
    expect(body("c").classList).not.toContain("studio-hidden");

    playbackOf(video).currentTime = 6;
    vi.advanceTimersByTime(4000);
    expect(body("c").classList).toContain("studio-exit-fade");

    vi.advanceTimersByTime(EXIT_MS);
    expect(body("c").classList).toContain("studio-hidden");
    expect(video.paused).toBe(true);
  });

  // Chromium turns off the picture of a video in a hidden page unless the
  // page drew it in the last 5 s (keepDrawn)
  const canvas = () => {
    const drawImage = vi.fn();
    vi.stubGlobal("CanvasRenderingContext2D", class {});
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the fake has what keepDrawn reaches
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      drawImage,
    } as unknown as CanvasRenderingContext2D);
    const frame = vi
      .spyOn(HTMLMediaElement.prototype, "readyState", "get")
      .mockReturnValue(HTMLMediaElement.HAVE_NOTHING);
    return { drawImage, frame };
  };

  it("draws its videos while they wait and as they play, at most once a second, once they have a frame", () => {
    const { drawImage, frame } = canvas();
    draw(view(clip("c", { when: "event", loop: false })));
    const video = videoOf("c");
    vi.advanceTimersByTime(KEEP_DRAWN_MS);
    expect(drawImage).not.toHaveBeenCalled();

    frame.mockReturnValue(HTMLMediaElement.HAVE_CURRENT_DATA);
    vi.advanceTimersByTime(KEEP_DRAWN_MS);
    expect(drawImage).toHaveBeenCalledExactlyOnceWith(video, 0, 0, 1, 1);

    // Its turn, within the second, draws it no more
    stage.react({ element: "c" });
    video.dispatchEvent(new Event("timeupdate"));
    expect(drawImage).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(1000);
    video.dispatchEvent(new Event("timeupdate"));
    expect(drawImage).toHaveBeenCalledTimes(2);
  });

  it("draws nothing in the editor, and stops drawing once destroyed", () => {
    const { drawImage, frame } = canvas();
    frame.mockReturnValue(HTMLMediaElement.HAVE_ENOUGH_DATA);
    stage.destroy();
    expect(vi.getTimerCount()).toBe(0);

    stage = createStage(root, { editing: true });
    draw(view(clip("c", { when: "event", loop: false })));
    stage.react({ element: "c" });
    videoOf("c").dispatchEvent(new Event("timeupdate"));
    vi.advanceTimersByTime(KEEP_DRAWN_MS * 3);
    expect(drawImage).not.toHaveBeenCalled();
  });

  it("keeps an event's video playing when its last end arrives after a react, in the editor", () => {
    // On stream the react would wait for its turn
    stage = createStage(root, { editing: true });
    draw(view(clip("c", { when: "event", seconds: 30, loop: false })));
    const video = videoOf("c");
    stage.react({ element: "c" });
    loaded(video, 10);

    // At its end, a react seeks it back before `ended` arrives
    Object.assign(playbackOf(video), { currentTime: 10, ended: true });
    stage.react({ element: "c" });
    video.dispatchEvent(new Event("ended"));

    expect(body("c").classList).not.toContain("studio-exit-fade");
    expect(video.currentTime).toBe(0);
    expect(video.paused).toBe(false);
  });

  it("plays an event's video without loop again in its next turn, once it has left", () => {
    draw(view(clip("c", { when: "event", seconds: 2, loop: false })));
    const video = videoOf("c");
    stage.react({ element: "c" });
    loaded(video, 10);
    playbackOf(video).currentTime = 4;

    // A react while it plays waits for its turn
    stage.react({ element: "c" });
    expect(video.currentTime).toBe(4);
    expect(video.paused).toBe(false);

    ends(video);
    expect(body("c").classList).toContain("studio-exit-fade");
    vi.advanceTimersByTime(EXIT_MS);
    expect(body("c").classList).toContain("studio-enter-pop");
    expect(video.currentTime).toBe(0);
    expect(video.paused).toBe(false);
  });

  it("leaves past its seconds once the video keeping it stops moving, and the next turn comes", () => {
    draw(view(clip("c", { when: "event", seconds: 2, loop: false })));
    const video = videoOf("c");
    stage.react({ element: "c" });
    loaded(video, 10);
    playbackOf(video).currentTime = 1;
    stage.react({ element: "c" });

    // Past its seconds while it plays: it stays
    vi.advanceTimersByTime(2000);
    expect(body("c").classList).toContain("studio-enter-pop");
    playbackOf(video).currentTime = 3;
    vi.advanceTimersByTime(STALL_MS);
    expect(body("c").classList).toContain("studio-enter-pop");

    // A stalled video would hold it, and the turn waiting, for good
    vi.advanceTimersByTime(STALL_MS);
    expect(body("c").classList).toContain("studio-exit-fade");
    vi.advanceTimersByTime(EXIT_MS);
    expect(body("c").classList).toContain("studio-enter-pop");
    expect(video.currentTime).toBe(0);
  });

  it("hides an event's video without loop after its seconds if it never played", () => {
    play.mockImplementation(() => Promise.resolve());
    draw(view(clip("c", { when: "event", seconds: 2, loop: false })));

    stage.react({ element: "c" });
    vi.advanceTimersByTime(2000 + EXIT_MS);

    expect(body("c").classList).toContain("studio-hidden");
  });

  it("plays a moving element's video without loop again on each event", () => {
    draw(view(clip("c", { when: "animate", start: 2, end: 4, loop: false })));
    const video = videoOf("c");
    loaded(video, 10);
    playbackOf(video).currentTime = 4;
    vi.advanceTimersByTime(2000);
    expect(video.paused).toBe(true);

    stage.react({ element: "c" });

    expect(video.currentTime).toBe(2);
    expect(video.paused).toBe(false);
  });

  it("plays the whole video when its start is past its length", () => {
    draw(view(clip("c", { start: 30, loop: false })));
    const video = videoOf("c");
    expect(video.currentTime).toBe(30);

    // The browser stops the seek at its end
    playbackOf(video).currentTime = 10;
    loaded(video, 10);

    expect(video.currentTime).toBe(0);
    expect(video.paused).toBe(false);
  });

  it("plays its sound at its volume", () => {
    draw(view(clip("c", { volume: 40 })));
    const video = videoOf("c");

    expect(video.volume).toBe(0.4);
    expect(video.muted).toBe(false);
  });

  it("plays muted when the browser refuses sound, until a click", async () => {
    play.mockRejectedValueOnce(new DOMException("", "NotAllowedError"));
    draw(view(clip("a")));
    const a = videoOf("a");
    await vi.waitFor(() => expect(a.muted).toBe(true));
    expect(play).toHaveBeenCalledTimes(2);

    // The page's policy: the next one starts muted
    draw(view(clip("a"), clip("b")));
    expect(videoOf("b").muted).toBe(true);

    window.dispatchEvent(new MouseEvent("click"));
    expect(a.muted).toBe(false);
    expect(videoOf("b").muted).toBe(false);
  });
});

describe("a video on stream", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    fakePlayers();
    stage = createStage(root);
  });

  it("plays again when the browser cut its start short to save power, once", async () => {
    // Where a page was hidden before a silent video started
    const cut = () =>
      Promise.reject(
        new DOMException(
          "The play() request was interrupted because video-only background media was paused to save power.",
          "AbortError",
        ),
      );
    play.mockImplementationOnce(cut);
    draw(view(clip("c")));
    await vi.advanceTimersByTimeAsync(0);
    expect(play).toHaveBeenCalledTimes(2);

    // Not when the stage paused it itself
    play.mockClear();
    play.mockImplementationOnce(() =>
      Promise.reject(
        new DOMException("interrupted by a call to pause()", "AbortError"),
      ),
    );
    draw(view(clip("d")));
    await vi.advanceTimersByTimeAsync(0);
    expect(play).toHaveBeenCalledOnce();
    expect(videoOf("d").muted).toBe(false);
  });

  it("goes back to its part's start once it has left, not as its next turn opens", () => {
    draw(
      view(
        clip("c", { when: "event", seconds: 2, start: 3, end: 8, loop: true }),
      ),
    );
    const video = videoOf("c");
    loaded(video, 20);
    stage.react({ element: "c" });
    playbackOf(video).currentTime = 5;

    vi.advanceTimersByTime(2000);
    expect(video.currentTime).toBe(5);
    vi.advanceTimersByTime(EXIT_MS);
    expect(video.currentTime).toBe(3);
  });

  it("loads again once it failed a while ago, as when Tokio was closed for long", () => {
    draw(view(clip("c")));
    const video = videoOf("c");
    const sets = vi.spyOn(video, "src", "set");
    video.dispatchEvent(new Event("error"));

    draw(view(clip("c")));
    expect(sets).not.toHaveBeenCalled();
    vi.advanceTimersByTime(LOAD_RETRY_MS);
    draw(view(clip("c")));
    expect(sets).toHaveBeenCalledOnce();
  });
});

describe("in the editor", () => {
  beforeEach(() => {
    stage = createStage(root, { slots: true, editing: true });
  });

  it("keeps its videos silent until its sound is on", () => {
    draw(view(clip("a")));
    expect(videoOf("a").muted).toBe(true);

    stage.sound(true);
    expect(videoOf("a").muted).toBe(false);
    draw(view(clip("a"), clip("b")));
    expect(videoOf("b").muted).toBe(false);

    stage.sound(false);
    expect(videoOf("a").muted).toBe(true);
    expect(videoOf("b").muted).toBe(true);
  });

  it("holds a video on a cut's frame while its handle moves, then plays its cut again", () => {
    vi.useFakeTimers();
    fakePlayers();
    draw(view(clip("c", { start: 1, end: 3 })));
    const video = videoOf("c");
    loaded(video, 10);

    // The end dragged to 3.5: held there, its new cut drawn on that frame
    stage.hold("c", 3.5);
    draw(view(clip("c", { start: 1, end: 3.5 })));
    expect(video.paused).toBe(true);
    expect(video.currentTime).toBe(3.5);

    // Each move holds it a while longer
    vi.advanceTimersByTime(400);
    stage.hold("c", 3.2);
    draw(view(clip("c", { start: 1, end: 3.2 })));
    vi.advanceTimersByTime(400);
    expect(video.paused).toBe(true);
    expect(video.currentTime).toBe(3.2);

    vi.advanceTimersByTime(200);
    expect(video.currentTime).toBe(1);
    expect(video.paused).toBe(false);
  });

  it("plays a video without loop again when asked, once it stopped at its end", () => {
    vi.useFakeTimers();
    fakePlayers();
    draw(view(clip("c", { start: 1, end: 3, loop: false })));
    const video = videoOf("c");
    loaded(video, 10);
    playbackOf(video).currentTime = 3;
    vi.advanceTimersByTime(2000);
    expect(video.paused).toBe(true);

    stage.replay("c");

    expect(video.currentTime).toBe(1);
    expect(video.paused).toBe(false);
  });

  it("keeps an event's video without loop on screen at its end, and Test plays it again", () => {
    vi.useFakeTimers();
    fakePlayers();
    draw(view(clip("c", { when: "event", end: 3, loop: false })));
    const video = videoOf("c");
    loaded(video, 10);

    stage.react({ element: "c" });
    video.dispatchEvent(new Event("playing"));
    playbackOf(video).currentTime = 3;
    vi.advanceTimersByTime(3000);
    expect(video.paused).toBe(true);
    expect(body("c").classList).not.toContain("studio-hidden");

    stage.react({ element: "c" });
    expect(video.currentTime).toBe(0);
    expect(video.paused).toBe(false);
  });

  it("gives every embed a stable slot, and no iframe", () => {
    const embed = (src: string | null): StudioElementView => ({
      ...BASE,
      id: "timer",
      kind: "overlay",
      crop: null,
      rounding: 0,
      source: { type: "timer" },
      src,
      label: "Timer",
      viewport: null,
    });
    draw(view(embed("/timer/")));
    const slot = stage.slot("timer");

    draw(view(embed(null)));

    expect(slot).toHaveProperty("className", "studio-slot");
    expect(stage.slot("timer")).toBe(slot);
    expect(root.querySelector("iframe")).toBeNull();
    expect(stage.slot("nope")).toBeNull();
  });

  it("keeps an element that waits for an event on screen, marked, and plays its event in place", () => {
    vi.useFakeTimers();
    draw(view(text("t", { when: "event", entrance: "fade", exit: "spin" })));

    expect(el("t").classList).toContain("studio-waits");
    expect(body("t").classList).not.toContain("studio-hidden");

    stage.react({ element: "t", text: "Thanks Sora" });
    expect(body("t").className).toBe("studio-body studio-enter-fade");

    vi.advanceTimersByTime(5000);
    expect(body("t").className).toBe("studio-body studio-exit-spin");

    // Back as it waits, never hidden
    vi.advanceTimersByTime(EXIT_MS);
    expect(body("t").className).toBe("studio-body");
    vi.advanceTimersByTime(60_000);
    expect(body("t").className).toBe("studio-body");
    expect(el("t").classList).toContain("studio-waits");
  });

  it("marks a group that waits, plays its event in place, and plays loops", () => {
    vi.useFakeTimers();
    draw(
      layered(grouped({ when: "event", seconds: 2, exit: "drop" }, text("a")), {
        id: "b",
        z: 1,
        opacity: 1,
        group: null,
        elements: [text("b", { when: "loop", idle: "sway" })],
      }),
    );
    expect(wrapper().className).toBe("studio-group studio-waits");
    expect(body("b").className).toBe("studio-body studio-loop-sway");

    stage.react({ element: "g" });
    expect(wrapper().className).toBe(
      "studio-group studio-waits studio-enter-pop",
    );
    vi.advanceTimersByTime(2000);
    expect(wrapper().classList).toContain("studio-exit-drop");

    vi.advanceTimersByTime(EXIT_MS);
    expect(wrapper().className).toBe("studio-group studio-waits");
  });
});

// How a group moves, still unless a test says otherwise
const STILL: StudioMotion = {
  when: "always",
  seconds: 5,
  queue_length: 0,
  entrance: "pop",
  exit: "fade",
  animation: "bounce",
  idle: "float",
};

// A group's layer, "g", holding the elements
const grouped = (
  motion: Partial<StudioMotion>,
  ...elements: StudioElementView[]
): StudioLayerView => ({
  id: "g",
  z: 0,
  opacity: 1,
  group: { ...STILL, ...motion },
  elements,
});

const wrapper = () =>
  layerNode("g").querySelector<HTMLElement>(":scope > .studio-group")!;

describe("groups and motion", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    fakePlayers();
    stage = createStage(root);
  });

  it("puts a group's elements in its one wrapper, placed from its box's corner", () => {
    const a = text("a", { x: 100, y: 200, width: 100, height: 50 });
    const b = text("b", { x: 300, y: 400, width: 100, height: 100 });
    draw(layered(grouped({}, a, b)));

    expect(layerNode("g").children).toHaveLength(1);
    expect(el("a").parentElement).toBe(wrapper());
    expect(el("b").parentElement).toBe(wrapper());
    const { style } = wrapper();
    expect([style.left, style.top, style.width, style.height]).toEqual([
      "100px",
      "200px",
      "300px",
      "300px",
    ]);
    expect([el("a").style.left, el("a").style.top]).toEqual(["0px", "0px"]);
    expect([el("b").style.left, el("b").style.top]).toEqual(["200px", "200px"]);

    // Turned, it shows wider, and the box goes around it; its node stays
    const node = el("b");
    draw(layered(grouped({}, a, { ...b, rotation: 45 })));
    const across = 100 * Math.SQRT2;
    expect(parseFloat(style.width)).toBeCloseTo(200 + 50 + across / 2, 5);
    expect(parseFloat(style.height)).toBeCloseTo(200 + 50 + across / 2, 5);
    expect(el("b")).toBe(node);
    expect(parseFloat(el("b").style.left)).toBe(200);
  });

  it("gives a group of no elements an empty box, and an element on its own no wrapper", () => {
    draw(
      layered(grouped({}), {
        id: "t",
        z: 1,
        opacity: 1,
        group: null,
        elements: [text("t")],
      }),
    );

    const { style } = wrapper();
    expect([style.left, style.top, style.width, style.height]).toEqual([
      "0px",
      "0px",
      "0px",
      "0px",
    ]);
    expect(el("t").parentElement).toBe(layerNode("t"));
    expect(el("t").style.left).toBe("10px");
  });

  it("brings a group in on its react, plays its exit after its seconds, then hides it and pauses its videos", () => {
    const shows = grouped(
      { when: "event", seconds: 2, exit: "zoom" },
      clip("c"),
    );
    draw(layered(shows));
    const video = videoOf("c");
    loaded(video, 10);
    expect(wrapper().className).toBe("studio-group studio-hidden");
    expect(video.paused).toBe(true);

    playbackOf(video).currentTime = 4;
    stage.react({ element: "g" });
    expect(wrapper().className).toBe("studio-group studio-enter-pop");
    expect(video.currentTime).toBe(0);
    expect(video.paused).toBe(false);

    vi.advanceTimersByTime(2000);
    expect(wrapper().className).toBe("studio-group studio-exit-zoom");
    expect(video.paused).toBe(false);

    // Its exit holds to its end: not through its animationend, nor a view
    wrapper().dispatchEvent(new Event("animationend"));
    draw(layered(shows));
    expect(wrapper().className).toBe("studio-group studio-exit-zoom");
    stage.react({ element: "nope" });

    vi.advanceTimersByTime(EXIT_MS);
    expect(wrapper().className).toBe("studio-group studio-hidden");
    expect(video.paused).toBe(true);

    // Updates leave it waiting, its video paused
    draw(layered(shows));
    expect(video.paused).toBe(true);
  });

  it("sends an element its video holds back to waiting when its group leaves", () => {
    draw(
      layered(
        grouped(
          { when: "event", seconds: 5 },
          clip("c", { when: "event", seconds: 5, loop: false }),
        ),
      ),
    );
    const video = videoOf("c");
    stage.react({ element: "g" });
    stage.react({ element: "c" });
    loaded(video, 20);

    // The group's seconds end first, while the video still plays
    vi.advanceTimersByTime(5000 + EXIT_MS);
    expect(wrapper().classList).toContain("studio-hidden");
    expect(body("c").classList).toContain("studio-hidden");
    expect(video.paused).toBe(true);

    // The group's next event doesn't bring the element in with it
    play.mockClear();
    stage.react({ element: "g" });
    expect(body("c").classList).toContain("studio-hidden");
    expect(video.paused).toBe(true);
    expect(play).not.toHaveBeenCalled();
  });

  it("shows an element that came on its own event when its group comes in", () => {
    draw(
      layered(
        grouped(
          { when: "event", seconds: 5 },
          clip("c", { when: "event", seconds: 5, loop: false }),
        ),
      ),
    );
    const video = videoOf("c");
    loaded(video, 20);

    // Its own event while the group waits, then the group's
    stage.react({ element: "c" });
    expect(video.paused).toBe(true);
    vi.advanceTimersByTime(2000);
    stage.react({ element: "g" });

    expect(body("c").classList).not.toContain("studio-hidden");
    expect(video.paused).toBe(false);
  });

  it("comes in on a react during its exit once the exit ends", () => {
    draw(layered(grouped({ when: "event", seconds: 2 }, text("a"))));
    stage.react({ element: "g" });
    vi.advanceTimersByTime(2000 + EXIT_MS / 2);

    stage.react({ element: "g" });
    expect(wrapper().className).toBe("studio-group studio-exit-fade");

    vi.advanceTimersByTime(EXIT_MS / 2);
    expect(wrapper().className).toBe("studio-group studio-enter-pop");
    vi.advanceTimersByTime(2000);
    expect(wrapper().className).toBe("studio-group studio-exit-fade");
  });

  it("comes in again at once on a react during its exit, in the editor", () => {
    stage = createStage(root, { editing: true });
    draw(layered(grouped({ when: "event", seconds: 2 }, text("a"))));
    stage.react({ element: "g" });
    vi.advanceTimersByTime(2000 + EXIT_MS / 2);

    stage.react({ element: "g" });
    expect(wrapper().classList).toContain("studio-enter-pop");

    // Its seconds start over, and the first exit's end is gone
    vi.advanceTimersByTime(EXIT_MS);
    expect(wrapper().classList).toContain("studio-enter-pop");
    vi.advanceTimersByTime(2000 - EXIT_MS);
    expect(wrapper().classList).toContain("studio-exit-fade");
  });

  it("starts over from a new When, mid-exit or mid-loop, with no class left behind", () => {
    const at = (motion: Partial<StudioMotion>) =>
      draw(layered(grouped({ seconds: 2, ...motion }, text("a"))));
    at({ when: "event" });
    stage.react({ element: "g" });
    vi.advanceTimersByTime(2000);
    expect(wrapper().classList).toContain("studio-exit-fade");

    at({ when: "always" });
    expect(wrapper().className).toBe("studio-group");
    vi.advanceTimersByTime(EXIT_MS);
    expect(wrapper().className).toBe("studio-group");

    at({ when: "loop", idle: "drift" });
    expect(wrapper().className).toBe("studio-group studio-loop-drift");

    at({ when: "event" });
    expect(wrapper().className).toBe("studio-group studio-hidden");

    at({ when: "animate" });
    expect(wrapper().className).toBe("studio-group");
  });

  it("keeps a loop going through updates, and swaps it when it changes", () => {
    const loops = (idle: StudioMotion["idle"], words = "Hi") =>
      draw(view(text("t", { when: "loop", idle, text: words })));
    loops("breathe");
    expect(body("t").className).toBe("studio-body studio-loop-breathe");

    // Never touched again, so it never starts over
    const changes = new MutationObserver(() => {});
    changes.observe(body("t"), { attributeFilter: ["class"] });
    loops("breathe", "Hello");
    stage.react({ element: "t" });
    expect(changes.takeRecords()).toHaveLength(0);
    changes.disconnect();

    loops("hop");
    expect(body("t").className).toBe("studio-body studio-loop-hop");
  });

  it("ends a group's animation with its own animationend, not an element's in it", () => {
    draw(
      layered(
        grouped(
          { when: "animate", animation: "tada" },
          text("a", { when: "animate", animation: "jelly" }),
        ),
      ),
    );
    stage.react({ element: "g" });
    stage.react({ element: "a" });
    expect(wrapper().className).toBe("studio-group studio-play-tada");
    expect(body("a").className).toBe("studio-body studio-play-jelly");

    body("a").dispatchEvent(new Event("animationend", { bubbles: true }));
    expect(body("a").className).toBe("studio-body");
    expect(wrapper().className).toBe("studio-group studio-play-tada");

    wrapper().dispatchEvent(new Event("animationend", { bubbles: true }));
    expect(wrapper().className).toBe("studio-group");
  });

  it("ignores a group's react where it's drawn on its own, or not at all", () => {
    draw(
      layered({
        id: "g",
        z: 0,
        opacity: 1,
        group: null,
        elements: [text("t", { when: "event" })],
      }),
    );

    stage.react({ element: "g" });
    stage.react({ element: "gone" });

    expect(layerNode("g").querySelector(".studio-group")).toBeNull();
    expect(body("t").className).toBe("studio-body studio-hidden");
  });

  it("draws an element that takes a group's id on its own, even mid-entrance", () => {
    const alone = layered({
      id: "g",
      z: 0,
      opacity: 1,
      group: null,
      elements: [text("g")],
    });
    draw(layered(grouped({ when: "event" }, text("a"))));
    draw(alone);
    expect(el("g").parentElement).toBe(layerNode("g"));
    expect(root.querySelector(".studio-hidden")).toBeNull();

    draw(layered(grouped({ when: "event", seconds: 2 }, text("a"))));
    stage.react({ element: "g" });
    draw(alone);
    vi.advanceTimersByTime(2000 + EXIT_MS);
    expect(el("g").parentElement).toBe(layerNode("g"));
    expect(root.querySelector(".studio-group, .studio-hidden")).toBeNull();
  });

  it("gives a lone element's id its wrapper when a group takes it", () => {
    draw(
      layered({
        id: "g",
        z: 0,
        opacity: 1,
        group: null,
        elements: [text("g")],
      }),
    );
    draw(layered(grouped({ when: "event" }, text("g"))));

    expect(el("g").parentElement).toBe(wrapper());
    expect(wrapper().className).toBe("studio-group studio-hidden");
  });

  it("frees a group's timer when it goes, and when the stage does", () => {
    draw(layered(grouped({ when: "event", seconds: 2 }, text("a"))));
    stage.react({ element: "g" });
    draw(layered());
    // Only the one that draws the stage's videos (keepDrawn)
    expect(vi.getTimerCount()).toBe(1);

    draw(layered(grouped({ when: "event", seconds: 2 }, text("a"))));
    stage.react({ element: "g" });
    stage.destroy();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("shapePath", () => {
  const COUNTS = { sides: 6, points: 5, radius: 24 };
  // The smallest and largest x and y a path's numbers reach, read in pairs
  const bounds = (d: string) => {
    const numbers = d.match(/-?\d+(\.\d+)?/g)!.map(Number);
    const xs = numbers.filter((_, i) => i % 2 === 0);
    const ys = numbers.filter((_, i) => i % 2 === 1);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  };

  it("fills its box edge to edge", () => {
    const shapes: Figure[] = ["polygon", "star", "arrow", "heart"];
    for (const shape of shapes) {
      expect(bounds(shapePath(shape, 300, 200, COUNTS))).toEqual([
        0, 0, 300, 200,
      ]);
    }
  });

  it("draws a polygon's and a star's corners, the first pointing up", () => {
    expect(shapePath("polygon", 100, 100, { ...COUNTS, sides: 4 })).toBe(
      "M50 0L100 50L50 100L0 50Z",
    );
    // Outer and inner in turn
    expect(shapePath("star", 100, 100, COUNTS).split("L")).toHaveLength(10);
  });

  it("keeps an arrow's head as long as the box is tall in a wider box", () => {
    expect(shapePath("arrow", 600, 100, COUNTS)).toBe(
      "M0 25L500 25L500 0L600 50L500 100L500 75L0 75Z",
    );
  });

  it("drops a speech bubble's tail from under its body, its corners no rounder than it", () => {
    // A 50 px tail under a 150 px body
    const bubble = shapePath("bubble", 300, 200, COUNTS);
    expect(bubble.startsWith("M24 0")).toBe(true);
    expect(bubble).toContain("L45 200");

    const round = shapePath("bubble", 300, 200, { ...COUNTS, radius: 500 });
    expect(round.startsWith("M75 0")).toBe(true);
    expect(round).toContain("L75 200");
  });
});

type SoundView = Extract<StudioElementView, { kind: "sound" }>;

// A sound element playing its whole sound once at full volume, its src by
// its id
const sound = (id: string, fields: Partial<SoundView> = {}): SoundView => ({
  ...BASE,
  id,
  kind: "sound",
  src: `/s/${id}.mp3`,
  start: 0,
  end: null,
  loop: false,
  volume: 100,
  speech: null,
  ...fields,
});

const audioOf = (id: string) => el(id).querySelector("audio")!;

// A message's speed and pitch, and its audio in a react
const SPEECH = { speed: 1, pitch: 1 };
const said = (text: string) => btoa(text);

// What the grain player and the stage reach of WebAudio
class FakeNode {
  connect = vi.fn((node: unknown) => node);
  disconnect = vi.fn();
}
class FakeGain extends FakeNode {
  gain = {
    value: 1,
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
  };
}
class FakeSource extends FakeNode {
  buffer: unknown = null;
  playbackRate = { value: 1 };
  start = vi.fn();
  stop = vi.fn();
  onended: (() => void) | null = null;
}
class FakeContext {
  static made: FakeContext[] = [];
  static state: AudioContextState = "running";
  state = FakeContext.state;
  currentTime = 10;
  destination = {};
  gains: FakeGain[] = [];
  sources: FakeSource[] = [];
  // What each decode got, as text
  decoded: string[] = [];
  constructor() {
    FakeContext.made.push(this);
  }
  createGain() {
    const gain = new FakeGain();
    this.gains.push(gain);
    return gain;
  }
  createBufferSource() {
    const source = new FakeSource();
    this.sources.push(source);
    return source;
  }
  decodeAudioData = vi.fn(async (data: ArrayBuffer) => {
    this.decoded.push(new TextDecoder().decode(data));
    return { duration: 0.25 };
  });
  onstatechange: (() => void) | null = null;
  resume = vi.fn(async () => {
    this.state = "running";
  });
  close = vi.fn(async () => {});
  // Its last grain ends
  end() {
    this.sources.at(-1)?.onended?.();
  }
}

// playGrains with the fake, over a sound of that length
const grains = (
  context: FakeContext,
  duration: number,
  filters: { speed: number; pitch: number; volume: number },
  ended: () => void,
) => {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the fake has what playGrains reaches
  const audio = context as unknown as BaseAudioContext;
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- only its length is read
  const buffer = { duration } as AudioBuffer;
  return playGrains(audio, buffer, filters, ended);
};

describe("playGrains", () => {
  it("plays a grain every 0.1 s of the sound, at its speed apart, read at its pitch", () => {
    const context = new FakeContext();
    const ended = vi.fn();

    const stop = grains(
      context,
      0.25,
      { speed: 2, pitch: 1.5, volume: 50 },
      ended,
    );

    const [output, ...fades] = context.gains;
    expect(output.gain.value).toBe(0.5);
    expect(output.connect).toHaveBeenCalledWith(context.destination);
    // 0, 0.1 and 0.2 of the sound, 0.05 s apart at twice its speed
    expect(context.sources.map((s) => s.start.mock.calls[0])).toEqual([
      [10, 0],
      [10.05, 0.1],
      [10.1, 0.2],
    ]);
    expect(context.sources.map((s) => s.playbackRate.value)).toEqual([
      1.5, 1.5, 1.5,
    ]);
    // Each lasts its step and fades out over the next one's fade in
    expect(context.sources[1].stop.mock.calls[0][0]).toBeCloseTo(10.15);
    expect(fades[0].gain.setValueAtTime).toHaveBeenNthCalledWith(1, 1, 10);
    expect(fades[1].gain.setValueAtTime).toHaveBeenNthCalledWith(1, 0, 10.05);
    expect(fades[1].gain.linearRampToValueAtTime.mock.calls).toEqual([
      [1, expect.closeTo(10.1)],
      [0, expect.closeTo(10.15)],
    ]);

    expect(ended).not.toHaveBeenCalled();
    context.end();
    expect(ended).toHaveBeenCalledOnce();
    expect(output.disconnect).toHaveBeenCalled();

    // Stopping again does nothing
    stop();
    expect(output.disconnect).toHaveBeenCalledOnce();
  });

  it("stops every grain, and ends at once with none", () => {
    const context = new FakeContext();
    const ended = vi.fn();
    const stop = grains(
      context,
      0.15,
      { speed: 1, pitch: 1, volume: 100 },
      ended,
    );

    stop();
    expect(context.sources.every((s) => s.stop.mock.calls.length === 2)).toBe(
      true,
    );
    expect(ended).not.toHaveBeenCalled();

    grains(context, 0, { speed: 1, pitch: 1, volume: 100 }, ended);
    expect(ended).toHaveBeenCalledOnce();
  });
});

describe("sounds", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    fakePlayers();
    FakeContext.made = [];
    FakeContext.state = "running";
    vi.stubGlobal("AudioContext", FakeContext);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  // The stage's one context
  const context = () => FakeContext.made[0];

  describe("on stream", () => {
    beforeEach(() => {
      stage = createStage(root);
    });

    it("plays its part in an <audio> at its volume, as a video plays", () => {
      draw(view(sound("s", { start: 2, end: 5, volume: 40, loop: true })));
      const audio = audioOf("s");

      expect(audio.getAttribute("src")).toBe("/s/s.mp3");
      expect(audio.volume).toBe(0.4);
      expect(audio.currentTime).toBe(2);
      // Cut: the stage loops it, not the browser
      expect(audio.loop).toBe(false);
      loaded(audio, 10);
      expect(audio.paused).toBe(false);
      playbackOf(audio).currentTime = 5;
      vi.advanceTimersByTime(3000);
      expect(audio.currentTime).toBe(2);

      draw(view(sound("s", { loop: true })));
      expect(audio.loop).toBe(true);
    });

    it("plays from its start again on a react, whatever its When", () => {
      draw(view(sound("s")));
      const audio = audioOf("s");
      loaded(audio, 3);
      ends(audio);
      expect(audio.paused).toBe(true);

      stage.react({ element: "s" });

      expect(audio.currentTime).toBe(0);
      expect(audio.paused).toBe(false);
    });

    it("finishes a sound that plays once after its group leaves, and stops a loop", () => {
      const shows = (loop: boolean) =>
        layered(
          grouped({ when: "event", seconds: 1 }, sound("s", { loop }), {
            ...sound("l", { loop: true }),
          }),
        );
      draw(shows(false));
      const once = audioOf("s");
      const loop = audioOf("l");
      loaded(once, 20);
      loaded(loop, 20);
      expect(once.paused).toBe(true);

      stage.react({ element: "g" });
      expect(once.paused).toBe(false);
      expect(loop.paused).toBe(false);

      vi.advanceTimersByTime(1000 + EXIT_MS);
      expect(wrapper().classList).toContain("studio-hidden");
      expect(once.paused).toBe(false);
      expect(loop.paused).toBe(true);
      // Views leave it playing
      draw(shows(false));
      expect(once.paused).toBe(false);

      ends(once);
      draw(shows(false));
      expect(once.paused).toBe(true);
    });

    it("leaves sounds out of its group's box", () => {
      draw(
        layered(
          grouped(
            {},
            text("a", { x: 100, y: 200, width: 100, height: 50 }),
            sound("s", { x: 900, y: 1500, width: 160, height: 160 }),
          ),
        ),
      );

      const { style } = wrapper();
      expect([style.left, style.top, style.width, style.height]).toEqual([
        "100px",
        "200px",
        "100px",
        "50px",
      ]);
      expect([el("s").style.left, el("s").style.top]).toEqual([
        "800px",
        "1300px",
      ]);
    });

    it("says a message through the grain player, at its speed, pitch and volume", async () => {
      draw(
        view(
          sound("m", {
            src: null,
            volume: 50,
            speech: { speed: 1, pitch: 0.8 },
          }),
        ),
      );
      expect(audioOf("m").hasAttribute("src")).toBe(false);

      stage.react({ element: "m", speech: said("hi") });
      await vi.advanceTimersByTimeAsync(0);

      expect(context().decoded).toEqual(["hi"]);
      expect(context().gains[0].gain.value).toBe(0.5);
      expect(context().sources.map((s) => s.playbackRate.value)).toEqual([
        0.8, 0.8, 0.8,
      ]);
    });

    it("keeps a sound silent on its own react while its group waits, a message too", async () => {
      draw(
        layered(
          grouped(
            { when: "event" },
            sound("s", { when: "event" }),
            sound("m", { when: "event", src: null, speech: SPEECH }),
          ),
        ),
      );
      const audio = audioOf("s");
      loaded(audio, 3);

      stage.react({ element: "s" });
      stage.react({ element: "m", speech: said("hi") });
      await vi.advanceTimersByTimeAsync(0);

      expect(audio.paused).toBe(true);
      expect(FakeContext.made[0]?.decoded ?? []).toEqual([]);
    });

    it("says one message at a time, the newest of those that came meanwhile next", async () => {
      draw(view(sound("m", { src: null, speech: SPEECH })));

      stage.react({ element: "m", speech: said("one") });
      await vi.advanceTimersByTimeAsync(0);
      stage.react({ element: "m", speech: said("two") });
      stage.react({ element: "m", speech: said("three") });
      await vi.advanceTimersByTimeAsync(0);
      expect(context().decoded).toEqual(["one"]);

      context().end();
      await vi.advanceTimersByTimeAsync(0);
      expect(context().decoded).toEqual(["one", "three"]);

      context().end();
      await vi.advanceTimersByTimeAsync(0);
      stage.react({ element: "m", speech: said("four") });
      await vi.advanceTimersByTimeAsync(0);
      expect(context().decoded).toEqual(["one", "three", "four"]);
    });

    it("drops a message a tab can't play yet, and plays again after a click", async () => {
      FakeContext.state = "suspended";
      draw(view(sound("m", { src: null, speech: SPEECH })));

      stage.react({ element: "m", speech: said("early") });
      await vi.advanceTimersByTimeAsync(0);
      expect(context().decoded).toEqual([]);

      window.dispatchEvent(new MouseEvent("click"));
      await vi.advanceTimersByTimeAsync(0);
      stage.react({ element: "m", speech: said("later") });
      await vi.advanceTimersByTimeAsync(0);
      expect(context().decoded).toEqual(["later"]);
    });

    it("starts the audio again when Chromium stopped it", async () => {
      draw(view(sound("m", { src: null, speech: SPEECH })));
      stage.react({ element: "m", speech: said("one") });
      await vi.advanceTimersByTimeAsync(0);

      // Its audio process died
      context().state = "suspended";
      context().onstatechange?.();
      expect(context().resume).toHaveBeenCalledOnce();
      context().onstatechange?.();
      expect(context().resume).toHaveBeenCalledOnce();
    });

    it("says the message that waited though its own seconds are over, but not once its group left", async () => {
      const spoken = (seconds: number) =>
        sound("m", { src: null, speech: SPEECH, when: "event", seconds });
      draw(view(spoken(1)));
      stage.react({ element: "m", speech: said("long") });
      await vi.advanceTimersByTimeAsync(500);
      stage.react({ element: "m", speech: said("waited") });
      await vi.advanceTimersByTimeAsync(3000);
      context().end();
      await vi.advanceTimersByTimeAsync(0);
      expect(context().decoded).toEqual(["long", "waited"]);
      context().end();

      draw(layered(grouped({ when: "event", seconds: 1 }, spoken(1))));
      stage.react({ element: "g" });
      stage.react({ element: "m", speech: said("in") });
      stage.react({ element: "m", speech: said("late") });
      await vi.advanceTimersByTimeAsync(3000);
      context().end();
      await vi.advanceTimersByTimeAsync(0);
      expect(context().decoded.slice(2)).toEqual(["in"]);
    });

    it("stops a message when its element goes, and closes its context with the stage", async () => {
      draw(view(sound("m", { src: null, speech: SPEECH })));
      stage.react({ element: "m", speech: said("bye") });
      await vi.advanceTimersByTimeAsync(0);
      const [output] = context().gains;

      draw(view());
      expect(output.disconnect).toHaveBeenCalled();

      stage.destroy();
      expect(context().close).toHaveBeenCalled();
      stage = createStage(root);
    });
  });

  describe("in the editor", () => {
    beforeEach(() => {
      stage = createStage(root, { slots: true, editing: true });
    });

    it("plays nothing until asked, then its part as its element says", () => {
      draw(view(sound("s", { loop: true, start: 1, end: 3 })));
      const audio = audioOf("s");
      loaded(audio, 10);
      expect(audio.paused).toBe(true);
      // Nor on the next save
      draw(view(sound("s", { loop: true, start: 1, end: 3 })));
      expect(audio.paused).toBe(true);

      // Test's react: a loop plays on
      stage.react({ element: "s" });
      expect(audio.paused).toBe(false);
      audio.dispatchEvent(new Event("playing"));
      playbackOf(audio).currentTime = 3;
      vi.advanceTimersByTime(2000);
      expect(audio.currentTime).toBe(1);
      expect(audio.paused).toBe(false);
    });

    it("plays a loop's part once when replayed", () => {
      draw(view(sound("s", { loop: true })));
      const audio = audioOf("s");
      loaded(audio, 10);

      stage.replay("s");
      expect(audio.loop).toBe(false);
      expect(audio.paused).toBe(false);
      ends(audio);
      expect(audio.paused).toBe(true);

      // Asked no more, and looping again
      draw(view(sound("s", { loop: true })));
      expect(audio.paused).toBe(true);
      expect(audio.loop).toBe(true);
    });

    it("plays a group's sound when the group comes in, until it leaves", () => {
      const shows = layered(
        grouped(
          { when: "event", seconds: 1 },
          sound("s", { loop: true }),
          sound("e", { when: "event" }),
        ),
      );
      draw(shows);
      loaded(audioOf("s"), 10);
      loaded(audioOf("e"), 10);

      stage.react({ element: "g" });
      expect(audioOf("s").paused).toBe(false);
      // One that waits for its own event doesn't
      expect(audioOf("e").paused).toBe(true);

      vi.advanceTimersByTime(1000 + EXIT_MS);
      expect(audioOf("s").paused).toBe(true);
    });

    it("drops messages while silent, and stops one when its sound goes off", async () => {
      draw(view(sound("m", { src: null, speech: SPEECH })));
      stage.react({ element: "m", speech: said("quiet") });
      await vi.advanceTimersByTimeAsync(0);
      expect(FakeContext.made).toEqual([]);

      stage.sound(true);
      stage.react({ element: "m", speech: said("loud") });
      await vi.advanceTimersByTimeAsync(0);
      expect(context().decoded).toEqual(["loud"]);
      const [output] = context().gains;

      stage.sound(false);
      expect(output.disconnect).toHaveBeenCalled();
      expect(audioOf("m").muted).toBe(true);
    });
  });
});

describe("turns", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    fakePlayers();
    FakeContext.made = [];
    FakeContext.state = "running";
    vi.stubGlobal("AudioContext", FakeContext);
    stage = createStage(root);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  // What one event sets off, as main sends it: each item after its delay
  const event = (
    id: string,
    items: Record<string, number>,
    fields: Partial<StudioReact> & { test?: boolean } = {},
  ) => {
    const { test, ...rest } = fields;
    for (const [element, delay] of Object.entries(items)) {
      const send = () =>
        stage.react({
          element,
          text: id,
          ...rest,
          turn: { id, items, delay, test },
        });
      if (delay) setTimeout(send, delay * 1000);
      else send();
    }
  };
  const pop = (id: string, seconds: number, fields: Partial<TextView> = {}) =>
    text(id, { when: "event", seconds, ...fields });
  const shows = (id: string) => !body(id).classList.contains("studio-hidden");
  // Whose words each shows, null while it's hidden
  const shown = (...ids: string[]) =>
    ids.map((id) => (shows(id) ? el(id).textContent : null));
  const pass = (seconds: number) => vi.advanceTimersByTime(seconds * 1000);
  const EXIT = EXIT_MS / 1000;

  it("brings an event's elements in together, once all of the one before have left", () => {
    draw(view(pop("video", 3), pop("name", 1)));
    event("Sora", { video: 0, name: 0 });
    event("Kai", { video: 0, name: 0 });
    expect(shown("video", "name")).toEqual(["Sora", "Sora"]);

    pass(1 + EXIT);
    expect(shown("video", "name")).toEqual(["Sora", null]);

    pass(2);
    expect(shown("video", "name")).toEqual(["Kai", "Kai"]);
    pass(3 + EXIT);
    expect(shown("video", "name")).toEqual([null, null]);
  });

  it("shows a group's next event though others keep moving what's in it", () => {
    draw(layered(grouped({ when: "event", seconds: 2 }, pop("a", 2))));
    const visible = () => !wrapper().classList.contains("studio-hidden");
    event("Sora", { g: 0, a: 0 });
    // Only the element's: it waits, and nobody sees it once the group left
    event("small0", { a: 0 });
    pass(2 + EXIT);
    expect(visible()).toBe(false);
    for (let i = 1; i <= 5; i++) {
      event(`small${i}`, { a: 0 });
      pass(1);
    }

    event("Kai", { g: 0, a: 0 });
    expect(visible()).toBe(true);
    expect(shown("a")).toEqual(["Kai"]);
  });

  it("brings an element in with its event's words, not ones it had unseen in its group", () => {
    draw(
      layered(
        grouped({ when: "event", seconds: 5 }, pop("a", 60), pop("b", 60)),
      ),
    );
    // Both on their own events, while the group waits
    event("early", { a: 0 });
    event("early", { b: 0 });
    event("Kai", { g: 0, a: 2 });
    expect(shown("a", "b")).toEqual([null, "early"]);
    pass(2);
    expect(shown("a", "b")).toEqual(["Kai", "early"]);
  });

  it("doesn't hold the next event for one whose group never came", () => {
    draw(layered(grouped({ when: "event", seconds: 5 }, pop("a", 5))));
    // The page opened after the group's react, before its element's
    stage.react({
      element: "a",
      text: "Sora",
      turn: { id: "Sora", items: { g: 0, a: 3 }, delay: 3 },
    });
    event("Kai", { g: 0, a: 0 });
    pass(LATE_MS / 1000);
    expect(wrapper().classList).not.toContain("studio-hidden");
    expect(shown("a")).toEqual(["Kai"]);
  });

  it("shows a whole Test after one that took an event's element with it", () => {
    draw(
      layered(grouped({ when: "event", seconds: 3 }, pop("a", 3), pop("b", 3))),
    );
    event("one", { g: 0, a: 0 }, { test: true });
    event("Sora", { b: 0 });
    event("whole", { g: 0, a: 0, b: 0 }, { test: true });
    expect(shown("a", "b")).toEqual(["whole", "whole"]);

    pass(3 + EXIT);
    event("Kai", { g: 0, b: 0 });
    expect(shown("b")).toEqual(["Kai"]);
  });

  it("plays each event's sound though it waits longer than its pop-up shows", () => {
    draw(view(pop("a", 1), sound("s")));
    const audio = audioOf("s");
    loaded(audio, 1);
    ends(audio);
    // Main sends the sound's react after its delay, in each event's turn
    for (const name of ["Sora", "Kai", "Mia", "Leo"]) {
      stage.react({
        element: "a",
        text: name,
        turn: { id: name, items: { a: 0 }, delay: 0 },
      });
      setTimeout(
        () =>
          stage.react({
            element: "s",
            turn: { id: name, items: { a: 0 }, delay: 3 },
          }),
        3000,
      );
    }
    let rang = 0;
    for (let i = 0; i < 100; i++) {
      pass(0.1);
      if (audio.paused) continue;
      rang++;
      ends(audio);
    }
    expect(rang).toBe(4);
  });

  it("says a message at once when it took longer to make than its event waited", async () => {
    draw(view(pop("a", 3), sound("m", { src: null, speech: SPEECH })));
    const says = (name: string) =>
      stage.react({
        element: "m",
        speech: said(name),
        turn: { id: name, items: { a: 0 }, delay: 0 },
      });
    event("Sora", { a: 0 });
    event("Kai", { a: 0 });
    // Kai's pop-up comes in at 3.45 s, its message a second later
    pass(3 + EXIT + 1);
    says("Kai");
    await vi.advanceTimersByTimeAsync(0);
    expect(FakeContext.made[0].decoded).toEqual(["Kai"]);
  });

  it("drops the sounds still waiting when the LIVE ends", () => {
    draw(view(pop("a", 1), sound("s")));
    const audio = audioOf("s");
    loaded(audio, 1);
    ends(audio);
    const rings = (stop: boolean) => {
      const items = { a: 0 };
      for (const name of ["Sora", "Kai"]) {
        const id = `${name}${stop}`;
        stage.react({
          element: "a",
          text: name,
          turn: { id, items, delay: 0 },
        });
      }
      // Kai's comes in at 1.45 s, its sound 4 s after
      const turn = { id: `Kai${stop}`, items, delay: 4 };
      setTimeout(() => stage.react({ element: "s", turn }), 4000);
      pass(4.5);
      if (stop) stage.clear();
      pass(10);
      const rang = !audio.paused;
      ends(audio);
      return rang;
    };
    expect(rings(false)).toBe(true);
    expect(rings(true)).toBe(false);
  });

  describe("before a pop-up's message is made", () => {
    const answer = vi.fn();
    const spoken = () => sound("m", { src: null, speech: SPEECH });
    const asks = (id: string, delay = 0) => {
      const turn = { id, items: { a: 0 }, delay };
      if (!delay) stage.react({ element: "a", text: id, turn });
      stage.react({ element: "m", message: true, turn });
    };
    // Whose message it said it plays, doesn't, or will
    const answers = () => {
      const all = answer.mock.calls.map(([a]) => [a.turn, a.taken]);
      answer.mockClear();
      return all;
    };

    beforeEach(() => {
      answer.mockClear();
      stage.destroy();
      stage = createStage(root, { answer });
    });

    it("answers once the pop-up is next in line, and at once for one it drops", () => {
      draw(view(pop("a", 1, { queue_length: 2 }), spoken()));
      for (const id of ["Sora", "Kai", "Mia", "Leo"]) asks(id);
      expect(answers()).toEqual([
        ["Sora", true],
        ["Kai", true],
        ["Mia", "waits"],
        ["Leo", false],
      ]);

      pass(1 + EXIT);
      expect(answers()).toEqual([["Mia", true]]);

      // Its pop-up has left already: the message still plays after it
      pass(5);
      asks("Mia", 4);
      expect(answers()).toEqual([["Mia", true]]);
      // Asking plays nothing
      expect(FakeContext.made).toEqual([]);
    });

    it("says a pop-up still waits every minute, until the LIVE ends", () => {
      draw(view(pop("a", 600), spoken()));
      for (const id of ["Sora", "Kai", "Mia"]) asks(id);
      answers();

      pass(120);
      expect(answers()).toEqual([
        ["Mia", "waits"],
        ["Mia", "waits"],
      ]);
      stage.clear();
      pass(120);
      expect(answers()).toEqual([]);
    });

    it("has none made for a view without sound, or a sound that went", () => {
      stage.sound(false);
      draw(view(pop("a", 1), spoken()));
      asks("Sora");
      expect(answers()).toEqual([["Sora", false]]);

      stage.sound(true);
      asks("Kai");
      asks("Mia");
      answers();
      draw(view(pop("a", 1)));
      pass(1 + EXIT);
      expect(answers()).toEqual([["Mia", false]]);
    });

    it("drops one made for the page before it, whose pop-up it never had", async () => {
      draw(view(pop("a", 1), spoken()));
      stage.react({
        element: "m",
        speech: said("Sora"),
        turn: { id: "Sora", items: { a: 0 }, delay: 0 },
      });
      await vi.advanceTimersByTimeAsync(2000);
      expect(FakeContext.made).toEqual([]);
    });
  });

  it("drops the late piece of a pop-up it dropped a thousand events ago", () => {
    draw(view(pop("a", 1, { queue_length: 1 }), pop("b", 1)));
    const items = { a: 0, b: 6 };
    for (let i = 0; i < 1000; i++) {
      stage.react({ element: "a", turn: { id: `${i}`, items, delay: 0 } });
    }
    pass(20);
    const turn = { id: "5", items, delay: 6 };
    stage.react({ element: "b", text: "Mia", turn });
    expect(shown("b")).toEqual([null]);
  });

  it("doesn't hold up an event that brings in other elements", () => {
    draw(view(pop("gift", 3), pop("follow", 3)));
    event("Sora", { gift: 0 });
    event("Kai", { follow: 0 });

    expect(shown("gift", "follow")).toEqual(["Sora", "Kai"]);
  });

  it("keeps the delays between an event's elements when it comes in late", () => {
    draw(view(pop("a", 2), pop("b", 2)));
    event("Sora", { a: 0, b: 1 });
    event("Kai", { a: 0, b: 1 });

    pass(1);
    expect(shown("a", "b")).toEqual(["Sora", "Sora"]);
    pass(2 + EXIT);
    expect(shown("a", "b")).toEqual(["Kai", null]);
    pass(1);
    expect(shown("a", "b")).toEqual(["Kai", "Kai"]);
  });

  it("keeps an element's delay when its event starts late, though main sends it after", () => {
    draw(view(pop("a", 2), pop("b", 2)));
    event("Sora", { a: 0 });
    pass(1);
    // Starts 1.45 s late: main sends b 2 s after the event, 0.55 s after that
    event("Kai", { a: 0, b: 2 });
    pass(1 + EXIT);
    expect(shown("a", "b")).toEqual(["Kai", null]);
    pass(1.9);
    expect(shown("b")).toEqual([null]);
    pass(0.2);
    expect(shown("b")).toEqual(["Kai"]);
  });

  it("drops an event whole once the shortest queue of its elements is full", () => {
    draw(view(pop("a", 1, { queue_length: 1 }), pop("b", 1)));
    for (const name of ["Sora", "Kai", "Mia"]) event(name, { a: 0, b: 0 });

    pass(1 + EXIT);
    expect(shown("a", "b")).toEqual(["Kai", "Kai"]);
    pass(1 + EXIT);
    expect(shown("a", "b")).toEqual([null, null]);
  });

  it("drops a Like past LIKE_QUEUE only where no element has its own length", () => {
    const burst = (count: number, items: Record<string, number>) => {
      const [first] = Object.keys(items);
      for (let i = 0; i <= count; i++) {
        event(`${first}${i}`, items, { like: true });
      }
      let turns = 0;
      while (shows(first)) {
        turns++;
        pass(1 + EXIT);
      }
      return turns;
    };
    draw(view(pop("a", 1), pop("b", 1)));
    expect(burst(LIKE_QUEUE + 5, { a: 0, b: 0 })).toBe(LIKE_QUEUE + 1);

    draw(view(pop("c", 1, { queue_length: 12 }), pop("d", 1)));
    expect(burst(20, { c: 0, d: 0 })).toBe(13);
  });

  it("plays an event's sound with what it brings in, and none for one it dropped", () => {
    draw(
      view(pop("a", 1, { queue_length: 1 }), sound("s", { when: "animate" })),
    );
    const audio = audioOf("s");
    loaded(audio, 30);
    // A sound isn't in the items: it never holds a turn
    const rings = (id: string) => {
      const turn = { id, items: { a: 0 }, delay: 0 };
      stage.react({ element: "a", text: id, turn });
      stage.react({ element: "s", turn });
    };
    rings("Sora");
    expect(audio.paused).toBe(false);
    ends(audio);
    rings("Kai");
    rings("Mia");
    expect(audio.paused).toBe(true);

    pass(1 + EXIT);
    expect(shown("a")).toEqual(["Kai"]);
    expect(audio.paused).toBe(false);
    ends(audio);
    pass(1 + EXIT);
    expect(shown("a")).toEqual([null]);
    expect(audio.paused).toBe(true);
  });

  it("says a message that comes after its pop-up left, but not one of an event it dropped", async () => {
    draw(
      view(
        pop("a", 1, { queue_length: 1 }),
        sound("m", { when: "event", src: null, speech: SPEECH }),
      ),
    );
    for (const name of ["Sora", "Kai", "Mia"]) event(name, { a: 0 });
    const speaks = (id: string) =>
      stage.react({
        element: "m",
        speech: said(id),
        turn: { id, items: { a: 0 }, delay: 0 },
      });
    speaks("Mia");
    pass(1 + EXIT);
    speaks("Sora");
    await vi.advanceTimersByTimeAsync(0);

    expect(FakeContext.made[0].decoded).toEqual(["Sora"]);
  });

  it("puts a Test in place of the last one, after an event on screen", () => {
    draw(view(pop("a", 2)));
    event("Sora", { a: 0 });
    event("Test 1", { a: 0 }, { test: true });
    event("Test 2", { a: 0 }, { test: true });
    expect(shown("a")).toEqual(["Sora"]);

    pass(2 + EXIT);
    expect(shown("a")).toEqual(["Test 2"]);
    // The last one goes at once, with no exit
    pass(1);
    event("Test 3", { a: 0 }, { test: true });
    expect(shown("a")).toEqual(["Test 3"]);
    pass(1.5);
    expect(body("a").classList).toContain("studio-enter-pop");
    pass(0.5 + EXIT);
    expect(shown("a")).toEqual([null]);
  });

  it("forgets what waits when it's cleared, and lets what shows finish", () => {
    draw(view(pop("a", 2), pop("b", 2)));
    event("Sora", { a: 0, b: 1 });
    event("Kai", { a: 0, b: 1 });
    stage.clear();

    // The piece whose delay wasn't over doesn't come in on its own
    pass(1);
    expect(shown("a", "b")).toEqual(["Sora", null]);
    pass(1 + EXIT);
    expect(shown("a", "b")).toEqual([null, null]);

    event("Mia", { a: 0, b: 0 });
    expect(shown("a", "b")).toEqual(["Mia", "Mia"]);
  });

  it("goes on without a piece that never comes", () => {
    draw(view(pop("a", 1), pop("b", 1)));
    const items = { a: 0, b: 2 };
    stage.react({
      element: "a",
      text: "Sora",
      turn: { id: "Sora", items, delay: 0 },
    });
    event("Kai", { a: 0, b: 0 });

    pass(1 + EXIT);
    expect(shown("a", "b")).toEqual([null, null]);
    pass(1 - EXIT + LATE_MS / 1000);
    expect(shown("a", "b")).toEqual(["Kai", "Kai"]);
  });

  it("goes on when what the one before holds is deleted, or doesn't wait for events anymore", () => {
    draw(view(pop("a", 1), pop("b", 60), pop("c", 60)));
    event("Sora", { a: 0, b: 0, c: 0 });
    event("Kai", { a: 0, b: 0, c: 0 });
    pass(1 + EXIT);
    expect(shown("a")).toEqual([null]);

    draw(view(pop("a", 1), pop("c", 60)));
    expect(shown("a")).toEqual([null]);
    draw(view(pop("a", 1), pop("c", 60, { when: "always" })));
    expect(shown("a")).toEqual(["Kai"]);
  });

  it("ends a turn with its group, whatever its elements still have to show", () => {
    draw(layered(grouped({ when: "event", seconds: 1 }, pop("a", 5))));
    event("Sora", { g: 0, a: 0 });
    event("Kai", { g: 0, a: 0 });
    expect(shown("a")).toEqual(["Sora"]);

    pass(1 + EXIT);
    expect(wrapper().className).toBe("studio-group studio-enter-pop");
    expect(shown("a")).toEqual(["Kai"]);
    pass(1 + EXIT);
    expect(wrapper().classList).toContain("studio-hidden");
    expect(shown("a")).toEqual([null]);
  });

  it("holds no turn for an element nobody sees, in a group that waits for another event", () => {
    draw(layered(grouped({ when: "event", seconds: 1 }, pop("a", 60))));
    event("Sora", { a: 0 });
    event("Kai", { a: 0 });
    event("Mia", { g: 0 });

    // It comes in with its group, with the newest event's words
    expect(wrapper().classList).not.toContain("studio-hidden");
    expect(shown("a")).toEqual(["Kai"]);
  });

  it("keeps an event's words in a moving text while its group shows it", () => {
    const moving = (words = "") =>
      layered(
        grouped(
          { when: "event", seconds: 2 },
          text("a", { when: "animate", text: words }),
        ),
      );
    draw(moving());
    const items = { g: 0 };
    const says = (id: string) => {
      const turn = { id, items, delay: 0 };
      stage.react({ element: "g", turn });
      stage.react({ element: "a", text: id, turn });
    };
    says("Sora");
    says("Kai");
    // The view has the newest event's
    draw(moving("Kai"));
    expect(el("a").textContent).toBe("Sora");

    pass(2 + EXIT);
    expect(el("a").textContent).toBe("Kai");
  });
});
