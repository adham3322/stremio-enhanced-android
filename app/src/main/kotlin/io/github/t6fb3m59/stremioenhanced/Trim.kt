package io.github.t6fb3m59.stremioenhanced

data class Size(val width: Int, val height: Int)

/** How to undo a decoder's padding, when mpv has squeezed all of it into the film's size. */
data class Trim(val crop: String, val stretch: Double) {
    companion object {
        /** Null when there's nothing to undo. */
        fun of(film: Size, buffer: Size): Trim? {
            if (film.width <= 0 || film.height <= 0 || film == buffer) return null
            if (buffer.width < film.width || buffer.height < film.height) return null
            val stretch = buffer.width.toDouble() / film.width * film.height / buffer.height
            return Trim("${kept(film.width, buffer.width)}x${kept(film.height, buffer.height)}+0+0", stretch)
        }

        // one less, or the edge blends with the padding next to it
        private fun kept(film: Int, buffer: Int) = if (film == buffer) film else (film.toLong() * film / buffer).toInt() - 1

        /** "16:9" or "1.85" as a number. Null for "no". */
        fun aspect(text: String): Double? {
            val parts = text.split(":").map { it.toDoubleOrNull() ?: return null }
            return (if (parts.size == 2) parts[0] / parts[1] else parts[0]).takeIf { it.isFinite() && it > 0 }
        }
    }
}
