import { REPORT_LOGS } from "@/common/util";
import { language } from "@/helper/i18n";
import { openOutside, stayOnPage } from "@/helper/network";
import Logger from "@/logger";
import { createWindow } from "@/services/music/common";
import { app, WebContentsView, type BrowserWindow } from "electron";
import { join } from "node:path";

const SITE = "https://tokio.ialfaro.com";

const onSite = (url?: string) => !!url && URL.parse(url)?.origin === SITE;

// The site's languages besides English, which is at its root
const SITE_LANGUAGES = ["es", "pt"];

// The website's page with the report form alone. In Tokio's language, or in
// English where the site doesn't have it.
const reportPage = () => {
  const [base] = language().split("-");
  const path = SITE_LANGUAGES.includes(base) ? `/${base}` : "";
  return `${SITE}${path}/report/app/?version=${app.getVersion()}`;
};

let opened: BrowserWindow | null = null;

/**
 * Opens the report form in a window of its own, as the music players', or
 * brings the open one to the front. Nothing else ever opens in it. Rejects
 * when the page can't load. Tokio never sends a report itself: see
 * `.claude/rules/report.md`.
 */
export async function openReport(
  logsFolder: string,
  logFile: () => string | undefined,
): Promise<void> {
  if (opened) {
    if (opened.isMinimized()) opened.restore();
    opened.focus();
    return;
  }

  const view = new WebContentsView({
    webPreferences: {
      partition: "report",
      preload: join(__dirname, "../preload/report.cjs"),
    },
  });
  // Ink, as the page: a white window would flash until it loads
  view.setBackgroundColor("#121212");
  const { webContents } = view;
  const win = (opened = createWindow(view, logFile, {
    width: 1000,
    height: 700,
  }));

  webContents.ipc.handle(REPORT_LOGS, ({ senderFrame }) => {
    if (!onSite(senderFrame?.url)) throw new Error("Not the report page.");
    return Logger.report(logsFolder);
  });
  stayOnPage(webContents, openOutside);
  win.on("close", () => {
    opened = null;
    // A closed window leaves its views' pages running
    if (!webContents.isDestroyed()) webContents.close();
  });

  win.show();
  try {
    await new Promise<void>((resolve, reject) => {
      // Before it draws: the site's own "not found" leads to all its pages
      webContents.once("did-navigate", (_event, _url, status) => {
        if (status >= 400) reject(new Error(`The page answered ${status}.`));
      });
      webContents.loadURL(reportPage()).then(resolve, reject);
    });
  } catch (error) {
    // Closed before it loaded
    if (opened !== win) return;
    win.close();
    throw error;
  }
}
