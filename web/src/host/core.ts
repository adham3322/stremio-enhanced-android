// Stremio's player refuses every stream without a streaming server, which can be off or still downloading.
// So it always gets an address: direct links play, and torrents still say the server is off.
import { boot, call, on } from "../native";
import { log } from "../log";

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

// Stremio's own app may hold the usual port, so ours is another one: which one can change (see ServerControl.kt)
const USUAL = /^http:\/\/(127\.0\.0\.1|localhost):(11470|114[89]\d|115[0-7]\d)\/?$/;

export async function useOwnServer(core: any): Promise<string> {
    const settings = (await core.getState("ctx"))?.profile?.settings;
    const address = settings?.streamingServerUrl ?? "";
    const own = `${boot.app.server}/`;
    if (address === own || !USUAL.test(address)) return address;
    await core.dispatch({ action: "Ctx", args: { action: "UpdateSettings", args: { ...settings, streamingServerUrl: own } } });
    return own;
}

// no "server is not available" while it's off on purpose
const AWAY = ["off", "downloading", "starting"];
export const expectedAway = (state: string, address: string) => address.startsWith(boot.app.server) && AWAY.includes(state);

export function setupCore() {
    let core: any, onEvent: any;
    let state = "", address = "";
    const show = () => {
        document.documentElement?.classList.toggle("enhanced-server-away", expectedAway(state, address));
        // casting goes through the server, and the phone's own can't: its button would search forever
        document.documentElement?.classList.toggle("enhanced-no-cast", address.startsWith(boot.app.server));
    };
    const check = () => {
        if (!core) return;
        useOwnServer(core).then((a) => { address = a; show(); }).catch((e) => log.warn(`server address: ${e.message}`));
    };
    on("server", (s) => { state = s.state; show(); });
    call("server.status").then((s) => { state ||= s.state; show(); }, () => {});
    Object.defineProperty(window, "core", {
        configurable: true, enumerable: true, get: () => core,
        set: (v) => { core = keepServerAddress(v); check(); },
    });
    // signing out brings the usual address back
    Object.defineProperty(window, "onCoreEvent", {
        configurable: true, enumerable: true, get: () => onEvent,
        set: (v) => { onEvent = typeof v !== "function" ? v : (e: any) => { v(e); if (e?.name === "NewState" && e.args?.includes?.("ctx")) check(); }; },
    });
}
