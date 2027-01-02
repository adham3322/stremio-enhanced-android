// Arabic subtitles that are out of time, and the speech filter, in the real app on an emulator. The sound is from Detour (1945), a
// film in the public domain: the test knows when its lines are said (detour-lines.json), and hands out subtitles that are off.
// usage: node subtitles.mjs test.apk results   (needs adb, ffmpeg, curl and a test build: -PpageDebugging)
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, writeFileSync, readFileSync, existsSync, statSync, openSync, readSync, closeSync } from "node:fs";
import { createServer } from "node:http";
import { deflateSync } from "node:zlib";

const [apk, out] = process.argv.slice(2);
const APP = "io.github.adham3322.stremioupscaler.test";
mkdirSync(out, { recursive: true });
const adb = (...a) => execFileSync("adb", a, { maxBuffer: 1 << 28, timeout: 90000 });
const text = (...a) => adb(...a).toString();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const problems = [];
const began = Date.now();
const note = (what) => console.log(`[${Math.round((Date.now() - began) / 1000)} s] ${what}`);
const check = (ok, what) => { note(`${ok ? "ok  " : "FAIL"} ${what}`); if (!ok) problems.push(what); };
const within = (promise, ms, what) => Promise.race([promise, sleep(ms).then(() => { throw new Error(`took too long: ${what}`); })]);

// --- a film with that sound, in the two usual containers, and with other numbers of channels
const LENGTH = 560;
execFileSync("curl", ["-sSfL", "--retry", "4", "--retry-all-errors", "-r", "0-7200000", "-o", `${out}/detour.mp3`, "https://archive.org/download/Detour/Detour.mp3"]);
const film = (name, ...sound) => execFileSync("ffmpeg", ["-v", "error", "-y", "-t", String(LENGTH), "-f", "lavfi", "-i", "testsrc2=s=640x360:r=24", "-i", `${out}/detour.mp3`,
    "-t", String(LENGTH), "-map", "0:v", "-map", "1:a", "-c:v", "libx264", "-preset", "veryfast", "-crf", "30", "-g", "48", "-c:a", "aac", "-b:a", "128k", ...sound, "-movflags", "+faststart", `${out}/${name}`]);
film("film.mp4", "-ac", "2");
film("film.mkv", "-ac", "2");
film("around.mkv", "-filter:a", "aformat=channel_layouts=stereo,pan=5.1|c0=0.3*c0|c1=0.3*c1|c2=0.7*c0+0.7*c1|c3=0.1*c0|c4=0.2*c0|c5=0.2*c1");
film("mono.mkv", "-ac", "1");

// --- its subtitles: line N says "سطر N", in today's alphabet, which Stremio's server on the device hands out as another kind, and in
// Windows' old Arabic one, as many files still are, which it refuses: then Stremio gets the file itself
const lines = JSON.parse(readFileSync(new URL("detour-lines.json", import.meta.url))).lines;
const clock = (t) => { const ms = Math.max(0, Math.round(t * 1000)); return `${[ms / 3600000, ms / 60000 % 60, ms / 1000 % 60].map((n) => String(Math.floor(n)).padStart(2, "0")).join(":")},${String(ms % 1000).padStart(3, "0")}`; };
const WORD = Buffer.from([0xd3, 0xd8, 0xd1]);   // سطر
const file = (speed, shift, word = WORD) => Buffer.concat(lines.flatMap(([a, b], i) => [Buffer.from(`${i + 1}\r\n${clock((a - shift) / speed)} --> ${clock((b - shift) / speed)}\r\n`), word, Buffer.from(` ${i + 1}\r\n\r\n`)]));
const SUBTITLES = { "late.srt": file(1, 7.3, Buffer.from("سطر")), "pal.srt": file(25 / 23.976, 0), "right.srt": file(1, 0), "english.srt": file(1, 0, Buffer.from("line")),
    "message.srt": Buffer.from("1\r\n00:00:00,000 --> 02:30:00,000\r\nNo subtitles available\r\n") };
