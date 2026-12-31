import { listOf } from "@/common/i18n";
import { CatalogOverlay } from "@/common/schemas";
import {
  APP_EVENTS,
  APP_EVENTS_RESPONSE,
  FEEDBACK_CODES,
  ModInstall,
} from "@/common/types";
import { compareVersions, minecraftVersion } from "@/common/util";
import { createStack, replyFailure } from "@/helper/events";
import { AppFailure, saveFailure } from "@/helper/feedback";
import { modName } from "@/helper/games";
import { language, t } from "@/helper/i18n";
import Logger from "@/logger";
import { ModUpdates } from "@/services/games/install";
import { OverlayUpdates } from "@/services/overlay";
import { AppHandlerVariables } from "@/types";

const events = createStack("system");

// Update notices repeat on every check, once a day is enough.
const UPDATE_NOTICE_MS = 24 * 60 * 60 * 1000;

events.push(
  APP_EVENTS.GET_UPDATE_STATUS,
  ({ updaterService }, e) => {
    e.reply(APP_EVENTS_RESPONSE.UPDATE_STATUS, updaterService.getStatus());
  },
  { notify: false },
);

// The status that follows is pushed with UPDATE_STATUS.
events.push(
  APP_EVENTS.CHECK_UPDATES,
  async ({ updaterService }, e) => {
    const res = await updaterService.check();
    if (!res.success) {
      throw new AppFailure(
        FEEDBACK_CODES.UPDATE_CHECK_FAILED,
        t("main.updates.checkFailed"),
        { level: "warning", logged: true, cause: res.error },
      );
    }
    e.reply(APP_EVENTS_RESPONSE.CHECK_UPDATES, { success: true });
  },
  {
    // About shows the failure
    notify: false,
    failure: {
      code: FEEDBACK_CODES.UPDATE_CHECK_FAILED,
      message: "main.failure.checkUpdates",
    },
    onError: replyFailure(APP_EVENTS_RESPONSE.CHECK_UPDATES),
  },
);

events.push(
  APP_EVENTS.INSTALL_UPDATE,
  async ({ updaterService, storeManagerService, shell }) => {
    // The next start checks it installed. install() waits for this save, and
    // a failed one was logged by the store.
    const status = updaterService.getStatus();
    if (status.state === "ready")
      void storeManagerService.updateSettings({
        installingVersion: status.version,
      });
    const res = updaterService.install();
    if (!res.success) {
      throw new AppFailure(
        FEEDBACK_CODES.UPDATE_INSTALL_FAILED,
        t("main.updates.notReady"),
        { level: "warning", cause: res.error },
      );
    }
    if (res.data) await shell.openExternal(res.data.url);
  },
  {
    failure: {
      code: FEEDBACK_CODES.UPDATE_INSTALL_FAILED,
      message: "main.failure.installUpdate",
    },
  },
);

// Updates are found in the background, so main tells the user about them.
export const initUpdater = async ({
  updaterService: updater,
  win,
  notifier,
}: AppHandlerVariables) => {
  await updater.initialize({
    onStatus: (status) => {
      if (!win.isDestroyed()) {
        win.webContents.send(APP_EVENTS_RESPONSE.UPDATE_STATUS, status);
      }
    },
    onUpdate: (status) => {
      const options = {
        key: `update:${status.version}`,
        windowMs: UPDATE_NOTICE_MS,
      };
      if (status.state === "ready") {
        notifier.info(
          "system",
          FEEDBACK_CODES.UPDATE_READY,
          t("main.init.updateReady", { version: status.version }),
          options,
        );
      } else {
        notifier.info(
          "system",
          FEEDBACK_CODES.UPDATE_AVAILABLE,
          t("main.init.updateAvailable", { version: status.version }),
          options,
        );
      }
    },
    onDownloadFailed: () => {
      notifier.warn(
        "system",
        FEEDBACK_CODES.UPDATE_DOWNLOAD_FAILED,
        t("main.init.updateDownloadFailed"),
        { windowMs: UPDATE_NOTICE_MS },
      );
    },
  });
};

