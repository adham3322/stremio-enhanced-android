package io.github.t6fb3m59.stremioenhanced

import android.content.Context
import dev.jdtech.mpv.MPVLib
import java.io.File
import java.io.RandomAccessFile

/** What there is to listen to: the film's address, and which of its sound tracks. */
data class Film(val address: String, val track: String, val length: Double)

/**
 * Listens to a part of the film, apart from the one that plays: a second mpv without a picture writes its sound into a file as fast
 * as it comes in, and [detector] says where people talk. On one thread only.
 */
class FilmEars(private val context: Context, private val detector: SpeechDetector) {
    private val file = File(context.cacheDir, "listening.pcm")

    /**
     * From second [from] on, for at most [seconds]. [heard] gets everything so far, [SubtitleMatch.GRID] times a second, whenever one of
     * [stops] (in seconds) is reached, and says whether that's enough. [goOn] is asked all the time. Returns whether anything came in.
     */
    fun listen(film: Film, from: Double, stops: List<Int>, goOn: () -> Boolean, heard: (FloatArray) -> Boolean): Boolean {
        file.delete()
        val mpv = MPVLib.create(context) ?: return false
        try {
            mapOf(
                "config" to "no", "vo" to "null", "vid" to "no", "sid" to "no", "aid" to film.track, "audio-display" to "no",
                "ao" to "pcm", "ao-pcm-file" to file.path, "ao-pcm-waveheader" to "no",
                "audio-format" to "s16", "audio-samplerate" to "${SpeechDetector.RATE}", "audio-channels" to "mono",
                "start" to "$from", "length" to "${stops.last() + 1}", "hr-seek" to "yes",
                "cache" to "yes", "demuxer-max-bytes" to "${8 * 1024 * 1024}", "demuxer-max-back-bytes" to "0",
                "tls-verify" to "yes", "tls-ca-file" to File(context.filesDir, "cacert.pem").path,
                "input-default-bindings" to "no", "osc" to "no", "ytdl" to "no", "load-scripts" to "no", "idle" to "yes",
            ).forEach { (k, v) -> mpv.setOptionString(k, v) }
            mpv.init()
            mpv.requestLogMessages("no")   // what matters is whether sound comes
            mpv.command(arrayOf("loadfile", film.address))
            return follow(mpv, stops, goOn, heard)
        } finally {
            mpv.destroy()
            file.delete()
        }
    }

    private fun follow(mpv: MPVLib, stops: List<Int>, goOn: () -> Boolean, heard: (FloatArray) -> Boolean): Boolean {
        detector.reset()
        val voice = FloatArray(stops.last() * SpeechDetector.RATE / SpeechDetector.CHUNK + 1)
        val bytes = ByteArray(2 * SpeechDetector.CHUNK); val sound = ShortArray(SpeechDetector.CHUNK)
        var n = 0; var stop = 0; var quiet = 0; var over = false
        var input: RandomAccessFile? = null
        try {
            while (goOn()) {
                if (input == null && file.exists()) input = RandomAccessFile(file, "r")
                if (input != null && input.length() - input.filePointer >= bytes.size) {
                    quiet = 0
                    input.readFully(bytes)
                    for (i in sound.indices) sound[i] = ((bytes[2 * i].toInt() and 255) or (bytes[2 * i + 1].toInt() shl 8)).toShort()
                    voice[n++] = detector.next(sound)
                    if (n < stops[stop] * SpeechDetector.RATE / SpeechDetector.CHUNK) continue
                    if (heard(SubtitleMatch.grid(voice, n)) || ++stop == stops.size) return true
                } else {
                    if (over) return n > 0
                    // a film that ends, or can't be opened, leaves mpv with nothing to do
                    over = quiet > 20 && mpv.getPropertyString("idle-active") == "yes"
                    if (++quiet > PATIENCE) return n > 0
                    Thread.sleep(100)
                }
            }
            return n > 0
        } finally { input?.close() }
    }

    private companion object { const val PATIENCE = 400 }   // tenths of a second without any sound: a very slow connection
}
