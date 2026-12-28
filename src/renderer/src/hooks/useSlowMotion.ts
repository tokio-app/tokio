import { useCallback } from "react";

// Between two moves: enough to read as motion in something small
const MOVE_MS = 80;

/**
 * A ref for an element whose endless CSS animations, its children's too, move
 * every `ms` instead of on every frame. An endless animation keeps the whole
 * window drawing at the screen's rate, however small it is: Home's three bars
 * took half a processor core on a 120 Hz screen. The CSS stays its only
 * definition.
 */
export function useSlowMotion(ms = MOVE_MS) {
  return useCallback(
    (element: Element | null) => {
      // jsdom has none, nor does a system set to less motion
      const moving = element?.getAnimations?.({ subtree: true }) ?? [];
      if (moving.length === 0) return undefined;
      for (const animation of moving) animation.pause();
      const timer = setInterval(() => {
        // Nobody sees the window (useWindowRest)
        if (document.documentElement.dataset.window) return;
        for (const animation of moving) {
          // None once the CSS took it away: a time would start it again
          if (animation.currentTime === null) continue;
          animation.currentTime = Number(animation.currentTime) + ms;
        }
      }, ms);
      return () => clearInterval(timer);
    },
    [ms],
  );
}
