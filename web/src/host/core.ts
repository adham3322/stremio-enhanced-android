// Stremio's player refuses every stream without a streaming server, which can be off or still downloading.
// So it always gets an address: direct links play, and torrents still say the server is off.
import { boot, call, on } from "../native";
import { log } from "../log";
import { prefs, setPref } from "./prefs";
import { tidy } from "../subtitleList";

const PLAIN_THEME = "blueberry";

/** What Stremio's page gets to see of the account: without offers that pop up over the board, and with its plain look unless another one
 *  was chosen. On its own, Stremio dresses up for Christmas, Halloween and so on. */
export function calm(state: any): any {
    const settings = state?.profile?.settings;
    return state && {
        ...state,
        ...(state.events && { events: { ...state.events, modal: { type: "Ready", content: null } } }),
        ...(state.remoteConfig && { remoteConfig: { ...state.remoteConfig, notifications: [] } }),
        ...(settings && { profile: { ...state.profile, settings: { ...settings, interfaceTheme: settings.interfaceTheme ?? PLAIN_THEME } } }),
    };
}

const patched = new WeakSet<object>();

export function keepServerAddress(core: any): any {
    if (!core || patched.has(core)) return core;
    patched.add(core);
    const getState = core.getState;
    core.getState = async (model: string) => {
        const state = await getState.call(core, model);
        if (model === "player") return tidy(state);
        if (model === "ctx") return calm(state);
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

// Subtitles start in Arabic, and in English where there are none. It's Stremio's own setting, which begins in English. Done once for
// each account, and only if nothing else was chosen: what's picked in the settings afterwards stays
export async function arabicFirst(core: any): Promise<boolean> {
    const profile = (await core.getState("ctx"))?.profile, settings = profile?.settings, who = profile?.auth?.user?._id ?? "guest";
    if (!settings || prefs.arabicFor.includes(who)) return false;
    setPref("arabicFor", [...prefs.arabicFor.slice(-9), who]);
    if (settings.subtitlesLanguage && settings.subtitlesLanguage !== "eng") return false;
    await core.dispatch({ action: "Ctx", args: { action: "UpdateSettings", args: { ...settings, subtitlesLanguage: "ara", secondarySubtitlesLanguage: settings.secondarySubtitlesLanguage ?? "eng" } } });
    return true;
}

// no "server is not available" while it's off on purpose, nor before Stremio has noticed that it's up
const AWAY = ["", "off", "downloading", "starting"];
export const expectedAway = (state: string, address: string, noticed = true) =>
    !address || (address.startsWith(boot.app.server) && (AWAY.includes(state) || (state === "running" && !noticed)));

export function setupCore() {
    let core: any, onEvent: any;
    let state = "", address = "", noticed = false, patience = 0;
    const show = () => {
        document.documentElement?.classList.toggle("enhanced-server-away", expectedAway(state, address, noticed));
        // casting goes through the server, and the phone's own can't: its button would search forever
        document.documentElement?.classList.toggle("enhanced-no-cast", address.startsWith(boot.app.server));
    };
    const check = () => {
        if (!core) return;
        useOwnServer(core).then((a) => { address = a; show(); }).catch((e) => { address ||= "unknown"; show(); log.warn(`server address: ${e.message}`); })
            .then(() => arabicFirst(core)).catch((e) => log.warn(`subtitle language: ${e.message}`));
    };
    const setState = (now: string) => {
        if (now !== state) {
            state = now;
            noticed = false;
            clearTimeout(patience);
            // Stremio can't reach it after all: then the warning is right
            if (now === "running") patience = window.setTimeout(() => { noticed = true; show(); }, 10_000);
        }
        show();
        look();
    };
    const look = () => {
        if (!core || noticed || state !== "running") return;
        core.getState("streaming_server").then((s: any) => { if (s?.settings?.type === "Ready") { noticed = true; show(); } }, () => {});
    };
    on("server", (s) => setState(s.state));
    call("server.status").then((s) => { if (!state) setState(s.state); }, () => {});
    Object.defineProperty(window, "core", {
        configurable: true, enumerable: true, get: () => core,
        set: (v) => { core = keepServerAddress(v); check(); },
    });
    // signing out brings the usual address back
    Object.defineProperty(window, "onCoreEvent", {
        configurable: true, enumerable: true, get: () => onEvent,
        set: (v) => { onEvent = typeof v !== "function" ? v : (e: any) => { v(e); if (e?.name !== "NewState") return; if (e.args?.includes?.("ctx")) check(); if (e.args?.includes?.("streaming_server")) look(); }; },
    });
}
