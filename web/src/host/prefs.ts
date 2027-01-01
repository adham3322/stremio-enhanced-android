// The player's own settings, next to the plugins on disk
import { boot } from "../native";
import { existsSync, readFileSync, writeFileSync, ROOT } from "../shims/fs";

const FILE = ROOT + "player-settings.json";
export type UpscalerLevel = "off" | "light" | "best";
export interface PlayerPrefs {
    chapterMarkers: boolean; aspectRatio: string; decoder: "auto" | "software"; landscape: boolean; pip: boolean; background: boolean;
    upscaler: UpscalerLevel; upscaleTo: number; upscalerSharpness: number; upscalerExact: boolean; addonUpdates: boolean; addonsCheckedAt: number;
}
const DEFAULTS: PlayerPrefs = {
    chapterMarkers: true, aspectRatio: "default", decoder: "auto", landscape: true, pip: true, background: false,
    addonUpdates: false, addonsCheckedAt: 0,
    upscaleTo: 0, upscalerSharpness: 80, upscalerExact: false,   // 0: as the screen
    upscaler: boot.app.device === "tv" ? "light" : "best",   // a TV box has a much smaller graphics chip than a phone
};

function read(): PlayerPrefs {
    try { return existsSync(FILE) ? { ...DEFAULTS, ...JSON.parse(readFileSync(FILE)) } : { ...DEFAULTS }; } catch { return { ...DEFAULTS }; }
}
export const prefs = read();
const listeners: Array<() => void> = [];
export const onPrefs = (fn: () => void) => void listeners.push(fn);
export function setPref<K extends keyof PlayerPrefs>(key: K, value: PlayerPrefs[K]): void {
    prefs[key] = value;
    writeFileSync(FILE, JSON.stringify(prefs, null, 2));
    for (const fn of listeners) fn();
}
