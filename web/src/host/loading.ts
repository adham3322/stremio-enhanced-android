// When Stremio loads a film, which it does twice at the start. Not when the app goes on with one that was cut (mpv.ts)
const all: Array<() => void> = [];
export const onLoad = (fn: () => void) => void all.push(fn);
export function filmLoads(): void { for (const fn of all) fn(); }
