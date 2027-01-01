// The upscaler's button and panel in the player. The same choices are in the settings (settings/player.ts), and the app does the work
// (Upscaler.kt)
import Helpers from "@enhanced/utils/Helpers";
import { call, on } from "./native";
import { onDraw } from "./page";
import { inPlayer, playerBox } from "./player";
import { onPrefs, prefs, setPref, type PlayerPrefs, type UpscalerLevel } from "./host/prefs";

interface Choice<T> { value: T; label: string }
export const LEVELS: Array<Choice<UpscalerLevel>> = [{ value: "off", label: "Off" }, { value: "light", label: "Light" }, { value: "best", label: "Best" }];
export const TARGETS: Array<Choice<number>> = [{ value: 0, label: "Screen" }, { value: 1080, label: "1080p" }, { value: 1440, label: "1440p" }, { value: 2160, label: "4K" }];
export const SHARPNESS: Array<Choice<number>> = [{ value: 0, label: "0%" }, { value: 40, label: "40%" }, { value: 80, label: "80%" }, { value: 100, label: "100%" }];
const LIMITS: Array<Choice<boolean>> = [{ value: false, label: "On" }, { value: true, label: "Off" }];
export const labelOf = (level: string) => LEVELS.find((l) => l.value === level)?.label ?? level;

const ID = "enhanced-upscaler";
const ICON = '<svg viewBox="0 0 512 512" fill="none" stroke="currentColor" stroke-width="34" stroke-linecap="round" stroke-linejoin="round">'
    + '<path d="M300 76h136v136M436 76 292 220M212 436H76V300M76 436l144-144"/></svg>';
const CLOSE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 4l16 16M20 4L4 20"/></svg>';
const toast = (text: string) => void Helpers.createToast(ID, "Upscaler", text, "info", 3500);

export interface Now { now: string; width: number; height: number; outWidth: number; outHeight: number; dropped: number; steps: string; screen: number; screenMost: number }
/** What the panel says about the video that plays. */
export function explain(s: Now, p: Pick<PlayerPrefs, "upscaler" | "upscaleTo" | "upscalerExact">): string[] {
    if (!s.width || !s.outWidth) return ["Waiting for the video"];
    const out = [`Video ${s.width} × ${s.height}, drawn at ${s.outWidth} × ${s.outHeight}`];
    if (s.now !== "off") out.push(`${labelOf(s.now)} is working: ${s.steps}`);
    else if (p.upscaler !== "off") out.push(s.outHeight <= s.height * 1.05 && s.outWidth <= s.width * 1.05 ? "Nothing to do: the video is this large already" : "Not in use: too heavy for this device");
    if (s.now !== "off" && s.now !== p.upscaler && !p.upscalerExact) out.push(`Automatic limits took ${labelOf(s.now)} instead of ${labelOf(p.upscaler)}`);
    out.push(`Frames left out: ${s.dropped}`);
    if (s.screen && p.upscaleTo > s.screen) out.push(s.screenMost >= p.upscaleTo
        ? `The screen now gets ${s.screen}p. Set ${p.upscaleTo === 2160 ? "4K" : `${p.upscaleTo}p`} in the device's display settings to see all of it`
        : `This screen shows ${s.screen}p, so the picture is made smaller again to fit`);
    return out;
}

let panel: HTMLElement | null = null;
let asking: ReturnType<typeof setInterval> | undefined;
const redraw: Array<() => void> = [];

function row<K extends "upscaler" | "upscaleTo" | "upscalerSharpness" | "upscalerExact">(label: string, key: K, choices: Array<Choice<PlayerPrefs[K]>>, idle = () => false) {
    const out = document.createElement("div"), name = document.createElement("span"), list = document.createElement("div");
    out.className = "enhanced-row";
    name.textContent = label;
    const all = choices.map(({ value, label }) => {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = label;
        button.dataset.choice = `${key}:${value}`;
        button.addEventListener("click", () => setPref(key, value));
        list.append(button);
        return { button, value };
    });
    redraw.push(() => {
        out.classList.toggle("idle", idle());
        for (const { button, value } of all) { button.classList.toggle("selected", prefs[key] === value); button.setAttribute("aria-pressed", String(prefs[key] === value)); }
    });
    out.append(name, list);
    return out;
}

