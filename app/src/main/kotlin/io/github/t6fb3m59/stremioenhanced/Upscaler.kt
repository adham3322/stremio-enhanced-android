package io.github.t6fb3m59.stremioenhanced

import kotlin.math.max
import kotlin.math.min

/** Makes a small film sharper on a large screen, with a shader in mpv. Each level names its file in assets/shaders. */
enum class Upscaler(val file: String?) {
    OFF(null),

    /** MAKO Scaler: one quick pass, which works on what the hardware decoder hands over. */
    LIGHT("mako-scaler.glsl"),

    /** FSRCNNX: a small neural network. It needs the film's own brightness plane, so the decoder has to copy its frames. */
    BEST("fsrcnnx-x2-8.glsl");

    val lighter get() = if (this == BEST) LIGHT else OFF
    val id get() = name.lowercase()

    companion object {
        fun of(id: String) = entries.firstOrNull { it.id == id } ?: throw IllegalArgumentException("no such upscaler: $id")

        // about 720p, with room for odd shapes. Larger films are already sharp, and the network would be too slow for them
        private const val MOST_FOR_BEST = 1_000_000

        /**
         * What a [film] gets on a [screen], when [wanted] is chosen. A film as large as the screen gets none: even an idle shader
         * makes mpv draw the slow way, which a TV box notices in 4K. A size mpv doesn't know yet is 0. [exact]: the user said so,
         * and large films get the network as well.
         */
        fun pick(wanted: Upscaler, film: Size, screen: Size, exact: Boolean = false): Upscaler {
            if (wanted == OFF || film.width <= 0 || film.height <= 0 || screen.width <= 0 || screen.height <= 0) return OFF
            // the film is watched lying down, whichever way the phone is held now
            val long = max(screen.width, screen.height).toDouble()
            val short = min(screen.width, screen.height).toDouble()
            val scale = min(long / film.width, short / film.height)
            return when {
                scale < 1.05 -> OFF
                wanted == BEST && scale > 1.3 && (exact || film.width * film.height <= MOST_FOR_BEST) -> BEST
                else -> LIGHT
            }
        }

        /** MAKO Scaler's text with another sharpness, in percent. */
        fun sharpened(text: String, percent: Int): String {
            val line = Regex("""(?m)^#define SHARPNESS .*$""")
            check(line.containsMatchIn(text)) { "the shader has no sharpness" }
            return line.replace(text, "#define SHARPNESS ${percent / 100}.${"%02d".format(java.util.Locale.ROOT, percent % 100)}")
        }

        /**
         * How large to draw for a [target] of so many lines ("4K" is 2160), on a view of this size. Android fits it to the screen,
         * which on a TV can have more points than the apps on it see. Null is the view's own size, for a target of 0.
         */
        fun surface(view: Size, target: Int): Size? {
            val short = min(view.width, view.height)
            if (target !in 480..2160 || short <= 0 || target == short) return null
            fun fit(side: Int) = min(8192, (side.toLong() * target / short).toInt() / 2 * 2)
            return Size(fit(view.width), fit(view.height))
        }
    }
}

/** Notices when a device can't keep up with the upscaler: several frames a second left out, for some seconds on end. */
class SlowDrawing {
    private var last = -1
    private var slow = 0

    fun reset() { last = -1; slow = 0 }

    /** Asked once a second with how many frames were left out so far. True when it's time for something lighter. */
    fun next(dropped: Int): Boolean {
        val more = if (last < 0 || dropped < last) 0 else dropped - last
        last = dropped
        slow = if (more >= MANY) slow + 1 else max(0, slow - 1)
        if (slow < LONG) return false
        reset()
        return true
    }

    private companion object {
        const val MANY = 4   // frames in a second
        const val LONG = 5   // seconds
    }
}
