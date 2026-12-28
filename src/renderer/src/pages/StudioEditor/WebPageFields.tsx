import { APP_EVENTS, APP_EVENTS_RESPONSE } from "@/common/types";
import { isWebPageURL } from "@/common/util";
import { Field, Input } from "@/components";
import { useIpcListener } from "@/hooks";
import { useT } from "@/ui/i18n";
import { useEffect, useId, useState } from "react";
import { FiAlertTriangle } from "react-icons/fi";
import styles from "./studioeditor.module.css";

type Props = {
  url: string;
  // Takes the focus as it opens, for a page just added
  autoFocus: boolean;
  onChange: (url: string) => void;
};

// What a typed URL saves as: the browser's own form, or null when it can't
const normalized = (typed: string) => {
  if (!URL.canParse(typed)) return null;
  const { href } = new URL(typed);
  return isWebPageURL(href) ? href : null;
};

/**
 * A web page element's URL. It saves on Enter or leaving the field, only a
 * URL the stream can show or none: every save reloads the page on stream.
 * Main then reads the site's headers, and a site that refuses to be shown
 * inside another page gets a warning.
 */
export function WebPageFields({ url, autoFocus, onChange }: Props) {
  const t = useT();
  const id = useId();
  const [draft, setDraft] = useState(url);
  const [invalid, setInvalid] = useState(false);
  // The saved URL the draft started from: an undo or redo replaces it
  const [saved, setSaved] = useState(url);
  if (saved !== url) {
    setSaved(url);
    setDraft(url);
    setInvalid(false);
  }
  const [refused, setRefused] = useState<string | null>(null);

  useEffect(() => {
    if (url) window.api.emit(APP_EVENTS.CHECK_WEB_PAGE, { url });
  }, [url]);

  useIpcListener(APP_EVENTS_RESPONSE.CHECK_WEB_PAGE, (res) => {
    if (res?.url === url) setRefused(res.embeddable === false ? url : null);
  });

  const commit = () => {
    const typed = draft.trim();
    const next = typed === "" ? "" : normalized(typed);
    if (next === null) {
      setInvalid(true);
      return;
    }
    setDraft(next);
    if (next !== url) onChange(next);
  };

  const error = invalid && t("studio.fields.pageUrlInvalid");
  const warning = !error && refused === url && t("studio.fields.pageRefused");
  const note = error || warning;
  return (
    <Field label={t("studio.fields.pageUrl")}>
      <Input
        type="url"
        autoFocus={autoFocus}
        inputMode="url"
        autoComplete="off"
        spellCheck={false}
        aria-invalid={invalid || undefined}
        aria-describedby={note ? id : undefined}
        value={draft}
        onChange={(e) => {
          setDraft(e.target.value);
          setInvalid(false);
        }}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit();
        }}
      />
      {note && (
        <p
          id={id}
          className={error ? styles.field_error : styles.counter_warning}
          role={error ? "alert" : undefined}
        >
          {warning && <FiAlertTriangle size={14} aria-hidden />}
          {note}
        </p>
      )}
    </Field>
  );
}
