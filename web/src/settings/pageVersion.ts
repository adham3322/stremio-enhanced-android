// Which version of Stremio's page the app shows: the newest, or an earlier one if an update broke something (PageVersions.kt)
import { createSelectOption } from "@enhanced/components/ui-controls/uiControls";
import { boot, call, on } from "../native";
import { showMessage } from "../host/dialog";

const NOTE = "androidPageVersionFailed";
const WAIT = 30_000;   // ms for a chosen version to come up
const ABOUT = "Stremio updates itself. If an update breaks something, pick an earlier version here. It's downloaded from Stremio "
    + "(about 16 MB) and stays until you pick Newest again.";
const using = boot.app.page ?? "";

let showProgress: ((percent: number) => void) | null = null;
on("pageDownload", (d: { progress: number }) => showProgress?.(d.progress));

async function change(version: string) {
    if (version) await call("page.download", version);
    // the page's own offline copy would come back instead of the version you picked
    for (const worker of await navigator.serviceWorker?.getRegistrations() ?? []) await worker.unregister();
    for (const name of await caches.keys()) await caches.delete(name);
    await call("page.use", version);
}

export function createVersionOption(): HTMLElement {
    const { row, select } = createSelectOption({
        id: "android-page-version", label: "Stremio's version", description: ABOUT, value: using,
        options: [{ value: "", label: "Newest" }, ...(using ? [{ value: using, label: using }] : [])],
        onChange: (version: string) => {
            if (version === using) return;
            select.disabled = true;
            change(version).catch((e: Error) => {
                about.textContent = ABOUT;
                select.disabled = false;
                select.value = using;
                void showMessage("Couldn't change Stremio's version", e.message, ["OK"]);
            });
        },
    });
    const about = row.querySelector(".enhanced-option-description") as HTMLElement;
    showProgress = (percent) => { about.textContent = `Downloading: ${percent}%`; };
    call<Array<{ version: string; date: string }>>("page.versions").then((list) => {
        const picked = select.value;
        for (const { version, date } of list) {
            [...select.options].find((o) => o.value === version)?.remove();
            select.add(new Option(`${version} (${new Date(date).toLocaleDateString()})`, version));
        }
        select.value = picked;
    }, () => { about.textContent = `${ABOUT} The list can't be loaded right now.`; });
    return row;
}

/** A chosen version that doesn't come up makes room for the newest. */
export async function checkPageVersion() {
    const failed = localStorage.getItem(NOTE);
    if (failed) {
        localStorage.removeItem(NOTE);
        void showMessage("Back to the newest version", `Stremio ${failed} didn't start on this device.`, ["OK"]);
    }
    if (!using) return;
    for (const end = Date.now() + WAIT; Date.now() < end; await new Promise((r) => setTimeout(r, 1000))) {
        const state = await (window as any).core?.getState?.("ctx").catch(() => null);
        if (state && document.querySelector("#app")?.childElementCount) return;
    }
    localStorage.setItem(NOTE, using);
    await change("");
}
