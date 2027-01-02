import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./bundle.mjs";

const { timesOf, retime, decode, isStyled } = await load("subtitleFile.ts");
const SRT = "1\r\n00:01:02,500 --> 00:01:04,000\r\n<i>مرحبا</i>\r\n\r\n2\r\n01:00:00,000 --> 01:00:02,250\r\nHow --> are you?\r\n";
const VTT = "WEBVTT\n\n01:02.500 --> 01:04.000 line:0\nHi\n\n1:00:00.000 --> 1:00:02.250\nYou\n";
const ASS = "[Script Info]\nTitle: x\n\n[Events]\nFormat: Layer, Start, End, Style, Text\nDialogue: 0,0:01:02.50,0:01:04.00,Default,Hi, you\nComment: 0,0:00:00.00,0:00:01.00,Default,no\nDialogue: 1,1:00:00.00,1:00:02.25,Default,Ho\n";

test("the times of a subtitle file are read, whatever its kind", () => {
    for (const text of [SRT, VTT, ASS]) assert.deepEqual(timesOf(text), { starts: [62.5, 3600], ends: [64, 3602.25] });
    assert.deepEqual([SRT, VTT, ASS].map(isStyled), [false, false, true]);
    assert.deepEqual(timesOf("<html>not found</html>"), { starts: [], ends: [] });
});

test("only the times change", () => {
    assert.equal(retime(SRT, 1, 7.25), SRT.replace("00:01:02,500 --> 00:01:04,000", "00:01:09,750 --> 00:01:11,250").replace("01:00:00,000 --> 01:00:02,250", "01:00:07,250 --> 01:00:09,500"));
    assert.equal(retime(VTT, 1, -2), VTT.replace("01:02.500 --> 01:04.000", "01:00.500 --> 01:02.000").replace("1:00:00.000 --> 1:00:02.250", "00:59:58.000 --> 01:00:00.250"));
    assert.equal(retime(ASS, 1, 0.5), ASS.replace("0:01:02.50,0:01:04.00", "0:01:03.00,0:01:04.50").replace("1:00:00.00,1:00:02.25", "1:00:00.50,1:00:02.75"));
    const pal = timesOf(retime(SRT, 25 / 23.976, 1));
    assert.ok(Math.abs(pal.starts[1] - (3600 * 25 / 23.976 + 1)) < 0.001);
    // from before the film: too short to see, and still a file Stremio reads
    assert.match(retime(SRT, 1, -100), /00:00:00,000 --> 00:00:00,001/);
});

test("old files in their country's alphabet are read", () => {
    assert.equal(decode(new Uint8Array([0xd3, 0xd8, 0xd1]), "ara"), "سطر");
    assert.equal(decode(new TextEncoder().encode("سطر"), "ara"), "سطر");
    assert.equal(decode(new Uint8Array([0xff, 0xfe, 0x33, 0x06]), "eng"), "س");
    assert.equal(decode(new Uint8Array([0xe9]), "fra"), "é");
});

test("what was done is said in words", async () => {
    globalThis.location = { href: "https://web.stremio.com/#/player/x", hash: "#/player/x", origin: "https://web.stremio.com" };
    const { moveOf, keyOf } = await load("subtitleSync.ts");
    assert.equal(moveOf({ speed: 1, shift: 11.52 }), "11.5 s later");
    assert.equal(moveOf({ speed: 1, shift: -0.4 }), "0.4 s earlier");
    assert.equal(moveOf({ speed: 25 / 23.976, shift: -3 }), "3.0 s earlier and 4% slower");
    assert.equal(moveOf({ speed: 1, shift: 0.1 }), "");
    assert.equal(keyOf({ starts: [1, 2], ends: [1.5, 3] }, 5400.4), "5400/2/1/3");
});

