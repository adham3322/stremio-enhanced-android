// Stremio's player and its menus, as seen from outside
export const hasSize = (e: Element) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
export const inPlayer = () => location.hash.startsWith("#/player");
export const playerBox = () => document.querySelector<HTMLElement>('[class*="player-container"]');

/** An open menu (subtitles, audio, speed) or the list of episodes. */
export function openPlayerMenu(): HTMLElement | null {
    const all = [...playerBox()?.querySelectorAll<HTMLElement>('[class*="menu-layer"], [class*="side-drawer-layer"]') ?? []];
    return all.find((e) => e.getBoundingClientRect().width > 100) ?? null;
}

/** Stremio closes them when the picture is pressed, and the next episode's card with its own button. */
export function closePlayerMenu(): boolean {
    const menu = inPlayer() ? openPlayerMenu() : null;
    if (!menu) return false;
    const dismiss = menu.querySelector<HTMLElement>('[class*="dismiss-"]');
    if (dismiss) { dismiss.click(); return true; }
    for (const type of ["mousedown", "mouseup"]) playerBox()!.dispatchEvent(new MouseEvent(type, { bubbles: true }));
    return true;
}

const LAYERS = '[class*="modal-container"], [class*="nav-menu-container-"], [class*="menu-container-"]:not([class*="buttons-menu-container-"])';

/** A dialog or menu outside the player. All of them close on Escape. */
export function closeLayer(): boolean {
    if (![...document.querySelectorAll(LAYERS)].some(hasSize)) return false;
    (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true }));
    return true;
}
