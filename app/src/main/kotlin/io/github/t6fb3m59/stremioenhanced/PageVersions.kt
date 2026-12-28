package io.github.t6fb3m59.stremioenhanced

import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.ResponseBody
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.io.InterruptedIOException
import java.net.ProtocolException
import java.net.SocketException
import java.net.UnknownHostException
import java.security.MessageDigest
import java.util.concurrent.TimeUnit
import java.util.zip.ZipInputStream
import javax.net.ssl.SSLException

/**
 * Stremio's page is normally the newest, straight from Stremio. Here an earlier one can take its place:
 * [dir] holds the files Stremio published with that release, and they answer instead of its website.
 */
class PageVersions(private val dir: File) {
    class Release(val version: String, val date: String, val url: String, val sha256: String)

    private val list = File(dir, "releases.json")
    private val next = File(dir, "next")
    private val current = File(dir, "current")

    /** The version in use, or null for the newest. */
    @Volatile var chosen: String? = File(dir, "version").takeIf { it.exists() && File(current, INDEX).exists() }?.readText()
        private set

    /** The last list stands in when GitHub can't be reached or has had enough: it counts requests per address, and a VPN shares one. */
    fun releases(): List<Release> = try {
        val text = get(LIST) { it.string() }
        parse(text).also { dir.mkdirs(); list.writeText(text) }
    } catch (e: IOException) { known().ifEmpty { throw e } }

    private fun known() = if (list.exists()) parse(list.readText()) else emptyList()

    /** Leaves [version] in `next`. */
    fun download(version: String, progress: (Int) -> Unit) {
        val release = known().find { it.version == version } ?: releases().find { it.version == version }
            ?: throw IOException("Stremio $version can't be downloaded any more")
        val zip = File(dir, "page.zip")
        dir.mkdirs()
        try {
            get(release.url) { body ->
                val hash = MessageDigest.getInstance("SHA-256")
                val size = body.contentLength()
                var got = 0L
                zip.outputStream().use { out ->
                    body.byteStream().pieces { buf, n ->
                        out.write(buf, 0, n); hash.update(buf, 0, n); got += n
                        if (got > MAX_SIZE) throw IOException("The download is far too big")
                        if (size > 0) progress((got * 100 / size).toInt())
                    }
                }
                if (hash.digest().joinToString("") { "%02x".format(it) } != release.sha256) throw IOException("The download is damaged")
            }
            next.deleteRecursively()
            zip.inputStream().use { unpack(it, next) }
            if (!File(next, INDEX).exists()) throw IOException("The download has no page in it")
        } finally { zip.delete() }
    }

    /** Uses what [download] left, or the newest again with null. Takes effect with the next load. */
    fun use(version: String?) {
        chosen = null
        File(dir, "version").delete()
        current.deleteRecursively()
        if (version == null) return
        if (!next.renameTo(current)) throw IOException("Couldn't save the page")
        File(dir, "version").writeText(version)
        chosen = version
    }

    /** The answer to a request of the page, or null to let it through to the network. */
    fun answer(request: WebResourceRequest): WebResourceResponse? {
        if (chosen == null || request.url.scheme != "https" || request.url.host != HOST) return null
        val file = find(request.url.path.orEmpty()) ?: return notFound()
        val type = TYPES[file.extension] ?: "application/octet-stream"
        val text = type.startsWith("text/") || "json" in type
        return WebResourceResponse(type, if (text) "utf-8" else null, 200, "OK", mapOf("Cache-Control" to "no-cache"), file.inputStream())
    }

    /** Stremio's page keeps a copy of itself for later, and would bring the newest version back. */
    fun answerWorker(request: WebResourceRequest) = if (chosen != null && request.url.host == HOST) notFound() else null

