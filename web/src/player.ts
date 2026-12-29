// Stremio's player and its menus, as seen from outside
import { onDraw } from "./page";

export const hasSize = (e: Element) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
export const inPlayer = () => location.hash.startsWith("#/player");
export const playerBox = () => document.querySelector<HTMLElement>('[class*="player-container"]');
export const controlsHidden = () => !!playerBox()?.matches('[class*="overlayHidden"]');
export const mouse = (type: string, to: Element | null | undefined) => to?.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true }));
// Stremio shows them when the mouse moves, and hides them when it leaves the player
export const showControls = () => mouse("mousemove", playerBox());
export const hideControls = () => mouse("mouseout", playerBox());

// Stremio's buttons have no names, and their titles are translated: they're known by their pictures
const PICTURES = {
    play: ["M396.097 246.1", "M182.593 93h"],   // and pause
    volume: ["M423.8 441.5", "M236.89 187.01h", "M186.89 188H", "M152.9 188H", "M121.89 188.9h"],
    cast: ["M91.54 104c-26.29"],
    next: ["M120.89 119.2v278.5"],
};
const SELECTORS = Object.entries(PICTURES).map(([name, starts]) => [name, starts.map((d) => `path[d^="${d}"]`).join()]);
function nameButtons(box: HTMLElement) {
    for (const button of box.querySelectorAll<HTMLElement>('[class*="control-bar-button-"]')) {
        const name = SELECTORS.find(([, picture]) => button.querySelector(picture))?.[0] ?? "";
        if ((button.dataset.enhanced ?? "") !== name) button.dataset.enhanced = name;
    }
}
export const ownButton = (name: keyof typeof PICTURES) => playerBox()?.querySelector<HTMLElement>(`[data-enhanced="${name}"]`) ?? null;

/** Says when the player comes up or goes away (null), and when something in it changes. */
export function watchPlayer(opened: (box: HTMLElement | null) => void, changed: (changes: MutationRecord[]) => void): void {
    let box: HTMLElement | null = null;
    const inside = new MutationObserver((changes) => { nameButtons(box!); changed(changes); });
    const look = () => {
        const now = inPlayer() ? playerBox() : null;
        if (now === box) return;
        box = now;
        inside.disconnect();
        if (box) {
            nameButtons(box);
            inside.observe(box, { subtree: true, childList: true, attributes: true, attributeFilter: ["class", "title"] });
        }
        opened(box);
    };
    window.addEventListener("hashchange", look);
    // Stremio draws the player some time after the address changes
    onDraw(() => {
        if (box ? !box.isConnected : inPlayer()) look();
        const sheet = openSheet();
        if (sheet) nameButtons(sheet);
    });
    look();
}

/** An open menu (subtitles, audio, speed) or the list of episodes. */
export function openPlayerMenu(): HTMLElement | null {
    const all = [...playerBox()?.querySelectorAll<HTMLElement>('[class*="menu-layer"], [class*="side-drawer-layer"]') ?? []];
    return all.find((e) => e.getBoundingClientRect().width > 100) ?? null;
}

/** Upright, Stremio shows the ⋮ menu and what it opens in sheets from below, outside the player. */
function openSheet(): HTMLElement | null {
    const sheets = inPlayer() ? [...document.querySelectorAll<HTMLElement>('[class*="bottom-sheet-"][class*="open-"]')] : [];
    return sheets.filter(hasSize).pop() ?? null;
}

/** The ⋮ menu of older versions, on narrow screens: its button closes it again. */
function closeMore(): boolean {
    const more = inPlayer() ? playerBox()?.querySelector<HTMLElement>('[class*="control-bar-buttons-menu-container-"][class*="open"]') : null;
    const button = more && hasSize(more) ? more.parentElement?.querySelector<HTMLElement>('[class*="control-bar-buttons-menu-button"]') : null;
    button?.click();
    return !!button;
}

/** Stremio closes them when the picture is pressed, and the next episode's card with its own button. */
export function closePlayerMenu(): boolean {
    const backdrop = openSheet()?.querySelector<HTMLElement>('[class*="backdrop-"]');
    if (backdrop) { backdrop.click(); return true; }
    const menu = inPlayer() ? openPlayerMenu() : null;
    if (!menu) return closeMore();
    const dismiss = menu.querySelector<HTMLElement>('[class*="dismiss-"]');
    if (dismiss) { dismiss.click(); return true; }
    for (const type of ["mousedown", "mouseup"]) mouse(type, playerBox());
    return true;
}

// search suggestions don't count: Escape leaves them open, and Back would do nothing
const LAYERS = '[class*="modal-container"], [class*="nav-menu-container-"], [class*="menu-container-"]:not([class*="buttons-menu-container-"], [class*="search-bar"] *)';

/** A dialog or menu outside the player. All of them close on Escape. */
export function closeLayer(): boolean {
    if (![...document.querySelectorAll(LAYERS)].some(hasSize)) return false;
    (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true }));
    return true;
}
