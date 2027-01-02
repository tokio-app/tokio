import { CatalogOverlay, inLanguage } from "@/common/schemas";
import {
  APP_EVENTS,
  APP_EVENTS_RESPONSE,
  OverlayApp,
  type Platform,
} from "@/common/types";
import { catalogState, CatalogState } from "@/common/util";
import {
  BackButton,
  Btn,
  EmptyState,
  Modal,
  RemoveOverlayModal,
  SearchToggle,
  Section,
  Spinner,
} from "@/components";
import { useIpcListener, useIpcRequest } from "@/hooks";
import { useLanguage, useT } from "@/ui/i18n";
import { useState } from "react";
import { FiCheck, FiTrash2 } from "react-icons/fi";
import { LuDownload, LuRefreshCw } from "react-icons/lu";
import { VscPackage } from "react-icons/vsc";
import styles from "../officialoverlays.module.css";

interface Props {
  // The installed overlays, to tell which official ones are
  overlays: OverlayApp[];
  // The profile's, to list the overlays that work on them
  platforms: Platform[];
}

/**
 * The official overlays, to install, update and remove. Main replies to both
 * with the new overlay list, which the page passes back down.
 */
export function CatalogSection({ overlays, platforms }: Props) {
  const t = useT();
  // Null while it loads
  const [catalog, setCatalog] = useState<CatalogOverlay[] | null>(null);
  // Why it couldn't be loaded
  const [error, setError] = useState<string | null>(null);
  // Overlays being installed or updated
  const [installing, setInstalling] = useState<string[]>([]);
  // Overlay waiting for the user to confirm its removal
  const [removing, setRemoving] = useState<CatalogOverlay | null>(null);
  // Breaking update waiting for the user to confirm it
  const [confirming, setConfirming] = useState<CatalogOverlay | null>(null);
  const [search, setSearch] = useState("");

  useIpcRequest(APP_EVENTS.GET_OVERLAY_CATALOG);

  useIpcListener(APP_EVENTS_RESPONSE.GET_OVERLAY_CATALOG, (res) => {
    if (res?.success) {
      setCatalog(res.data!);
      setError(null);
    } else if (!catalog) {
      // A late failure (another page's request) leaves the shown catalog.
      setError(res?.error?.message ?? t("overlays.official.loadFailed"));
    }
  });

  // Main reports a failure itself.
  useIpcListener(APP_EVENTS_RESPONSE.INSTALL_OVERLAY, (res) => {
    if (res) setInstalling((ids) => ids.filter((id) => id !== res.id));
  });

  // With the version shown, so main refuses a breaking one out since then
  const install = ({ id, version }: CatalogOverlay) => {
    setInstalling((ids) => [...ids, id]);
    window.api.emit(APP_EVENTS.INSTALL_OVERLAY, { id, version });
  };

  // A breaking update (a new first version number) asks first
  const choose = (entry: CatalogOverlay) => {
    if (catalogState(entry, overlays) === "breaking") setConfirming(entry);
    else install(entry);
  };

  const retry = () => {
    setError(null);
    window.api.emit(APP_EVENTS.GET_OVERLAY_CATALOG);
  };

  return (
    <>
      {removing && (
        <RemoveOverlayModal item={removing} onClose={() => setRemoving(null)} />
      )}
      {confirming && (
        <Modal
          title={t("overlays.official.breakingTitle", {
            name: confirming.name,
            version: confirming.version,
          })}
          description={t("overlays.official.breakingText")}
          confirmText={t("overlays.official.update")}
          onClose={() => setConfirming(null)}
          onConfirm={() => {
            install(confirming);
            setConfirming(null);
          }}
        />
      )}

      <Section
        icon={<BackButton to="/overlays" title={t("overlays.official.back")} />}
        title={t("overlays.official.title")}
        description={t("overlays.official.description")}
        divider
        actions={
          <>
            <SearchToggle
              placeholder={t("overlays.gallery.search")}
              value={search}
              onChange={setSearch}
            />
            {error && <Btn onClick={retry}>{t("common.tryAgain")}</Btn>}
          </>
        }
      >
        <CatalogList
          catalog={catalog}
          search={search}
          platforms={platforms}
          error={error}
          overlays={overlays}
          installing={installing}
          onInstall={choose}
          onRemove={setRemoving}
        />
      </Section>
    </>
  );
}

