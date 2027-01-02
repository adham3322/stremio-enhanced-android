package io.github.t6fb3m59.stremioenhanced

import android.Manifest
import android.annotation.SuppressLint
import android.app.PictureInPictureParams
import android.app.PictureInPictureUiState
import android.content.ActivityNotFoundException
import android.content.BroadcastReceiver
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ActivityInfo
import android.content.res.Configuration
import android.graphics.Color
import android.graphics.Rect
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
import android.os.PowerManager
import android.os.SystemClock
import android.provider.Settings
import android.util.Rational
import android.view.Display
import android.view.InputDevice
import android.view.KeyCharacterMap
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.SurfaceHolder
import android.view.SurfaceView
import android.view.View
import android.view.ViewGroup
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.WindowManager
import android.webkit.ValueCallback
import android.webkit.WebView
import android.widget.Button
import android.widget.FrameLayout
import android.widget.TextView
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.lifecycle.Lifecycle
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import kotlin.concurrent.thread
import org.json.JSONArray
import org.json.JSONObject

/** One screen: mpv's picture, with Stremio's page on top of it. */
class MainActivity : ComponentActivity(), StremioPage.Host {
    private lateinit var root: FrameLayout
    private lateinit var web: StremioPage
    private lateinit var bridge: WebBridge
    private lateinit var player: MpvPlayer
    private lateinit var subtitles: SubtitleSync
    private lateinit var film: SurfaceView
    private lateinit var lastFrame: LastFrame
    private lateinit var http: NativeHttp
    private lateinit var files: AppFiles
    private lateinit var server: ServerControl
    private lateinit var versions: PageVersions
    private lateinit var update: AppUpdate
    private lateinit var session: MediaSession
    private lateinit var audio: AudioManager
    private var ready = false   // everything above is there
    private var notice: View? = null
    private var failed = false   // the last load didn't get through

    // what the page says about the player
    private var inPlayer = false
    private var landscape = true
    private var pipAllowed = true
    private var background = false
    private var active = false      // a file is loaded
    private var covered = 0         // pixels of the page under the keyboard
    private var small = false       // in the small window, or on the way there
    private var target = 0          // how many lines to draw the film with, or 0 for the screen's own
    private var exact = false       // also when the screen shows less than that
    private var drawn: Size? = null // what the surface was asked to be
    private var forced: Boolean? = null   // the full screen button, until the player opens or closes

    private var held = false   // left the app with background sound off: nothing in the page may start it again
    private var hasFocus = false
    private var resumeOnFocus = false
    private var touchedAt = 0L

