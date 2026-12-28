type Entry = { message: string; className?: string };
const write = (fn: (...a: unknown[]) => void) => (e: Entry | string) =>
    typeof e === "string" ? fn(`[Enhanced] ${e}`) : fn(`[Enhanced]${e.className ? ` [${e.className}]` : ""} ${e.message}`);
export const createLogger = () => ({ info: write(console.log), warn: write(console.warn), error: write(console.error) });
const nothing = () => () => ({});
export const format = Object.assign(nothing, { combine: nothing, colorize: nothing, printf: nothing });
export const transports = { Console: class {} };
