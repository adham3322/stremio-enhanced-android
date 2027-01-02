// What happens when a YouTube title is played inside the app, and why. It only looks: YouTube often refuses computers in data centres.
// usage: node youtube.mjs test.apk results
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";

const [apk, out] = process.argv.slice(2);
const APP = "io.github.adham3322.stremioupscaler.test";
mkdirSync(out, { recursive: true });
const adb = (...a) => execFileSync("adb", a, { maxBuffer: 1 << 28, timeout: 90000 });
const text = (...a) => adb(...a).toString();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
setTimeout(() => { console.log("too long"); process.exit(1); }, 480000);
adb("install", "-r", apk);
text("shell", "settings", "put", "secure", "immersive_mode_confirmations", "confirmed");
try { text("shell", "pm", "disable-user", "--user", "0", "com.google.android.apps.nexuslauncher"); } catch { /* another home screen */ }   // too slow here, and says so over the picture
await sleep(8000);   // the emulator's own bars start again after that
text("shell", "monkey", "--ignore-crashes", "--ignore-timeouts", "-p", APP, "-c", "android.intent.category.LAUNCHER", "1");
await sleep(60000);
// a new emulator goes back to its home screen once it has settled
text("shell", "monkey", "--ignore-crashes", "--ignore-timeouts", "-p", APP, "-c", "android.intent.category.LAUNCHER", "1");
await sleep(15000);
const socket = /@(webview_devtools_remote_\d+)/.exec(text("shell", "cat", "/proc/net/unix"))[1];
adb("forward", "tcp:9333", `localabstract:${socket}`);
const tab = (await (await fetch("http://127.0.0.1:9333/json")).json()).find((t) => t.url.startsWith("https://web.stremio.com"));
const ws = new WebSocket(tab.webSocketDebuggerUrl);
await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
let id = 0; const waiting = new Map(), frames = new Map();
const send = (method, params = {}, sessionId) => new Promise((ok) => { waiting.set(++id, ok); ws.send(JSON.stringify({ id, method, params, sessionId })); setTimeout(() => ok({ late: true }), 20000); });
ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id) { waiting.get(m.id)?.(m.result ?? m.error); waiting.delete(m.id); return; }
    if (m.method === "Target.attachedToTarget") { frames.set(m.params.sessionId, m.params.targetInfo.url); void send("Runtime.enable", {}, m.params.sessionId); }
    if (m.method === "Network.requestWillBeSent" && /youtube\.com\/(embed|youtubei)/.test(m.params.request.url)) console.log("request", m.params.request.url.slice(0, 160), "referer:", m.params.request.headers.Referer);
};
const run = async (expression, session) => (await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, session)).result?.value;
await send("Network.enable");
await send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
for (const [name, video] of [["bunny", "aqz-KE-bpKQ"], ["ours", process.env.VIDEO ?? "hOF5GYLmwyo"]]) {
    await run(`location.hash=${JSON.stringify(`#/player/${encodeURIComponent(deflateSync(JSON.stringify({ ytId: video })).toString("base64"))}`)}, 1`);
    await sleep(25000);
    writeFileSync(`${out}/youtube-${name}.png`, adb("exec-out", "screencap", "-p"));
    console.log(`== ${name}`);
    console.log("player says:", JSON.stringify(await run("document.querySelector('[class*=\"player-container\"]')?.innerText")));
    console.log("frame:", await run("(() => { const f = document.querySelector('iframe'); if (!f) return 'none'; const r = f.getBoundingClientRect(), s = getComputedStyle(f); return JSON.stringify({ src: f.src, allow: f.allow, policy: f.referrerPolicy, size: [r.width, r.height], visibility: s.visibility, display: s.display, opacity: s.opacity }); })()"));
    for (const [session, url] of frames) if (/youtube/.test(url)) console.log("inside:", url.slice(0, 120), JSON.stringify(await run("JSON.stringify({ text: document.body?.innerText?.slice(0, 400), referrer: document.referrer, video: [...document.querySelectorAll('video')].map((v) => [v.readyState, v.paused, v.currentTime, v.videoWidth, v.error?.code]) })", session)));
    // the words YouTube itself puts in its frame: the reason for a refusal
    const all = (t) => [t.frame, ...(t.childFrames ?? []).flatMap(all)];
    for (const f of all((await send("Page.getFrameTree")).frameTree ?? { frame: { url: "" } })) if (/youtube/.test(f.url)) {
        const world = await send("Page.createIsolatedWorld", { frameId: f.id });
        const said = await send("Runtime.evaluate", { contextId: world.executionContextId, returnByValue: true, expression: "JSON.stringify({ text: document.body?.innerText?.slice(0, 500), referrer: document.referrer })" });
        console.log("youtube says:", f.url.slice(0, 50), said.result?.value);
    }
    // the quality: YouTube doesn't play here, so what it would say is said for it, from inside its own frame
    const box = () => run("(() => { const f = document.querySelector('iframe'), r = f.getBoundingClientRect(), p = f.parentElement.getBoundingClientRect(); return JSON.stringify({ size: [f.offsetWidth, f.offsetHeight], shown: [r.x, r.y, r.width, r.height].map(Math.round), box: [p.x, p.y, p.width, p.height].map(Math.round), ratio: devicePixelRatio }); })()");
    const panel = () => run("document.querySelector('.enhanced-upscaler-menu-layer')?.innerText.replace(/\\n+/g, ' | ')");
    console.log("before:", await box());
    await run("document.querySelector('[class*=\"player-container\"]')?.dispatchEvent(new MouseEvent('mousemove',{bubbles:true})), 1");
    await run("document.getElementById('enhanced-upscaler')?.click(), 1");
    await sleep(1500);
    console.log("panel:", await panel());
    await run("document.querySelector('[data-choice=\"youtubeQuality:1080\"]')?.click(), 1");
    await sleep(1000);
    console.log("1080p:", await box());
    for (const f of all((await send("Page.getFrameTree")).frameTree ?? { frame: { url: "" } })) if (/youtube/.test(f.url)) {
        const world = await send("Page.createIsolatedWorld", { frameId: f.id });
        await send("Runtime.evaluate", { contextId: world.executionContextId, expression: "parent.postMessage(JSON.stringify({ event: 'infoDelivery', info: { playbackQuality: 'large', availableQualityLevels: ['hd1080', 'hd720', 'large'] } }), '*')" });
    }
    await sleep(2000);
    console.log("heard:", await panel());
    writeFileSync(`${out}/youtube-${name}-panel.png`, adb("exec-out", "screencap", "-p"));
    await sleep(22000);
    console.log("still less after a while:", await box());
    writeFileSync(`${out}/youtube-${name}-large.png`, adb("exec-out", "screencap", "-p"));
    await run("document.querySelector('[data-choice=\"youtubeQuality:0\"]')?.click(), 1");
    await sleep(1000);
    console.log("auto again:", await box());
    await run("history.back(), 1");
    await sleep(4000);
}
console.log(text("logcat", "-d", "-s", "StremioEnhanced").split("\n").filter((l) => /page:/.test(l)).slice(-15).join("\n").slice(0, 3000));
process.exit(0);
