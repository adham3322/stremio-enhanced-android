// Stremio's player is made for a mouse: a click pauses, and two go full screen. For a finger it works like other phone players:
// a tap shows or hides the controls, two on a side skip, and holding speeds up
import { closePlayerMenu, hasSize, inPlayer, openPlayerMenu, playerBox } from "./player";

// while it loads after a skip, another layer lies over it
const VIDEO = '[class*="video-container"], [class*="buffering-layer"]';
const BARS = '[class*="control-bar-layer"], [class*="nav-bar-layer"]';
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
let shownAt = -Infinity;
let blind = false;   // the finger came down before the controls showed

// Stremio shows them when the mouse moves, and hides them when it leaves the player
const showControls = () => mouse("mousemove", playerBox());
const hideControls = () => mouse("mouseout", playerBox());

function release() {
    clearTimeout(holding);
    if (held) mouse("mouseup", held);
    held = null;
}
const press = (target: Element) => { held = target; mouse("mousedown", target); };

// through Stremio's own keys, so its settings and plugins count
let step = 10;
const skipped = { side: 0, count: 0, at: -Infinity };
function skip(side: number) {
    const key = side < 0 ? "ArrowLeft" : "ArrowRight", now = performance.now();
    for (const type of ["keydown", "keyup"]) document.body.dispatchEvent(new KeyboardEvent(type, { key, code: key, bubbles: true, cancelable: true }));
    skipped.count = side === skipped.side && now - skipped.at < MORE ? skipped.count + 1 : 1;
    skipped.side = side;
    skipped.at = now;
    showSkipped();
}

/** How far it skipped, in place of that side's button for a moment. */
let badge: HTMLElement | null = null;
function showSkipped() {
    badge?.remove();
    badge = document.createElement("div");
    badge.className = `enhanced-skipped ${skipped.side < 0 ? "back" : "on"}`;
    badge.textContent = `${skipped.side < 0 ? "-" : "+"}${skipped.count * step} s`;
    badge.addEventListener("animationend", (e) => (e.target as HTMLElement).remove());
    playerBox()?.append(badge);
}

