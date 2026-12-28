// "Search or paste link" becomes "Search" when a plugin's button leaves too little room
import { call } from "./native";

const BOX = '[class*="search-bar-container"] [class*="search-input"]';
const fullOf = new WeakMap<HTMLElement, string>();
const ruler = document.createElement("canvas").getContext("2d")!;
let short = "Search", language = "";

// Android has the word in every language, but where Stremio's own text is still English, so is ours
export const shorter = (full: string, word: string) => /^search\b/i.test(full) ? "Search" : word;

const text = (el: HTMLElement) => el instanceof HTMLInputElement ? el.placeholder : el.firstElementChild?.textContent ?? "";
function setText(el: HTMLElement, value: string) {
    if (el instanceof HTMLInputElement) el.placeholder = value;
    else if (el.firstElementChild?.firstChild) el.firstElementChild.firstChild.nodeValue = value;
}

function fit(el: HTMLElement) {
    const now = text(el), known = fullOf.get(el);
    if (!now || el.firstElementChild?.childElementCount) return;
    const full = known && now === shorter(known, short) ? known : now;
    fullOf.set(el, full);
    const s = getComputedStyle(el), room = el.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight);
    ruler.font = s.font;
    const want = room > 0 && ruler.measureText(full).width > room ? shorter(full, short) : full;
    if (want !== now) setText(el, want);
}

async function learnWord() {
    const lang = (await (window as any).core?.getState("ctx"))?.profile?.settings?.interfaceLanguage;
    if (!lang || lang === language) return;
    language = lang;
    short = await call<string>("ui.searchWord", lang);
}

export function setupSearch() {
    // runs after the layout and before anything is drawn, so the change is never seen
    const sizes = new ResizeObserver((all) => all.forEach((e) => fit(e.target as HTMLElement)));
    const boxes = () => document.querySelectorAll<HTMLElement>(BOX);
    const find = () => boxes().forEach((el) => {
        if (fullOf.has(el)) return;
        fullOf.set(el, text(el));
        sizes.observe(el);
    });
    new MutationObserver(find).observe(document.getElementById("app") ?? document.body, { childList: true, subtree: true });
    find();
    const learn = () => learnWord().then(() => boxes().forEach(fit), (e) => console.warn(`[Android] search word: ${e.message}`));
    window.addEventListener("hashchange", learn);
    void learn();
}
