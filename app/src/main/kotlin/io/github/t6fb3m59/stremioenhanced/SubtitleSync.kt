package io.github.t6fb3m59.stremioenhanced

import android.content.Context
import android.os.Process
import org.json.JSONObject
import java.util.concurrent.Executors
import kotlin.math.abs
import kotlin.math.min

/**
 * Keeps a subtitle file in time with the film that plays. It listens a little ahead ([FilmEars]), finds where the lines belong
 * ([SubtitleMatch]), and looks again now and then: the next part of the film can be cut differently. What it finds goes to the page,
 * which has the file (web/src/subtitleSync.ts).
 */
class SubtitleSync(private val context: Context, private val player: MpvPlayer, private val send: (JSONObject) -> Unit) {
    private val worker = Executors.newSingleThreadExecutor { Thread({ Process.setThreadPriority(Process.THREAD_PRIORITY_BACKGROUND); it.run() }, "subtitle-sync") }
    private val ears by lazy { FilmEars(context, SpeechDetector(context.assets.open("speech/silero-vad.safetensors").use { it.readBytes() })) }
    @Volatile private var round = 0   // an older one still under way stops when it sees a new number

    /** [known] is what an earlier time with this film and file found. */
    fun start(lines: Lines, known: Timing?) {
        val mine = ++round
        worker.submit {
            try { if (mine == round) keepInTime(lines, known) { mine == round } } catch (e: Exception) {
                AppLog.warn("subtitles", "$e")
                if (mine == round) say("nothing")
            }
        }
    }
    fun stop() { round++ }
    fun destroy() { stop(); worker.shutdown() }

    private fun say(state: String, t: Timing? = null) = send(JSONObject().put("state", state).apply { if (t != null) put("speed", t.speed).put("shift", t.shift) })

    private fun keepInTime(lines: Lines, known: Timing?, goOn: () -> Boolean) {
        var now = known
        var from = 0.0; var to = -1.0   // the part of the film where it's known to be right
        var gap = NEXT; var misses = 0; var slow = 0
        var earliest = 0.0
        // the film comes first: it fills its own cache before this asks for anything
        while (goOn() && (player.paused || player.buffering || player.position <= 0)) rest(1, goOn)
        rest(5, goOn)
        while (goOn()) {
            val at = player.position
            if (player.paused || player.buffering) { rest(1, goOn); continue }
            if (to >= 0 && at > from - 60 && at < to + gap) { rest(2, goOn); continue }
            val film = player.film() ?: return say("nothing")
            val near = now
            val start = place(lines, near, maxOf(at + 3, earliest), film.length) ?: return if (near == null) say("nothing") else Unit
            if (near == null) say("listening")
            val judge = SubtitleJudge(lines, near)
            var found: Timing? = null
            var waiting = 0L   // since when the film itself waits for the connection
            val calm = {
                waiting = if (!player.buffering) 0 else if (waiting == 0L) System.currentTimeMillis() else waiting
                waiting == 0L || System.currentTimeMillis() - waiting < 2500
            }
            val took = System.currentTimeMillis()
            val heard = ears.listen(film, start, if (near == null) FIRST_STOPS else LATER_STOPS, { goOn() && calm() }) { voice -> found = judge.next(voice, start); found != null }
            if (!goOn()) return
            if (!calm() && found == null) {
                AppLog.info("subtitles", "the connection is busy with the film: later")
                if (++slow == 3) return say("nothing")
                rest(60, goOn); continue
            }
            val t = found
            AppLog.info("subtitles", "at ${start.toInt()} s, after ${(System.currentTimeMillis() - took) / 1000} s: ${t ?: if (heard) "not sure" else "no sound"}")
            val same = t != null && near != null && abs(t.of(start) - near.of(start)) < SAME
            when {
                // or nothing to go by: what was right before probably still is
                same || t == null && near != null && to >= 0 -> {
                    if (to < 0) say("found", near)
                    if (same) gap = min(gap * 2, MOST)
                    if (to < 0 || at < from || at > to + gap) from = at
                    to = start + 90; misses = 0; earliest = 0.0
                }
                // also for the part up to there, if it had to look further on
                t != null -> { now = t; from = at; to = start + 90; gap = NEXT; misses = 0; earliest = 0.0; say("found", t) }
                ++misses == 3 -> if (near == null) return say("nothing") else { now = null; misses = 0; earliest = 0.0 }
                else -> earliest = start + 180
            }
        }
    }

    /** The first part from [from] on where enough is said. */
    private fun place(lines: Lines, near: Timing?, from: Double, end: Double): Double? {
        var t = from
        while (t < min(end - 60, from + 1800)) {
            val at = if (near == null) t else (t - near.shift) / near.speed
            if (lines.between(at, at + 90) >= 10) return t
            t += 15
        }
        return null
    }

    private fun rest(seconds: Int, goOn: () -> Boolean) { for (i in 0 until seconds * 5) if (goOn()) Thread.sleep(200) }

    private companion object {
        val FIRST_STOPS = listOf(60, 90, 120, 150, 180)
        val LATER_STOPS = listOf(45, 60, 90)
        const val NEXT = 300.0; const val MOST = 1800.0   // seconds of film until the next look
        const val SAME = 0.35   // seconds nobody notices
    }
}
