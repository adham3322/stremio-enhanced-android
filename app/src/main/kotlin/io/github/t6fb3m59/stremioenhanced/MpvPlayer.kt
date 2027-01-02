package io.github.t6fb3m59.stremioenhanced

import android.content.Context
import android.graphics.RectF
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.view.SurfaceHolder
import dev.jdtech.mpv.MPVLib
import dev.jdtech.mpv.MPVLib.MpvEvent
import org.json.JSONException
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.util.concurrent.CompletableFuture
import java.util.concurrent.Executors
import java.util.concurrent.Future
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException
import kotlin.math.abs

/** mpv, drawing on the surface under the page. What it reports goes to [send] on the main thread, in order. */
class MpvPlayer(context: Context, private val send: (JSONObject) -> Unit) : SurfaceHolder.Callback, MPVLib.EventObserver, MPVLib.LogObserver {
    private val main = Handler(Looper.getMainLooper())
    private val mpv = MPVLib.create(context) ?: error("mpv couldn't start")
    private val observed = mutableSetOf<String>()
    // mpv answers only between two steps of its own work, so the screen's thread never waits for it
    private val worker = Executors.newSingleThreadExecutor { Thread(it, "mpv-calls") }
    @Volatile private var sentTime = -1.0
    @Volatile private var sentAt = 0L
    @Volatile private var hidden = true   // no surface to draw on
    @Volatile private var decoded = false   // see hasPicture
    @Volatile private var hdr: String? = null   // see keepHdr
    @Volatile var paused = true; private set
    @Volatile var position = 0.0; private set   // in the film, in seconds
    @Volatile var buffering = false; private set   // waits for the connection
    // for watchClock, on the main thread
    private val clockCheck = Runnable { watchClock() }
    private var clockBefore: Clock? = null
    private var stillFor = 0
    private var watchRound = 0   // an older check still under way doesn't count
    @Volatile private var stillSaid = false
    @Volatile private var ownSeek = false   // the app's own, see readSoundAgain
    @Volatile private var pageSeek = false
    private var video = "auto"
    // for trimPadding, on the worker only
    private var aspect = "no"
    @Volatile private var described = false
    private val buffers = mutableMapOf<String, Size>()
    // for upscale, on the worker only
    private val shaders = File(context.filesDir, "shaders")
    private var wanted = Upscaler.OFF
    private var most = Upscaler.LARGE   // less once the device turned out too slow
    private var exact = false   // the choice counts as it is, however slow
    private var split = false   // only the right half, to compare
    @Volatile private var upscaler = Upscaler.OFF   // what this film gets
    private var wantedSharp = 0   // in percent
    private var tooSharp = false   // the device turned out too slow even for that
    @Volatile private var sharp = 0   // what this film gets
    // for clearSpeech, on the worker only
    private val network = File(context.filesDir, ClearSpeech.NETWORK)
    private var speech = ClearSpeech.OFF
    private var soundFilter = ""
    private val redrawn get() = upscaler != Upscaler.OFF || sharp > 0
    private val drawing get() = upscaler.id + if (sharp > 0) " with sharpness $sharp" else ""
    private var shader = ""
    private var decoder = "mediacodec,mediacodec-copy"   // what the page asked for
    private var screen = Size(0, 0)
    private val slow = SlowDrawing()
    private var sinceStart = 0

