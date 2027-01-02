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
// nothing may hang: a step that takes too long fails, and so does the whole test after fourteen minutes
const within = (promise, ms, what) => Promise.race([promise, sleep(ms).then(() => { throw new Error(`took too long: ${what}`); })]);
const check = (ok, what) => { console.log(`${ok ? "ok  " : "FAIL"} ${what}`); if (!ok) problems.push(what); };

// fine lines, small: what an upscaler is for. And one as large as the screen, which should be left alone
const make = (name, source, seconds) => execFileSync("ffmpeg", ["-v", "error", "-y", "-t", String(seconds), "-f", "lavfi", "-i", source, "-f", "lavfi", "-i", `sine=d=${seconds}`,
    "-c:v", "libx264", "-profile:v", "high", "-pix_fmt", "yuv420p", "-crf", "20", "-g", "24", "-shortest", "-c:a", "aac", "-movflags", "+faststart", `${out}/${name}`]);
make("small.mp4", "mandelbrot=s=640x360:r=24:start_scale=0.012:end_scale=0.006:end_pts=2000:inner=black", 60);
make("large.mp4", "testsrc2=s=2560x1440:r=24", 20);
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
text("shell", "settings", "put", "secure", "immersive_mode_confirmations", "confirmed");
try { text("shell", "pm", "disable-user", "--user", "0", "com.google.android.apps.nexuslauncher"); } catch { /* another home screen */ }   // too slow here, and says so over the picture
await sleep(8000);   // the emulator's own bars start again after that
text("shell", "settings", "put", "system", "accelerometer_rotation", "0");
text("shell", "settings", "put", "system", "user_rotation", "1");
text("shell", "monkey", "--ignore-crashes", "--ignore-timeouts", "-p", APP, "-c", "android.intent.category.LAUNCHER", "1");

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
    try {
        const why = text("logcat", "-d", "-b", "events").split("\n").filter((l) => /wm_relaunch|configuration_changed|am_proc_died|am_crash|am_anr/.test(l) && /stremioupscaler|configuration_changed|relaunch/.test(l));
        console.log("---- why the screen started again, if it did\n" + why.slice(-12).join("\n"));
    } catch { /* then without */ }
    writeFileSync(`${out}/log.txt`, said);
    console.log("---- the app's log\n" + said.slice(-12000));
    if (failed) console.log(failed);
    if (problems.length) console.log(`${problems.length} problems`);
    log.kill();
    process.exit(failed || problems.length ? 1 : 0);
}
setTimeout(() => { failed = new Error("the whole test took too long"); try { shot("stuck"); } catch { /* then without */ } finish(); }, 840000);
note("the app is starting");
try {
    await page();
    // a new emulator is still changing settings of its own, and one of them starts the app's screen again: what it was goes into the log
    await sleep(40000);
    const run = await page();
    await sleep(3000);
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

    // plain, also when Stremio dresses up, and nothing pops up over the board
    const look = JSON.parse(await run("core.getState('ctx').then((c) => JSON.stringify([document.documentElement.hasAttribute('data-seasonal'), c.profile.settings.interfaceTheme, c.events?.modal?.content ?? null, c.remoteConfig?.notifications?.length ?? 0]))"));
    check(JSON.stringify(look) === '[false,"blueberry",null,0]', `no seasonal look and no offers: ${JSON.stringify(look)}`);
    // the setting is there
    await run("location.hash='#/settings/enhanced/player', 1");
    await sleep(4000);
    await run("document.getElementById('android-upscaler')?.scrollIntoView({block:'center'}), 1");
    await sleep(1500);
    shot("settings");
    check(await run("!!document.getElementById('android-upscaler') || document.body.innerText.includes('Upscaler')"), "the setting shows");

    // only the film: Stremio's page goes out of the way
    await run("document.documentElement.style.cssText='background:transparent!important';document.body.style.cssText='visibility:hidden;background:transparent!important',1");
    for (const [level, film] of [["off", "small"], ["small", "small"], ["large", "small"], ["large", "large"]]) {
        await tell("mpv.upscaler", level);
        const expected = film === "large" ? "off" : level;
        const lines = await since(() => tell("mpv.command", ["loadfile", `http://10.0.2.2:8099/${film}.mp4`, "replace"]), expected === "off" ? /upscaler off/ : /upscaler \w+: \d+ steps?/);
        await tell("mpv.set", "pause", "yes");
        await tell("mpv.set", "time-pos", "10");
        await sleep(4000);
        shot(`film-${film}-${level}`);
        await tell("mpv.set", "pause", "no");
        check(lines.includes(`upscaler ${expected}`), `${film} video with ${level}: the player chose ${expected}`);
        if (expected !== "off") {
            const steps = Number(/upscaler \w+: (\d+) steps?/.exec(lines)?.[1] ?? 0);
            check(steps === (expected === "large" ? 26 : 14), `${film} video with ${level}: ${steps} upscaler steps were drawn`);
            check(/decoder (mediacodec-copy|software)/.test(lines), "the decoder copies its frames");
        }
        check(!/(shader|compil|program|framebuffer|fbo).*(error|fail|invalid)|(error|fail|invalid).*(shader|compil|program|framebuffer|fbo)/i.test(lines), `${film} video with ${level}: no drawing errors`);
    }
    // changed while a film plays
    await tell("mpv.upscaler", "off");
    await tell("mpv.command", ["loadfile", "http://10.0.2.2:8099/small.mp4", "replace"]);
    await sleep(6000);
    for (const level of ["large", "small", "off", "small"]) {
        const lines = await since(() => tell("mpv.upscaler", level), level === "off" ? /$^/ : new RegExp(`upscaler ${level}: |is too slow here`), level === "off" ? 3000 : 60000);
        check(level === "off" || lines.includes(`upscaler ${level}:`) || lines.includes("is too slow here"), `changed to ${level} while playing`);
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
        const said = () => run("document.querySelector('.enhanced-upscaler-menu-layer p')?.innerText ?? ''");
        const pick = async (choice) => { await run(`document.querySelector('[data-choice="${choice}"]').click(), 1`); await sleep(1500); };
        const until = async (what) => { for (let i = 0; i < 40; i++) { const t = await said(); if (what.test(t)) return t; await sleep(1000); } return said(); };
        const flat = (t) => t.replace(/\n/g, " | ");
        await show();
        await run("document.getElementById('enhanced-upscaler').click(), 1");
        const first = await until(/is upscaling: 14/);
        check(await run("[...document.querySelectorAll('.enhanced-upscaler-menu-layer > :is(.enhanced-close, .enhanced-dismiss-button)')].filter((e) => e.getBoundingClientRect().width > 0).length") === 1, "one close button");
        check(/Video 640 × 360, drawn at 1920 × 1080/.test(first), `the panel says what is going on: ${flat(first)}`);
        shot("panel");
        await pick("upscaleTo:2160");
        const capped = await until(/so no more than that is drawn/);
        check(/drawn at 1920 × 1080/.test(capped) && /only shows 1080p, so no more/.test(capped), `4K on a 1080p screen is left alone: ${flat(capped)}`);
        await pick("upscalerExact:true");
        const four = await until(/drawn at 3840/);
        check(/drawn at 3840 × 2160/.test(four) && /won't see a difference/.test(four), `4K is drawn when it has to be: ${flat(four)}`);
        check(/FSRCNNX is upscaling: 14 steps/.test(await until(/is upscaling: 14/)), `the small one: ${flat(await said())}`);
        shot("panel-4k");
        await pick("upscaler:large");
        const large = await until(/FSRCNNX Large is upscaling: 26/);
        check(/FSRCNNX Large is upscaling: 26 steps/.test(large), `the large one in 4K: ${flat(large)}`);
        await sleep(12000);
        check(/FSRCNNX Large is upscaling/.test(await said()), "with the limits off, a slow device keeps what was chosen");
        await pick("upscaler:small");
        await pick("upscaleTo:1440");
        check(/drawn at 2560 × 1440/.test(await until(/drawn at 2560/)), `1440p: ${flat(await said())}`);
        await pick("upscaleTo:0");
        check(/drawn at 1920 × 1080/.test(await until(/drawn at 1920/)), `back to the screen's own size: ${flat(await said())}`);
        await pick("sharpness:60");
        check(/Sharpness: Medium/.test(await until(/Sharpness: /)), `sharpness is drawn: ${flat(await said())}`);
        shot("panel-sharpness");
        await pick("upscaler:off");
        const alone = await until(/^(?![^]*is upscaling)[^]*Sharpness: Medium/);
        check(/Sharpness: Medium/.test(alone) && !/is upscaling/.test(alone), `and without the upscaler: ${flat(alone)}`);
        await pick("upscaler:small");
        check(/is upscaling: 14[^]*Sharpness: Medium/.test(await until(/is upscaling: 14/)), `both again: ${flat(await said())}`);
        await pick("compare:true");
        const names = () => run("[...document.querySelectorAll('.enhanced-compare span')].map((e) => e.innerText).join(' / ')");
        for (let i = 0; i < 30 && await names() !== "Without / FSRCNNX + sharpness"; i++) await sleep(1000);
        check(await names() === "Without / FSRCNNX + sharpness" && !await run("!!document.querySelector('.enhanced-upscaler-menu-layer')"), `the two halves have names: ${await names()}`);
        await sleep(6000);
        shot("compare");
        await show();
        await run("document.getElementById('enhanced-upscaler').click(), 1");
        await until(/drawn at/);
        for (const choice of ["compare:false", "sharpness:0", "upscalerExact:false"]) await pick(choice);
        check(await names() === "", "comparing stops");
        await run("document.querySelector('.enhanced-dismiss-button').click(), 1");
        check(!await run("!!document.querySelector('.enhanced-upscaler-menu-layer')"), "the panel closes");
    }

    // the addon updater, on two addons of our own that were installed as older versions
    await run("history.back(), 1");
    await sleep(3000);
    const BASE = "https://adham3322.github.io/stremio-aflam/";
    const versions = () => run(`core.getState('ctx').then((c) => JSON.stringify(Object.fromEntries(c.profile.addons.filter((a) => a.transportUrl.startsWith('${BASE}')).map((a) => [a.manifest.name, a.manifest.version]))))`);
    await run(`Promise.all(['manifest.json', 'updater/manifest.json'].map(async (f) => {
        const manifest = { ...await (await fetch('${BASE}' + f)).json(), version: '0.9.0' };
        await core.dispatch({ action: 'Ctx', args: { action: 'InstallAddon', args: { manifest, transportUrl: '${BASE}' + f, flags: { official: false, protected: false } } } });
    })).then(() => 1)`);
    await sleep(2500);
    const old = await versions();
    check((old.match(/0\.9\.0/g) ?? []).length === 2, `two older addons are installed: ${old}`);
    await run("location.hash='#/addons', 1");
    for (let i = 0; i < 20 && !await run("!!document.getElementById('enhanced-update-addons')"); i++) await sleep(1000);
    check(await run("!!document.getElementById('enhanced-update-addons')"), "the button is on the Addons page");
    await sleep(3000);
    shot("addons");
    const dialog = () => run("document.querySelector('.enhanced-modal-dialog')?.innerText ?? ''");
    const wait = async (what) => { for (let i = 0; i < 90; i++) { const t = await dialog(); if (what.test(t)) return t; await sleep(1000); } return dialog(); };
    const press = (label) => run(`[...document.querySelectorAll('.enhanced-modal-dialog *')].filter((e) => e.children.length === 0 && e.textContent.trim() === ${JSON.stringify(label)}).pop()?.click(), 1`);
    await run("document.getElementById('enhanced-update-addons').click(), 1");
    const found = await wait(/to update|Nothing to update|went wrong|couldn't/);
    check(/2 addons to update/.test(found) && /0\.9\.0 to 1\.1\.0/.test(found), `it finds both: ${found.replace(/\n+/g, " | ")}`);
    await sleep(6000);
    shot("addons-found");
    await press("Update 2 addons");
    const done = await wait(/^Updated|Nothing was changed|went wrong/);
    await sleep(1000);
    shot("addons-done");
    const now = await versions();
    check(/^Updated 2 addons/.test(done) && !now.includes("0.9.0"), `both are updated: ${now}`);
    await press("Undo");
    await sleep(3000);
    check(await versions() === old, "undo puts them back");
    await run("location.hash='#/settings/enhanced/updates', 1");
    await sleep(4000);
    await run("document.getElementById('android-addon-updates')?.scrollIntoView({block:'center'}), 1");
    await sleep(1500);
    shot("settings-updates");
    check(!/FATAL EXCEPTION[^]{0,200}Process: io\.github\.adham3322/.test(said), "no crash");
} catch (e) { failed = e; }
finish();