// as an addon names them: the release is in the first line
SUBTITLES["named.srt"] = Buffer.concat([Buffer.from("0\r\n00:00:00,000 --> 00:00:01,000\r\n• SubDL Subtitles v1.2.3 •\r\nDetour.1945.WEB-DL.x264\r\nSomeone\r\n\r\n"), file(1, 0, Buffer.from("سطر"))]);
SUBTITLES["empty.srt"] = Buffer.from("");
const ADDON = { id: "test.subtitles", version: "1.0.0", name: "Test subtitles", description: "", resources: ["subtitles"], types: ["movie"], idPrefixes: ["x-"], catalogs: [] };
const LISTS = { "x-some": [["message.srt", "ara"], ["broken.srt", "ara"], ["empty.srt", "ara"], ["named.srt", "ara"], ["message.srt?2", "ara"]], "x-none": [["message.srt?3", "ara"], ["broken.srt?3", "ara"], ["english.srt", "eng"]] };
const asked = [];
createServer((q, r) => {
    const json = (body) => { r.writeHead(200, { "content-type": "application/json", "access-control-allow-origin": "*" }); r.end(JSON.stringify(body)); };
    if (q.url === "/manifest.json") return json(ADDON);
    const title = /^\/subtitles\/movie\/(x-\w+)/.exec(q.url)?.[1];
    if (title) return json({ subtitles: (LISTS[title] ?? []).map(([file, lang]) => ({ id: file, url: `${HERE}/${file}`, lang })) });
    const name = q.url.slice(1).split("?")[0];
    if (SUBTITLES[name]) { asked.push(name); r.writeHead(200, { "content-type": "application/x-subrip", "access-control-allow-origin": "*" }); return r.end(SUBTITLES[name]); }
    if (name.endsWith(".srt")) { asked.push(name); r.writeHead(404, { "access-control-allow-origin": "*" }); return r.end("not here"); }
    if (!existsSync(`${out}/${name}`)) { r.writeHead(404, { "access-control-allow-origin": "*" }); return r.end("not here"); }
    const path = `${out}/${name}`, size = statSync(path).size, m = /bytes=(\d+)-(\d*)/.exec(q.headers.range ?? "");
    const from = m ? +m[1] : 0, to = m?.[2] ? +m[2] : size - 1, body = Buffer.alloc(to - from + 1), f = openSync(path, "r");
    readSync(f, body, 0, body.length, from); closeSync(f);
    r.writeHead(m ? 206 : 200, { "content-type": name.endsWith("mp4") ? "video/mp4" : "video/x-matroska", "accept-ranges": "bytes", "content-length": body.length, ...(m && { "content-range": `bytes ${from}-${to}/${size}` }) });
    r.end(body);
}).on("clientError", () => {}).listen(8099);
adb("reverse", "tcp:8099", "tcp:8099");
const HERE = "http://127.0.0.1:8099";

adb("install", "-r", apk);
adb("logcat", "-c");
const log = spawn("adb", ["logcat", "-v", "time", "-s", "StremioEnhanced", "AndroidRuntime:E"]);
let said = "";
log.stdout.on("data", (d) => { said += d; });
text("shell", "settings", "put", "global", "hide_error_dialogs", "1");
text("shell", "settings", "put", "secure", "immersive_mode_confirmations", "confirmed");
try { text("shell", "pm", "disable-user", "--user", "0", "com.google.android.apps.nexuslauncher"); } catch { /* another home screen */ }
await sleep(8000);
text("shell", "settings", "put", "system", "accelerometer_rotation", "0");
text("shell", "settings", "put", "system", "user_rotation", "1");
text("shell", "monkey", "--ignore-crashes", "--ignore-timeouts", "-p", APP, "-c", "android.intent.category.LAUNCHER", "1");

