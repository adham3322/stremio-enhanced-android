package io.github.t6fb3m59.stremioenhanced

import java.util.Locale

/**
 * Makes talk in films clearer. First it finds the voices: in surround sound they have a channel of their own, and in stereo they are
 * what both sides share (FFmpeg's dialoguenhance). RNNoise, a small network, then takes out what isn't a voice. What's left is put
 * back over the film, and everything else turned down.
 *
 * [rest] and [centre] are what stays of the other sound and of the voices' own channel, and [voice] is how much of the clean voice
 * comes on top: for stereo, and for surround.
 */
enum class ClearSpeech(val id: Int, private val rest: Double, private val voice: Double, private val restAround: Double, private val centre: Double, private val voiceAround: Double) {
    OFF(0, 1.0, 0.0, 1.0, 1.0, 0.0),
    LOW(1, 0.7, 0.45, 0.7, 0.6, 0.6),
    MEDIUM(2, 0.45, 0.75, 0.5, 0.35, 0.9),
    HIGH(3, 0.25, 0.95, 0.35, 0.2, 1.0);

    /** What mpv does to sound with so many [channels]. [network] is RNNoise's file. */
    fun filter(channels: Int, network: String): String {
        if (this == OFF) return ""
        // quiet lines come up to the loud ones
        val even = if (this == HIGH) ",acompressor=threshold=0.03:ratio=2.2:attack=8:release=220:makeup=2:knee=4" else ""
        val clean = "arnndn=m=$network$even[v]"
        // the network needs 10 ms, so the rest waits for it
        val (graph, late) = when {
            channels >= 6 -> ("aresample=48000,aformat=channel_layouts=5.1,asplit[a][b];[a]pan=mono|c0=c2,$clean;[b]adelay=480S:all=1[d];[d][v]amerge=inputs=2," +
                "pan=5.1|" + (0..5).joinToString("|") { if (it == 2) "c2=${n(centre)}*c2+${n(voiceAround)}*c6" else "c$it=${n(restAround)}*c$it" }) to 480
            channels == 1 -> "aresample=48000,asplit[a][b];[a]$clean;[b]adelay=480S:all=1[d];[d][v]amix=inputs=2:normalize=0:weights=${n(rest)} ${n(voice)}" to 480
            else -> ("aresample=48000,aformat=channel_layouts=stereo,dialoguenhance=original=1:enhance=3:voice=16,asplit[a][b];[a]pan=mono|c0=$SHARED*c2,$clean;" +
                "[b]adelay=480S:all=1[d];[d][v]amerge=inputs=2,pan=stereo|" + (0..1).joinToString("|") { "c$it=${n(rest)}*c$it+${n(voice)}*c3" }) to 480 + 1536
        }
        // all of it late by as much: the times are set right, so the voices stay with the lips
        return "lavfi=[$graph,alimiter=limit=0.95:level=0:attack=5:release=60,asetpts=PTS-${n((late + 240) / 48000.0)}/TB]"
    }

    companion object {
        const val NETWORK = "rnnoise.rnnn"
        private const val SHARED = "0.191"   // dialoguenhance hands the voices over 14 dB louder than they were
        fun of(id: Int) = entries.firstOrNull { it.id == id } ?: throw IllegalArgumentException("no such level: $id")
        private fun n(x: Double) = "%.4f".format(Locale.ROOT, x).trimEnd('0').trimEnd('.')
    }
}
