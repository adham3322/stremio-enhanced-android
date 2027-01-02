// Puts addons' subtitles in time with the film. The app listens to the film and finds where the lines belong (SubtitleSync.kt); this
// notices which file Stremio shows, and hands it back with the right times, the way a file dropped on the player arrives. Stremio's
// menu then has both: this one, and the file as it was. It has nothing to do with the Auto Sync that Stremio's supporters get.
import Helpers from "@enhanced/utils/Helpers";
import { existsSync, readFileSync, writeFileSync, ROOT } from "./shims/fs";
import { onFetched } from "./host/fetch";
import { onLoad } from "./host/loading";
import { onPrefs, prefs } from "./host/prefs";
import { log } from "./log";
import { on, tell } from "./native";
import { context } from "./page";
import { inPlayer } from "./player";
import { decode, isStyled, retime, timesOf, type Times } from "./subtitleFile";

interface Timing { speed: number; shift: number }
interface Shown { url: string; name: string; text: string; times: Times }
type State = "" | "listening" | "moved" | "fine" | "nothing" | "undone";

const FILE = ROOT + "subtitle-timings.json";
const KEPT = 200;
const NOTICEABLE = 0.3;   // seconds
const SOON = 5000;   // ms: nobody goes back to the file as it came this fast
let shown: Shown | null = null;
let state: State = "", timing: Timing | null = null;
let length = 0, embedded = false, asked = false;
let chosen = false;   // just now, by Stremio or in its menu. Otherwise the film only started again
let handed = new Map<string, { times: number; at: number }>();   // files given back in this film: how often, and when last
let fetched = false, reminders: Array<ReturnType<typeof setTimeout>> = [];   // for this loading of the film

const player = async () => await (window as any).core?.getState?.("player").catch(() => null) ?? null;

// --- what was found before, for this film and file
export const keyOf = (t: Times, length: number) => [Math.round(length), t.starts.length, t.starts[0], t.ends[t.ends.length - 1]].join("/");
function known(): Record<string, Timing> {
    try { return existsSync(FILE) ? JSON.parse(readFileSync(FILE)) : {}; } catch { return {}; }
}
function remember(key: string, t: Timing) {
    const { [key]: _, ...rest } = known();
    writeFileSync(FILE, JSON.stringify(Object.fromEntries([...Object.entries(rest).slice(1 - KEPT), [key, t]])));
}

/** "11.5 s later", "0.4 s earlier and 4% slower", or "" if it's as it was. */
export function moveOf({ speed, shift }: Timing): string {
    const by = Math.abs(shift) < NOTICEABLE ? "" : `${Math.abs(shift).toFixed(1)} s ${shift > 0 ? "later" : "earlier"}`;
    const pace = Math.abs(speed - 1) < 0.005 ? "" : `${Math.round(Math.abs(speed - 1) * 100)}% ${speed > 1 ? "slower" : "faster"}`;
    return [by, pace].filter(Boolean).join(" and ");
}
/** One line for the panel. */
export function subtitleStatus(): string | null {
    if (!prefs.subtitleSync || !shown || !state || embedded) return null;
    return { listening: "Subtitles: listening to the film to line them up", moved: `Subtitles: lined up, ${timing ? moveOf(timing) : ""}`, fine: "Subtitles: in time with the film",
        nothing: "Subtitles: couldn't be lined up with this film", undone: "Subtitles: as they came" }[state];
}

function begin() {
    if (!shown || !length || asked || embedded || state === "undone" || !prefs.subtitleSync) return;
    asked = true;
    const last = handed.get(shown.url);
    // chosen again after it was put right: then it's wanted as it is
    if (last && chosen && performance.now() - last.at > SOON) { state = "undone"; return tell("subtitles.stop"); }
    const again = !!last && !chosen;
    chosen = false;
    const before = known()[keyOf(shown.times, length)] ?? null;
    if (!again) { timing = null; state = "listening"; if (before) void hand(before); }
    tell("subtitles.sync", shown.times.starts, shown.times.ends, before?.speed ?? null, before?.shift ?? null);
}

async function hand(t: Timing) {
    const now = shown, p = await player();
    // turned off, or another one chosen, since it was asked
    if (!now || now !== shown || embedded || p?.streamState?.subtitlesEnabled === false) return;
    // Stremio remembers a delay set by hand for this title, and adds it to any file
    const own = (Number(p?.streamState?.subtitleDelay) || 0) / 1000, rest = { speed: t.speed, shift: t.shift - own };
    const first = timing === null;
    timing = t;
    if (first && !handed.has(now.url) && !moveOf(rest)) { state = "fine"; return; }
    state = "moved";
    const times = (handed.get(now.url)?.times ?? 0) + 1;
    handed.set(now.url, { times, at: performance.now() });
    fetched = true;
    const name = `${now.name}, in time${times > 1 ? ` ${times}` : ""}.${isStyled(now.text) ? "ass" : "srt"}`;
    const data = new DataTransfer();
    data.items.add(new File([retime(now.text, rest.speed, rest.shift)], name, { type: "application/x-subrip" }));
    window.dispatchEvent(new DragEvent("drop", { dataTransfer: data, cancelable: true }));
    log.info(`subtitles: ${moveOf(t) || "back to how they were"}`);
    Helpers.createToast("enhanced-subtitles", "Subtitles", `Lined up with the film: ${moveOf(t) || "as they were"}`, "info", 4000);
}