// Official overlays update in the background, so main tells the user what
// changed and what waits for them.
export const reportOverlayUpdates = (
  { overlayService, win, notifier }: AppHandlerVariables,
  { updated, breaking, failed, saved }: OverlayUpdates,
) => {
  const names = (entries: CatalogOverlay[]) =>
    listOf(
      language(),
      entries.map((o) => o.name),
    );

  if (updated.length > 0) {
    // Pages showing the overlays get the new versions
    if (!win.isDestroyed()) {
      win.webContents.send(APP_EVENTS_RESPONSE.GET_OVERLAYS, {
        success: true,
        data: overlayService.getOverlays(),
      });
    }
    notifier.info(
      "overlays",
      FEEDBACK_CODES.OVERLAYS_UPDATED,
      t("main.overlays.autoUpdated", {
        count: updated.length,
        names: names(updated),
      }),
    );
  }
  // Once a day each, as every pass finds them again
  for (const { id, name, version } of breaking) {
    notifier.info(
      "overlays",
      FEEDBACK_CODES.OVERLAY_UPDATE_WAITING,
      t("main.overlays.updateWaiting", {
        name,
        version,
        official: t("overlays.official.title"),
      }),
      { key: `overlay-update:${id}@${version}`, windowMs: UPDATE_NOTICE_MS },
    );
  }
  // installFromCatalog logged why
  if (failed.length > 0) {
    notifier.warn(
      "overlays",
      FEEDBACK_CODES.OVERLAY_UPDATE_FAILED,
      t("main.overlays.autoUpdateFailed", {
        count: failed.length,
        names: names(failed),
      }),
      // Its own key, so a failed Update click still gets its notice
      { key: "overlay-update:failed", windowMs: UPDATE_NOTICE_MS },
    );
  }
  if (!saved) notifier.report({ source: "overlays", error: saveFailure() });
};

// Game mods update in the background too, so main tells the user what
// changed and what waits for them, as for the overlays.
export const reportModUpdates = async (
  { modInstallService, win, notifier }: AppHandlerVariables,
  { updated, breaking, waiting, failed }: ModUpdates,
) => {
  const names = (mods: ModInstall[]) =>
    listOf(
      language(),
      mods.map((m) => modName(m.game)),
    );
  const games = t("nav.games");

  if (updated.length > 0) {
    notifier.info(
      "games",
      FEEDBACK_CODES.MODS_UPDATED,
      t("main.mods.autoUpdated", {
        count: updated.length,
        names: names(updated),
      }),
    );
    // The Games page gets the new versions
    const data = await modInstallService.statuses();
    if (!win.isDestroyed()) {
      win.webContents.send(APP_EVENTS_RESPONSE.MOD_INSTALLS, {
        success: true,
        data,
      });
    }
  }
  // Once a day each, as every pass finds them again
  for (const { game, latest } of breaking) {
    const version = latest?.version ?? "";
    notifier.info(
      "games",
      FEEDBACK_CODES.MOD_UPDATE_WAITING,
      t("main.mods.updateWaiting", { game: modName(game), version, games }),
      { key: `mod-update:${game}@${version}`, windowMs: UPDATE_NOTICE_MS },
    );
  }
  for (const { game, latest } of waiting) {
    const version = latest?.version ?? "";
    notifier.info(
      "games",
      FEEDBACK_CODES.MOD_UPDATE_WAITING,
      t("main.mods.minecraftWaiting", {
        version,
        minecraft: minecraftVersion(latest?.minecraft ?? ""),
        games,
      }),
      { key: `mod-update:${game}@${version}`, windowMs: UPDATE_NOTICE_MS },
    );
  }
  // install logged why
  if (failed.length > 0) {
    notifier.warn(
      "games",
      FEEDBACK_CODES.MOD_UPDATE_FAILED,
      t("main.mods.autoUpdateFailed", {
        count: failed.length,
        names: names(failed),
      }),
      { key: "mod-update:failed", windowMs: UPDATE_NOTICE_MS },
    );
  }
};

// The update Tokio restarted to install last run. When Tokio is still on an
// older version, Windows likely refused the unsigned installer: the update
// button then downloads it, since restarting would fail the same way.
export function installCheck({
  app,
  storeManagerService,
  updaterService,
  pathManagerService,
  notifier,
}: AppHandlerVariables) {
  const installing = storeManagerService.getSettings().installingVersion;
  if (!installing) return;
  // A failed save was logged, and the check repeats on the next start
  void storeManagerService.updateSettings({ installingVersion: "" });
  const version = app.getVersion();
  // That version, or a newer one the streamer installed by hand
  if (compareVersions(version, installing) >= 0) return;
  Logger.warn(
    `<Updater> The update to ${installing} didn't install: Tokio is still on ${version}.`,
    pathManagerService.files.logs.system,
  );
  notifier.warn(
    "system",
    FEEDBACK_CODES.UPDATE_NOT_INSTALLED,
    t("main.init.updateNotInstalled", { version: installing }),
  );
  updaterService.markManual(installing);
}

export default events;
