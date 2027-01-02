// Bundles one module of src/ for Node, with a stand-in for the app behind it
import { build } from "esbuild";

// upstream's messages need a whole page: here they go nowhere
const quiet = { name: "quiet", setup(b) {
    b.onResolve({ filter: /^@enhanced\/utils\/Helpers$/ }, () => ({ path: "helpers", namespace: "quiet" }));
    b.onLoad({ filter: /.*/, namespace: "quiet" }, () => ({ contents: "export default { createToast() {} }" }));
} };

export async function load(file, { files = {}, answer = () => true, device = "phone" } = {}) {
    const sent = [];
    const port = {
        onmessage: null,
        postMessage(text) {
            const { id, m, a } = JSON.parse(text);
            sent.push([m, ...a]);
            queueMicrotask(async () => {
                try { port.onmessage({ data: JSON.stringify({ id, r: await answer(m, a) }) }); } catch (e) { port.onmessage({ data: JSON.stringify({ id, e: e.message }) }); }
            });
        },
    };
    globalThis.window = globalThis;
    globalThis.__enhancedNative = port;
    globalThis.__enhancedBoot = { files, app: { version: "1.2.3", server: "http://127.0.0.1:11480", device } };
    const out = await build({ entryPoints: [new URL(`../src/${file}`, import.meta.url).pathname], bundle: true, write: false, format: "esm", platform: "neutral", loader: { ".svg": "text" }, logLevel: "error", plugins: [quiet] });
    const module = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].contents).toString("base64")}#${Math.random()}`);
    return { ...module, sent, event: (ev, d) => port.onmessage({ data: JSON.stringify({ ev, d }) }) };
}
