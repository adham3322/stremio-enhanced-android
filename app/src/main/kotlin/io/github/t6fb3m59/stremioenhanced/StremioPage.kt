package io.github.t6fb3m59.stremioenhanced

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Bitmap
import android.graphics.Color
import android.net.Uri
import android.os.Message
import android.util.Log
import android.view.View
import android.webkit.ConsoleMessage
import android.webkit.RenderProcessGoneDetail
import android.webkit.ServiceWorkerClient
import android.webkit.ServiceWorkerController
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient

/** The web view with Stremio's page. What it can't do by itself goes to [host]. */
@SuppressLint("SetJavaScriptEnabled", "ViewConstructor")
class StremioPage(context: Context, private val versions: PageVersions, private val host: Host) : WebView(context) {
    interface Host {
        fun onLoading()
        fun onLoaded()
        fun onLoadFailed()
        /** The page's process ran out of memory or crashed. */
        fun onCrashed()
        fun openOutside(url: String)
        /** False when there's nothing to pick a file with. */
        fun pickFile(type: String, done: ValueCallback<Array<Uri>>): Boolean
    }

    init {
        setWebContentsDebuggingEnabled(BuildConfig.PAGE_DEBUGGING)
        setBackgroundColor(Color.TRANSPARENT)
        overScrollMode = View.OVER_SCROLL_NEVER
        isVerticalScrollBarEnabled = false
        settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            useWideViewPort = true
            textZoom = 100
            mediaPlaybackRequiresUserGesture = false
            setSupportMultipleWindows(true)
            // plugins open pages after their own requests, when the tap is long over
            javaScriptCanOpenWindowsAutomatically = true
            allowFileAccess = false
            allowContentAccess = false
            // streaming servers on the home network are plain http
            mixedContentMode = WebSettings.MIXED_CONTENT_ALWAYS_ALLOW
        }
        ServiceWorkerController.getInstance().setServiceWorkerClient(object : ServiceWorkerClient() {
            override fun shouldInterceptRequest(request: WebResourceRequest) = versions.answerWorker(request)
        })
        webViewClient = PageClient()
        webChromeClient = ChromeClient()
    }

    private inner class PageClient : WebViewClient() {
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            if (!request.isForMainFrame || "${request.url.scheme}://${request.url.host}" in WebBridge.ORIGINS) return false
            host.openOutside(request.url.toString())
            return true
        }
        override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest) = versions.answer(request)
        override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) = host.onLoading()
        override fun onPageFinished(view: WebView, url: String) = host.onLoaded()
        override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
            if (!request.isForMainFrame) return
            AppLog.warn("page", "didn't load: ${error.description}")
            host.onLoadFailed()
        }
        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            AppLog.warn("page", if (detail.didCrash()) "crashed" else "closed by Android to free memory")
            host.onCrashed()
            return true
        }
    }

    private inner class ChromeClient : WebChromeClient() {
        override fun onCreateWindow(view: WebView, dialog: Boolean, gesture: Boolean, result: Message): Boolean {
            (result.obj as WebViewTransport).webView = WebView(context).apply { webViewClient = NewWindowClient() }
            result.sendToTarget()
            return true
        }
        override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams) =
            host.pickFile(params.acceptTypes.firstOrNull { "/" in it } ?: "*/*", callback)
        override fun onConsoleMessage(m: ConsoleMessage): Boolean {
            val level = when (m.messageLevel()) {
                ConsoleMessage.MessageLevel.ERROR -> Log.ERROR
                ConsoleMessage.MessageLevel.WARNING -> Log.WARN
                ConsoleMessage.MessageLevel.DEBUG -> Log.DEBUG
                else -> Log.INFO
            }
            val text = m.message()
            // the app's own lines (web/src/log.ts)
            if (text.startsWith(OWN)) AppLog.say(level, "app", text.removePrefix(OWN))
            else {
                val file = m.sourceId().substringBefore('?').substringAfterLast('/')
                // "%c" and what follows the text are only colours
                AppLog.say(level, "page", text.replace("%c", "").replace(COLOURS, "") +
                    if (level >= Log.WARN && file.isNotEmpty()) " ($file:${m.lineNumber()})" else "")
            }
            return true
        }
        override fun getDefaultVideoPoster(): Bitmap = Bitmap.createBitmap(1, 1, Bitmap.Config.ALPHA_8)
    }

    /** window.open and target=_blank: a throwaway view, only to learn the address. */
    private inner class NewWindowClient : WebViewClient() {
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            host.openOutside(request.url.toString())
            view.post { view.destroy() }
            return true
        }
        // unanswered, Android closes the whole app
        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            view.destroy()
            return true
        }
    }

    private companion object {
        const val OWN = "[Android] "
        val COLOURS = Regex("""\s(?:background|color|font-[a-z]+): [^"\n]*;?$""", RegexOption.MULTILINE)
    }
}
