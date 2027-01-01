// Plays small videos in the real app on an emulator, with each upscaler, and looks at what the player says and shows.
// usage: node play.mjs test.apk results   (needs adb, ffmpeg and a test build: -PpageDebugging)
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, writeFileSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";

const [apk, out] = process.argv.slice(2);
const APP = "io.github.adham3322.stremioupscaler.test";
mkdirSync(out, { recursive: true });
const adb = (...a) => execFileSync("adb", a, { maxBuffer: 1 << 28 });
const text = (...a) => adb(...a).toString();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const problems = [];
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
            if (!tab) continue;
            const ws = new WebSocket(tab.webSocketDebuggerUrl);
            await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
            let id = 0; const waiting = new Map();
            ws.onmessage = (e) => { const m = JSON.parse(e.data); waiting.get(m.id)?.(m.result?.result?.value); waiting.delete(m.id); };
            const run = (expression) => new Promise((ok) => { waiting.set(++id, ok); ws.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression, returnByValue: true, awaitPromise: true } })); });
            if (await run("!!window.__enhancedTests && !!document.getElementById('app')?.children.length")) return run;
            ws.close();
        } catch { /* not up yet */ }
    }
    throw new Error(`Stremio's page didn't come up\n${said.slice(-3000)}`);
}
const shot = (name) => writeFileSync(`${out}/${name}.png`, adb("exec-out", "screencap", "-p"));

let failed = null;
try {
    const run = await page();
    await sleep(8000);
    shot("home");
    const tell = (method, ...args) => run(`__enhancedTests.postMessage(${JSON.stringify(JSON.stringify({ id: 900000, m: method, a: args }))}), 1`);
    const since = async (fn, ms) => { const at = said.length; await fn(); await sleep(ms); return said.slice(at); };

    // the setting is there
    await run("location.hash='#/settings/enhanced/player', 1");
    await sleep(4000);
    shot("settings");
    check(await run("!!document.getElementById('android-upscaler') || document.body.innerText.includes('Upscaler')"), "the setting shows");

    // only the film: Stremio's page goes out of the way
    await run("document.documentElement.style.cssText='background:transparent!important';document.body.style.cssText='visibility:hidden;background:transparent!important',1");
    for (const [level, film] of [["off", "small"], ["light", "small"], ["best", "small"], ["best", "large"]]) {
        await tell("mpv.upscaler", level);
        const lines = await since(() => tell("mpv.command", ["loadfile", `http://10.0.2.2:8099/${film}.mp4`, "replace"]), 14000);
        await tell("mpv.set", "pause", "yes");
        await tell("mpv.set", "time-pos", "10");
        await sleep(4000);
        shot(`film-${film}-${level}`);
        await tell("mpv.set", "pause", "no");
        const expected = film === "large" ? "off" : level;
        check(lines.includes(`upscaler ${expected}`), `${film} video with ${level}: the player chose ${expected}`);
        if (expected !== "off") {
            const steps = Number(/upscaler \w+: (\d+) steps/.exec(lines)?.[1] ?? 0);
            check(expected === "best" ? steps >= 10 : steps >= 1, `${film} video with ${level}: ${steps} upscaler steps were drawn`);
            if (expected === "best") check(/decoder (mediacodec-copy|software)/.test(lines), "the decoder copies its frames for Best");
        }
        check(!/mpv vo\/gpu.*(error|fail|compile)|shader.*(error|fail)/i.test(lines), `${film} video with ${level}: no drawing errors`);
    }
    // changed while a film plays
    await tell("mpv.upscaler", "off");
    await tell("mpv.command", ["loadfile", "http://10.0.2.2:8099/small.mp4", "replace"]);
    await sleep(6000);
    for (const level of ["best", "light", "off", "light"]) {
        const lines = await since(() => tell("mpv.upscaler", level), 8000);
        check(level === "off" || lines.includes(`upscaler ${level}:`) || lines.includes("too slow"), `changed to ${level} while playing`);
    }
    check(!said.includes("FATAL EXCEPTION"), "no crash");
} catch (e) { failed = e; }
writeFileSync(`${out}/log.txt`, said);
console.log("---- the app's log\n" + said.slice(-9000));
if (failed) { console.log(failed); process.exit(1); }
if (problems.length) { console.log(`${problems.length} problems`); process.exit(1); }
process.exit(0);
