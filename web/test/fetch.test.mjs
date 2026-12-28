import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./bundle.mjs";

globalThis.location = { origin: "https://web.stremio.com" };
const b64 = (s) => Buffer.from(s).toString("base64");

async function setup(pageAnswers) {
    const page = [];
    globalThis.fetch = async (input) => { input.signal?.throwIfAborted(); page.push(input.url ?? String(input)); return pageAnswers(); };
    const m = await load("host/fetch.ts", { answer: (method, [r]) => (method === "http.fetch"
        ? { url: r.url, status: 200, statusText: "OK", headers: [["content-type", "application/json"]], body: b64(JSON.stringify({ method: r.method, body: r.body && Buffer.from(r.body, "base64").toString() })) } : true) });
    m.setupFetch();
    return { page, sent: m.sent };
}
const refuse = () => { throw new TypeError("Failed to fetch"); };

test("a refused read goes through the app, and the site is remembered", async () => {
    const { page, sent } = await setup(refuse);
    assert.equal((await (await fetch("https://api.example/a")).json()).method, "GET");
    await fetch("https://api.example/b");
    assert.equal(page.length, 1);
    assert.equal(sent.length, 2);
});

test("a write to another site is sent once, by the app", async () => {
    const { page, sent } = await setup(refuse);
    const r = await fetch("https://api.example/token", { method: "POST", body: new URLSearchParams({ a: "1" }) });
    assert.equal((await r.json()).body, "a=1");
    assert.equal(page.length, 0);
    assert.equal(sent.length, 1);
    assert.match(new Map(sent[0][1].headers).get("content-type"), /urlencoded/);
});

test("allowed reads, own requests and ones with cookies stay in the page", async () => {
    const { page, sent } = await setup(() => new Response("ok"));
    await fetch("https://api.example/a");
    await fetch("https://web.stremio.com/x", { method: "POST" });
    await fetch("https://api.example/me", { credentials: "include" });
    assert.equal(page.length, 3);
    assert.equal(sent.length, 0);
});

test("a cancelled request says so", async () => {
    await setup(refuse);
    await assert.rejects(fetch("https://api.example/a", { signal: AbortSignal.abort() }), { name: "AbortError" });
});
