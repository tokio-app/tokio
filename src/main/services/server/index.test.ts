import { TimerSettingsSchema } from "@/common/schemas";
import { TOKIO_EVENTS, TokioEventMap } from "@/common/types";
import { alertSoundPath, TIMER_PATH } from "@/common/util";
import { settle } from "@/helper/quit";
import Logger from "@/logger";
import { type DOMWindow, JSDOM } from "jsdom";
import { EventEmitter } from "node:events";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createConnection } from "node:net";
import { NetworkInterfaceInfo, networkInterfaces, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WebSocket } from "ws";
import { ConnectorService } from "../connector";
import { ConnectorProvider } from "../connector/common";
import { MusicService } from "../music";
import { ServerService } from "./index";

vi.mock("node:os", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:os")>();
  return { ...actual, networkInterfaces: vi.fn(actual.networkInterfaces) };
});

// The real music service drives BrowserWindows.
const musicEvents = vi.hoisted(
  () => new Map<string, (data: unknown) => void>(),
);
// The songs its queue holds, as overlays get them
const musicSongs = vi.hoisted((): { current: unknown[] } => ({ current: [] }));
vi.mock("../music", () => ({
  MusicService: class {
    on(event: string, listener: (data: unknown) => void) {
      musicEvents.set(event, listener);
    }
    songs() {
      return musicSongs.current;
    }
  },
}));

class FakeConnector extends ConnectorProvider {
  private _events = new EventEmitter();
  setKey() {}
  on<T extends TOKIO_EVENTS>(
    event: T,
    listener: (d: TokioEventMap[T]) => void,
  ) {
    this._events.on(event, listener);
  }
  off<T extends TOKIO_EVENTS>(
    event: T,
    listener: (d: TokioEventMap[T]) => void,
  ) {
    this._events.off(event, listener);
  }
  emit<T extends TOKIO_EVENTS>(event: T, data: TokioEventMap[T]) {
    this._events.emit(event, data);
  }
  async connect() {
    return { success: true };
  }
  async disconnect() {}
  isConnected() {
    return true;
  }
  async fetchGifts() {
    return { success: true, data: [] };
  }
}

const follow = {
  user: { username: "Viewer", handle: "viewer", profilePictures: [] },
};

const hasIPv6Loopback = Object.values(networkInterfaces())
  .flat()
  .some((iface) => iface?.address === "::1");

// An address of this PC another computer could reach, if it has one
const lanAddress = Object.values(networkInterfaces())
  .flat()
  .find((iface) => iface?.family === "IPv4" && !iface.internal)?.address;

const iface = (
  address: string,
  family: "IPv4" | "IPv6" = "IPv4",
): NetworkInterfaceInfo => {
  const info = {
    address,
    internal: address === "127.0.0.1" || address === "::1",
    netmask: "255.255.255.0",
    mac: "00:00:00:00:00:00",
    cidr: null,
  };
  return family === "IPv4"
    ? { ...info, family }
    : { ...info, family, scopeid: 0 };
};

