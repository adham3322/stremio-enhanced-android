// The picture's button and panel in the player: the upscaler, which the app itself runs (Upscaler.kt), or the quality of a YouTube title
// (youtube.ts). The same choices are in the settings (settings/player.ts)
import Helpers from "@enhanced/utils/Helpers";
import { boot, call, on } from "./native";
import { onDraw } from "./page";
import { inPlayer, playerBox } from "./player";
import { onPrefs, prefs, session, setCompare, setPref, type PlayerPrefs } from "./host/prefs";
import { COMPARE, LEVELS, LIMITS, SHARPNESS, SPEECH, SYNC, TARGETS, YOUTUBE, doneTo, explain, labelOf, type Choice, type Now } from "./upscalerText";
import { subtitleStatus } from "./subtitleSync";
import { explainYoutube, youtubeFrame, youtubeSends } from "./youtube";

const ID = "enhanced-upscaler";
const ICON = '<svg viewBox="0 0 512 512" fill="none" stroke="currentColor" stroke-width="34" stroke-linecap="round" stroke-linejoin="round">'
    + '<path d="M300 76h136v136M436 76 292 220M212 436H76V300M76 436l144-144"/></svg>';
const CLOSE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 4l16 16M20 4L4 20"/></svg>';
const toast = (text: string) => void Helpers.createToast(ID, "Upscaler", text, "info", 3500);

let panel: HTMLElement | null = null;
let asking: ReturnType<typeof setInterval> | undefined;
const redraw: Array<() => void> = [];

function choices<T>(label: string, key: string, all: Array<Choice<T>>, now: () => T, pick: (value: T) => void, idle = () => false) {
    const out = document.createElement("div"), name = document.createElement("span"), list = document.createElement("div");
    out.className = "enhanced-row";
    name.textContent = label;
    const made = all.map(({ value, label }) => {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = label;
        button.dataset.choice = `${key}:${value}`;
        button.addEventListener("click", () => pick(value));
        list.append(button);
        return { button, value };
    });
    redraw.push(() => {
        out.classList.toggle("idle", idle());
        for (const { button, value } of made) { button.classList.toggle("selected", now() === value); button.setAttribute("aria-pressed", String(now() === value)); }
    });
    if (all.length > 4) list.className = "enhanced-thirds";
    out.append(name, list);
    return out;
}
const row = <K extends "upscaler" | "upscaleTo" | "upscalerExact" | "sharpness" | "youtubeQuality" | "speech" | "subtitleSync">(label: string, key: K, all: Array<Choice<PlayerPrefs[K]>>, idle?: () => boolean) =>
    choices(label, key, all, () => prefs[key], (value) => setPref(key, value), idle);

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
    const youtube = !!youtubeFrame(), off = () => prefs.upscaler === "off", nothing = () => off() && !prefs.sharpness;
    title.textContent = youtube ? "YouTube quality" : "Picture, sound, subtitles";
    now.style.whiteSpace = "pre-line";
    close.type = "button";
    close.className = "enhanced-dismiss-button";
    close.setAttribute("aria-label", "Close");
    close.innerHTML = CLOSE;
    close.addEventListener("click", closePanel);
    made.append(title, now, ...youtube ? [row("Ask YouTube for", "youtubeQuality", YOUTUBE)] : [
        row("Upscaler", "upscaler", LEVELS), row("Sharpness", "sharpness", SHARPNESS), row("Clear speech", "speech", SPEECH), row("Line up subtitles", "subtitleSync", SYNC), row("Upscale to", "upscaleTo", TARGETS, off), row("Automatic limits", "upscalerExact", LIMITS, nothing),
        choices("Compare", "compare", COMPARE, () => session.compare, (value) => { setCompare(value); if (value) closePanel(); }, nothing),
    ], close);
    // a press in here isn't one on the film
    for (const type of ["click", "dblclick", "mousedown", "mouseup", "touchstart", "touchend", "pointerdown", "pointerup", "contextmenu"]) made.addEventListener(type, (e) => e.stopPropagation());
    for (const draw of redraw) draw();
    box.append(made);
    const say = (lines: string[]) => { if (panel === made) now.textContent = lines.join("\n"); };
    const ask = () => youtube ? say(explainYoutube(youtubeSends(), prefs.youtubeQuality))
        : void call<Now>("mpv.upscaler.state").then((s) => say([...explain(s, prefs, boot.app.device === "tv"), subtitleStatus() ?? ""].filter(Boolean)), () => {});
    ask();
    asking = setInterval(() => made.isConnected ? ask() : closePanel(), 1000);
}

// --- the two halves, with a name over each
let halves: HTMLElement | null = null;
let looking: ReturnType<typeof setInterval> | undefined;
function drawHalves() {
    const box = session.compare && inPlayer() && !youtubeFrame() ? playerBox() : null;
    if (box && halves?.parentElement === box) return;
    clearInterval(looking);
    halves?.remove();
    halves = null;
    if (!box) return;
    const made = halves = document.createElement("div");
    made.className = "enhanced-compare";
    const [left, right] = ["Without", "With"].map((text) => { const s = document.createElement("span"); s.textContent = text; made.append(s); return s; });
    box.append(made);
    const ask = () => void call<Now>("mpv.upscaler.state").then((s) => {
        const done = doneTo(s);
        left.textContent = done ? "Without" : "Nothing is changed here";
        right.textContent = done ?? "So there is nothing to compare";
    }, () => {});
    ask();
    looking = setInterval(() => made.isConnected ? ask() : clearInterval(looking), 1500);
}

function draw(button: HTMLElement) {
    const youtube = !!youtubeFrame(), title = youtube ? "YouTube quality" : `Upscaler: ${doneTo({ now: prefs.upscaler, sharp: prefs.sharpness }) ?? "Off"}`;
    if (button.title === title) return;
    button.title = title;
    button.style.opacity = !youtube && prefs.upscaler === "off" && !prefs.sharpness ? "0.45" : "";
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
    window.addEventListener("hashchange", () => { closePanel(); setCompare(false); addButton(); });
    onPrefs(() => { for (const draw of redraw) draw(); addButton(); drawHalves(); });
    window.addEventListener("pointerdown", (e) => {
        const to = e.target as Node;
        if (panel && !panel.contains(to) && !document.getElementById(ID)?.contains(to)) closePanel();
    }, true);
    // the device couldn't keep up, so the app took a lighter one until the choice changes
    on("mpv", (d: { type: string; now: string; sharpnessOff: boolean }) => d.type === "upscaler" && toast(d.sharpnessOff
        ? "Sharpness turned off: this is too heavy for the device. Automatic limits are in the upscaler's panel" : d.now === "off"
        ? "Turned off: this is too heavy for the device. Automatic limits are in the upscaler's panel" : `Changed to ${labelOf(d.now)}: this is too heavy for the device`));
}
