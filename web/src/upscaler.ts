// The upscaler's button in the player. The same choice is in the settings (settings/player.ts), and the app decides film by film
// whether there is anything to do (Upscaler.kt)
import Helpers from "@enhanced/utils/Helpers";
import { on } from "./native";
import { onDraw } from "./page";
import { inPlayer, playerBox } from "./player";
import { prefs, setPref, type UpscalerLevel } from "./host/prefs";

export const LEVELS: Array<{ value: UpscalerLevel; label: string }> = [
    { value: "off", label: "Off" }, { value: "light", label: "Light" }, { value: "best", label: "Best" },
];
export const labelOf = (level: string) => LEVELS.find((l) => l.value === level)?.label ?? level;
export const after = (level: UpscalerLevel): UpscalerLevel => LEVELS[(LEVELS.findIndex((l) => l.value === level) + 1) % LEVELS.length].value;

const ID = "enhanced-upscaler";
const ICON = '<svg viewBox="0 0 512 512" fill="none" stroke="currentColor" stroke-width="34" stroke-linecap="round" stroke-linejoin="round">'
    + '<path d="M300 76h136v136M436 76 292 220M212 436H76V300M76 436l144-144"/></svg>';

const toast = (text: string) => void Helpers.createToast(ID, "Upscaler", text, "info", 2400);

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
        const icon = button.firstElementChild as SVGElement, size = like.querySelector("svg");
        icon.setAttribute("class", size?.getAttribute("class") ?? "");
        button.addEventListener("click", (e) => {
            e.stopPropagation();
            setPref("upscaler", after(prefs.upscaler));
            draw(button!);
            toast(labelOf(prefs.upscaler));
        });
        bar.append(button);
    }
    draw(button);
}

export function setupUpscaler() {
    onDraw(addButton);
    window.addEventListener("hashchange", addButton);
    // the device couldn't keep up, so the app took a lighter one until the choice changes
    on("mpv", (d: { type: string; now: string }) => d.type === "upscaler" && toast(d.now === "off" ? "Turned off: this video is too heavy for the device" : `Changed to ${labelOf(d.now)}: this video is too heavy for Best`));
}
