package io.github.t6fb3m59.stremioenhanced

import android.content.Context
import android.content.pm.PackageManager
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.webkit.WebView
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.ScriptHandler
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONArray
import org.json.JSONObject

/** The channel to web/src/native.ts, for Stremio's own page only. */
class WebBridge(private val web: WebView, private val files: AppFiles, private val versions: PageVersions,
    private val handle: (method: String, args: JSONArray, reply: Reply) -> Unit) {
    fun interface Reply { fun send(value: Any?, error: String?) }

    private val main = Handler(Looper.getMainLooper())
    private val code = web.context.assets.open("enhanced.js").bufferedReader().readText()
    private var script: ScriptHandler? = null
    private var page: JavaScriptReplyProxy? = null
    private val early = mutableListOf<String>()   // events from before the page was listening

    init {
        WebViewCompat.addWebMessageListener(web, "__enhancedNative", ORIGINS) { _, message, _, isMainFrame, proxy ->
            if (!isMainFrame) return@addWebMessageListener
            if (page !== proxy) { page = proxy; early.forEach(proxy::postMessage); early.clear() }
            val m = JSONObject(message.data ?: return@addWebMessageListener)
            val id = m.getInt("id")
            val reply = Reply { value, error ->
                val o = JSONObject().put("id", id)
                if (error != null) o.put("e", error) else o.put("r", value ?: JSONObject.NULL)
                main.post { runCatching { proxy.postMessage(o.toString()) } }
            }
            try { handle(m.getString("m"), m.getJSONArray("a"), reply) } catch (e: Exception) {
                Log.w(TAG, "${m.optString("m")} failed", e)
                reply.send(null, e.message ?: e.javaClass.simpleName)
            }
        }
        refresh()
    }

    private fun device() = when {
        isTv(web.context) -> "tv"
        web.resources.configuration.smallestScreenWidthDp >= TABLET -> "tablet"
        else -> "phone"
    }

    /** Hands the page its code and files for the next load. */
    fun refresh() {
        val app = JSONObject().put("version", BuildConfig.VERSION_NAME).put("server", ServerControl.ADDRESS)
            .put("tests", BuildConfig.PAGE_DEBUGGING).put("device", device())
            .put("page", versions.chosen ?: "")
        val boot = JSONObject().put("files", JSONObject(files.readAll())).put("app", app)
        script?.remove()
        script = WebViewCompat.addDocumentStartJavaScript(web, "window.__enhancedBoot=$boot;\n$code", ORIGINS)
    }

    fun loading() { page = null }

    fun event(name: String, data: JSONObject) {
        val text = JSONObject().put("ev", name).put("d", data).toString()
        val p = page
        if (p == null) { if (name in KEPT) early += text } else p.postMessage(text)
    }
    fun link(url: String) {
        val text = JSONObject().put("ev", "link").put("d", url).toString()
        page?.postMessage(text) ?: early.add(text)
    }

    companion object {
        private const val TAG = "WebBridge"
        private val KEPT = setOf("server")
        fun isTv(context: Context) = context.packageManager.hasSystemFeature(PackageManager.FEATURE_LEANBACK)
        const val TABLET = 600   // dp, as Android itself draws the line
        val ORIGINS = setOf("https://web.stremio.com")
        val supported get() = listOf(WebViewFeature.WEB_MESSAGE_LISTENER, WebViewFeature.DOCUMENT_START_SCRIPT)
            .all(WebViewFeature::isFeatureSupported)
    }
}
