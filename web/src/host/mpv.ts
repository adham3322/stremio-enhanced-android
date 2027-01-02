// The desktop shell's side of Stremio's player protocol, on top of the app's mpv (MpvPlayer.kt)
import { ENHANCED_API, IPC_CHANNELS } from "@enhanced/constants/index";
import { isAllowedMpvReadProperty, validateMpvCommand, validateMpvSetProperty } from "@enhanced/utils/mpvSecurity";
import { boot, on, tell } from "../native";
import { ipcMain, sendToPage } from "../shims/electron";
import { onPrefs, prefs, setPref, session } from "./prefs";
import { filmLoads } from "./loading";
import { Resume } from "./resume";
import { Loads, parseValue } from "./values";
import { log } from "../log";

const MPV = ENHANCED_API.MPV;
const loads = new Loads();
const resume = new Resume();
const ending = new Set<string>();
let retry: ReturnType<typeof setTimeout> | undefined;   // waiting to load a cut film again
const observed = new Set<string>();   // what Stremio's player asked for
const observedByPlugins = new Set<string>();   // apart, so a plugin asking for path isn't taken for a new player
const cache = new Map<string, unknown>();
const ALWAYS = ["pause", "time-pos", "duration", "chapter-list", "path", "video-params", "track-list"];

const OF_A_FILE = new Set(["time-pos", "duration", "chapter-list", "path", "video-params", "track-list"]);

const raw = (payload: object) => sendToPage(MPV.SHELL_IPC_TO_RENDERER, JSON.stringify(payload));
export const emit = (name: string, data: unknown) => raw({ id: 1, type: 1, object: "transport", args: [name, data] });

let playing = false;   // a file is loaded or loading
let muted = false;
let pipOn = false, fullscreen = false;

function setPlaying(on: boolean) {
    playing = on;
    tell("player.active", on);
}

function command(name: unknown, args: unknown[]) {
    const v = validateMpvCommand(name, args, "", { loadfileHasIndexArg: true });
    if (!v.ok) return log.warn(`mpv command refused: ${v.reason}`);
    if (v.name === "loadfile" || v.name === "stop") {
        const loadId = loads.begin(v.name === "loadfile");
        clearTimeout(retry);
        retry = undefined;
        resume.begin(v.name === "loadfile" ? String(v.args[0]) : null);
        cache.delete("chapter-list");
        sendToPage(MPV.CHAPTERS_UPDATED, []);
        setPlaying(v.name === "loadfile");
        emit("mpv-event-video-ready", { loadId, ready: false });
        if (v.name === "loadfile") filmLoads();
    }
    tell("mpv.command", [v.name, ...v.args]);
}

function setProperty(name: unknown, value: unknown) {
    const v = validateMpvSetProperty(name, value, "");
    if (!v.ok) return log.warn(`mpv property refused: ${v.reason}`);
    let out = v.value;
    // Stremio picks desktop decoders: Android has its own
    if (v.name === "hwdec") out = value === "no" || prefs.decoder === "software" ? "no" : "mediacodec,mediacodec-copy";
    if (typeof out === "boolean") out = out ? "yes" : "no";
    // Stremio doesn't ask to hear about mute, but its button and plugins need to know
    if (v.name === "mute" && muted !== (out === "yes")) {
        muted = !muted;
        emit("mpv-prop-change", { name: "mute", data: muted });
    }
    // a skip while the connection is down counts for the next try
    if (v.name === "time-pos" && retry) return void (resume.position = Number(value) || 0);
    tell("mpv.set", v.name, String(out));
}

// headphones came out: until then, a film that plays on is paused once more, and then goes silent
let quietUntil = 0, pausedAt = 0, pausedAgain = false;
function goQuiet() {
    const now = performance.now();
    // a pause takes a moment to get through
    if (now >= quietUntil || now - pausedAt < 400 || !playing || cache.get("pause") !== false) return;
    // a film that was just starting misses the first one, and a plugin can refuse it (a room follows its host)
    if (pausedAgain) return muted ? undefined : setProperty("mute", true);
    pausedAgain = true;
    pausedAt = now;
    quietUntil = Math.max(quietUntil, now + 1000);
    emit("media.status", { paused: true });
}
// someone pressing play is fine
for (const type of ["pointerdown", "keydown"]) window.addEventListener(type, (e) => { if (e.isTrusted) quietUntil = 0; }, true);

function observe(name: unknown) {
    if (!isAllowedMpvReadProperty(name)) return log.warn(`mpv property refused: ${name}`);
    // observing path again means a new player, which needs every value
    if (name === "path" && observed.has("path")) observed.clear();
    observed.add(name as string);
    tell("mpv.observe", name);
}

function observeForPlugin(name: unknown) {
    if (!isAllowedMpvReadProperty(name)) return log.warn(`mpv property refused: ${name}`);
    const known = cache.has(name as string) && !observedByPlugins.has(name as string);
    observedByPlugins.add(name as string);
    if (!known) return tell("mpv.observe", name);
    // only plugins hear this one: to Stremio it would look like a change
    const data = cache.get(name as string);
    if (name !== "time-pos" || playing) emit("mpv-plugin-prop-sync", { name, data });
}
const wanted = (name: string) => observed.has(name) || observedByPlugins.has(name);

