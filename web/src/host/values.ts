// mpv properties arrive as text: turned into what Stremio's player expects, as upstream's desktop side does
const NUMBERS = new Set(["time-pos", "duration", "volume", "speed", "sub-pos", "sub-scale", "sub-delay", "audio-delay", "secondary-sub-delay",
    "secondary-sub-pos", "cache-buffering-state", "demuxer-cache-time", "panscan"]);
const FLAGS = new Set(["pause", "buffering", "seeking", "osc", "input-default-bindings", "input-vo-keyboard", "eof-reached", "paused-for-cache",
    "keepaspect", "sub-ass-force-margins", "sub-bold", "secondary-sub-visibility", "sub-visibility", "mute"]);
const TEXT = new Set(["path", "mpv-version", "ffmpeg-version", "aid", "vid", "sid", "secondary-sid", "hwdec", "hwdec-current", "sub-color",
    "sub-back-color", "sub-border-color", "sub-ass-override", "sub-text", "secondary-sub-text", "media-title", "video-codec", "audio-codec-name"]);

export function parseValue(name: string, value: string | null): unknown {
    if (value === null || TEXT.has(name)) return value;
    if (FLAGS.has(name)) return value === "yes" || value === "true";
    if (NUMBERS.has(name)) {
        const n = Number(value);
        return value.trim() !== "" && Number.isFinite(n) ? n : null;
    }
    try { return JSON.parse(value); } catch { return value; }
}

// Which load an mpv event belongs to, when stop and loadfile overlap (after stremio-shell-ng's state machine)
export class Loads {
    private last = 0;
    private current: number | null = null;
    private pending: number[] = [];
    private active: number | null = null;
    private loaded: number | null = null;
    private sent: number | null = null;

    begin(loadsFile: boolean): number {
        this.current = ++this.last;
        this.loaded = this.sent = null;
        if (loadsFile) this.pending.push(this.last);
        return this.last;
    }
    startFile() { this.active = this.pending.shift() ?? null; this.loaded = null; }
    fileLoaded() { if (this.active !== null && this.active === this.current) this.loaded = this.active; }
    // the load whose first frame is up, once
    ready(): number | null {
        if (this.current === null || this.loaded !== this.current || this.sent === this.current) return null;
        return (this.sent = this.current);
    }
    get waiting() { return this.pending.length > 0; }
    redirected() {
        if (this.current === null || this.pending.length) return;
        this.pending.push(this.current);
        this.loaded = this.sent = null;
    }
}