    private val online = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) = retry()
        // a sleeping phone blocks the network without losing it
        override fun onBlockedStatusChanged(network: Network, blocked: Boolean) { if (!blocked) retry() }
    }
    // headphones unplugged: don't go on out loud
    private val unplugged = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) { resumeOnFocus = false; if (active) setPaused(true, unplugged = true) }
    }
    private val focus: AudioFocusRequest by lazy {
        AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
            .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_MOVIE).build())
            .setOnAudioFocusChangeListener { change ->
                when (change) {
                    // for good: it has to ask again
                    AudioManager.AUDIOFOCUS_LOSS -> { hasFocus = false; resumeOnFocus = false; setPaused(true) }
                    AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> { resumeOnFocus = !player.paused; setPaused(true) }
                    AudioManager.AUDIOFOCUS_GAIN -> if (resumeOnFocus) { resumeOnFocus = false; setPaused(false) }
                }
            }.build()
    }

    private val pickMod = registerForActivityResult(ActivityResultContracts.OpenDocument()) { it?.let(::addMod) }
    private var fileChooser: ValueCallback<Array<Uri>>? = null
    private val pickFile = registerForActivityResult(ActivityResultContracts.GetContent()) {
        fileChooser?.onReceiveValue(if (it == null) null else arrayOf(it))
        fileChooser = null
    }
    private val askNotifications = registerForActivityResult(ActivityResultContracts.RequestPermission()) {}

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge(SystemBarStyle.dark(Color.TRANSPARENT), SystemBarStyle.dark(Color.TRANSPARENT))
        volumeControlStream = AudioManager.STREAM_MUSIC
        root = FrameLayout(this)
        setContentView(root)
        root.addOnLayoutChangeListener { _, _, _, _, _, _, _, _, _ -> if (ready && !isInPictureInPictureMode) updatePip() }
        // the page stays clear of the system bars and the keyboard; the player uses the whole screen, and the page
        // makes room for the keyboard itself (web/src/keyboard.ts)
        ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            val keyboard = insets.getInsets(WindowInsetsCompat.Type.ime()).bottom
            val whole = inPlayer || isInPictureInPictureMode
            if (whole) v.setPadding(0, 0, 0, 0) else v.setPadding(bars.left, bars.top, bars.right, maxOf(bars.bottom, keyboard))
            coverPage(if (whole) keyboard else 0)
            WindowInsetsCompat.CONSUMED
        }
        if (WebView.getCurrentWebViewPackage() == null || !WebBridge.supported) {
            showNotice(R.string.old_webview_title, R.string.old_webview_text) { recreate() }
            return
        }
        files = AppFiles(filesDir.resolve("enhanced"))
        audio = getSystemService(AudioManager::class.java)
        player = MpvPlayer(this) { onPlayer(it) }
        subtitles = SubtitleSync(applicationContext, player) { runOnUiThread { bridge.event("subtitles", it) } }
        lastFrame = LastFrame(this)
        film = SurfaceView(this).apply {
            // before the player's own, which lets go of the surface
            holder.addCallback(object : SurfaceHolder.Callback {
                override fun surfaceCreated(holder: SurfaceHolder) { showFilm() }
                override fun surfaceChanged(holder: SurfaceHolder, format: Int, width: Int, height: Int) {}
                override fun surfaceDestroyed(holder: SurfaceHolder) {
                    // the screen went off: onStop only comes after this, and only a paused film keeps its place
                    if (!this@MainActivity.background && active && !getSystemService(PowerManager::class.java).isInteractive) player.pause()
                    if (active) lastFrame.keep(holder.surface, holder.surfaceFrame.width(), holder.surfaceFrame.height(), player.filmPart())
                }
            })
            holder.addCallback(player)
            addOnLayoutChangeListener { _, _, _, _, _, _, _, _, _ -> post(::fitFilm) }
        }
        root.addView(film, MATCH_PARENT, MATCH_PARENT)
        root.addView(lastFrame, MATCH_PARENT, MATCH_PARENT)
        versions = PageVersions(filesDir.resolve("page"))
        web = StremioPage(this, versions, this)
        root.addView(web, MATCH_PARENT, MATCH_PARENT)
        http = NativeHttp(web.settings.userAgentString)
        server = ServerControl(this) { bridge.event("server", it) }
        bridge = WebBridge(web, files, versions, server.address, ::onPage)
        update = AppUpdate(this) { problem -> bridge.event("appUpdate", JSONObject().put("ended", problem)) }
        session = createSession()
        ContextCompat.registerReceiver(this, unplugged, IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY),
            ContextCompat.RECEIVER_NOT_EXPORTED)
        getSystemService(ConnectivityManager::class.java).registerDefaultNetworkCallback(online, Handler(mainLooper))
        ready = true

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (notice != null) moveTaskToBack(true) else bridge.event("back", JSONObject())
            }
        })
        server.start()
        // not again when Android brings the app back
        if (savedInstanceState == null) openLink(intent)
        web.loadUrl(HOME)
    }

    // --- what the page's view asks for
    override fun onLoading() { bridge.loading(); failed = false }
    override fun onLoaded() { if (!failed) hideNotice() }
    override fun onLoadFailed() {
        failed = true
        showNotice(R.string.offline_title, R.string.offline_text) { hideNotice(); web.loadUrl(HOME) }
    }
    override fun onCrashed() = recreate()

    override fun pickFile(type: String, done: ValueCallback<Array<Uri>>): Boolean {
        fileChooser?.onReceiveValue(null)
        fileChooser = done
        return try { pickFile.launch(type); true } catch (_: ActivityNotFoundException) { fileChooser = null; false }
    }

    // --- calls from the page (web/src)
    private fun onPage(method: String, a: JSONArray, reply: WebBridge.Reply) {
        when (method) {
            "fs.write" -> { files.write(a.getString(0), a.getString(1)); bridge.refresh() }
            "fs.delete" -> { files.delete(a.getString(0)); bridge.refresh() }
            "mpv.command" -> command(a.getJSONArray(0).let { l -> List(l.length(), l::getString) })
            "mpv.set" -> setProperty(a.getString(0), a.getString(1))
            "mpv.upscaler" -> {
                val level = Upscaler.of(a.getString(0))
                target = a.optInt(1, 0)
                exact = a.optBoolean(2, false)
                fitFilm()
                player.setUpscaler(level, exact, a.optBoolean(3, false), a.optInt(4, 0).coerceIn(0, 100))
            }
            "mpv.speech" -> player.setSpeech(ClearSpeech.of(a.getInt(0)))
            "subtitles.sync" -> {
                val starts = a.getJSONArray(0); val ends = a.getJSONArray(1)
                require(starts.length() == ends.length() && starts.length() in 1..20000) { "not a subtitle file" }
                subtitles.start(Lines(DoubleArray(starts.length(), starts::getDouble), DoubleArray(ends.length(), ends::getDouble)),
                    if (a.isNull(2)) null else Timing(a.getDouble(2).coerceIn(0.9, 1.1), a.getDouble(3)))
            }
            "subtitles.stop" -> subtitles.stop()
            "mpv.upscaler.state" -> {
                val now = lines(screen().mode); val most = screen().supportedModes.maxOfOrNull(::lines) ?: now
                return player.upscalerState { reply.send(it.put("screen", now).put("screenMost", most), null) }
            }
            "mpv.observe" -> {
                require(MpvRules.read(a.getString(0))) { "mpv property refused: ${a.getString(0)}" }
                player.observe(a.getString(0))
            }
            "mpv.reset" -> { subtitles.stop(); player.reset(); active = false; updatePlayback() }
            "http.fetch" -> return http.fetch(a.getJSONObject(0), reply::send)
            "http.abort" -> http.abort(a.getInt(0))
            "player.active" -> { active = a.getBoolean(0); if (!active) { session.setMetadata(null); lastFrame.clear() }; updatePlayback() }
            "player.route" -> setRoute(a.getJSONObject(0))
            "player.fullscreen" -> { forced = a.getBoolean(0); updateScreen() }
            "player.pip" -> if (a.getBoolean(0)) enterPip()
                else startActivity(Intent(this, javaClass).addFlags(Intent.FLAG_ACTIVITY_REORDER_TO_FRONT))
            "media.metadata" -> setMetadata(a.getJSONObject(0))
            "server.status" -> return reply.send(server.status(), null)
            "server.enable" -> server.enable(a.getBoolean(0))
            "server.updates" -> server.setUpdates(a.getBoolean(0))
            "server.restart" -> server.restart()
            "page.versions" -> return inBackground(reply) {
                JSONArray(versions.releases().map { JSONObject().put("version", it.version).put("date", it.date) })
            }
            "page.download" -> return inBackground(reply) {
                versions.download(a.getString(0)) { runOnUiThread { bridge.event("pageDownload", JSONObject().put("progress", it)) } }
                true
            }
            "page.use" -> { versions.use(a.getString(0).ifEmpty { null }); bridge.refresh(); web.loadUrl(HOME) }
            "app.update" -> return inBackground(reply) {
                update.install(a.getString(0)) { runOnUiThread { bridge.event("appUpdate", JSONObject().put("progress", it)) } }
                true
            }
            "app.notice" -> return reply.send(assets.open("legal/NOTICE").bufferedReader().readText(), null)
            "ui.open" -> openOutside(a.getString(0))
            "ui.quit" -> moveTaskToBack(true)
            "ui.pickMod" -> pickMod()
            "ui.linkSettings" -> openLinkSettings()
            "ui.shareLog" -> return shareLog(reply)
            "ui.share" -> share(a.getString(0), a.optString(1))
            "ui.paste" -> return reply.send(clipboard(), null)
            "ui.searchWord" -> return reply.send(searchWord(a.getString(0)), null)
            else -> return reply.send(null, "Unknown call: $method")
        }
        reply.send(true, null)
    }

    // Android's own "Search" in Stremio's language, which comes as "eng" or "pt-BR"
    private fun searchWord(language: String): String {
        val locale = ULocale(ULocale.forLanguageTag(language).name).toLocale()
        val config = Configuration(resources.configuration).apply { setLocale(locale) }
        return createConfigurationContext(config).getString(android.R.string.search_go)
    }

    // on a text field the web view keeps a remote's OK to itself; Enter gets through
    @SuppressLint("RestrictedApi")   // lint mistakes Android's own method for a library's
    override fun dispatchKeyEvent(e: KeyEvent): Boolean {
        val key = when (e.keyCode) {
            KeyEvent.KEYCODE_DPAD_CENTER -> KeyEvent.KEYCODE_ENTER
            else -> if (tv && KeyEvent.isGamepadButton(e.keyCode)) padKey(e) ?: return true else e.keyCode
        }
        val fromPad = tv && (e.isFromSource(InputDevice.SOURCE_GAMEPAD) || e.isFromSource(InputDevice.SOURCE_JOYSTICK))
        if (key == e.keyCode && !fromPad) return super.dispatchKeyEvent(e)
        return super.dispatchKeyEvent(KeyEvent(e.downTime, e.eventTime, e.action, key,
            e.repeatCount, e.metaState, if (fromPad) KeyCharacterMap.VIRTUAL_KEYBOARD else e.deviceId, e.scanCode, e.flags, if (fromPad) InputDevice.SOURCE_DPAD else e.source))
    }
    // a controller on a TV works as a remote. The web view knows it by its device and would keep its buttons for itself
    private fun padKey(e: KeyEvent): Int? {
        val pressed = e.action == KeyEvent.ACTION_DOWN && e.repeatCount == 0
        when (e.keyCode) {
            KeyEvent.KEYCODE_BUTTON_A -> return KeyEvent.KEYCODE_ENTER
            KeyEvent.KEYCODE_BUTTON_L1 -> return KeyEvent.KEYCODE_MEDIA_REWIND
            KeyEvent.KEYCODE_BUTTON_R1 -> return KeyEvent.KEYCODE_MEDIA_FAST_FORWARD
            KeyEvent.KEYCODE_BUTTON_B -> if (pressed) onBackPressedDispatcher.onBackPressed()
            KeyEvent.KEYCODE_BUTTON_X, KeyEvent.KEYCODE_BUTTON_START -> if (pressed && active) setPaused(!player.paused)
        }
        return null
    }
    // Android makes arrows of the stick and the cross when nobody else takes them
    override fun dispatchGenericMotionEvent(e: MotionEvent) =
        if (tv && e.isFromSource(InputDevice.SOURCE_JOYSTICK)) false else super.dispatchGenericMotionEvent(e)
    private val tv by lazy { WebBridge.isTv(this) }

    // a list of choices closed, or another window
    override fun onWindowFocusChanged(focused: Boolean) {
        super.onWindowFocusChanged(focused)
        if (focused && ready) bridge.event("focus", JSONObject())
    }

    // a plugin may only read the clipboard, or bring up the share menu, right after you touch the screen
    override fun onUserInteraction() { super.onUserInteraction(); touchedAt = SystemClock.elapsedRealtime() }
    private fun justTouched() = touchedAt > 0 && SystemClock.elapsedRealtime() - touchedAt < 5000

    private fun clipboard(): String {
        require(justTouched()) { "Pasting needs a tap first" }
        val clip = getSystemService(ClipboardManager::class.java).primaryClip
        return clip?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.text?.toString().orEmpty()
    }

    private fun share(text: String, title: String) {
        require(justTouched()) { "Sharing needs a tap first" }
        val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text)
        if (title.isNotEmpty()) send.putExtra(Intent.EXTRA_TITLE, title)
        startActivity(Intent.createChooser(send, null))
    }

    // --- playback
    private fun command(args: List<String>) {
        require(MpvRules.command(args)) { "mpv command refused: ${args.firstOrNull()}" }
        // a film that was still being prepared when you left
        if (held && args.firstOrNull() == "loadfile") player.pause()
        player.command(args.toTypedArray())
    }

    private fun setProperty(name: String, value: String) {
        require(MpvRules.set(name, value)) { "mpv property refused: $name" }
        if (!(held && name == "pause" && value == "no")) player.set(name, value)
    }

    private fun setRoute(route: JSONObject) {
        val wasInPlayer = inPlayer
        inPlayer = route.getBoolean("inPlayer")
        landscape = route.getBoolean("landscape")
        pipAllowed = route.getBoolean("pip")
        if (inPlayer != wasInPlayer) forced = null
        if (route.getBoolean("background") && !background) askForNotifications()
        background = route.getBoolean("background")
        updateScreen()
    }

    private fun onPlayer(e: JSONObject) {
        val type = e.getString("type")
        bridge.event("mpv", e)
        if (type == "start" || type == "end") lastFrame.clear()
        if (e.getString("type") == "prop" && e.getString("name") == "pause") updatePlayback()
    }

    private fun lines(mode: Display.Mode) = minOf(mode.physicalWidth, mode.physicalHeight)
    @Suppress("DEPRECATION") private fun screen(): Display = film.display ?: windowManager.defaultDisplay

    /** Draws the film as large as the upscaler's setting says. Android fits it to the screen. */
    private fun fitFilm() {
        val view = Size(film.width, film.height)
        if (view.width <= 0 || view.height <= 0) return
        val size = if (small) null else Upscaler.surface(view, Upscaler.lines(target, lines(screen().mode), exact))
        if (size != drawn) {
            drawn = size
            if (size == null) film.holder.setSizeFromLayout() else film.holder.setFixedSize(size.width, size.height)
        }
        if (!small) player.setScreen(size ?: view)
    }

    private fun showFilm() = lastFrame.clearWhenDrawn(film.holder.surface, player::hasPicture, player::askForPicture)

    private fun setPaused(paused: Boolean, unplugged: Boolean = false) =
        bridge.event("media", JSONObject().put("paused", paused).put("unplugged", unplugged))

    private fun updatePlayback() {
        val playing = active && !player.paused
        root.keepScreenOn = playing
        if (playing && !hasFocus) hasFocus = audio.requestAudioFocus(focus) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
        if (!active && hasFocus) { audio.abandonAudioFocusRequest(focus); hasFocus = false; resumeOnFocus = false }
        val state = if (playing) PlaybackState.STATE_PLAYING else PlaybackState.STATE_PAUSED
        session.setPlaybackState(PlaybackState.Builder()
            .setActions(PlaybackState.ACTION_PLAY or PlaybackState.ACTION_PAUSE or PlaybackState.ACTION_PLAY_PAUSE)
            .setState(state, PlaybackState.PLAYBACK_POSITION_UNKNOWN, 1f).build())
        session.isActive = active
        if (lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)) { if (!active) PlaybackService.stop(this) }
        // in the background the next episode may follow
        else if (!active) root.postDelayed({ if (!active) PlaybackService.stop(this) }, 30_000)
        else if (playing && background) PlaybackService.start(this)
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
        val full = forced ?: inPlayer
        WindowCompat.getInsetsController(window, root).apply {
            systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            if (full) hide(WindowInsetsCompat.Type.systemBars()) else show(WindowInsetsCompat.Type.systemBars())
        }
        if (Build.VERSION.SDK_INT >= 28) window.attributes = window.attributes.apply {
            layoutInDisplayCutoutMode = if (Build.VERSION.SDK_INT >= 30) WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
            else WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
        }
        // Android doesn't turn a tablet for an app: it would only make the app smaller
        val turn = inPlayer && (forced ?: landscape) && resources.configuration.smallestScreenWidthDp < WebBridge.TABLET
        requestedOrientation = if (turn) ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE else ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
        ViewCompat.requestApplyInsets(root)
        updatePip()
    }

    private fun coverPage(height: Int) {
        if (!ready || height == covered) return
        covered = height
        bridge.event("keyboard", JSONObject().put("height", height))
    }

    private fun canPip() = packageManager.hasSystemFeature("android.software.picture_in_picture")
    private fun wantsPip() = pipAllowed && inPlayer && active && !player.paused && canPip()
    private fun pipParams() = PictureInPictureParams.Builder().setAspectRatio(Rational(16, 9)).setSourceRectHint(filmRect())
        .apply { if (Build.VERSION.SDK_INT >= 31) setAutoEnterEnabled(wantsPip()) }.build()
    private fun updatePip() { if (canPip()) setPictureInPictureParams(pipParams()) }
    private fun enterPip() {
        if (!canPip() || !active) return
        setSmall(true)
        if (!enterPictureInPictureMode(pipParams())) setSmall(false)
    }
    /** The 16:9 middle of the screen: Android shrinks that part, and covers it with a blank one if it doesn't know. */
    private fun filmRect() = Rect(0, 0, root.width, root.height).apply {
        inset(maxOf(0, (width() - height() * 16 / 9) / 2), maxOf(0, (height() - width() * 9 / 16) / 2))
    }
    /** The small window shows only the film: Android puts its own buttons on it. */
    private fun setSmall(on: Boolean) {
        if (on == small) return
        small = on
        fitFilm()
        bridge.event("pip", JSONObject().put("on", on))
    }

    override fun onUserLeaveHint() {
        super.onUserLeaveHint()
        // from Android 12 it opens by itself
        if (ready && Build.VERSION.SDK_INT < 31 && wantsPip()) enterPip()
    }
    override fun onPictureInPictureUiStateChanged(state: PictureInPictureUiState) {
        super.onPictureInPictureUiStateChanged(state)
        // the controls go before it shrinks. Older versions don't say when that is
        if (ready && Build.VERSION.SDK_INT >= 35 && state.isTransitioningToPip) setSmall(true)
    }
    override fun onPictureInPictureModeChanged(on: Boolean, config: Configuration) {
        super.onPictureInPictureModeChanged(on, config)
        if (!ready) return
        setSmall(on)
        ViewCompat.requestApplyInsets(root)
    }

    override fun onResume() {
        super.onResume()
        if (ready && !isInPictureInPictureMode) { setSmall(false); PlaybackService.stop(this) }
    }
    override fun onPause() {
        super.onPause()
        // the service has to start while the app still counts as visible, also for the small window: the sound goes on when it's closed
        if (ready && background && active && !player.paused) PlaybackService.start(this)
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
        update.close()
        getSystemService(ConnectivityManager::class.java).unregisterNetworkCallback(online)
        PlaybackService.stop(this)
        audio.abandonAudioFocusRequest(focus)
        server.stop()
        session.release()
        root.removeAllViews()
        web.destroy()
        subtitles.destroy()
        player.destroy()
        lastFrame.destroy()
    }

    // --- links and files
    override fun onNewIntent(intent: Intent) { super.onNewIntent(intent); if (ready) openLink(intent) }
    private fun openLink(intent: Intent?) {
        if (intent?.action == Intent.ACTION_VIEW) intent.dataString?.let(bridge::link)
        // not again when the screen is recreated
        setIntent(Intent(this, javaClass))
    }

    override fun openOutside(url: String) {
        val uri = Uri.parse(url)
        when (uri.scheme?.lowercase()) {
            "stremio" -> bridge.link(url)
            "intent" -> PlayerLink.parse(url)?.let(::playElsewhere)
            "http", "https", "mailto", "rtsp", "vlc", "magnet" -> try {
                startActivity(Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            } catch (_: Exception) { Toast.makeText(this, url, Toast.LENGTH_LONG).show() }
        }
    }

    private fun playElsewhere(film: PlayerLink.Film) {
        try { startActivity(PlayerLink.intent(film).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
        catch (_: ActivityNotFoundException) { Toast.makeText(this, R.string.no_player, Toast.LENGTH_LONG).show() }
    }

    private fun openLinkSettings() {
        val screen = if (Build.VERSION.SDK_INT >= 31) Settings.ACTION_APP_OPEN_BY_DEFAULT_SETTINGS else Settings.ACTION_APPLICATION_DETAILS_SETTINGS
        startActivity(Intent(screen, Uri.parse("package:$packageName")))
    }

    private fun pickMod() {
        // many TVs have none
        try { pickMod.launch(arrayOf("*/*")) }
        catch (_: ActivityNotFoundException) { modAdded(error = "This device has no file picker. Install a file manager to add files.") }
    }

    private fun addMod(uri: Uri) {
        try {
            val mod = PickedMod.read(contentResolver, uri)
            files.write(mod.path, mod.text)
            bridge.refresh()
            bridge.event("file", JSONObject().put("name", mod.path).put("text", mod.text))
            modAdded(mod.path)
        } catch (e: Exception) { modAdded(error = e.message ?: "The file couldn't be read.") }
    }

    private fun modAdded(name: String = "", error: String? = null) =
        bridge.event("modAdded", JSONObject().put("name", name).putOpt("error", error))

    private fun inBackground(reply: WebBridge.Reply, work: () -> Any) {
        thread {
            val result = runCatching(work)
            reply.send(result.getOrNull(), result.exceptionOrNull()?.let { it.message ?: "It didn't work" })
        }
    }

    private fun shareLog(reply: WebBridge.Reply) {
        thread {
            val failure = runCatching { AppLog.write(this) }.exceptionOrNull()
            runOnUiThread {
                if (failure != null) return@runOnUiThread reply.send(null, failure.message ?: "The log couldn't be read")
                val uri = Uri.parse("content://$packageName.log/${AppLog.FILE}")
                val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_STREAM, uri)
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION).apply { clipData = ClipData.newRawUri("", uri) }
                startActivity(Intent.createChooser(send, getString(R.string.share_log)))
                reply.send(true, null)
            }
        }
    }

    private fun askForNotifications() {
        if (Build.VERSION.SDK_INT >= 33) askNotifications.launch(Manifest.permission.POST_NOTIFICATIONS)
    }

    private fun retry() {
        if (!ready) return
        if (failed) web.loadUrl(HOME)
        server.retry()
    }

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
