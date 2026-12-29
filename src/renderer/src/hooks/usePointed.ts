import { FocusEvent, useState } from "react";

/**
 * Whether the pointer or the keyboard's focus is on an element, for what plays
 * only then, and the handlers it takes. The focus a click leaves on a button
 * doesn't count, or it would go on after the pointer.
 */
export function usePointed() {
  const [over, setOver] = useState(false);
  const [focused, setFocused] = useState(false);
  return [
    over || focused,
    {
      onPointerEnter: () => setOver(true),
      onPointerLeave: () => setOver(false),
      onFocus: (e: FocusEvent) =>
        setFocused(e.target.matches(":focus-visible")),
      onBlur: () => setFocused(false),
    },
  ] as const;
}
