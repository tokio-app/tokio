/*
 * Runs first in an overlay's preview (withPreviewStyles). While the window
 * asks for it (Iframe's `still`), it stops the overlay where it is, and then
 * lets it go on from there: its frames, timers, animations and videos, and
 * the clock they read. Unloading it would start it over each time. Only
 * previews get it, so it runs in Tokio's own Chromium, never on stream.
 *
 * shortcut: animated pictures (GIF, WebP), workers, shadow roots and sound
 * from outside the page's own players go on, hold them too once an overlay
 * needs it.
 *
 * Main inlines it as a classic script (inlineScript in
 * electron.vite.config.ts), so it imports nothing.
 */
export {};

// What the Iframe posts: PREVIEW_HOLD and PREVIEW_PLAY
const HOLD = "tokio:preview-hold";
const PLAY = "tokio:preview-play";

// What it plays before it stops: once in view, and again after a test, new
// settings or another size, so it never stops on what it showed before
const PLAY_MS = 4000;

// An entrance or an exit is shorter. A longer animation is what it shows,
// like the jars' countdown bar.
const CHANGE_MS = 2000;

// The browser's own, which the overlay gets wrapped
const frame = window.requestAnimationFrame;
const cancelFrame = window.cancelAnimationFrame;
const clearTimer = window.clearTimeout;
const clock = performance.now.bind(performance);

// What the window asks, and whether the overlay stands still now
let still = false;
let held = false;
// Whether it's in view, and what it has yet to play there before it may stop
let seen = true;
let left = PLAY_MS;

// Its clock stands still too, or everything timed by it would jump ahead. Each
// read moves it a hair, so a loop that waits on it ends.
let since = 0;
let lost = 0;
performance.now = () => (held ? (since += 0.01) : clock()) - lost;

// What came due meanwhile, by id: an interval's turns count once
const frames = new Map<number, () => void>();
const timers = new Map<number, () => void>();

window.requestAnimationFrame = (run) => {
  const id = frame((time) => {
    if (held) frames.set(id, () => run(performance.now()));
    else run(time - lost);
  });
  return id;
};
window.cancelAnimationFrame = (id) => {
  frames.delete(id);
  cancelFrame(id);
};

const holdable =
  (start: (run: TimerHandler, ms?: number) => number) =>
  (run: TimerHandler, ms?: number, ...args: unknown[]) => {
    // Code as text, which only the browser can run
    if (typeof run !== "function") return start(run, ms);
    const id = start(() => {
      if (held) timers.set(id, () => run(...args));
      else run(...args);
    }, ms);
    return id;
  };
const clear = (id?: number) => {
  timers.delete(id!);
  clearTimer(id);
};
Object.assign(window, {
  setTimeout: holdable(window.setTimeout),
  setInterval: holdable(window.setInterval),
  clearTimeout: clear,
  clearInterval: clear,
});

// Not each CSS animation's pause(): the overlay's own play-state, like Now
// Playing's Spin, would never count again
const paused = document.createElement("style");
paused.textContent =
  "*,::before,::after{animation-play-state:paused!important}";
let animations: Animation[] = [];
let players: HTMLMediaElement[] = [];

const hold = () => {
  since = clock();
  held = true;
  document.documentElement.append(paused);
  // What the style doesn't reach: scripts' animations, and transitions
  animations = document
    .getAnimations()
    .filter((animation) => animation.playState === "running");
  for (const animation of animations) animation.pause();
  players = Array.from(
    document.querySelectorAll<HTMLMediaElement>("audio, video"),
  ).filter((player) => !player.paused);
  for (const player of players) player.pause();
};

const play = () => {
  if (!held) return;
  lost += clock() - since;
  held = false;
  paused.remove();
  for (const animation of animations) {
    // Not one the overlay took back
    if (animation.playState === "paused") animation.play();
  }
  for (const player of players) player.play().catch(() => {});
  for (const due of [timers, frames]) {
    for (const [id, run] of due) {
      due.delete(id);
      try {
        run();
      } catch (error) {
        // As the browser does, so the rest still run
        reportError(error);
      }
    }
  }
};

/** Whether it shows something, with nothing on its way in or out. */
const whole = () =>
  !document
    .getAnimations()
    .some(
      ({ playState, effect }) =>
        playState === "running" &&
        Number(effect?.getComputedTiming().endTime) < CHANGE_MS,
    ) &&
  Array.from(document.body.querySelectorAll("*")).some((el) => {
    const { width, height } = el.getBoundingClientRect();
    return (
      width * height > 0 &&
      (el.matches("canvas, img, svg, video") ||
        Array.from(el.childNodes).some(
          (node) => node instanceof Text && node.data.trim(),
        )) &&
      el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    );
  });

let counting = false;
let last: number | undefined;
const step = (time: number) => {
  counting = still && !held;
  if (!counting) return;
  left -= Math.min(time - (last ?? time), 100);
  last = time;
  if (left > 0 || (left > -PLAY_MS && !whole())) {
    frame(step);
  } else {
    counting = false;
    hold();
  }
};

/**
 * Stops it: out of view at once, in view at the first whole moment after
 * `left`, or without one a while later.
 */
const settle = () => {
  if (!still || held) return;
  if (!seen) {
    hold();
  } else if (!counting) {
    counting = true;
    last = undefined;
    frame(step);
  }
};

const again = () => {
  left = PLAY_MS;
  play();
  settle();
};

window.addEventListener("message", (event) => {
  if (event.source !== window.parent) return;
  if (event.data !== HOLD && event.data !== PLAY) {
    // A test's events, or new settings
    again();
    return;
  }
  // Not for the overlay, whose own listener may not expect it
  event.stopImmediatePropagation();
  still = event.data === HOLD;
  if (still) {
    left = Math.max(left, 0);
    settle();
  } else {
    play();
  }
});
// It empties a canvas, which only a frame draws again
window.addEventListener("resize", again);

new IntersectionObserver((entries) => {
  seen = entries.at(-1)!.isIntersecting;
  if (seen && left > 0) play();
  settle();
}).observe(document.documentElement);
