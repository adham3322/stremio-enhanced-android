package io.github.t6fb3m59.stremioenhanced

import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File
import java.io.IOException
import java.security.MessageDigest

/** Stremio's streaming server: closed source, so it's downloaded from Stremio, never shipped, and checked before it runs. */
class ServerScript(private val dir: File) {
    val file = File(dir, "server.js")
    val ready get() = file.exists() && File(dir, "version").let { it.exists() && it.readText() == VERSION }

    fun download(progress: (Int) -> Unit) {
        dir.mkdirs()
        val temp = File(dir, "server.js.part")
        val hash = MessageDigest.getInstance("SHA-256")
        OkHttpClient().newCall(Request.Builder().url(URL).build()).execute().use { r ->
            if (!r.isSuccessful) throw IOException("Stremio's download server answered ${r.code}")
            val size = r.body.contentLength()
            var got = 0L
            temp.outputStream().use { out ->
                val buf = ByteArray(64 * 1024)
                val input = r.body.byteStream()
                while (true) {
                    val n = input.read(buf)
                    if (n < 0) break
                    out.write(buf, 0, n); hash.update(buf, 0, n); got += n
                    if (size > 0) progress((got * 100 / size).toInt())
                }
            }
        }
        if (hash.digest().joinToString("") { "%02x".format(it) } != SHA256) {
            temp.delete()
            throw IOException("Stremio's server file isn't the one this version of the app was tested with")
        }
        if (!temp.renameTo(file)) throw IOException("Couldn't save the server")
        File(dir, "version").writeText(VERSION)
    }

    companion object {
        // pinned: it runs with the app's rights, so only the exact file that was tested may start
        const val VERSION = "4.20.17"
        private const val URL = "https://dl.strem.io/server/v$VERSION/android/server.js"
        private const val SHA256 = "0208e5a0cc7b6a7ec01307825daf9f3459e614b80ebbe84fe5489a49260a077e"
    }
}
