import type { WindowShown } from "./window";

/**
 * One throttle for several pushes to a window, so its page draws once for all
 * of them. `add` gives a push's trigger: it goes at once after a quiet beat,
 * else with whatever is due at the next one, and at most once in `every`.
 * While the window isn't shown nothing goes, and what's due goes once it is.
 * So `send` takes no data: it reads it when it goes.
 */
export function createBeat(ms: number, window: WindowShown) {
  const due = new Set<{ send: () => void; every: number; next: number }>();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const tick = () => {
    timer = undefined;
    if (due.size === 0 || !window.isShown()) return;
    timer = setTimeout(tick, ms);
    const now = performance.now();
    for (const push of due) {
      if (now < push.next) continue;
      due.delete(push);
      push.next = now + push.every;
      push.send();
    }
  };
  const start = () => {
    if (!timer) tick();
  };
  window.onChange(start);

  return {
    add(send: () => void, every = 0) {
      const push = { send, every, next: 0 };
      const trigger = () => {
        due.add(push);
        start();
      };
      trigger.cancel = () => {
        due.delete(push);
      };
      // Without waiting for the beat, though still for the window
      trigger.now = () => {
        if (!window.isShown()) return trigger();
        due.delete(push);
        send();
      };
      return trigger;
    },
  };
}
