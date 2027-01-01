import { createButton, createOptionRow, createToggleOption } from "@enhanced/components/ui-controls/uiControls";
import { STORAGE_KEYS } from "@enhanced/constants/index";
import { createModal } from "@enhanced/components/modal/modal";
import Helpers from "@enhanced/utils/Helpers";
import { runUpdater } from "../addonsPage";
import { prefs, setPref } from "../host/prefs";
import { boot, call, on, tell } from "../native";
import { showMessage } from "../host/dialog";
import { isNewer } from "../host/values";
import { createVersionOption } from "./pageVersion";

const REPO = "adham3322/stremio-enhanced-android";
export const renderPatchNotesMarkdown = (s = "") => Helpers.escapeHtml(s);
export async function showPatchNotesModal() { tell("ui.open", `https://github.com/${REPO}/releases`); }

/** The newest release that suits this version, or null. Pre-releases are only for those already on one: every 0.x is. */
export function pickRelease(releases: any[], mine: string): { version: string; url: string; notes: string } | null {
    const testing = mine.startsWith("0.") || mine.includes("-");
    let found = null, version = mine;
    for (const r of releases) {
        const v = String(r.tag_name).replace(/^v/, "");
        if (r.draft || (!testing && r.prerelease) || !isNewer(v, version)) continue;
        version = v;
        // the list of changes, without the rest of the page
        const notes = String(r.body ?? "").split("\n").filter((l) => l.startsWith("- ")).slice(0, 6).map((l) => `• ${l.slice(2).trim()}`).join("\n");
        found = { version, url: String(r.html_url), notes };
    }
    return found;
}

const LATER = "enhancedUpdateLater";   // the version you didn't want yet: it's not offered again by itself
export const checksAtStart = () => localStorage.getItem(STORAGE_KEYS.CHECK_UPDATES_ON_STARTUP) !== "false";

export async function checkClientUpdate(byHand = false): Promise<boolean> {
    try {
        const res = await fetch(`https://api.github.com/repos/${REPO}/releases?per_page=20`);
        if (!res.ok && res.status !== 404) throw new Error(`GitHub answered ${res.status}`);
        const release = pickRelease(res.ok ? await res.json() : [], boot.app.version);
        if (!release) {
            if (byHand) await showMessage("Updates", `You have the latest version (${boot.app.version}).`, ["OK"]);
            return false;
        }
        if (!byHand && localStorage.getItem(LATER) === release.version) return true;
        const answer = await showMessage("Update available", `Version ${release.version} is out. You have ${boot.app.version}.${release.notes ? `\n\n${release.notes}` : ""}`, ["Update now", "Later"], 1);
        if (answer === 0) await install(release.version, release.url);
        else localStorage.setItem(LATER, release.version);
        return true;
    } catch (e) {
        if (byHand) await showMessage("Couldn't check for updates", (e as Error).message, ["OK"]);
        return false;
    }
}

let heard: ((d: { progress?: number; ended?: string }) => void) | null = null;
on("appUpdate", (d) => heard?.(d));

/** Downloads it and has Android ask you. If all goes well, this page is gone before the promise settles. */
function install(version: string, url: string): Promise<void> {
    const body = document.createElement("div");
    body.style.cssText = "white-space:pre-line;line-height:1.5";
    body.textContent = "Starting the download";
    const shown = createModal({ id: "android-app-update", title: `Updating to ${version}`, body, showCloseButton: true });
    return new Promise((done) => {
        const end = async (problem: string) => {
            heard = null;
            shown.close();
            if (problem && await showMessage("Couldn't update", problem, ["OK", "Open download page"]) === 1) tell("ui.open", url);
            done();
        };
        heard = (d) => {
            if (d.progress !== undefined) body.textContent = `Downloading: ${d.progress}%`;
            else void end(d.ended ?? "");
        };
        call("app.update", version).then(
            () => { body.textContent = "Android now asks whether to update.\n\nThe first time, it also wants you to allow installing from this app: turn that on and go back.\n\nAfterwards, open the app again."; },
            (e: Error) => void end(e.message));
    });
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
        id: "checkforupdatesonstartup", label: "Check when the app starts", checked: checksAtStart(),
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
