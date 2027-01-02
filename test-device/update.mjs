// The app updates itself: finds a release, downloads it, hands it to Android, and is the new one afterwards.
// usage: node update.mjs test.apk results   (a test build asks this computer for its releases, see AppUpdate.kt)
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";

const [apk, out] = process.argv.slice(2);
const APP = "io.github.adham3322.stremioupscaler.test", VERSION = "9.9.9-upscaler.1";
mkdirSync(out, { recursive: true });
const adb = (...a) => execFileSync("adb", a, { maxBuffer: 1 << 28, timeout: 120000 });
const text = (...a) => adb(...a).toString();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const problems = [];
const check = (ok, what) => { console.log(`${ok ? "ok  " : "FAIL"} ${what}`); if (!ok) problems.push(what); };
const shot = (name) => writeFileSync(`${out}/update-${name}.png`, adb("exec-out", "screencap", "-p"));

const file = readFileSync(apk), NAME = "stremio-upscaler-x86_64.apk";
let digest = `sha256:${createHash("sha256").update(file).digest("hex")}`;
const release = () => ({ tag_name: `v${VERSION}`, draft: false, prerelease: false, html_url: "https://github.com/adham3322/stremio-enhanced-android/releases", body: "Added:\n\n- A change to read about.\n- Another one.\n",
    assets: [{ name: NAME, digest, browser_download_url: `http://10.0.2.2:8099/download/v${VERSION}/${NAME}` }] });
createServer((q, r) => {
    console.log("asked for", q.url);
    if (q.url === `/releases/tags/v${VERSION}`) r.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(release()));
    else if (q.url === `/download/v${VERSION}/${NAME}`) r.writeHead(200, { "content-length": file.length }).end(file);
    else r.writeHead(404).end();
}).listen(8099);

adb("install", "-r", apk);
const log = spawn("adb", ["logcat", "-v", "time", "-s", "StremioEnhanced", "AndroidRuntime:E", "PackageInstaller"]);
let said = "";
log.stdout.on("data", (d) => { said += d; });
function finish() { writeFileSync(`${out}/log.txt`, said); console.log(said.slice(-5000)); console.log(`${problems.length} problems`); process.exit(problems.length ? 1 : 0); }
setTimeout(() => { problems.push("took too long"); shot("stuck"); finish(); }, 600000);
text("shell", "settings", "put", "secure", "immersive_mode_confirmations", "confirmed");

