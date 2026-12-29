import type { BrowserWindow } from "electron";
import type { EventEmitter } from "node:events";

export interface WindowShown {
  isShown(): boolean;
  onChange(listener: (shown: boolean) => void): void;
}

// A maximized window that was minimized comes back with maximize on Windows,
// not restore
const CHANGES = [
  "show",
  "hide",
  "minimize",
  "restore",
  "maximize",
  "focus",
] as const;

const watched = new WeakMap<BrowserWindow, WindowShown>();

/**
 * Whether the window is on the screen: not in the tray, nor minimized. The
 * same watch for every caller. A window that hasn't been shown yet counts as
 * shown, since it loads behind the splash and must draw.
 */
export function windowShown(win: BrowserWindow): WindowShown {
  const known = watched.get(win);
  if (known) return known;

  let shown = true;
  const listeners: ((shown: boolean) => void)[] = [];
  const check = () => {
    if (win.isDestroyed()) return;
    const now = win.isVisible() && !win.isMinimized();
    if (now === shown) return;
    shown = now;
    for (const listener of listeners) listener(shown);
  };
  // Its own type has an overload per event, none for several
  const events: EventEmitter = win;
  events.once("show", () => {
    for (const event of CHANGES) events.on(event, check);
  });

  const watch: WindowShown = {
    isShown: () => shown,
    onChange: (listener) => {
      listeners.push(listener);
    },
  };
  watched.set(win, watch);
  return watch;
}
