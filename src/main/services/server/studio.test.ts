import STYLES from "@/common/studio/overlay.css?raw";
import STAGE from "@/common/studio/stage.ts?script";
import type {
  StudioElementView,
  StudioLayerView,
  StudioReact,
  StudioView,
} from "@/common/types";
import { JSDOM } from "jsdom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ServerService } from "./index";

const ID = "6f1d2c1e-4b5a-4c3d-9e8f-0a1b2c3d4e5f";
const SOCKET = `studio:${ID}`;

const BASE = {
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
} as const;

// An element of the kind, with its own fields
type Own<E> = E extends StudioElementView
  ? Omit<E, keyof typeof BASE | "id">
  : never;
const element = (
  id: string,
  fields: Own<StudioElementView>,
  base: { when?: StudioElementView["when"]; x?: number; seconds?: number } = {},
): StudioElementView => ({ ...BASE, ...base, id, ...fields });

const TEXT = {
  kind: "text",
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

const viewOf = (...layers: StudioLayerView[]): StudioView => ({
  width: 1080,
  height: 1920,
  sound: true,
  layers,
});

// The elements in one layer
const view = (...elements: StudioElementView[]) =>
  viewOf({ id: "L1", z: 0, opacity: 1, group: null, elements });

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

describe("studio overlay page", () => {
  let server: ServerService;
  const url = (path: string) => `http://127.0.0.1:${server.getPort()}${path}`;

  beforeEach(async () => {
    server = new ServerService(0);
    await server.start();
  });

  afterEach(() => {
    server.stop();
  });

  it("serves the page with the font, its look and the stage inlined", async () => {
    for (const path of [`/studio/${ID}/`, `/studio/${ID}`]) {
      const res = await fetch(url(path));

      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toMatch(/^text\/html/);
      const html = await res.text();
      // Archivo, upright and italic, each with its letters for names in
      // Polish, Turkish or Czech
      expect(html.match(/url\(data:font\/woff2;base64,/g)).toHaveLength(4);
      expect(html).toContain(STYLES);
      expect(html).toContain(STAGE);
      expect(html).not.toMatch(/__(FONTS|STYLES|PAGE|PAGE_VERSION|STAGE)__/);
      // Only its own three scripts end: the stage can't close one early
      expect(html.match(/<\/script/gi)).toHaveLength(3);
    }
  });

  it("inlines the stage as a plain script, with no imports", () => {
    expect(STAGE).toContain("var TokioStage");
    expect(STAGE).not.toMatch(/^\s*(import|export)\b/m);
    expect(STAGE).not.toMatch(/<\/script/i);
  });

  describe("page", () => {
    let dom: JSDOM;
    const document = () => dom.window.document;
    const send = (v: StudioView | null) =>
      server.sendToClient(SOCKET, { type: "tokio:studio", data: { view: v } });
    const react = (r: StudioReact) =>
      server.sendToClient(SOCKET, { type: "tokio:studio:react", data: r });
    const el = (id: string) =>
      document().querySelector<HTMLElement>(`[data-element="${id}"]`);
    const body = (id: string) =>
      el(id)!.querySelector<HTMLElement>(".studio-body")!;

    beforeEach(async () => {
      const page = url(`/studio/${encodeURIComponent(ID)}/`);
      dom = new JSDOM(await (await fetch(page)).text(), {
        url: page,
        runScripts: "dangerously",
        beforeParse(window) {
          // jsdom doesn't play media.
          window.HTMLMediaElement.prototype.play = () => Promise.resolve();
          window.HTMLMediaElement.prototype.pause = () => {};
          window.HTMLMediaElement.prototype.load = () => {};
        },
      });
      // Its socket connects with the id from its URL
      await vi.waitFor(() => expect(send(null)).toBe(true));
    });

    // Before the server stops, or the page keeps reconnecting
    afterEach(() => {
      dom.window.close();
    });

    it("draws each layer over the ones before, with its elements inside", async () => {
      send(
        viewOf(
          {
            id: "back",
            z: 0,
            opacity: 1,
            group: null,
            elements: [element("t", TEXT)],
          },
          {
            id: "front",
            z: 1,
            opacity: 1,
            group: null,
            elements: [
              element("s", {
                kind: "shape",
                ...RECTANGLE,
                color: "#18181b",
                radius: 0,
                border: null,
              }),
            ],
          },
        ),
      );

      await vi.waitFor(() => expect(el("s")).not.toBeNull());
      const layers = [
        ...document().querySelectorAll<HTMLElement>(".studio-layer"),
      ];
      expect(layers.map((l) => [l.dataset.layer, l.style.zIndex])).toEqual([
        ["back", "0"],
        ["front", "1"],
      ]);
      expect(el("t")!.closest(".studio-layer")).toBe(layers[0]);
      expect(el("s")!.closest(".studio-layer")).toBe(layers[1]);
      expect(el("s")!.classList.contains("studio-element")).toBe(true);
    });

    it("draws every kind of element", async () => {
      send(
        view(
          element("t", TEXT),
          element("m", {
            kind: "media",
            ...PICTURE,
            ...MEDIA,
            src: "/alerts/media/a.png",
            video: false,
          }),
          element("v", {
            kind: "media",
            ...PICTURE,
            ...MEDIA,
            src: "/alerts/media/a.webm",
            video: true,
          }),
          element("g", {
            kind: "gift",
            ...PICTURE,
            src: "https://cdn/rose.png",
          }),
          element("e", {
            kind: "emote",
            ...PICTURE,
            src: "https://cdn/emote.png",
          }),
          element("s", {
            kind: "shape",
            ...RECTANGLE,
            color: "#18181b",
            radius: 24,
            border: null,
          }),
          element("w", { kind: "viewer", ...PICTURE, src: "", name: "ana" }),
          element("o", {
            kind: "overlay",
            ...PICTURE,
            source: { type: "timer" },
            src: "/timer/",
            label: "",
            viewport: null,
          }),
        ),
      );

      await vi.waitFor(() => expect(el("o")).not.toBeNull());
      expect(el("t")!.querySelector(".studio-text")?.textContent).toBe("Hi");
      expect(el("m")!.querySelector("img")?.getAttribute("src")).toBe(
        "/alerts/media/a.png",
      );
      expect(el("v")!.querySelector("video")?.getAttribute("src")).toBe(
        "/alerts/media/a.webm",
      );
      expect(el("g")!.querySelector("img")?.getAttribute("src")).toBe(
        "https://cdn/rose.png",
      );
      expect(el("e")!.querySelector("img")?.getAttribute("src")).toBe(
        "https://cdn/emote.png",
      );
      expect(el("s")!.style.getPropertyValue("--studio-color")).toBe("#18181b");
      expect(el("w")!.querySelector(".studio-initial")?.textContent).toBe("A");
      expect(el("o")!.querySelector("iframe")?.getAttribute("src")).toBe(
        "/timer/",
      );
    });

    it("shows a layer on its react, and a second one in its own turn after it", async () => {
      send(view(element("t", TEXT, { when: "event", seconds: 1 })));
      await vi.waitFor(() => expect(el("t")).not.toBeNull());
      expect(body("t").classList.contains("studio-hidden")).toBe(true);

      react({ element: "t", text: "Thanks Ana" });
      await vi.waitFor(() =>
        expect(body("t").classList.contains("studio-hidden")).toBe(false),
      );
      expect(body("t").textContent).toBe("Thanks Ana");
      expect(body("t").classList.contains("studio-enter-pop")).toBe(true);

      // It waits for the first one's seconds and exit
      react({ element: "t", text: "Thanks Bo" });
      await vi.waitFor(
        () =>
          expect(body("t").classList.contains("studio-exit-fade")).toBe(true),
        { timeout: 3000 },
      );
      expect(body("t").textContent).toBe("Thanks Ana");
      await vi.waitFor(() => expect(body("t").textContent).toBe("Thanks Bo"), {
        timeout: 3000,
      });
      expect(body("t").classList.contains("studio-enter-pop")).toBe(true);
    });

    it("brings a group in as one on its react, its elements in its wrapper", async () => {
      send(
        viewOf({
          id: "G",
          z: 0,
          opacity: 1,
          group: { ...BASE, when: "event", entrance: "drop" },
          elements: [element("t", TEXT, { x: 40 })],
        }),
      );
      await vi.waitFor(() => expect(el("t")).not.toBeNull());
      const wrapper = el("t")!.parentElement!;
      expect(wrapper.className).toBe("studio-group studio-hidden");
      expect(wrapper.parentElement!.dataset.layer).toBe("G");
      expect([wrapper.style.left, el("t")!.style.left]).toEqual([
        "40px",
        "0px",
      ]);

      react({ element: "G" });
      await vi.waitFor(() =>
        expect(wrapper.className).toBe("studio-group studio-enter-drop"),
      );
    });

    it("plays an animate layer's animation on each react", async () => {
      send(
        view(
          element(
            "s",
            {
              kind: "shape",
              ...RECTANGLE,
              color: "#18181b",
              radius: 0,
              border: null,
            },
            { when: "animate" },
          ),
        ),
      );
      await vi.waitFor(() => expect(el("s")).not.toBeNull());
      expect(body("s").classList.contains("studio-hidden")).toBe(false);

      react({ element: "s" });
      await vi.waitFor(() =>
        expect(body("s").classList.contains("studio-play-bounce")).toBe(true),
      );
      body("s").classList.remove("studio-play-bounce");
      react({ element: "s" });
      await vi.waitFor(() =>
        expect(body("s").classList.contains("studio-play-bounce")).toBe(true),
      );
    });

    it("keeps an embed's iframe through an update", async () => {
      const embed = (x: number) =>
        element(
          "o",
          {
            kind: "overlay",
            ...PICTURE,
            source: { type: "installed", id: "gift-jar" },
            src: "/gift-jar/",
            label: "",
            viewport: null,
          },
          { x },
        );
      send(view(embed(0)));
      await vi.waitFor(() =>
        expect(el("o")?.querySelector("iframe")).toBeTruthy(),
      );
      const frame = el("o")!.querySelector("iframe");

      send(view(embed(50), element("t", TEXT)));

      await vi.waitFor(() => expect(el("t")).not.toBeNull());
      expect(el("o")!.style.left).toBe("50px");
      expect(el("o")!.querySelector("iframe")).toBe(frame);
    });

    it("hides a picture that fails to load", async () => {
      send(
        view(
          element("g", {
            kind: "gift",
            ...PICTURE,
            src: "https://cdn/missing.png",
          }),
        ),
      );
      await vi.waitFor(() => expect(el("g")).not.toBeNull());
      const img = el("g")!.querySelector("img")!;

      img.dispatchEvent(new dom.window.Event("error"));

      expect(img.classList.contains("studio-failed")).toBe(true);
    });

    it("mutes its videos while its view plays no sound", async () => {
      const clip = view(
        element("v", {
          kind: "media",
          ...PICTURE,
          ...MEDIA,
          src: "/alerts/media/a.webm",
          video: true,
        }),
      );
      const muted = () => el("v")?.querySelector("video")?.muted;

      send({ ...clip, sound: false });
      await vi.waitFor(() => expect(muted()).toBe(true));
      send(clip);
      await vi.waitFor(() => expect(muted()).toBe(false));
    });

    it("clears everything on a null view", async () => {
      send(view(element("t", TEXT)));
      await vi.waitFor(() => expect(el("t")).not.toBeNull());

      send(null);

      await vi.waitFor(() => expect(el("t")).toBeNull());
    });

    describe("views", () => {
      // A second browser source of the overlay, at the query
      const pages: JSDOM[] = [];
      const open = async (query: string) => {
        const page = url(`/studio/${encodeURIComponent(ID)}/${query}`);
        const opened = new JSDOM(await (await fetch(page)).text(), {
          url: page,
          runScripts: "dangerously",
        });
        pages.push(opened);
        return (id: string) =>
          opened.window.document.querySelector(`[data-element="${id}"]`);
      };
      const sendBoth = (v: StudioView, other: StudioView | null) =>
        server.sendToClient(SOCKET, {
          type: "tokio:studio",
          data: { view: v, other },
        });
      const landscape = (...elements: StudioElementView[]): StudioView => ({
        width: 1920,
        height: 1080,
        sound: true,
        layers: [{ id: "L1", z: 0, opacity: 1, group: null, elements }],
      });

      afterEach(() => {
        for (const page of pages.splice(0)) page.window.close();
      });

      it("draws the view its ?view= names, the first without one", async () => {
        const wide = await open("?view=landscape");
        const tall = await open("?view=portrait");
        const first = view(element("p", TEXT));
        const other = landscape(element("l", TEXT));

        // Again until each page's socket has connected
        await vi.waitFor(() => {
          sendBoth(first, other);
          expect(wide("l")).not.toBeNull();
          expect(tall("p")).not.toBeNull();
          expect(el("p")).not.toBeNull();
        });
        expect(wide("p")).toBeNull();
        expect(tall("l")).toBeNull();
        expect(el("l")).toBeNull();
      });

      it("draws a one-view overlay's view, whatever ?view= names", async () => {
        const wide = await open("?view=landscape");

        await vi.waitFor(() => {
          sendBoth(view(element("p", TEXT)), null);
          expect(wide("p")).not.toBeNull();
        });
      });

      it("ignores a react for an element its view hides", async () => {
        const wide = await open("?view=landscape");
        await vi.waitFor(() => {
          sendBoth(
            view(element("t", TEXT, { when: "event" })),
            landscape(element("s", TEXT)),
          );
          expect(wide("s")).not.toBeNull();
          expect(el("t")).not.toBeNull();
        });

        react({ element: "t", text: "Thanks Ana" });

        await vi.waitFor(() =>
          expect(body("t").textContent).toBe("Thanks Ana"),
        );
        expect(wide("t")).toBeNull();
        expect(wide("s")!.textContent).toBe("Hi");
      });
    });

    it("ignores the live events every client gets", async () => {
      send(view(element("t", TEXT)));
      await vi.waitFor(() => expect(el("t")).not.toBeNull());

      server.sendToClient(SOCKET, {
        type: "tokio:event:follow",
        data: { user: { username: "Ana" } },
      });
      send(view(element("t", { ...TEXT, text: "Later" })));

      await vi.waitFor(() => expect(body("t").textContent).toBe("Later"));
    });
  });

  describe("preview", () => {
    let dom: JSDOM;

    beforeEach(async () => {
      const page = url(`/studio/${encodeURIComponent(ID)}/?preview`);
      dom = new JSDOM(await (await fetch(page)).text(), {
        url: page,
        runScripts: "dangerously",
        // For requestAnimationFrame
        pretendToBeVisual: true,
        beforeParse(window) {
          // jsdom has no FontFaceSet
          Object.defineProperty(window.document, "fonts", {
            value: { ready: Promise.resolve() },
          });
          window.HTMLMediaElement.prototype.play = () => Promise.resolve();
          window.HTMLMediaElement.prototype.pause = () => {};
          window.HTMLMediaElement.prototype.load = () => {};
        },
      });
    });

    afterEach(() => {
      dom.window.close();
    });

    it("connects no socket", async () => {
      await new Promise((resolve) => setTimeout(resolve, 100));

      expect(
        server.sendToClient(SOCKET, {
          type: "tokio:studio",
          data: { view: null, other: null },
        }),
      ).toBe(false);
    });

    it("draws the view with waiting elements shown, once its media loaded", async () => {
      const { document } = dom.window;
      type Preview = { TokioPreview: (view: StudioView) => Promise<number> };
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the page's global
      const page = dom.window as unknown as Preview;

      const drawn = page.TokioPreview(
        view(
          element("t", TEXT),
          element("w", TEXT, { when: "event" }),
          element("v", {
            kind: "media",
            ...PICTURE,
            ...MEDIA,
            src: "/alerts/media/a.webm",
            video: true,
          }),
          element("g", { kind: "gift", ...PICTURE, src: "https://x/g.png" }),
        ),
      );
      const media = (id: string, tag: string) =>
        document.querySelector(`[data-element="${id}"] ${tag}`)!;
      media("v", "video").dispatchEvent(new dom.window.Event("loadeddata"));
      media("g", "img").dispatchEvent(new dom.window.Event("error"));

      // The gift's picture failed
      await expect(drawn).resolves.toBe(1);
      expect(document.getElementById("stage")!.className).toContain(
        "studio-preview",
      );
      const waits = document.querySelector('[data-element="w"] .studio-body')!;
      expect(waits.classList.contains("studio-hidden")).toBe(false);
    });
  });
});
