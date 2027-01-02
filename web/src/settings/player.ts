import { createSelectOption, createToggleOption } from "@enhanced/components/ui-controls/uiControls";
import { isChapterMarkersEnabled, setChapterMarkersEnabledState } from "@enhanced/preload/ui/player/chapterMarkers";
import { prefs, setPref, type UpscalerLevel } from "../host/prefs";
import { LEVELS, SHARPNESS, SPEECH, TARGETS, YOUTUBE } from "../upscalerText";
import { boot } from "../native";

export function buildPlayerCategoryContent(category: HTMLElement): void {
    const toggle = (key: "landscape" | "pip" | "background", label: string, description: string) =>
        category.appendChild(createToggleOption({
            id: `android-${key}`, label, description, checked: prefs[key], onChange: (v: boolean) => setPref(key, v),
        }).row);
    if (boot.app.device === "phone") toggle("landscape", "Landscape in the player", "Turn the screen to landscape while something plays.");
    toggle("pip", "Picture-in-picture", "Keep playing in a small window when you leave the app.");
    toggle("background", "Keep playing in the background", "Keep the sound going when the app is hidden and picture-in-picture is off or closed.");
    category.appendChild(createToggleOption({
        id: "chaptermarkersToggle", label: "Chapter markers", description: "Show where chapters start on the seek bar.", checked: isChapterMarkersEnabled(),
        onChange: (v: boolean) => { setChapterMarkersEnabledState(v); setPref("chapterMarkers", v); },
    }).row);
    category.appendChild(createSelectOption({
        id: "aspectratioSelect", label: "Video aspect ratio", value: prefs.aspectRatio, description: "Fill crops the video to the screen.",
        options: [{ value: "default", label: "Default" }, ...["16:9", "16:10", "21:9", "4:3"].map((value) => ({ value, label: value })), { value: "fill", label: "Fill" }],
        onChange: (v: string) => setPref("aspectRatio", v),
    }).row);
    category.appendChild(createSelectOption({
        id: "android-upscaler", label: "Upscaler", value: prefs.upscaler,
        description: "Redraws videos that are smaller than the screen. Large needs a fast device. All of this is also behind a button in the player.",
        options: LEVELS, onChange: (v: string) => setPref("upscaler", v as UpscalerLevel),
    }).row);
    category.appendChild(createSelectOption({
        id: "android-sharpness", label: "Sharpness", value: String(prefs.sharpness),
        description: "Makes edges stand out, also in videos that aren't upscaled. Low is enough for a good picture, Medium suits compressed ones, and High is strong.",
        options: SHARPNESS.map((t) => ({ value: String(t.value), label: t.label })), onChange: (v: string) => setPref("sharpness", Number(v)),
    }).row);
    category.appendChild(createSelectOption({
        id: "android-speech", label: "Clear speech", value: String(prefs.speech),
        description: "Brings voices forward and turns music and effects down. High also makes quiet lines louder.",
        options: SPEECH.map((t) => ({ value: String(t.value), label: t.label })), onChange: (v: string) => setPref("speech", Number(v)),
    }).row);
    category.appendChild(createToggleOption({
        id: "android-subtitle-sync", label: "Line up subtitles", checked: prefs.subtitleSync,
        description: "Listens to a minute or two of the film ahead, and moves subtitles from addons to where people talk. It loads that part of the film twice. Their language is under Player, in Stremio's own settings.",
        onChange: (v: boolean) => setPref("subtitleSync", v),
    }).row);
    category.appendChild(createSelectOption({
        id: "android-upscale-to", label: "Upscale to", value: String(prefs.upscaleTo),
        description: "Screen is what apps on this device see: on a 4K TV that's often only 1080p. More than the screen shows makes no difference.",
        options: TARGETS.map((t) => ({ value: String(t.value), label: t.label })), onChange: (v: string) => setPref("upscaleTo", Number(v)),
    }).row);
    category.appendChild(createToggleOption({
        id: "android-upscaler-limits", label: "Automatic limits", checked: !prefs.upscalerExact,
        description: "Takes something lighter for large videos and when the device can't keep up, and draws no more than the screen shows. Turn it off to get exactly what you chose.",
        onChange: (v: boolean) => setPref("upscalerExact", !v),
    }).row);
    category.appendChild(createSelectOption({
        id: "android-youtube-quality", label: "YouTube quality", value: String(prefs.youtubeQuality),
        description: "What to ask YouTube for when a title plays in its player. YouTube has the last word, and a slow connection gets less.",
        options: YOUTUBE.map((t) => ({ value: String(t.value), label: t.label })), onChange: (v: string) => setPref("youtubeQuality", Number(v)),
    }).row);
    category.appendChild(createSelectOption({
        id: "android-decoder", label: "Video decoder", value: prefs.decoder,
        description: "Hardware uses less battery. Try software if the picture is broken. Applies to the next video.",
        options: [{ value: "auto", label: "Hardware" }, { value: "software", label: "Software" }],
        onChange: (v: string) => setPref("decoder", v as "auto" | "software"),
    }).row);
}
