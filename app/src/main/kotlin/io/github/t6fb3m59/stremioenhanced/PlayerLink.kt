package io.github.t6fb3m59.stremioenhanced

import android.content.Intent
import android.net.Uri

/** Stremio's "Play in external player": intent://host/film.mkv#Intent;package=org.videolan.vlc;type=video;scheme=https;end */
object PlayerLink {
    data class Film(val address: String, val app: String?)

    private val LINK = Regex("""intent://([^#\s]+)#Intent;(.+;)end""")
    private val APP = Regex("""[A-Za-z0-9_]+(\.[A-Za-z0-9_]+)+""")
    private val LOCAL = Regex("""(127\.0\.0\.1|localhost)(:\d+)?/.*""")

    /** Only the film and the player count: the page could put anything else in such a link. */
    fun parse(link: String): Film? {
        val (place, rest) = LINK.matchEntire(link)?.destructured ?: return null
        val fields = rest.split(";").filter { "=" in it }.associate { it.substringBefore("=") to it.substringAfter("=") }
        val scheme = fields["scheme"]
        if (scheme != "http" && scheme != "https" || fields["type"]?.startsWith("video") != true) return null
        val app = fields["package"]
        if (app != null && !APP.matches(app)) return null
        // Stremio says https for everything, but the server on the phone has none
        return Film("${if (LOCAL.matches(place)) "http" else scheme}://$place", app)
    }

    fun intent(film: Film): Intent = Intent(Intent.ACTION_VIEW).setDataAndType(Uri.parse(film.address), "video/*").setPackage(film.app)
}
