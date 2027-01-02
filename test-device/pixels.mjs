// What reaches the screen: one frame of a real film in several sizes, with and without the upscaler, as pictures of the screen itself.
// usage: node pixels.mjs test.apk results   (TV=1: the apps see 1080p on a 4K screen, as on TV boxes. ONLY=720: just that film)
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, writeFileSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";

const [apk, out] = process.argv.slice(2);
const APP = "io.github.adham3322.stremioupscaler.test";
mkdirSync(out, { recursive: true });
const adb = (...a) => execFileSync("adb", a, { maxBuffer: 1 << 29, timeout: 120000 });
const text = (...a) => adb(...a).toString();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ff = (...a) => execFileSync("ffmpeg", ["-v", "error", "-y", ...a], { timeout: 240000 });
setTimeout(() => { console.log("too long"); process.exit(1); }, 1320000);

// Big Buck Bunny, (c) Blender Foundation, CC-BY 3.0
const AT = process.env.AT ?? "95";
let master = "";
for (const url of ["https://download.blender.org/demo/movies/BBB/bbb_sunflower_2160p_30fps_normal.mp4", "http://distribution.bbb3d.renderfarming.net/video/mp4/bbb_sunflower_2160p_30fps_normal.mp4",
    "https://test-videos.co.uk/vids/bigbuckbunny/mp4/h264/1080/Big_Buck_Bunny_1080_10s_30MB.mp4"]) {
    try { ff("-ss", url.includes("10s") ? "2" : AT, "-t", "4", "-i", url, "-an", "-c:v", "libx264", "-crf", "8", "-preset", "ultrafast", "-pix_fmt", "yuv420p", `${out}/master.mp4`); master = url; break; } catch (e) { console.log("no:", url, String(e.stderr ?? e.message).slice(0, 200)); }
}
console.log("film:", master);
ff("-ss", "2", "-i", `${out}/master.mp4`, "-frames:v", "1", "-vf", "scale=in_color_matrix=bt709", `${out}/original.png`);
const FILMS = { 480: [854, "1200k"], 720: [1280, "2500k"], 1080: [1920, "6000k"] };
for (const [lines, [width, rate]] of Object.entries(FILMS)) ff("-i", `${out}/master.mp4`, "-vf", `scale=${width}:${lines}:flags=lanczos`, "-c:v", "libx264", "-profile:v", "high", "-b:v", rate, "-g", "30", "-pix_fmt", "yuv420p", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-movflags", "+faststart", `${out}/film-${lines}.mp4`);
createServer((q, r) => {
    const file = `${out}/${q.url.slice(1)}`, size = statSync(file).size, m = /bytes=(\d+)-(\d*)/.exec(q.headers.range ?? "");
    const from = m ? +m[1] : 0, to = m?.[2] ? +m[2] : size - 1;
    r.writeHead(m ? 206 : 200, { "content-type": "video/mp4", "accept-ranges": "bytes", "content-length": to - from + 1, ...(m && { "content-range": `bytes ${from}-${to}/${size}` }) });
    r.end(readFileSync(file).subarray(from, to + 1));
}).listen(8099);

adb("install", "-r", apk);
const log = spawn("adb", ["logcat", "-v", "time", "-s", "StremioEnhanced", "AndroidRuntime:E"]);
let said = "";
log.stdout.on("data", (d) => { said += d; });
text("shell", "settings", "put", "global", "hide_error_dialogs", "1");
text("shell", "settings", "put", "secure", "immersive_mode_confirmations", "confirmed");
try { text("shell", "pm", "disable-user", "--user", "0", "com.google.android.apps.nexuslauncher"); } catch { /* another home screen */ }   // too slow here, and says so over the picture
await sleep(8000);   // the emulator's own bars start again after that
if (process.env.TV) { text("shell", "wm", "size", "1920x1080"); text("shell", "wm", "density", "320"); }
console.log(text("shell", "wm", "size"), text("shell", "dumpsys", "display").split("\n").filter((l) => /mBaseDisplayInfo|mOverrideDisplayInfo/.test(l)).map((l) => l.slice(0, 260)).join("\n"));
text("shell", "monkey", "--ignore-crashes", "--ignore-timeouts", "-p", APP, "-c", "android.intent.category.LAUNCHER", "1");
await sleep(70000);
text("shell", "monkey", "--ignore-crashes", "--ignore-timeouts", "-p", APP, "-c", "android.intent.category.LAUNCHER", "1");
await sleep(10000);
const socket = /@(webview_devtools_remote_\d+)/.exec(text("shell", "cat", "/proc/net/unix"))[1];
adb("forward", "tcp:9333", `localabstract:${socket}`);
const tab = (await (await fetch("http://127.0.0.1:9333/json")).json()).find((t) => t.url.startsWith("https://web.stremio.com"));
const ws = new WebSocket(tab.webSocketDebuggerUrl);
await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
let id = 0; const waiting = new Map();
ws.onmessage = (e) => { const m = JSON.parse(e.data); waiting.get(m.id)?.(m.result?.result?.value); waiting.delete(m.id); };
const run = (expression) => new Promise((ok) => { waiting.set(++id, ok); ws.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression, returnByValue: true, awaitPromise: true } })); setTimeout(() => ok(undefined), 30000); });
const tell = (method, ...args) => run(`__enhancedTests.postMessage(${JSON.stringify(JSON.stringify({ id: 900000, m: method, a: args }))}), 1`);
await run("document.documentElement.style.cssText='background:transparent!important';document.body.style.cssText='visibility:hidden;background:transparent!important',1");
await tell("player.route", { inPlayer: true, landscape: true, pip: false, background: false });
await tell("player.fullscreen", true);
await sleep(3000);
for (const lines of Object.keys(FILMS).filter((l) => !process.env.ONLY || l === process.env.ONLY)) for (const [level, target, half, sharp] of [["off", 0, 0, 0], ["off", 0, 0, 60], ["off", 0, 1, 60], ["small", 0, 0, 0], ["small", 0, 0, 60], ["small", 0, 1, 60]]) {
    const name = `${lines}-${level}-${target}${half ? "-half" : ""}${sharp ? `-sharp${sharp}` : ""}`, at = said.length;
    await tell("mpv.upscaler", level, target, true, !!half, sharp);
    await tell("mpv.command", ["loadfile", `http://10.0.2.2:8099/film-${lines}.mp4`, "replace"]);
    for (let i = 0; i < 40 && !/playing /.test(said.slice(at)); i++) await sleep(500);
    await tell("mpv.set", "pause", "yes");
    await tell("mpv.set", "time-pos", "2");
    let last = null, picture = null, same = 0;
    for (let i = 0; i < 14 && same < 2; i++) { await sleep(2500); picture = adb("exec-out", "screencap", "-p"); same = last && picture.equals(last) ? same + 1 : 0; last = picture; }
    writeFileSync(`${out}/${name}.png`, picture);
    console.log(name, same >= 2 ? "still" : "MOVING", said.slice(at).split("\n").filter((l) => /playing |upscaler/.test(l)).map((l) => l.slice(40)).join(" / "));
    await tell("mpv.set", "pause", "no");
}
writeFileSync(`${out}/log.txt`, said);
process.exit(0);