    init {
        val certs = File(context.filesDir, "cacert.pem")
        // on a full disk the ones from before do
        try { writeShaders(context) } catch (e: IOException) { AppLog.warn("player", "shaders: ${e.message}") }
        try { network.writeBytes(context.assets.open("speech/${ClearSpeech.NETWORK}").use { it.readBytes() }) } catch (e: IOException) { AppLog.warn("player", "speech: ${e.message}") }
        try { writeCertificates(certs) } catch (e: IOException) { AppLog.warn("player", "certificates: ${e.message}") }
        mapOf(
            "config" to "no", "profile" to "fast", "vo" to "null", "gpu-context" to "android", "opengl-es" to "yes",
            "hwdec" to "mediacodec,mediacodec-copy", "hwdec-codecs" to "h264,hevc,mpeg4,mpeg2video,vp8,vp9,av1",
            "ao" to if (olderSound(Build.MANUFACTURER, Build.VERSION.SDK_INT)) OLD_SOUND else "aaudio,$OLD_SOUND",
            "audio-set-media-role" to "yes", "volume-max" to "200",
            "tls-verify" to "yes", "tls-ca-file" to certs.path,
            "input-default-bindings" to "no", "osc" to "no", "osd-level" to "0", "ytdl" to "no", "load-scripts" to "no",
            "demuxer-max-bytes" to "${64 * 1024 * 1024}", "demuxer-max-back-bytes" to "${32 * 1024 * 1024}", "cache" to "yes",
            "idle" to "yes", "force-window" to "no", "keep-open" to "no", "save-position-on-quit" to "no",
            "msg-level" to "all=info,vo/gpu/aimagereader=v",   // the decoder's real size is in there
            "sub-fonts-dir" to "/system/fonts", "sub-font" to "Roboto",
            "sub-font-size" to "$SUBTITLES",   // what Stremio's 100% is made for; mpv's own is 38 since 0.40
        ).forEach { (k, v) -> mpv.setOptionString(k, v) }
        mpv.init()
        mpv.requestLogMessages("terminal-default")   // as msg-level says
        mpv.addLogObserver(this)
        mpv.addObserver(this)
        observe("pause")
        observe("hwdec-current")
        observe("paused-for-cache")
        mpv.observeProperty(GAMMA, MPVLib.MpvFormat.MPV_FORMAT_STRING)
    }

    private fun run(what: () -> Unit): Future<*> = try {
        worker.submit { try { what() } catch (e: Exception) { AppLog.warn("player", "$e") } }
    } catch (_: RejectedExecutionException) { CompletableFuture.completedFuture(null) }   // the app is closing

    fun command(args: Array<String>) { run {
        if (args.firstOrNull() == "seek") pageSeeks()
        mpv.command(args)
    } }
    fun set(name: String, value: String) {
        if (name == "video-aspect-override") { run { aspect = value }; trimPadding() }
        else run {
            if (name == "time-pos") pageSeeks()
            if (name == "hwdec") decoder = value
            mpv.setPropertyString(name, value)
        }
    }

    /**
     * The older outputs drop the sound they hold on a pause, and the film would jump ahead by it (0.2 s). The page isn't told of
     * this seek: it would show its loading screen. A skip under way reads the sound anyway. On the worker only.
     */
    private fun readSoundAgain() {
        if (pageSeek) return
        if (mpv.getPropertyString("current-ao").let { it != null && it != "aaudio" }) ownSeek("0", "relative+exact")
    }
    private fun ownSeek(vararg to: String) {
        ownSeek = true
        mpv.command(arrayOf("seek", *to))
    }
    private fun pageSeeks() {
        pageSeek = true
        if (!ownSeek) return
        ownSeek = false
        if ("seeking" in observed) reportProperty("seeking", "yes")   // mpv says it only once
    }

    fun pause() = set("pause", "yes")

    /** Whether mpv has a frame to draw, as of the last time this was asked. */
    fun hasPicture(): Boolean {
        run { decoded = !hidden && mpv.getPropertyString("video-frame-info") != null }
        return decoded
    }

    /** Without a connection mpv gives up on a paused film's picture for good, unless something moves it. */
    fun askForPicture() { run { if (!decoded && !hidden && mpv.getPropertyString("pause") == "yes") mpv.command(arrayOf("seek", "0", "relative+exact")) } }

    /** Reports the value now and on every change. mpv tells new observers itself. */
    fun observe(name: String) { run {
        if (observed.add(name)) mpv.observeProperty(name, MPVLib.MpvFormat.MPV_FORMAT_STRING)
        else reportProperty(name, mpv.getPropertyString(name))
    } }

    /** A page that just loaded knows nothing about what was playing. */
    fun reset() { sentTime = -1.0; command(arrayOf("stop")) }