async function page() {
    text("shell", "monkey", "--ignore-crashes", "--ignore-timeouts", "-p", APP, "-c", "android.intent.category.LAUNCHER", "1");
    for (let i = 0; i < 60; i++) {
        await sleep(2000);
        try {
            const socket = new RegExp(`@(webview_devtools_remote_${text("shell", "pidof", APP).trim().split(" ")[0]})`).exec(text("shell", "cat", "/proc/net/unix"))[1];
            adb("forward", "tcp:9333", `localabstract:${socket}`);
            const tab = (await (await fetch("http://127.0.0.1:9333/json")).json()).find((t) => t.url.startsWith("https://web.stremio.com"));
            const ws = new WebSocket(tab.webSocketDebuggerUrl);
            await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
            let id = 0; const waiting = new Map();
            ws.onmessage = (e) => { const m = JSON.parse(e.data); waiting.get(m.id)?.(m.result?.result?.value); waiting.delete(m.id); };
            const run = (expression) => new Promise((ok) => { waiting.set(++id, ok); ws.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression, returnByValue: true, awaitPromise: true } })); setTimeout(() => ok(undefined), 15000); });
            if (await run("!!window.__enhancedTests && !!document.getElementById('app')?.children.length")) return run;
            ws.close();
        } catch { /* not yet */ }
    }
    throw new Error("Stremio's page didn't come up");
}
// what Android shows, without the app behind it, and a press on it
const screen = () => { try { text("shell", "uiautomator", "dump", "/sdcard/ui.xml"); return text("shell", "cat", "/sdcard/ui.xml").split("<node").filter((n) => !n.includes(`package="${APP}"`)).join("<node"); } catch { return ""; } };
const words = (xml) => [...xml.matchAll(/ text="([^"]+)"/g)].map((m) => m[1]).join(" | ");
async function see(what, tries = 30) {
    for (let i = 0; i < tries; i++) {
        const xml = screen();
        // the emulator's own home screen is slow, and says so over everything
        if (/isn't responding/.test(words(xml))) press(xml, "Close app");
        else if (what.test(words(xml))) return xml;
        await sleep(1500);
    }
    return screen();
}
function press(xml, label) {
    const m = new RegExp(`text="${label}"[^>]*bounds="\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]"`, "i").exec(xml);
    if (!m) return false;
    text("shell", "input", "tap", String((+m[1] + +m[3]) / 2), String((+m[2] + +m[4]) / 2));
    return true;
}
const installed = () => /lastUpdateTime=(.*)/.exec(text("shell", "dumpsys", "package", APP))?.[1].trim();

await page(); await sleep(40000);   // a new emulator starts the app's screen again once it has settled
let run = await page();
const dialog = () => run("[...document.querySelectorAll('.enhanced-modal-dialog')].pop()?.innerText ?? ''");
const wait = async (what) => { for (let i = 0; i < 40; i++) { const t = await dialog(); if (what.test(t ?? "")) return t; await sleep(500); } return dialog(); };
const tap = (label) => run(`[...document.querySelectorAll('button, .enhanced-modal-dialog *, [class*="enhanced"] *')].filter((e) => e.children.length === 0 && e.textContent.trim() === ${JSON.stringify(label)}).pop()?.click(), 1`);
const flat = (t) => String(t).replace(/\n+/g, " | ");
async function offer() {
    // GitHub's list is this one
    await run(`(() => { const real = window.fetch; window.fetch = (u, o) => String(u.url ?? u).includes('/stremio-enhanced-android/releases') ? Promise.resolve(new Response(${JSON.stringify(JSON.stringify([release()]))})) : real(u, o); location.hash = '#/settings/enhanced/updates'; })(), 1`);
    await sleep(4000);
    await tap("Check for updates");
    return wait(/Update available|latest version|Couldn't/);
}
let asked = await offer();
check(/Version 9\.9\.9-upscaler\.1 is out/.test(asked) && /• A change to read about/.test(asked), `it's offered, with what changed: ${flat(asked)}`);
shot("offer");

// a file that isn't what GitHub says it is
const good = digest; digest = `sha256:${"0".repeat(64)}`;
await tap("Update now");
asked = await wait(/Couldn't update/);
check(/The download is damaged/.test(asked), `a wrong file is refused: ${flat(asked)}`);
await tap("OK");
digest = good;

// the first time Android wants to know whether this app may install anything
asked = await offer();
await tap("Update now");
let xml = await see(/allowed to install|unknown apps/i, 60);
console.log("Android says:", words(xml));
shot("first-time");
check(/Settings/i.test(words(xml)), "Android asks for permission the first time");
check(press(xml, "Settings"), "its settings open");
xml = await see(/Allow from this source/i);
shot("allow");
check(press(xml, "Allow from this source"), "and have the switch");
await sleep(3000);
for (let i = 0; i < 6 && /Allow from this source/.test(words(screen())); i++) { text("shell", "input", "keyevent", "KEYCODE_BACK"); await sleep(3000); }
xml = await see(/Do you want to update|Update this app|^Update$|\| Update/i);
console.log("Android says:", words(xml));
shot("ask");
const before = installed();
check(press(xml, "Update"), "Android asks whether to update");
for (let i = 0; i < 40 && installed() === before; i++) await sleep(1500);
check(installed() !== before, `it was installed: ${before} -> ${installed()}`);
run = await page();
check(await run("document.title") !== undefined, "and starts again");
await sleep(3000); shot("after");
check(!/FATAL EXCEPTION[^]{0,200}Process: io\.github\.adham3322/.test(said), "no crash");
finish();
