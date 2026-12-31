import { RefObject, useCallback, useEffect, useRef } from "react";
import { flushSync } from "react-dom";

// Every mounted field that holds what's typed, see settleHeld and dropHeld
const fields = new Set<{
  held: RefObject<unknown>;
  settle: () => void;
  drop: () => void;
}>();

const holding = () => [...fields].filter((f) => f.held.current !== undefined);

/**
 * Reports what a field still holds, rendered at once so it can be saved: the
 * page or the window is closing.
 */
export function settleHeld() {
  const held = holding();
  if (held.length > 0) flushSync(() => held.forEach((f) => f.settle()));
}

/** Drops what a field holds: it was typed for another profile. */
export function dropHeld() {
  holding().forEach((f) => f.drop());
}

/**
 * Keeps what's typed in a field until it's left, for one whose half-typed
 * value would already count on a LIVE: a goal of 1 on the way to 1000.
 * `hold` keeps a value (undefined drops it) and `settle` reports it, on
 * Enter, on blur, and when the field goes with the focus still in it, which
 * fires no blur (Escape in a dialog, another element picked on the canvas).
 * `reset` shows the saved value again.
 */
export function useHeld<T>(report: (value: T) => void, reset: () => void) {
  const held = useRef<T>(undefined);
  const latest = useRef({ report, reset });
  useEffect(() => {
    latest.current = { report, reset };
  });

  const hold = useCallback((value: T | undefined) => {
    held.current = value;
  }, []);
  const settle = useCallback(() => {
    const value = held.current;
    held.current = undefined;
    if (value !== undefined) latest.current.report(value);
  }, []);
  useEffect(() => {
    const drop = () => {
      held.current = undefined;
      latest.current.reset();
    };
    const field = { held, settle, drop };
    fields.add(field);
    return () => {
      fields.delete(field);
      settle();
    };
  }, [settle]);

  return [hold, settle] as const;
}
