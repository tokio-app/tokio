import { useCallback, useEffect, useRef } from "react";

/**
 * Keeps what's typed in a field until it's left, for one whose half-typed
 * value would already count on a LIVE: a goal of 1 on the way to 1000.
 * `hold` keeps a value (undefined drops it) and `settle` reports it, on
 * Enter, on blur, and when the field goes with the focus still in it, which
 * fires no blur (Escape in a dialog, another element picked on the canvas).
 */
export function useHeld<T>(report: (value: T) => void) {
  const held = useRef<T>(undefined);
  const latest = useRef(report);
  useEffect(() => {
    latest.current = report;
  });

  const hold = useCallback((value: T | undefined) => {
    held.current = value;
  }, []);
  const settle = useCallback(() => {
    const value = held.current;
    held.current = undefined;
    if (value !== undefined) latest.current(value);
  }, []);
  useEffect(() => settle, [settle]);

  return [hold, settle] as const;
}
