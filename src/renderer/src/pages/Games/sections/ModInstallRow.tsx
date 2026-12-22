import { ModInstallGame } from "@/common/schemas";
import { APP_EVENTS, APP_EVENTS_RESPONSE, ModInstall } from "@/common/types";
import { minecraftVersion } from "@/common/util";
import { Btn, DeleteModModal, Modal } from "@/components";
import { useIpcListener, useIpcRequest } from "@/hooks";
import { useT } from "@/ui/i18n";
import { useState } from "react";
import { FiTrash2 } from "react-icons/fi";
import { LuFolder } from "react-icons/lu";
import styles from "../games.module.css";

/**
 * The game's mod as main last sent it: null until main answers, undefined when
 * it couldn't say.
 */
export function useModInstall(
  game: ModInstallGame,
): ModInstall | null | undefined {
  const [install, setInstall] = useState<ModInstall | null | undefined>(null);
  useIpcRequest(APP_EVENTS.GET_MOD_INSTALLS);
  useIpcListener(APP_EVENTS_RESPONSE.MOD_INSTALLS, (res) => {
    const mine = res?.data.find((m) => m.game === game);
    // A later failure keeps what the page shows
    setInstall((shown) => mine ?? shown ?? undefined);
  });
  return install;
}

type Props = {
  install: ModInstall;
  // The game's name, in the folder's messages
  name: string;
};

/**
 * The status row's right side: the game's Tokio mod, with only what can be
 * done about it now. What failed goes on a line of its own under the row.
 */
export function ModInstallRow({ install, name }: Props) {
  const t = useT();
  const { game, state, folder, latest } = install;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [asking, setAsking] = useState<"replace" | "remove" | null>(null);

  useIpcListener(APP_EVENTS_RESPONSE.MOD_RESULT, (res) => {
    if (res?.game !== game) return;
    setBusy(false);
    setError(res.success ? undefined : res.error?.message);
  });

  const installLatest = (replace = false) => {
    if (!latest) return;
    setBusy(true);
    setError(undefined);
    window.api.emit(APP_EVENTS.INSTALL_MOD, {
      game,
      version: latest.version,
      replace,
    });
  };
  const pickFolder = () => {
    setError(undefined);
    window.api.emit(APP_EVENTS.PICK_MOD_FOLDER, { game });
  };

  if (state === "unsupported") return null;
  const mod = t(
    game === "minecraft" ? "games.modInstall.javaMod" : "games.modInstall.mod",
  );
  const title =
    state === "folder" && game !== "minecraft"
      ? t("games.modInstall.noFolder", { game: name })
      : state === "other"
        ? t("games.modInstall.other")
        : install.installed
          ? `${mod} ${install.installed}`
          : t("games.modInstall.none", { mod });
  // Minecraft's update waits for the streamer when it's for another version,
  // which may not be the one they play
  const target =
    game === "minecraft" &&
    latest?.minecraft &&
    install.installed &&
    latest.minecraft !== install.minecraft
      ? minecraftVersion(latest.minecraft)
      : null;

  return (
    <>
      <div className={styles.mod}>
        <p className={styles.mod_name} title={folder || undefined}>
          {title}
        </p>
        {state === "folder" && (
          <Btn onClick={pickFolder}>
            {t(
              game === "minecraft"
                ? "games.modInstall.chooseModsFolder"
                : "games.modInstall.chooseFolder",
            )}
          </Btn>
        )}
        {latest && state === "install" && (
          <Btn variant="accent" loading={busy} onClick={() => installLatest()}>
            {t("games.modInstall.install", { version: latest.version })}
          </Btn>
        )}
        {latest && (state === "update" || state === "breaking") && (
          <Btn
            variant={target ? "default" : "accent"}
            loading={busy}
            onClick={() => installLatest()}
          >
            {t("games.modInstall.update", { version: latest.version })}
          </Btn>
        )}
        {latest && state === "other" && (
          <Btn loading={busy} onClick={() => setAsking("replace")}>
            {t("games.modInstall.replace")}
          </Btn>
        )}
        {folder && (
          <Btn
            variant="icon"
            title={t("games.modInstall.changeFolder")}
            onClick={pickFolder}
          >
            <LuFolder size={20} />
          </Btn>
        )}
        {install.installed && (
          <Btn
            variant="icon"
            title={t("games.modInstall.remove")}
            disabled={busy}
            onClick={() => setAsking("remove")}
          >
            <FiTrash2 size={20} />
          </Btn>
        )}
      </div>

      {error && (
        <p className={styles.pair_error} role="alert">
          {error}
        </p>
      )}
      {target && latest && (
        <p className={styles.join}>
          {t("games.modInstall.forMinecraft", {
            version: latest.version,
            minecraft: target,
          })}
        </p>
      )}

      {asking === "replace" && (
        <Modal
          title={t("games.modInstall.replaceTitle")}
          description={t("games.modInstall.replaceDescription")}
          confirmText={t("games.modInstall.replace")}
          onClose={() => setAsking(null)}
          onConfirm={() => {
            installLatest(true);
            setAsking(null);
          }}
        />
      )}
      {asking === "remove" && (
        <DeleteModModal
          item={{ game, folder }}
          onDelete={() => {
            setBusy(true);
            setError(undefined);
          }}
          onClose={() => setAsking(null)}
        />
      )}
    </>
  );
}
