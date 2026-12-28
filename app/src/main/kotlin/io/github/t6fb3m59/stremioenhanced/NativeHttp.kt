package io.github.t6fb3m59.stremioenhanced

import android.util.Base64
import okhttp3.Call
import okhttp3.Callback
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit

/** Requests the page's plugins may not make themselves (see web/src/host/fetch.ts). No cookies are kept or sent. */
class NativeHttp(private val userAgent: String) {
    private val client = OkHttpClient.Builder().callTimeout(2, TimeUnit.MINUTES).build()
    private val manual = client.newBuilder().followRedirects(false).followSslRedirects(false).build()
    private val calls = ConcurrentHashMap<Int, Call>()

    fun fetch(o: JSONObject, done: (JSONObject?, String?) -> Unit) {
        val id = o.getInt("id")
        val method = o.getString("method")
        val request = Request.Builder().url(o.getString("url")).header("User-Agent", userAgent).header("Origin", ORIGIN)
        var type: String? = null
        val headers = o.getJSONArray("headers")
        for (i in 0 until headers.length()) {
            val (name, value) = headers.getJSONArray(i).let { it.getString(0) to it.getString(1) }
            if (name.lowercase() in DROPPED) continue
            if (name.equals("content-type", true)) type = value
            request.header(name, value)
        }
        val bytes = if (o.isNull("body")) null else Base64.decode(o.getString("body"), Base64.DEFAULT)
        // the type is already a header: set on the body, OkHttp would rewrite it
        val body = bytes?.toRequestBody() ?: if (method in NEEDS_BODY) ByteArray(0).toRequestBody() else null
        request.method(method, body)
        type?.let { request.header("Content-Type", it) }

        val call = (if (o.optBoolean("follow", true)) client else manual).newCall(request.build())
        calls[id] = call
        call.enqueue(object : Callback {
            override fun onFailure(call: Call, e: IOException) { calls.remove(id); done(null, e.message ?: "network error") }
            override fun onResponse(call: Call, response: Response) {
                val result = runCatching { response.use(::describe) }
                calls.remove(id)
                done(result.getOrNull(), result.exceptionOrNull()?.let { it.message ?: "network error" })
            }
        })
    }

    fun abort(id: Int) { calls.remove(id)?.cancel() }

    private fun describe(r: Response): JSONObject {
        val source = r.body.source()
        if (source.request(MAX_BODY + 1)) throw IOException("the answer is too large")
        val headers = JSONArray()
        r.headers.forEach { (name, value) -> if (!name.equals("set-cookie", true)) headers.put(JSONArray().put(name).put(value)) }
        return JSONObject().put("url", r.request.url.toString()).put("status", r.code).put("statusText", r.message)
            .put("headers", headers).put("body", Base64.encodeToString(source.readByteArray(), Base64.NO_WRAP))
    }

    private companion object {
        const val ORIGIN = "https://web.stremio.com"
        const val MAX_BODY = 64L * 1024 * 1024
        val DROPPED = setOf("cookie", "host", "origin", "user-agent", "content-length", "accept-encoding", "connection")
        val NEEDS_BODY = setOf("POST", "PUT", "PATCH")
    }
}
