import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./bundle.mjs";

test("the upscaler starts with what suits the device, and a choice is kept", async () => {
    const fresh = await load("host/prefs.ts");
    assert.equal(fresh.prefs.upscaler, "best");
    fresh.setPref("upscaler", "off");
    const written = fresh.sent.find(([m, name]) => m === "fs.write" && name === "player-settings.json");
    assert.equal(JSON.parse(written[2]).upscaler, "off");
    const again = await load("host/prefs.ts", { files: { "player-settings.json": written[2] } });
    assert.equal(again.prefs.upscaler, "off");
    const older = await load("host/prefs.ts", { files: { "player-settings.json": '{"decoder":"software"}' } });
    assert.deepEqual([older.prefs.decoder, older.prefs.upscaler], ["software", "best"]);
});

test("a TV starts with the light one", async () => {
    const tv = await load("host/prefs.ts", { device: "tv" });
    assert.equal(tv.prefs.upscaler, "light");
});

test("the app hears every choice", async () => {
    const p = await load("host/prefs.ts");
    for (const [key, value] of [["upscaleTo", 2160], ["upscalerSharpness", 40], ["upscalerExact", true]]) p.setPref(key, value);
    const saved = JSON.parse(p.sent.filter(([m]) => m === "fs.write").pop()[2]);
    assert.deepEqual([saved.upscaleTo, saved.upscalerSharpness, saved.upscalerExact], [2160, 40, true]);
});
