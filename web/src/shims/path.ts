// posix paths, as much as upstream uses
export const sep = "/";
export const isAbsolute = (p: string) => p.startsWith("/");
function normalize(p: string): string {
    const out: string[] = [];
    for (const part of p.split("/")) {
        if (!part || part === ".") continue;
        if (part === "..") out.pop(); else out.push(part);
    }
    return (isAbsolute(p) ? "/" : "") + out.join("/");
}
export const join = (...parts: string[]) => normalize(parts.filter(Boolean).join("/"));
export function resolve(...parts: string[]): string {
    let p = "";
    for (const part of parts) p = isAbsolute(part) ? part : p + "/" + part;
    return normalize(isAbsolute(p) ? p : "/" + p);
}
export function relative(from: string, to: string): string {
    const a = resolve(from).split("/").filter(Boolean), b = resolve(to).split("/").filter(Boolean);
    let i = 0;
    while (i < a.length && a[i] === b[i]) i++;
    return [...a.slice(i).map(() => ".."), ...b.slice(i)].join("/");
}
export const basename = (p: string, ext = "") => {
    const b = p.split("/").filter(Boolean).pop() ?? "";
    return ext && b.endsWith(ext) ? b.slice(0, -ext.length) : b;
};
export const dirname = (p: string) => normalize(p.slice(0, Math.max(p.lastIndexOf("/"), 1)));
export const extname = (p: string) => /[^/.](\.[^./]*)$/.exec(p)?.[1] ?? "";
