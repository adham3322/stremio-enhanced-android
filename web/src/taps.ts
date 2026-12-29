// Buttons made for a mouse, under a finger: the WebView gives no click after a long press, and leaves what was tapped looking
// hovered and focused

import { on } from "./native";

const BUTTONS = 'a[href], button, select, summary, label, [role="button"], [tabindex]:not([tabindex="-1"])';
// a hold means something else in text and on sliders, and a poster may have a menu
const NOT = 'textarea, [contenteditable], [role="slider"], input:not([type="checkbox"], [type="radio"], [type="button"], [type="submit"]), :disabled, [class*="meta-item-link"]';
const MOVED = 12;   // px

interface Press { path: Element[]; x: number; y: number; menu?: Event }
let press: Press | null = null;

const isButton = (path: Element[]) => !path.some((e) => e.matches(NOT)) && (path.some((e) => e.matches(BUTTONS)) || getComputedStyle(path[0]).cursor === "pointer");

/** Whether it's still what lies under the finger: the hold may have opened something over it. */
function isOnTop(e: Element, x: number, y: number) {
    const top = (e.getRootNode() as Document | ShadowRoot).elementFromPoint?.(x, y);
    return !!top && (e.contains(top) || top.contains(e));
}

function click({ path: [target], x, y }: Press) {
    // no click opens these
    if (target instanceof HTMLSelectElement) return target.showPicker?.();
    target.dispatchEvent(new PointerEvent("click", {
        bubbles: true, cancelable: true, composed: true, view: window, detail: 1, clientX: x, clientY: y, pointerType: "touch", isPrimary: true,
    }));
}

function setupLongPresses() {
    const opts = { capture: true, passive: true };
    window.addEventListener("touchstart", (e) => {
        const { clientX: x, clientY: y } = e.touches[0];
        press = e.touches.length > 1 ? null : { path: e.composedPath().filter((t) => t instanceof Element), x, y };
    }, opts);
    window.addEventListener("touchmove", (e) => {
        const t = e.touches[0];
        if (press && Math.hypot(t.clientX - press.x, t.clientY - press.y) > MOVED) press = null;
    }, opts);
    for (const type of ["touchcancel", "click"]) window.addEventListener(type, () => { press = null; }, opts);
    // it comes exactly when the WebView takes a press for a long one, however long Android's setting makes that
    window.addEventListener("contextmenu", (e) => { if (press && (e as PointerEvent).pointerType === "touch") press.menu = e; }, opts);
    window.addEventListener("touchend", (e) => {
        const p = press;
        if (!p?.menu) return;
        // after everyone else had their say
        setTimeout(() => {
            if (press !== p) return;
            press = null;
            if (!p.menu!.defaultPrevented && !e.defaultPrevented && isButton(p.path) && isOnTop(p.path[0], p.x, p.y)) click(p);
        });
    }, opts);
}

const SHOWS = ["opacity", "visibility", "display", "pointer-events"];
const COLOURS = /^(border|outline|box-shadow|background|color)/;
const HOVER = /(?<!\\):hover(?![\w-])/g, HOVER_OVER = /(?<!\\):hover(?![\w-])(?=[^,]*[\s>+~])/g, FOCUS = /(?<!\\):focus(?![\w-])/g, INSIDE = /(?<!\\):focus-within(?![\w-])/g;

/**
 * Highlights only while pressed, and only shows the focus for a keyboard. Text fields always count as :focus-visible.
 * What a tapped row shows, such as its delete button, stays: there's no other way to reach it. So a box around something with
 * the focus changes only where it's all colour.
 */
export function forTouch(selector: string, shows = false, colours = false): string {
    let s = selector.replace(FOCUS, ":focus-visible");
    // :has() can't be in another one
    if (colours && !s.includes(":has(")) s = s.replace(INSIDE, ":is(:focus-visible, :has(:focus-visible))");
    return shows && s.match(HOVER_OVER) ? s.replace(HOVER_OVER, '$&:where(:active, :has(a, button, [role="button"], [tabindex]))') : s.replace(HOVER, ":active");
}

