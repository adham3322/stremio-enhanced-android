// The channel to the app (WebBridge.kt): calls with replies, and events
type Port = { postMessage(message: string): void; onmessage: ((e: { data: string }) => void) | null };
export interface AppInfo { version: string; server: string; tests?: boolean; device: "phone" | "tablet" | "tv" }

const w = window as any;
const port: Port | undefined = w.__enhancedNative;
export const boot: { files: Record<string, string>; app: AppInfo } = w.__enhancedBoot ?? { files: {}, app: { version: "0.0.0", server: "" } };
// Plugins share this page. On desktop they can't reach the app behind it, so here they don't get to see the channel either.
// Copies of what it needs, too: a plugin could swap JSON.stringify to change a call. The app checks calls as well.
const { parse, stringify } = JSON;
delete w.__enhancedNative;
delete w.__enhancedBoot;
export const connected = !!port;
if (boot.app.tests) w.__enhancedTests = port;

let nextId = 0;
const waiting = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();
const listeners = new Map<string, Array<(data: any) => void>>();

if (port) {
    port.onmessage = (e) => {
        const m = parse(e.data);
        if (m.ev) {
            for (const fn of listeners.get(m.ev) ?? []) {
                try { fn(m.d); } catch (err) { console.error(`[Android] ${m.ev} listener failed:`, err); }
            }
            return;
        }
        const w = waiting.get(m.id);
        if (!w) return;
        waiting.delete(m.id);
        if (m.e !== undefined) w.reject(new Error(m.e)); else w.resolve(m.r);
    };
}

export function call<T = any>(method: string, ...args: unknown[]): Promise<T> {
    if (!port) return Promise.reject(new Error("The app isn't connected"));
    return new Promise((resolve, reject) => {
        const id = ++nextId;
        waiting.set(id, { resolve, reject });
        port.postMessage(stringify({ id, m: method, a: args }));
    });
}

// no reply expected: failures only reach the log
export function tell(method: string, ...args: unknown[]): void {
    call(method, ...args).catch((e) => console.warn(`[Android] ${method}: ${e.message}`));
}

export function on(event: string, fn: (data: any) => void): void {
    listeners.set(event, [...(listeners.get(event) ?? []), fn]);
}
