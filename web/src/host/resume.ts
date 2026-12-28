// mpv gives up on a dropped connection at once and calls the film ended. This decides when to load it again where it stopped.
const WAITS = [500, 1000, 2000, ...Array(17).fill(3000)];   // about a minute
const NEAR_END = 10;   // seconds

export class Resume {
    private url: string | null = null;
    private from = 0;        // where the last try started
    private tries = 0;
    private sameSpot = 0;    // times it opened fine and still ended there: the file is just shorter than it says
    private opened = false;
    resuming = false;        // cut, and not playing again yet
    position = 0;
    length = 0;

    begin(url: string | null) {
        this.url = url;
        this.from = this.tries = this.sameSpot = this.position = this.length = 0;
        this.opened = this.resuming = false;
    }
    loaded() { this.opened = true; }
    at(time: number) {
        this.position = time;
        if (this.opened) this.resuming = false;
        if (this.tries && this.opened && time > this.from + 3) this.tries = this.sameSpot = 0;
    }
    /** After an end: how long to wait before the next try, or null when it really is over. */
    wait(reason: string, online: boolean): number | null {
        if (!this.url || !this.length || !this.position || (reason !== "eof" && reason !== "error")) return null;
        if (reason === "eof" && this.length - this.position <= NEAR_END) return null;
        if (reason === "eof" && this.tries && this.opened && ++this.sameSpot >= 2) return null;
        if (this.tries >= WAITS.length) return null;
        const ms = WAITS[this.tries];
        // without a network, waiting costs no tries
        if (online || !this.tries) this.tries++;
        this.resuming = true;
        return ms;
    }
    command(): string[] {
        this.from = this.position;
        this.opened = false;
        return ["loadfile", this.url!, "replace", "-1", `start=+${Math.max(0, this.position).toFixed(3)}`];
    }
}
