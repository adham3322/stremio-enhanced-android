// Our logo in place of Stremio's, dressed up whenever Stremio's own is
import christmas from "./logos/christmas.svg";
import plain from "./logos/default.svg";
import easter from "./logos/easter.svg";
import halloween from "./logos/halloween.svg";
import newyear from "./logos/newyear.svg";
import solstice from "./logos/solstice.svg";
import valentine from "./logos/valentine.svg";

const SEASONS: Record<string, string> = { christmas, newyear, valentine, easter, solstice, halloween };

// Stremio's rule: the season's theme if one is picked (with Premium only), and otherwise Christmas, from 25 November to 7 January
export function pickLogo(seasonal: boolean, theme?: string | null, month = new Date().getMonth()) {
    if (!seasonal) return plain;
    return SEASONS[theme ?? ""] ?? (month >= 10 || month === 0 ? christmas : plain);
}

export function setupLogo() {
    const root = document.documentElement;
    const style = document.createElement("style");
    style.id = "enhanced-android-logo";
    document.head.appendChild(style);

    let shown = "";
    const update = async () => {
        const seasonal = root.hasAttribute("data-seasonal");
        const ctx = seasonal ? await (window as any).core?.getState("ctx").catch(() => null) : null;
        if (seasonal !== root.hasAttribute("data-seasonal")) return;
        const logo = pickLogo(seasonal, ctx?.profile?.hasPremium ? ctx.profile.settings?.interfaceTheme : null);
        if (logo === shown) return;
        shown = logo;
        // Stremio sets its own on the element, so ours needs !important
        style.textContent = `:root { --stremio-symbol: url("data:image/svg+xml,${encodeURIComponent(logo)}") !important; }`;
    };
    new MutationObserver(() => void update()).observe(root, { attributes: true, attributeFilter: ["data-seasonal", "style"] });
    void update();
}
