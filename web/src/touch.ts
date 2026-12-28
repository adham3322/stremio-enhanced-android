// Stremio's player is made for a mouse: a click pauses, and two go full screen. For a finger it works like other phone players:
// a tap shows or hides the controls, two on a side skip, and holding speeds up
import { hasSize, inPlayer, openPlayerMenu, playerBox } from "./player";

// while it loads after a skip, another layer lies over it
const VIDEO = '[class*="video-container"], [class*="buffering-layer"]';
const STEPS = '[class*="stepper-"] [class*="button-"], [class*="live-sync"] [class*="button-"]';
const HOLD = 150, DOUBLE = 300, MORE = 700;   // ms

const controlsHidden = () => !!playerBox()?.matches('[class*="overlayHidden"]');
const playButton = () => playerBox()?.querySelector<HTMLElement>('[class*="control-bar-button-"]') ?? null;
const canSkip = () => !!playerBox()?.querySelector('[class*="seek-bar"] [class*="slider-container"]:not(.disabled)');
const mouse = (type: string, to: Element | null | undefined) => to?.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true }));

/** Which side of the picture a tap is on: the middle is nobody's. */
export const sideOf = (x: number, width: number) => x < width / 3 ? -1 : x > width * 2 / 3 ? 1 : 0;

/** Counts taps: 0 for a single one, or how many skips the taps on one side add up to. */
export class Taps {
    private side = 0;
    private at = -Infinity;
    private count = 0;
    add(side: number, now: number): number {
        const again = side !== 0 && side === this.side && now - this.at < (this.count ? MORE : DOUBLE);
        this.count = again ? this.count + 1 : 0;
        this.side = side;
        this.at = now;
        return this.count;
    }
}

const taps = new Taps();
let hadControls = false;   // when the finger came down: the tap itself shows them
let hiding: ReturnType<typeof setTimeout> | undefined;
let holding: ReturnType<typeof setTimeout> | undefined;
let held: Element | null = null;   // what gets the mouse button we pretend to hold
let from = { x: 0, y: 0 };
let lastTap = -Infinity;

// Stremio hides them when the mouse leaves the player
const hideControls = () => mouse("mouseout", playerBox());

function release() {
    clearTimeout(holding);
    if (held) mouse("mouseup", held);
    held = null;
}
const press = (target: Element) => { held = target; mouse("mousedown", target); };

// through Stremio's own keys, so its settings and plugins count
let step = 10;
function skip(side: number, count: number) {
    const key = side < 0 ? "ArrowLeft" : "ArrowRight";
    for (const type of ["keydown", "keyup"]) document.body.dispatchEvent(new KeyboardEvent(type, { key, code: key, bubbles: true, cancelable: true }));
    showSkip(side, count);
}

let badge: HTMLElement | null = null;
function showSkip(side: number, count: number) {
    badge?.remove();
    badge = document.createElement("div");
    badge.className = `enhanced-skip ${side < 0 ? "back" : "on"}`;
    badge.textContent = `${side < 0 ? "-" : "+"}${count * step} s`;
    badge.addEventListener("animationend", (e) => (e.target as HTMLElement).remove());
    playerBox()?.append(badge);
}

function onTap(e: MouseEvent) {
    const side = canSkip() ? sideOf(e.clientX, innerWidth) : 0, count = taps.add(side, e.timeStamp);
    clearTimeout(hiding);
    if (count) skip(side, count);
    else if (hadControls) hiding = setTimeout(hideControls, side ? DOUBLE : 0);
}

