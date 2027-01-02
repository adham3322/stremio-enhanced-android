import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./bundle.mjs";

test("the upscaler starts small, and a choice is kept", async () => {
    for (const device of ["phone", "tv"]) { const { prefs } = await load("host/prefs.ts", { device }); assert.deepEqual([prefs.upscaler, prefs.sharpness], ["small", 0]); }
    const fresh = await load("host/prefs.ts");
    fresh.setPref("upscaler", "off");
    const written = fresh.sent.find(([m, name]) => m === "fs.write" && name === "player-settings.json");
    assert.equal(JSON.parse(written[2]).upscaler, "off");
    const again = await load("host/prefs.ts", { files: { "player-settings.json": written[2] } });
    assert.equal(again.prefs.upscaler, "off");
});

test("choices from before there were two sizes still mean something", async () => {
    for (const [old, now] of [["light", "small"], ["best", "small"], ["off", "off"], ["large", "large"]]) {
        const p = await load("host/prefs.ts", { files: { "player-settings.json": JSON.stringify({ decoder: "software", upscaler: old }) } });
        assert.deepEqual([p.prefs.decoder, p.prefs.upscaler], ["software", now]);
    }
});

test("the app hears every choice", async () => {
    const p = await load("host/prefs.ts");
    for (const [key, value] of [["upscaleTo", 2160], ["youtubeQuality", 1080], ["sharpness", 60], ["upscalerExact", true]]) p.setPref(key, value);
    const saved = JSON.parse(p.sent.filter(([m]) => m === "fs.write").pop()[2]);
    assert.deepEqual([saved.upscaleTo, saved.youtubeQuality, saved.sharpness, saved.upscalerExact], [2160, 1080, 60, true]);
});

test("comparing is for now only", async () => {
    const p = await load("host/prefs.ts");
    let told = 0;
    p.onPrefs(() => told++);
    p.setCompare(true); p.setCompare(true); p.setCompare(false);
    assert.equal(told, 2);
    assert.ok(!p.sent.some(([m]) => m === "fs.write"));
});
