// Plays small videos in the real app on an emulator, with each upscaler, and looks at what the player says and shows.
// usage: node play.mjs test.apk results   (needs adb, ffmpeg and a test build: -PpageDebugging)
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, writeFileSync, readFileSync, statSync } from "node:fs";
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
// nothing may hang: a step that takes too long fails, and so does the whole test after ten minutes
const within = (promise, ms, what) => Promise.race([promise, sleep(ms).then(() => { throw new Error(`took too long: ${what}`); })]);
const check = (ok, what) => { console.log(`${ok ? "ok  " : "FAIL"} ${what}`); if (!ok) problems.push(what); };

// fine lines and text, small: what an upscaler is for. And one as large as the screen, which should be left alone
const make = (name, size, seconds) => execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", `testsrc2=s=${size}:r=24:d=${seconds}`, "-f", "lavfi", "-i", `sine=d=${seconds}`,
    "-c:v", "libx264", "-profile:v", "high", "-pix_fmt", "yuv420p", "-crf", "23", "-g", "24", "-c:a", "aac", "-movflags", "+faststart", `${out}/${name}`]);
make("small.mp4", "640x360", 60);
make("large.mp4", "2560x1440", 20);
createServer((q, r) => {
    const file = `${out}/${q.url.slice(1)}`, size = statSync(file).size, m = /bytes=(\d+)-(\d*)/.exec(q.headers.range ?? "");
    const from = m ? +m[1] : 0, to = m?.[2] ? +m[2] : size - 1;
    r.writeHead(m ? 206 : 200, { "content-type": "video/mp4", "accept-ranges": "bytes", "content-length": to - from + 1, ...(m && { "content-range": `bytes ${from}-${to}/${size}` }) });
    r.end(readFileSync(file).subarray(from, to + 1));
}).listen(8099);

adb("install", "-r", apk);
adb("logcat", "-c");
const log = spawn("adb", ["logcat", "-v", "time", "-s", "StremioEnhanced", "AndroidRuntime:E"]);
let said = "";
log.stdout.on("data", (d) => { said += d; });
text("shell", "settings", "put", "global", "hide_error_dialogs", "1");   // the emulator's own launcher is too slow at times
text("shell", "settings", "put", "system", "accelerometer_rotation", "0");
text("shell", "settings", "put", "system", "user_rotation", "1");
text("shell", "monkey", "-p", APP, "-c", "android.intent.category.LAUNCHER", "1");

// the page, through the web view's debugging port
async function page() {
    for (let i = 0; i < 90; i++) {
        await sleep(2000);
        try {
            const socket = /@(webview_devtools_remote_\d+)/.exec(text("shell", "cat", "/proc/net/unix"))?.[1];
            if (!socket) continue;
            adb("forward", "tcp:9333", `localabstract:${socket}`);
            const tab = (await (await fetch("http://127.0.0.1:9333/json")).json()).find((t) => t.url.startsWith("https://web.stremio.com"));
            if (i % 10 === 0) note(`page: ${tab?.url ?? "not there yet"}`);
            if (!tab) continue;
            const ws = new WebSocket(tab.webSocketDebuggerUrl);
            await within(new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; }), 10000, "connecting");
            let id = 0; const waiting = new Map();
            ws.onmessage = (e) => { const m = JSON.parse(e.data); waiting.get(m.id)?.(m.result?.result?.value); waiting.delete(m.id); };
            const run = (expression) => within(new Promise((ok) => { waiting.set(++id, ok); ws.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression, returnByValue: true, awaitPromise: true } })); }), 30000, expression.slice(0, 80));
            if (await run("!!window.__enhancedTests && !!document.getElementById('app')?.children.length")) return run;
            ws.close();
        } catch (e) { if (i % 10 === 0) note(`page: ${e.message}`); }
    }
    throw new Error(`Stremio's page didn't come up\n${said.slice(-3000)}`);
}
const shot = (name) => { note(`picture: ${name}`); writeFileSync(`${out}/${name}.png`, adb("exec-out", "screencap", "-p")); };

