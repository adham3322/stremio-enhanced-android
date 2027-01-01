import { createButton, createOptionRow, createToggleOption } from "@enhanced/components/ui-controls/uiControls";
import { STORAGE_KEYS } from "@enhanced/constants/index";
import Helpers from "@enhanced/utils/Helpers";
import { runUpdater } from "../addonsPage";
import { prefs, setPref } from "../host/prefs";
import { boot, call, tell } from "../native";
import { showMessage } from "../host/dialog";
import { isNewer } from "../host/values";
import { createVersionOption } from "./pageVersion";

const REPO = "adham3322/stremio-enhanced-android";
export const renderPatchNotesMarkdown = (s = "") => Helpers.escapeHtml(s);
export async function showPatchNotesModal() { tell("ui.open", `https://github.com/${REPO}/releases`); }

export async function checkClientUpdate(byHand = false): Promise<boolean> {
    try {
        const res = await fetch(`https://api.github.com/repos/${REPO}/releases?per_page=20`);
        if (!res.ok && res.status !== 404) throw new Error(`GitHub answered ${res.status}`);
        const releases: any[] = res.ok ? await res.json() : [];
        // pre-releases are offered only to those already on one: every 0.x is
        const testing = boot.app.version.startsWith("0.") || boot.app.version.includes("-");
        let release: any = null, version = boot.app.version;
        for (const r of releases) {
            const v = String(r.tag_name).replace(/^v/, "");
            if ((testing || !r.prerelease) && isNewer(v, version)) { release = r; version = v; }
        }
        if (!release) {
            if (byHand) await showMessage("Updates", `You have the latest version (${boot.app.version}).`, ["OK"]);
            return false;
        }
        const answer = await showMessage("Update available", `Version ${version} is out. You have ${boot.app.version}.`, ["Open download page", "Later"], 1);
        if (answer === 0) tell("ui.open", release.html_url);
        return true;
    } catch (e) {
        if (byHand) await showMessage("Couldn't check for updates", (e as Error).message, ["OK"]);
        return false;
    }
}

async function showLicenses(): Promise<void> {
    const answer = await showMessage("Licenses", (await call<string>("app.notice")).replace(/\n-+\n/g, "\n\n"), ["OK", "Source code"]);
    if (answer === 1) tell("ui.open", `https://github.com/${REPO}`);
}

export function buildUpdatesCategoryContent(category: HTMLElement): void {
    category.appendChild(createOptionRow({
        label: `Version ${boot.app.version}`, description: "With an upscaler, built from LogicalKarma's unofficial Android port. Not made by Stremio, by LogicalKarma or by the author of Stremio Enhanced.",
        content: createButton({ label: "Check for updates", onClick: () => void checkClientUpdate(true) }),
    }));
    category.appendChild(createToggleOption({
        id: "checkforupdatesonstartup", label: "Check when the app starts", checked: localStorage.getItem(STORAGE_KEYS.CHECK_UPDATES_ON_STARTUP) === "true",
        onChange: (v: boolean) => localStorage.setItem(STORAGE_KEYS.CHECK_UPDATES_ON_STARTUP, String(v)),
    }).row);
    category.appendChild(createOptionRow({
        label: "Your addons", description: "Looks for new versions of every addon you have installed. Also a button on the Addons page.",
        content: createButton({ label: "Update addons", onClick: () => void runUpdater() }),
    }));
    category.appendChild(createToggleOption({
        id: "android-addon-updates", label: "Update addons by itself", checked: prefs.addonUpdates,
        description: "Once a day when the app starts. An addon that wants to see what you watch still has to ask you first.",
        onChange: (v: boolean) => { setPref("addonUpdates", v); if (v) setPref("addonsCheckedAt", 0); },
    }).row);
    category.appendChild(createVersionOption());
    category.appendChild(createOptionRow({
        label: "Licenses", description: "This app is free software under the GNU AGPL, version 3 or later. It includes work from other projects.",
        content: createButton({ label: "Show", onClick: showLicenses }),
    }));
}
