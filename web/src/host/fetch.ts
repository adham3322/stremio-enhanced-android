// Desktop Enhanced turns off the browser's cross-origin checks so plugins can call any API. A WebView can't,
// so requests a page may not make itself go through the app instead (NativeHttp.kt), without cookies.
import { call, tell } from "../native";
import { bytesOf, fromBase64, toBase64 } from "../shims/bytes";

const pageFetch = window.fetch.bind(window);
const blocked = new Set<string>();   // origins that refused the page before
const SAFE = new Set(["GET", "HEAD"]);
let nextId = 0;
type Hook = (url: string, res: Response) => Promise<void>;
const hooks: Hook[] = [];
/** Hears about everything the page fetched, before the page does. To read it, take a clone. The page doesn't wait long for it. */
export const onFetched = (fn: Hook) => void hooks.push(fn);

const askers: Array<(url: string) => void> = [];
/** Hears what the page is about to fetch. */
export const onAsked = (fn: (url: string) => void) => void askers.push(fn);

type Mend = (url: string, res: Response | null, get: (url: string) => Promise<Response>) => Promise<Response | null>;
let mend: Mend | null = null;
/** Lets [fn] give the page something better than what came, or than nothing. It gets a way to fetch other things, and says null to leave it. */
export const mendWith = (fn: Mend) => { mend = fn; };

let ready: ((url: string) => Response | null) | null = null;
/** Lets [fn] answer before anything is asked, with what it has already. */
export const answerFirst = (fn: (url: string) => Response | null) => { ready = fn; };
let askQuietly: ((url: string) => Promise<Response>) | null = null;
/** Like the page's fetch, without anyone hearing of it. */
export const fetchQuietly = (url: string): Promise<Response> => askQuietly ? askQuietly(url) : pageFetch(url);

async function appFetch(req: Request): Promise<Response> {
    req.signal.throwIfAborted();
    const id = ++nextId;
    const headers = [...req.headers];
    const body = SAFE.has(req.method) ? null : toBase64(bytesOf(await req.arrayBuffer()));
    const abort = () => tell("http.abort", id);
    req.signal.addEventListener("abort", abort, { once: true });
    try {
        const r = await call("http.fetch", { id, url: req.url, method: req.method, headers, body, follow: req.redirect !== "manual" });
        req.signal.throwIfAborted();
        const empty = req.method === "HEAD" || [101, 204, 205, 304].includes(r.status);
        const res = new Response(empty ? null : fromBase64(r.body), { status: r.status, statusText: r.statusText, headers: r.headers });
        Object.defineProperties(res, { url: { value: r.url }, redirected: { value: r.url !== req.url } });
        return res;
    } catch (e) {
        req.signal.throwIfAborted();
        throw new TypeError(`Failed to fetch: ${(e as Error).message}`);
    } finally { req.signal.removeEventListener("abort", abort); }
}

export function setupFetch() {
    const ask = async (input: RequestInfo | URL, init?: RequestInit) => {
        const req = new Request(input, init);
        const { origin, protocol } = new URL(req.url);
        const foreign = /^https?:$/.test(protocol) && origin !== location.origin;
        if (!foreign || req.credentials === "include" || req.mode === "no-cors") return pageFetch(input, init);
        // a refused request may still have reached the server, so one that changes something is never sent twice
        if (!SAFE.has(req.method) || blocked.has(origin)) return appFetch(req);
        try { return await pageFetch(req.clone()); } catch (e) {
            if (req.signal.aborted) throw e;
            const res = await appFetch(req);
            blocked.add(origin);
            return res;
        }
    };
    askQuietly = (url) => ask(url);
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(input instanceof Request ? input.url : input, location.href).href;
        const reads = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase() === "GET";
        for (const fn of askers) fn(url);
        let res: Response | null = reads && ready?.(url) || null, problem: any;
        const had = !!res;
        if (!res) try { res = await ask(input, init); } catch (e) { problem = e; }
        if (mend && !had && reads && problem?.name !== "AbortError") try { res = await mend(url, res, (u) => ask(u)) ?? res; } catch { /* then as it came */ }
        if (!res) throw problem;
        for (const fn of hooks) try {
            await Promise.race([fn(url, res), new Promise((r) => setTimeout(r, 1500))]);
        } catch { /* the page gets it all the same */ }
        return res;
    };
}