test("a subtitle is put in time: heard, found, handed back once, and left alone when it's chosen again", async () => {
    const listeners = {}, dropped = [];
    Object.assign(globalThis, {
        location: { href: "https://web.stremio.com/#/player/x", hash: "#/player/x", origin: "https://web.stremio.com" },
        addEventListener: (type, fn) => { (listeners[type] ??= []).push(fn); }, dispatchEvent: (e) => { dropped.push(e.dataTransfer.items.all[0]); return true; },
        DataTransfer: class { items = { all: [], add(f) { this.all.push(f); } }; }, DragEvent: class { constructor(type, o) { Object.assign(this, { type }, o); } },
        document: { getElementById: () => null, querySelector: () => null, createElement: () => ({ style: {}, classList: { add() {} }, append() {}, appendChild() {}, remove() {}, addEventListener() {}, setAttribute() {}, querySelector: () => null }), body: { appendChild() {}, append() {} } },
    });
    const long = Array.from({ length: 30 }, (_, i) => `${i + 1}\n00:${String(i).padStart(2, "0")}:10,000 --> 00:${String(i).padStart(2, "0")}:12,000\nسطر ${i + 1}\n`).join("\n");
    const url = "https://subs.example/1.srt";
    let delay = 0;
    window.core = { getState: async () => ({ subtitles: [{ id: "a", url, lang: "ara" }], streamState: { subtitleDelay: delay } }) };
    window.fetch = async () => new Response(long, { headers: { "content-type": "text/plain" } });
    const { setupFetch, setupSubtitleSync, subtitleStatus, filmLoads, sent, event } = await load("../test/syncForTests.ts");
    setupFetch(); setupSubtitleSync();
    const wait = () => new Promise((r) => setTimeout(r, 20));
    const asked = () => sent.filter(([m]) => m === "subtitles.sync");
    event("mpv", { type: "start" });
    await window.fetch(url); await wait();
    assert.equal(asked().length, 0, "not before the film's length is known");
    event("mpv", { type: "prop", name: "duration", value: "5400" }); await wait();
    assert.equal(asked().length, 1);
    assert.deepEqual([asked()[0][1].length, asked()[0][1][1], asked()[0][3], asked()[0][4]], [30, 70, null, null]);
    assert.match(subtitleStatus(), /listening/);
    event("subtitles", { state: "found", speed: 1, shift: 7.3 }); await wait();
    assert.equal(dropped.length, 1);
    assert.equal(dropped[0].name, "Arabic, in time.srt");
    assert.match(await dropped[0].text(), /00:01:17,300 --> 00:01:19,300\nسطر 2/);
    assert.match(subtitleStatus(), /lined up, 7\.3 s later/);
    event("subtitles", { state: "found", speed: 1, shift: 7.4 }); await wait();
    assert.equal(dropped.length, 1, "a tenth of a second isn't worth another file");
    // another cut of the film further on
    event("subtitles", { state: "found", speed: 1, shift: 3 }); await wait();
    assert.equal(dropped[1].name, "Arabic, in time 2.srt");
    // the connection was cut and the film goes on: no new file
    event("mpv", { type: "start" }); event("mpv", { type: "prop", name: "duration", value: "5400" }); await wait();
    assert.deepEqual([dropped.length, asked().length, asked()[1][4]], [2, 2, 3]);
    // the file as it came, chosen in the menu some time later
    const clock = performance.now.bind(performance);
    performance.now = () => clock() + 60000;
    await window.fetch(url); await wait();
    assert.deepEqual([dropped.length, asked().length], [2, 2]);
    assert.match(subtitleStatus(), /as they came/);
    // next time it's known at once, and a delay set by hand isn't added twice
    for (const fn of listeners.hashchange) fn();
    delay = 1000;
    event("mpv", { type: "start" }); event("mpv", { type: "prop", name: "duration", value: "5400" });
    await window.fetch(url); await wait();
    assert.match(await dropped[2].text(), /00:01:12,000 --> 00:01:14,000\nسطر 2/);
    // Stremio loads the film again, and everything it was given is gone: it gets it again
    filmLoads(); event("mpv", { type: "start" }); event("mpv", { type: "prop", name: "duration", value: "5400" });
    await window.fetch(url); await wait();
    assert.ok(dropped.length >= 4 && /lined up/.test(subtitleStatus()), `${dropped.length} ${subtitleStatus()}`);
    // one from inside the film needs nothing
    event("mpv", { type: "prop", name: "track-list", value: JSON.stringify([{ type: "sub", selected: true }]) }); await wait();
    assert.equal(subtitleStatus(), null);
    assert.equal(sent.at(-1)[0], "subtitles.stop");
    for (const fn of listeners.hashchange) fn();   // no more reminders
});

