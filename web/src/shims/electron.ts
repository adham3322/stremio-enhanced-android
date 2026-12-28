// Electron's renderer and main sides in one place: channels are answered by the handlers in host/
import { tell } from "../native";

type Handler = (event: any, ...args: any[]) => unknown;
const handlers = new Map<string, Handler>();
const mainListeners = new Map<string, Handler[]>();
const pageListeners = new Map<string, Handler[]>();
const add = (map: Map<string, Handler[]>, channel: string, fn: Handler) => void map.set(channel, [...(map.get(channel) ?? []), fn]);

export function sendToPage(channel: string, ...args: unknown[]): void {
    for (const fn of pageListeners.get(channel) ?? []) {
        try { fn({}, ...args); } catch (e) { console.error(`[Android] ${channel} listener failed:`, e); }
    }
}
const event = () => ({ sender: { send: sendToPage }, returnValue: undefined as unknown });

export const ipcMain = {
    handle: (channel: string, fn: Handler) => void handlers.set(channel, fn),
    on: (channel: string, fn: Handler) => add(mainListeners, channel, fn),
};
export const ipcRenderer = {
    async invoke(channel: string, ...args: unknown[]) {
        const fn = handlers.get(channel);
        if (!fn) throw new Error(`Not available on Android: ${channel}`);
        return fn(event(), ...args);
    },
    send(channel: string, ...args: unknown[]) {
        for (const fn of mainListeners.get(channel) ?? []) fn(event(), ...args);
    },
    sendSync(channel: string, ...args: unknown[]) {
        const e = event();
        for (const fn of mainListeners.get(channel) ?? []) fn(e, ...args);
        return e.returnValue;
    },
    on: (channel: string, fn: Handler) => add(pageListeners, channel, fn),
    removeListener: (channel: string, fn: Handler) => void pageListeners.set(channel, (pageListeners.get(channel) ?? []).filter((f) => f !== fn)),
    removeAllListeners: (channel: string) => void pageListeners.delete(channel),
};

export const contextBridge = { exposeInMainWorld: (name: string, api: unknown) => void ((window as any)[name] = api) };
export const webFrame = { executeJavaScript: async (code: string) => (0, eval)(code) };
export const sharedTexture = undefined;

export const shell = {
    openExternal: async (url: string) => tell("ui.open", url),
    // "Open Plugins Folder" and "Open Themes Folder": there is no folder to show, so it adds a file instead
    openPath: async (path: string) => { tell("ui.pickMod", path.endsWith("themes") ? "theme" : "plugin"); return ""; },
};
export const dialog = {
    async showMessageBox(o: { title?: string; message: string; buttons?: string[]; cancelId?: number }) {
        const { showMessage } = await import("../host/dialog");
        return { response: await showMessage(o.title ?? "", o.message, o.buttons?.length ? o.buttons : ["OK"], o.cancelId ?? 0) };
    },
};
export class BrowserWindow {}
export const app = undefined;