let failed = null;
function finish() {
    writeFileSync(`${out}/log.txt`, said);
    console.log("---- the app's log\n" + said.slice(-12000));
    if (failed) console.log(failed);
    if (problems.length) console.log(`${problems.length} problems`);
    log.kill();
    process.exit(failed || problems.length ? 1 : 0);
}
setTimeout(() => { failed = new Error("the whole test took too long"); try { shot("stuck"); } catch { /* then without */ } finish(); }, 600000);
note("the app is starting");
try {
    const run = await page();
    await sleep(8000);
    shot("home");
    const tell = (method, ...args) => run(`__enhancedTests.postMessage(${JSON.stringify(JSON.stringify({ id: 900000, m: method, a: args }))}), 1`);
    // what the app says until it has said [what], or the time is up: the emulator draws without a graphics chip, and can be very slow
    const since = async (fn, what, ms = 60000) => {
        const at = said.length, end = Date.now() + ms;
        await fn();
        while (Date.now() < end && !what.test(said.slice(at))) await sleep(500);
        await sleep(1500);
        return said.slice(at);
    };

    // the setting is there
    await run("location.hash='#/settings/enhanced/player', 1");
    await sleep(4000);
    await run("document.getElementById('android-upscaler')?.scrollIntoView({block:'center'}), 1");
    await sleep(1500);
    shot("settings");
    check(await run("!!document.getElementById('android-upscaler') || document.body.innerText.includes('Upscaler')"), "the setting shows");

    // only the film: Stremio's page goes out of the way
    await run("document.documentElement.style.cssText='background:transparent!important';document.body.style.cssText='visibility:hidden;background:transparent!important',1");
    for (const [level, film] of [["off", "small"], ["light", "small"], ["best", "small"], ["best", "large"]]) {
        await tell("mpv.upscaler", level);
        const expected = film === "large" ? "off" : level;
        const lines = await since(() => tell("mpv.command", ["loadfile", `http://10.0.2.2:8099/${film}.mp4`, "replace"]), expected === "off" ? /upscaler off/ : /upscaler \w+: \d+ steps/);
        await tell("mpv.set", "pause", "yes");
        await tell("mpv.set", "time-pos", "10");
        await sleep(4000);
        shot(`film-${film}-${level}`);
        await tell("mpv.set", "pause", "no");
        check(lines.includes(`upscaler ${expected}`), `${film} video with ${level}: the player chose ${expected}`);
        if (expected !== "off") {
            const steps = Number(/upscaler \w+: (\d+) steps/.exec(lines)?.[1] ?? 0);
            check(expected === "best" ? steps >= 10 : steps >= 1, `${film} video with ${level}: ${steps} upscaler steps were drawn`);
            if (expected === "best") check(/decoder (mediacodec-copy|software)/.test(lines), "the decoder copies its frames for Best");
        }
        check(!/(shader|compil|program|framebuffer|fbo).*(error|fail|invalid)|(error|fail|invalid).*(shader|compil|program|framebuffer|fbo)/i.test(lines), `${film} video with ${level}: no drawing errors`);
    }
    // changed while a film plays
    await tell("mpv.upscaler", "off");
    await tell("mpv.command", ["loadfile", "http://10.0.2.2:8099/small.mp4", "replace"]);
    await sleep(6000);
    for (const level of ["best", "light", "off", "light"]) {
        const lines = await since(() => tell("mpv.upscaler", level), level === "off" ? /$^/ : new RegExp(`upscaler ${level}: |too slow`), level === "off" ? 3000 : 60000);
        check(level === "off" || lines.includes(`upscaler ${level}:`) || lines.includes("too slow"), `changed to ${level} while playing`);
    }

    // the real player, opened the way Stremio does it, for the button
    await tell("mpv.command", ["stop"]);
    await run("document.documentElement.style.cssText='';document.body.style.cssText='',1");
    const stream = encodeURIComponent(deflateSync(JSON.stringify({ url: "http://10.0.2.2:8099/small.mp4" })).toString("base64"));
    await run(`location.hash=${JSON.stringify(`#/player/${stream}`)}, 1`);
    let there = false;
    for (let i = 0; i < 40 && !there; i++) { await sleep(1000); there = await run("!!document.getElementById('enhanced-upscaler')"); }
    check(there, "the button is in the player");
    if (there) {
        const show = () => run("document.querySelector('[class*=\"player-container\"]')?.dispatchEvent(new MouseEvent('mousemove',{bubbles:true})), 1");
        await show(); await sleep(1000);
        shot("player");
        const title = () => run("document.getElementById('enhanced-upscaler').title");
        const before = await title();
        await show();
        await run("document.getElementById('enhanced-upscaler').click(), 1");
        await sleep(700);
        const after = await title();
        shot("player-pressed");
        check(before !== after, `pressing it changes the upscaler: ${before} -> ${after}`);
    }
    check(!said.includes("FATAL EXCEPTION"), "no crash");
} catch (e) { failed = e; }
finish();
