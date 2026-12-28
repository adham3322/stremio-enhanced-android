export const bytesOf = (v: ArrayBuffer | Uint8Array | string): Uint8Array =>
    typeof v === "string" ? new TextEncoder().encode(v) : v instanceof Uint8Array ? v : new Uint8Array(v);
export const textOf = (v: ArrayBuffer | Uint8Array | string): string => (typeof v === "string" ? v : new TextDecoder().decode(v));

export function toBase64(bytes: Uint8Array): string {
    let s = "";
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(s);
}
export function fromBase64(text: string): Uint8Array<ArrayBuffer> {
    const s = atob(text);
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
}
