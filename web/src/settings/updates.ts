import { createButton, createOptionRow, createToggleOption } from "@enhanced/components/ui-controls/uiControls";
import { STORAGE_KEYS } from "@enhanced/constants/index";
import Helpers from "@enhanced/utils/Helpers";
import { boot, tell } from "../native";
import { showMessage } from "../host/dialog";

const REPO = "t6fb3m59/stremio-enhanced-android";
export const renderPatchNotesMarkdown = (s = "") => Helpers.escapeHtml(s);
export async function showPatchNotesModal() { tell("ui.open", `https://github.com/${REPO}/releases`); }

export async function checkClientUpdate(byHand = false): Promise<boolean> {
    try {
        const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`);
        // no public release yet
        if (res.status === 404) { if (byHand) await showMessage("Updates", "No newer version is available.", ["OK"]); return false; }
        if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
        const release = await res.json();
        const version = String(release.tag_name).replace(/^v/, "");
        if (!Helpers.isNewerVersion(version, boot.app.version.replace(/-.*/, ""))) {
            if (byHand) await showMessage("Updates", `You have the latest version (${boot.app.version}).`, ["OK"]);
            return false;
        }
        if (await showMessage("Update available", `Version ${version} is out. You have ${boot.app.version}.`, ["Open download page", "Later"], 1) === 0) tell("ui.open", release.html_url);
        return true;
    } catch (e) {
        if (byHand) await showMessage("Couldn't check for updates", (e as Error).message, ["OK"]);
        return false;
    }
}

export function buildUpdatesCategoryContent(category: HTMLElement): void {
    category.appendChild(createOptionRow({
        label: `Version ${boot.app.version}`, description: "An unofficial Android port of Stremio Enhanced. Not affiliated with Stremio.",
        content: createButton({ label: "Check for updates", onClick: () => void checkClientUpdate(true) }),
    }));
    category.appendChild(createToggleOption({
        id: "checkforupdatesonstartup", label: "Check when the app starts", checked: localStorage.getItem(STORAGE_KEYS.CHECK_UPDATES_ON_STARTUP) === "true",
        onChange: (v: boolean) => localStorage.setItem(STORAGE_KEYS.CHECK_UPDATES_ON_STARTUP, String(v)),
    }).row);
}
