import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./bundle.mjs";

const { Taps, sideOf } = await load("touch.ts");

test("the picture has two sides and a middle", () => {
    assert.deepEqual([10, 450, 890].map((x) => sideOf(x, 900)), [-1, 0, 1]);
});

test("two quick taps on a side skip, and more keep adding", () => {
    const t = new Taps();
    assert.deepEqual([t.add(1, 0), t.add(1, 200), t.add(1, 800), t.add(1, 1600)], [0, 1, 2, 0]);
});

test("slow taps, the middle and the other side don't", () => {
    const t = new Taps();
    assert.deepEqual([t.add(1, 0), t.add(1, 400), t.add(-1, 500), t.add(0, 600), t.add(0, 700)], [0, 0, 0, 0, 0]);
});
