// Bundles Stremio Enhanced's page code with the Android host into app/src/main/assets/enhanced.js
import { build, transform } from "esbuild";
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const TARGET = "chrome111";
const WEB = dirname(fileURLToPath(import.meta.url));
const UPSTREAM = join(WEB, "../vendor/stremio-enhanced/src");
if (!existsSync(UPSTREAM)) throw new Error("vendor/stremio-enhanced is empty: run git submodule update --init");

// Node and Electron modules, replaced for the WebView
const SHIMS = { electron: "electron", fs: "fs", path: "path", os: "os", url: "url", winston: "winston" };
// upstream modules that only make sense on a desktop, replaced by ours
const REPLACED = {
    "preload/ui/settings/playerSettings": "settings/player",
    "preload/ui/settings/generalSettings": "settings/general",
    "preload/ui/settings/serverSettings": "settings/server",
    "preload/ui/settings/updatesSettings": "settings/updates",
    "preload/ui/settings/controllerSettings": "settings/none",
    "utils/templateCache": "shims/templates",
};

const android = {
    name: "android",
    setup(b) {
        b.onResolve({ filter: /^@enhanced\// }, (a) => ({ path: join(UPSTREAM, a.path.slice(10) + ".ts") }));
        b.onResolve({ filter: /^(electron|fs|path|os|url|winston)$/ }, (a) => ({ path: join(WEB, "src/shims", SHIMS[a.path] + ".ts") }));
        b.onResolve({ filter: /^\./ }, (a) => {
            if (!a.importer.startsWith(UPSTREAM)) return;
            const id = resolve(a.resolveDir, a.path).slice(UPSTREAM.length + 1);
            if (REPLACED[id]) return { path: join(WEB, "src", REPLACED[id] + ".ts") };
        });
        // nested rules are written out for older WebViews
        b.onLoad({ filter: /\.css$/ }, async (a) => ({ contents: (await transform(readFileSync(a.path, "utf8"), { loader: "css", target: TARGET })).code, loader: "text" }));
        // upstream reads its HTML templates from disk
        b.onResolve({ filter: /^virtual:templates$/ }, () => ({ path: "templates", namespace: "virtual" }));
        b.onLoad({ filter: /.*/, namespace: "virtual" }, () => {
            const out = {};
            for (const dir of readdirSync(join(UPSTREAM, "components"))) {
                for (const f of readdirSync(join(UPSTREAM, "components", dir))) {
                    if (f.endsWith(".html")) out[f.slice(0, -5)] = readFileSync(join(UPSTREAM, "components", dir, f), "utf8");
                }
            }
            return { contents: JSON.stringify(out), loader: "json" };
        });
    },
};

await build({
    entryPoints: [join(WEB, "src/index.ts")],
    outfile: join(WEB, "../app/src/main/assets/enhanced.js"),
    bundle: true, format: "iife", platform: "browser", target: TARGET,
    inject: [join(WEB, "src/shims/globals.ts")],
    define: { __dirname: '""' },
    loader: { ".svg": "text" }, charset: "utf8", legalComments: "eof", logLevel: "info", plugins: [android],
});
