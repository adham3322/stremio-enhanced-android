// What the upscaler's panel offers and says (upscaler.ts)
import type { PlayerPrefs, UpscalerLevel } from "./host/prefs";

export interface Choice<T> { value: T; label: string }
export const LEVELS: Array<Choice<UpscalerLevel>> = [{ value: "off", label: "Off" }, { value: "small", label: "FSRCNNX" }, { value: "large", label: "FSRCNNX Large" }];
export const TARGETS: Array<Choice<number>> = [{ value: 0, label: "Screen" }, { value: 1080, label: "1080p" }, { value: 1440, label: "1440p" }, { value: 2160, label: "4K" }];
export const YOUTUBE: Array<Choice<number>> = [{ value: 0, label: "Auto" }, ...[480, 720, 1080, 1440].map((value) => ({ value, label: `${value}p` })), { value: 2160, label: "4K" }];
export const SHARPNESS: Array<Choice<number>> = [{ value: 0, label: "Off" }, { value: 30, label: "Low" }, { value: 60, label: "Medium" }, { value: 100, label: "High" }];
export const SPEECH: Array<Choice<number>> = ["Off", "Low", "Medium", "High"].map((label, value) => ({ value, label }));   // as in ClearSpeech.kt
export const SYNC: Array<Choice<boolean>> = [{ value: true, label: "On" }, { value: false, label: "Off" }];
export const COMPARE: Array<Choice<boolean>> = [{ value: false, label: "Off" }, { value: true, label: "Side by side" }];
export const LIMITS: Array<Choice<boolean>> = [{ value: false, label: "On" }, { value: true, label: "Off" }];
export const labelOf = (level: string) => LEVELS.find((l) => l.value === level)?.label ?? level;

/** "FSRCNNX + sharpness", or null if the film is as it was */
export const doneTo = (s: Pick<Now, "now" | "sharp">) => [s.now === "off" ? "" : labelOf(s.now), s.sharp ? "sharpness" : ""].filter(Boolean).join(" + ").replace(/^s/, "S") || null;

export interface Now { now: string; sharp: number; width: number; height: number; outWidth: number; outHeight: number; dropped: number; steps: string; screen: number; screenMost: number; speech: number; channels?: number }
const LEAST = 1.3;   // as in Upscaler.kt
/** What the panel says about the video that plays. */
export function explain(s: Now, p: Pick<PlayerPrefs, "upscaler" | "upscaleTo" | "upscalerExact" | "sharpness" | "speech">, tv = false): string[] {
    if (!s.width || !s.outWidth) return ["Waiting for the video"];
    const out = [`Video ${s.width} × ${s.height}, drawn at ${s.outWidth} × ${s.outHeight}`], to = p.upscaleTo === 2160 ? "4K" : `${p.upscaleTo}p`;
    if (s.now !== "off") {
        out.push(/^[1-9]/.test(s.steps) ? `${labelOf(s.now)} is upscaling: ${s.steps}` : `${labelOf(s.now)} hasn't drawn anything yet`);
        if (s.now !== p.upscaler && !p.upscalerExact) out.push(`Automatic limits took ${labelOf(s.now)} instead of ${labelOf(p.upscaler)}`);
    } else if (p.upscaler !== "off") out.push(Math.min(s.outWidth / s.width, s.outHeight / s.height) <= LEAST
        ? "Not upscaling: the video is already about as large as what this screen shows" : "Not upscaling: too heavy for this device");
    if (p.sharpness) out.push(s.sharp ? `Sharpness: ${SHARPNESS.find((c) => c.value === s.sharp)?.label ?? `${s.sharp}%`}`
        : Math.min(s.outWidth / s.width, s.outHeight / s.height) < 0.9 ? "Not sharpened: the video is larger than the screen" : "Not sharpened yet, or too heavy for this device");
    if (p.speech) out.push(!s.speech ? "Clear speech: not working on this sound" : `Clear speech: ${SPEECH[s.speech]?.label ?? s.speech}${s.channels && s.channels >= 6 ? ", from the surround sound's own channel for voices" : ""}`);
    out.push(`Frames left out: ${s.dropped}`);
    if (s.screen && p.upscaleTo > s.screen) out.push(s.screenMost >= p.upscaleTo ? `The screen now gets ${s.screen}p. Set ${to} in the device's display settings to see more`
        : p.upscalerExact ? `This screen only shows ${s.screen}p: ${to} is made smaller again, and you won't see a difference` : `This screen only shows ${s.screen}p, so no more than that is drawn`);
    else if (tv && s.outHeight > 1080) out.push("Many TV boxes show apps in 1080p, also on a 4K TV. Then this makes no difference");
    return out;
}