function setupHighlights() {
    let mouse = false;   // in use, not just possible: some phones claim they can hover
    const roots = new Set([new WeakRef<Document | ShadowRoot>(document)]);
    const before = new Map<CSSStyleRule, string>();
    let seen = new WeakSet<CSSStyleSheet>();

    const change = (rules: CSSRuleList) => {
        for (const rule of rules as Iterable<any>) {
            const now = rule.selectorText && !before.has(rule)
                && forTouch(rule.selectorText, [...rule.style].every((p) => SHOWS.includes(p)), [...rule.style].every((p) => COLOURS.test(p)));
            if (now && now !== rule.selectorText) { before.set(rule, rule.selectorText); rule.selectorText = now; }
            if (rule.cssRules?.length) change(rule.cssRules);
            if (rule.styleSheet) look(rule.styleSheet);
        }
    };
    const look = (sheet: CSSStyleSheet) => {
        if (seen.has(sheet)) return;
        seen.add(sheet);
        try { change(sheet.cssRules); } catch { /* another site's */ }
    };
    const update = () => { if (!mouse) for (const ref of roots) {
        const root = ref.deref();
        if (root) for (const sheet of [...root.styleSheets, ...root.adoptedStyleSheets]) look(sheet);
        else roots.delete(ref);
    } };

    // a style whose text changes gets a new sheet
    const changes = new MutationObserver(update);
    const watch = (root: Document | ShadowRoot) => {
        changes.observe(root, { childList: true, subtree: true, characterData: true });
        root.addEventListener("load", (e) => { const { sheet } = e.target as HTMLStyleElement; if (sheet) { seen.delete(sheet); update(); } }, true);
    };
    watch(document);
    // plugins draw their panels in shadow roots
    const { attachShadow } = Element.prototype;
    Element.prototype.attachShadow = function (init) {
        const root = attachShadow.call(this, init);
        roots.add(new WeakRef(root));
        watch(root);
        return root;
    };

    const use = (now: boolean) => {
        if (now === mouse) return;
        mouse = now;
        if (mouse) for (const [rule, selector] of before) rule.selectorText = selector;
        before.clear();
        seen = new WeakSet();
        update();
    };
    window.addEventListener("pointermove", (e) => { if (e.pointerType === "mouse") use(true); }, { capture: true, passive: true });
    window.addEventListener("touchstart", () => use(false), { capture: true, passive: true });
    update();
}

/** Android's list of choices gives the focus back as a keyboard would: the select would stay highlighted. */
function setupSelects() {
    let select: HTMLElement | null = null;
    const opts = { capture: true, passive: true };
    window.addEventListener("touchstart", (e) => { select = e.composedPath().find((t) => t instanceof HTMLSelectElement) as HTMLElement ?? null; }, opts);
    window.addEventListener("keydown", () => { select = null; }, opts);
    // picking the same one again, or none, is no event for the page
    on("focus", () => select?.blur());
}

/** Stremio's menu on a poster gives the focus back to the poster's button as it closes: the poster would stay highlighted. */
function setupPosters() {
    let touched = false, pressed: EventTarget[] = [];
    const opts = { capture: true, passive: true };
    window.addEventListener("touchstart", () => { touched = true; }, opts);
    window.addEventListener("keydown", (e) => { if (e.isTrusted) touched = false; }, opts);
    // a tap's own focus comes with these
    window.addEventListener("mousedown", (e) => { pressed = e.composedPath(); }, opts);
    window.addEventListener("mouseup", () => { pressed = []; }, opts);
    window.addEventListener("focusin", (e) => {
        const t = e.target as HTMLElement;
        if (touched && !pressed.includes(t) && t.closest?.('[class*="meta-item-container"]')) t.blur();
    }, opts);
}

export function setupTaps() {
    setupLongPresses();
    setupHighlights();
    setupSelects();
    setupPosters();
}
