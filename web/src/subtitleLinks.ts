// Some addons list a link that holds no subtitle: one line that says so and stays on screen for the whole film, an empty file, or
// nothing at all. Stremio shows it as it is. Here the next one that works takes its place, before the page sees it.
import Helpers from "@enhanced/utils/Helpers";
import { mendWith } from "./host/fetch";
import { log } from "./log";
import { context } from "./page";
import { inPlayer } from "./player";
import { decode, isMessage, isStyled } from "./subtitleFile";

const TRIES = 8, STATE = 5000, EACH = 8000, ALL = 25_000;   // ms
/** What the page gets instead says which language it is in. */
export const LANGUAGE = "x-subtitle-language";
const OTHER_THINGS = /json|image|script|video|audio|mpegurl|font|css/;

export const playerState = async () => await (window as any).core?.getState?.("player").catch(() => null) ?? null;
export const full = (url: unknown) => { try { return typeof url === "string" ? new URL(url, location.href).href : ""; } catch { return ""; } };
export const tracksOf = (p: any): any[] => [...p?.subtitles ?? [], ...p?.selected?.stream?.subtitles ?? []];
/** Where a file really is: Stremio first asks its own server on this device for it, which turns it into another kind. */
export function origin(url: string): string {
    try {
        const u = new URL(url), from = u.pathname.endsWith("/subtitles.vtt") && u.searchParams.get("from"), proxied = /^\/proxy\/([^/]+)(\/.*)$/.exec(u.pathname);
        if (from) return full(from);
        const host = proxied && new URLSearchParams(proxied[1]).get("d");
        return host ? full(host + proxied![2] + u.search) : url;
    } catch { return url; }
}
export const isAt = (t: any, url: string) => [full(t?.url), full(t?.fallbackUrl)].includes(origin(url));
export const languageName = (code: string) => { try { return new Intl.DisplayNames(["en"], { type: "language" }).of(code) ?? code; } catch { return code; } };
// addons write ara, ar, ar-EG or Arabic
const plain = (code: unknown) => languageName(String(code ?? "")).replace(/\s*\(.*/, "").toLowerCase();
export const sameLanguage = (a: unknown, b: unknown) => !!a && plain(a) === plain(b);

export const within = <T>(p: Promise<T>, ms: number): Promise<T | null> => Promise.race([p, new Promise<null>((r) => setTimeout(() => r(null), ms))]);
const words = (s: string) => new Set(s.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1));
/** The ones made for a release like this film's come first. Otherwise as the addons have them. */
export function byLikeness(tracks: any[], stream: any): any[] {
    const film = words([stream?.behaviorHints?.filename, stream?.name, stream?.title, stream?.description].filter(Boolean).join(" "));
    const like = (t: any) => [...words([t.label, t.name, t.title, t.id, t.subtitleFileName, t.movieReleaseName, t.url?.split("/").pop()].filter(Boolean).join(" "))].filter((w) => film.has(w)).length;
    return tracks.map((t, i) => ({ t, i, n: like(t) })).sort((a, b) => b.n - a.n || a.i - b.i).map((x) => x.t);
}

let dead = new Set<string>();   // links without a subtitle, in this film
let mended = new Map<string, { text: string; language: string }>();   // Stremio asks twice at the start
const say = (text: string) => Helpers.createToast("enhanced-subtitles", "Subtitles", text, "info", 5000);
export const answer = (m: { text: string; language: string }) => new Response(m.text, { headers: { "content-type": "text/plain; charset=utf-8", [LANGUAGE]: m.language } });

async function mend(asked: string, res: Response | null, get: (url: string) => Promise<Response>): Promise<Response | null> {
    if (!inPlayer() || res?.ok && OTHER_THINGS.test(res.headers.get("content-type") ?? "")) return null;
    const url = origin(asked), before = mended.get(url);
    if (before) return answer(before);
    const copy = res?.ok ? res.clone() : null;
    const p = await within(playerState(), STATE), tracks = tracksOf(p), track = tracks.find((t) => isAt(t, url));
    // a second address of its own is Stremio's to try, and after its server the file itself
    if (!track || !copy && asked !== url || !copy && full(track.url) === url && track.fallbackUrl && full(track.fallbackUrl) !== url) { void copy?.body?.cancel(); return null; }
    if (copy && !isMessage(decode(new Uint8Array(await copy.arrayBuffer()), track.lang))) return null;

    const film = location.hash, end = performance.now() + ALL;
    dead.add(url);
    const settings = (await within(context(), 1500))?.profile?.settings;
    const languages = [track.lang];
    if (sameLanguage(track.lang, settings?.subtitlesLanguage) && settings?.secondarySubtitlesLanguage && !sameLanguage(track.lang, settings.secondarySubtitlesLanguage)) languages.push(settings.secondarySubtitlesLanguage);
    const styled = /\.(ass|ssa)(\?|$)/i.test(url);   // Stremio goes by the name, so only one of the same kind will do
    for (const language of languages) {
        let tries = 0;
        for (const t of byLikeness(tracks.filter((t) => sameLanguage(t.lang, language)), p?.selected?.stream)) {
            const other = full(t.url);
            if (!other || dead.has(other) || tries++ >= TRIES || performance.now() > end) continue;
            let text = "";
            for (const address of new Set([other, full(t.fallbackUrl)])) {
                const r = address && isMessage(text) ? await within(get(address).catch(() => null), EACH) : null;
                if (r?.ok) text = decode(new Uint8Array(await within(r.arrayBuffer(), EACH) ?? new ArrayBuffer(0)), t.lang);
            }
            if (location.hash !== film) return null;
            if (isMessage(text)) { dead.add(other); continue; }
            if (styled && !isStyled(text)) continue;
            const m = { text, language: t.lang };
            mended.set(url, m);
            log.info(`subtitles: a link without a subtitle, ${dead.size} so far: another ${languageName(t.lang)} one instead`);
            say(`That link has no subtitle in it. Here's another ${languageName(t.lang)} one.`);
            return answer(m);
        }
    }
    log.info(`subtitles: a link without a subtitle, and no other ${languages.map(languageName).join(" or ")} one that works`);
    say(`That link has no subtitle in it, and there's no other ${languages.map(languageName).join(" or ")} one that works for this title.`);
    return null;
}

export function setupSubtitleLinks() {
    mendWith(mend);
    window.addEventListener("hashchange", () => { dead = new Set(); mended = new Map(); });
}
