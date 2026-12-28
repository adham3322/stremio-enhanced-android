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
    const answer = (channels: string[], fn: () => unknown) => channels.forEach((c) => ipcMain.handle(IPC_CHANNELS[c], fn));
    answer(["GET_DOWNLOADS", "GET_ALL_DOWNLOADED", "GET_DOWNLOADED", "SCAN_IMPORTABLE"], () => []);
    answer(["GET_DOWNLOADS_PATH", "GET_LIBRARY_SERVER_URL", "CHOOSE_DOWNLOAD_FOLDER", "GET_DISK_SPACE"], () => null);
    answer(["ENQUEUE_DOWNLOADS", "RETRY_DOWNLOAD", "IMPORT_DOWNLOADED"], unsupported);
    answer(["CANCEL_DOWNLOAD", "SHOW_DOWNLOAD", "DELETE_DOWNLOADED"], () => false);
}
