import { readFileSync } from "./fs";
// upstream links theme files by address: a blob does the same without file access
export const pathToFileURL = (path: string) => URL.createObjectURL(new Blob([readFileSync(path)], { type: "text/css" }));
