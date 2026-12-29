import { APP_EVENTS, APP_EVENTS_RESPONSE } from "@/common/types";
import config from "@/config";
import { Notifier } from "@/helper/feedback";
import { t } from "@/helper/i18n";
import {
  framePermitted,
  isOverlayURL,
  logPageErrors,
  openLinksOutside,
  reloadWhenGone,
  stayOnPage,
} from "@/helper/network";
import { windowShown } from "@/helper/window";
import { AlertsService } from "@/services/alerts";
import { ConnectorService } from "@/services/connector";
import { ControlsService } from "@/services/controls";
import { FansService } from "@/services/fans";
import { GamesService } from "@/services/games";
import { ModInstallService } from "@/services/games/install";
import { HistoryService } from "@/services/history";
import { JSONManagerService } from "@/services/json";
import { LicensesService } from "@/services/licenses";
import { LiveService } from "@/services/live";
import { MusicService } from "@/services/music";
import { OverlayService } from "@/services/overlay";
import { PathManagerService } from "@/services/path";
import { RatesService } from "@/services/rates";
import { ServerService } from "@/services/server";
import { StoreManagerService } from "@/services/store";
import { StudioService } from "@/services/studio";
import { TimerService } from "@/services/timer";
import { PollsService } from "@/services/polls";
import { TranslationService } from "@/services/translation";
import { TrayService } from "@/services/tray";
import { TTSService } from "@/services/tts";
import { UpdaterService } from "@/services/updater";
import { URLManagerService } from "@/services/url";
import { YAMLManagerService } from "@/services/yaml";
import { AppHandlerVariables, CustomBrowserWindow } from "@/types";
import {
  BrowserWindow,
  Notification,
  type App,
  type IpcMain,
  type session as Session,
  type Shell,
} from "electron";
import { setTimeout as sleep } from "node:timers/promises";

// Least time the splash stays on screen, so a fast start doesn't flash it
const SPLASH_MIN_MS = 2000;

// Handler adds invoke, which needs the stack init gets
type AppHandlerDeps = Omit<AppHandlerVariables, "invoke">;

export class AppHandler implements AppHandlerDeps {
  public readonly app: App;
  // Shown once a run, and kept: a collected notification loses its click
  private _stillRunning: Notification | null = null;
  public readonly win: CustomBrowserWindow;
  public readonly splash: BrowserWindow;
  public readonly ipcMain: IpcMain;
  public readonly shell: Shell;
  public readonly session: typeof Session;
  public readonly connectorService: ConnectorService;
  public readonly ttsService: TTSService;
  public readonly musicService: MusicService;
  public readonly serverService: ServerService;
  public readonly overlayService: OverlayService;
  // Handlers read the ignored ones through AppServices, which fallow can't follow
  // fallow-ignore-next-line unused-class-member
  public readonly urlManagerService: URLManagerService;
  // fallow-ignore-next-line unused-class-member
  public readonly jsonManagerService: JSONManagerService;
  // fallow-ignore-next-line unused-class-member
  public readonly yamlManagerService: YAMLManagerService;
  public readonly storeManagerService: StoreManagerService;
  public readonly pathManagerService: PathManagerService;
  public readonly alertsService: AlertsService;
  // fallow-ignore-next-line unused-class-member
  public readonly licensesService: LicensesService;
  public readonly updaterService: UpdaterService;
  public readonly liveService: LiveService;
  public readonly timerService: TimerService;
  public readonly pollsService: PollsService;
  public readonly fansService: FansService;
  public readonly historyService: HistoryService;
  public readonly gamesService: GamesService;
  public readonly modInstallService: ModInstallService;
  public readonly studioService: StudioService;
  public readonly trayService: TrayService;
  public readonly translationService: TranslationService;
  public readonly controlsService: ControlsService;
  public readonly ratesService: RatesService;
  public readonly notifier: Notifier;

  constructor(deps: AppHandlerDeps) {
    Object.assign(this, deps);
  }

  public async initApp() {
    this.initSession();
    this.initSplash();
    this.initWindow();
  }

  /**
   * Shows the splash until the renderer has drawn the app and sends
   * SHOW_WINDOW, then swaps it for the main window.
   */
  private initSplash() {
    let shownAt = Date.now();
    // StrictMode sends SHOW_WINDOW twice
    let requested = false;
    let revealed = false;

    this.splash.once("ready-to-show", () => {
      shownAt = Date.now();
      this.splash.show();
    });

    // Closing the splash quits, as the app hasn't shown yet. Closing the
    // window would only hide it once LOAD_APP turned the tray on.
    this.splash.on("closed", () => {
      if (!revealed) this.app.quit();
    });

    this.ipcMain.on(APP_EVENTS.SHOW_WINDOW, async () => {
      if (requested) return;
      requested = true;

      const wait = SPLASH_MIN_MS - (Date.now() - shownAt);
      if (wait > 0) await sleep(wait);

      // The splash was closed meanwhile, so the app is quitting
      if (this.splash.isDestroyed()) return;
      revealed = true;
      this.win.show();
      this.splash.close();
    });
  }

