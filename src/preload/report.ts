import { contextBridge, ipcRenderer } from "electron";
// Relative: the preload's build has no aliases
import { REPORT_LOGS } from "../common/util/constants/app";

// What the website's report page gets in Tokio's report window. Released
// Tokios keep opening the newest page, so this only changes together with it.
contextBridge.exposeInMainWorld("tokio", {
  logs: () => ipcRenderer.invoke(REPORT_LOGS),
});
