package io.github.t6fb3m59.stremioenhanced

import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.exp
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt

/** A line is in the film at [speed] times its time in the file, plus [shift] seconds. [score] says how well it fits, [lead] how much better than anywhere else. */
data class Timing(val speed: Double, val shift: Double, val score: Float = 0f, val lead: Float = 0f) {
    /** When in the film a line at [time] is said. */
    fun of(time: Double) = time * speed + shift
}

/** When the lines of a subtitle file start and end, in seconds. */
class Lines(val starts: DoubleArray, val ends: DoubleArray) {
    val size get() = starts.size
    fun between(from: Double, to: Double) = starts.count { it >= from && it < to }
}

/**
 * Lines a subtitle file up with where people talk. The idea is ffsubsync's (MIT, github.com/smacke/ffsubsync): slide "a line is on
 * screen" along "someone talks", and take the place where they agree most, also for a file made for another speed. That one takes
 * the whole film. This finds it in a minute or two, so it can be done while the film plays: it compares how sure the detector is
 * instead of yes or no, gives extra weight to where lines start, and answers only if no other place comes close.
 */
object SubtitleMatch {
    const val GRID = 25   // moments a second
    private const val LINE_STARTS = 0.7f
    // PAL films run 4% faster than the cinema's
    private val SPEEDS = doubleArrayOf(1.0, 25 / 23.976, 23.976 / 25)
    private const val OTHER_SPEED = 0.03f   // has to be this much better
    private const val FAR = 0.0005f   // and this much for every second away
    private const val EARLY = 0.1   // seconds: lines stay on screen after the last word, which pulls the best fit forward by this much

    /** The best place for [lines] near [near], give or take [reach] seconds. [voice]: how likely someone talks, [GRID] times a second from [from] in the film. */
    fun find(voice: FloatArray, from: Double, lines: Lines, near: Timing? = null, reach: Int = 90): Timing? {
        if (voice.size < 20 * GRID || lines.size < 5) return null
        val talk = Pattern(smooth(voice, 0.15))
        val begins = Pattern(smooth(FloatArray(voice.size) { max(0f, voice[it] - voice[max(0, it - 1)]) }, 0.2))
        val middle = from + voice.size / 2.0 / GRID
        val found = (if (near != null) doubleArrayOf(near.speed) else SPEEDS).map { speed ->
            val at = near?.shift ?: 0.0
            // the lines around here, at this speed, on the same grid
            val first = from - at - reach; val n = voice.size + 2 * reach * GRID
            val on = FloatArray(n); val starts = FloatArray(n)
            for (i in 0 until lines.size) {
                val a = Math.round((lines.starts[i] * speed - first) * GRID).toInt(); val b = Math.round((lines.ends[i] * speed - first) * GRID).toInt()
                if (b < 0 || a >= n) continue
                for (k in max(0, a) until min(n, b)) on[k] = 1f
                if (a in 0 until n) starts[a] = 1f
            }
            val both = talk.along(smooth(on, 0.15)); val lineStarts = begins.along(smooth(starts, 0.2))
            val score = FloatArray(both.size) { i ->
                val away = abs(reach - i.toFloat() / GRID)
                both[i] + LINE_STARTS * lineStarts[i] - FAR * away - if (speed == 1.0 || near != null) 0f else OTHER_SPEED
            }
            val best = score.indices.maxBy { score[it] }
            val next = score.indices.maxOf { if (abs(it - best) > 2 * GRID) score[it] else Float.NEGATIVE_INFINITY }
            Timing(speed, at + reach - best.toDouble() / GRID + EARLY, score[best], score[best] - next)
        }.sortedByDescending { it.score }
        val best = found[0]
        // another speed that puts the same lines here isn't another answer
        val rival = found.drop(1).filter { abs((middle - it.shift) / it.speed - (middle - best.shift) / best.speed) > 1.5 }.maxOfOrNull { it.score }
        return if (rival == null) best else best.copy(lead = min(best.lead, best.score - rival))
    }

    /** The detector's [n] answers, one every 32 ms, on the grid used here. */
    fun grid(answers: FloatArray, n: Int): FloatArray {
        val each = GRID * SpeechDetector.CHUNK / SpeechDetector.RATE.toDouble()   // an answer, in moments
        return FloatArray((n * each).toInt()) { i ->
            val at = (i / each - 0.5).coerceIn(0.0, n - 1.0); val a = at.toInt(); val b = min(a + 1, n - 1)
            (answers[a] + (answers[b] - answers[a]) * (at - a)).toFloat()
        }
    }

    /** What is looked for: a stretch of film, less its average. */
    private class Pattern(x: FloatArray) {
        private val shape: FloatArray; private val spread: Float
        init {
            val mean = x.average().toFloat()
            shape = FloatArray(x.size) { x[it] - mean }
            spread = sqrt(shape.fold(0f) { s, v -> s + v * v } / x.size) + 1e-6f
        }
        /** How alike it is to [other] from each of its moments on: 1 is the same. */
        fun along(other: FloatArray): FloatArray {
            val n = shape.size
            var sum = 0.0; var squares = 0.0
            for (i in 0 until n) { sum += other[i]; squares += other[i] * other[i] }
            return FloatArray(other.size - n + 1) { at ->
                if (at > 0) {
                    val gone = other[at - 1].toDouble(); val new = other[at + n - 1].toDouble()
                    sum += new - gone; squares += new * new - gone * gone
                }
                var same = 0f; var same2 = 0f; var i = 0
                while (i < n - 1) { same += shape[i] * other[at + i]; same2 += shape[i + 1] * other[at + i + 1]; i += 2 }
                if (i < n) same += shape[i] * other[at + i]
                val mean = sum / n
                // hardly any lines there: then a little likeness says little
                (same + same2) / n / (max(sqrt(max(squares / n - mean * mean, 0.0)), 0.12).toFloat() * spread)
            }
        }
    }

    private fun smooth(x: FloatArray, seconds: Double): FloatArray {
        val half = ceil(4 * seconds * GRID).toInt()
        val bell = FloatArray(2 * half + 1) { exp(-((it - half) / (seconds * GRID)).let { d -> d * d } / 2).toFloat() }
        val all = bell.sum()
        return FloatArray(x.size) { i ->
            var s = 0f
            for (k in max(0, half - i) until min(bell.size, x.size - i + half)) s += bell[k] * x[i + k - half]
            s / all
        }
    }
}

/** Decides when an answer is good enough: at once if nothing else comes near, otherwise when more of the film says the same. */
class SubtitleJudge(private val lines: Lines, private val near: Timing? = null) {
    private var before: Timing? = null

    /** The timing, once it's sure. [voice] is everything heard since [from], more with every call. */
    fun next(voice: FloatArray, from: Double): Timing? {
        val seconds = voice.size / SubtitleMatch.GRID
        val t = SubtitleMatch.find(voice, from, lines, near, if (near == null) 90 else 15) ?: return null
        // where the lines heard now are: two speeds can agree here and not elsewhere
        val here = (from + seconds / 2.0 - t.shift) / t.speed
        val again = before?.let { abs(it.of(here) - t.of(here)) < 0.6 } == true
        before = t.takeIf { it.lead >= 0.05f && it.score > 0.25f }
        // two or three lines fit many places
        if (t.score <= 0.3f || lines.between((from - t.shift) / t.speed, (from + seconds - t.shift) / t.speed) < FEW) return null
        return t.takeIf { it.lead >= SURE || again && it.lead >= if (seconds < 90) 0.12f else 0.08f }
    }
    private companion object { const val SURE = 0.22f; const val FEW = 8 }
}
