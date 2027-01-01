import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./bundle.mjs";

const { isNewer } = await load("host/values.ts");

test("a later build of the same version is newer, also after nine", () => {
    assert.ok(isNewer("0.3.7-upscaler.5", "0.3.7-upscaler.4"));
    assert.ok(isNewer("0.3.7-upscaler.10", "0.3.7-upscaler.9"));
    assert.ok(isNewer("0.3.8-upscaler.1", "0.3.7-upscaler.9"));
    for (const same of ["0.3.7-upscaler.5", "0.3.7-upscaler.4", "nonsense", "0.3.7-upscaler"]) assert.ok(!isNewer(same, "0.3.7-upscaler.5"));
});
