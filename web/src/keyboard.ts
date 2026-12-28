// In the player the keyboard lies over the page, so that the film and its controls stay put: only the sheet or dialog that is typed in moves up
import { on } from "./native";

const GAP = 12;
let height = 0;   // of the keyboard, in CSS pixels
let lifted: HTMLElement | null = null;

// the field with the focus, also inside a plugin's shadow root
function focused(): Element | null {
    let e = document.activeElement;
    while (e?.shadowRoot?.activeElement) e = e.shadowRoot.activeElement;
    return e;
}

const parent = (e: Element): Element | null => e.assignedSlot ?? e.parentElement ?? ((e.getRootNode() as ShadowRoot).host ?? null);

// the outermost part that floats over the player
function sheetOf(field: Element): HTMLElement | null {
    let sheet: HTMLElement | null = null;
    for (let e: Element | null = field; e; e = parent(e)) if (getComputedStyle(e).position === "fixed") sheet = e as HTMLElement;
    return sheet;
}

const shift = (e: HTMLElement) => parseFloat(e.style.translate.split(" ")[1] ?? "0") || 0;

function move(e: HTMLElement, y: number) {
    const from = shift(e);
    if (from === y) return;
    e.style.translate = y ? `0 ${y}px` : "";
    e.animate([{ translate: `0 ${from}px` }, { translate: `0 ${y}px` }], { duration: 200, easing: "ease-out" });
}

function lift() {
    const field = height ? focused() : null;
    const sheet = field?.matches("input, textarea, [contenteditable]") ? sheetOf(field) : null;
    if (lifted && lifted !== sheet) move(lifted, 0);
    lifted = sheet;
    if (!field || !sheet) return;
    // from one field to the next inside a shadow root, the document hears nothing
    field.getRootNode().addEventListener("focusin", lift);
    const box = field.getBoundingClientRect(), y = shift(sheet), top = box.top - y, bottom = box.bottom - y;
    // a field higher than the room that's left keeps its top in sight
    move(sheet, Math.round(Math.min(0, Math.max(innerHeight - height - GAP - bottom, GAP - top))));
}

export function setupKeyboard() {
    on("keyboard", (d: { height: number }) => { height = d.height / devicePixelRatio; lift(); });
    document.addEventListener("focusin", lift);
}