const full = (url: unknown) => { try { return typeof url === "string" ? new URL(url, location.href).href : ""; } catch { return ""; } };
/** The subtitle of this film that comes from [url], if it's one. */
async function trackAt(url: string): Promise<any> {
    const p = await player();
    return [...p?.subtitles ?? [], ...p?.selected?.stream?.subtitles ?? []].find((t: any) => full(t?.url) === url || full(t?.fallbackUrl) === url);
}
/** On a slow device Stremio can miss its own choice of a subtitle, when the film is loaded twice. Its key for subtitles makes the same choice. */
async function remind() {
    const p = await player(), wanted = (await context())?.profile?.settings?.subtitlesLanguage;
    if (fetched || embedded || !inPlayer() || !wanted || p?.streamState?.subtitlesEnabled === false) return;
    if (![...p?.subtitles ?? [], ...p?.selected?.stream?.subtitles ?? []].some((t: any) => languageName(t?.lang ?? "") === languageName(wanted))) return;
    fetched = true;
    log.info("subtitles: none was chosen, so Stremio is asked again");
    for (const type of ["keydown", "keyup"]) document.body.dispatchEvent(new KeyboardEvent(type, { key: "c", code: "KeyC", bubbles: true, cancelable: true }));
}
const languageName = (code: string) => { try { return new Intl.DisplayNames(["en"], { type: "language" }).of(code) ?? code; } catch { return code; } };

export function setupSubtitleSync() {
    onFetched(async (url, res) => {
        if (!inPlayer() || !res.ok || /json|image|script|video|audio|mpegurl|font/.test(res.headers.get("content-type") ?? "")) return;
        const copy = res.clone();   // now: later the page has read it
        const track = await trackAt(url);
        if (!track) return void copy.body?.cancel();
        fetched = true;
        void copy.arrayBuffer().then((b) => {
            const text = decode(new Uint8Array(b), track.lang), times = timesOf(text);
            tell("subtitles.stop");
            state = "";
            shown = times.starts.length < 20 ? null : { url, name: languageName(track.lang), text, times };
            asked = false;
            chosen = true;
            begin();
        }).catch((e) => log.warn(`subtitles: ${e.message}`));
    });
    // everything the player was given before is gone from it then
    onLoad(() => {
        handed = new Map(); timing = null; state = ""; asked = false; fetched = false;
        for (const t of reminders) clearTimeout(t);
        reminders = [10_000, 25_000].map((ms) => setTimeout(() => void remind(), ms));
    });
    on("mpv", (e: { type: string; name: string; value: string | null }) => {
        if (e.type === "start") { length = 0; asked = false; embedded = false; tell("subtitles.stop"); }
        else if (e.type === "prop" && e.name === "duration" && e.value) { length = Number(e.value) || 0; begin(); }
        else if (e.type === "prop" && e.name === "track-list" && e.value) {
            let tracks: any[] = [];
            try { tracks = JSON.parse(e.value); } catch { /* none then */ }
            const before = embedded;
            embedded = tracks.some((t) => t.type === "sub" && t.selected);   // one from inside the film, made for it
            if (embedded === before) return;
            if (embedded) tell("subtitles.stop");
            asked = false;
            begin();
        }
    });
    on("subtitles", (e: { state: string } & Timing) => {
        if (e.state === "found" && shown) {
            remember(keyOf(shown.times, length), { speed: e.speed, shift: e.shift });
            // the same as what it has already
            if (timing && moveOf({ speed: 1, shift: timing.shift - e.shift }) === "" && Math.abs(timing.speed - e.speed) < 0.001) return;
            void hand({ speed: e.speed, shift: e.shift });
        } else if (e.state === "nothing") { if (!timing) state = "nothing"; }
        else if (e.state === "listening" && !timing) state = "listening";
    });
    let on_ = prefs.subtitleSync;
    onPrefs(() => {
        if (on_ === prefs.subtitleSync) return;
        on_ = prefs.subtitleSync;
        asked = false;
        if (on_) begin(); else tell("subtitles.stop");
    });
    // another film, or none
    window.addEventListener("hashchange", () => {
        tell("subtitles.stop");
        shown = null; timing = null; state = ""; length = 0; handed = new Map();
        for (const t of reminders) clearTimeout(t);
    });
}
