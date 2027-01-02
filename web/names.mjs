// Looks up every name of Stremio's that the app relies on (parts of classes, pictures, settings rows) in the page Stremio serves now,
// and lists the missing ones. usage: npm run names [address or folder of another version]
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((f) => f.isDirectory() ? walk(join(dir, f.name)) : [join(dir, f.name)]);
const isFolder = (path) => { try { return statSync(path).isDirectory(); } catch { return false; } };

async function pageCode(from) {
    if (isFolder(from)) return walk(from).filter((f) => /\.(js|css)$/.test(f)).map((f) => readFileSync(f, "utf8")).join("\n");
    const get = async (url) => { const r = await fetch(url); if (!r.ok) throw new Error(`${url}: ${r.status}`); return r.text(); };
    const files = [...(await get(from)).matchAll(/(?:src|href)="([^"]+\.(?:js|css))"/g)].map((m) => new URL(m[1], from)).filter((u) => u.origin === new URL(from).origin);
    if (!files.length) throw new Error(`No scripts found on ${from}`);
    return (await Promise.all(files.map(get))).join("\n");
}

const from = process.argv[2] ?? "https://web.stremio.com/";
const code = await pageCode(from);
const src = new URL("src", import.meta.url).pathname;
const names = new Map();
for (const file of walk(src).filter((f) => /\.(ts|css)$/.test(f))) {
    const text = readFileSync(file, "utf8");
    const found = [...text.matchAll(/\[class\*="([^"$]+)"/g), ...text.matchAll(/\[data-row="([^"$]+)"/g), ...text.matchAll(/PLAIN_THEME = ("[^"]+")/g)];
    // the pictures of its buttons
    if (file.endsWith("player.ts")) found.push(...text.matchAll(/"(M\d[\d.]* [^"]+)"/g));
    for (const [, name] of found) names.set(name, (names.get(name) ?? new Set()).add(file.slice(src.length + 1)));
}
const missing = [...names].filter(([name]) => !code.includes(name));
for (const [name, files] of missing) console.log(`missing: ${name}   (${[...files].join(", ")})`);
console.log(`${names.size - missing.length} of ${names.size} names found in ${from}`);
process.exitCode = missing.length ? 1 : 0;
