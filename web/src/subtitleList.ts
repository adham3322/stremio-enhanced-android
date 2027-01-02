// Stremio lists every subtitle an addon offers, also the links that hold none: an addon can list the packs of a whole season without
// knowing whether this episode is in them. Opened, those show a message for the whole film. So every link is opened once before it's
// listed. The ones without a subtitle never reach Stremio's menu, and the others get the name of the release they were made for, if the
// file says it. What was downloaded for this is kept, so choosing one doesn't ask the addon again.
import Helpers from "@enhanced/utils/Helpers";
import { existsSync, readFileSync, writeFileSync, ROOT } from "./shims/fs";
import { answerFirst, fetchQuietly } from "./host/fetch";
import { log } from "./log";
import { context } from "./page";
import { inPlayer } from "./player";
import { decode, isMessage, isRefusal, nameIn, shortName } from "./subtitleFile";
import { answer, byLikeness, full, languageName, origin, sameLanguage, within } from "./subtitleLinks";

interface Verdict { ok: boolean; name: string }
const FILE = ROOT + "subtitle-links.json", KEPT = 2000, DAY = 86_400_000, DAYS = { ok: 30, dead: 3 };
const AT_ONCE = 4, MOST = 80, EACH = 8000, WAIT = 8000;   // ms
const OFFICIAL = /(^|\.)strem\.io$/;   // Stremio's own subtitles: always files

// when Stremio's menu is a sheet or a side panel (its Player.js)
const PHONE = ["(orientation: portrait) and (max-width: 640px)", "(orientation: landscape) and (max-width: 1000px) and (max-height: 500px)"];

const verdicts = new Map<string, Verdict>(), unsure = new Set<string>();   // unsure: no answer, so listed, and asked again next time
let texts = new Map<string, { text: string; language: string }>();
let queue: any[] = [], asked = new Set<string>(), opened = 0, running = 0, busy = false;   // busy: an addon asked not to be asked any more
let shown = false, timer: ReturnType<typeof setTimeout> | undefined, told = false;   // not before all are known, or after a while: Stremio takes the first good one it sees
let version = 0, last: { key: string; list: any[] } | null = null;
let wanted: string[] = [];
let first = { list: "", title: "" };   // for which title a list was seen first

