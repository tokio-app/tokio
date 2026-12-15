import { APP_EVENTS, APP_EVENTS_RESPONSE } from "@/common/types";
import { Btn, Field, Input, Modal, Spinner } from "@/components";
import { useIpcListener } from "@/hooks";
import { useT } from "@/ui/i18n";
import { useState } from "react";

// Open until main answers: a refused URL stays to fix, the notice says why.
export function AddMediaUrlModal({ onClose }: { onClose: () => void }) {
  const t = useT();
  const [url, setUrl] = useState("");
  // The URL main is downloading, so a reply about another one isn't this one's
  const [waiting, setWaiting] = useState<string | null>(null);

  useIpcListener(APP_EVENTS_RESPONSE.ADD_MEDIA_URL, (res) => {
    if (!res || res.url !== waiting) return;
    setWaiting(null);
    if (res.success) onClose();
  });

  const add = () => {
    const link = url.trim();
    if (!link || waiting !== null) return;
    setWaiting(link);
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
          <Btn variant="accent" onClick={add}>
            {waiting === null ? t("common.add") : <Spinner />}
          </Btn>
        </>
      }
    >
      <Field label={t("alerts.library.mediaUrl")}>
        <Input
          type="url"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") add();
          }}
          autoFocus
        />
      </Field>
    </Modal>
  );
}
