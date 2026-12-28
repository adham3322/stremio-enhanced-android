// Stremio's shell player refuses every stream while no streaming server answers: on desktop one always runs, here it's optional.
// It gets the address anyway, so direct links play. Torrents still say that the server is off, as that's read from its settings.
import { boot, call, on } from "../native";

const patched = new WeakSet<object>();

export function keepServerAddress(core: any): any {
    if (!core || patched.has(core)) return core;
    patched.add(core);
    const getState = core.getState;
    core.getState = async (model: string) => {
        const state = await getState.call(core, model);
        const address = state?.selected?.transportUrl;
        if (model !== "streaming_server" || !address) return state;
        // our own server says it's at the phone's network address, but answers only on this device
        const own = state.settings?.type === "Ready" && address.startsWith(boot.app.server);
        return own || (!state.baseUrl && state.settings?.type === "Err") ? { ...state, baseUrl: address } : state;
    };
    return core;
}

// Stremio's usual address may belong to its own app, which answers nothing while Android has it paused. Ours is another port
const USUAL = /^http:\/\/(127\.0\.0\.1|localhost):11470\/?$/;

export async function useOwnServer(core: any): Promise<string> {
    const settings = (await core.getState("ctx"))?.profile?.settings;
    const address = settings?.streamingServerUrl ?? "";
    if (!USUAL.test(address)) return address;
    const own = `${boot.app.server}/`;
    await core.dispatch({ action: "Ctx", args: { action: "UpdateSettings", args: { ...settings, streamingServerUrl: own } } });
    return own;
}

// Stremio's "Streaming server is not available" is only news when ours failed, or when another computer's doesn't answer
export const expectedAway = (state: string, address: string) => address.startsWith(boot.app.server) && ["off", "downloading", "starting"].includes(state);

export function setupCore() {
    let core: any, onEvent: any;
    let state = "", address = "";
    const show = () => document.documentElement?.classList.toggle("enhanced-server-away", expectedAway(state, address));
    const check = () => { if (core) useOwnServer(core).then((a) => { address = a; show(); }).catch((e) => console.warn(`[Android] server address: ${e.message}`)); };
    on("server", (s) => { state = s.state; show(); });
    call("server.status").then((s) => { state ||= s.state; show(); }, () => {});
    Object.defineProperty(window, "core", { configurable: true, enumerable: true, get: () => core, set: (v) => { core = keepServerAddress(v); check(); } });
    // signing out brings the usual address back
    Object.defineProperty(window, "onCoreEvent", { configurable: true, enumerable: true, get: () => onEvent, set: (v) => {
        onEvent = typeof v !== "function" ? v : (e: any) => { v(e); if (e?.name === "NewState" && e.args?.includes?.("ctx")) check(); };
    } });
}