function onShellMessage(text: string) {
    let msg: any;
    try { msg = JSON.parse(text); } catch { return; }
    if (msg?.type === 3) {
        raw({ id: msg.id ?? 0, type: 3, object: "transport", data: { transport: {
            properties: [[], ["", "shellVersion", "", "5.0.27"], ["", "nativeAssSubtitles", "", "true"], ["", "streamingServerUrl", "", boot.app.server]],
            signals: [], methods: [["onEvent", ""]],
        } } });
        return;
    }
    if (msg?.type !== 6 || !Array.isArray(msg.args)) return;
    const [method, data] = msg.args;
    if (method === "mpv-command" && Array.isArray(data)) command(data[0], data.slice(1));
    else if (method === "mpv-set-prop" && Array.isArray(data)) setProperty(data[0], data[1]);
    else if (method === "mpv-observe-prop") observe(data);
    else if (method === "mpv-observe-plugin-prop") observeForPlugin(data);
    else if (method === "app-ready") {
        sendVisibility();
        appReady = true;
        if (pendingLink) emit("open-media", pendingLink);
        pendingLink = null;
    } else if (method === "win-set-visibility" && typeof data?.fullscreen === "boolean") {
        fullscreen = data.fullscreen;
        tell("player.fullscreen", fullscreen);
        sendVisibility();
    } else if (method === "media.metadata") tell("media.metadata", data ?? {});
    else if (method === "open-external" || method === "play-external") tell("ui.open", data);
    else if (method === "quit") tell("ui.quit");
}
const sendVisibility = () => emit("win-visibility-changed", { visible: true, visibility: 1, isFullscreen: fullscreen });
/** The app forgets the full screen button when the player opens or closes, so the button has to as well. */
export function forgetFullscreen() {
    if (!fullscreen) return;
    fullscreen = false;
    sendVisibility();
}

let appReady = false;
let pendingLink: string | null = null;

function aspect() {
    const a = prefs.aspectRatio;
    tell("mpv.set", "video-aspect-override", a === "default" || a === "fill" ? "no" : a);
    tell("mpv.set", "panscan", a === "fill" ? "1" : "0");
}

const chapters = () => ((cache.get("chapter-list") as any[]) ?? []).map((c, i) => ({ title: c.title || `Chapter ${i + 1}`, time: Number(c.time) || 0 }));
const END_REASONS: Record<number, string> = { 0: "eof", 2: "stop", 3: "quit", 4: "error", 5: "redirect" };

function onMpv(e: { type: string; name: string; value: string | null; reason: number; error: string }) {
    if (e.type === "prop") {
        const data = parseValue(e.name, e.value);
        // a length from the film before makes Stremio take the next one for a live stream
        if (data !== null && OF_A_FILE.has(e.name) && loads.stale) return;
        // mpv clears these as a file ends, before saying so: Stremio would read 0 and ignore the end
        if (data === null && (e.name === "time-pos" || e.name === "chapter-list" || e.name === "track-list")) return;
        // and these mean the end to plugins: held back until it's known whether the film goes on
        if (playing && (e.name === "path" || e.name === "duration")) {
            if (data === null) return void ending.add(e.name);
            ending.delete(e.name);
            if (resume.resuming && data === cache.get(e.name)) return;
        }
        if (e.name === "time-pos") resume.at(Number(data));
        else if (e.name === "duration" && data) resume.length = Number(data);
        cache.set(e.name, data);
        if (e.name === "time-pos" || e.name === "pause") goQuiet();
        if (e.name === "chapter-list") sendToPage(MPV.CHAPTERS_UPDATED, chapters());
        if (wanted(e.name)) emit("mpv-prop-change", { name: e.name, data });
    } else if (e.type === "start") loads.startFile();
    else if (e.type === "loaded") { loads.fileLoaded(); resume.loaded(); aspect(); }
    else if (e.type === "restart") {
        const loadId = loads.ready();
        if (loadId !== null) emit("mpv-event-video-ready", { loadId, ready: true });
    } else if (e.type === "end") {
        const reason = END_REASONS[e.reason] ?? "other";
        if (reason === "redirect") return loads.again();
        if (loads.waiting) return ending.clear();
        const wait = resume.wait(reason, navigator.onLine);
        if (wait !== null) {
            log.warn(`the stream was cut at ${Math.round(resume.position)} s: trying again`);
            retry = setTimeout(tryAgain, wait);
            return emit("mpv-prop-change", { name: "paused-for-cache", data: true });
        }
        setPlaying(false);
        for (const name of ending) { cache.set(name, null); if (wanted(name)) emit("mpv-prop-change", { name, data: null }); }
        ending.clear();
        emit("mpv-event-ended", { reason, error: reason === "error" ? { message: e.error || "Stream failed to load", critical: true } : null });
    }
}

