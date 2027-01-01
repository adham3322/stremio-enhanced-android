// The quality of YouTube titles, which play in YouTube's own player: a frame inside Stremio's. Since 2019 nobody can set it from outside
// (developers.google.com/youtube/iframe_api_revision_history, 24 October 2019): YouTube goes by how large its player is and how quick the
// connection is. So a choice makes the player that large, and its picture is fitted to the screen. What YouTube really sends, it says itself.
import { inPlayer, playerBox } from "./player";
import { onDraw } from "./page";
import { onPrefs, prefs } from "./host/prefs";

const LINES: Record<string, number> = { tiny: 144, small: 240, medium: 360, large: 480, hd720: 720, hd1080: 1080, hd1440: 1440, hd2160: 2160, hd2880: 2880, highres: 4320 };
const SMALLEST = 270;    // YouTube's own advice for a player
const PATIENCE = 20000;  // ms before a player that gets less than it could is made larger once more

export const youtubeFrame = () => (inPlayer() ? playerBox()?.querySelector<HTMLIFrameElement>('iframe[src*="youtube.com/embed"], iframe[src*="youtube-nocookie.com/embed"]') : null) ?? null;

export interface Sent { now: number; best: number }
/** What a message from YouTube's player says about the quality, in lines. 0 is unknown. */
export function heard(data: unknown, before: Sent): Sent {
    let m: any = data;
    if (typeof m === "string") try { m = JSON.parse(m); } catch { return before; }
    if (m?.event === "onPlaybackQualityChange") return { ...before, now: LINES[typeof m.info === "string" ? m.info : m.info?.data] ?? before.now };
    const info = m?.info;
    if ((m?.event !== "infoDelivery" && m?.event !== "initialDelivery") || !info) return before;
    const levels = Array.isArray(info.availableQualityLevels) ? info.availableQualityLevels.map((l: string) => LINES[l] ?? 0) : [];
    return { now: LINES[info.playbackQuality] ?? before.now, best: levels.length ? Math.max(...levels) : before.best };
}

/** How large the player has to be for so many [lines] in a box, and how much smaller it's shown. [sure]: screen points per pixel don't count. */
export function playerSize(lines: number, box: { width: number; height: number }, ratio: number, sure: boolean) {
    const film = Math.min(box.height, box.width * 9 / 16);   // the lines are the film's, not those of the bars around it
    if (!lines || film <= 0) return null;
    const scale = Math.max(SMALLEST, sure ? lines : lines / Math.max(1, ratio)) / film;
    return { width: Math.round(box.width * scale), height: Math.round(box.height * scale), shown: 1 / scale };
}

export function explainYoutube(sent: Sent, wanted: number): string[] {
    const name = (lines: number) => lines === 2160 ? "4K" : `${lines}p`;
    if (!sent.now) return ["Waiting for the video"];
    const out = [`YouTube is sending ${name(sent.now)}`];
    if (sent.best) out.push(`The best it has for this video: ${name(sent.best)}`);
    if (wanted && sent.best && wanted > sent.best) out.push(`${name(wanted)} isn't there for this video`);
    else if (wanted && sent.now < wanted) out.push("A change can take a minute. YouTube has the last word, and a slow connection gets less");
    return out;
}

let sent: Sent = { now: 0, best: 0 };
export const youtubeSends = () => sent;
let frame: HTMLIFrameElement | null = null;
let sure = false;
let later: ReturnType<typeof setTimeout> | undefined;

function fit() {
    const box = frame?.parentElement?.getBoundingClientRect();
    if (!frame || !box) return;
    const size = playerSize(prefs.youtubeQuality, box, window.devicePixelRatio, sure);
    const set = (name: string, value: string) => value ? frame!.style.setProperty(name, value, "important") : frame!.style.removeProperty(name);
    set("width", size ? `${size.width}px` : "");
    set("height", size ? `${size.height}px` : "");
    for (const name of ["max-width", "max-height"]) set(name, size ? "none" : "");
    set("transform-origin", size ? "0 0" : "");
    set("transform", size ? `scale(${size.shown})` : "");
    for (const [name, value] of [["position", "absolute"], ["top", "0"], ["left", "0"]]) set(name, size ? value : "");
}

function ask() {
    clearTimeout(later);
    sure = false;
    fit();
    const wanted = prefs.youtubeQuality;
    if (!wanted || window.devicePixelRatio <= 1) return;
    later = setTimeout(() => { if (frame?.isConnected && sent.now && sent.now < Math.min(wanted, sent.best || wanted)) { sure = true; fit(); } }, PATIENCE);
}

export function setupYoutube() {
    const look = () => {
        const now = youtubeFrame();
        if (now === frame) return;
        frame = now;
        sent = { now: 0, best: 0 };
        ask();
    };
    onDraw(look);
    window.addEventListener("hashchange", look);
    window.addEventListener("resize", fit);
    window.addEventListener("message", (e) => {
        if (frame && e.source === frame.contentWindow && /^https:\/\/www\.youtube(-nocookie)?\.com$/.test(e.origin)) sent = heard(e.data, sent);
    });
    let before = prefs.youtubeQuality;
    onPrefs(() => { if (prefs.youtubeQuality !== before) { before = prefs.youtubeQuality; ask(); } });
    look();
}
