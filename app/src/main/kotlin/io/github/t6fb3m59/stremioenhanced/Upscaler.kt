package io.github.t6fb3m59.stremioenhanced

import kotlin.math.max
import kotlin.math.min

/** Makes a small film sharper on a larger screen, with FSRCNNX: a neural network that doubles the picture, in two sizes (assets/shaders). */
enum class Upscaler(val file: String?) {
    OFF(null),
    SMALL("fsrcnnx-x2-8.glsl"),

    /** More than three times the work of [SMALL]. */
    LARGE("fsrcnnx-x2-16.glsl");

    val lighter get() = if (this == LARGE) SMALL else OFF
    val id get() = name.lowercase()

    companion object {
        fun of(id: String) = entries.firstOrNull { it.id == id } ?: throw IllegalArgumentException("no such upscaler: $id")

        // about 720p, with room for odd shapes
        private const val MOST_FOR_LARGE = 1_000_000

        // the shaders do nothing below this (their WHEN lines): there is too little to add
        const val LEAST = 1.3

        /**
         * What a [film] gets on a [screen], when [wanted] is chosen. A film about as large as the screen gets none: even an idle shader
         * makes mpv draw the slow way, which a TV box notices in 4K. A size mpv doesn't know yet is 0. [exact]: the user said so,
         * and large films get the large network as well.
         */
        fun pick(wanted: Upscaler, film: Size, screen: Size, exact: Boolean = false): Upscaler {
            if (wanted == OFF || film.width <= 0 || film.height <= 0 || screen.width <= 0 || screen.height <= 0) return OFF
            // the film is watched lying down, whichever way the phone is held now
            val long = max(screen.width, screen.height).toDouble()
            val short = min(screen.width, screen.height).toDouble()
            return when {
                min(long / film.width, short / film.height) <= LEAST -> OFF
                wanted == LARGE && !exact && film.width * film.height > MOST_FOR_LARGE -> SMALL
                else -> wanted
            }
        }

        const val SHARPEN = "sharpen.glsl"

        /**
         * How much of the sharpness that is [wanted], in percent, a [film] gets on a [screen]. None if it's larger than the screen: made
         * smaller, it's as sharp as it gets, and this would be the most work of all.
         */
        fun sharpness(wanted: Int, film: Size, screen: Size, exact: Boolean = false): Int {
            if (wanted <= 0 || film.width <= 0 || film.height <= 0 || screen.width <= 0 || screen.height <= 0) return 0
            val long = max(screen.width, screen.height).toDouble()
            val short = min(screen.width, screen.height).toDouble()
            return if (!exact && min(long / film.width, short / film.height) < 0.9) 0 else min(wanted, 100)
        }

        /** The sharpening shader's [text] for so many [percent]. [half]: only the right half, and [alone]: no upscaler has put the halves side by side. */
        fun sharpen(text: String, percent: Int, half: Boolean, alone: Boolean): String {
            fun fill(name: String, was: String, value: String, to: String): String {
                check(Regex("(?m)^#define $name $was$").findAll(to).count() == 1) { "the shader has no $name" }
                return to.replace("#define $name $was", "#define $name $value")
            }
            return fill("COMPARE", "0", if (!half) "0" else if (alone) "2" else "1", fill("STRENGTH", "0.0", "${percent / 100}.${"%02d".format(java.util.Locale.ROOT, percent % 100)}", text))
        }

        /**
         * A shader's [text] for comparing: both halves of the screen show the middle of the film, the left one as it was, with a line between
         * them. The colours are a picture of their own, half as large, which moves along: in whole points of both.
         */
        fun split(text: String): String {
            val last = Regex("""(?m)^//!DESC aggregation\n//!BIND SUBCONV1\nvec4 hook\(\)\n\{\nvec2 fcoord = fract\(SUBCONV1_pos \* SUBCONV1_size\);\nvec2 base = SUBCONV1_pos """)
            check(last.findAll(text).count() == 1) { "the shader has no last step" }
            return last.replace(text, """//!DESC aggregation
                |//!BIND SUBCONV1
                |//!BIND LUMA
                |vec4 hook()
                |{
                |float x = SUBCONV1_pos.x;
                |float quarter = floor(SUBCONV1_size.x / 8.0) * 2.0 * SUBCONV1_pt.x;
                |vec2 moved = vec2(x < 0.5 ? x + quarter : x - quarter, SUBCONV1_pos.y);
                |if (abs(x - 0.5) < 0.0008) return vec4(0.9, 0.0, 0.0, 1.0);
                |if (x < 0.5) return vec4(LUMA_tex(moved).x, 0.0, 0.0, 1.0);
                |vec2 fcoord = fract(moved * SUBCONV1_size);
                |vec2 base = moved """.trimMargin()) + """
                |
                |//!HOOK CHROMA
                |//!DESC comparing
                |//!BIND CHROMA
                |vec4 hook()
                |{
                |float quarter = floor(CHROMA_size.x / 4.0) * CHROMA_pt.x;
                |return CHROMA_tex(vec2(CHROMA_pos.x < 0.5 ? CHROMA_pos.x + quarter : CHROMA_pos.x - quarter, CHROMA_pos.y));
                |}
                |""".trimMargin()
        }

        /**
         * How many lines to draw when [wanted] are chosen and the [screen] has so many: with the automatic limits never more than it
         * shows, since Android makes the picture smaller again.
         */
        fun lines(wanted: Int, screen: Int, exact: Boolean) = if (exact || screen <= 0) wanted else min(wanted, screen)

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