    private fun <T> get(url: String, read: (ResponseBody) -> T): T = try {
        client.newCall(Request.Builder().url(url).build()).execute().use { r ->
            if (r.code == 403 || r.code == 429) throw IOException("GitHub has had too many requests from your network. Try again in an hour.")
            if (!r.isSuccessful) throw IOException("GitHub answered ${r.code}")
            read(r.body)
        }
    } catch (e: IOException) {
        val offline = e is UnknownHostException || e is SocketException || e is InterruptedIOException || e is ProtocolException || e is SSLException
        throw if (offline) IOException("GitHub can't be reached, or the connection dropped. Try again when you're online.", e) else e
    }

    private fun find(path: String): File? {
        val name = path.trimStart('/').ifEmpty { INDEX }
        if (name == WORKER) return null
        return File(current, name).takeIf { inside(current, it) && it.isFile }
    }

    private fun notFound() = WebResourceResponse("text/plain", "utf-8", 404, "Not Found", emptyMap(), "".byteInputStream())

    companion object {
        private const val HOST = "web.stremio.com"
        private const val INDEX = "index.html"
        private const val WORKER = "service-worker.js"
        private const val LIST = "https://api.github.com/repos/Stremio/stremio-web/releases?per_page=30"
        private const val FILES = "https://github.com/Stremio/stremio-web/releases/download/"
        private const val MAX_SIZE = 200_000_000L
        private const val SHOWN = 10
        // versions before this one can't read what newer ones saved, and don't start
        private const val OLDEST = "6.1.3"
        private val VERSION = Regex("""v(\d{1,4}\.\d{1,4}\.\d{1,4})""")
        private val SHA256 = Regex("sha256:([0-9a-f]{64})")
        private val TYPES = mapOf(
            "html" to "text/html", "js" to "text/javascript", "css" to "text/css", "json" to "application/json", "txt" to "text/plain",
            "wasm" to "application/wasm", "svg" to "image/svg+xml", "png" to "image/png", "jpg" to "image/jpeg", "webp" to "image/webp",
            "ico" to "image/x-icon", "ttf" to "font/ttf", "woff2" to "font/woff2",
        )

        private val client by lazy { OkHttpClient.Builder().callTimeout(10, TimeUnit.MINUTES).build() }

        fun parse(json: String): List<Release> = JSONArray(json).objects().mapNotNull { r ->
            val version = VERSION.matchEntire(r.getString("tag_name"))?.groupValues?.get(1) ?: return@mapNotNull null
            if (r.getBoolean("prerelease") || r.getBoolean("draft") || ServerScript.older(version, OLDEST)) return@mapNotNull null
            val file = r.getJSONArray("assets").objects().find { it.getString("name") == "stremio-web.zip" } ?: return@mapNotNull null
            val hash = SHA256.matchEntire(file.optString("digest"))?.groupValues?.get(1) ?: return@mapNotNull null
            val url = file.getString("browser_download_url").takeIf { it.startsWith(FILES) } ?: return@mapNotNull null
            Release(version, r.getString("published_at").take(10), url, hash)
        }.take(SHOWN)

        fun unpack(zip: InputStream, to: File) {
            var total = 0L
            ZipInputStream(zip).use { z ->
                generateSequence { z.nextEntry }.forEach { entry ->
                    val name = entry.name.removePrefix("build/")
                    // the maps are only for debugging, and half of it all
                    if (entry.isDirectory || name.endsWith(".map")) return@forEach
                    val file = File(to, name)
                    if (!inside(to, file)) throw IOException("The download has a file in the wrong place")
                    file.parentFile!!.mkdirs()
                    file.outputStream().use { out ->
                        z.pieces { buf, n ->
                            total += n
                            if (total > MAX_SIZE) throw IOException("The download is far too big")
                            out.write(buf, 0, n)
                        }
                    }
                }
            }
        }

        private fun inside(folder: File, file: File) = file.canonicalPath.startsWith(folder.canonicalPath + File.separator)
        private fun JSONArray.objects(): List<JSONObject> = List(length(), ::getJSONObject)
        private inline fun InputStream.pieces(use: (ByteArray, Int) -> Unit) {
            val buf = ByteArray(64 * 1024)
            while (true) { val n = read(buf); if (n < 0) break; use(buf, n) }
        }
    }
}
