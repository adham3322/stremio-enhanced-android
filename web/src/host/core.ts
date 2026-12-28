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

export function setupCore() {
    let core: any;
    Object.defineProperty(window, "core", { configurable: true, enumerable: true, get: () => core, set: (v) => { core = keepServerAddress(v); } });
}
