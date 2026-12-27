import { type DOMWindow, JSDOM, VirtualConsole } from "jsdom";
import { afterEach, describe, expect, it, vi } from "vitest";
import PAGE from "./page.js?raw";

// A worker that ends a timer when the test says
class FakeWorker {
  static made: FakeWorker[] = [];
  onmessage?: (event: { data: number }) => void;
  asked: [turn: number, ms: number][] = [];
  constructor() {
    FakeWorker.made.push(this);
  }
  postMessage(timer: [number, number]) {
    this.asked.push(timer);
  }
  // Its newest timer ends
  ring() {
    this.onmessage?.({ data: this.asked.at(-1)![0] });
  }
}

// The socket a page opens
class FakeSocket {
  static made: FakeSocket[] = [];
  static readonly OPEN = 1;
  readyState = 1;
  send = vi.fn();
  onmessage?: (event: { data: string }) => void;
  onclose?: () => void;
  constructor(readonly url: string) {
    FakeSocket.made.push(this);
  }
  sends(type: string, data?: unknown) {
    this.onmessage?.({ data: JSON.stringify({ type, data }) });
  }
}

let close = () => {};
// A page with the shared script. jsdom can't load again: it says so.
function open(setup: (window: DOMWindow) => void = () => {}) {
  const reloads = vi.fn();
  const virtualConsole = new VirtualConsole();
  virtualConsole.on("jsdomError", reloads);
  FakeWorker.made = [];
  FakeSocket.made = [];
  const { window } = new JSDOM(`<script>${PAGE}</script>`, {
    url: "http://tokio-app.local:37891/timer/",
    runScripts: "dangerously",
    virtualConsole,
    beforeParse(window) {
      Object.assign(window, { WebSocket: FakeSocket });
      setup(window);
    },
  });
  close = () => window.close();
  return { window, reloads };
}

afterEach(() => {
  close();
  vi.useRealTimers();
});

describe("a served page's timers", () => {
  // A page the browser counts as hidden: its own timers don't end
  const held = (window: DOMWindow) => {
    const cleared = vi.fn();
    Object.assign(window, {
      Worker: FakeWorker,
      setTimeout: () => 1,
      clearTimeout: cleared,
    });
    window.URL.createObjectURL = () => "blob:timers";
  };

  it("end on a worker's clock while the page's own are held back", () => {
    const { window } = open(held);
    const run = vi.fn();
    window.setTimeout(run, 5000, "a", "b");
    const [worker] = FakeWorker.made;
    expect(worker.asked).toEqual([[1, 5000]]);

    worker.ring();
    expect(run.mock.calls).toEqual([["a", "b"]]);
    // Once, whichever clock ends it first
    worker.ring();
    expect(run).toHaveBeenCalledOnce();
  });

  it("repeat an interval until it's cleared", () => {
    const { window } = open(held);
    const run = vi.fn();
    const timer = window.setInterval(run, 250);
    const [worker] = FakeWorker.made;
    worker.ring();
    worker.ring();
    expect(run).toHaveBeenCalledTimes(2);
    expect(worker.asked.map(([, ms]) => ms)).toEqual([250, 250, 250]);

    window.clearInterval(timer);
    worker.ring();
    expect(run).toHaveBeenCalledTimes(2);
    // As the browser's own, it takes none
    expect(() => window.clearTimeout(undefined)).not.toThrow();
  });

  it("end on the page's own clock when it's first", async () => {
    const { window } = open((window) => {
      Object.assign(window, { Worker: FakeWorker });
      window.URL.createObjectURL = () => "blob:timers";
    });
    const run = vi.fn();
    window.setTimeout(run, 1);
    await vi.waitFor(() => expect(run).toHaveBeenCalledOnce());
    FakeWorker.made[0].ring();
    expect(run).toHaveBeenCalledOnce();
  });

  it("are the page's own where there's no worker", async () => {
    const { window } = open();
    const run = vi.fn();
    window.setTimeout(run, 1);
    await vi.waitFor(() => expect(run).toHaveBeenCalledOnce());
  });
});

describe("a served page's socket", () => {
  it("opens as the overlay, passes its messages on, and opens again once closed", () => {
    vi.useFakeTimers();
    const { window } = open((window) => {
      Object.assign(window, {
        setTimeout: (
          run: (...args: unknown[]) => void,
          ms: number,
          ...args: unknown[]
        ) => setTimeout(() => run(...args), ms),
      });
    });
    const got = vi.fn();
    window.TokioPage.connect("studio:a b", got);
    const [socket] = FakeSocket.made;
    const url = new URL(socket.url);
    expect(url.host).toBe("tokio-app.local:37891");
    expect(url.searchParams.get("id")).toBe("studio:a b");

    socket.sends("tokio:studio", { view: null });
    expect(got.mock.calls).toEqual([["tokio:studio", { view: null }]]);

    socket.onclose?.();
    vi.advanceTimersByTime(1999);
    expect(FakeSocket.made).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(FakeSocket.made).toHaveLength(2);
    expect(FakeSocket.made[1].url).toBe(socket.url);
  });

  it("tells main what the page says, only while connected", () => {
    const { window } = open();
    window.TokioPage.send("tokio:studio:turn", { taken: true });
    window.TokioPage.connect("studio:a", vi.fn());
    const [socket] = FakeSocket.made;
    window.TokioPage.send("tokio:studio:turn", { taken: true });
    socket.readyState = 3;
    window.TokioPage.send("tokio:studio:turn", { taken: false });

    expect(socket.send.mock.calls).toEqual([
      ['{"type":"tokio:studio:turn","data":{"taken":true}}'],
    ]);
  });

  it("loads the new page after an update, at most once a minute", () => {
    const { window, reloads } = open();
    const got = vi.fn();
    window.TokioPage.connect("timer", got);
    const [socket] = FakeSocket.made;

    socket.sends("tokio:reload");
    expect(reloads).toHaveBeenCalledOnce();
    // The old one came again: it doesn't go round and round
    socket.sends("tokio:reload");
    expect(reloads).toHaveBeenCalledOnce();
    // A page embedded in it, or around it, keeps its own time
    const key = `tokio:reloaded:${window.location.pathname}`;
    window.sessionStorage.setItem(
      "tokio:reloaded:/alerts/a/",
      String(Date.now()),
    );
    window.sessionStorage.setItem(key, String(Date.now() - 60_000));
    socket.sends("tokio:reload");
    expect(reloads).toHaveBeenCalledTimes(2);
    expect(got).not.toHaveBeenCalled();
  });
});
