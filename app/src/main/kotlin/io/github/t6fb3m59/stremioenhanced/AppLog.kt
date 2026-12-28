package io.github.t6fb3m59.stremioenhanced

import android.content.ContentProvider
import android.content.ContentValues
import android.content.Context
import android.database.MatrixCursor
import android.net.Uri
import android.os.Build
import android.os.ParcelFileDescriptor
import android.provider.OpenableColumns
import java.io.File

/** The app's own log, for bug reports. Stream and addon addresses can hold account keys, so every address is taken out. */
object AppLog {
    const val FILE = "stremio-enhanced-log.txt"
    // also inside other addresses, where the colon is %3A or %253A
    private val ADDRESS = Regex("""\b(?:https?|wss?|stremio|magnet|rtsp|rtmp)(?::|%(?:25)*3A)[^\s"'<>)\]]+""", RegexOption.IGNORE_CASE)
    private val IPV4 = Regex("""\b(?:\d{1,3}\.){3}\d{1,3}\b""")
    private val IPV6 = Regex("""(?<![\w:])(?:[0-9a-f]{1,4}:){3,7}[0-9a-f]{1,4}(?![\w:])|""" +
        """(?<![\w:])(?:[0-9a-f]{1,4}:){1,6}:(?:[0-9a-f]{1,4}(?::[0-9a-f]{1,4})*)?""", RegexOption.IGNORE_CASE)
    private val SECRET = Regex("""(?i)\b(authkey|token|apikey|api_key|password|authorization|bearer|code)(["']?\s*[:=]\s*["']?|\s+)[^\s"',}&]+""")

    fun clean(text: String) = text.replace(ADDRESS, "<address>").replace(IPV4, "<ip>").replace(IPV6, "<ipv6>").replace(SECRET, "$1$2<removed>")

    fun write(context: Context): File {
        val log = ProcessBuilder("logcat", "-d", "-t", "3000", "--pid=${android.os.Process.myPid()}").redirectErrorStream(true).start()
            .inputStream.bufferedReader().readText()
        val server = File(context.filesDir, ServerService.LOG).takeIf(File::exists)?.readText().orEmpty()
        val webView = androidx.webkit.WebViewCompat.getCurrentWebViewPackage(context)?.versionName
        val about = "Stremio Enhanced Android ${BuildConfig.VERSION_NAME}, Android ${Build.VERSION.RELEASE}, " +
            "${Build.SUPPORTED_ABIS.first()}, WebView $webView"
        return File(context.cacheDir, FILE).apply {
            writeText("$about\n\n" + clean(log) + "\n--- streaming server\n" + clean(server))
        }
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
