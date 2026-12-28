import test from "node:test";
import assert from "node:assert/strict";
import * as posix from "node:path/posix";
import { load } from "./bundle.mjs";

test("paths work as in Node", async () => {
    const p = await load("shims/path.ts");
    for (const a of [["/a/b", "../c"], ["/a", "b/./c", "d"], ["/", "x"], ["/a", "/b"]]) assert.equal(p.join(...a), posix.join(...a));
    for (const a of [["/a/b", "../c"], ["/a", "/b", "c"], ["/a/b/../../.."]]) assert.equal(p.resolve(...a), posix.resolve(...a));
    for (const [a, b] of [["/a/b", "/a/c/d"], ["/a", "/a"], ["/a/b", "/a"]]) assert.equal(p.relative(a, b), posix.relative(a, b));
    for (const f of ["/a/x.plugin.js", "x.css", "/a/b/", ".hidden", "none"]) {
        assert.equal(p.basename(f), posix.basename(f));
        assert.equal(p.extname(f), posix.extname(f));
    }
    assert.equal(p.basename("/a/x.plugin.js", ".plugin.js"), "x");
});

test("files are read from memory and written through", async () => {
    const fs = await load("shims/fs.ts", { files: { "plugins/a.plugin.js": "A" } });
    const dir = fs.ROOT + "plugins";
    assert.equal(fs.readFileSync(dir + "/a.plugin.js"), "A");
    fs.writeFileSync(dir + "/b.plugin.js", "B");
    fs.unlinkSync(dir + "/a.plugin.js");
    assert.deepEqual(fs.readdirSync(dir), ["b.plugin.js"]);
    assert.deepEqual(fs.sent, [["fs.write", "plugins/b.plugin.js", "B"], ["fs.delete", "plugins/a.plugin.js"]]);
    assert.throws(() => fs.readFileSync(dir + "/a.plugin.js"), { code: "ENOENT" });
    assert.throws(() => fs.writeFileSync("/etc/passwd", "x"));
    assert.throws(() => fs.writeFileSync(fs.ROOT + "../x", "x"));
    fs.event("file", { name: "themes/t.theme.css", text: "T" });
    assert.equal(fs.readFileSync(fs.ROOT + "themes/t.theme.css"), "T");
});
