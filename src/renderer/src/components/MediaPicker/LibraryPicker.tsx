import { MessageKey } from "@/common/i18n";
import { MediaFile } from "@/common/schemas";
import { AppError, APP_EVENTS, APP_EVENTS_RESPONSE } from "@/common/types";
import { cx } from "@/helper/cx";
import { useIpcListener } from "@/hooks/useIpcListener";
import { useIpcRequest } from "@/hooks/useIpcRequest";
import { useT } from "@/ui/i18n";
import { ComponentType, ReactNode, useRef, useState } from "react";
import { FiCheck, FiTrash2 } from "react-icons/fi";
import { Btn, SearchToggle } from "../Elements";
import { Modal } from "../Modal";
import list from "../SoundPicker/soundpicker.module.css";
import styles from "./mediapicker.module.css";

type Props = {
  // The alert's or the game action's, which browsed files go on
  id: string;
  chosen: Pick<MediaFile, "file"> | null;
  events: {
    get: APP_EVENTS.GET_MEDIA | APP_EVENTS.GET_MINECRAFT_PICTURES;
    // Also the reply to a browse or a deletion
    library:
      APP_EVENTS_RESPONSE.GET_MEDIA | APP_EVENTS_RESPONSE.MINECRAFT_PICTURES;
    browse: APP_EVENTS.IMPORT_MEDIA | APP_EVENTS.IMPORT_MINECRAFT_PICTURE;
    browsed:
      | APP_EVENTS_RESPONSE.SET_ALERT_MEDIA
      | APP_EVENTS_RESPONSE.SET_MINECRAFT_PICTURE;
  };
  texts: Record<
    | "title"
    | "description"
    | "search"
    | "empty"
    | "noMatch"
    | "failed"
    | "browse",
    MessageKey
  >;
  // Tokio's own, before the library's. No files, so none can be deleted.
  own?: {
    id: string;
    name: string;
    chosen: boolean;
    picture: ReactNode;
    onPick: () => void;
  }[];
  // Stays open after a pick, with Done instead of Cancel
  stays?: boolean;
  // The thumbnail and the label inside a file's button
  tile: (item: MediaFile) => ReactNode;
  // Asks to confirm a file's deletion
  Delete: ComponentType<{ item: MediaFile; onClose: () => void }>;
  // Asks main to browse for files, which replies on events.browsed with the
  // request number this returns
  onRequest: () => number;
  // Picks a file from the library, or takes the chosen one off
  onSelect: (item: MediaFile | null) => void;
  onClose: () => void;
};

/** Picks a file from a library of images or videos, or browses for more. */
export function LibraryPicker({
  id,
  chosen,
  events,
  texts,
  own = [],
  stays,
  tile,
  Delete,
  onRequest,
  onSelect,
  onClose,
}: Props) {
  const t = useT();
  const [library, setLibrary] = useState<MediaFile[]>([]);
  const [search, setSearch] = useState("");
  const gridRef = useRef<HTMLDivElement>(null);
  // What main says of the last request, a file over the limit or of another
  // kind among them
  const [failed, setFailed] = useState<string | null>(null);
  const failure = (res: { success: boolean; error?: AppError }) =>
    res.success ? null : (res.error?.message ?? t(texts.failed));
  // The newest request sent, the only one whose failure is shown
  const latest = useRef(0);
  // File waiting for the user to confirm it's deleted
  const [removing, setRemoving] = useState<MediaFile | null>(null);

  useIpcRequest(events.get);

  useIpcListener(events.library, (res) => {
    if (!res) return;
    setLibrary(res.data);
    setFailed(failure(res));
  });

  useIpcListener(events.browsed, (res) => {
    if (res?.id === id && res.request === latest.current) {
      setFailed(failure(res));
    }
  });

  const needle = search.trim().toLowerCase();
  const items = library.filter((f) => f.name.toLowerCase().includes(needle));
  const owned = own.filter((o) => o.name.toLowerCase().includes(needle));

  const browse = (
    <Btn
      variant={stays ? "default" : "accent"}
      onClick={() => {
        latest.current = onRequest();
        window.api.emit(events.browse, { id, request: latest.current });
      }}
    >
      {t(texts.browse)}
    </Btn>
  );

  return (
    <>
      <Modal
        title={t(texts.title)}
        description={t(texts.description)}
        maxWidth="840px"
        onClose={onClose}
        actions={
          <SearchToggle
            placeholder={t(texts.search)}
            value={search}
            onChange={(next) => {
              setSearch(next);
              // The matches start at the top, wherever it was scrolled to
              gridRef.current?.scrollTo({ top: 0 });
            }}
          />
        }
        footer={
          <>
            <Btn
              disabled={!chosen && !own.some((o) => o.chosen)}
              onClick={() => onSelect(null)}
            >
              {t("common.clear")}
            </Btn>
            {stays ? (
              <>
                {browse}
                <Btn variant="accent" onClick={onClose}>
                  {t("common.done")}
                </Btn>
              </>
            ) : (
              <>
                <Btn onClick={onClose}>{t("common.cancel")}</Btn>
                {browse}
              </>
            )}
          </>
        }
      >
        <div ref={gridRef} className={styles.grid}>
          {owned.map((item) => (
            <button
              key={item.id}
              type="button"
              className={cx(styles.choice, item.chosen && styles.chosen)}
              aria-current={item.chosen || undefined}
              title={item.name}
              onClick={item.onPick}
            >
              {item.picture}
              <span className={styles.file_name}>{item.name}</span>
              {item.chosen && (
                <FiCheck size={14} className={styles.check} aria-hidden />
              )}
            </button>
          ))}
          {items.map((item) => {
            const current = item.file === chosen?.file;
            return (
              <div key={item.file} className={styles.tile}>
                <button
                  type="button"
                  className={cx(styles.choice, current && styles.chosen)}
                  aria-current={current || undefined}
                  title={item.name}
                  onClick={() => onSelect(item)}
                >
                  {tile(item)}
                  {current && (
                    <FiCheck size={14} className={styles.check} aria-hidden />
                  )}
                </button>
                <Btn
                  variant="icon"
                  title={t("common.delete")}
                  className={styles.delete}
                  onClick={() => setRemoving(item)}
                >
                  <FiTrash2 size={16} />
                </Btn>
              </div>
            );
          })}

          {items.length === 0 && owned.length === 0 && (
            <p className={cx(list.status, styles.empty)}>
              {library.length === 0 && own.length === 0
                ? t(texts.empty)
                : t(texts.noMatch)}
            </p>
          )}
        </div>

        {failed && <p className={list.error}>{failed}</p>}
      </Modal>

      {removing && <Delete item={removing} onClose={() => setRemoving(null)} />}
    </>
  );
}