async function page() {
    for (let i = 0; i < 90; i++) {
        await sleep(2000);
        try {
            const socket = /@(webview_devtools_remote_\d+)/.exec(text("shell", "cat", "/proc/net/unix"))?.[1];
            if (!socket) continue;
            adb("forward", "tcp:9333", `localabstract:${socket}`);
            const tab = (await (await fetch("http://127.0.0.1:9333/json")).json()).find((t) => t.url.startsWith("https://web.stremio.com"));
            if (!tab) continue;
            const ws = new WebSocket(tab.webSocketDebuggerUrl);
            await within(new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; }), 10000, "connecting");
            let id = 0; const waiting = new Map();
            ws.onmessage = (e) => { const m = JSON.parse(e.data); waiting.get(m.id)?.(m.result?.result?.value); waiting.delete(m.id); };
            const run = (expression) => within(new Promise((ok) => { waiting.set(++id, ok); ws.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression, returnByValue: true, awaitPromise: true } })); }), 30000, expression.slice(0, 80));
            if (await run("!!window.__enhancedTests && !!document.getElementById('app')?.children.length")) return run;
            ws.close();
        } catch { /* not yet */ }
    }
    throw new Error("Stremio's page didn't come up");
}
const shot = (name) => writeFileSync(`${out}/${name}.png`, adb("exec-out", "screencap", "-p"));
let failed = null;
function finish() {
    writeFileSync(`${out}/log.txt`, said);
    console.log("---- the app's log\n" + said.slice(-9000));
    if (failed) console.log(failed);
    if (problems.length) console.log(`${problems.length} problems`);
    log.kill();
    process.exit(failed || problems.length ? 1 : 0);
}
setTimeout(() => { failed = new Error("the whole test took too long"); try { shot("stuck"); } catch { /* then without */ } finish(); }, 1380000);

