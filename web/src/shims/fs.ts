// The app's files (plugins, themes, settings), held in memory: the app hands them over before the page starts,
// so reads can be synchronous as upstream expects. Writes also go to disk.
import { boot, on, tell } from "../native";
import { textOf } from "./bytes";
import { resolve } from "./path";

export const ROOT = "/data/stremio-enhanced/";
const files = new Map(Object.entries(boot.files).map(([name, text]) => [ROOT + name, text]));
const DIRS = new Set(["", "plugins", "themes"].map((d) => resolve(ROOT, d)));

// files added by the app itself (Add from a file)
on("file", (f: { name: string; text: string }) => files.set(ROOT + f.name, f.text));

function missing(path: string): Error {
    return Object.assign(new Error(`ENOENT: no such file or directory, '${path}'`), { code: "ENOENT" });
}
export const existsSync = (p: string) => files.has(resolve(p)) || DIRS.has(resolve(p));
export function readFileSync(p: string): string {
    const text = files.get(resolve(p));
    if (text === undefined) throw missing(p);
    return text;
}
export function writeFileSync(p: string, data: string | Uint8Array): void {
    const path = resolve(p);
    if (!path.startsWith(ROOT)) throw missing(p);
    files.set(path, textOf(data));
    tell("fs.write", path.slice(ROOT.length), files.get(path));
}
export function unlinkSync(p: string): void {
    const path = resolve(p);
    if (!files.delete(path)) throw missing(p);
    tell("fs.delete", path.slice(ROOT.length));
}
export function readdirSync(p: string): string[] {
    const dir = resolve(p) + "/";
    return [...files.keys()].filter((f) => f.startsWith(dir) && !f.slice(dir.length).includes("/")).map((f) => f.slice(dir.length)).sort();
}
export function statSync(p: string) {
    const isFile = files.has(resolve(p));
    if (!isFile && !DIRS.has(resolve(p))) throw missing(p);
    return { isFile: () => isFile, isDirectory: () => !isFile, size: isFile ? files.get(resolve(p))!.length : 0 };
}
export const mkdirSync = (p: string) => void DIRS.add(resolve(p));
export const realpathSync = (p: string) => resolve(p);
