// The player's own settings, next to the plugins on disk
import { existsSync, readFileSync, writeFileSync, ROOT } from "../shims/fs";

const FILE = ROOT + "player-settings.json";
export interface PlayerPrefs {
    chapterMarkers: boolean; aspectRatio: string; decoder: "auto" | "software"; landscape: boolean; pip: boolean; background: boolean;
}
const DEFAULTS: PlayerPrefs = { chapterMarkers: true, aspectRatio: "default", decoder: "auto", landscape: true, pip: true, background: false };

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