try {
    await page();
    await sleep(40000);   // a new emulator still starts the app's screen again
    const run = await page();
    await sleep(3000);
    const tell = (method, ...args) => run(`__enhancedTests.postMessage(${JSON.stringify(JSON.stringify({ id: 900000, m: method, a: args }))}), 1`);
    const settings = async () => JSON.parse(await run("core.getState('ctx').then((c) => JSON.stringify([c.profile.settings.subtitlesLanguage, c.profile.settings.secondarySubtitlesLanguage]))"));
    check(JSON.stringify(await settings()) === '["ara","eng"]', `subtitles start in Arabic, then English: ${await settings()}`);

    const shownNow = () => run("(document.querySelector('[class*=\"player-container\"]')?.innerText.match(/(?:سطر|line) \\d+/) ?? [''])[0]");
    const open = async (name, ...subtitles) => {
        const stream = encodeURIComponent(deflateSync(JSON.stringify({ url: `${HERE}/${name}`, subtitles: subtitles.map(([file, lang]) => ({ id: file, url: `${HERE}/${file}`, lang })) })).toString("base64"));
        await run(`location.hash=${JSON.stringify(`#/player/${stream}`)}, 1`);
    };
    // what the screen shows in the middle of some lines
    const once = (from) => (said.slice(from).match(/subtitles: at (\d+) s/g) ?? []);
    const inTime = async (which) => {
        await tell("mpv.set", "pause", "yes");
        const seen = [];
        for (const n of which) {
            await tell("mpv.set", "time-pos", String((lines[n - 1][0] + lines[n - 1][1]) / 2));
            await sleep(3500);
            seen.push(await shownNow());
        }
        await tell("mpv.set", "pause", "no");
        return { right: seen.filter((s, i) => s.endsWith(` ${which[i]}`)).length, seen };
    };
    const until = async (what, from, ms) => { const end = Date.now() + ms; while (Date.now() < end && !what.test(said.slice(from))) await sleep(500); return said.slice(from); };
    const status = async () => {
        if (!await run("!!document.querySelector('.enhanced-upscaler-menu-layer')")) {
            await run("document.querySelector('[class*=\"player-container\"]')?.dispatchEvent(new MouseEvent('mousemove',{bubbles:true})), 1");
            await run("document.getElementById('enhanced-upscaler')?.click(), 1");
            await sleep(2500);
        }
        return await run("document.querySelector('.enhanced-upscaler-menu-layer p')?.innerText ?? ''");
    };
    const closePanel = () => run("document.querySelector('.enhanced-dismiss-button')?.click(), 1");
    const long = lines.map(([a, b], i) => [i + 1, b - a, a]).filter(([, d, a]) => d > 1.8 && a > 90 && a < 400).map(([n]) => n);
    const some = [1, 3, 5, 7, 9].map((k) => long[Math.floor(long.length * k / 10)]);

    // Stremio shows the Arabic one by itself, every time
    const chosen = [];
    for (let n = 0; n < 6; n++) {
        if (n === 2) await tell("mpv.upscaler", "off");   // much to draw at first, as on a slow device
        asked.length = 0;
        await open("film.mp4", ["english.srt", "eng"], ["late.srt", "ara"]);
        for (let i = 0; i < 45 && !asked.length; i++) await sleep(1000);
        await sleep(2500);
        chosen.push(asked.join("+") || "none");
        if (!asked.length) {
            note(`no subtitle: ${await run("core.getState('player').then((p) => JSON.stringify([p?.streamState, p?.subtitles?.length, p?.selected?.stream?.subtitles?.map((s) => s.lang), location.hash.length]))")}`);
            note(`the page: ${await run("document.querySelector('[class*=\"player-container\"]')?.innerText.slice(0, 200)")}`);
            shot(`no-subtitle-${n}`);
        }
        await run("history.back(), 1"); await sleep(2500);
    }
    check(chosen.every((c) => /^late\.srt/.test(c)), `the Arabic one is chosen each time: ${chosen}`);

    for (const [name, file, speed, shift] of [["film.mp4", "late.srt", 1, 7.3], ["film.mkv", "pal.srt", 25 / 23.976, 0]]) {
        const from = said.length;
        await open(name, ["english.srt", "eng"], [file, "ara"]);
        for (let i = 0; i < 40 && !/playing /.test(said.slice(from)); i++) await sleep(1000);
        note(`${name} with ${file}`);
        const heard = await until(/subtitles: at \d+ s, after \d+ s: Timing[^]*Lined|subtitles: at \d+ s, after \d+ s: Timing/, from, 240000);
        const found = /after (\d+) s: Timing\(speed=([\d.]+), shift=(-?[\d.]+)/.exec(heard);
        check(!!found && Math.abs(found[2] - speed) < 0.002 && Math.abs(found[3] - shift) < 0.6, `${file}: wanted speed ${speed.toFixed(4)} and ${shift} s, found ${found?.slice(1).join(", ") ?? "nothing"}`);
        await sleep(5000);
        shot(`lined-up-${file}`);
        check(/Subtitles: lined up, /.test(await status()), `the panel says so: ${(await status()).replace(/\n/g, " | ")}`);
        shot(`panel-${file}`);
        await closePanel();
        // it has looked, and now it's quiet: the next look is minutes away
        await sleep(20000);
        const looks = once(from), same = looks.filter((l, i) => looks.indexOf(l) !== i);
        check(same.length === 0, `no place is listened to twice: ${looks.map((l) => l.slice(14))}`);
        const after = await inTime(some);
        check(after.right >= 4, `lines ${some} at their own time: ${after.seen}`);
        shot(`line-${file}`);
    }
    // the same film again: known from before, so at once
    await run("history.back(), 1"); await sleep(3000);
    let from = said.length;
    await open("film.mkv", ["pal.srt", "ara"]);
    await until(/subtitles: [\d.]+%? |back to how/, from, 60000);
    const quick = /subtitles: (?!at )[^\n]*/.exec(said.slice(from))?.[0] ?? "";
    check(/4% slower/.test(quick) && !/after \d+ s/.test(said.slice(from)), `the second time it's there before listening: ${quick}`);
    await sleep(6000);
    const known = await inTime(some);
    check(known.right >= 4, `and the lines are at their own time: ${known.seen}`);
    // and a file that was right is left alone
    await run("history.back(), 1"); await sleep(3000);
    from = said.length;
    await open("film.mp4", ["right.srt", "ara"]);
    const fine = await until(/after \d+ s: Timing/, from, 240000);
    await sleep(3000);
    check(/Subtitles: in time with the film/.test(await status()), `a file that's right stays as it is: ${/Timing[^\n]*/.exec(fine)?.[0]} | ${(await status()).split("\n").pop()}`);
    await closePanel();

    // --- links that hold no subtitle: a message, and one that isn't there. First whether the good one comes every time
    const instead = [];
    for (let n = 0; n < 5; n++) {
        await run("history.back(), 1"); await sleep(2500);
        asked.length = 0;
        await open("film.mkv", ["english.srt", "eng"], ["message.srt", "ara"], ["broken.srt", "ara"], ["right.srt", "ara"]);
        const middle = String((lines[some[1] - 1][0] + lines[some[1] - 1][1]) / 2);
        let sees = "";
        for (let i = 0; i < 14 && !/سطر/.test(sees); i++) { await sleep(3000); await tell("mpv.set", "pause", "yes"); await tell("mpv.set", "time-pos", middle); await sleep(300); sees = await shownNow(); }
        await tell("mpv.set", "pause", "no");
        instead.push(sees ? "shown" : `not shown, asked for ${asked}`);
    }
    check(instead.every((i) => i === "shown"), `the one that works is shown each time: ${instead}`);
    for (const [links, word] of [[["message.srt", "broken.srt", "right.srt"], "سطر"], [["broken.srt", "message.srt"], "line"]]) {
        await run("history.back(), 1"); await sleep(3000);
        from = said.length; asked.length = 0;
        await open("film.mkv", ["english.srt", "eng"], ...links.map((l) => [l, "ara"]));
        await until(/subtitles: a link without/, from, 60000);
        await sleep(3000);
        shot(`instead-of-${links[0]}`);
        await sleep(25000);
        const now = await inTime(some);
        check(!asked[0].startsWith("right") && now.right >= 4 && now.seen.filter((s) => s.startsWith(word)).length >= 4, `${links} gives ${now.seen}; asked for ${asked}; ${/a link without[^\n]*/.exec(said.slice(from))?.[0]}`);
    }

    // --- what an addon lists: the links without a subtitle aren't in Stremio's menu at all
    await run(`core.dispatch({ action: "Ctx", args: { action: "InstallAddon", args: { transportUrl: "${HERE}/manifest.json", manifest: ${JSON.stringify(ADDON)}, flags: { official: false, protected: false } } } }), 1`);
    await sleep(3000);
    for (const [title, names, word] of [["x-some", ["WEB-DL.x264 · Test subtitles"], "سطر"], ["x-none", ["Test subtitles"], "line"]]) {
        await run("history.back(), 1"); await sleep(3000);
        from = said.length; asked.length = 0;
        const stream = encodeURIComponent(deflateSync(JSON.stringify({ url: `${HERE}/film.mkv` })).toString("base64")), nowhere = encodeURIComponent(`${HERE}/manifest.json`);
        await run(`location.hash=${JSON.stringify(`#/player/${stream}/${nowhere}/${nowhere}/movie/${title}/${title}`)}, 1`);
        const end = Date.now() + 60000;
        let toast = "";
        while (Date.now() < end && !/aren't listed/.test(said.slice(from))) await sleep(300);
        for (let i = 0; i < 12 && !toast; i++) { toast = await run("(document.body.innerText.match(/The addons list [^\\n]*/) ?? [''])[0]"); await sleep(400); }
        await sleep(6000);
        await run("document.querySelector('[class*=\"player-container\"]')?.dispatchEvent(new MouseEvent('mousemove',{bubbles:true})), 1");
        await run(`for (const type of ["keydown", "keyup"]) document.body.dispatchEvent(new KeyboardEvent(type, { key: "s", code: "KeyS", bubbles: true, cancelable: true })); 1`);
        await sleep(2500);
        const menu = JSON.parse(await run("JSON.stringify([...document.querySelectorAll('[class*=\"variant-source\"]')].map((e) => e.innerText.trim()))"));
        const languages = JSON.parse(await run("JSON.stringify([...document.querySelectorAll('[class*=\"language-label\"]')].map((e) => e.innerText.trim()))"));
        shot(`menu-${title}`);
        await run(`for (const type of ["keydown", "keyup"]) document.body.dispatchEvent(new KeyboardEvent(type, { key: "s", code: "KeyS", bubbles: true, cancelable: true })); 1`);
        check(JSON.stringify(menu) === JSON.stringify(names), `${title}: the menu has ${JSON.stringify(menu)}, in ${languages}; asked for ${asked}; ${/subtitles: \d+ of[^\n]*/.exec(said.slice(from))?.[0]}`);
        check(!!toast === (title === "x-none"), `${title}: ${toast || "nothing to say"}`);
        const own = await inTime(some);
        check(own.right >= 4 && own.seen.filter((s) => s.startsWith(word)).length >= 4, `${title}: the one that's left is shown: ${own.seen}`);
    }

    // --- clear speech, on each kind of sound
    await tell("mpv.set", "pause", "no");
    for (const [name, channels] of [["film.mp4", 2], ["around.mkv", 6], ["mono.mkv", 1]]) {
        await run("history.back(), 1"); await sleep(2500);
        from = said.length;
        await open(name, ["right.srt", "ara"]);
        for (let i = 0; i < 40 && !/playing /.test(said.slice(from)); i++) await sleep(1000);
        await status();
        for (const level of [1, 2, 3, 0]) {
            const at = said.length;
            await run(`document.querySelector('[data-choice="speech:${level}"]').click(), 1`);
            await sleep(4000);
            let says = "";
            for (let i = 0; i < 12; i++) { says = await status(); if (level ? says.includes(`Clear speech: ${["", "Low", "Medium", "High"][level]}`) : !/Clear speech/.test(says)) break; await sleep(1000); }
            const ok = level ? new RegExp(`Clear speech: ${["", "Low", "Medium", "High"][level]}${channels === 6 ? ", from the surround" : "$"}`, "m").test(says) : !/Clear speech/.test(says);
            check(ok && !/refused|lavfi|af:|filter/i.test(said.slice(at).replace(/clear speech \w+ for \d channels/g, "")), `${channels} channels, level ${level}: ${/Clear speech[^\n]*/.exec(says)?.[0] ?? "off"}`);
            if (level === 2 && channels === 6) shot("panel-speech");
        }
        // the film still runs
        const time = () => run("core.getState('player').then((p) => p.libraryItem?.state?.timeOffset ?? -1)");
        void time;
        await run(`document.querySelector('[data-choice="speech:2"]').click(), 1`);
        const a = await run("[...document.querySelectorAll('[class*=\"seek-bar\"] [class*=\"label\"]')].map((e) => e.innerText).join(' ')"); await sleep(6000);
        const b = await run("[...document.querySelectorAll('[class*=\"seek-bar\"] [class*=\"label\"]')].map((e) => e.innerText).join(' ')");
        check(a !== b, `${channels} channels: the film runs on with it: ${a} to ${b}`);
        await run(`document.querySelector('[data-choice="speech:0"]').click(), 1`);
        await closePanel();
    }
    check(!/FATAL EXCEPTION[^]{0,200}Process: io\.github\.adham3322/.test(said), "no crash");
} catch (e) { failed = e; try { shot("failed"); } catch { /* then without */ } }
finish();
