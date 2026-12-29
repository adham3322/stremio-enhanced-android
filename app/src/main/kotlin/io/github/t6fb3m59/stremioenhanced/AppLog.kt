package io.github.t6fb3m59.stremioenhanced

import android.content.ContentProvider
import android.content.ContentValues
import android.content.Context
import android.database.MatrixCursor
import android.net.Uri
import android.os.Build
import android.os.ParcelFileDescriptor
import android.provider.OpenableColumns
import android.util.Log
import java.io.File

/**
 * The app's own log, for bug reports: one tag, and every line says whose it is ("player: ...", "server: ...", "page: ...").
 * Stream and addon addresses can hold account keys, so every address is taken out.
 */
object AppLog {
    const val FILE = "stremio-enhanced-log.txt"
    private const val TAG = "StremioEnhanced"
    private const val LINES = 2000
    private val repeats = Repeats()

    fun info(who: String, text: String) = say(Log.INFO, who, text)
    fun warn(who: String, text: String) = say(Log.WARN, who, text)
    fun say(level: Int, who: String, text: String) {
        val line = repeats.next("$who: ${oneLine(clean(text), if (level < Log.WARN) 200 else 600)}", System.currentTimeMillis()) ?: return
        Log.println(level, TAG, line)
    }

    // also inside other addresses, where the colon is %3A or %253A
    private val ADDRESS = Regex("""(?:\b|(?<=%[0-9a-f]{2}))(?:https?|wss?|stremio|magnet|rtsps?|rtmps?|udp|ftps?)(?::|%(?:25)*3A)[^\s"'<>)\]]+""", RegexOption.IGNORE_CASE)
    private val TORRENT = Regex("""\b[0-9a-f]{40}\b""", RegexOption.IGNORE_CASE)   // says what was watched
    private val IPV4 = Regex("""\b(?:\d{1,3}\.){3}\d{1,3}\b""")
    private val IPV6 = Regex("""(?<![\w:])(?:[0-9a-f]{1,4}:){3,7}[0-9a-f]{1,4}(?![\w:])|""" +
        """(?<![\w:])(?:[0-9a-f]{1,4}:){1,6}:(?:[0-9a-f]{1,4}(?::[0-9a-f]{1,4})*)?""", RegexOption.IGNORE_CASE)
    private val SECRET = Regex("""(?i)\b(authkey|token|apikey|api_key|password|authorization|bearer|code)(["']?\s*[:=]\s*["']?|\s+)[^\s"',}&]+""")

    private val BREAK = Regex("""\s*\n\s*""")
    private val PID = Regex("""\(\s*\d+\)(?=: )""")

    fun clean(text: String) = text.replace(ADDRESS, "<address>").replace(TORRENT, "<torrent>").replace(IPV4, "<ip>").replace(IPV6, "<ipv6>").replace(SECRET, "$1$2<removed>")

    fun oneLine(text: String, most: Int) = text.trim().replace(BREAK, " | ").let { if (it.length > most) it.take(most) + "..." else it }

    fun write(context: Context): File {
        // Android gives an app only its own lines, also those from before a crash. Of the system's own chatter, only errors
        val log = ProcessBuilder("logcat", "-d", "-v", "time", "$TAG:V", "mpv:S", "*:E").redirectErrorStream(true).start()
            .inputStream.bufferedReader().useLines { it.toList() }.takeLast(LINES).joinToString("\n") { it.replace(PID, "") }
        val server = File(context.filesDir, ServerService.LOG).takeIf(File::exists)?.readText().orEmpty()
        val webView = androidx.webkit.WebViewCompat.getCurrentWebViewPackage(context)?.versionName
        val about = "Stremio Enhanced Android ${BuildConfig.VERSION_NAME}, Android ${Build.VERSION.RELEASE}, " +
            "${Build.MANUFACTURER} ${Build.MODEL}, ${Build.SUPPORTED_ABIS.first()}, WebView $webView"
        return File(context.cacheDir, FILE).apply {
            writeText("$about\n\n" + clean(log) + "\n--- streaming server\n" + clean(server))
        }
    }
}

/** The same line again within ten seconds is counted: only the 10th, the 100th and so on is written. */
class Repeats {
    private class Seen(val times: Int, val at: Long)
    private val seen = object : LinkedHashMap<String, Seen>(16, 0.75f, true) {
        override fun removeEldestEntry(eldest: Map.Entry<String, Seen>) = size > 50
    }

    @Synchronized fun next(line: String, now: Long): String? {
        val times = seen[line]?.takeIf { now - it.at < 10_000 }?.times?.plus(1) ?: 1
        seen[line] = Seen(times, now)
        return if (times == 1) line else if (times.toString().trimEnd('0') == "1") "$line ($times times)" else null
    }
}

/** Lets the app the log is shared with read that one file. */
class LogProvider : ContentProvider() {
    private val file get() = File(context!!.cacheDir, AppLog.FILE)
    override fun onCreate() = true
    override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor = ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY)
    override fun getType(uri: Uri) = "text/plain"
    override fun query(uri: Uri, p: Array<out String>?, s: String?, a: Array<out String>?, o: String?) =
        MatrixCursor(arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE)).apply { addRow(arrayOf<Any>(file.name, file.length())) }
    override fun insert(uri: Uri, values: ContentValues?): Uri? = null
    override fun update(uri: Uri, v: ContentValues?, s: String?, a: Array<out String>?) = 0
    override fun delete(uri: Uri, s: String?, a: Array<out String>?) = 0
}
