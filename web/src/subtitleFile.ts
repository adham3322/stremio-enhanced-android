// Subtitle files: when their lines are said, and the same file with other times. Everything else in it stays as it is
export interface Times { starts: number[]; ends: number[] }

// 1:02:03,400 --> 1:02:05,000 in SRT, 02:03.400 --> 02:05.000 in VTT, and "Dialogue: 0,1:02:03.40,1:02:05.00," in ASS
const ARROW = /(?:(\d+):)?(\d{1,2}):(\d{2})([.,])(\d{1,3})([ \t]*-->[ \t]*)(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})/g;
const DIALOGUE = /^(Dialogue:[^,\n]*,)[ \t]*(\d+):(\d{2}):(\d{2})[.,](\d{2,3}),[ \t]*(\d+):(\d{2}):(\d{2})[.,](\d{2,3})/gm;
export const isStyled = (text: string) => /^\s*\[(?:Script Info|V4\+? Styles|Events)\]/im.test(text);

const seconds = (h: string | undefined, m: string, s: string, part: string) => Number(h ?? 0) * 3600 + Number(m) * 60 + Number(s) + Number(part) / 10 ** part.length;
const pad = (n: number, to = 2) => String(n).padStart(to, "0");
function clock(time: number, digits: number, point: string, hours: boolean): string {
    const all = Math.round(time * 10 ** digits), part = all % 10 ** digits, s = Math.floor(all / 10 ** digits), h = Math.floor(s / 3600);
    return `${hours || h ? `${digits === 2 ? h : pad(h)}:` : ""}${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}${point}${pad(part, digits)}`;
}

export function timesOf(text: string): Times {
    const all: Array<[number, number]> = [];
    if (isStyled(text)) for (const m of text.matchAll(DIALOGUE)) all.push([seconds(m[2], m[3], m[4], m[5]), seconds(m[6], m[7], m[8], m[9])]);
    else for (const m of text.matchAll(ARROW)) all.push([seconds(m[1], m[2], m[3], m[5]), seconds(m[7], m[8], m[9], m[10])]);
    const good = all.filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0]);
    return { starts: good.map((x) => x[0]), ends: good.map((x) => x[1]) };
}

/** Whether it's a message in the place of a subtitle: a line or two, or one that stays for ages. Files with only a film's signs have more. */
export function isMessage(text: string): boolean {
    const { starts, ends } = timesOf(text);
    return starts.length <= 2 || starts.length <= 6 && starts.some((s, i) => ends[i] - s > 300);
}

/** The file with every time at [speed] times what it was, plus [shift] seconds. */
export function retime(text: string, speed: number, shift: number): string {
    // lines from before the film starts have no time of their own: too short to see
    const move = (time: number, least: number) => Math.max(least, time * speed + shift);
    return isStyled(text)
        ? text.replace(DIALOGUE, (_, head, h, m, s, p, h2, m2, s2, p2) => `${head}${clock(move(seconds(h, m, s, p), 0), 2, ".", true)},${clock(move(seconds(h2, m2, s2, p2), 0.01), 2, ".", true)}`)
        : text.replace(ARROW, (_, h, m, s, point, p, arrow, h2, m2, s2, p2) =>
            clock(move(seconds(h, m, s, p), 0), 3, point, !!h) + arrow + clock(move(seconds(h2, m2, s2, p2), 0.001), 3, point, !!h || !!h2));
}

// old files come in the alphabet of their country. The same ones as Stremio's player goes by
const ALPHABETS: Array<[string, string]> = [["windows-1256", "ara ar per fas fa urd"], ["windows-1255", "heb he"], ["windows-1254", "tur tr"], ["windows-1253", "gre ell el"],
    ["windows-1251", "rus ru ukr uk bul bg srp sr mac mkd mk bel be"], ["windows-1250", "pol pl cze ces cs slo slk sk hun hu hrv hr slv sl rum ron ro bos bs alb sqi sq"],
    ["windows-1257", "est et lav lv lit lt"], ["windows-1258", "vie vi"], ["windows-874", "tha th"], ["gb18030", "chi zho zh"], ["shift_jis", "jpn ja"], ["euc-kr", "kor ko"]];
export function decode(bytes: Uint8Array, language: string): string {
    if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
    if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
    try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch {
        return new TextDecoder(ALPHABETS.find(([, all]) => all.split(" ").includes(language))?.[0] ?? "windows-1252").decode(bytes);
    }
}
