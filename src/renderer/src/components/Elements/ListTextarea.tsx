import { formatList, parseList } from "@/helper/format";
import isEqual from "fast-deep-equal";
import { ComponentProps, useEffect, useState } from "react";
import { Textarea } from "./Input";
import { useHeld } from "./useHeld";

type Props = {
  value: string[];
  onChange: (items: string[]) => void;
} & Omit<ComponentProps<typeof Textarea>, "value" | "onChange" | "onBlur">;

/**
 * Edits a list as comma separated text, reported once the field is left: a
 * LIVE reads these lists, and an allow list emptied to type another would let
 * everyone in. The typed text is kept as is, so "a, " isn't trimmed, and
 * replaced when the list changes from outside.
 */
export function ListTextarea({ value, onChange, ...rest }: Props) {
  const [text, setText] = useState(() => formatList(value));
  const [prevValue, setPrevValue] = useState(value);
  const [hold, settle] = useHeld(
    (items: string[]) => {
      if (!isEqual(items, value)) onChange(items);
    },
    () => setText(formatList(value)),
  );

  if (!isEqual(value, prevValue)) {
    setPrevValue(value);
    if (!isEqual(parseList(text), value)) setText(formatList(value));
  }
  // What's typed goes with the text a list from outside replaces
  useEffect(() => hold(undefined), [hold, prevValue]);

  return (
    <Textarea
      {...rest}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        hold(parseList(e.target.value));
      }}
      onBlur={settle}
    />
  );
}