const describe = (
  { description, translations }: CatalogOverlay,
  language: string,
) => inLanguage(description, translations, language);

interface ListProps {
  catalog: CatalogOverlay[] | null;
  // Shows only the overlays whose name or description has it
  search: string;
  // Shows only the overlays that work on one of them, and the installed ones
  platforms: Platform[];
  error: string | null;
  overlays: OverlayApp[];
  installing: string[];
  onInstall: (entry: CatalogOverlay) => void;
  onRemove: (entry: CatalogOverlay) => void;
}

// The official overlays, or why they aren't shown
function CatalogList({
  catalog,
  search,
  platforms,
  error,
  overlays,
  installing,
  onInstall,
  onRemove,
}: ListProps) {
  const t = useT();
  const language = useLanguage();
  if (error) return <EmptyState>{error}</EmptyState>;
  if (!catalog) {
    return (
      <div className={styles.loading}>
        <Spinner size={32} />
      </div>
    );
  }
  // Installed ones stay, so they can still be updated and removed. No
  // platforms means every platform, as in catalogs from before them.
  const usable = catalog.filter(
    (entry) =>
      !entry.platforms ||
      entry.platforms.some((p) => platforms.includes(p)) ||
      catalogState(entry, overlays) !== "install",
  );
  if (usable.length === 0) {
    return <EmptyState>{t("overlays.official.empty")}</EmptyState>;
  }

  // By what the card shows: you may not know an overlay's name yet
  const needle = search.trim().toLowerCase();
  const shown = usable.filter((entry) =>
    [entry.name, describe(entry, language)].some((text) =>
      text.toLowerCase().includes(needle),
    ),
  );
  if (shown.length === 0) {
    return <EmptyState>{t("overlays.gallery.notFound")}</EmptyState>;
  }

  return (
    <div className={styles.grid}>
      {shown.map((entry) => (
        <CatalogCard
          key={entry.id}
          entry={entry}
          state={catalogState(entry, overlays)}
          busy={installing.includes(entry.id)}
          onInstall={() => onInstall(entry)}
          onRemove={() => onRemove(entry)}
        />
      ))}
    </div>
  );
}

interface CardProps {
  entry: CatalogOverlay;
  state: CatalogState;
  busy: boolean;
  onInstall: () => void;
  onRemove: () => void;
}

function CatalogCard({ entry, state, busy, onInstall, onRemove }: CardProps) {
  const t = useT();
  const language = useLanguage();
  // The preview can't load offline, the placeholder shows instead
  const [broken, setBroken] = useState(false);

  return (
    <div className={styles.card}>
      <div className={styles.preview}>
        {entry.preview && !broken ? (
          <img
            src={entry.preview}
            alt={t("overlays.official.previewOf", { name: entry.name })}
            loading="lazy"
            onError={() => setBroken(true)}
          />
        ) : (
          <VscPackage size={48} />
        )}
      </div>

      <div className={styles.header}>
        <div className={styles.info}>
          <h3 className={styles.name} title={entry.name}>
            {entry.name}
          </h3>
          <span className={styles.version}>
            <VscPackage size={14} />
            {entry.version}
          </span>
        </div>
        <CatalogActions
          state={state}
          busy={busy}
          onInstall={onInstall}
          onRemove={onRemove}
        />
      </div>

      <p className={styles.description}>{describe(entry, language)}</p>
    </div>
  );
}

// Install or update it, or show it's installed. Installed ones can be removed.
function CatalogActions({
  state,
  busy,
  onInstall,
  onRemove,
}: Omit<CardProps, "entry">) {
  const t = useT();
  return (
    <div className={styles.actions}>
      {state === "installed" && (
        <span className={styles.installed}>
          <FiCheck size={16} />
          {t("overlays.official.installed")}
        </span>
      )}
      {(state === "update" || state === "breaking") && (
        <Btn loading={busy} onClick={onInstall}>
          <LuRefreshCw size={16} />
          {t("overlays.official.update")}
        </Btn>
      )}
      {state === "install" && (
        <Btn loading={busy} onClick={onInstall}>
          <LuDownload size={16} />
          {t("overlays.official.install")}
        </Btn>
      )}
      {state !== "install" && (
        <Btn
          variant="icon"
          title={t("common.remove")}
          disabled={busy}
          onClick={onRemove}
        >
          <FiTrash2 size={20} />
        </Btn>
      )}
    </div>
  );
}