test("a link without a subtitle gives way to the next one that works", async () => {
    const { isMessage } = await load("subtitleFile.ts");
    const MESSAGE = "1\n00:00:00,000 --> 02:30:00,000\nNo subtitles available\n";
    const real = (word) => Array.from({ length: 30 }, (_, i) => `${i + 1}\n00:${String(i).padStart(2, "0")}:10,000 --> 00:${String(i).padStart(2, "0")}:12,000\n${word} ${i + 1}\n`).join("\n");
    assert.deepEqual([MESSAGE, "", "<html>404</html>", real("a")].map(isMessage), [true, true, true, false]);
    // only the signs of a film are few lines too
    assert.equal(isMessage("1\n00:01:00,000 --> 00:01:03,000\nParis\n\n2\n00:20:00,000 --> 00:20:03,000\nRome\n\n3\n00:40:00,000 --> 00:40:03,000\nCairo\n"), false);

    const listeners = {}, asked = [];
    Object.assign(globalThis, { location: { href: "https://web.stremio.com/#/player/x", hash: "#/player/x", origin: "https://web.stremio.com" }, addEventListener: (type, fn) => { (listeners[type] ??= []).push(fn); } });
    const at = (n) => `https://subs.example/${n}`;
    const files = { [at("empty")]: MESSAGE, [at("empty2")]: MESSAGE, [at("bluray")]: real("bluray"), [at("web")]: real("web"), [at("english")]: real("line"), [at("other")]: "{}" };
    let subtitles = [];
    window.core = { getState: async (m) => m === "ctx" ? { profile: { settings: { subtitlesLanguage: "ara", secondarySubtitlesLanguage: "eng" } } } : { subtitles, selected: { stream: { behaviorHints: { filename: "Film.2024.1080p.WEB-DL.x264-GRP.mkv" } } } } };
    window.fetch = async (u) => { const url = typeof u === "string" ? u : u.url; asked.push(url.split("/").pop()); return files[url] === undefined ? new Response("no", { status: 404 }) : new Response(files[url], { headers: { "content-type": "text/plain" } }); };
    const { setupFetch, setupSubtitleLinks, sameLanguage } = await load("../test/syncForTests.ts");
    setupFetch(); setupSubtitleLinks();
    const get = async (n) => { const r = await window.fetch(at(n)); return `${r.status} ${(await r.text()).split("\n")[2] ?? ""}`; };
    const one = (n, lang, label) => ({ id: n, url: at(n), lang, label });
    const next = () => { for (const fn of listeners.hashchange) fn(); asked.length = 0; };

    assert.ok(sameLanguage("ara", "ar") && sameLanguage("Arabic", "ara") && sameLanguage("ar-EG", "ara") && !sameLanguage("ara", "eng") && !sameLanguage(undefined, undefined));
    // the one for this film's release comes first
    subtitles = [one("empty", "ara"), one("english", "eng"), one("bluray", "ara", "Film.2024.BluRay"), one("web", "ar", "Film.2024.WEB-DL.GRP")];
    assert.equal(await get("empty"), "200 web 1");
    assert.deepEqual(asked, ["empty", "web"]);
    assert.equal(await get("empty"), "200 web 1");
    assert.deepEqual(asked, ["empty", "web", "empty"], "known by then");
    assert.equal(await get("bluray"), "200 bluray 1", "one that works is left alone");
    // broken ones are passed over, and English comes after Arabic
    next();
    subtitles = [one("gone", "ara"), one("empty", "ara"), one("empty2", "ara"), one("english", "eng")];
    assert.equal(await get("gone"), "200 line 1");
    // through Stremio's server: a message there gives way too. If the server can't, the file itself is next, and that's Stremio's to ask
    next();
    subtitles = [one("empty", "ara"), one("web", "ara")];
    files[through(at("empty"))] = `WEBVTT\n\n${MESSAGE.replace(/,/g, ".")}`;
    const first = await window.fetch(through(at("empty")));
    assert.equal(`${first.status} ${(await first.text()).split("\n")[2]}`, "200 web 1");
    assert.equal((await window.fetch(through(at("gone2")))).status, 404);
    next(); subtitles = [one("gone", "ara"), one("web", "ara")];
    assert.equal((await window.fetch(through(at("gone")))).status, 404);
    assert.equal(await get("gone"), "200 web 1");
    // nothing else: it stays as it came. And what isn't a subtitle is nobody's business
    next();
    subtitles = [one("empty", "ara")];
    assert.equal(await get("empty"), "200 No subtitles available");
    assert.equal(await get("gone"), "404 ");
    assert.equal(await (await window.fetch(at("other"))).text(), "{}");
});

