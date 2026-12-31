import { cx } from "@/helper/cx";
import {
  ComponentProps,
  TextareaHTMLAttributes,
  useEffect,
  useState,
} from "react";
import styles from "./elements.module.css";
import { useFieldControl } from "./useFieldControl";
import { useHeld } from "./useHeld";

export function Input({
  className,
  type = "text",
  ...rest
}: ComponentProps<"input">) {
  const { id } = useFieldControl(rest.id);
  return (
    <input
      type={type}
      className={cx(styles.input, className)}
      {...rest}
      id={id}
    />
  );
}

type SettledInputProps = {
  value: string;
  // Called on Enter, or once the field is left
  onChange: (value: string) => void;
  // What it keeps of what's typed, all of it by default
  clean?: (typed: string) => string;
} & Omit<ComponentProps<"input">, "value" | "onChange">;

/**
 * A text field that reports what's typed once it's left, for one a LIVE
 * reads: a keyword emptied to type another would match every message.
 */
export function SettledInput({
  value,
  onChange,
  clean = (typed) => typed,
  onBlur,
  onKeyDown,
  ...rest
}: SettledInputProps) {
  // What's typed and not reported yet
  const [draft, setDraft] = useState<string>();
  const [hold, settle] = useHeld(
    (typed: string) => {
      if (typed !== value) onChange(typed);
    },
    () => setDraft(undefined),
  );
  // A text from outside replaces what's typed, as in NumberInput
  const [prevValue, setPrevValue] = useState(value);
  if (value !== prevValue) {
    setPrevValue(value);
    setDraft(undefined);
  }
  useEffect(() => hold(undefined), [hold, value]);
  const leave = () => {
    settle();
    setDraft(undefined);
  };

  return (
    <Input
      {...rest}
      value={draft ?? value}
      onChange={(e) => {
        const typed = clean(e.target.value);
        setDraft(typed);
        hold(typed);
      }}
      onBlur={(e) => {
        leave();
        onBlur?.(e);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") leave();
        onKeyDown?.(e);
      }}
    />
  );
}

export function Textarea({
  className,
  ...rest
}: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const { id } = useFieldControl(rest.id);
  return (
    <textarea
      className={cx(styles.input, styles.textarea, className)}
      {...rest}
      id={id}
    />
  );
}
