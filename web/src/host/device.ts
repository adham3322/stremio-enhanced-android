// Pasting and the share menu for web pages, which WebView doesn't offer
import { call } from "../native";

const refused = (e: Error) => { throw new DOMException(e.message, "NotAllowedError"); };

export function setupDevice() {
    Clipboard.prototype.readText = () => call<string>("ui.paste").catch(refused);
    const text = (d?: ShareData) => [d?.text, d?.url].filter(Boolean).join(" ");
    navigator.canShare = (d) => !!text(d) && !d?.files?.length;
    navigator.share = async (d) => {
        if (!navigator.canShare(d)) throw new TypeError("Only text and links can be shared");
        await call("ui.share", text(d), d?.title ?? "").catch(refused);
    };
}