    fun destroy() {
        main.removeCallbacks(clockCheck)
        run { mpv.removeObserver(this); mpv.removeLogObserver(this); mpv.destroy() }
        worker.shutdown()
    }

    /** Where the film is on the surface, from 0 to 1. Null if mpv doesn't say soon enough. */
    fun filmPart(): RectF? {
        var part: RectF? = null
        val asked = run {
            fun of(name: String) = mpv.getPropertyString("osd-dimensions/$name")?.toFloatOrNull() ?: 0f
            val w = of("w"); val h = of("h")
            if (w > 0 && h > 0) part = RectF(of("ml") / w, of("mt") / h, 1 - of("mr") / w, 1 - of("mb") / h).apply { if (!intersect(0f, 0f, 1f, 1f)) setEmpty() }
        }
        return try { asked.get(200, TimeUnit.MILLISECONDS); part } catch (_: TimeoutException) { null }
    }

    override fun surfaceCreated(holder: SurfaceHolder) {
        val surface = holder.surface
        run {
            mpv.attachSurface(surface)
            mpv.setOptionString("force-window", "yes")
            mpv.setPropertyString("vo", "gpu")
            hidden = false
            mpv.setPropertyString("vid", video)
        }
    }
    override fun surfaceChanged(holder: SurfaceHolder, format: Int, width: Int, height: Int) {
        set("android-surface-size", "${width}x$height")
        // mpv goes by the height: upright, subtitles would fill the screen
        set("sub-font-size", "${if (height > width) SUBTITLES * width / height else SUBTITLES}")
    }
    override fun surfaceDestroyed(holder: SurfaceHolder) {
        val done = run {
            // without a surface, mpv would start the decoder again in a mode that can hang: only the sound goes on
            hidden = true
            decoded = false
            video = mpv.getPropertyString("vid")?.takeIf { it != "no" } ?: "auto"
            val stoodAt = mpv.getPropertyString("time-pos")?.takeIf { mpv.getPropertyString("pause") == "yes" && !pageSeek }
            mpv.setPropertyString("vid", "no")
            mpv.setPropertyString("vo", "null")
            mpv.setOptionString("force-window", "no")
            mpv.detachSurface()
            // without the picture mpv goes by the sound, which is a little ahead
            if (stoodAt != null) ownSeek(stoodAt, "absolute+exact")
        }
        // Android takes the surface away when this returns
        try { done.get(2, TimeUnit.SECONDS) } catch (_: TimeoutException) { AppLog.warn("player", "mpv still uses the surface") }
    }

    /** One line per film for the log: what it is and how it's played. */
    private fun describe() { run {
        if (described) return@run
        described = true
        fun of(name: String) = mpv.getPropertyString(name)?.takeIf { it.isNotEmpty() && it != "no" }
        val video = of("current-tracks/video/codec")?.let {
            "$it ${of("video-params/w")}x${of("video-params/h")} ${of("video-params/gamma") ?: ""}, decoder ${of("hwdec-current") ?: "software"}"
        }
        val sound = of("current-tracks/audio/codec")?.let { "$it ${of("audio-params/channel-count")} channels, through ${of("current-ao")}" }
        AppLog.info("player", "playing ${video ?: "no video"}; ${sound ?: "no sound"}; upscaler $drawing")
    } }

    /** Dolby Vision from UHD discs has two layers. mpv keeps frames back to pair them, and a decoder tied to the surface runs out. */
    private fun twoLayers() { run {
        if (mpv.getPropertyString("hwdec") != "no" && mpv.getPropertyString("current-tracks/video/dolby-vision-profile") == "7")
            mpv.setPropertyString("file-local-options/hwdec", "mediacodec-copy")
    } }

    /** The choice in the page. A new one gets a new try, also on a device that was too slow. */
    fun setUpscaler(level: Upscaler, exactly: Boolean, half: Boolean, sharpness: Int) { run {
        if (wanted == level && exact == exactly && split == half && wantedSharp == sharpness) return@run
        if (wanted != level || exact != exactly) most = Upscaler.LARGE
        if (wantedSharp != sharpness || exact != exactly) tooSharp = false
        wantedSharp = sharpness
        wanted = level
        exact = exactly
        split = half
        upscale()
    } }

