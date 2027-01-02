// Runs before Stremio's page does: the order of upstream's preload/index.ts, with the Android host behind it
import { setupApp } from "./host/app";
import { setupCore } from "./host/core";
import { setupDevice } from "./host/device";
import { setupFetch } from "./host/fetch";
import { setupMpv } from "./host/mpv";
import { setupKeyboard } from "./keyboard";
import { setupLogo } from "./logo";
import { adaptSettings, setupMobile } from "./mobile";
import { setupRescue } from "./rescue";
import { setupRows } from "./rows";
import { setupSearch } from "./search";
import { setupTaps } from "./taps";
import { setupTouch } from "./touch";
import { setupUpscaler } from "./upscaler";
import { setupSubtitleLinks } from "./subtitleLinks";
import { setupSubtitleList } from "./subtitleList";
import { setupSubtitleSync } from "./subtitleSync";
import { setupAddonUpdater } from "./addonsPage";
import { setupYoutube } from "./youtube";
import { setupTv, setupTvKeys } from "./tv";
import { contextBridge, webFrame } from "./shims/electron";
import { alertAPI } from "@enhanced/preload/api/alert";
import { settingsAPI } from "@enhanced/preload/api/settings";
import { applyThemeAPI } from "@enhanced/preload/api/applyTheme";
import { pluginLogger } from "@enhanced/preload/api/pluginLogger";
import { pluginPlayerAPI, setupPluginPlayerApi } from "@enhanced/preload/api/pluginPlayerApi";
import { mpvPlayerAPI } from "@enhanced/preload/api/mpvPlayer";
import { downloadsAPI } from "@enhanced/preload/api/downloads";
import { applyUserTheme, initializeUserSettings, loadEnabledPlugins, reloadServer } from "@enhanced/preload/setup/initialization";
import { checkSettings } from "@enhanced/preload/ui/settings/settingsInjector";
import { setupMpvShellBridge } from "@enhanced/preload/ui/mpvShellBridge";
import { setupMpvPlaybackState } from "@enhanced/preload/ui/mpvPlaybackState";
import { installProfileStorageSyncBridge } from "@enhanced/preload/ui/profileSyncBridge";
import { setupTransparencyBridge } from "@enhanced/preload/ui/transparencyBridge";
import { ensureBridgeVideo, exposePipBridge, setupVideoBridge } from "@enhanced/preload/ui/videoBridge";
import { setShaderControlsState } from "@enhanced/preload/ui/player/shaderControls";
import { setChapterMarkersEnabledState, setupChapterMarkers } from "@enhanced/preload/ui/player/chapterMarkers";
import { installStremioToastBridge } from "@enhanced/preload/ui/stremioToastBridge";
import { boot, connected } from "./native";
import { prefs } from "./host/prefs";
import { checkPageVersion } from "./settings/pageVersion";
import { checkClientUpdate, checksAtStart } from "./settings/updates";

function start() {
    setupApp();
    setupCore();
    setupMpv();
    setupFetch();
    setupSubtitleLinks();
    setupSubtitleList();
    setupSubtitleSync();
    setupDevice();
    adaptSettings();

    installProfileStorageSyncBridge();
    setupMpvShellBridge();
    setupMpvPlaybackState();
    exposePipBridge();
    if (boot.app.device === "tv") setupTvKeys();
    document.addEventListener("DOMContentLoaded", () => {
        document.documentElement.classList.add("enhanced-android", `enhanced-device-${boot.app.device}`);
        if (boot.app.device === "tv") setupTv(); else { setupTouch(); setupTaps(); setupRows(); }
        setupRescue();
        setupLogo();
        setupTransparencyBridge();
    }, { once: true });

    // upstream follows the address through hashchange, which history calls don't fire
    void webFrame.executeJavaScript(`
        ["pushState", "replaceState"].forEach((method) => {
            const original = history[method];
            history[method] = function (...args) {
                const result = original.apply(this, args);
                window.dispatchEvent(new Event("hashchange"));
                return result;
            };
        });
    `);
    contextBridge.exposeInMainWorld("StremioEnhancedAPI", {
        platform: "android",   // how plugins know: see docs/plugins.md
        device: boot.app.device,
        ...alertAPI, ...settingsAPI, ...pluginLogger, ...applyThemeAPI, ...pluginPlayerAPI, ...downloadsAPI,
    });

    window.addEventListener("load", () => {
        void installStremioToastBridge();
        initializeUserSettings();
        setupMobile();
        setupKeyboard();
        setupSearch();
        reloadServer();
        applyUserTheme();
        setupTransparencyBridge();
        setupVideoBridge();
        setupPluginPlayerApi();
        setChapterMarkersEnabledState(prefs.chapterMarkers);
        setupChapterMarkers();
        setupYoutube();
        setupUpscaler();
        setupAddonUpdater();
        void mpvPlayerAPI.getPlayerPrefs().then((p: { shaderPreset: string; shaderPresets: any[] }) => setShaderControlsState(p.shaderPreset, p.shaderPresets));
        loadEnabledPlugins();
        checkSettings();
        void checkPageVersion();
        window.addEventListener("hashchange", () => { checkSettings(); ensureBridgeVideo(); });
        window.addEventListener("popstate", () => ensureBridgeVideo());
        if (checksAtStart()) void checkClientUpdate();
    });
}

// frames inside the page get nothing
if (window.top === window && connected) start();
