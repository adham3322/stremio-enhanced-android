package io.github.t6fb3m59.stremioenhanced

import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File
import java.io.IOException
import java.security.MessageDigest
import java.util.concurrent.TimeUnit

/**
 * Stremio's streaming server: closed source, so it's downloaded from Stremio, never shipped.
 * [dir] holds the one in use, `next` a newer one for the next start, and `old` the one before.
 */
class ServerScript(private val dir: File) {
    private val next = File(dir, "next")
    private val old = File(dir, "old")
    private val bad = File(dir, "bad")       // versions that didn't work on this device, one per line
    private val works = File(dir, "works")   // the version that last came up

    val installed get() = versionIn(dir)
    val waiting get() = versionIn(next)
    val ready get() = installed?.let { !older(it, VERSION) } ?: false
    val proven get() = installed != null && works.exists() && works.readText() == installed

    fun markWorking() { installed?.let(works::writeText) }

    /** The version Stremio's desktop app uses now, if it's one to move to. */
    fun newest(): String? {
        val found = client.newCall(Request.Builder().url(NEWEST).build()).execute().use { r ->
            if (!r.isSuccessful) throw IOException("the version list answered ${r.code}")
            versionOf(r.peekBody(1000).string())
        } ?: throw IOException("the version list can't be read")
        val current = installed?.takeIf { !older(it, VERSION) } ?: VERSION
        return found.takeIf { older(current, it) && it !in badOnes() }
    }

    /** Leaves [version] in `next`. */
    fun download(version: String, progress: (Int) -> Unit) {
        next.deleteRecursively()
        next.mkdirs()
        val file = File(next, SCRIPT)
        val hash = MessageDigest.getInstance("SHA-256")
        val url = "https://dl.strem.io/server/v$version/android/server.js"
        client.newCall(Request.Builder().url(url).build()).execute().use { r ->
            if (!r.isSuccessful) throw IOException("Stremio's download server answered ${r.code}")
            val size = r.body.contentLength()
            var got = 0L
            file.outputStream().use { out ->
                val buf = ByteArray(64 * 1024)
                val input = r.body.byteStream()
                while (true) {
                    val n = input.read(buf)
                    if (n < 0) break
                    out.write(buf, 0, n); hash.update(buf, 0, n); got += n
                    if (got > MAX_SIZE) throw IOException("Stremio's server file is far too big")
                    if (size > 0) progress((got * 100 / size).toInt())
                }
            }
        }
        // Stremio publishes no hashes, so only the version this app was made with can be checked
        if (version == VERSION && hash.digest().joinToString("") { "%02x".format(it) } != SHA256) {
            throw IOException("Stremio's server file isn't the one this version of the app was made for")
        }
        File(next, "version").writeText(version)   // last: without it the folder doesn't count
    }

    fun useNext() {
        if (waiting == null) return
        if (installed != null) move(dir, old)
        move(next, dir)
    }

    fun dropNext() { next.deleteRecursively() }

    /** Goes back to the version before, or to none, and never takes this one again. False if it's the app's own version. */
    fun reject(): Boolean {
        val version = installed ?: return false
        if (version == VERSION) return false
        bad.appendText("$version\n")
        File(dir, "version").delete()
        if (versionIn(old).let { it != null && it !in badOnes() }) move(old, dir)
        return true
    }

    private fun badOnes() = if (bad.exists()) bad.readLines() else emptyList()

    private fun versionIn(folder: File) =
        File(folder, "version").takeIf { it.exists() && File(folder, SCRIPT).exists() }?.readText()

    private fun move(from: File, to: File) {
        to.mkdirs()
        File(to, "version").delete()
        for (name in listOf(SCRIPT, "version")) {
            if (!File(from, name).renameTo(File(to, name))) throw IOException("Couldn't save the server")
        }
    }

    companion object {
        // the fallback, and the oldest version the app still runs. Pinned, so there's always one that's known to work
        const val VERSION = "4.25.2"
        private const val SHA256 = "c01868c501462bf0d9cd1db23e2b38f76b528978f293fc445a368d202287cb0a"
        private const val SCRIPT = "server.js"
        private const val MAX_SIZE = 50_000_000L
        private const val NEWEST = "https://raw.githubusercontent.com/Stremio/stremio-shell/master/server-url.txt"
        private val ADDRESS = Regex("""https://dl\.strem\.io/server/v(\d{1,4}\.\d{1,4}\.\d{1,4})/desktop/server\.js""")

        // no redirects: the file comes from Stremio's own address or not at all
        private val client by lazy {
            OkHttpClient.Builder().followRedirects(false).callTimeout(5, TimeUnit.MINUTES).build()
        }

        fun versionOf(text: String) = ADDRESS.matchEntire(text.trim())?.groupValues?.get(1)

        fun older(a: String, b: String): Boolean {
            val (x, y) = listOf(a, b).map { v -> v.split(".").map { it.toIntOrNull() ?: 0 } }
            return x.zip(y).firstOrNull { (m, n) -> m != n }?.let { (m, n) -> m < n } ?: false
        }
    }
}
