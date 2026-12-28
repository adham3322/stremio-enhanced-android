// A TV has a remote: its arrows move the focus, as the arrow keys do in Stremio Enhanced on desktop.
// In the player the arrows skip and change the volume, so the controls are reached another way
import { setupKeyboardNavigationFix } from "@enhanced/preload/ui/keyboardNavFix";
import { closePlayerMenu, hasSize, inPlayer, openPlayerMenu, playerBox } from "./player";
import { nearest, type Direction } from "./tvMoves";

const ARROWS: Record<string, Direction> = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" };
const BUTTONS = '[class*="control-bar-button-"], [class*="horizontal-nav-bar"] [class*="back-button"], '
    + '[class*="side-drawer-button-layer"], #stremiosync-dock';
const CHOICES = '[class*="button-container"], button, input, select, [role="button"], a[href]';
const REST = 6000;   // the controls go away when you leave them alone

const shown = (e: HTMLElement) => hasSize(e) && !e.classList.contains("disabled") && getComputedStyle(e).visibility !== "hidden";
const onScreen = (e: HTMLElement) => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight + 40; };
const buttons = () => [...playerBox()?.querySelectorAll<HTMLElement>(BUTTONS) ?? []].filter(shown);
const choices = (menu: Element) => [...menu.querySelectorAll<HTMLElement>(CHOICES)].filter(shown);

let lastKey = 0;
let opener: HTMLElement | null = null;   // the button a menu was opened with

const wake = () => playerBox()?.dispatchEvent(new MouseEvent("mousemove", { bubbles: true }));
const focused = () => document.activeElement as HTMLElement | null;
const inControls = () => { const e = focused(); return !!e && buttons().includes(e); };

function focus(e: HTMLElement | null | undefined) {
    if (!e) return;
    if (!e.hasAttribute("tabindex")) e.tabIndex = -1;
    e.focus({ preventScroll: true });
    e.scrollIntoView({ block: "nearest", inline: "nearest" });
}

function playPause() {
    playerBox()?.querySelector<HTMLElement>('[class*="control-bar-button-"]')?.click();
    wake();
}

// as far as Stremio itself skips. Held down, the next step starts from where the last one is going
let target = 0, skippedAt = 0;
async function skip(way: 1 | -1) {
    const step = (await (window as any).core?.getState("ctx").catch(() => null))?.profile?.settings?.seekTimeDuration ?? 10000;
    const video = document.querySelector<HTMLVideoElement>("#stremio-shell-bridge-video");
    if (!video) return;
    const from = Date.now() - skippedAt < 1000 ? target : video.currentTime;
    target = Math.max(0, Math.min((video.duration || Infinity) - 1, from + way * step / 1000));
    skippedAt = Date.now();
    video.currentTime = target;
    wake();
}

/** True when the key was for us. */
function onPlayerKey(key: string): boolean {
    if (key === "MediaFastForward" || key === "MediaRewind") { void skip(key === "MediaRewind" ? -1 : 1); return true; }
    const dir = ARROWS[key], menu = openPlayerMenu();
    if (menu) {
        const list = choices(menu), now = focused(), at = now && list.includes(now) ? now : null;
        if (dir) focus(at ? nearest(at, list, dir) : list.find((e) => /selected/.test(e.className)) ?? list[0]);
        else if (key === "Enter" && at) at.click();
        else return false;
        return true;
    }
    if (inControls()) {
        const now = focused()!;
        if (key === "Enter") {
            opener = now;
            now.click();
            // into the menu, if it opened one
            setTimeout(() => { if (openPlayerMenu()) onPlayerKey("ArrowDown"); }, 150);
            return true;
        }
        if (!dir) return false;
        const next = nearest(now, buttons(), dir);
        if (next) focus(next); else if (dir === "up" || dir === "down") now.blur();
        return true;
    }
    if (key === "Enter") { playPause(); return true; }
    if (dir === "left" || dir === "right") { void skip(dir === "left" ? -1 : 1); return true; }
    if (dir === "up" || dir === "down") {
        wake();
        setTimeout(() => focus(buttons().find((e) => /control-bar-button-/.test(e.className))), 60);
        return true;
    }
    return false;
}

let before: HTMLElement | null = null;   // where a dialog was opened from
export const refocus = () => setTimeout(() => {
    if (before?.isConnected && (!focused() || focused() === document.body)) focus(before);
}, 100);