    /** What plays, for the app to listen to. Null if nothing does, or if it has no end. Waits for mpv: not on the main thread. */
    fun film(): Film? {
        var film: Film? = null
        val asked = run {
            fun of(name: String) = mpv.getPropertyString(name)?.takeIf { it.isNotEmpty() && it != "no" }
            film = Film(of("path") ?: return@run, of("aid") ?: return@run, of("duration")?.toDoubleOrNull()?.takeIf { it > 180 } ?: return@run)
        }
        return try { asked.get(5, TimeUnit.SECONDS); film } catch (_: TimeoutException) { null }
    }

    fun setSpeech(level: ClearSpeech) { run { if (speech != level) { speech = level; clearSpeech() } } }

    // mpv keeps what it had if it can't make the new one
    private fun filtered() = mpv.getPropertyString("af")?.contains("arnndn") == true

    /** Gives the sound the filter that fits it. On the worker only. */
    private fun clearSpeech() {
        fun number(name: String) = mpv.getPropertyString(name)?.toIntOrNull()
        val channels = number("audio-params/channel-count") ?: number("current-tracks/audio/demux-channel-count") ?: 2
        val filter = speech.filter(channels, network.path)
        if (filter == soundFilter) return
        soundFilter = filter
        mpv.setPropertyString("af", filter)
        AppLog.info("player", "clear speech ${speech.name.lowercase()} for $channels channels${if (filter.isEmpty() || filtered()) "" else ": refused"}")
    }

    /** How large the film is drawn. The small window doesn't count: it's no reason to start the decoder again. */
    fun setScreen(size: Size) { run { if (size != screen) { screen = size; most = Upscaler.LARGE; tooSharp = false; upscale() } } }

    /** What is going on, for the panel in the player. */
    fun upscalerState(done: (JSONObject) -> Unit) { run {
        fun number(name: String) = mpv.getPropertyString(name)?.toDoubleOrNull()?.toInt() ?: 0
        val out = JSONObject().put("now", upscaler.id).put("width", number("video-params/w")).put("height", number("video-params/h"))
            .put("outWidth", number("osd-dimensions/w") - number("osd-dimensions/ml") - number("osd-dimensions/mr"))
            .put("outHeight", number("osd-dimensions/h") - number("osd-dimensions/mt") - number("osd-dimensions/mb"))
            .put("dropped", number("frame-drop-count"))
            .put("speech", if (soundFilter.isNotEmpty() && filtered()) speech.id else 0).put("channels", number("audio-params/channel-count")).put("steps", if (upscaler == Upscaler.OFF) "" else passes())
            .put("sharp", if (sharp > 0 && steps(listOf("sharpening"))?.isNotEmpty() == true) sharp else 0)
        done(out)
    } }

    /** Gives the film the shader that fits it, and with it a decoder that copies its frames: the network needs the brightness plane. On the worker only. */
    private fun upscale() {
        fun number(name: String) = mpv.getPropertyString("current-tracks/video/$name")?.toIntOrNull() ?: 0
        val film = Size(number("demux-w"), number("demux-h"))
        val now = Upscaler.pick(minOf(wanted, most), film, screen, exact)
        val sharper = if (tooSharp) 0 else Upscaler.sharpness(wantedSharp, film, screen, exact)
        val file = listOf(shaderFile(now), sharpenFile(sharper, now == Upscaler.OFF)).filter { it.isNotEmpty() }.joinToString(":")
        if (now == upscaler && file == shader) return
        val before = upscaler
        upscaler = now
        sharp = sharper
        shader = file
        slow.reset()
        sinceStart = 0
        mpv.setPropertyString("file-local-options/glsl-shaders", file)
        // the network doubles the picture, and these fit it to the screen: up, or down again
        val off = now == Upscaler.OFF
        for (fit in listOf("scale", "dscale")) mpv.setPropertyString("file-local-options/$fit", if (off) "bilinear" else "spline36")
        if (decoder != "no" && off != (before == Upscaler.OFF))
            mpv.setPropertyString("file-local-options/hwdec", if (off) decoder else "mediacodec-copy")
        if (redrawn && stillSaid) startWatch()   // it had stopped
    }