function setupGestures() {
    const opts = { capture: true, passive: true };
    document.addEventListener("touchstart", (e) => {
        release();
        const target = e.target as Element;
        if (!inPlayer() || e.touches.length > 1 || !target.closest?.(VIDEO)) return;
        hadControls = !controlsHidden();
        from = { x: e.touches[0].clientX, y: e.touches[0].clientY };
        holding = setTimeout(press, HOLD, target);
    }, opts);
    document.addEventListener("touchmove", (e) => {
        const t = e.touches[0];
        if (!held && Math.hypot(t.clientX - from.x, t.clientY - from.y) > 12) clearTimeout(holding);
    }, opts);
    for (const type of ["touchend", "touchcancel"]) document.addEventListener(type, release, opts);

    const byFinger = (e: Event) => (e as PointerEvent).pointerType === "touch";
    // on the document: a plugin that swallows a tap does so on the window, before us
    document.addEventListener("click", (e) => {
        if (!byFinger(e) || !inPlayer() || !(e.target as Element).closest?.(VIDEO)) return;
        e.stopPropagation();
        lastTap = e.timeStamp;
        onTap(e);
    }, true);
    document.addEventListener("dblclick", (e) => { if (inPlayer() && e.timeStamp - lastTap < 1000) e.stopPropagation(); }, true);
    // a long press is a right click to the page: on the picture that opened a menu, and the + and - buttons wait for a mouse
    document.addEventListener("contextmenu", (e) => {
        const target = e.target as Element;
        if (!byFinger(e) || !inPlayer()) return;
        const button = target.closest?.(STEPS);
        if (!button && !target.closest?.(VIDEO)) return;
        e.preventDefault();
        e.stopPropagation();
        if (button && !held) press(button);
    }, true);
}

const LIST = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'
    + '<rect x="3" y="4.5" width="5" height="5" rx="1"/><rect x="3" y="14.5" width="5" height="5" rx="1"/><path d="M12.5 5.5H21M12.5 8.5H21M12.5 15.5H21M12.5 18.5H21"/></svg>';

/** The episodes open from the top right corner, as in Stremio's own Android app, and not from an arrow on the edge. */
function makeListButton() {
    const arrow = () => playerBox()?.querySelector<HTMLElement>('[class*="side-drawer-button-layer"]');
    const button = document.createElement("div");
    button.id = "enhanced-episodes";
    button.setAttribute("role", "button");
    button.setAttribute("aria-label", "Episodes");
    button.innerHTML = LIST;
    button.addEventListener("click", (e) => { e.stopPropagation(); arrow()?.click(); });
    return () => {
        const nav = playerBox()?.querySelector('[class*="nav-bar-layer"]');
        const bar = nav?.querySelector('[class*="player-actions-"]'), back = nav?.querySelector('[class*="player-button-"]');
        button.hidden = !arrow();
        if (!bar || !back || bar.lastElementChild === button) return;
        button.className = back.className;
        button.firstElementChild!.setAttribute("class", back.querySelector("svg")?.getAttribute("class") ?? "");
        bar.append(button);
    };
}

/** A big play button in the middle, shown with the controls. It presses Stremio's own. */
function setupButtons() {
    const placeList = makeListButton();
    const button = document.createElement("div");
    button.id = "enhanced-play";
    button.setAttribute("role", "button");
    button.addEventListener("click", (e) => { e.stopPropagation(); playButton()?.click(); });

    const update = () => {
        const own = playButton(), icon = own?.querySelector("svg"), box = playerBox();
        const busy = !own || own.classList.contains("disabled") || !!openPlayerMenu()
            || [...box!.querySelectorAll('[class*="buffering-layer"], [class*="error-layer"], [class*="next-video-popup"]')].some(hasSize);
        button.classList.toggle("away", busy);
        placeList();
        if (!icon || !own) return;
        if (button.title !== own.title) button.title = own.title;
        if (button.innerHTML !== icon.outerHTML) button.innerHTML = icon.outerHTML;
    };
    const watcher = new MutationObserver((changes) => { if (changes.some((c) => !button.contains(c.target))) update(); });
    let box: HTMLElement | null = null;
    setInterval(() => {
        const now = inPlayer() ? playerBox() : null;
        if (now === box) return;
        box = now;
        watcher.disconnect();
        if (!box) return button.remove();
        box.append(button);
        watcher.observe(box, { subtree: true, childList: true, attributes: true, attributeFilter: ["class", "title"] });
        update();
        void (window as any).core?.getState("ctx").then((ctx: any) => { step = (ctx?.profile?.settings?.seekTimeDuration ?? 10000) / 1000; });
    }, 250);
}

export function setupTouch() {
    setupGestures();
    setupButtons();
}
