import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./bundle.mjs";

const { nearest } = await load("tvMoves.ts");
const at = (name, left, top, width = 100, height = 40) => ({ name, getBoundingClientRect: () => ({ left, top, right: left + width, bottom: top + height }) });
const go = (from, all, dir) => nearest(from, all, dir)?.name ?? null;

test("an arrow goes to the closest one that way", () => {
    const a = at("a", 0, 0), b = at("b", 120, 0), c = at("c", 240, 0), all = [c, b, a];
    assert.equal(go(a, all, "right"), "b");
    assert.equal(go(c, all, "left"), "b");
    assert.equal(go(a, all, "left"), null);
    assert.equal(go(a, all, "down"), null);
});

test("straight below wins over closer but off to the side", () => {
    const from = at("from", 200, 0), below = at("below", 200, 120), aside = at("aside", 0, 60);
    assert.equal(go(from, [from, aside, below], "down"), "below");
    assert.equal(go(below, [from, aside, below], "up"), "from");
});