/** Back in the player: first the menu, then the controls. */
export function backInPlayer(): boolean {
    lastKey = Date.now();
    if (closePlayerMenu()) {
        const button = opener;
        opener = null;
        setTimeout(() => focus(button?.isConnected ? button : null), 60);
        return true;
    }
    if (!inControls()) return false;
    focused()!.blur();
    return true;
}

// start on the first poster, episode or stream, or where you were
const PLACES = ['[class*="play-button-"]', '[class*="stream-"][class*="label-container-"]', '[class*="video-"][class*="label-container-"]',
    '[class*="meta-item-link-"]', '[class*="addon-container-"]', '[class*="account-row-"]',
    '[class*="content"] a[class*="button-container"]:not([class*="nav-"], [class*="pill-"], [class*="imdb-"])'];
const seen = new Map<string, HTMLElement>();
let looking: ReturnType<typeof setInterval> | undefined;
function startSomewhere() {
    clearInterval(looking);
    const here = location.hash, until = Date.now() + 6000;
    looking = setInterval(() => {
        const now = focused();
        if (Date.now() > until || here !== location.hash || (now && now !== document.body && shown(now))) return clearInterval(looking);
        if (inPlayer() || document.querySelector(".enhanced-modal-backdrop")) return;
        const last = seen.get(here), first = last?.isConnected && shown(last) ? last
            : PLACES.map((p) => [...document.querySelectorAll<HTMLElement>(p)].find((e) => shown(e) && e.tabIndex >= 0 && onScreen(e))).find(Boolean);
        if (first) { first.focus({ preventScroll: !last }); clearInterval(looking); }
    }, 250);
}

// OK opens the keyboard, not just moving onto a text field
type Field = HTMLInputElement | HTMLTextAreaElement;
const NOT_TEXT = /^(checkbox|radio|range|button|submit|file|color)$/;
const isField = (e: unknown): e is Field => e instanceof HTMLTextAreaElement || (e instanceof HTMLInputElement && !NOT_TEXT.test(e.type));
let writing: Field | null = null, pressedOk = 0;
const watched = new WeakSet<ShadowRoot>();
function setupFields(root: Document | ShadowRoot = document) {
    root.addEventListener("focusin", (e) => {
        const f = e.composedPath()[0], inside = (e.target as HTMLElement).shadowRoot;
        // moves inside a plugin's shadow root don't reach the page
        if (inside && !watched.has(inside)) { watched.add(inside); setupFields(inside); }
        if (!isField(f) || f === writing) return;
        if (Date.now() - pressedOk < 1500) { writing = f; return; }
        f.inputMode = "none";
    }, true);
    root.addEventListener("focusout", (e) => {
        const f = e.composedPath()[0];
        if (f === writing) writing = null; else if (isField(f)) f.removeAttribute("inputmode");
    }, true);
}
/** OK on a field that isn't being written in. */
function write(f: Field) {
    f.removeAttribute("inputmode");
    f.blur();
    writing = f;
    f.focus();
}

/** Before any plugin loads, so its own key handling can't hide keys from us. */
export function setupTvKeys() {
    window.addEventListener("keydown", (e) => {
        lastKey = Date.now();
        if (e.key in ARROWS) pressedOk = 0;
        if (e.key === "Enter") {
            pressedOk = lastKey;
            if (focused() !== document.body && !focused()?.closest('[class*="modal-container"], [class*="menu-container-"]')) before = focused();
            const f = e.composedPath()[0];
            if (isField(f) && f !== writing) { write(f); e.preventDefault(); e.stopImmediatePropagation(); return; }
        }
        // a plugin's panel looks after itself
        if (!inPlayer() || focused()?.shadowRoot || document.querySelector(".enhanced-modal-backdrop")) return;
        if (/^(INPUT|TEXTAREA|SELECT)$/.test(focused()?.tagName ?? "") && e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
        if (onPlayerKey(e.key)) { e.preventDefault(); e.stopImmediatePropagation(); }
    }, true);
}

export function setupTv() {
    setupFields();
    setupKeyboardNavigationFix();
    setInterval(() => {
        if (!inPlayer()) return;
        if (openPlayerMenu()) wake();
        else if (inControls()) { if (Date.now() - lastKey > REST) focused()!.blur(); else wake(); }
    }, 1000);
    document.addEventListener("focusin", (e) => { if (!inPlayer()) seen.set(location.hash, e.target as HTMLElement); });
    window.addEventListener("hashchange", startSomewhere);
    window.addEventListener("load", startSomewhere);
}
