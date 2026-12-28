// Stremio's shell player refuses every stream while no streaming server answers: on desktop one always runs, here it's optional.
// It gets the address anyway, so direct links play. Torrents still say that the server is off, as that's read from its settings.
import { boot } from "../native";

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

export async function useOwnServer(core: any) {
    const settings = (await core.getState("ctx"))?.profile?.settings;
    if (!USUAL.test(settings?.streamingServerUrl ?? "")) return;
    await core.dispatch({ action: "Ctx", args: { action: "UpdateSettings", args: { ...settings, streamingServerUrl: `${boot.app.server}/` } } });
}

export function setupCore() {
    let core: any, onEvent: any;
    const check = () => { if (core) useOwnServer(core).catch((e) => console.warn(`[Android] server address: ${e.message}`)); };
    Object.defineProperty(window, "core", { configurable: true, enumerable: true, get: () => core, set: (v) => { core = keepServerAddress(v); check(); } });
    // signing out brings the usual address back
    Object.defineProperty(window, "onCoreEvent", { configurable: true, enumerable: true, get: () => onEvent, set: (v) => {
        onEvent = typeof v !== "function" ? v : (e: any) => { v(e); if (e?.name === "NewState" && e.args?.includes?.("ctx")) check(); };
    } });
}
