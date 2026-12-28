// Where an arrow on the remote goes from here
export type Direction = "up" | "down" | "left" | "right";
interface Box { left: number; top: number; right: number; bottom: number }

/** The closest one that way, best in line with where you are. */
export function nearest<T extends { getBoundingClientRect(): Box }>(from: T, all: T[], dir: Direction): T | null {
    const a = from.getBoundingClientRect(), across = dir === "up" || dir === "down";
    let best: T | null = null, score = Infinity;
    for (const e of all) {
        if (e === from) continue;
        const b = e.getBoundingClientRect();
        const ahead = dir === "left" ? a.left - b.right : dir === "right" ? b.left - a.right : dir === "up" ? a.top - b.bottom : b.top - a.bottom;
        if (ahead < -4) continue;
        const [a1, a2, b1, b2] = across ? [a.left, a.right, b.left, b.right] : [a.top, a.bottom, b.top, b.bottom];
        const gap = Math.max(0, b1 - a2, a1 - b2), off = Math.abs((a1 + a2) / 2 - (b1 + b2) / 2);
        const s = Math.max(0, ahead) + gap * 4 + off * 0.3;
        if (s < score) { score = s; best = e; }
    }
    return best;
}