test("links without a subtitle never reach the menu", async () => {
    const { isMessage, isRefusal, nameIn, shortName } = await load("subtitleFile.ts");
    const block = (n, text, from = `00:${String(n % 60).padStart(2, "0")}:10,000`) => `${n + 1}\n${from} --> 00:${String(n % 60).padStart(2, "0")}:12,000\n${text}\n`;
    const many = (n, text) => Array.from({ length: n }, (_, i) => block(i, text(i))).join("\n");
    const real = (word, name) => block(0, name ? `• SubDL Subtitles v1.2.3 •\n${name}\nSomeone` : `${word} 0`, "00:00:01,000") + "\n" + many(30, (i) => `${word} ${i + 1}`);
    // the same message all through the film, or a few lines that say there's nothing
    assert.ok(isMessage(many(40, () => "No subtitles available")) && isMessage(many(5, (i) => i ? `line ${i}` : "No subtitles found for this episode")));
    assert.ok(!isMessage(many(30, (i) => i === 4 ? "No subtitles available" : `line ${i}`)), "someone may say so in a film");
    assert.ok(isRefusal(block(0, "Daily limit reached. Try again tomorrow")) && !isRefusal(block(0, "No subtitles available")) && !isRefusal(real("limit")));
    assert.deepEqual([real("a", "Show.S01E01.BluRay"), real("a"), "1\n00:00:01,000 --> 00:00:02,000\n• SubDL v1 • Show.S01\n", "1\n00:00:01,000 --> 00:00:02,000\n- Hi\n- Ho\n"].map(nameIn), ["Show.S01E01.BluRay", "", "Show.S01", ""]);

    assert.deepEqual(["game.of.thrones.s01.720p.bluray.x264-pahe.in.ar", "Game of Thrones - S01E01 - Winter Is Coming", "Game.of.Thrones.S01E01.BluRay.Arabic", "Blade.Runner.2049.2017.1080p.WEB", "Film (1945) [1080p]", "2012", "Film.2012", "Heat 1x02 HDTV", "مسلسل"].map(shortName),
        ["720p.bluray.x264-pahe.in.ar", "Winter Is Coming", "BluRay.Arabic", "1080p.WEB", "1080p", "2012", "Film.2012", "HDTV", "مسلسل"]);

    const listeners = {}, asked = [], told = [];
    Object.assign(globalThis, { location: { href: "https://web.stremio.com/#/player/x", hash: "#/player/x", origin: "https://web.stremio.com" }, addEventListener: (type, fn) => { (listeners[type] ??= []).push(fn); } });
    const at = (n) => `https://subs.example/KEY/${n}`;
    const MESSAGE = "1\n00:00:00,000 --> 02:30:00,000\nNo subtitles available\n";
    const files = { none: MESSAGE, none2: MESSAGE, bluray: real("bluray", "Film.2024.BluRay"), web: real("web", "Film.2024.WEB-DL.GRP"), plain: real("plain"), english: real("line"), limit: block(0, "Daily limit reached. Try again tomorrow") };
    const state = { subtitles: [], selected: { stream: { behaviorHints: { filename: "Film.2024.1080p.WEB-DL.x264-GRP.mkv" } } } };
    window.core = { getState: async (m) => m === "ctx" ? { profile: { settings: { subtitlesLanguage: "ara", secondarySubtitlesLanguage: "eng" } } } : state };
    window.onCoreEvent = (e) => told.push(e.args[0]);
    let slow = null;
    window.fetch = async (u) => {
        const n = (typeof u === "string" ? u : u.url).split("/").pop(); asked.push(n);
        await slow;
        return n === "trouble" ? new Response("", { status: 503 }) : files[n] === undefined ? new Response("no", { status: 404 }) : new Response(files[n], { headers: { "content-type": "text/plain" } });
    };
    const m = await load("../test/syncForTests.ts");
    m.setupFetch(); m.setupSubtitleLinks(); m.setupSubtitleList();
    const one = (n, lang = "ara", more = {}) => ({ id: n, url: at(n), lang, ...more });
    const menu = () => m.tidy(state).subtitles.map((t) => t.label ?? t.id);
    const settled = async (ms = 700) => { await new Promise((r) => setTimeout(r, ms)); return menu(); };
    const go = (hash) => { location.hash = hash; for (const fn of listeners.hashchange) fn(); asked.length = told.length = 0; };

    // nothing is listed before it's known. Then the good ones are, with their names, the film's own release first
    state.subtitles = [one("none"), one("english", "eng"), one("bluray", "ara", { label: at("bluray") }), one("gone"), one("plain"), one("none2"), one("web"), { id: "own", url: "https://subs5.strem.io/en/1", lang: "eng", label: "official" }];
    assert.deepEqual(menu(), ["official"]);
    assert.deepEqual(await settled(), ["WEB-DL.GRP", "BluRay", "english", "plain", "official"]);
    assert.deepEqual(told, ["player"], "Stremio is told once");
    assert.deepEqual([...asked].sort(), ["bluray", "english", "gone", "none", "none2", "plain", "web"]);
    assert.ok(asked.indexOf("english") === asked.length - 1, `Arabic first: ${asked}`);
    assert.equal(state.subtitles.length, 8, "Stremio's own list stays as it was");
    const before = state.subtitles;
    // the one that's chosen is there already
    asked.length = 0;
    assert.match(await (await window.fetch(at("web"))).text(), /web 30/);
    assert.match(await (await window.fetch(through(at("bluray")))).text(), /bluray 30/);
    assert.deepEqual(asked, []);

    // a phone's menu only has the place they're from
    globalThis.matchMedia = (q) => ({ matches: q.includes("landscape") });
    go("#/player/phone"); state.subtitles = [one("web", "ara", { origin: "SubDL" }), one("plain", "ara", { origin: "SubDL" })];
    assert.deepEqual(m.tidy(state).subtitles.map((t) => t.origin), ["WEB-DL.GRP · SubDL", "SubDL"]);
    delete globalThis.matchMedia;
    go("#/player/x"); state.subtitles = before; assert.equal(menu().length, 5);

    // the next episode: Stremio keeps the old one's list for a while
    state.selected = { ...state.selected, subtitlesPath: { id: "x:1:2" } };
    assert.deepEqual(menu(), []);
    const old = state.subtitles; state.subtitles = [one("plain")];
    assert.deepEqual(menu(), ["plain"]);
    state.subtitles = old; delete state.selected.subtitlesPath;
    assert.equal(menu().length, 5);

    // the next time nothing is asked. Only numbers are kept, since a link can hold a key
    await new Promise((r) => setTimeout(r, 2000));
    go("#/player/y"); state.subtitles = [one("none"), one("web"), one("gone")];
    assert.deepEqual(menu(), ["WEB-DL.GRP"]);
    assert.deepEqual(asked, []);
    const kept = m.sent.filter(([, path]) => String(path).includes("subtitle-links")).map((x) => x.join(" ")).join();
    assert.ok(kept.includes("WEB-DL") && !/KEY|example|https?:/.test(kept), kept);

    // a server in trouble says nothing about a subtitle, and a limit stops the asking
    go("#/player/z"); state.subtitles = [one("trouble"), one("none")];
    menu(); assert.deepEqual(await settled(), ["trouble"]);
    go("#/player/q"); state.subtitles = [one("limit"), ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => one(`new${n}`))];
    menu(); const after = await settled();
    assert.ok(!after.includes("limit") && after.includes("new8") && !asked.includes("new8"), `${after} | ${asked}`);

    // another film while it's still looking: that one gets its turn
    let free; slow = new Promise((r) => { free = r; });
    go("#/player/a"); state.subtitles = [1, 2, 3, 4, 5, 6].map((n) => one(`old${n}`)); menu(); await settled(50);
    go("#/player/b"); files.fresh = real("fresh"); state.subtitles = [one("fresh")]; menu(); await settled(50);
    slow = null; free();
    assert.deepEqual(await settled(), ["fresh"]);
});