  private initWindow() {
    stayOnPage(this.win.webContents);
    openLinksOutside(this.win.webContents);
    // It plays every sound, so a crash would silence the LIVE
    reloadWhenGone(
      this.win.webContents,
      () => this.pathManagerService.files?.logs.system,
    );
    logPageErrors(
      this.win.webContents,
      "Window",
      () => this.pathManagerService.files?.logs.system,
    );

    this.ipcMain.on(APP_EVENTS.MINIMIZE_WINDOW, () => {
      this.win.minimize();
    });

    this.ipcMain.on(APP_EVENTS.MAXIMIZE_WINDOW, () => {
      if (this.win.isMaximized()) {
        this.win.unmaximize();
      } else {
        this.win.maximize();
      }
    });

    const sendState = () => {
      this.win.webContents.send(APP_EVENTS_RESPONSE.RESIZE_WINDOW, {
        state: this.win.isNormal() ? "normal" : "maximized",
      });
    };
    this.win.on("resize", sendState);
    // The title bar asks when it mounts, after a reload too
    this.ipcMain.on(APP_EVENTS.GET_WINDOW_STATE, sendState);

    // Never throttled in the background, the page can't tell on its own
    const shown = windowShown(this.win);
    const sendShown = () => {
      this.win.webContents.send(APP_EVENTS_RESPONSE.WINDOW_SHOWN, {
        shown: shown.isShown(),
      });
    };
    shown.onChange(sendShown);
    // Layout asks when it mounts, after a reload in the tray too
    this.ipcMain.on(APP_EVENTS.GET_WINDOW_SHOWN, sendShown);

    // Every quit (the tray, Cmd+Q, an update) goes through app.quit, which
    // lets the window close
    let quitting = false;
    this.app.on("before-quit", () => {
      quitting = true;
    });

    // With the tray on, closing hides it, and the LIVE, sounds and overlays
    // carry on
    this.win.on("close", (event) => {
      if (!quitting && this.trayService.isEnabled()) {
        event.preventDefault();
        this.win.hide();
        // Desktops without a tray host (GNOME) show no icon to bring it back
        if (process.platform === "linux" && !this._stillRunning) {
          this.stillRunningNotice();
        }
        return;
      }
      BrowserWindow.getAllWindows().forEach((window) => {
        window.close();
      });
    });

    this.ipcMain.on(APP_EVENTS.CLOSE_WINDOW, () => {
      this.win.close();
    });

    // A second launch quits (see main) and brings this one to the front, as
    // do the tray and, on macOS, the Dock
    this.trayService.onOpen(() => this.bringToFront());
    this.app.on("second-instance", () => this.bringToFront());
    this.app.on("activate", () => this.bringToFront());
  }

  private stillRunningNotice() {
    if (!Notification.isSupported()) return;
    const notice = (this._stillRunning = new Notification({
      title: t("main.app.stillRunning.title"),
      body: t("main.app.stillRunning.body", {
        settings: t("nav.settings"),
        tray: t("settings.tray.title"),
      }),
    }));
    notice.on("click", () => this.bringToFront());
    notice.show();
  }

  // The splash while the app loads, then the app, also out of the tray
  private bringToFront() {
    const front = this.splash.isDestroyed() ? this.win : this.splash;
    if (front.isDestroyed()) return;
    if (front.isMinimized()) front.restore();
    front.show();
    front.focus();
  }

  private initSession() {
    const csp = this.app.isPackaged ? config.CSP.prod : config.CSP.dev;
    const { defaultSession } = this.session;
    // Web pages Overlay Studio frames get no camera, microphone or the rest
    defaultSession.setPermissionRequestHandler(
      (_contents, _permission, callback, details) =>
        callback(framePermitted(details)),
    );
    defaultSession.setPermissionCheckHandler(
      (_contents, _permission, _origin, details) => framePermitted(details),
    );
    this.session.defaultSession.webRequest.onBeforeRequest(
      config.URL_FILTER,
      (details, callback) => {
        if (details.resourceType === "webSocket") {
          callback({ cancel: true });
          return;
        }
        callback({ cancel: false });
      },
    );

    this.session.defaultSession.webRequest.onHeadersReceived(
      (details, callback) => {
        // Overlays run without a CSP, as in OBS, so they can use inline
        // scripts and load scripts, styles and fonts from the network. The
        // CSP is for the app's own pages, its main frames: Tokio has no
        // frames but overlays and the web pages Overlay Studio shows, whose
        // documents and workers keep their own.
        if (details.resourceType !== "mainFrame" || isOverlayURL(details.url)) {
          callback({ responseHeaders: details.responseHeaders });
          return;
        }
        callback({
          responseHeaders: {
            ...details.responseHeaders,
            "Content-Security-Policy": [csp],
          },
        });
      },
    );
  }
}