    /** Once a second while the film runs: takes something lighter if frames are left out. On the worker only. */
    private fun watchUpscaler() {
        if (!redrawn) return
        val dropped = mpv.getPropertyString("frame-drop-count")?.toIntOrNull() ?: return
        // the first seconds are rough on any device, and say nothing
        if (++sinceStart == WARM) AppLog.info("player", "upscaler $drawing: ${passes()}, $dropped frames left out so far")
        if (sinceStart < WARM || exact) return slow.reset()
        if (!slow.next(dropped)) return
        // the sharpness goes last: it's a small part of the work, and easy to see
        val before = drawing
        if (upscaler == Upscaler.OFF) tooSharp = true else most = upscaler.lighter
        upscale()
        AppLog.warn("player", "upscaler $before is too slow here (${Build.MANUFACTURER} ${Build.MODEL}): $drawing from now on")
        report(JSONObject().put("type", "upscaler").put("now", upscaler.id).put("sharpnessOff", tooSharp))
    }

    /** What was done for the last frame, by [names]. */
    private fun steps(names: List<String>): List<JSONObject>? {
        val all = try { JSONObject(mpv.getPropertyString("vo-passes") ?: "{}").optJSONArray("fresh") } catch (_: JSONException) { null } ?: return null
        return (0 until all.length()).map(all::getJSONObject).filter { o -> names.any { it in o.optString("desc") } }
    }

    /** What the upscaler takes: "14 steps, 4.2 ms a frame". */
    private fun passes(): String {
        val ours = steps(SHADER_STEPS)?.filter { o -> OTHER_STEPS.none { it in o.optString("desc") } } ?: return "no steps known"
        val time = ours.sumOf { it.optDouble("avg", 0.0) } / 1e6   // 0 where the graphics chip doesn't say
        return "${ours.size} step${if (ours.size == 1) "" else "s"}" + if (time > 0) ", ${"%.1f".format(java.util.Locale.ROOT, time)} ms a frame" else ""
    }

    /** mpv knows a shader by its name, so the one for half the film is a file of its own. */
    private fun shaderFile(level: Upscaler): String {
        val file = File(shaders, level.file ?: return "")
        if (!split) return file.path
        val half = File(shaders, "${file.nameWithoutExtension}-half.glsl")
        return try {
            if (!half.exists()) half.writeText(Upscaler.split(file.readText()))
            half.path
        } catch (e: IOException) { AppLog.warn("player", "shaders: ${e.message}"); file.path }
    }

    private fun sharpenFile(percent: Int, alone: Boolean): String {
        if (percent == 0) return ""
        val file = File(shaders, "sharpen-$percent${if (!split) "" else if (alone) "-half-alone" else "-half"}.glsl")
        return try {
            if (!file.exists()) file.writeText(Upscaler.sharpen(File(shaders, Upscaler.SHARPEN).readText(), percent, split, alone))
            file.path
        } catch (e: IOException) { AppLog.warn("player", "shaders: ${e.message}"); "" }
    }

    private fun writeShaders(context: Context) {
        shaders.deleteRecursively()   // those of an older version
        shaders.mkdirs()
        for (name in Upscaler.entries.mapNotNull { it.file } + Upscaler.SHARPEN) {
            val text = context.assets.open("shaders/$name").use { it.readBytes() }
            val file = File(shaders, name)
            if (!file.exists() || !file.readBytes().contentEquals(text)) file.writeBytes(text)
        }
    }

