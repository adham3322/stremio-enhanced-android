import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./bundle.mjs";

const { keepServerAddress } = await load("host/core.ts");
const server = (o) => keepServerAddress({ getState: async (model) => ({ model, selected: { transportUrl: "http://127.0.0.1:11470/" }, baseUrl: null, ...o }) });

test("direct links get an address while the server is off", async () => {
    assert.equal((await server({ settings: { type: "Err" } }).getState("streaming_server")).baseUrl, "http://127.0.0.1:11470/");
    assert.equal((await server({ settings: { type: "Loading" } }).getState("streaming_server")).baseUrl, null);
    assert.equal((await server({ settings: { type: "Err" } }).getState("player")).baseUrl, null);
    assert.equal((await server({ settings: { type: "Ready" }, baseUrl: "http://192.0.2.1:11470/", selected: { transportUrl: "http://192.0.2.1:11470/" } }).getState("streaming_server")).baseUrl, "http://192.0.2.1:11470/");
    // the phone's own server
    assert.equal((await server({ settings: { type: "Ready" }, baseUrl: "http://192.0.2.9:11470/" }).getState("streaming_server")).baseUrl, "http://127.0.0.1:11470/");
});
