// Which installed addons have a newer manifest, and how Stremio takes it: with its own "upgrade addon", as the button in an addon's
// details does for one. Nothing here draws anything (see addonsPage.ts)
import { context } from "./page";

export interface Manifest { id: string; version: string; name: string; types: string[]; resources: Array<string | { name: string }>; [more: string]: any }
export interface Addon { manifest: Manifest; transportUrl: string; flags?: { official?: boolean; protected?: boolean } }
export type State = "update" | "current" | "silent" | "other" | "asks" | "own";
export interface Checked { addon: Addon; state: State; now?: Manifest }

/** The same text for the same manifest, whatever order a server lists its fields in. */
function canon(v: any): string {
    if (Array.isArray(v)) return `[${v.map(canon).join()}]`;
    if (v && typeof v === "object") return `{${Object.keys(v).sort().filter((k) => v[k] !== undefined && v[k] !== null).map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join()}}`;
    return JSON.stringify(v);
}

// Stremio fills in and drops some fields when it stores a manifest, so only what makes a difference to the user counts as a change
const FIELDS = ["version", "name", "description", "logo", "background", "types", "resources", "idPrefixes", "catalogs", "addonCatalogs", "behaviorHints"];
const catalog = (c: any) => ({
    type: c.type, id: c.id, name: c.name, extra: (c.extra ?? []).map((e: any) => e.name).sort(),
    genres: (c.extra ?? []).filter((e: any) => e.name === "genre").flatMap((e: any) => e.options ?? []).concat(c.extra ? [] : c.genres ?? []),
});
export function gist(m: Manifest): string {
    const out: Record<string, unknown> = {};
    for (const field of FIELDS) {
        let v = m[field];
        if (v === undefined || v === null || v === "" || Array.isArray(v) && !v.length) continue;
        if (field === "behaviorHints") {
            v = Object.fromEntries(Object.entries(v).filter(([, on]) => on));
            if (!Object.keys(v).length) continue;
        }
        if (field === "catalogs" || field === "addonCatalogs") v = v.map(catalog);
        out[field] = v;
    }
    return canon(out);
}
const mark = (m: Manifest) => { let h = 5381; for (const c of gist(m)) h = (h * 33 ^ c.charCodeAt(0)) >>> 0; return `${m.version}:${h}`; };

// What was taken last, by address: an addon that Stremio stores in a way of its own would otherwise ask again every time
const TAKEN = "enhanced-android-addons-taken";
const taken = (): Record<string, string> => { try { return JSON.parse(localStorage.getItem(TAKEN) ?? "{}") ?? {}; } catch { return {}; } };
function remember(url: string, m: Manifest | null) {
    const all = taken();
    if (m) all[url] = mark(m); else delete all[url];
    try { localStorage.setItem(TAKEN, JSON.stringify(all)); } catch { /* then it asks again */ }
}

const valid = (m: any): m is Manifest => !!m && ["id", "version", "name"].every((k) => typeof m[k] === "string" && m[k]) && Array.isArray(m.types) && Array.isArray(m.resources);
// Stremio asks before an addon may see what you watch. That stays a question for the user
const WATCHES = ["player", "library"];
const watches = (m: Manifest) => m.resources.some((r) => WATCHES.includes(typeof r === "string" ? r : r?.name));

export function judge(addon: Addon, now: unknown): State {
    if (!valid(now)) return "silent";
    if (now.id !== addon.manifest.id) return "other";
    if (gist(now) === gist(addon.manifest) || taken()[addon.transportUrl] === mark(now)) return "current";
    if (now.behaviorHints?.configurationRequired || watches(now) && !watches(addon.manifest)) return "asks";
    return "update";
}

/** Free servers sleep, and can take most of a minute to wake up. */
async function live(url: string): Promise<unknown> {
    for (const time of [15000, 45000]) {
        try {
            const r = await fetch(url, { signal: AbortSignal.timeout(time), cache: "no-store", credentials: "omit" });
            if (r.ok) return await r.json();
            if (r.status < 500) return null;
        } catch { /* once more */ }
    }
    return null;
}

const installed = async (): Promise<Addon[]> => (await context())?.profile?.addons ?? [];
const checkable = (a: Addon) => !a.flags?.protected && /^https?:\/\/.+\/manifest\.json(\?.*)?$/.test(a.transportUrl) && !/^https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(a.transportUrl);

export async function checkAddons(): Promise<Checked[]> {
    return Promise.all((await installed()).map(async (addon): Promise<Checked> => {
        if (!checkable(addon)) return { addon, state: "own" };
        const now = await live(addon.transportUrl), state = judge(addon, now);
        return valid(now) ? { addon, state, now } : { addon, state };
    }));
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Hands one manifest to Stremio, and waits until it's in the list. */
async function put(addon: Addon, manifest: Manifest): Promise<boolean> {
    const before = (await installed()).find((a) => a.transportUrl === addon.transportUrl);
    if (!before || before.manifest.id !== manifest.id) return false;   // removed or replaced since
    await (window as any).core?.dispatch({ action: "Ctx", args: { action: "UpgradeAddon", args: { manifest, transportUrl: addon.transportUrl, flags: before.flags } } });
    for (let i = 0; i < 20; i++) {
        const now = (await installed()).find((a) => a.transportUrl === addon.transportUrl);
        if (now && now.manifest.version === manifest.version && canon(now.manifest) !== canon(before.manifest)) return true;
        await sleep(100);
    }
    return false;
}

/** One after the other, as Stremio saves the whole list each time. Returns those that went in. */
export async function updateAddons(ready: Checked[]): Promise<Checked[]> {
    const done: Checked[] = [];
    for (const c of ready) {
        if (c.state !== "update" || !c.now || !await put(c.addon, c.now).catch(() => false)) continue;
        remember(c.addon.transportUrl, c.now);
        done.push(c);
    }
    return done;
}

export async function undoUpdate(done: Checked[]): Promise<number> {
    let count = 0;
    for (const c of done) {
        if (!await put(c.addon, c.addon.manifest).catch(() => false)) continue;
        remember(c.addon.transportUrl, null);
        count++;
    }
    return count;
}