describe("ServerService", () => {
  let server: ServerService;
  let dir: string;
  const clients: WebSocket[] = [];

  const url = (path: string) => `http://127.0.0.1:${server.getPort()}${path}`;

  const connect = async (id: string) => {
    const client = new WebSocket(
      `ws://127.0.0.1:${server.getPort()}/?id=${id}`,
    );
    clients.push(client);
    await new Promise((resolve, reject) => {
      client.once("open", resolve);
      client.once("error", reject);
    });
    return client;
  };

  const nextMessage = (client: WebSocket) =>
    new Promise<unknown>((resolve) =>
      // The server only sends text, which ws hands over as one Buffer.
      client.once("message", (raw) =>
        resolve(Buffer.isBuffer(raw) ? JSON.parse(raw.toString()) : raw),
      ),
    );

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "tokio-test-"));
    server = new ServerService(0);
  });

  afterEach(async () => {
    clients.splice(0).forEach((c) => c.terminate());
    server.stop();
    await rm(dir, { recursive: true, force: true });
  });

  it("hears only Overlay Studio's pages", async () => {
    await server.start();
    expect(server.running).toBe(true);
    const heard = vi.fn();
    server.onStudioMessage(heard);

    const [studio, timer] = [await connect("studio:a"), await connect("timer")];
    timer.send("hi");
    studio.send("a");
    studio.send("b");
    await vi.waitFor(() => expect(heard).toHaveBeenCalledTimes(2));
    expect(heard.mock.calls).toEqual([
      ["studio:a", "a"],
      ["studio:a", "b"],
    ]);

    server.stop();
    expect(server.running).toBe(false);
  });

  it("starts once and stops", async () => {
    expect((await server.start()).success).toBe(true);
    expect(server.getPort()).toBeGreaterThan(0);
    expect(await server.start()).toEqual({
      success: false,
      message: "Server already running.",
    });
    // Turning it on while it runs keeps it running.
    expect(await server.toggleServer(true)).toBe(true);
    expect((await fetch(`http://127.0.0.1:${server.getPort()}/`)).status).toBe(
      404,
    );

    expect(await server.toggleServer(false)).toBe(true);
    expect(await server.toggleServer(true)).toBe(true);
  });

  it.skipIf(!hasIPv6Loopback)("accepts IPv6 connections too", async () => {
    await server.start();

    const res = await fetch(`http://[::1]:${server.getPort()}/`);

    expect(res.status).toBe(404);
  });

  it("listens on every interface, for streaming apps on another computer", async () => {
    await server.start();

    const address = server["_server"]!.address();

    expect(address).toMatchObject({
      address: expect.stringMatching(/^(::|0\.0\.0\.0)$/),
    });
  });

  it.skipIf(!lanAddress)(
    "accepts connections to its network address",
    async () => {
      await server.start();

      const res = await fetch(`http://${lanAddress}:${server.getPort()}/`);

      expect(res.status).toBe(404);
    },
  );

  it("lists this PC's network addresses, leaving out virtual adapters", () => {
    vi.mocked(networkInterfaces).mockReturnValueOnce({
      "vEthernet (WSL)": [iface("172.20.0.1")],
      lo: [iface("127.0.0.1"), iface("::1", "IPv6")],
      "Wi-Fi": [
        iface("fe80::1", "IPv6"),
        iface("192.168.1.10"),
        iface("169.254.3.4"),
      ],
      docker0: [iface("172.17.0.1")],
      "VMware Network Adapter VMnet8": [iface("192.168.174.1")],
      Ethernet: [iface("10.0.0.5")],
    });

    expect(server.networkAddresses()).toEqual(["192.168.1.10", "10.0.0.5"]);
  });

  it("lists virtual adapters' addresses when there's no other, as with a Hyper-V switch", () => {
    vi.mocked(networkInterfaces).mockReturnValueOnce({
      lo: [iface("127.0.0.1")],
      "vEthernet (External)": [iface("192.168.1.20")],
      "vEthernet (WSL)": [iface("172.20.0.1")],
    });

    expect(server.networkAddresses()).toEqual(["192.168.1.20", "172.20.0.1"]);
  });

  it("sends nothing while stopped", () => {
    expect(server.sendToClient("a", "ping")).toBe(false);
  });

  it("fails to start on a port in use", async () => {
    await server.start();
    const other = new ServerService(server.getPort());

    const res = await other.start();
    other.stop();

    expect(res.success).toBe(false);
  });

  it("keeps running, stoppable and restartable, after an error once listening", async () => {
    await server.start();
    const http = server["_server"]!;

    http.emit("error", Object.assign(new Error("accept"), { code: "EMFILE" }));
    server.stop();

    expect(http.listening).toBe(false);
    expect((await server.start()).success).toBe(true);
  });

  it("ends a keep-alive connection busy as it stops", async () => {
    await server.start();
    const socket = createConnection(server.getPort(), "127.0.0.1");
    // A reply, or the end of the connection
    const outcome = new Promise((resolve) => {
      socket.once("data", (data) => resolve(String(data).split("\r\n")[0]));
      socket.once("close", () => resolve("closed"));
      // The server resets it
      socket.once("error", () => {});
    });
    await new Promise((resolve) => socket.once("connect", resolve));
    // Busy with a request whose headers haven't all come
    socket.write(`GET /${TIMER_PATH}/ HTTP/1.1\r\nHost: 127.0.0.1\r\n`);
    await new Promise((resolve) => setTimeout(resolve, 50));

    server.stop();
    socket.write("\r\n");

    expect(await outcome).toBe("closed");
  });

  describe("overlays", () => {
    beforeEach(async () => {
      const overlay = join(dir, "clock");
      await mkdir(overlay);
      await writeFile(join(overlay, "index.html"), "<h1>clock</h1>");
      server.mount("clock", overlay);
      await server.start();
    });

    it("serves an overlay's files under its id", async () => {
      const res = await fetch(url("/clock/"));

      expect(res.status).toBe(200);
      expect(await res.text()).toBe("<h1>clock</h1>");
    });

    it("redirects to the trailing slash so relative paths work", async () => {
      const res = await fetch(url("/clock"), { redirect: "manual" });

      expect(res.status).toBe(301);
      expect(res.headers.get("location")).toBe("/clock/");
    });

    it("stops serving an unmounted overlay", async () => {
      server.unmount("clock");

      expect((await fetch(url("/clock/"))).status).toBe(404);
    });
  });

  it("skips an overlay id Express can't mount, serving the others", async () => {
    const warn = vi.spyOn(Logger, "warn");
    const overlay = join(dir, "clock");
    await mkdir(overlay);
    await writeFile(join(overlay, "index.html"), "<h1>clock</h1>");

    server.mount("gift-jar - Copy (2)", overlay);
    server.mount("clock", overlay);

    expect((await server.start()).success).toBe(true);
    expect((await fetch(url("/clock/"))).status).toBe(200);
    expect(warn).toHaveBeenCalledWith(
      expect.stringMatching(
        /^<Server> Unable to serve gift-jar - Copy \(2\) -- /,
      ),
      undefined,
    );
    expect(() => server.unmount("clock")).not.toThrow();
  });

  describe("camera streams", () => {
    const stream = (key: string, query = "device=&label=&quality=720p") => {
      const client = new WebSocket(
        `ws://127.0.0.1:${server.getPort()}/studio/camera/${key}?${query}`,
      );
      clients.push(client);
      return client;
    };
    const closed = (client: WebSocket) =>
      new Promise<number>((resolve) => client.once("close", resolve));
    const config = {
      codec: "avc1.42e01f",
      width: 1280,
      height: 720,
      description: new Uint8Array([1, 0x42, 0xe0, 0x1f, 0xff, 0xe1, 0, 0]),
      colors: null,
    };

    // The first `count` messages' text and top-level boxes' types, or what
    // came before the stream closed
    const readBoxes = (client: WebSocket, count: number) =>
      new Promise<string[]>((resolve) => {
        const got: string[] = [];
        const done = () => {
          client.off("message", onMessage);
          resolve(got);
        };
        const onMessage = (data: Buffer, binary: boolean) => {
          if (!binary) got.push(`text ${String(data)}`);
          else {
            for (let at = 0; at < data.length; at += data.readUInt32BE(at)) {
              got.push(data.toString("latin1", at + 4, at + 8));
            }
          }
          if (got.length >= count) done();
        };
        client.on("message", onMessage);
        client.once("close", done);
      });

    beforeEach(async () => {
      await server.start();
    });

    it("refuses a wrong key", async () => {
      for (const key of ["wrong", server.cameraKey.toUpperCase()]) {
        expect(await closed(stream(key))).toBe(1008);
      }
      expect(server.cameras.captures()).toEqual([]);
    });

    it("refuses a bad query", async () => {
      for (const query of [
        "device=&label=&quality=4k",
        "device=&quality=720p",
        `device=${"a".repeat(257)}&label=&quality=720p`,
      ]) {
        expect(await closed(stream(server.cameraKey, query))).toBe(1008);
      }
      expect(server.cameras.captures()).toEqual([]);
    });

    it("streams a camera's type, then its video as fragmented MP4 from its first keyframe", async () => {
      const client = stream(
        server.cameraKey,
        "device=abc&label=HD+Webcam&quality=1080p",
      );
      const boxes = readBoxes(client, 5);
      await vi.waitFor(() => expect(server.cameras.captures()).toHaveLength(1));
      const [capture] = server.cameras.captures();
      expect(capture).toMatchObject({
        device: "abc",
        label: "HD Webcam",
        quality: "1080p",
      });

      server.cameras.frame({
        id: capture.id,
        key: true,
        timestamp: 0,
        frame: Buffer.from([0, 0, 0, 1, 0x65]),
        config,
      });

      expect(await boxes).toEqual([
        'text video/mp4; codecs="avc1.42e01f"',
        "ftyp",
        "moov",
        "moof",
        "mdat",
      ]);
    });

    it("ends the streams when it stops", async () => {
      const client = stream(server.cameraKey);
      await vi.waitFor(() => expect(server.cameras.captures()).toHaveLength(1));

      server.stop();

      await closed(client);
      expect(server.cameras.captures()).toEqual([]);
    });

    it("renews the key on each start", async () => {
      const before = server.cameraKey;

      server.stop();
      await server.start();

      expect(server.cameraKey).not.toBe(before);
      expect(await closed(stream(before))).toBe(1008);
    });

    it("tells the listeners when a page opens a camera, never as an overlay", async () => {
      const listener = vi.fn();
      server.cameras.onChange(() => listener(server.cameras.captures()));
      const connected = vi.fn();
      server.onConnect(connected);

      stream(server.cameraKey);

      await vi.waitFor(() =>
        expect(listener).toHaveBeenCalledWith([
          expect.objectContaining({ device: "", label: "", quality: "720p" }),
        ]),
      );
      expect(connected).not.toHaveBeenCalled();
    });

    it("asks for a keyframe when a page joins a camera already streaming", async () => {
      const listener = vi.fn();
      server.cameras.onKeyframe(listener);
      const first = stream(server.cameraKey);
      const started = readBoxes(first, 5);
      await vi.waitFor(() => expect(server.cameras.captures()).toHaveLength(1));
      const [capture] = server.cameras.captures();
      server.cameras.frame({
        id: capture.id,
        key: true,
        timestamp: 0,
        frame: Buffer.from([0, 0, 0, 1, 0x65]),
        config,
      });
      await started;
      expect(listener).not.toHaveBeenCalled();

      stream(server.cameraKey);

      await vi.waitFor(() => expect(listener).toHaveBeenCalledWith(capture.id));
    });
  });

  describe("alert overlays", () => {
    beforeEach(async () => {
      const media = join(dir, "media");
      await mkdir(media);
      await writeFile(join(media, "a.webm"), "0123456789");
      server.mount("alerts/media", media);
      const sounds = join(dir, "sounds");
      await mkdir(sounds);
      await writeFile(join(sounds, "boom.mp3"), "abcdefghij");
      server.mount("alerts/sounds", sounds);
      await server.start();
    });

    it("serves the alert page at any alert's id", async () => {
      for (const path of ["/alerts/abc/", "/alerts/abc"]) {
        const res = await fetch(url(path));

        expect(res.status).toBe(200);
        expect(res.headers.get("content-type")).toMatch(/^text\/html/);
        expect(await res.text()).toContain("tokio:alert:media");
      }
    });

    it("leaves the stack out of the error page for a bad URL", async () => {
      const res = await fetch(url("/alerts/%E0"));

      expect(res.status).toBe(400);
      expect(await res.text()).not.toContain("node_modules");
    });

    it("serves the alerts' media in parts, as videos ask", async () => {
      const res = await fetch(url("/alerts/media/a.webm"), {
        headers: { Range: "bytes=2-4" },
      });

      expect(res.status).toBe(206);
      expect(await res.text()).toBe("234");
    });

    it("serves the sounds Overlay Studio plays in parts, so cuts can seek", async () => {
      const res = await fetch(url(alertSoundPath("boom.mp3")), {
        headers: { Range: "bytes=2-4" },
      });

      expect(res.status).toBe(206);
      expect(await res.text()).toBe("cde");
    });

    // Alert abc's page
    async function open(setup?: (window: DOMWindow) => void, query = "") {
      const page = url(`/alerts/abc/${query}`);
      return new JSDOM(await (await fetch(page)).text(), {
        url: page,
        runScripts: "dangerously",
        beforeParse(window) {
          // jsdom doesn't play media.
          window.HTMLMediaElement.prototype.play = () => Promise.resolve();
          setup?.(window);
        },
      });
    }
    // Its socket connects with the alert's id from its URL. Past waitFor's 1 s
    // on CI's Macs.
    const connected = () =>
      vi.waitFor(() => expect(server.sendToClient("abc", {})).toBe(true), {
        timeout: 10_000,
      });
    const show = (file: string, kind: string, patch: object = {}) =>
      server.sendToClient("abc", {
        type: "tokio:alert:media",
        data: {
          src: `/alerts/media/${file}`,
          kind,
          duration: 60,
          volume: 50,
          start: 0,
          end: null,
          ...patch,
        },
      });
    // jsdom doesn't play: the video plays from `time` on.
    const play = (dom: JSDOM, video: HTMLVideoElement, time: () => number) => {
      Object.defineProperty(video, "currentTime", { get: time });
      Object.defineProperty(video, "paused", { value: false });
      video.dispatchEvent(new dom.window.Event("playing"));
    };
    const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

    it("shows a Test's media from the Studio page it's embedded in, and from nothing else", async () => {
      // A Studio page holding alert abc's page, as on stream
      const parent = new JSDOM('<iframe src="/alerts/abc/"></iframe>', {
        url: url("/studio/s1/"),
        runScripts: "dangerously",
        resources: "usable",
      });
      const media = {
        src: "/alerts/media/a.png",
        kind: "image",
        duration: 60,
        volume: 50,
        start: 0,
        end: null,
      };
      try {
        await connected();
        const frame = parent.window.document.querySelector("iframe")!;
        const inner = frame.contentWindow!;
        const shown = () =>
          [...frame.contentDocument!.querySelectorAll("img, video")].map((el) =>
            el.getAttribute("src"),
          );
        const origin = new URL(url("/")).origin;
        const post = (source: Window | null, from = origin) =>
          inner.dispatchEvent(
            new inner.MessageEvent("message", {
              data: { type: "tokio:alert:media", data: media },
              origin: from,
              source,
            }),
          );

        // Another page, another site, or the alert's page itself
        post(inner);
        post(parent.window, "http://elsewhere.example");
        post(null);
        await wait(50);
        expect(shown()).toEqual([]);

        post(parent.window);
        await vi.waitFor(() =>
          expect(shown()).toEqual(["/alerts/media/a.png?n=1"]),
        );
      } finally {
        parent.window.close();
      }
    });

    it("draws its playing video into a canvas, so a page the browser hides keeps its picture", async () => {
      const drawn: unknown[] = [];
      // jsdom has no canvas: one that keeps what's drawn on it
      const dom = await open((window) => {
        Object.assign(window, { CanvasRenderingContext2D: class {} });
        Object.defineProperty(
          window.HTMLCanvasElement.prototype,
          "getContext",
          {
            value: () => ({ drawImage: (image: unknown) => drawn.push(image) }),
          },
        );
      });
      const { window } = dom;
      try {
        await connected();
        show("a.webm", "video");
        const video = await vi.waitFor(() => {
          const found = window.document.querySelector("video");
          expect(found).not.toBeNull();
          return found!;
        });
        // Nothing to draw before its first frame
        video.dispatchEvent(new window.Event("timeupdate"));
        expect(drawn).toEqual([]);

        Object.defineProperty(video, "readyState", { value: 2 });
        video.dispatchEvent(new window.Event("loadeddata"));
        video.dispatchEvent(new window.Event("timeupdate"));
        expect(drawn).toEqual([video]);
      } finally {
        window.close();
      }
    });

    it("ignores a message when it's the alert's own overlay, not embedded", async () => {
      const dom = await open();
      const { window } = dom;
      try {
        await connected();
        window.dispatchEvent(
          new window.MessageEvent("message", {
            data: {
              type: "tokio:alert:media",
              data: {
                src: "/alerts/media/a.png",
                kind: "image",
                duration: 60,
                volume: 50,
                start: 0,
                end: null,
              },
            },
            origin: window.location.origin,
            source: window,
          }),
        );
        await wait(50);
        expect(window.document.querySelector("img, video")).toBeNull();
      } finally {
        window.close();
      }
    });

    it("shows the media sent to its alert, one at a time, until cleared", async () => {
      const dom = await open();
      const { document } = dom.window;
      const shown = () =>
        [...document.querySelectorAll("img, video")].map((el) => el.src);

      try {
        await connected();

        show("a.png", "image");
        await vi.waitFor(() =>
          expect(shown()).toEqual([url("/alerts/media/a.png?n=1")]),
        );

        server.sendToClient("abc", { type: TOKIO_EVENTS.FOLLOW, data: follow });
        show("a.webm", "video");
        await vi.waitFor(() =>
          expect(shown()).toEqual([url("/alerts/media/a.webm")]),
        );
        expect(document.querySelector("video").volume).toBe(0.5);

        server.sendToClient("abc", { type: "tokio:alert:clear" });
        await vi.waitFor(() => expect(shown()).toEqual([]));
      } finally {
        dom.window.close();
      }
    });

    it("asks for an image as another file each time, so a GIF starts over, with no copy cached", async () => {
      const dom = await open();
      const src = () => dom.window.document.querySelector("img")?.src;
      try {
        await connected();
        for (const time of [1, 2]) {
          show("a.gif", "image");
          await vi.waitFor(() =>
            expect(src()).toBe(url(`/alerts/media/a.gif?n=${time}`)),
          );
        }
      } finally {
        dom.window.close();
      }

      const cached = async (path: string) =>
        (await fetch(url(path))).headers.get("cache-control");
      expect(await cached("/alerts/media/a.webm?n=1")).toBe("no-store");
      expect(await cached("/alerts/media/a.webm")).not.toBe("no-store");
    });

    it("plays a video the browser cut short to save power again, with its sound", async () => {
      const dom = await open();
      const { document, DOMException, HTMLMediaElement } = dom.window;
      const refused = (name: string) =>
        Promise.reject(new DOMException("", name));
      const plays = vi
        .spyOn(HTMLMediaElement.prototype, "play")
        .mockImplementationOnce(() => refused("AbortError"))
        .mockImplementationOnce(() => refused("NotAllowedError"))
        .mockImplementationOnce(() => refused("AbortError"))
        .mockResolvedValue(undefined);
      try {
        await connected();
        show("a.webm", "video");
        await vi.waitFor(() => expect(plays).toHaveBeenCalledTimes(4));
        // Muted only where the browser refuses sound
        expect(document.querySelector("video")!.muted).toBe(true);
      } finally {
        dom.window.close();
      }
    });

    it("plays a video muted in a Studio view that plays no sound", async () => {
      for (const [query, muted] of [
        ["", false],
        ["?muted", true],
      ] as const) {
        const dom = await open(undefined, query);
        const video = () => dom.window.document.querySelector("video");
        try {
          await connected();
          show("a.webm", "video");
          await vi.waitFor(() => expect(video()?.muted).toBe(muted));
        } finally {
          dom.window.close();
        }
      }
    });

    it("hides a video that stands still, as when Tokio closes while it plays", async () => {
      const dom = await open((window) => {
        // Its timers, 100 times as fast
        const { setTimeout } = window;
        Object.assign(window, {
          setTimeout: (run: () => void, ms: number) =>
            setTimeout(run, ms / 100),
        });
      });
      const { document } = dom.window;
      const video = () => document.querySelector("video");
      try {
        await connected();
        show("a.webm", "video");
        await vi.waitFor(() => expect(video()).not.toBeNull());
        // Its clock, until it stands still
        let still: number | null = null;
        play(dom, video(), () => still ?? performance.now() / 1000);

        await wait(200);
        expect(video()).not.toBeNull();
        still = 5;
        await vi.waitFor(() => expect(video()).toBeNull());
      } finally {
        dom.window.close();
      }
    });

    it("tells a page open since before an update to load the new one", async () => {
      const got = async (query: string) => {
        const messages: unknown[] = [];
        const socket = new WebSocket(
          `${url("/").replace("http", "ws")}?id=abc${query}`,
        );
        socket.on("message", (data: Buffer) =>
          messages.push(JSON.parse(data.toString())),
        );
        await new Promise((done) => socket.once("open", done));
        await wait(50);
        socket.close();
        return messages;
      };
      const html = await (await fetch(url("/alerts/abc/"))).text();
      const version = html.match(/page: "(\w+)"/)![1];

      expect(await got("&page=0123456789abcdef")).toEqual([
        { type: "tokio:reload" },
      ]);
      expect(await got(`&page=${version}`)).toEqual([]);
      // Another overlay, which has no version of Tokio's
      expect(await got("")).toEqual([]);
    });

    it("drops a removed video's source, so the browser lets it go", async () => {
      const dom = await open();
      const { document, HTMLMediaElement } = dom.window;
      const pause = vi
        .spyOn(HTMLMediaElement.prototype, "pause")
        .mockImplementation(() => {});
      const load = vi
        .spyOn(HTMLMediaElement.prototype, "load")
        .mockImplementation(() => {});

      try {
        await connected();
        show("a.webm", "video");
        await vi.waitFor(() =>
          expect(document.querySelector("video")).not.toBeNull(),
        );
        const replaced = document.querySelector("video");
        show("a.png", "image");
        await vi.waitFor(() =>
          expect(document.querySelector("img")).not.toBeNull(),
        );

        expect(replaced.hasAttribute("src")).toBe(false);
        expect(pause.mock.contexts).toEqual([replaced]);
        expect(load.mock.contexts).toEqual([replaced]);

        show("a.webm", "video");
        await vi.waitFor(() =>
          expect(document.querySelector("video")).not.toBeNull(),
        );
        const cleared = document.querySelector("video");
        server.sendToClient("abc", { type: "tokio:alert:clear" });
        await vi.waitFor(() => expect(cleared.hasAttribute("src")).toBe(false));
        expect(load.mock.contexts).toEqual([replaced, cleared]);
      } finally {
        dom.window.close();
      }
    });

    it("hides an image once its duration is over", async () => {
      const dom = await open();
      const { document } = dom.window;
      const image = () => document.querySelector("img");

      try {
        await connected();
        show("a.png", "image", { duration: 0.2 });
        await vi.waitFor(() => expect(image()).not.toBeNull());

        await wait(300);
        expect(image()).toBeNull();
      } finally {
        dom.window.close();
      }
    });

    it("plays a video's cut, and hides it at the cut's end", async () => {
      const dom = await open();
      const { document } = dom.window;
      const video = () => document.querySelector("video");

      try {
        await connected();
        show("a.webm", "video", { start: 2, end: 2.05 });

        // The browser seeks to the cut's start.
        await vi.waitFor(() =>
          expect(video()?.src).toBe(url("/alerts/media/a.webm#t=2")),
        );
        let time = 2;
        play(dom, video(), () => time);

        // Its clock lags behind the timer, so it plays on.
        await wait(150);
        expect(video()).not.toBeNull();
        time = 2.05;
        await vi.waitFor(() => expect(video()).toBeNull());
      } finally {
        dom.window.close();
      }
    });

    // It loads and starts after its turn, which could end it early.
    it("times a playing video's duration by its own clock", async () => {
      const dom = await open();
      const { document } = dom.window;
      const video = () => document.querySelector("video");

      try {
        await connected();
        show("a.webm", "video", { duration: 0.3 });
        await vi.waitFor(() => expect(video()).not.toBeNull());
        let time = 0;
        play(dom, video(), () => time);

        await wait(450);
        expect(video()).not.toBeNull();
        time = 0.3;
        await vi.waitFor(() => expect(video()).toBeNull());
      } finally {
        dom.window.close();
      }
    });

    it("doesn't play a video again once the next one replaced it", async () => {
      const dom = await open();
      let abort!: (error: Error) => void;
      const start = vi
        .spyOn(dom.window.HTMLMediaElement.prototype, "play")
        .mockImplementationOnce(
          () => new Promise((_, reject) => (abort = reject)),
        )
        .mockResolvedValue(undefined);

      try {
        await connected();
        show("a.webm", "video");
        await vi.waitFor(() => expect(start).toHaveBeenCalledOnce());
        const [first] = start.mock.contexts;
        show("b.webm", "video");
        await vi.waitFor(() => expect(start).toHaveBeenCalledTimes(2));

        // The browser rejects a removed video's pending play.
        abort(new dom.window.DOMException("Removed", "AbortError"));
        await wait(20);

        expect(start).toHaveBeenCalledTimes(2);
        expect(first.muted).toBe(false);
      } finally {
        dom.window.close();
      }
    });
  });

  describe("timer overlay", () => {
    const look = TimerSettingsSchema.parse({}).look;
    const timerState = (patch: object = {}, lookPatch: object = {}) => ({
      status: "running",
      remaining: 3_600_000,
      added: 0,
      multiplier: 1,
      language: "en",
      ...patch,
      look: { ...look, ...lookPatch },
    });

    beforeEach(async () => {
      await server.start();
    });

    it("serves the timer page with the font inlined", async () => {
      for (const path of ["/timer/", "/timer"]) {
        const res = await fetch(url(path));

        expect(res.status).toBe(200);
        expect(res.headers.get("content-type")).toMatch(/^text\/html/);
        const html = await res.text();
        expect(html).toContain("tokio:timer");
        expect(html).toContain("url(data:font/woff2;base64,");
        expect(html).not.toContain("__ARCHIVO__");
      }
    });

    it("tells listeners which overlay connected", async () => {
      const connected = vi.fn();
      server.onConnect(connected);

      await connect(TIMER_PATH);

      expect(connected).toHaveBeenCalledExactlyOnceWith(TIMER_PATH);
    });

    describe("page", () => {
      let dom: JSDOM;
      // jsdom has none
      let fonts: EventTarget;
      const el = (id: string) => dom.window.document.getElementById(id)!;
      const send = (data: object) =>
        server.sendToClient(TIMER_PATH, { type: "tokio:timer", data });

      beforeEach(async () => {
        const page = url("/timer/");
        dom = new JSDOM(await (await fetch(page)).text(), {
          url: page,
          runScripts: "dangerously",
          beforeParse: (window) => {
            fonts = new window.EventTarget();
            Object.assign(window.document, { fonts });
          },
        });
        await vi.waitFor(() => expect(send(timerState())).toBe(true));
      });

      afterEach(() => {
        dom.window.close();
      });

      it("fits its source again once its font loads", async () => {
        const width = (value: number) =>
          Object.defineProperty(el("clock"), "scrollWidth", {
            value,
            configurable: true,
          });
        Object.defineProperty(el("stack"), "offsetHeight", { value: 10 });
        width(dom.window.innerWidth * 0.94 * 2);

        fonts.dispatchEvent(new dom.window.Event("loadingdone"));

        expect(
          Number(
            dom.window.document.documentElement.style.getPropertyValue("--fit"),
          ),
        ).toBeCloseTo(0.5);
      });

      it("counts down from the time sent", async () => {
        send(timerState({ remaining: 5000 }));
        await vi.waitFor(() =>
          expect(el("clock").textContent).toBe("00:00:05"),
        );

        await vi.waitFor(
          () => expect(el("clock").textContent).toBe("00:00:04"),
          { timeout: 2000 },
        );
      });

      it("holds the time when it isn't running", async () => {
        send(timerState({ status: "paused", remaining: 90_000 }));

        await vi.waitFor(() =>
          expect(el("clock").textContent).toBe("00:01:30"),
        );
      });

      it("shows the title only when it isn't blank", async () => {
        send(timerState({}, { title: "  " }));
        await vi.waitFor(() => expect(el("clock").textContent).not.toBe(""));
        expect(el("title").hidden).toBe(true);

        send(timerState({}, { title: " Subathon <b>" }));
        await vi.waitFor(() => expect(el("title").hidden).toBe(false));
        expect(el("title").textContent).toBe("Subathon <b>");
        expect(el("title").children).toHaveLength(0);
      });

      it("applies the colors and fonts, without letting a name add styles", async () => {
        send(
          timerState(
            {},
            {
              clock_color: "#112233",
              accent_color: "#44556677",
              clock_font: "Bebas Neue",
              title_font: "x; color: red",
            },
          ),
        );

        const root = dom.window.document.documentElement.style;
        await vi.waitFor(() =>
          expect(root.getPropertyValue("--clock")).toBe("#112233"),
        );
        expect(root.getPropertyValue("--accent")).toBe("#44556677");
        expect(el("clock").style.fontFamily).toMatch(
          /^"Bebas Neue", "Archivo Variable", sans-serif$/,
        );
        expect(el("slot").style.fontFamily).toBe(el("clock").style.fontFamily);
        expect(el("title").style.fontFamily).toContain("x; color: red");
        expect(el("title").style.color).toBe("");
      });

      it("shows the multiplier, then sums a burst of added time in its place", async () => {
        send(timerState({ multiplier: 2 }));
        await vi.waitFor(() => expect(el("slot").textContent).toBe("×2"));

        send(timerState({ multiplier: 2, added: 400 }));
        send(timerState({ multiplier: 2, added: 30_000 }));
        send(timerState({ multiplier: 2, added: 59_600 }));
        await vi.waitFor(() => expect(el("slot").textContent).toBe("+1:30"));
        expect(el("slot").classList.contains("removed")).toBe(false);

        // Back to the multiplier once the label is done
        await vi.waitFor(() => expect(el("slot").textContent).toBe("×2"), {
          timeout: 3000,
        });

        send(timerState({ multiplier: 2, added: -300_000 }));
        await vi.waitFor(() => expect(el("slot").textContent).toBe("−5:00"));
        expect(el("slot").classList.contains("removed")).toBe(true);
      });

      it("shows tenths of a second under 10 s", async () => {
        send(timerState({ added: 1500 }));

        await vi.waitFor(() => expect(el("slot").textContent).toBe("+1.5s"));
      });

      it("writes tenths and the multiplier as Tokio's language does", async () => {
        const patch = { language: "pt-BR", multiplier: 1.5 };
        send(timerState(patch));
        await vi.waitFor(() => expect(el("slot").textContent).toBe("×1,5"));

        send(timerState({ ...patch, added: 1500 }));
        await vi.waitFor(() => expect(el("slot").textContent).toBe("+1,5s"));
      });

      it("shows the triggers one at a time, as text", async () => {
        const triggers = [
          { label: "Follow", value: "+1:00" },
          { label: "<b>Share</b>", value: "+20s" },
        ];
        send(timerState({ triggers }));
        await vi.waitFor(() => expect(el("carousel").hidden).toBe(false));
        expect(el("carousel").textContent).toBe("Follow+1:00");
        expect(el("carousel").querySelector("b")!.textContent).toBe("+1:00");

        // The next push with the same triggers doesn't start the turns over
        send(timerState({ triggers, remaining: 3_500_000 }));
        await vi.waitFor(
          () => expect(el("carousel").textContent).toBe("<b>Share</b>+20s"),
          { timeout: 4000 },
        );

        send(timerState({ triggers: [] }));
        await vi.waitFor(() => expect(el("carousel").hidden).toBe(true));
      });

      it("shows the multiplier again at once when what was added is taken back", async () => {
        send(timerState({ multiplier: 2, added: 60_000 }));
        await vi.waitFor(() => expect(el("slot").textContent).toBe("+1:00"));

        send(timerState({ multiplier: 2, added: -60_000 }));

        // Well before the label's 1.5 s are over
        await vi.waitFor(() => expect(el("slot").textContent).toBe("×2"), {
          timeout: 500,
        });
      });

      it("shows nothing under the clock without a multiplier, or when hidden", async () => {
        send(timerState({ multiplier: 1.5 }, { show_multiplier: false }));
        await vi.waitFor(() => expect(el("clock").textContent).not.toBe(""));
        expect(el("slot").textContent).toBe("");

        send(timerState({ multiplier: 1 }));
        send(timerState({ multiplier: 1, added: 3_600_000 }));
        await vi.waitFor(() => expect(el("slot").textContent).toBe("+1:00:00"));
      });

      it("takes the warning color in the last minutes", async () => {
        send(timerState({ remaining: 61_000 }, { warn_at: 1 }));
        await vi.waitFor(() =>
          expect(el("clock").textContent).toBe("00:01:01"),
        );
        expect(el("clock").classList.contains("warn")).toBe(false);

        send(timerState({ remaining: 59_000 }, { warn_at: 1 }));
        await vi.waitFor(() =>
          expect(el("clock").classList.contains("warn")).toBe(true),
        );

        send(
          timerState({ status: "paused", remaining: 59_000 }, { warn_at: 1 }),
        );
        await vi.waitFor(() =>
          expect(el("clock").classList.contains("warn")).toBe(false),
        );
      });
    });
  });

  describe("websocket", () => {
    let provider: FakeConnector;
    let connector: ConnectorService;

    beforeEach(async () => {
      provider = new FakeConnector();
      connector = new ConnectorService();
      connector.addProvider("Fake", provider, true);
      musicSongs.current = [];
      server.initEvents(connector, new MusicService());
      await server.start();
    });

    // What's sent on connection can come before connect() resolves, so the
    // first message is listened for before the socket opens.
    const firstMessage = (id: string) => {
      const client = new WebSocket(
        `ws://127.0.0.1:${server.getPort()}/?id=${id}`,
      );
      clients.push(client);
      const message = nextMessage(client);
      const open = new Promise((resolve) => client.once("open", resolve));
      return { message, open };
    };

    it("broadcasts live events to every overlay", async () => {
      const a = await connect("a");
      const b = await connect("b");
      const messages = Promise.all([nextMessage(a), nextMessage(b)]);

      provider.emit(TOKIO_EVENTS.FOLLOW, follow);

      expect(await messages).toEqual([
        { type: TOKIO_EVENTS.FOLLOW, data: follow },
        { type: TOKIO_EVENTS.FOLLOW, data: follow },
      ]);
    });

    it("leaves Tokio's own pages out of what every overlay gets", async () => {
      const got = async (query: string) => {
        const messages: unknown[] = [];
        const client = await connect(query);
        client.on("message", (data: Buffer) =>
          messages.push(JSON.parse(data.toString())),
        );
        return messages;
      };
      const html = await (await fetch(url("/timer/"))).text();
      const version = html.match(/page: "(\w+)"/)![1];
      const installed = await got("gift-jar");
      // A Test's, and an installed overlay a Studio page embeds, connect like
      // any other: without a page
      const test = await got("a-test");
      const own = await got(`timer&page=${version}`);
      // Open since before an update
      const old = await got("polls&page=0123456789abcdef");
      const fans = { type: "tokio:fans" as const, data: { fans: [] } };

      provider.emit(TOKIO_EVENTS.FOLLOW, follow);
      musicEvents.get(TOKIO_EVENTS.MUSIC_CHANGE)?.([]);
      server.sendToAll(fans);
      // After the broadcasts, so theirs would have arrived first
      for (const id of ["gift-jar", "a-test", "timer", "polls"]) {
        expect(server.sendToClient(id, "own")).toBe(true);
      }

      const everything = [
        { type: TOKIO_EVENTS.FOLLOW, data: follow },
        { type: TOKIO_EVENTS.MUSIC_CHANGE, data: [] },
        fans,
        "own",
      ];
      await vi.waitFor(() => expect(installed).toEqual(everything));
      await vi.waitFor(() => expect(test).toEqual(everything));
      await vi.waitFor(() => expect(own).toEqual(["own"]));
      await vi.waitFor(() => expect(old.at(-1)).toBe("own"));
      expect(old.slice(0, -1)).not.toContainEqual(everything[0]);
      expect(server.hasClient("timer")).toBe(true);
    });

    it("broadcasts music changes", async () => {
      const client = await connect("a");
      const message = nextMessage(client);
      const songs = [
        { title: "Song", thumbnail: "", playing: true, played: false },
      ];

      musicEvents.get(TOKIO_EVENTS.MUSIC_CHANGE)?.(songs);

      expect(await message).toEqual({
        type: TOKIO_EVENTS.MUSIC_CHANGE,
        data: songs,
      });
    });

    it("sends the music queue to an overlay as it connects", async () => {
      const songs = [
        { title: "Song", thumbnail: "", playing: true, played: false },
      ];
      musicSongs.current = songs;

      const { message } = firstMessage("a");

      expect(await message).toEqual({
        type: TOKIO_EVENTS.MUSIC_CHANGE,
        data: songs,
      });
    });

    it("sends no music queue to an overlay while it's empty", async () => {
      const { message, open } = firstMessage("a");
      await open;

      server.sendToClient("a", "ping");

      expect(await message).toBe("ping");
    });

    it("listens to the music service only for music changes", () => {
      expect([...musicEvents.keys()]).toEqual([TOKIO_EVENTS.MUSIC_CHANGE]);
    });

    it("sends to a single overlay by id", async () => {
      const a = await connect("a");
      const b = await connect("b");
      const onB = vi.fn();
      b.on("message", onB);

      const message = nextMessage(a);
      expect(server.sendToClient("a", { hello: "a" })).toBe(true);

      expect(await message).toEqual({ hello: "a" });
      expect(onB).not.toHaveBeenCalled();
    });

    it("tells whether an overlay is connected with the id", async () => {
      expect(server.hasClient("a")).toBe(false);
      const a = await connect("a");
      expect(server.hasClient("a")).toBe(true);
      expect(server.hasClient("b")).toBe(false);

      a.close();
      await vi.waitFor(() => expect(server.hasClient("a")).toBe(false));
    });

    it("sends to every overlay, whatever its id", async () => {
      const a = await connect("a");
      const b = await connect("b");
      const messages = Promise.all([nextMessage(a), nextMessage(b)]);
      const payload = { type: "tokio:fans" as const, data: { fans: [] } };

      server.sendToAll(payload);

      expect(await messages).toEqual([payload, payload]);
    });

    it("sends to every overlay connected with the same id", async () => {
      const first = await connect("a");
      const second = await connect("a");
      const messages = Promise.all([nextMessage(first), nextMessage(second)]);

      expect(server.sendToClient("a", "ping")).toBe(true);

      expect(await messages).toEqual(["ping", "ping"]);
    });

    it("keeps sending to an overlay when another with its id disconnects", async () => {
      const debug = vi.spyOn(Logger, "debug");
      const first = await connect("a");
      const second = await connect("a");

      first.close();
      await vi.waitFor(() =>
        expect(debug.mock.calls.map(([message]) => message)).toContain(
          "<WebSocket> Client disconnected: a",
        ),
      );
      const message = nextMessage(second);

      expect(server.sendToClient("a", "ping")).toBe(true);
      expect(await message).toBe("ping");
    });

    it("logs no more than 64 characters of a client's id", async () => {
      const debug = vi.spyOn(Logger, "debug");
      const client = await connect("a".repeat(1000));

      client.close();
      await vi.waitFor(() =>
        expect(debug.mock.calls.map(([message]) => message)).toContain(
          `<WebSocket> Client disconnected: ${"a".repeat(64)}`,
        ),
      );
      expect(debug.mock.calls.map(([message]) => message)).toContain(
        `<WebSocket> New client connected: ${"a".repeat(64)}`,
      );
    });

    it("writes nothing to the log for an overlay that comes and goes, while debug is off", async () => {
      const debug = vi.spyOn(Logger, "debug");
      const logFile = join(dir, "server.log");
      server.setLogFile(logFile);

      const client = await connect("a");
      client.close();
      await vi.waitFor(() =>
        expect(debug.mock.calls.map(([message]) => message)).toContain(
          "<WebSocket> Client disconnected: a",
        ),
      );
      // Any line would be written by now
      await settle(1000);

      expect(existsSync(logFile)).toBe(false);
    });

    it("keeps internal events in the app", async () => {
      const client = await connect("a");
      const message = nextMessage(client);

      provider.emit(TOKIO_EVENTS.CONNECTED, undefined);
      provider.emit(TOKIO_EVENTS.FOLLOW, follow);

      expect(await message).toEqual({
        type: TOKIO_EVENTS.FOLLOW,
        data: follow,
      });
      expect(musicEvents.has(TOKIO_EVENTS.MUSIC_PROCCESS_ENDED)).toBe(false);
    });

    it("closes a client that sends too much, without crashing", async () => {
      const warn = vi.spyOn(Logger, "warn");
      const client = await connect("a");
      const closed = new Promise<number>((resolve) =>
        client.once("close", resolve),
      );

      client.send("x".repeat(64 * 1024 + 1));

      expect(await closed).toBe(1009);
      expect(warn).toHaveBeenCalledWith(
        expect.stringMatching(/^<WebSocket> Client a error -- /),
        undefined,
      );
    });

    it("survives a malformed upgrade target and a bad frame", async () => {
      const warn = vi.spyOn(Logger, "warn");
      const socket = createConnection(server.getPort(), "127.0.0.1");
      const upgraded = new Promise((resolve) => socket.once("data", resolve));
      const closed = new Promise((resolve) => socket.once("close", resolve));

      socket.write(
        [
          "GET http://[ HTTP/1.1",
          "Host: 127.0.0.1",
          "Upgrade: websocket",
          "Connection: Upgrade",
          "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==",
          "Sec-WebSocket-Version: 13",
          "",
          "",
        ].join("\r\n"),
      );
      await upgraded;
      // Clients must mask their frames, so ws refuses this one.
      socket.write(Buffer.from([0x81, 0x02, 0x68, 0x69]));
      await closed;

      expect(warn).toHaveBeenCalledWith(
        expect.stringMatching(/^<WebSocket> Client .+ error -- /),
        undefined,
      );
      await expect(connect("a")).resolves.toBeInstanceOf(WebSocket);
    });

    it("closes the overlays' sockets when it stops", async () => {
      const client = await connect("a");
      const closed = new Promise((resolve) => client.once("close", resolve));

      // ws's own close() leaves its clients open
      server.stop();

      await expect(closed).resolves.toBe(1005);
    });

    it("skips an overlay that has over 1 MB still to send", async () => {
      await connect("a");
      const [socket] = server["_wss"]!["_mappedClients"].get("a")!;
      Object.defineProperty(socket, "bufferedAmount", {
        value: 1024 * 1024 + 1,
      });

      expect(server.sendToClient("a", "ping")).toBe(false);
    });

    it("reports a send to an id with no overlay connected", () => {
      expect(server.sendToClient("missing", "ping")).toBe(false);
    });
  });
});
