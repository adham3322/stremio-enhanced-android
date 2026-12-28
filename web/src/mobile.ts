// What a phone needs on top of upstream's page code
import { boot, on, tell } from "./native";
import { forgetFullscreen } from "./host/mpv";
import { onPrefs, prefs } from "./host/prefs";
import { settingsBuilder } from "@enhanced/preload/ui/settings/settingsBuilder";
import ExtractMetaData from "@enhanced/utils/ExtractMetaData";
import { ROOT } from "./shims/fs";
import { showMessage } from "./host/dialog";
import { closeLayer, closePlayerMenu, inPlayer } from "./player";
import { backInPlayer, refocus } from "./tv";
import css from "./mobile.css";

const LABELS: Record<string, string> = { "Open Plugins Folder": "Add from a file", "Open Themes Folder": "Add from a file" };

export function adaptSettings() {
    const { addNavGroup, addCategory, addButton, addButtons } = settingsBuilder;
    settingsBuilder.addNavGroup = (title: string, items: any[]) => addNavGroup(title, items
        .filter((i) => i.id !== "controller")
        .map((i) => ({ ...i, label: i.id === "updates" ? "Updates" : i.label, summary: SUMMARIES[i.id] ?? i.summary })));
    settingsBuilder.addCategory = (...a: any[]) => { if (a[3] !== "controller") addCategory(...a); };
    settingsBuilder.addButton = (title: string, ...rest: any[]) => addButton(LABELS[title] ?? title, ...rest);
    settingsBuilder.addButtons = (buttons: any[], ...rest: any[]) => addButtons(buttons.map((b) => ({ ...b, title: LABELS[b.title] ?? b.title })), ...rest);
}
const SUMMARIES: Record<string, string> = {
    player: "Picture-in-picture, video, and decoder", general: "Links and bug reports",
    server: "Play torrents on this device", updates: "Version and updates",
};

export function setupMobile() {
    const style = document.createElement("style");
    style.id = "enhanced-android-style";
    style.textContent = css;
    document.head.appendChild(style);

    let was: string | null = null, wasInPlayer = inPlayer();
    const route = () => {
        const now = JSON.stringify([inPlayer(), prefs.landscape, prefs.pip, prefs.background]);
        if (now === was) return;
        was = now;
        if (inPlayer() !== wasInPlayer) forgetFullscreen();
        wasInPlayer = inPlayer();
        tell("player.route", { inPlayer: inPlayer(), landscape: prefs.landscape, pip: prefs.pip, background: prefs.background });
    };
    window.addEventListener("hashchange", route);
    window.addEventListener("popstate", route);
    onPrefs(route);
    route();

    // Stremio's own settings sections open at the top; Enhanced's kept the menu's place, with the title out of sight
    let before = location.hash;
    const showFound = () => document.querySelector(".enhanced-search-hit")?.scrollIntoView({ block: "center", behavior: "smooth" });
    window.addEventListener("hashchange", () => {
        const from = before;
        before = location.hash;
        if (from === before || ![from, before].some((hash) => hash.startsWith("#/settings/enhanced/"))) return;
        document.querySelector('[class*="pane-"]')?.scrollTo(0, 0);
        // the settings search scrolls to what it found, but Stremio draws the page again and stops it
        setTimeout(showFound, 150);
    });

    // two taps skip that far on a touch screen (touch.ts); other languages keep Stremio's words
    if (boot.app.device !== "tv") {
        new MutationObserver(() => {
            const label = document.querySelector('[data-row="seek"] [class*="label-"]')?.firstChild;
            if (label?.nodeValue === "Arrow keys seek time") label.nodeValue = "Double tap to skip";
        }).observe(document.getElementById("app") ?? document.body, { childList: true, subtree: true });
    }

    // the system's back button: the app asks, as only the page knows what is open
    on("back", () => {
        const modals = document.querySelectorAll<HTMLElement>(".enhanced-modal-backdrop");
        if (modals.length) return void modals[modals.length - 1].dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
        // a plugin with something open closes that instead
        if (!window.dispatchEvent(new CustomEvent("enhanced-android-back", { cancelable: true }))) return;
        if (boot.app.device === "tv" ? backInPlayer() : closePlayerMenu()) return;
        if (!inPlayer() && closeLayer()) { if (boot.app.device === "tv") refocus(); return; }
        const atHome = /^#?\/?(\?.*)?$/.test(location.hash);
        if (atHome || history.length <= 1) tell("ui.quit"); else history.back();
    });

    // "Streaming server is not available. Install": here the server is a setting
    document.addEventListener("click", (e) => {
        if (!(e.target as HTMLElement).closest?.('a[href*="stremio.com/download"]')) return;
        e.preventDefault();
        e.stopPropagation();
        location.hash = "#/settings/enhanced/server";
    }, true);

    // a plugin or theme picked with "Add from a file"
    on("modAdded", (d: { name: string; error?: string }) => {
        if (d.error) return void showMessage("Couldn't add the file", d.error, ["OK"]);
        const file = d.name.split("/").pop()!;
        const type = file.endsWith(".theme.css") ? "theme" : "plugin";
        const meta = ExtractMetaData.extractMetadataFromFile(ROOT + d.name);
        if (!meta) return void showMessage("Added, but it has no description", `${file} has no Stremio Enhanced header, so it can't be listed.`, ["OK"]);
        settingsBuilder.removeItem(file);
        settingsBuilder.addItem(type, file, { ...meta });
    });
    console.info(`[Android] Stremio Enhanced Android ${boot.app.version}`);
}
