package io.github.t6fb3m59.stremioenhanced

/**
 * What the page may ask of mpv, which can also run programs and write files. Plugins share the page with our own code,
 * so Stremio Enhanced's rules (mpvSecurity.ts) are checked here too, where they can't get around them.
 */
object MpvRules {
    private val MEDIA = setOf("http", "https", "rtsp", "rtsps", "rtmp", "rtmps", "rtp", "udp", "mms", "mmsh", "mmst", "ftp", "ftps", "ipfs")
    private val SUBTITLES = setOf("http", "https")
    private val START = Regex("""start=\+\d+(\.\d+)?""")
    private const val SEEK_FLAG = "(relative|absolute|absolute-percent|relative-percent|keyframes|exact)"
    private val SEEK = Regex("""$SEEK_FLAG(\+$SEEK_FLAG)*""")
    private val TRACK = Regex("""[1-9]\d*""")
    private val ONLY_OFF = setOf("input-default-bindings", "input-vo-keyboard")

    // no glsl-shaders: its values are files. The page picks one of the app's own by name instead (Upscaler.kt)
    val SET = """pause mute keepaspect osc sub-visibility secondary-sub-visibility sub-ass-force-margins sub-bold
        input-default-bindings input-vo-keyboard aid vid sid secondary-sid time-pos volume speed audio-delay sub-delay secondary-sub-delay
        sub-scale sub-pos secondary-sub-pos sub-font-size panscan brightness contrast saturation gamma hue video-zoom
        sub-color sub-back-color sub-border-color sub-shadow-color sub-ass-override secondary-sub-ass-override
        hwdec sub-font video-aspect-override video-rotate""".split(Regex("""\s+""")).toSet()
    val READ = SET + """path duration file-size time-remaining percent-pos buffering seeking eof-reached paused-for-cache core-idle idle-active
        cache-buffering-state demuxer-cache-time demuxer-cache-duration cache-speed track-list chapter-list chapter chapters
        video-params video-params/primaries video-params/gamma video-params/colormatrix video-params/sig-peak video-params/pixelformat
        video-params/w video-params/h video-params/aspect audio-params audio-params/hr-channels audio-params/channels audio-params/samplerate
        metadata media-title mpv-version ffmpeg-version sub-text secondary-sub-text video-codec video-format width height dwidth dheight
        osd-width osd-height container-fps estimated-vf-fps display-fps hwdec-current video-bitrate audio-codec-name audio-bitrate
        frame-drop-count decoder-frame-drop-count mistimed-frame-count avsync vo-configured""".split(Regex("""\s+"""))

    fun command(args: List<String>): Boolean {
        val rest = args.drop(1)
        return args.none(::odd) && when (args.firstOrNull()) {
            "loadfile" -> rest.isNotEmpty() && url(rest[0], MEDIA) && (rest.size == 1 || rest[1] == "replace") &&
                (rest.size <= 2 || rest.size == 4 && rest[2] == "-1" && START.matches(rest[3]))
            "stop", "frame-step", "frame-back-step" -> rest.isEmpty()
            "seek" -> rest.size in 1..2 && rest[0].toDoubleOrNull()?.isFinite() == true && (rest.size == 1 || SEEK.matches(rest[1]))
            "sub-add" -> rest.size in 1..4 && url(rest[0], SUBTITLES) && (rest.size == 1 || rest[1] in setOf("select", "auto", "cached"))
            "sub-remove", "sub-reload" -> rest.isEmpty() || rest.size == 1 && TRACK.matches(rest[0])
            else -> false
        }
    }
    fun set(name: String, value: String) = name in SET && !odd(value) && (name !in ONLY_OFF || value == "no")
    fun read(name: String) = name in READ

    private fun odd(s: String) = s.length > 8192 || s.any { it == '\u0000' || it == '\r' || it == '\n' }
    private fun url(s: String, schemes: Set<String>) = "://" in s && s.substringBefore("://").lowercase() in schemes
}
