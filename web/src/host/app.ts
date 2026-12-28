// The rest of what upstream's desktop side answers
import { IPC_CHANNELS } from "@enhanced/constants/index";
import { setupPluginAlertAPI } from "@enhanced/controllers/api/AlertApiController";
import { setupPluginSettingsAPI } from "@enhanced/controllers/api/SettingsApiController";
import { ipcMain } from "../shims/electron";

const unsupported = () => { throw new Error("Downloads aren't available on Android yet"); };

export function setupApp() {
    setupPluginSettingsAPI();
    setupPluginAlertAPI();
    ipcMain.handle(IPC_CHANNELS.GET_TRANSPARENCY_STATUS, () => false);
    for (const c of ["GET_DOWNLOADS", "GET_ALL_DOWNLOADED", "GET_DOWNLOADED", "SCAN_IMPORTABLE"] as const) ipcMain.handle(IPC_CHANNELS[c], () => []);
    for (const c of ["GET_DOWNLOADS_PATH", "GET_LIBRARY_SERVER_URL", "CHOOSE_DOWNLOAD_FOLDER", "GET_DISK_SPACE"] as const) ipcMain.handle(IPC_CHANNELS[c], () => null);
    for (const c of ["ENQUEUE_DOWNLOADS", "RETRY_DOWNLOAD", "IMPORT_DOWNLOADED"] as const) ipcMain.handle(IPC_CHANNELS[c], unsupported);
    for (const c of ["CANCEL_DOWNLOAD", "SHOW_DOWNLOAD", "DELETE_DOWNLOADED"] as const) ipcMain.handle(IPC_CHANNELS[c], () => false);
}
