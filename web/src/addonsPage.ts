// The addon updater: a button on Stremio's Addons page and in the settings (settings/updates.ts), and once a day by itself if asked to
import Helpers from "@enhanced/utils/Helpers";
import { checkAddons, undoUpdate, updateAddons, type Checked, type State } from "./addonUpdates";
import { showMessage } from "./host/dialog";
import { prefs, setPref } from "./host/prefs";
import { log } from "./log";
import { onDraw } from "./page";
import { inPlayer } from "./player";

const ID = "enhanced-update-addons";
const ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11A8 8 0 0 0 5.6 6.6L3 9m0-5v5h5M4 13a8 8 0 0 0 14.4 4.4L21 15m0 5v-5h-5"/></svg>';
const TITLE = "Addon updates";
const toast = (text: string, kind: "success" | "fail" | "info" = "info", time = 3000) => void Helpers.createToast("addon-updates", TITLE, text, kind, time);

const many = (n: number) => n === 1 ? "1 addon" : `${n} addons`;
// kept apart from the text around it, or an Arabic name turns the version numbers around
const nameOf = (c: Checked) => `\u2068${c.addon.manifest.name}\u2069`;
const names = (list: Checked[]) => list.map(nameOf).join(", ");
const change = ({ addon, now, state }: Checked) => `• ${nameOf({ addon, state })}: ${now!.version === addon.manifest.version ? `new details, still ${now!.version}` : `${addon.manifest.version} to ${now!.version}`}`;

export function report(all: Checked[]): string {
    const of = (state: State) => all.filter((c) => c.state === state);
    const lines: string[] = [];
    if (of("update").length) lines.push(...of("update").map(change), "");
    if (of("current").length + of("own").length) lines.push(`Up to date: ${of("current").length + of("own").length}`);
    if (of("silent").length) lines.push(`No answer, kept as they are: ${names(of("silent"))}`);
    if (of("other").length) lines.push(`A different addon answers at the address, kept as it is: ${names(of("other"))}`);
    if (of("asks").length) lines.push(`Needs your OK first, open it in Addons: ${names(of("asks"))}`);
    return lines.join("\n");
}

let busy = false;
export async function runUpdater(): Promise<void> {
    if (busy) return;
    busy = true;
    try {
        toast("Checking. An addon whose server sleeps can take a minute.", "info", 5000);
        const all = await checkAddons(), ready = all.filter((c) => c.state === "update");
        if (!all.length) return void await showMessage(TITLE, "Stremio's list of addons couldn't be read. Try again in a moment.", ["OK"]);
        if (!ready.length) return void await showMessage("Nothing to update", report(all), ["OK"]);
        if (await showMessage(`${many(ready.length)} to update`, report(all), [`Update ${many(ready.length)}`, "Not now"], 1) !== 0) return;
        const done = await updateAddons(ready), left = ready.filter((c) => !done.includes(c));
        log.info(`addon updates: ${done.length} of ${ready.length} done`);
        const text = [...done.map(change), ...left.length ? ["", `Stremio didn't take: ${names(left)}`] : []].join("\n").trim();
        if (!done.length) return void await showMessage("Nothing was changed", text, ["OK"]);
        if (await showMessage(`Updated ${many(done.length)}`, text, ["OK", "Undo"]) !== 1) return;
        const back = await undoUpdate(done);
        toast(`Put ${many(back)} back as before`, back === done.length ? "success" : "fail");
    } catch (e) {
        log.warn(`addon updates: ${(e as Error).message}`);
        await showMessage(TITLE, "Something went wrong. Your addons are as they were.", ["OK"]);
    } finally { busy = false; }
}

const DAY = 24 * 60 * 60 * 1000;
/** Once a day, without a word unless something changed. */
async function runByItself() {
    if (!prefs.addonUpdates || busy || inPlayer() || Date.now() - prefs.addonsCheckedAt < DAY) return;
    busy = true;
    try {
        const all = await checkAddons();
        if (!all.length) return;   // Stremio isn't up yet, or there's no connection: next time
        setPref("addonsCheckedAt", Date.now());
        const done = await updateAddons(all.filter((c) => c.state === "update"));
        if (done.length) { log.info(`addon updates: ${done.length} by themselves`); toast(`Updated ${names(done)}`, "success", 5000); }
    } catch (e) { log.warn(`addon updates: ${(e as Error).message}`); } finally { busy = false; }
}

function addButton() {
    if (!location.hash.startsWith("#/addons")) return;
    const bar = document.querySelector<HTMLElement>('[class*="addons-content-"] [class*="selectable-inputs-container-"]');
    if (!bar || bar.querySelector(`#${ID}`)) return;
    const button = document.createElement("div");
    button.id = ID;
    button.tabIndex = 0;
    button.title = "Update addons";
    button.setAttribute("role", "button");
    button.innerHTML = `${ICON}<span>Update addons</span>`;
    button.addEventListener("click", () => void runUpdater());
    button.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.repeat) { e.preventDefault(); e.stopPropagation(); void runUpdater(); } });
    bar.append(button);
}

export function setupAddonUpdater() {
    onDraw(addButton);
    window.addEventListener("hashchange", addButton);
    addButton();
    setTimeout(runByItself, 20000);   // after Stremio's own start
}
