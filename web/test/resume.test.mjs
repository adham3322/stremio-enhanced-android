import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./bundle.mjs";

const { Resume } = await load("host/resume.ts");
const playing = (position, length = 600) => { const r = new Resume(); r.begin("https://example.com/a.mkv"); r.length = length; r.loaded(); r.at(position); return r; };

test("a cut film starts again where it stopped", () => {
    const r = playing(120);
    assert.equal(r.wait("eof", true), 500);
    assert.deepEqual(r.command(), ["loadfile", "https://example.com/a.mkv", "replace", "-1", "start=+120.000"]);
    assert.equal(r.wait("error", true), 1000);
    assert.ok(r.resuming);
    r.command(); r.loaded(); r.at(120.1);
    assert.ok(!r.resuming);
});

test("a real end stays an end", () => {
    assert.equal(playing(595).wait("eof", true), null);
    assert.equal(playing(120).wait("stop", true), null);
    const r = new Resume();
    r.begin("https://example.com/a.mkv");
    assert.equal(r.wait("error", true), null, "it never played");
    r.begin(null);
    assert.equal(r.wait("eof", true), null);
});

test("a file shorter than it says ends", () => {
    const r = playing(120);
    r.wait("eof", true);
    r.command(); r.loaded(); r.at(120.5);
    assert.notEqual(r.wait("eof", true), null);
    r.command(); r.loaded(); r.at(120.5);
    assert.equal(r.wait("eof", true), null);
});

test("tries run out online, not offline, and start over once it plays", () => {
    const r = playing(120);
    r.wait("eof", false);
    for (let i = 0; i < 50; i++) { r.command(); assert.notEqual(r.wait("error", false), null); }
    let n = 0;
    while (r.wait("error", true) !== null) { r.command(); n++; }
    assert.equal(n, 19);
    const s = playing(120);
    s.wait("eof", true); s.wait("error", true);
    s.command(); s.loaded(); s.at(124);
    assert.equal(s.wait("eof", true), 500);
});
