import { bytesOf } from "./bytes";
export const process = { platform: "linux", env: { XDG_CONFIG_HOME: "/data" } as Record<string, string>, version: "", versions: {} };
export const Buffer = { from: (v: ArrayBuffer | Uint8Array | string) => bytesOf(v) };
