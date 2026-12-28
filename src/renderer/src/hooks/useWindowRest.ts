import { APP_EVENTS, APP_EVENTS_RESPONSE } from "@/common/types";
import { useEffect, useState } from "react";
import { useIpcListener } from "./useIpcListener";
import { useIpcRequest } from "./useIpcRequest";

// Minimizing for a moment shouldn't reload every overlay preview
export const REST_AFTER_MS = 30_000;

/**
 * Pauses the page's CSS animations (layout.module.css) while main says nobody
 * sees the window, and gives whether it has been so for REST_AFTER_MS.
 * Chromium never tells: main turns its background throttling off.
 */
export function useWindowRest() {
  const [shown, setShown] = useState(true);
  const [resting, setResting] = useState(false);

  // Main says it only as it changes, so ask after a reload too
  useIpcRequest(APP_EVENTS.GET_WINDOW_SHOWN);
  useIpcListener(APP_EVENTS_RESPONSE.WINDOW_SHOWN, (res) => {
    if (!res) return;
    setShown(res.shown);
    if (res.shown) setResting(false);
  });

  useEffect(() => {
    if (shown) return undefined;
    const root = document.documentElement;
    root.dataset.window = "hidden";
    const timer = setTimeout(() => setResting(true), REST_AFTER_MS);
    return () => {
      delete root.dataset.window;
      clearTimeout(timer);
    };
  }, [shown]);

  return resting;
}