function closePanel() {
    clearInterval(asking);
    panel?.remove();
    panel = null;
    redraw.length = 0;
}

function openPanel() {
    const box = playerBox();
    if (!box) return;
    const made = panel = document.createElement("div");
    made.className = "enhanced-upscaler-menu-layer";
    const title = document.createElement("h3"), now = document.createElement("p"), close = document.createElement("button");
    title.textContent = "Upscaler";
    now.style.whiteSpace = "pre-line";
    close.type = "button";
    close.className = "enhanced-dismiss-button";
    close.setAttribute("aria-label", "Close");
    close.innerHTML = CLOSE;
    close.addEventListener("click", closePanel);
    made.append(title, now,
        row("Method", "upscaler", LEVELS), row("Upscale to", "upscaleTo", TARGETS, () => prefs.upscaler === "off"),
        row("Sharpness (Light only)", "upscalerSharpness", SHARPNESS, () => prefs.upscaler !== "light"),
        row("Automatic limits", "upscalerExact", LIMITS, () => prefs.upscaler === "off"), close);
    // a press in here isn't one on the film
    for (const type of ["click", "dblclick", "mousedown", "mouseup", "touchstart", "touchend", "pointerdown", "pointerup", "contextmenu"]) made.addEventListener(type, (e) => e.stopPropagation());
    for (const draw of redraw) draw();
    box.append(made);
    const ask = () => void call<Now>("mpv.upscaler.state").then((s) => { if (panel === made) now.textContent = explain(s, prefs).join("\n"); }, () => {});
    ask();
    asking = setInterval(() => made.isConnected ? ask() : closePanel(), 1000);
}

function draw(button: HTMLElement) {
    const title = `Upscaler: ${labelOf(prefs.upscaler)}`;
    if (button.title === title) return;
    button.title = title;
    button.style.opacity = prefs.upscaler === "off" ? "0.45" : "";
}

function addButton() {
    const bar = inPlayer() ? playerBox()?.querySelector<HTMLElement>('[class*="control-bar-buttons-container-"]') : null;
    if (!bar) return;
    let button = document.getElementById(ID);
    if (!button || !bar.contains(button)) {
        // Stremio's own look: the class of a button that is there
        const like = bar.querySelector<HTMLElement>('[class*="control-bar-button-"]');
        if (!like) return;
        button?.remove();
        button = document.createElement("div");
        button.id = ID;
        button.className = like.className.split(" ").filter((c) => c !== "disabled" && c !== "active").join(" ");
        button.tabIndex = -1;
        button.innerHTML = ICON;
        button.firstElementChild!.setAttribute("class", like.querySelector("svg")?.getAttribute("class") ?? "");
        button.addEventListener("click", (e) => { e.stopPropagation(); if (panel) closePanel(); else openPanel(); });
        bar.append(button);
    }
    draw(button);
}

export function setupUpscaler() {
    onDraw(addButton);
    window.addEventListener("hashchange", () => { closePanel(); addButton(); });
    onPrefs(() => { for (const draw of redraw) draw(); addButton(); });
    window.addEventListener("pointerdown", (e) => {
        const to = e.target as Node;
        if (panel && !panel.contains(to) && !document.getElementById(ID)?.contains(to)) closePanel();
    }, true);
    // the device couldn't keep up, so the app took a lighter one until the choice changes
    on("mpv", (d: { type: string; now: string }) => d.type === "upscaler" && toast(d.now === "off"
        ? "Turned off: this is too heavy for the device. Automatic limits are in the upscaler's panel" : `Changed to ${labelOf(d.now)}: this is too heavy for the device`));
}
