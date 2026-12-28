// The channel to the app (WebBridge.kt): calls with replies, and events
import { log } from "./log";

type Port = { postMessage(message: string): void; onmessage: ((e: { data: string }) => void) | null };
export interface AppInfo { version: string; server: string; tests?: boolean; device: "phone" | "tablet" | "tv"; page?: string }

const w = window as any;
const port: Port | undefined = w.__enhancedNative;
export const boot: { files: Record<string, string>; app: AppInfo } = w.__enhancedBoot ?? { files: {}, app: { version: "0.0.0", server: "" } };
// Plugins share this page, so the channel to the app is hidden from them.
// It uses its own copies: a plugin could swap JSON.stringify to change a call.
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
                try { fn(m.d); } catch (err) { log.error(`${m.ev} listener failed: ${(err as Error)?.stack ?? err}`); }
            }
            return;
        }
        const asked = waiting.get(m.id);
        if (!asked) return;
        waiting.delete(m.id);
        if (m.e !== undefined) asked.reject(new Error(m.e)); else asked.resolve(m.r);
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
    call(method, ...args).catch((e) => log.warn(`${method}: ${e.message}`));
}

export function on(event: string, fn: (data: any) => void): void {
    listeners.set(event, [...(listeners.get(event) ?? []), fn]);
}
