import { createModal } from "@enhanced/components/modal/modal";

let count = 0;
export function showMessage(title: string, message: string, buttons: string[], cancelId = 0): Promise<number> {
    return new Promise((resolve) => {
        const body = document.createElement("div");
        body.style.cssText = "white-space:pre-line;line-height:1.5;overflow-wrap:anywhere";
        body.textContent = message;
        createModal({
            id: `android-message-${++count}`, title, body, showCloseButton: true,
            buttons: buttons.map((label, i) => ({ label, variant: i === 0 ? "primary" : "secondary", onClick: () => resolve(i) })),
            // after a button this changes nothing: the promise is settled
            onDismiss: () => setTimeout(() => resolve(cancelId)),
        });
    });
}
