import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { load } from "./bundle.mjs";

const { pickLogo } = await load("logo.ts");
const art = (name) => readFileSync(new URL(`../src/logos/${name}.svg`, import.meta.url), "utf8");

test("the logo follows Stremio's season", () => {
    assert.equal(pickLogo(false, "christmas", 11), art("default"));
    assert.equal(pickLogo(true, null, 11), art("christmas"));
    assert.equal(pickLogo(true, "ocean", 0), art("christmas"));
    for (const s of ["christmas", "newyear", "valentine", "easter", "solstice", "halloween"]) assert.equal(pickLogo(true, s, 5), art(s));
    assert.equal(pickLogo(true, "a-new-season", 5), art("default"));
});
