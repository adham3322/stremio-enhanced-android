// An error in Stremio's page leaves it black for good, for example when the player changes title while its side list is open
import { log } from "./log";

const KEY = "enhanced-rescued", SOON = 30_000;

/** Where to load the page again: the same place, then home, then nowhere, so it can't go round in circles. */
export function placeAfter(hash: string, last: number, now: number): string | null {
    if (now - last > SOON) return hash || "#/";
    return /^#?\/?$/.test(hash) ? null : "#/";
}

export function setupRescue() {
    const app = document.querySelector("#app");
    if (!app) return;
    let filled = app.childElementCount > 0;
    new MutationObserver(() => {
        if (app.childElementCount) { filled = true; return; }
        if (!filled) return;
        filled = false;
        const place = placeAfter(location.hash, Number(sessionStorage.getItem(KEY)), Date.now());
        if (place === null) return;
        sessionStorage.setItem(KEY, String(Date.now()));
        log.warn("Stremio's page went empty, loading it again");
        history.replaceState(null, "", place);
        location.reload();
    }).observe(app, { childList: true });
}
