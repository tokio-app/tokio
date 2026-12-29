import { PREVIEW_HOLD, PREVIEW_PLAY } from "@/common/util";
import { JSDOM } from "jsdom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { withPreviewStyles } from "./preview";

// An overlay that keeps its frames' times, and counts its interval's turns
const OVERLAY = `<!doctype html><html><body><p id="name">Sunny Fox</p><script>
  var times = [], turns = 0;
  requestAnimationFrame(function move(time) {
    times.push(time);
    requestAnimationFrame(move);
  });
  setInterval(function () { turns++; }, 100);
  var messages = [];
  addEventListener("message", function (event) { messages.push(event.data); });
</script></body></html>`;

// An animation as document.getAnimations gives it
const animation = (endTime: number, playState = "running") => {
  const made = {
    playState,
    effect: { getComputedTiming: () => ({ endTime }) },
    pause: vi.fn(() => (made.playState = "paused")),
    play: vi.fn(() => (made.playState = "running")),
  };
  return made;
};

let close = () => {};
/** The overlay's preview, on the test's clock. jsdom lays nothing out. */
async function open(html = OVERLAY) {
  const page = await withPreviewStyles(new Response(html), "/a/index.html");
  const animations: ReturnType<typeof animation>[] = [];
  let inView = (_: { isIntersecting: boolean }[]) => {};
  const dom = new JSDOM(await page.text(), {
    runScripts: "dangerously",
    beforeParse(window) {
      Object.assign(window, {
        setTimeout: (run: () => void, ms: number) => setTimeout(run, ms),
        setInterval: (run: () => void, ms: number) => setInterval(run, ms),
        clearTimeout: (id: number) => clearTimeout(id),
        requestAnimationFrame: (run: (time: number) => void) =>
          setTimeout(() => run(performance.now()), 16),
        cancelAnimationFrame: (id: number) => clearTimeout(id),
        reportError: vi.fn(),
        IntersectionObserver: class {
          constructor(callback: typeof inView) {
            inView = callback;
          }
          observe() {}
        },
      });
      window.performance.now = () => performance.now();
      Object.assign(window.document, { getAnimations: () => animations });
      Object.assign(window.Element.prototype, {
        checkVisibility(this: Element) {
          return !this.closest("[hidden], script, style");
        },
        getBoundingClientRect: () => ({ width: 10, height: 10 }),
      });
    },
  });
  const { window } = dom;
  close = () => window.close();
  return {
    window,
    animations,
    // The window showing it is its parent, itself here
    post: (data: unknown, source: unknown = window) =>
      window.dispatchEvent(
        Object.assign(new window.Event("message"), { data, source }),
      ),
    see: (isIntersecting: boolean) => inView([{ isIntersecting }]),
    /** Whether it goes on by itself. */
    plays: () => {
      const { turns } = window;
      const frames = window.times.length;
      vi.advanceTimersByTime(500);
      return window.times.length > frames && window.turns > turns;
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  close();
  vi.useRealTimers();
});

describe("a held preview", () => {
  it("plays its first seconds, then stops with the clock it reads", async () => {
    const { window, post, plays } = await open();
    post(PREVIEW_HOLD);
    vi.advanceTimersByTime(3500);
    expect(plays()).toBe(true);

    vi.advanceTimersByTime(500);
    expect(plays()).toBe(false);
    const now = window.performance.now();
    vi.advanceTimersByTime(60_000);
    expect(window.performance.now()).toBeCloseTo(now, 1);
    // Not for good, or a loop that waits on it would never end
    while (window.performance.now() < now + 5);
  });

  it("goes on where it was, with one turn of what came due", async () => {
    const { window, post, plays } = await open();
    post(PREVIEW_HOLD);
    vi.advanceTimersByTime(4500);
    const { turns } = window;
    const frames = window.times.length;
    vi.advanceTimersByTime(60_000);

    post(PREVIEW_PLAY);
    expect(window.times).toHaveLength(frames + 1);
    expect(window.turns).toBe(turns + 1);
    expect(plays()).toBe(true);
    // No frame of its own came a minute after the last
    const times: number[] = window.times;
    const gaps = times.slice(1).map((time, i) => time - times[i]);
    expect(Math.max(...gaps)).toBeLessThan(50);
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(0);

    // At once this time: it had its first seconds
    post(PREVIEW_HOLD);
    vi.advanceTimersByTime(50);
    expect(plays()).toBe(false);
  });

  it("forgets what the overlay takes back, and goes on after one that fails", async () => {
    const { window, post } = await open();
    const run = vi.fn();
    post(PREVIEW_HOLD);
    vi.advanceTimersByTime(4000);
    const cleared = window.setTimeout(run, 100, "cleared");
    window.setTimeout(() => {
      window.clearTimeout(cleared);
      throw new Error("Overlay's own");
    }, 50);
    window.setTimeout(run, 200, "a", "b");
    const frame = window.requestAnimationFrame(() => run("frame"));
    vi.advanceTimersByTime(1000);
    window.cancelAnimationFrame(frame);
    expect(run).not.toHaveBeenCalled();

    post(PREVIEW_PLAY);
    expect(run.mock.calls).toEqual([["a", "b"]]);
    expect(window.reportError).toHaveBeenCalledOnce();
  });

  it("waits for an entrance or an exit, not for what's longer", async () => {
    const { animations, post, plays } = await open();
    animations.push(animation(Infinity), animation(8000), animation(300));
    post(PREVIEW_HOLD);
    vi.advanceTimersByTime(5000);
    expect(plays()).toBe(true);

    animations[2].playState = "finished";
    vi.advanceTimersByTime(50);
    expect(plays()).toBe(false);
  });

  it("waits for something to show, but not for long", async () => {
    const { window, post, plays } = await open();
    const name = window.document.getElementById("name")!;
    name.hidden = true;
    post(PREVIEW_HOLD);
    vi.advanceTimersByTime(5000);
    expect(plays()).toBe(true);
    name.hidden = false;
    vi.advanceTimersByTime(50);
    expect(plays()).toBe(false);

    // One that shows nothing between events stops too
    post(PREVIEW_PLAY);
    name.hidden = true;
    post(PREVIEW_HOLD);
    vi.advanceTimersByTime(3000);
    expect(plays()).toBe(true);
    vi.advanceTimersByTime(1000);
    expect(plays()).toBe(false);
  });

  it("stops out of view, and plays its first seconds once it's scrolled to", async () => {
    const { see, post, plays } = await open();
    see(false);
    // One that isn't held goes on, like the settings' preview
    expect(plays()).toBe(true);
    post(PREVIEW_HOLD);
    expect(plays()).toBe(false);

    see(true);
    vi.advanceTimersByTime(3000);
    expect(plays()).toBe(true);
    vi.advanceTimersByTime(1000);
    expect(plays()).toBe(false);

    // Not again the next time
    see(false);
    see(true);
    expect(plays()).toBe(false);
  });

  it("plays a while again after a test, new settings or another size", async () => {
    const { window, post, plays } = await open();
    post(PREVIEW_HOLD);
    vi.advanceTimersByTime(4500);
    expect(plays()).toBe(false);
    // Another page's message isn't the window's
    post({ action: "TOKIO_PREVIEW" }, null);
    expect(plays()).toBe(false);

    const again = [
      () => post({ action: "TOKIO_PREVIEW" }),
      () => window.dispatchEvent(new window.Event("resize")),
    ];
    for (const change of again) {
      change();
      vi.advanceTimersByTime(3000);
      expect(plays()).toBe(true);
      vi.advanceTimersByTime(1000);
      expect(plays()).toBe(false);
    }
    // The overlay gets its own, not what the window tells the preview
    expect(window.messages).toContainEqual({ action: "TOKIO_PREVIEW" });
    expect(window.messages).not.toContain(PREVIEW_HOLD);
  });

  it("pauses its animations and videos, and plays only what it paused", async () => {
    const { window, animations, post } = await open();
    const script = animation(Infinity);
    const own = animation(Infinity, "paused");
    const taken = animation(Infinity);
    animations.push(script, own, taken);
    const { document } = window;
    const [playing, stopped] = [false, true].map((paused) => {
      const video = document.createElement("video");
      const play = vi.fn(async () => {});
      const pause = vi.fn();
      Object.defineProperty(video, "paused", { get: () => paused });
      document.body.append(Object.assign(video, { play, pause }));
      return { play, pause };
    });
    const styles = () => document.documentElement.outerHTML;
    const paused = "animation-play-state:paused!important}</style>";
    expect(styles()).not.toContain(paused);

    post(PREVIEW_HOLD);
    vi.advanceTimersByTime(4500);
    // CSS animations by a style, so the overlay's own play-state still counts
    expect(styles()).toContain(paused);
    expect(script.pause).toHaveBeenCalledOnce();
    expect(own.pause).not.toHaveBeenCalled();
    expect(playing.pause).toHaveBeenCalledOnce();
    expect(stopped.pause).not.toHaveBeenCalled();

    taken.playState = "idle";
    post(PREVIEW_PLAY);
    expect(styles()).not.toContain(paused);
    expect(script.play).toHaveBeenCalledOnce();
    expect(own.play).not.toHaveBeenCalled();
    expect(taken.play).not.toHaveBeenCalled();
    expect(playing.play).toHaveBeenCalledOnce();
    expect(stopped.play).not.toHaveBeenCalled();
  });
});
