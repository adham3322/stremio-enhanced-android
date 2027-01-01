import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./bundle.mjs";

const manifest = (o) => ({ id: "a", version: "1.0.0", name: "A", types: ["movie"], resources: ["stream"], catalogs: [], ...o });
const at = (name) => `https://${name}.example/manifest.json`;
const addon = (name, o = {}, flags = { official: false, protected: false }) => ({ manifest: manifest({ id: name, name, ...o }), transportUrl: at(name), flags });

/** Stremio with these addons, and servers that answer with [live]. */
async function stremio(addons, live, { deaf = false } = {}) {
    const kept = new Map(), sent = [];
    globalThis.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) };
    globalThis.location = { hash: "" };
    globalThis.document = { getElementById: () => null };
    let list = structuredClone(addons);
    globalThis.core = {
        getState: async () => ({ profile: { addons: structuredClone(list) } }),
        dispatch: async (a) => {
            sent.push(a);
            if (!deaf) list = list.map((x) => x.transportUrl === a.args.args.transportUrl ? { ...x, manifest: { description: null, ...a.args.args.manifest } } : x);
        },
    };
    const asked = [];
    globalThis.fetch = async (url) => {
        asked.push(url);
        const answer = live[new URL(url).hostname.split(".")[0]];
        if (answer === undefined) throw new TypeError("Failed to fetch");
        return typeof answer === "number" ? { ok: false, status: answer } : { ok: true, status: 200, json: async () => structuredClone(answer) };
    };
    return { ...await load("addonUpdates.ts"), sent, asked, list: () => list };
}
const states = (all) => Object.fromEntries(all.map((c) => [c.addon.manifest.name, c.state]));

test("each addon is judged by what its server says now", async () => {
    const s = await stremio(
        [addon("newer"), addon("same"), addon("details"), addon("gone"), addon("other"), addon("watcher"), addon("setup"), addon("broken"), addon("official", {}, { official: true, protected: true }),
            { ...addon("local"), transportUrl: "http://127.0.0.1:11470/local-addon/manifest.json" }],
        {
            newer: manifest({ id: "newer", name: "newer", version: "1.1.0" }), same: { ...manifest({ id: "same", name: "same" }), description: "", behaviorHints: { adult: false } },
            details: manifest({ id: "details", name: "details", types: ["movie", "series"] }), gone: 404, other: manifest({ id: "someone.else" }),
            watcher: manifest({ id: "watcher", version: "2.0.0", resources: ["stream", { name: "player", types: ["movie"] }] }),
            setup: manifest({ id: "setup", version: "2.0.0", behaviorHints: { configurationRequired: true } }), broken: { hello: 1 },
        });
    assert.deepEqual(states(await s.checkAddons()), { newer: "update", same: "current", details: "update", gone: "silent", other: "other", watcher: "asks", setup: "asks", broken: "silent", official: "own", local: "own" });
    assert.ok(!s.asked.some((u) => /official|127/.test(u)), "Stremio's own aren't asked");
    assert.equal(s.sent.length, 0, "checking changes nothing");
});

test("only what is ready goes in, with the flags it had, and can be undone", async () => {
    const before = [addon("one"), addon("two"), addon("three")];
    const s = await stremio(before, { one: manifest({ id: "one", name: "one", version: "1.0.1" }), two: manifest({ id: "two", name: "two" }), three: manifest({ id: "three", name: "three", version: "3.0.0" }) });
    const done = await s.updateAddons(await s.checkAddons());
    assert.deepEqual(done.map((c) => c.addon.manifest.name), ["one", "three"]);
    assert.deepEqual(s.sent.map((a) => [a.action, a.args.action, a.args.args.manifest.version, a.args.args.flags.protected]), [["Ctx", "UpgradeAddon", "1.0.1", false], ["Ctx", "UpgradeAddon", "3.0.0", false]]);
    assert.deepEqual(states(await s.checkAddons()), { one: "current", two: "current", three: "current" });
    assert.equal(await s.undoUpdate(done), 2);
    assert.deepEqual(s.list().map((a) => a.manifest.version), ["1.0.0", "1.0.0", "1.0.0"]);
    assert.deepEqual(states(await s.checkAddons()), { one: "update", two: "current", three: "update" });
});

test("if Stremio doesn't take it, that isn't called done", async () => {
    const s = await stremio([addon("one")], { one: manifest({ id: "one", version: "2.0.0" }) }, { deaf: true });
    assert.deepEqual(await s.updateAddons(await s.checkAddons()), []);
});

test("an addon that Stremio stores in its own way doesn't ask again", async () => {
    const s = await stremio([addon("odd")], { odd: manifest({ id: "odd", name: "odd", version: "1.2.0" }) });
    await s.updateAddons(await s.checkAddons());
    s.list()[0].manifest.types = ["movie", "other"];
    assert.deepEqual(states(await s.checkAddons()), { odd: "current" });
});