function tryAgain() {
    if (!retry) return;
    clearTimeout(retry);
    retry = undefined;
    loads.again();
    tell("mpv.command", resume.command());
}

const num = (name: string) => { const v = Number(cache.get(name)); return Number.isFinite(v) ? v : null; };

// the app's upscaler, as plugins know it from the desktop
const presets = () => [["off", "Off", "The video as it is."], ["small", "FSRCNNX", "A neural network that doubles small videos."],
    ["large", "FSRCNNX Large", "More than three times the work, for fast devices."]]
    .map(([id, name, description]) => ({ id, name, category: "Default", tier: id, description, installed: true, fileCount: id === "off" ? 0 : 1 }));

export function setupMpv() {
    tell("mpv.reset");
    for (const name of ALWAYS) tell("mpv.observe", name);
    on("mpv", onMpv);
    on("link", (url: string) => { if (appReady) emit("open-media", url); else pendingLink = url; });
    // pausing from outside goes through Stremio's own controls, so plugins see it too
    on("media", (d: { paused: boolean; unplugged?: boolean }) => {
        // also between two files: Stremio loads the first one twice
        pausedAt = performance.now();
        pausedAgain = false;
        quietUntil = d.unplugged ? pausedAt + 2500 : 0;
        if (playing) emit("media.status", { paused: d.paused });
    });
    on("visible", (d: { visible: boolean }) => {
        emit("win-state-changed", { state: d.visible ? 8 : 9 });
    });
    on("pip", (d: { on: boolean }) => {
        pipOn = d.on;
        document.documentElement.classList.toggle("enhanced-android-pip", pipOn);
        sendToPage(IPC_CHANNELS.PIP_STATE_CHANGED, pipOn);
    });
    onPrefs(aspect);
    const upscaler = () => tell("mpv.upscaler", prefs.upscaler, prefs.upscaleTo, prefs.upscalerExact, session.compare, prefs.sharpness);
    onPrefs(upscaler);
    upscaler();
    const speech = () => tell("mpv.speech", prefs.speech);
    onPrefs(speech);
    speech();
    window.addEventListener("online", () => { if (retry) { clearTimeout(retry); retry = setTimeout(tryAgain, 500); } });

    ipcMain.on(MPV.IS_AVAILABLE, (e) => { e.returnValue = true; });
    ipcMain.on(MPV.SHELL_IPC_TO_MAIN, (_e, text) => onShellMessage(text));
    ipcMain.on(MPV.COMMAND, (_e, name, ...args) => command(name, args));
    ipcMain.on(MPV.SET_PROPERTY, (_e, name, value) => setProperty(name, value));
    ipcMain.on(MPV.GET_PROPERTY, (e, name) => { e.returnValue = cache.get(name) ?? null; });
    ipcMain.on(MPV.STOP, () => command("stop", []));
    ipcMain.on(IPC_CHANNELS.PIP_SET, (_e, on) => { if (on !== pipOn) tell("player.pip", on); });

    ipcMain.handle(MPV.BACKEND_INFO, () => ({ available: true, backend: "android" }));
    ipcMain.handle(MPV.GET_CHAPTERS, chapters);
    ipcMain.handle(MPV.GET_PLAYER_PREFS, () => ({
        thumbnailPreview: false, chapterMarkers: prefs.chapterMarkers, shaderPreset: prefs.upscaler, shaderPresets: presets(), frameInterpolation: false,
        aspectRatio: prefs.aspectRatio, audioMode: "auto", subScale: null, subSizeStep: 5, subFont: null, subFontOverrideAss: false, mpvConfigLocation: "",
    }));
    ipcMain.handle(MPV.SET_CHAPTER_MARKERS, (_e, on) => setPref("chapterMarkers", !!on));
    ipcMain.handle(MPV.SET_ASPECT_RATIO, (_e, v) => setPref("aspectRatio", String(v)));
    ipcMain.handle(MPV.GET_PLAYBACK_STATS, () => ({
        path: cache.get("path") ?? null, timePos: num("time-pos"), duration: num("duration"),
        width: (cache.get("video-params") as any)?.w ?? null, height: (cache.get("video-params") as any)?.h ?? null,
    }));
    ipcMain.handle(MPV.SET_SHADER_PRESET, (_e, id) => {
        const success = id === "off" || id === "small" || id === "large";
        if (success) setPref("upscaler", id);
        return { success, preset: prefs.upscaler, shaderPresets: presets(), error: success ? null : `There is no upscaler called ${id} on Android` };
    });
    // not in the Android player: the plugin API answers instead of failing
    ipcMain.handle(MPV.SET_AUDIO_MODE, () => null);
    ipcMain.handle(MPV.SET_SUB_FONT, () => null);
    ipcMain.on(MPV.REQUEST_THUMBNAIL, (_e, time) => sendToPage(MPV.THUMBNAIL_READY, { time, dataUrl: "", width: 0, height: 0 }));
}
