// Stremio's page: what it knows, and when it changes
/** Stremio's account and settings, or null while it isn't up yet. */
export const context = async (): Promise<any> => await (window as any).core?.getState?.("ctx").catch(() => null) ?? null;

/** How far one skip goes, in seconds. */
export const skipStep = async (): Promise<number> => ((await context())?.profile?.settings?.seekTimeDuration ?? 10000) / 1000;

const app = () => document.getElementById("app") ?? document.body;
export function onDraw(fn: () => void): void {
    new MutationObserver(fn).observe(app(), { childList: true, subtree: true });
}

/** Tries now and after every change, until it returns true or the time (ms) is up. Returns how to stop it. */
export function keepTrying(fn: () => boolean, time: number): () => void {
    const stop = () => { changes.disconnect(); clearTimeout(end); };
    const changes = new MutationObserver(() => { if (fn()) stop(); });
    const end = setTimeout(stop, time);
    if (fn()) stop();
    else changes.observe(app(), { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
    return stop;
}
