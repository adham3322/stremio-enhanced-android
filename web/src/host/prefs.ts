// The player's own settings, next to the plugins on disk
import { existsSync, readFileSync, writeFileSync, ROOT } from "../shims/fs";

const FILE = ROOT + "player-settings.json";
export type UpscalerLevel = "off" | "small" | "large";
export interface PlayerPrefs {
    chapterMarkers: boolean; aspectRatio: string; decoder: "auto" | "software"; landscape: boolean; pip: boolean; background: boolean;
    upscaler: UpscalerLevel; upscaleTo: number; upscalerExact: boolean; sharpness: number; youtubeQuality: number; speech: number; subtitleSync: boolean; arabicFor: string[]; addonUpdates: boolean; addonsCheckedAt: number;
}
const DEFAULTS: PlayerPrefs = {
    chapterMarkers: true, aspectRatio: "default", decoder: "auto", landscape: true, pip: true, background: false,
    addonUpdates: false, addonsCheckedAt: 0,
    upscaler: "small", upscaleTo: 0, upscalerExact: false,   // 0: as the screen
    sharpness: 0,        // in percent
    youtubeQuality: 0,   // in lines. 0: as YouTube likes
    speech: 0,           // as in ClearSpeech.kt
    subtitleSync: true,
    arabicFor: [],       // accounts whose subtitles were set to Arabic once (core.ts)
};

function read(): PlayerPrefs {
    try {
        const saved = existsSync(FILE) ? JSON.parse(readFileSync(FILE)) : {};
        // "best" was the small network before there was a large one, and "light" another upscaler
        if (saved.upscaler === "light" || saved.upscaler === "best") saved.upscaler = "small";
        return { ...DEFAULTS, ...saved };
    } catch { return { ...DEFAULTS }; }
}
export const prefs = read();
const listeners: Array<() => void> = [];
export const onPrefs = (fn: () => void) => void listeners.push(fn);
/** For this film only: the left half without the upscaler, to compare. */
export const session = { compare: false };
export function setCompare(on: boolean): void {
    if (session.compare === on) return;
    session.compare = on;
    for (const fn of listeners) fn();
}
export function setPref<K extends keyof PlayerPrefs>(key: K, value: PlayerPrefs[K]): void {
    prefs[key] = value;
    writeFileSync(FILE, JSON.stringify(prefs, null, 2));
    for (const fn of listeners) fn();
}