    /**
     * Decoders work in blocks, so 1080 rows come as 1088. mpv draws the extra ones too, sometimes green, and squeezes the film
     * to make room (mpv issue 19008). This cuts them off and stretches the film back. [buffer] is the size mpv just found.
     */
    private fun trimPadding(buffer: Size? = null) { run {
        fun number(name: String) = mpv.getPropertyString("video-dec-params/$name")?.toDoubleOrNull()
        val film = Size(number("w")?.toInt() ?: 0, number("h")?.toInt() ?: 0)
        val key = "${mpv.getPropertyString("current-tracks/video/codec")} $film"
        if (buffer != null) buffers[key] = buffer
        val real = buffers[key]?.takeIf { mpv.getPropertyString("hwdec-current") == "mediacodec" }
        val trim = real?.let { Trim.of(film, it) }
        val crop = trim?.crop ?: ""
        mpv.setPropertyString("file-local-options/video-crop", crop)
        val shape = Trim.aspect(aspect) ?: number("aspect")
        mpv.setPropertyString("video-aspect-override", if (trim == null || shape == null) aspect else "${shape * trim.stretch}")
    } }

    /** The Pixel's AV1 decoder takes turns saying HDR and SDR as a film starts, and may end on SDR, which looks pale. HDR it is, then. */
    private fun keepHdr(gamma: String) {
        if (hdr == null && (gamma == "pq" || gamma == "hlg")) run {
            if (hdr != null || mpv.getPropertyString("current-tracks/video/codec") != "av1") return@run
            hdr = gamma
            mpv.setPropertyString("file-local-options/vf", "format:gamma=$gamma")
        }
    }

    /** Says so in the log, once per film, if the sound's clock stops and the picture with it: a phone for [olderSound], then. */
    private fun watchClock() { val round = watchRound; run {
        fun number(name: String) = mpv.getPropertyString(name)?.toDoubleOrNull()
        fun yes(name: String) = mpv.getPropertyString(name) == "yes"
        val time = number("time-pos")
        val now = if (time == null || yes("core-idle") || yes("seeking") || yes("paused-for-cache")) null else Clock(time, number("audio-pts"))
        val output = mpv.getPropertyString("current-ao")
        if (now != null) watchUpscaler()
        main.post {
            if (round != watchRound || worker.isShutdown) return@post
            stillFor = if (now != null && clockBefore?.let { abs(now.time - it.time) < STILL } == true) stillFor + 1 else 0
            if (stillFor == 2 && !stillSaid) {
                stillSaid = true
                val sound = now?.audio != null && clockBefore?.audio?.let { abs(now.audio - it) < STILL } == true
                AppLog.warn("player", "the picture stands still${if (sound) ", and so does the sound's clock" else ""} " +
                    "(${Build.MANUFACTURER} ${Build.MODEL}, sound through $output)")
            }
            clockBefore = now
            // the upscaler needs watching for as long as it runs, most of all where the picture stood still
            if (time != null && !paused && (!stillSaid || redrawn)) main.postDelayed(clockCheck, 1000)
        }
    } }

    private fun startWatch() { main.post {
        main.removeCallbacks(clockCheck)
        watchRound++
        stillFor = 0
        clockBefore = null
        if (!worker.isShutdown && (!stillSaid || redrawn)) main.postDelayed(clockCheck, 1000)
    } }

    /** Where a paused film stands: no more changes come to tell. On the worker only. */
    private fun reportTime() { mpv.getPropertyString("time-pos")?.let { reportProperty("time-pos", it) } }

    /** Stremio's HDR label goes by what the decoder said last. */
    private fun withHdr(params: String) = hdr?.let { params.replace("\"gamma\":\"bt.1886\"", "\"gamma\":\"$it\"") } ?: params

    private fun report(o: JSONObject) { main.post { send(o) } }
    private fun reportProperty(name: String, value: String?) =
        report(JSONObject().put("type", "prop").put("name", name).put("value", value ?: JSONObject.NULL))