// Stremio asks its own server on the device first, which hands out most files as another kind (it refuses old alphabets)
const SERVER = "http://127.0.0.1:11480";
const through = (url) => `${SERVER}/subtitles.vtt?${new URLSearchParams([["from", url]])}`;

test("what comes through Stremio's server is known for what it is", async () => {
    const { origin, isAt } = await load("../test/syncForTests.ts");
    const url = "https://subs.example/KEY/a b.srt?x=1&y=2";
    const same = new URL(url).href;
    assert.equal(origin(through(url)), same);
    assert.equal(origin(`${SERVER}/proxy/${new URLSearchParams([["d", "https://subs.example"]])}/k/a.ass?x=1`), "https://subs.example/k/a.ass?x=1");
    assert.equal(origin(same), same);
    assert.ok(isAt({ url }, through(url)) && !isAt({ url }, through("https://subs.example/other")));
});

test("Stremio is only asked again when it fetched no subtitle at all", async () => {
    const listeners = {}, keys = [];
    Object.assign(globalThis, { location: { href: "https://web.stremio.com/#/player/x", hash: "#/player/x", origin: "https://web.stremio.com" }, addEventListener: (type, fn) => { (listeners[type] ??= []).push(fn); } });
    globalThis.KeyboardEvent = class { constructor(type, o) { Object.assign(this, { type }, o); } };
    globalThis.document = { body: { dispatchEvent: (e) => keys.push(e.type + e.key) } };
    const text = `WEBVTT\n\n${Array.from({ length: 30 }, (_, i) => `00:${String(i).padStart(2, "0")}:10.000 --> 00:${String(i).padStart(2, "0")}:12.000\nx ${i + 1}\n`).join("\n")}`;
    window.core = { getState: async (m) => m === "ctx" ? { profile: { settings: { subtitlesLanguage: "ara" } } } : { subtitles: [], selected: { stream: { subtitles: [{ id: "1", url: "https://subs.example/1", lang: "ara" }] } } } };
    window.fetch = async () => new Response(text, { headers: { "content-type": "text/vtt" } });
    const waits = [], real = globalThis.setTimeout;
    const m = await load("../test/syncForTests.ts");
    m.setupFetch(); m.setupSubtitleLinks(); m.setupSubtitleList(); m.setupSubtitleSync();
    globalThis.setTimeout = (fn, ms, ...a) => ms === 10_000 || ms === 25_000 ? (waits.push(fn), 0) : real(fn, ms, ...a);
    const later = async () => { waits.at(-1)(); await new Promise((r) => real(r, 50)); return keys.splice(0).join(); };
    try {
        // the page chooses before the film is handed to the player: that one is shown, and that key would turn it off
        await window.fetch(through("https://subs.example/1")); m.filmLoads();
        assert.equal(await later(), "");
        m.filmLoads();
        assert.equal(await later(), "");
        // and the app puts it in time
        m.event("mpv", { type: "prop", name: "duration", value: "3600" });
        await new Promise((r) => real(r, 20));
        const sync = m.sent.filter(([name]) => name === "subtitles.sync");
        assert.equal(sync.length, 1); assert.equal(sync[0][1].length, 30);
        for (const fn of listeners.hashchange) fn();
        m.filmLoads(); await window.fetch("https://other.example/1");
        assert.equal(await later(), "keydownc,keyupc");
    } finally { globalThis.setTimeout = real; }
});
