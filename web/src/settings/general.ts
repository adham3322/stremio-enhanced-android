import { createButton, createOptionRow } from "@enhanced/components/ui-controls/uiControls";
import { showMessage } from "../host/dialog";
import { call, tell } from "../native";

export function buildGeneralCategoryContent(category: HTMLElement): void {
    category.appendChild(createOptionRow({
        label: "Open links in this app",
        description: "Lets addon installs and plugin sign-ins (stremio:// links) come back here. Only needed if another Stremio app takes them.",
        content: createButton({ label: "Open", onClick: () => tell("ui.linkSettings") }),
    }));
    category.appendChild(createOptionRow({
        label: "Export log",
        description: "Shares this app's log for a bug report. Addresses are removed, but look through it before posting.",
        content: createButton({
            label: "Share",
            onClick: () => call("ui.shareLog").catch((e) => showMessage("Couldn't share the log", e.message, ["OK"])),
        }),
    }));
}
