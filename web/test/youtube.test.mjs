import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./bundle.mjs";

const { heard, playerSize, explainYoutube } = await load("youtube.ts");
const nothing = { now: 0, best: 0 };

test("YouTube's player says what it sends", () => {
    const first = heard(JSON.stringify({ event: "initialDelivery", info: { playbackQuality: "large", availableQualityLevels: ["hd1080", "hd720", "large", "auto"] } }), nothing);
    assert.deepEqual(first, { now: 480, best: 1080 });
    assert.deepEqual(heard({ event: "infoDelivery", info: { currentTime: 3 } }, first), first);
    assert.deepEqual(heard('{"event":"infoDelivery","info":{"playbackQuality":"hd720"}}', first), { now: 720, best: 1080 });
    assert.deepEqual(heard('{"event":"onPlaybackQualityChange","info":"hd1080"}', first), { now: 1080, best: 1080 });
    for (const other of ["", "x", "{}", null, 5, '{"event":"infoDelivery","info":null}', '{"event":"onPlaybackQualityChange"}', '{"event":"infoDelivery","info":{"playbackQuality":"unknown"}}']) assert.deepEqual(heard(other, first), first);
});

test("the player is as large as the quality, and shown as large as the box", () => {
    const tv = { width: 960, height: 540 };
    assert.equal(playerSize(0, tv, 2, false), null);
    assert.deepEqual(playerSize(1080, tv, 2, false), { width: 960, height: 540, shown: 1 });
    assert.deepEqual(playerSize(1080, tv, 2, true), { width: 1920, height: 1080, shown: 0.5 });
    assert.deepEqual(playerSize(2160, tv, 2, true), { width: 3840, height: 2160, shown: 0.25 });
    const phone = playerSize(1080, { width: 915, height: 412 }, 2.625, true);
    assert.equal(phone.height, 1080);
    assert.ok(Math.abs(phone.width * phone.shown - 915) < 1);
    const upright = playerSize(720, { width: 412, height: 915 }, 1, false);
    assert.ok(Math.abs(upright.width * 9 / 16 - 720) < 2, "the film in it has 720 lines, not the whole player");
    assert.ok(playerSize(480, tv, 2, false).height >= 270, "never smaller than YouTube advises");
    assert.equal(playerSize(1080, { width: 0, height: 0 }, 2, false), null);
});

test("what the panel says", () => {
    assert.deepEqual(explainYoutube(nothing, 1080), ["Waiting for the video"]);
    assert.deepEqual(explainYoutube({ now: 1080, best: 1080 }, 1080), ["YouTube is sending 1080p", "The best it has for this video: 1080p"]);
    assert.match(explainYoutube({ now: 480, best: 1080 }, 1080)[2], /can take a minute/);
    assert.match(explainYoutube({ now: 720, best: 720 }, 2160)[2], /4K isn't there/);
});

test("what the upscaler's panel says", async () => {
    const { explain, doneTo } = await load("upscalerText.ts");
    const s = { now: "off", sharp: 0, width: 1920, height: 1080, outWidth: 1920, outHeight: 1080, dropped: 0, steps: "", screen: 1080, screenMost: 1080 };
    const p = { upscaler: "small", upscaleTo: 0, upscalerExact: false, sharpness: 0 };
    assert.match(explain(s, p)[1], /Not upscaling: the video is already about as large/);
    assert.match(explain(s, { ...p, upscaleTo: 2160 }).at(-1), /only shows 1080p, so no more/);
    const four = { ...s, now: "small", outWidth: 3840, outHeight: 2160, steps: "14 steps" };
    assert.match(explain(four, { ...p, upscaleTo: 2160, upscalerExact: true }).at(-1), /won't see a difference/);
    assert.match(explain({ ...four, screen: 2160, screenMost: 2160 }, { ...p, upscaleTo: 2160 }, true).at(-1), /Many TV boxes show apps in 1080p/);
    assert.match(explain({ ...four, steps: "0 steps" }, p)[1], /hasn't drawn anything yet/);
    assert.ok(!explain(s, p).some((l) => /harp/.test(l)), "not a word about sharpness when it's off");
    assert.ok(explain({ ...s, sharp: 60 }, { ...p, sharpness: 60 }).includes("Sharpness: Medium"));
    assert.ok(explain({ ...s, width: 3840, height: 2160 }, { ...p, sharpness: 60 }).includes("Not sharpened: the video is larger than the screen"));
    assert.deepEqual([["off", 0], ["off", 30], ["small", 0], ["large", 60]].map(([now, sharp]) => doneTo({ now, sharp })), [null, "Sharpness", "FSRCNNX", "FSRCNNX Large + sharpness"]);
    assert.match(explain({ ...s, width: 640, height: 360 }, p)[1], /too heavy/);
});
