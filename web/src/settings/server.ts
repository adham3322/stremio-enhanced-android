// Torrents on the phone: Stremio's streaming server, run by the app (ServerService.kt)
import { createButton, createOptionRow, createToggleOption } from "@enhanced/components/ui-controls/uiControls";
import { call, on } from "../native";
import { showMessage } from "../host/dialog";

export interface ServerStatus {
    enabled: boolean; state: "off" | "downloading" | "starting" | "running" | "failed"; error: string; version: string; progress: number;
    updates: boolean; next: string;
}
export const checkServerJsUpdateAndSetup = async () => {};

export async function reloadServer(): Promise<void> {
    (window as any).core?.dispatch({ action: "StreamingServer", args: { action: "Reload" } });
}

function describe(s: ServerStatus): string {
    switch (s.state) {
        case "running": return `Running (Stremio's server ${s.version})${s.next ? `. ${s.next} is ready and starts next time` : ""}`;
        case "downloading": return `Downloading Stremio's server: ${s.progress}%`;
        case "starting": return "Starting";
        case "failed": return `Stopped: ${s.error}`;
        default: return "Off";
    }
}
const failed = (e: Error) => showMessage("Streaming server", e.message, ["OK"]);
const canRestart = (s: ServerStatus) => s.state === "running" || s.state === "failed";

let shown: { show: (s: ServerStatus) => void; row: HTMLElement } | null = null;
let last = "";
on("server", (s: ServerStatus) => {
    if (s.state === "running" && last !== "running") void reloadServer();
    last = s.state;
    if (shown?.row.isConnected) shown.show(s);
});

export function buildServerCategoryContent(category: HTMLElement): void {
    const option = createToggleOption({
        id: "android-server", label: "Play torrents on this device", checked: false,
        description: "Runs Stremio's streaming server in the background. It's downloaded from Stremio the first time (about 5 MB). Debrid and direct links play without it.",
        onChange: async (v: boolean) => {
            if (v && localStorage.getItem("androidTorrentNotice") !== "1") {
                const answer = await showMessage("Torrents show your IP address",
                    "Everyone sharing a torrent can see your IP address, and you upload while you watch. Use a VPN if that matters to you.",
                    ["Turn on", "Cancel"], 1);
                if (answer !== 0) { option.setChecked(false); return; }
                localStorage.setItem("androidTorrentNotice", "1");
            }
            await call("server.enable", v).catch(failed);
        },
    });
    const updates = createToggleOption({
        id: "android-server-updates", label: "Keep the server up to date", checked: true,
        description: "Gets new versions from Stremio by itself and uses them from the next start. If one doesn't work, the app goes back to the one before.",
        onChange: (v: boolean) => void call("server.updates", v).catch(failed),
    });
    const restart = createButton({ label: "Restart", onClick: () => call("server.restart").catch(failed) });
    const statusRow = createOptionRow({ label: "Status", description: "Off", content: restart });
    const status = statusRow.querySelector(".enhanced-option-description") as HTMLElement;
    status.id = "android-server-status";
    category.append(option.row, updates.row, statusRow, createOptionRow({
        label: "Another computer's server", description: "To use a server on your network instead, turn this one off and add its address in Settings, Streaming.",
        content: document.createElement("span"),
    }));
    restart.hidden = true;
    const show = (s: ServerStatus) => { status.textContent = describe(s); option.setChecked(s.enabled); updates.setChecked(s.updates); restart.hidden = !canRestart(s); };
    shown = { show, row: statusRow };
    call<ServerStatus>("server.status").then(show, () => {});
}
