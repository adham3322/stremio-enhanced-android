import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./bundle.mjs";

const { arabicFirst, calm, expectedAway, keepServerAddress, useOwnServer } = await load("host/core.ts");
const server = (o) => keepServerAddress({ getState: async (model) => ({ model, selected: { transportUrl: "http://127.0.0.1:11480/" }, baseUrl: null, ...o }) });

test("direct links get an address while the server is off", async () => {
    assert.equal((await server({ settings: { type: "Err" } }).getState("streaming_server")).baseUrl, "http://127.0.0.1:11480/");
    assert.equal((await server({ settings: { type: "Loading" } }).getState("streaming_server")).baseUrl, null);
    assert.equal((await server({ settings: { type: "Err" } }).getState("player")).baseUrl, null);
    assert.equal((await server({ settings: { type: "Ready" }, baseUrl: "http://192.0.2.1:11480/", selected: { transportUrl: "http://192.0.2.1:11480/" } }).getState("streaming_server")).baseUrl, "http://192.0.2.1:11480/");
    // the phone's own server
    assert.equal((await server({ settings: { type: "Ready" }, baseUrl: "http://192.0.2.9:11480/" }).getState("streaming_server")).baseUrl, "http://127.0.0.1:11480/");
});

test("no offers over the board, and no seasonal look unless it's chosen", async () => {
    const ctx = { profile: { auth: 1, settings: { interfaceTheme: null, volume: 50 } }, events: { modal: { type: "Loading" } }, remoteConfig: { notifications: [{ id: "deal" }], experiments: { a: 1 } }, notifications: { items: 2 } };
    const core = keepServerAddress({ getState: async () => ctx });
    assert.deepEqual(await core.getState("ctx"), { profile: { auth: 1, settings: { interfaceTheme: "blueberry", volume: 50 } }, events: { modal: { type: "Ready", content: null } }, remoteConfig: { notifications: [], experiments: { a: 1 } }, notifications: { items: 2 } });
    assert.equal(ctx.remoteConfig.notifications.length, 1);
    assert.equal(calm({ profile: { settings: { interfaceTheme: "night" } } }).profile.settings.interfaceTheme, "night");
    assert.equal(calm(null), null);
});

test("Stremio's usual server address becomes ours, any other stays", async () => {
    const sent = [];
    const core = (streamingServerUrl) => ({ getState: async () => ({ profile: { settings: { streamingServerUrl, volume: 50 } } }), dispatch: async (a) => { sent.push(a.args.args); } });
    await useOwnServer(core("http://127.0.0.1:11480/"));
    await useOwnServer(core("http://192.0.2.1:11470/"));
    assert.equal(sent.length, 0);
    await useOwnServer(core("http://127.0.0.1:11470/"));
    assert.deepEqual(sent, [{ streamingServerUrl: "http://127.0.0.1:11480/", volume: 50 }]);
    // the one it had last time, before another profile's app took it
    await useOwnServer(core("http://127.0.0.1:11485/"));
    assert.equal(sent.length, 2);
});

test("the missing server warning shows only when something is wrong", () => {
    const own = "http://127.0.0.1:11480/";
    for (const state of ["off", "downloading", "starting"]) assert.equal(expectedAway(state, own), true);
    assert.equal(expectedAway("failed", own), false);
    assert.equal(expectedAway("running", own), false);
    assert.equal(expectedAway("off", "http://192.0.2.1:11470/"), false);
    // not known yet, or not noticed by Stremio yet
    assert.equal(expectedAway("", ""), true);
    assert.equal(expectedAway("running", own, false), true);
    assert.equal(expectedAway("failed", own, false), false);
});

test("subtitles start in Arabic, once for each account, and a choice stays", async () => {
    const sent = [];
    const core = (user, subtitlesLanguage, more = {}) => ({ getState: async () => ({ profile: { auth: user && { user: { _id: user } }, settings: { subtitlesLanguage, secondarySubtitlesLanguage: null, volume: 50, ...more } } }), dispatch: async (a) => { sent.push(a.args.args); } });
    assert.equal(await arabicFirst(core(null, "eng")), true);
    assert.deepEqual(sent, [{ subtitlesLanguage: "ara", secondarySubtitlesLanguage: "eng", volume: 50 }]);
    assert.equal(await arabicFirst(core(null, "eng")), false, "English was chosen after that");
    assert.equal(await arabicFirst(core("one", null, { secondarySubtitlesLanguage: "fre" })), true);
    assert.equal(sent[1].secondarySubtitlesLanguage, "fre");
    assert.equal(await arabicFirst(core("two", "fre")), false, "French was chosen before");
    assert.equal(sent.length, 2);
});
