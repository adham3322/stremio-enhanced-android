import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./bundle.mjs";

const { parseValue, Loads } = await load("host/values.ts");

test("mpv's text becomes what the player expects", () => {
    assert.equal(parseValue("time-pos", "12.5"), 12.5);
    assert.equal(parseValue("time-pos", ""), null);
    assert.equal(parseValue("pause", "yes"), true);
    assert.equal(parseValue("pause", "no"), false);
    assert.equal(parseValue("aid", "1"), "1");
    assert.equal(parseValue("media-title", "123"), "123");
    assert.deepEqual(parseValue("track-list", '[{"id":1}]'), [{ id: 1 }]);
    assert.equal(parseValue("duration", null), null);
});

test("a load is ready once, at its first frame", () => {
    const l = new Loads();
    const id = l.begin(true);
    assert.equal(l.ready(), null);
    l.startFile(); l.fileLoaded();
    assert.equal(l.ready(), id);
    assert.equal(l.ready(), null, "a seek also restarts playback");
});

test("events of a replaced load are ignored", () => {
    const l = new Loads();
    l.begin(true);
    const second = l.begin(true);
    l.startFile(); l.fileLoaded();
    assert.equal(l.ready(), null);
    assert.equal(l.waiting, true);
    l.startFile(); l.fileLoaded();
    assert.equal(l.ready(), second);
});

test("a playlist's redirect keeps the load", () => {
    const l = new Loads();
    const id = l.begin(true);
    l.startFile(); l.redirected(); l.startFile(); l.fileLoaded();
    assert.equal(l.ready(), id);
});

test("nothing is ready after a stop", () => {
    const l = new Loads();
    l.begin(true); l.startFile(); l.fileLoaded(); l.begin(false);
    assert.equal(l.ready(), null);
});
