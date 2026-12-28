import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./bundle.mjs";

const { placeAfter } = await load("rescue.ts");

test("an empty page loads again where it was, then at home, then not at all", () => {
    assert.equal(placeAfter("#/player/abc", 0, 1e6), "#/player/abc");
    assert.equal(placeAfter("#/player/abc", 1e6 - 5000, 1e6), "#/");
    assert.equal(placeAfter("#/", 1e6 - 5000, 1e6), null);
    assert.equal(placeAfter("", 1e6 - 5000, 1e6), null);
    assert.equal(placeAfter("#/player/abc", 1e6 - 60000, 1e6), "#/player/abc");
});
