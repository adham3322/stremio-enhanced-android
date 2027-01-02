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
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
        const res = await ask(input, init);
        for (const fn of hooks) try {
            await Promise.race([fn(new URL(input instanceof Request ? input.url : input, location.href).href, res), new Promise((r) => setTimeout(r, 1500))]);
        } catch { /* the page gets it all the same */ }
        return res;
    };
}
