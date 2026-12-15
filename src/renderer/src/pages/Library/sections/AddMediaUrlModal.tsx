import { APP_EVENTS, APP_EVENTS_RESPONSE } from "@/common/types";
import { Btn, Field, Input, Modal } from "@/components";
import { useIpcListener } from "@/hooks";
import { useT } from "@/ui/i18n";
import { useId, useState } from "react";
import styles from "../library.module.css";

// Open until main answers: a refused URL stays to fix, with why under it.
export function AddMediaUrlModal({ onClose }: { onClose: () => void }) {
  const t = useT();
  const errorId = useId();
  const [url, setUrl] = useState("");
  // The URL main is downloading, so a reply about another one isn't this one's
  const [waiting, setWaiting] = useState<string | null>(null);
  const [error, setError] = useState<string>();

  useIpcListener(APP_EVENTS_RESPONSE.ADD_MEDIA_URL, (res) => {
    if (!res || res.url !== waiting) return;
    setWaiting(null);
    if (res.success) onClose();
    else setError(res.error?.message);
  });

  const add = () => {
    const link = url.trim();
    if (!link || waiting !== null) return;
    setWaiting(link);
    setError(undefined);
    window.api.emit(APP_EVENTS.ADD_MEDIA_URL, { url: link });
  };

  return (
    <Modal
      title={t("alerts.library.addMediaUrl")}
      description={t("alerts.library.mediaUrlHint")}
      onClose={onClose}
      footer={
        <>
          <Btn onClick={onClose}>{t("common.cancel")}</Btn>
          <Btn variant="accent" loading={waiting !== null} onClick={add}>
            {t("common.add")}
          </Btn>
        </>
      }
    >
      <Field label={t("alerts.library.mediaUrl")}>
        <Input
          type="url"
          value={url}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          onChange={(e) => {
            setUrl(e.target.value);
            setError(undefined);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") add();
          }}
          autoFocus
        />
        {error && (
          <p id={errorId} className={styles.error} role="alert">
            {error}
          </p>
        )}
      </Field>
    </Modal>
  );
}