// --- what was found before. Links can hold an addon's key, so only a number made from each is stored
export function mark(url: string): string {
    let a = 0xdeadbeef, b = 0x41c6ce57;
    for (let i = 0; i < url.length; i++) { const c = url.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
    a = Math.imul(a ^ a >>> 16, 2246822507) ^ Math.imul(b ^ b >>> 13, 3266489909); b = Math.imul(b ^ b >>> 16, 2246822507) ^ Math.imul(a ^ a >>> 13, 3266489909);
    return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}
let stored: Record<string, [day: number, name: string | 0]> | null = null, saving: ReturnType<typeof setTimeout> | undefined;
function before(): NonNullable<typeof stored> {
    if (!stored) try { stored = existsSync(FILE) ? JSON.parse(readFileSync(FILE)) : {}; } catch { stored = {}; }
    return stored!;
}
function remember(url: string, v: Verdict) {
    before()[mark(url)] = [Math.floor(Date.now() / DAY), v.ok ? v.name : 0];
    clearTimeout(saving);
    saving = setTimeout(() => writeFileSync(FILE, JSON.stringify(stored = Object.fromEntries(Object.entries(before()).slice(-KEPT)))), 2000);
}
function known(url: string): Verdict | null {
    const [day, name] = before()[mark(url)] ?? [];
    if (day === undefined || Math.floor(Date.now() / DAY) - day > (name === 0 ? DAYS.dead : DAYS.ok)) return null;
    return { ok: name !== 0, name: name || "" };
}

const addressesOf = (t: any) => [...new Set([full(t.url), full(t.fallbackUrl)])].filter(Boolean);
const isOfficial = (t: any) => addressesOf(t).some((a) => OFFICIAL.test(new URL(a).hostname));

function settle(t: any, v: Verdict, keep: boolean) {
    verdicts.set(full(t.url), v);
    if (keep) remember(full(t.fallbackUrl) || full(t.url), v); else unsure.add(full(t.url));
    version++;
}
async function judge(t: any, film: string) {
    let text = "", sure = true, lasting = true;
    for (const address of addressesOf(t)) {
        const r = await within(fetchQuietly(address).catch(() => null), EACH);
        if (r?.status === 429) busy = true;
        // no answer, or a server in trouble, says nothing about the subtitle
        const file = r && r.status !== 429 && r.status < 500 ? await within(r.arrayBuffer(), EACH) : null;
        sure = !!file;
        if (!file) continue;
        lasting = r!.ok || r!.status === 404 || r!.status === 410;
        if (r!.ok) text = decode(new Uint8Array(file), t.lang);
        if (!isMessage(text)) break;
        // this says something about the addon, and nothing about the others
        if (isRefusal(text)) { busy = true; return settle(t, { ok: false, name: "" }, false); }
    }
    const good = !isMessage(text);
    if (good && location.hash === film) texts.set(full(t.url), { text, language: t.lang });
    settle(t, { ok: good || !sure, name: good ? nameIn(text) : "" }, good || sure && lasting);
}

function pump() {
    const film = location.hash;
    if (busy || opened >= MOST) for (const t of queue.splice(0)) settle(t, { ok: true, name: "" }, false);
    while (running < AT_ONCE && queue.length) {
        // the languages that are wanted come first
        const rank = (t: any) => { const i = wanted.findIndex((l) => sameLanguage(l, t.lang)); return i < 0 ? 9 : i; };
        const t = queue.splice(queue.reduce((best, x, i) => rank(x) < rank(queue[best]) ? i : best, 0), 1)[0];
        running++; opened++;
        void judge(t, film).catch((e) => { log.warn(`subtitles: ${e.message}`); settle(t, { ok: true, name: "" }, false); }).finally(() => {
            running--;
            pump();
            if (shown) refresh();
        });
    }
    if (!running && !queue.length && asked.size && !shown) show();
}
function show() {
    clearTimeout(timer);
    shown = true;
    refresh();
}
let soon: ReturnType<typeof setTimeout> | undefined;
// Stremio reads the list again when its core says that something changed
const refresh = () => { soon ??= setTimeout(() => { soon = undefined; version++; (window as any).onCoreEvent?.({ name: "NewState", args: ["player"] }); }, 300); };

/** What Stremio's page gets to see of the player. */
export function tidy(state: any): any {
    const all: any[] = state?.subtitles;
    if (!Array.isArray(all) || !all.length || !inPlayer()) return state;
    // going from one episode to the next, Stremio's core keeps the old one's list until the new one comes
    const seen = { list: all.map((t) => t.url).join("\n"), title: JSON.stringify(state.selected?.subtitlesPath ?? state.selected?.streamRequest?.path ?? null) };
    if (seen.list !== first.list) first = seen;
    if (seen.title !== first.title) return { ...state, subtitles: [] };
    const key = [location.hash.length, all.length, all[0].url, all[all.length - 1].url, all.map((t) => t.id).join().length].join();
    if (last?.key === `${key} ${version} ${shown}`) return { ...state, subtitles: last.list };
    for (const t of all) {
        const url = full(t.url);
        if (!url || asked.has(url) || verdicts.has(url)) continue;
        const v = isOfficial(t) ? { ok: true, name: "" } : known(full(t.fallbackUrl) || url);
        if (v) { verdicts.set(url, v); continue; }
        asked.add(url);
        queue.push(t);
    }
    if (queue.length) {
        if (!shown) timer ??= setTimeout(show, WAIT);
        void preferred().catch(() => {}).then(pump);
    } else if (!running) shown = true;
    const unnamed = (t: any) => !t.label || /^https?:/.test(t.label);
    const list = all.filter((t) => { const v = verdicts.get(full(t.url)); return v ? v.ok && (shown || isOfficial(t)) : !full(t.url); })
        .map((t) => { const name = unnamed(t) && verdicts.get(full(t.url))?.name; return name ? { ...t, label: name, named: true } : t; });
    // on a phone Stremio's menu only shows where a subtitle is from, so there the name goes with that
    const narrow = PHONE.some((q) => window.matchMedia?.(q).matches);
    const sorted = byLikeness(list, state.selected?.stream).map(({ named, ...t }) => {
        if (!named) return t;
        const label = shortName(t.label);
        return { ...t, label, ...(narrow && t.origin && { origin: `${label} · ${t.origin}` }) };
    });
    last = { key: `${key} ${version} ${shown}`, list: sorted };
    if (!running && !queue.length && shown && !told) void report(all, list);
    return { ...state, subtitles: sorted };
}

async function preferred() {
    const s = (await within(context(), 1000) as any)?.profile?.settings;
    wanted = [s?.subtitlesLanguage, s?.secondarySubtitlesLanguage].filter(Boolean);
}
async function report(all: any[], list: any[]) {
    told = true;
    const gone = all.length - list.length;
    if (!gone) return;
    log.info(`subtitles: ${gone} of ${all.length} links hold no subtitle and aren't listed`);
    await preferred().catch(() => {});
    const language = wanted[0], of = (x: any[]) => x.filter((t) => sameLanguage(t.lang, language)).length;
    if (language && of(all) && !of(list)) Helpers.createToast("enhanced-subtitles", "Subtitles", `The addons list ${of(all)} ${languageName(language)} subtitles for this title, but none of them works.`, "info", 6000);
}

export function setupSubtitleList() {
    answerFirst((url) => { const m = inPlayer() && texts.size ? texts.get(origin(url)) : undefined; return m ? answer(m) : null; });
    window.addEventListener("hashchange", () => {
        for (const url of unsure) verdicts.delete(url);
        unsure.clear();
        texts = new Map(); queue = []; asked = new Set(); opened = 0; busy = false; shown = false; told = false; last = null;
        clearTimeout(timer); timer = undefined;
    });
}