function onTap(e: { clientX: number, timeStamp: number }) {
    const side = canSkip() ? sideOf(e.clientX, innerWidth) : 0, count = taps.add(side, e.timeStamp);
    clearTimeout(hiding);
    if (count) skip(side);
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

    // hidden controls are only see-through: a tap there would skip on the timeline or press a button nobody sees
    let onBar = false;
    document.addEventListener("touchstart", (e) => {
        if (e.touches.length > 1) return;
        blind = inPlayer() && controlsHidden();
        // on the timeline the second of two quick taps too
        const second = inPlayer() && e.timeStamp - shownAt < DOUBLE;
        onBar = !!(e.target as Element).closest?.(blind ? BARS : second ? '[class*="seek-bar"]' : "none");
        if (!onBar) return;
        hadControls = !blind;
        from = { x: e.touches[0].clientX, y: e.touches[0].clientY };
        e.preventDefault();
        e.stopPropagation();
    }, { capture: true, passive: false });
    for (const type of ["touchmove", "touchend", "touchcancel"]) document.addEventListener(type, (event) => {
        if (!onBar) return;
        event.stopPropagation();
        if (type === "touchmove") return;
        onBar = false;
        const { clientX, clientY } = (event as TouchEvent).changedTouches[0];
        if (type === "touchcancel" || Math.hypot(clientX - from.x, clientY - from.y) > 12) return;
        if (!hadControls) showControls();
        onTap({ clientX, timeStamp: event.timeStamp });
    }, true);

    const byFinger = (e: Event) => (e as PointerEvent).pointerType === "touch";
    // on the document: a plugin that swallows a tap does so on the window, before us
    document.addEventListener("click", (e) => {
        // the first tap can land on a middle button that it brought up itself
        if (!byFinger(e) || !inPlayer() || !(e.target as Element).closest?.(blind ? VIDEO + ", .enhanced-middle" : VIDEO)) return;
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

const CLOSE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 4l16 16M20 4L4 20"/></svg>';

/** The menus shown as a sheet get a close button (mobile.css), as Stremio's subtitles menu has. */
function addClose(menu: Element) {
    if (menu.querySelector(":scope > .enhanced-close")) return;
    const button = document.createElement("div");
    button.className = "enhanced-close";
    button.setAttribute("role", "button");
    button.setAttribute("aria-label", "Close");
    button.innerHTML = CLOSE;
    button.addEventListener("click", (e) => { e.stopPropagation(); closePlayerMenu(); });
    menu.append(button);
}

/** The list opens at the episode that plays. Stremio opens it at the first one. */
let list: Element | null = null;
function showCurrent() {
    const now = playerBox()?.querySelector('[class*="side-drawer-layer"] > [class*="videos-"]') ?? null;
    if (now === list) return;
    list = now;
    const row = now?.querySelector<HTMLElement>('[class*="selected-"]');
    if (now && row) now.scrollTop += row.getBoundingClientRect().top - now.getBoundingClientRect().top - (now.clientHeight - row.offsetHeight) / 3;
}

function makeButton(id: string, press: () => void) {
    const button = document.createElement("div");
    button.id = id;
    button.className = "enhanced-middle";
    button.setAttribute("role", "button");
    button.addEventListener("click", (e) => { e.stopPropagation(); press(); });
    return button;
}

// a round arrow with the seconds in it
const skipIcon = (side: number) => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">'
    + `<path${side > 0 ? "" : ' transform="matrix(-1 0 0 1 24 0)"'} d="M12 4.5a8.5 8.5 0 1 0 8.5 8.5M12 4.5h4M13.5 1.5l3 3-3 3"/>`
    + `<text x="12" y="15.6" text-anchor="middle" fill="currentColor" stroke="none" style="font-size: 7px; font-weight: 600">${step}</text></svg>`;

/** Play and two skip buttons in the middle, shown with the controls, as in Stremio's own Android app. They press Stremio's own. */
function setupButtons() {
    const button = makeButton("enhanced-play", () => playButton()?.click());
    const skips = [-1, 1].map((side) => makeButton(side < 0 ? "enhanced-back" : "enhanced-on", () => skip(side)));
    const all = [button, ...skips];

    let wereHidden = false;
    const update = () => {
        const hidden = controlsHidden();
        if (wereHidden && !hidden) shownAt = performance.now();
        wereHidden = hidden;
        const own = playButton(), icon = own?.querySelector("svg"), box = playerBox();
        const shows = (layers: string) => [...box!.querySelectorAll(layers)].some(hasSize);
        box!.querySelectorAll('[class*="menu-layer"]:not([class*="next-video-popup"])').forEach(addClose);
        showCurrent();
        const covered = !own || !!openPlayerMenu() || shows('[class*="error-layer"], [class*="next-video-popup"]');
        button.classList.toggle("away", covered || own.classList.contains("disabled") || shows('[class*="buffering-layer"]'));
        // these stay while it loads: the next tap would miss them
        for (const b of skips) b.classList.toggle("away", covered || !canSkip());
        if (!icon || !own) return;
        if (button.title !== own.title) button.title = own.title;
        if (button.innerHTML !== icon.outerHTML) button.innerHTML = icon.outerHTML;
    };
    const drawSkips = () => skips.forEach((b, i) => { b.innerHTML = skipIcon(i ? 1 : -1); b.setAttribute("aria-label", `${i ? "+" : "-"}${step} s`); });
    const watcher = new MutationObserver((changes) => { if (changes.some((c) => !all.some((b) => b.contains(c.target)))) update(); });
    let box: HTMLElement | null = null;
    setInterval(() => {
        const now = inPlayer() ? playerBox() : null;
        if (now === box) return;
        box = now;
        watcher.disconnect();
        if (!box) return all.forEach((b) => b.remove());
        box.append(...all);
        drawSkips();
        watcher.observe(box, { subtree: true, childList: true, attributes: true, attributeFilter: ["class", "title"] });
        update();
        void (window as any).core?.getState("ctx").then((ctx: any) => { step = (ctx?.profile?.settings?.seekTimeDuration ?? 10000) / 1000; drawSkips(); });
    }, 250);
}

export function setupTouch() {
    // Stremio Enhanced brings back the last volume, or silence, and there's no volume button here to undo it
    localStorage.removeItem("stremio_enhanced_volume_state");
    setupGestures();
    setupButtons();
}
