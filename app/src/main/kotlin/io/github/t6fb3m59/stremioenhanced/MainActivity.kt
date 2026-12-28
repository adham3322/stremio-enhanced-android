package io.github.t6fb3m59.stremioenhanced

import android.annotation.SuppressLint
import android.app.PictureInPictureParams
import android.content.ActivityNotFoundException
import android.content.BroadcastReceiver
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ActivityInfo
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Color
import android.icu.util.ULocale
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaMetadata
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.net.ConnectivityManager
import android.net.Network
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Message
import android.os.SystemClock
import android.provider.OpenableColumns
import android.provider.Settings
import android.util.Rational
import android.view.KeyEvent
import android.view.SurfaceView
import android.view.View
import android.view.ViewGroup
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.WindowManager
import android.webkit.RenderProcessGoneDetail
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.FrameLayout
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import kotlin.concurrent.thread
import org.json.JSONArray
import org.json.JSONObject

/** One screen: mpv's picture, with Stremio's page on top of it. */
class MainActivity : ComponentActivity() {
    private lateinit var root: FrameLayout
    private lateinit var web: WebView
    private lateinit var bridge: WebBridge
    private lateinit var player: MpvPlayer
    private lateinit var http: NativeHttp
    private lateinit var files: AppFiles
    private lateinit var server: ServerControl
    private lateinit var session: MediaSession
    private lateinit var audio: AudioManager
    private var notice: View? = null
    private var failed = false   // the last load didn't get through
    private val online = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) = retry()
        // a sleeping phone blocks the network without losing it
        override fun onBlockedStatusChanged(network: Network, blocked: Boolean) { if (!blocked) retry() }
    }
    private var ready = false

    private var inPlayer = false
    private var landscape = true
    private var pipAllowed = true
    private var background = false
    private var active = false      // a file is loaded
    private var forced: Boolean? = null   // the player's fullscreen button, until you leave the player
    private var resumeOnFocus = false
    private var pickedType = "plugin"

    private val focus: AudioFocusRequest by lazy {
        AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
            .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MOVIE).build())
            .setOnAudioFocusChangeListener { change ->
                when (change) {
                    AudioManager.AUDIOFOCUS_LOSS -> { resumeOnFocus = false; setPaused(true) }
                    AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> { resumeOnFocus = !player.paused; setPaused(true) }
                    AudioManager.AUDIOFOCUS_GAIN -> if (resumeOnFocus) { resumeOnFocus = false; setPaused(false) }
                }
            }.build()
    }

    private val pickMod = registerForActivityResult(ActivityResultContracts.OpenDocument()) { it?.let(::addMod) }
    private var fileChooser: ValueCallback<Array<Uri>>? = null
    private val pickFile = registerForActivityResult(ActivityResultContracts.GetContent()) {
        fileChooser?.onReceiveValue(if (it == null) null else arrayOf(it)); fileChooser = null
    }
    private val askNotifications = registerForActivityResult(ActivityResultContracts.RequestPermission()) {}

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge(SystemBarStyle.dark(Color.TRANSPARENT), SystemBarStyle.dark(Color.TRANSPARENT))
        volumeControlStream = AudioManager.STREAM_MUSIC
        root = FrameLayout(this)
        setContentView(root)
        // the page stays clear of the system bars and the keyboard; the player uses the whole screen
        ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            val keyboard = insets.getInsets(WindowInsetsCompat.Type.ime())
            if (inPlayer || isInPictureInPictureMode) v.setPadding(0, 0, 0, keyboard.bottom)
            else v.setPadding(bars.left, bars.top, bars.right, maxOf(bars.bottom, keyboard.bottom))
            WindowInsetsCompat.CONSUMED
        }
        if (WebView.getCurrentWebViewPackage() == null || !WebBridge.supported) {
            showNotice(R.string.old_webview_title, R.string.old_webview_text) { recreate() }
            return
        }
        files = AppFiles(filesDir.resolve("enhanced"))
        audio = getSystemService(AudioManager::class.java)
        player = MpvPlayer(this) { onPlayer(it) }
        root.addView(SurfaceView(this).apply { holder.addCallback(player) }, MATCH_PARENT, MATCH_PARENT)
        web = createWeb()
        root.addView(web, MATCH_PARENT, MATCH_PARENT)
        http = NativeHttp(web.settings.userAgentString)
        bridge = WebBridge(web, files, ::onPage)
        server = ServerControl(this) { bridge.event("server", it) }
        session = createSession()
        ContextCompat.registerReceiver(this, unplugged, IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY), ContextCompat.RECEIVER_NOT_EXPORTED)
        getSystemService(ConnectivityManager::class.java).registerDefaultNetworkCallback(online, Handler(mainLooper))
        ready = true

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() { if (notice != null) moveTaskToBack(true) else bridge.event("back", JSONObject()) }
        })
        server.start()
        openLink(intent)
        web.loadUrl(HOME)
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun createWeb() = WebView(this).apply {
        WebView.setWebContentsDebuggingEnabled(BuildConfig.PAGE_DEBUGGING)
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
        webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                if (!request.isForMainFrame || "${request.url.scheme}://${request.url.host}" in WebBridge.ORIGINS) return false
                openOutside(request.url.toString())
                return true
            }
            override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) { bridge.loading(); failed = false }
            override fun onPageFinished(view: WebView, url: String) { if (!failed) hideNotice() }
            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                if (!request.isForMainFrame) return
                failed = true
                showNotice(R.string.offline_title, R.string.offline_text) { hideNotice(); view.loadUrl(HOME) }
            }
            // the page's process ran out of memory or crashed: start over rather than close the app
            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean { recreate(); return true }
        }
        webChromeClient = object : WebChromeClient() {
            override fun onCreateWindow(view: WebView, dialog: Boolean, gesture: Boolean, result: Message): Boolean {
                // window.open and target=_blank: a throwaway view only to learn the address
                val probe = WebView(this@MainActivity)
                probe.webViewClient = object : WebViewClient() {
                    override fun shouldOverrideUrlLoading(v: WebView, request: WebResourceRequest): Boolean {
                        openOutside(request.url.toString()); v.post { v.destroy() }
                        return true
                    }
                }
                (result.obj as WebView.WebViewTransport).webView = probe
                result.sendToTarget()
                return true
            }
            override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
                fileChooser?.onReceiveValue(null)
                fileChooser = callback
                return try { pickFile.launch(params.acceptTypes.firstOrNull { "/" in it } ?: "*/*"); true }
                catch (_: ActivityNotFoundException) { fileChooser = null; false }
            }
            override fun getDefaultVideoPoster(): Bitmap = Bitmap.createBitmap(1, 1, Bitmap.Config.ALPHA_8)
        }
    }

    // --- calls from the page (web/src)
    private fun onPage(method: String, a: JSONArray, reply: WebBridge.Reply) {
        when (method) {
            "fs.write" -> { files.write(a.getString(0), a.getString(1)); bridge.refresh() }
            "fs.delete" -> { files.delete(a.getString(0)); bridge.refresh() }
            "mpv.command" -> {
                val command = a.getJSONArray(0).let { l -> List(l.length(), l::getString) }
                require(MpvRules.command(command)) { "mpv command refused: ${command.firstOrNull()}" }
                player.command(command.toTypedArray())
            }
            "mpv.set" -> {
                val name = a.getString(0); val value = a.getString(1)
                require(MpvRules.set(name, value)) { "mpv property refused: $name" }
                if (!(held && name == "pause" && value == "no")) player.set(name, value)
            }
            "mpv.observe" -> { require(MpvRules.read(a.getString(0))) { "mpv property refused" }; player.observe(a.getString(0)) }
            "mpv.reset" -> { player.reset(); active = false; updatePlayback() }
            "http.fetch" -> return http.fetch(a.getJSONObject(0), reply::send)
            "http.abort" -> http.abort(a.getInt(0))
            "player.active" -> { active = a.getBoolean(0); if (!active) session.setMetadata(null); updatePlayback() }
            "player.route" -> a.getJSONObject(0).let {
                if (it.getBoolean("inPlayer") != inPlayer) forced = null
                inPlayer = it.getBoolean("inPlayer"); landscape = it.getBoolean("landscape"); pipAllowed = it.getBoolean("pip")
                if (it.getBoolean("background") && !background) askForNotifications()
                background = it.getBoolean("background")
                updateScreen()
            }
            "player.fullscreen" -> { forced = a.getBoolean(0); updateScreen() }
            "player.pip" -> if (a.getBoolean(0)) enterPip() else startActivity(Intent(this, javaClass).addFlags(Intent.FLAG_ACTIVITY_REORDER_TO_FRONT))
            "media.metadata" -> setMetadata(a.getJSONObject(0))
            "server.status" -> return reply.send(server.status(), null)
            "server.enable" -> server.enable(a.getBoolean(0))
            "server.restart" -> server.restart()
            "ui.open" -> openOutside(a.getString(0))
            "ui.quit" -> moveTaskToBack(true)
            "ui.pickMod" -> {
                pickedType = a.getString(0)
                // many TVs have none
                try { pickMod.launch(arrayOf("*/*")) }
                catch (_: ActivityNotFoundException) { bridge.event("modAdded", JSONObject().put("name", "").put("error", "This device has no file picker. Install a file manager to add files.")) }
            }
            "ui.linkSettings" -> openLinkSettings()
            "ui.shareLog" -> return shareLog(reply)
            "ui.share" -> {
                require(justTouched()) { "Sharing needs a tap first" }
                val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, a.getString(0))
                a.optString(1).ifEmpty { null }?.let { send.putExtra(Intent.EXTRA_TITLE, it) }
                startActivity(Intent.createChooser(send, null))
            }
            "ui.paste" -> {
                require(justTouched()) { "Pasting needs a tap first" }
                val clip = getSystemService(ClipboardManager::class.java).primaryClip
                return reply.send(clip?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.text?.toString() ?: "", null)
            }
            "ui.searchWord" -> return reply.send(searchWord(a.getString(0)), null)
            else -> return reply.send(null, "Unknown call: $method")
        }
        reply.send(true, null)
    }

    // Android's own "Search" in Stremio's language, which comes as "eng" or "pt-BR"
    private fun searchWord(language: String): String {
        val config = Configuration(resources.configuration).apply { setLocale(ULocale.forLanguageTag(language).let { ULocale(it.name).toLocale() }) }
        return createConfigurationContext(config).getString(android.R.string.search_go)
    }

    // a plugin may only read the clipboard, or bring up the share menu, right after you touch the screen
    private var touchedAt = 0L
    // on a text field the web view keeps a remote's OK to itself; Enter gets through
    @SuppressLint("RestrictedApi")   // lint mistakes Android's own method for a library's
    override fun dispatchKeyEvent(e: KeyEvent): Boolean = super.dispatchKeyEvent(if (e.keyCode != KeyEvent.KEYCODE_DPAD_CENTER) e
        else KeyEvent(e.downTime, e.eventTime, e.action, KeyEvent.KEYCODE_ENTER, e.repeatCount, e.metaState, e.deviceId, e.scanCode, e.flags, e.source))

    override fun onUserInteraction() { super.onUserInteraction(); touchedAt = SystemClock.elapsedRealtime() }
    private fun justTouched() = touchedAt > 0 && SystemClock.elapsedRealtime() - touchedAt < 5000

    // --- playback
    private fun onPlayer(e: JSONObject) {
        bridge.event("mpv", e)
        if (e.getString("type") == "prop" && e.getString("name") == "pause") updatePlayback()
    }

    private fun setPaused(paused: Boolean, unplugged: Boolean = false) = bridge.event("media", JSONObject().put("paused", paused).put("unplugged", unplugged))

    // headphones unplugged: don't go on out loud
    private val unplugged = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) { if (active) setPaused(true, unplugged = true) }
    }
    private var held = false   // left the app with background sound off: nothing in the page may start it again

    private var hasFocus = false
    private fun updatePlayback() {
        val playing = active && !player.paused
        root.keepScreenOn = playing
        if (playing && !hasFocus) hasFocus = audio.requestAudioFocus(focus) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
        if (!active && hasFocus) { audio.abandonAudioFocusRequest(focus); hasFocus = false; resumeOnFocus = false }
        session.setPlaybackState(PlaybackState.Builder().setActions(PlaybackState.ACTION_PLAY or PlaybackState.ACTION_PAUSE or PlaybackState.ACTION_PLAY_PAUSE)
            .setState(if (playing) PlaybackState.STATE_PLAYING else PlaybackState.STATE_PAUSED, PlaybackState.PLAYBACK_POSITION_UNKNOWN, 1f).build())
        session.isActive = active
        if (!active) PlaybackService.stop(this)
        updatePip()
    }

    private fun createSession() = MediaSession(this, "player").apply {
        setCallback(object : MediaSession.Callback() {
            override fun onPlay() = setPaused(false)
            override fun onPause() = setPaused(true)
            override fun onStop() = setPaused(true)
        })
        PlaybackService.session = sessionToken
    }

    private fun setMetadata(o: JSONObject) {
        PlaybackService.title = o.optString("title")
        session.setMetadata(MediaMetadata.Builder().putString(MediaMetadata.METADATA_KEY_TITLE, o.optString("title"))
            .putString(MediaMetadata.METADATA_KEY_ARTIST, o.optString("artist")).build())
    }

    // --- screen
    private fun updateScreen() {
        val full = inPlayer && forced != false
        WindowCompat.getInsetsController(window, root).apply {
            systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            if (full) hide(WindowInsetsCompat.Type.systemBars()) else show(WindowInsetsCompat.Type.systemBars())
        }
        if (Build.VERSION.SDK_INT >= 28) window.attributes = window.attributes.apply {
            layoutInDisplayCutoutMode = if (Build.VERSION.SDK_INT >= 30) WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
            else WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
        }
        requestedOrientation = if (inPlayer && (forced == true || forced == null && landscape)) ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
            else ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
        ViewCompat.requestApplyInsets(root)
        updatePip()
    }

    private fun canPip() = packageManager.hasSystemFeature("android.software.picture_in_picture")
    private fun wantsPip() = pipAllowed && inPlayer && active && !player.paused && canPip()
    private fun pipParams() = PictureInPictureParams.Builder().setAspectRatio(Rational(16, 9)).apply { if (Build.VERSION.SDK_INT >= 31) setAutoEnterEnabled(wantsPip()) }.build()
    private fun updatePip() { if (canPip()) setPictureInPictureParams(pipParams()) }
    private fun enterPip() { if (canPip() && active) enterPictureInPictureMode(pipParams()) }

    override fun onUserLeaveHint() { super.onUserLeaveHint(); if (ready && Build.VERSION.SDK_INT < 31 && wantsPip()) enterPip() }
    override fun onPictureInPictureModeChanged(on: Boolean, config: Configuration) {
        super.onPictureInPictureModeChanged(on, config)
        if (!ready) return
        bridge.event("pip", JSONObject().put("on", on))
        ViewCompat.requestApplyInsets(root)
    }

    override fun onPause() {
        super.onPause()
        // the service has to start while the app still counts as visible
        if (ready && background && active && !player.paused && !isInPictureInPictureMode) PlaybackService.start(this)
    }
    override fun onStop() {
        super.onStop()
        if (!ready) return
        if (!background) { held = true; if (active && !player.paused) player.pause() }
        bridge.event("visible", JSONObject().put("visible", false))
    }
    override fun onStart() {
        super.onStart()
        held = false
        if (!ready) return
        retry()
        PlaybackService.stop(this)
        bridge.event("visible", JSONObject().put("visible", true))
    }
    override fun onDestroy() {
        super.onDestroy()
        if (!ready) return
        unregisterReceiver(unplugged)
        getSystemService(ConnectivityManager::class.java).unregisterNetworkCallback(online)
        PlaybackService.stop(this)
        audio.abandonAudioFocusRequest(focus)
        server.stop()
        session.release()
        root.removeAllViews()
        web.destroy()
        player.destroy()
    }

    // --- links and files
    override fun onNewIntent(intent: Intent) { super.onNewIntent(intent); if (ready) openLink(intent) }
    private fun openLink(intent: Intent?) {
        if (intent?.action == Intent.ACTION_VIEW) intent.dataString?.let(bridge::link)
        // not again when the screen is recreated
        setIntent(Intent(this, javaClass))
    }

    private fun openOutside(url: String) {
        val uri = Uri.parse(url)
        when (uri.scheme?.lowercase()) {
            "stremio" -> bridge.link(url)
            "http", "https", "mailto", "rtsp", "vlc", "magnet" -> try {
                startActivity(Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            } catch (_: ActivityNotFoundException) { android.widget.Toast.makeText(this, url, android.widget.Toast.LENGTH_LONG).show() }
        }
    }

    private fun openLinkSettings() = startActivity(Intent(
        if (Build.VERSION.SDK_INT >= 31) Settings.ACTION_APP_OPEN_BY_DEFAULT_SETTINGS else Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName")))

    private fun addMod(uri: Uri) {
        val result = JSONObject()
        try {
            val name = contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { if (it.moveToFirst()) it.getString(0) else null }.orEmpty()
            val path = AppFiles.modPath(name) ?: throw IllegalArgumentException("Pick a file that ends in .plugin.js or .theme.css.")
            val bytes = contentResolver.openInputStream(uri)?.use { it.readNBytesCompat(AppFiles.MAX_MOD_SIZE + 1) } ?: throw IllegalArgumentException("The file couldn't be opened.")
            require(bytes.size <= AppFiles.MAX_MOD_SIZE) { "The file is too large for a plugin or theme." }
            val text = bytes.decodeToString()
            files.write(path, text)
            bridge.refresh()
            bridge.event("file", JSONObject().put("name", path).put("text", text))
            result.put("name", path)
        } catch (e: Exception) { result.put("name", "").put("error", e.message ?: "The file couldn't be read.") }
        bridge.event("modAdded", result)
    }
    private fun java.io.InputStream.readNBytesCompat(max: Int): ByteArray {
        val out = java.io.ByteArrayOutputStream()
        val buf = ByteArray(16 * 1024)
        while (out.size() < max) { val n = read(buf); if (n < 0) break; out.write(buf, 0, n) }
        return out.toByteArray()
    }

    private fun shareLog(reply: WebBridge.Reply) {
        thread {
            val failure = runCatching { AppLog.write(this) }.exceptionOrNull()
            runOnUiThread {
                if (failure != null) return@runOnUiThread reply.send(null, failure.message ?: "The log couldn't be read")
                val uri = Uri.parse("content://$packageName.log/stremio-enhanced-log.txt")
                startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_STREAM, uri)
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION).apply { clipData = android.content.ClipData.newRawUri("", uri) }, getString(R.string.share_log)))
                reply.send(true, null)
            }
        }
    }

    private fun askForNotifications() { if (Build.VERSION.SDK_INT >= 33) askNotifications.launch(android.Manifest.permission.POST_NOTIFICATIONS) }

    private fun retry() { if (ready && failed) web.loadUrl(HOME) }

    private fun hideNotice() {
        (notice?.parent as? ViewGroup)?.removeView(notice)
        notice = null
    }

    private fun showNotice(title: Int, text: Int, again: () -> Unit) {
        hideNotice()
        notice = layoutInflater.inflate(R.layout.notice, root, false).apply {
            findViewById<TextView>(R.id.title).setText(title)
            findViewById<TextView>(R.id.text).setText(text)
            findViewById<Button>(R.id.again).setOnClickListener { again() }
        }
        // over the root, so it also reaches behind the system bars
        addContentView(notice, ViewGroup.LayoutParams(MATCH_PARENT, MATCH_PARENT))
        notice?.findViewById<Button>(R.id.again)?.requestFocus()
    }

    private companion object { const val HOME = "https://web.stremio.com/" }
}
