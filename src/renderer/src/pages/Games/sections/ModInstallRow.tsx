import { ModInstallGame } from "@/common/schemas";
import { APP_EVENTS, APP_EVENTS_RESPONSE, ModInstall } from "@/common/types";
import { minecraftVersion } from "@/common/util";
import { Btn, DeleteModModal, Modal } from "@/components";
import { useIpcListener, useIpcRequest } from "@/hooks";
import { useT } from "@/ui/i18n";
import { useState } from "react";
import styles from "../games.module.css";

/** The game's mod as main last sent it, null until then. */
export function useModInstall(game: ModInstallGame): ModInstall | null {
  const [install, setInstall] = useState<ModInstall | null>(null);
  useIpcRequest(APP_EVENTS.GET_MOD_INSTALLS);
  useIpcListener(APP_EVENTS_RESPONSE.MOD_INSTALLS, (res) => {
    const mine = res?.data.find((m) => m.game === game);
    if (mine) setInstall(mine);
  });
  return install;
}

type Props = {
  install: ModInstall;
  // The game's name, in the folder's messages
  name: string;
};

/**
 * Where the game's Tokio mod stands, with what Tokio can do about it:
 * install, update, replace another mod's version.dll, remove, or change the
 * folder. Laid out like Roblox's pairing row.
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
          ? t("games.modInstall.version", { mod, version: install.installed })
          : t("games.modInstall.none", { mod });
  // Minecraft's update waits for the streamer when it's for another version
  const target =
    game === "minecraft" &&
    latest?.minecraft &&
    install.installed &&
    latest.minecraft !== install.minecraft
      ? minecraftVersion(latest.minecraft)
      : null;

  return (
    <div className={styles.paired}>
      <p className={styles.paired_name}>{title}</p>

      {state === "folder" ? (
        <Btn onClick={pickFolder}>
          {t(
            game === "minecraft"
              ? "games.modInstall.chooseModsFolder"
              : "games.modInstall.chooseFolder",
          )}
        </Btn>
      ) : (
        <>
          {latest && state === "install" && (
            <Btn
              variant="accent"
              loading={busy}
              onClick={() => installLatest()}
            >
              {t("games.modInstall.install", { version: latest.version })}
            </Btn>
          )}
          {latest && (state === "update" || state === "breaking") && (
            <Btn
              variant="accent"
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
          {install.installed && (
            <Btn disabled={busy} onClick={() => setAsking("remove")}>
              {t("common.remove")}
            </Btn>
          )}
        </>
      )}

      {folder && (
        <p className={styles.join}>
          <span className={styles.folder}>{folder}</span>{" "}
          <button
            type="button"
            className={styles.text_button}
            onClick={pickFolder}
          >
            {t("games.modInstall.changeFolder")}
          </button>
        </p>
      )}
      {!latest && state !== "folder" && (
        <p className={styles.join}>{t("games.modInstall.offline")}</p>
      )}
      {target && latest && (
        <p className={styles.join}>
          {t("games.modInstall.forMinecraft", {
            version: latest.version,
            minecraft: target,
          })}
        </p>
      )}
      {game === "minecraft" && !install.installed && (
        <p className={styles.join}>{t("games.modInstall.fabric")}</p>
      )}
      {error && (
        <p className={styles.pair_error} role="alert">
          {error}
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
    </div>
  );
}
