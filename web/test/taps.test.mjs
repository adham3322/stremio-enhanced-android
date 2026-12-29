import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./bundle.mjs";

const { forTouch } = await load("taps.ts");

test("a highlight shows while pressed, and the focus for a keyboard", () => {
    assert.equal(forTouch(".a:hover .b, .c:not(:focus)"), ".a:active .b, .c:not(:focus-visible)");
    assert.equal(forTouch("&:hover:focus::before"), "&:active:focus-visible::before");
});

test("the other selectors stay", () => {
    for (const s of [".a:focus-within", ".a:focus-visible", ".hover .focus", ".md\\:hover", ".a:hover-x"]) assert.equal(forTouch(s), s);
});

test("a box is highlighted around a keyboard's focus, not after a tap, if that's all the rule does", () => {
    assert.equal(forTouch(".card:focus-within", false, true), ".card:is(:focus-visible, :has(:focus-visible))");
    assert.equal(forTouch(".card:focus-within .play", true, false), ".card:focus-within .play");
    assert.equal(forTouch(".a:has(.b:focus-within)", false, true), ".a:has(.b:focus-within)");
});

test("a row still shows its buttons after a tap", () => {
    assert.match(forTouch(".row:hover .delete", true), /^\.row:hover:where\(:active, :has\(.+\)\) \.delete$/);
    assert.equal(forTouch(".button:hover, .a .b", true), ".button:active, .a .b");
});