    override fun event(eventId: Int) {
        val type = when (eventId) {
            MpvEvent.MPV_EVENT_START_FILE -> { hdr = null; described = false; run { upscaler = Upscaler.OFF; sharp = 0; shader = "" }; stillSaid = false; ownSeek = false; pageSeek = false; position = 0.0; "start" }
            MpvEvent.MPV_EVENT_FILE_LOADED -> { twoLayers(); run { upscale(); clearSpeech() }; "loaded" }
            MpvEvent.MPV_EVENT_PLAYBACK_RESTART -> { pageSeek = false; if (paused) run { reportTime() }; trimPadding(); run { clearSpeech() }; describe(); startWatch(); "restart" }
            else -> return
        }
        report(JSONObject().put("type", type))
    }
    override fun eventEndFile(reason: Int, error: Int) {
        sentTime = -1.0
        if (error != 0) AppLog.warn("player", errorText(error))
        report(JSONObject().put("type", "end").put("reason", reason).put("error", errorText(error)))
    }
    override fun eventProperty(property: String) { if (property != GAMMA) reportProperty(property, null) }
    override fun eventProperty(property: String, value: String) {
        if (property == GAMMA) return keepHdr(value)
        if (hidden && property == "vid") return
        if (ownSeek && property == "seeking") { if (value == "no") ownSeek = false; return }
        if (property == "hwdec-current") trimPadding()
        if (property == "time-pos") {
            // changes with every frame: the page needs it a few times a second, and at once after a seek
            val time = value.toDoubleOrNull() ?: return
            position = time
            val now = System.currentTimeMillis()
            if (now - sentAt < 200 && abs(time - sentTime) < 1) return
            sentAt = now; sentTime = time
        }
        if (property == "paused-for-cache") buffering = value == "yes"
        if (property == "pause") {
            paused = value == "yes"
            sentAt = 0
            if (!paused) startWatch()
            else run {
                reportTime()
                readSoundAgain()
            }
        }
        reportProperty(property, if (property == "video-params") withHdr(value) else value)
    }

    override fun logMessage(prefix: String, level: Int, text: String) {
        BUFFER_SIZE.find(text)?.let { trimPadding(Size(it.groupValues[1].toInt(), it.groupValues[2].toInt())) }
        if (level <= MPVLib.MpvLogLevel.MPV_LOG_LEVEL_WARN) AppLog.warn("player", "mpv $prefix: $text")
    }

    private fun errorText(code: Int) = when (code) {
        0 -> ""
        MPVLib.MpvError.MPV_ERROR_LOADING_FAILED -> "The stream couldn't be opened"
        MPVLib.MpvError.MPV_ERROR_UNKNOWN_FORMAT -> "The file's format isn't supported"
        MPVLib.MpvError.MPV_ERROR_NOTHING_TO_PLAY -> "The file has no video or sound"
        else -> "The stream failed (mpv error $code)"
    }

    /** mpv can't read Android's certificates by itself. */
    private fun writeCertificates(file: File) {
        val store = java.security.KeyStore.getInstance("AndroidCAStore").apply { load(null) }
        val encoder = java.util.Base64.getMimeEncoder(64, "\n".toByteArray())
        val fresh = File("${file.path}.new")
        fresh.writeText(store.aliases().toList().filter { it.startsWith("system:") }.joinToString("") {
            "-----BEGIN CERTIFICATE-----\n${encoder.encodeToString(store.getCertificate(it).encoded)}\n-----END CERTIFICATE-----\n"
        })
        fresh.renameTo(file)
    }

    private class Clock(val time: Double, val audio: Double?)

    companion object {
        /**
         * AAudio can really pause: the older outputs drop the sound they hold. But on Samsung phones its clock can stop after a
         * skip, and the picture waits for it forever (mpv-android issue 1283). Before 12L it's stereo only.
         */
        fun olderSound(maker: String, sdk: Int) = sdk < 32 || maker.equals("samsung", ignoreCase = true)

        private const val SUBTITLES = 55
        private const val GAMMA = "video-dec-params/gamma"
        private const val OLD_SOUND = "audiotrack,opensles"
        private const val STILL = 0.05   // seconds
        private const val WARM = 4   // seconds
        private val OTHER_STEPS = listOf("sharpening", "comparing")
        private val SHADER_STEPS = listOf("user shader", "user hook", "feature map", "mapping", "sub-band", "aggregation")
        private val BUFFER_SIZE = Regex("""Texture dimensions changed to (\d+)x(\d+)""")
    }
}
