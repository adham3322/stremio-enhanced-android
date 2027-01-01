package io.github.t6fb3m59.stremioenhanced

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
import javax.net.ssl.SSLException

/** Lists of releases, and their files, which have to match the hash GitHub gives for them. */
object GitHub {
    const val MAX_SIZE = 200_000_000L
    private val SHA256 = Regex("sha256:([0-9a-f]{64})")
    private val client by lazy { OkHttpClient.Builder().callTimeout(10, TimeUnit.MINUTES).build() }

    class Asset(val url: String, val sha256: String)

    /** The file called [name] of a [release], if it comes from [folder] and has a hash. */
    fun asset(release: JSONObject, name: String, folder: String): Asset? {
        val file = release.getJSONArray("assets").objects().find { it.getString("name") == name } ?: return null
        val hash = SHA256.matchEntire(file.optString("digest"))?.groupValues?.get(1) ?: return null
        val url = file.getString("browser_download_url").takeIf { it.startsWith(folder) } ?: return null
        return Asset(url, hash)
    }

    fun <T> get(url: String, read: (ResponseBody) -> T): T = try {
        client.newCall(Request.Builder().url(url).build()).execute().use { r ->
            if (r.code == 403 || r.code == 429) throw IOException("GitHub has had too many requests from your network. Try again in an hour.")
            if (!r.isSuccessful) throw IOException("GitHub answered ${r.code}")
            read(r.body)
        }
    } catch (e: IOException) {
        val offline = e is UnknownHostException || e is SocketException || e is InterruptedIOException || e is ProtocolException || e is SSLException
        throw if (offline) IOException("GitHub can't be reached, or the connection dropped. Try again when you're online.", e) else e
    }

    fun download(asset: Asset, to: File, progress: (Int) -> Unit) = get(asset.url) { body ->
        val hash = MessageDigest.getInstance("SHA-256")
        val size = body.contentLength()
        var got = 0L
        var said = -1
        to.outputStream().use { out ->
            body.byteStream().pieces { buf, n ->
                out.write(buf, 0, n); hash.update(buf, 0, n); got += n
                if (got > MAX_SIZE) throw IOException("The download is far too big")
                val percent = if (size > 0) (got * 100 / size).toInt() else said
                if (percent != said) { said = percent; progress(percent) }
            }
        }
        if (hash.digest().joinToString("") { "%02x".format(it) } != asset.sha256) throw IOException("The download is damaged")
    }
}

internal fun JSONArray.objects(): List<JSONObject> = List(length(), ::getJSONObject)
internal inline fun InputStream.pieces(use: (ByteArray, Int) -> Unit) {
    val buf = ByteArray(64 * 1024)
    while (true) { val n = read(buf); if (n < 0) break; use(buf, n) }
}
