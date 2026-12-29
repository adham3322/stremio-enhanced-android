import assert from "node:assert/strict";
import { test } from "node:test";
import { load } from "./bundle.mjs";

const { dragSpeed, landing, push } = await load("rows.ts");
const posters = Array.from({ length: 20 }, (_, i) => i * 120), MAX = 2000;

test("the drag's speed is that of its last moments", () => {
    assert.equal(dragSpeed([[0, 0], [100, 0], [120, 20], [140, 40], [160, 60]], 160), 1);
    assert.equal(dragSpeed([[0, 0]], 10), 0);
});
test("a finger that rested before it let go doesn't throw the row", () => {
    assert.equal(dragSpeed([[0, 0], [50, 100], [100, 200], [120, 200], [200, 200]], 200), 0);
    assert.equal(dragSpeed([[0, 0], [50, 100]], 400), 0);
});
test("a glide ends at a poster, in the direction of the flick", () => {
    for (const v of [0.2, 0.5, 1, 3, 4]) { const to = landing(130, v, posters, MAX); assert.ok(posters.includes(to) && to >= 240, `${v}: ${to}`); }
    for (const v of [-0.2, -0.5, -1]) { const to = landing(1190, v, posters, MAX); assert.ok(posters.includes(to) && to < 1190, `${v}: ${to}`); }
});
test("a slow drag goes to the nearest poster, either way", () => {
    assert.equal(landing(130, 0, posters, MAX), 120);
    assert.equal(landing(200, 0, posters, MAX), 240);
    assert.equal(landing(1990, 0, posters, MAX), MAX);
});
test("it runs into the ends of the row at full speed", () => {
    assert.ok(landing(1900, 3, posters, MAX) > MAX);
    assert.ok(landing(100, -3, posters, MAX) < 0);
});
test("quick flicks in one direction add up", () => {
    assert.ok(push(1, 2, 150) > push(1, 0, 150));
    assert.equal(push(1, 2, 400), push(1, 0, 400));
    assert.equal(push(-1, 2, 150), push(-1, 0, 150));
});
