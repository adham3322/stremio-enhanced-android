// When Stremio loads a film, which it does twice at the start. Not when the app goes on with one that was cut (mpv.ts)
const all: Array<() => void> = [];
export const onLoad = (fn: () => void) => void all.push(fn);
let count = 0;
/** Which loading this is. What began in an earlier one doesn't count for the page any more. */
export const loading = () => count;
export function filmLoads(): void { count++; for (const fn of all) fn(); }
