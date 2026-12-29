// Rows of posters glide on after a flick. Left to WebView they shoot off at several times the finger's speed and stop dead, because
// Stremio's rows snap to a poster: ours start gentler, slow down evenly and still end at a poster.
// Drags with a finger only: a remote, a controller and the keyboard keep Stremio's own way

const ROW = '[class*="meta-items-container"]';
const PUSH = 1.5;         // times the finger's speed
const GLIDE = 420;        // ms until about a third of the speed is left
const SETTLE = 90;        // the same, from a slow drag to the nearest poster
const CUT = 0.02;         // of the way: the last creeping bit is left out
const RECENT = 80;        // ms of the drag that count for its speed
const AGAIN = 250;        // ms: a flick this quick on a moving row adds to its speed
const STILL = 0.08, MOVING = 0.15;   // px/ms

type Spot = [at: number, left: number];

/** The speed at the end of a drag, in px/ms. None after the finger rested. */
export function dragSpeed(spots: Spot[], now: number): number {
    const recent = spots.filter(([at]) => now - at <= RECENT);
    if (recent.length < 2) return 0;
    const [a, b] = [recent[0], recent[recent.length - 1]], v = (b[1] - a[1]) / Math.max(now - a[0], 1);
    return Math.abs(v) < STILL ? 0 : v;
}

/** The speed a glide starts with. `left` is what the row still had when the finger came down `ms` ago. */
export const push = (drag: number, left: number, ms: number) => drag * PUSH + (drag * left > 0 && ms < AGAIN ? left : 0);

/** Where a glide ends: at the poster nearest to where it would stop, but never back. Past the ends of the row it isn't held back. */
export function landing(from: number, speed: number, posters: number[], max: number): number {
    const to = from + speed * GLIDE;
    if (to <= 0 || to >= max) return speed ? to : Math.min(Math.max(to, 0), max);
    const ahead = [...posters.filter((p) => p < max), max].filter((p) => speed > 0 ? p >= from : speed < 0 ? p <= from : true);
    return ahead.reduce((best, p) => Math.abs(p - to) < Math.abs(best - to) ? p : best, ahead[0] ?? 0);
}

let row: HTMLElement | null = null;   // held by the finger, or gliding
let spots: Spot[] = [];
let frame = 0, speed = 0;
let start = { at: 0, left: 0, speed: 0 };   // when the finger came down
let caught = false;   // the finger stopped a moving row: that's no tap on a poster

const each = (step: (now: number) => void) => { cancelAnimationFrame(frame); frame = requestAnimationFrame(step); };

function posters(el: HTMLElement) {
    const left = el.getBoundingClientRect().left + (parseFloat(getComputedStyle(el).scrollPaddingLeft) || 0);
    return [...el.children].map((p) => el.scrollLeft + p.getBoundingClientRect().left - left);
}

function finish() {
    cancelAnimationFrame(frame);
    if (row) row.style.scrollSnapType = "";
    row = null;
    speed = 0;
}

function follow(now: number) {
    if (!row) return;
    spots.push([now, row.scrollLeft]);
    if (spots.length > 60) spots.shift();
    each(follow);
}

function glide(el: HTMLElement) {
    const at = performance.now(), from = el.scrollLeft, v = push(dragSpeed(spots, at), start.speed, at - start.at), max = el.scrollWidth - el.clientWidth;
    const to = landing(from, v, posters(el), max), slow = v ? GLIDE : SETTLE, end = Math.min(Math.max(to, 0), max);
    const step = (now: number) => {
        if (!el.isConnected) return finish();
        const rest = (to - from) * ((1 + CUT) * Math.exp(-Math.max(now - at, 0) / slow) - CUT), want = to - rest, left = el.scrollLeft;
        speed = rest / slow;
        if (rest * (to - from) <= 0 || want <= 0 && to <= from || want >= max && to >= from) { el.scrollLeft = end; return finish(); }
        // WebView's own glide goes on underneath, and is never pulled back
        if (!v || (to > from ? want > left : want < left)) el.scrollLeft = want;
        each(step);
    };
    speed = (to - from) / slow;
    each(step);
}

export function setupRows() {
    const opts = { capture: true, passive: true };
    document.addEventListener("touchstart", (e) => {
        const el = (e.target as Element).closest?.<HTMLElement>(ROW) ?? null;
        caught = !!el && el === row && Math.abs(speed) > MOVING;
        if (el !== row) finish();
        if (!el || el.scrollWidth <= el.clientWidth || getComputedStyle(el).direction === "rtl") return;
        row = el;
        start = { at: performance.now(), left: el.scrollLeft, speed };
        speed = 0;
        spots = [];
        el.style.scrollSnapType = "none";
        follow(performance.now());
    }, opts);
    for (const type of ["touchend", "touchcancel"]) document.addEventListener(type, (e) => {
        if (!row || (e as TouchEvent).touches.length) return;
        if (row.scrollLeft === start.left && !caught) finish();
        else glide(row);
    }, opts);
    document.addEventListener("click", (e) => {
        if (!caught) return;
        caught = false;
        e.preventDefault();
        e.stopPropagation();
    }, true);
}
