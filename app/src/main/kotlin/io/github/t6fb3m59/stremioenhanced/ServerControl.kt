package io.github.t6fb3m59.stremioenhanced

import android.app.ActivityManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.content.SharedPreferences
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.SystemClock
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.InetAddress
import java.net.ServerSocket
import java.net.URL
import java.util.concurrent.Executors

/** Turns the streaming server on and off, and tells [changed] how it's doing. Used on the main thread. */
class ServerControl(private val context: Context, private val changed: (JSONObject) -> Unit) {
    private val main = Handler(Looper.getMainLooper())
    private val worker = Executors.newSingleThreadExecutor()
    private val settings = context.getSharedPreferences("app", Context.MODE_PRIVATE)
    private val script = ServerScript(File(context.filesDir, ServerService.DIR))
    private var bound = false
    private var run = 0   // goes up with every start and stop, so late answers from an earlier one are dropped
    private var deaths = 0
    private var upAt = 0L
    private var state = "off"
    private var error = ""
    private var progress = 0

    /** Where the server answers. The same for as long as the app runs. */
    val address = "http://127.0.0.1:${port(context, settings)}"

    val enabled get() = settings.getBoolean("server", true)
    private val updates get() = settings.getBoolean("serverUpdates", true)

    private val connection = object : ServiceConnection {
        override fun onServiceConnected(name: ComponentName, service: IBinder) {}
        // the process died: Android starts it again by itself
        override fun onServiceDisconnected(name: ComponentName) {
            // it ran well: Android needed the memory
            if (state == "running" && SystemClock.elapsedRealtime() - upAt > 180_000) deaths = 0
            // an update that never worked gets one try
            val tries = if (script.proven || script.installed == ServerScript.VERSION) 3 else 0
            if (++deaths <= tries) return waitUntilUp()
            stop()
            if (!goBack()) update("failed", "it keeps stopping. Export the log from General and report it")
        }
    }

    fun status(): JSONObject = JSONObject().put("enabled", enabled).put("state", state).put("error", error)
        .put("version", script.installed ?: ServerScript.VERSION).put("progress", progress)
        .put("updates", updates).put("next", script.waiting ?: "")

    fun enable(on: Boolean) {
        settings.edit().putBoolean("server", on).apply()
        if (on) start() else { stop(); update("off") }
    }

    fun setUpdates(on: Boolean) {
        settings.edit().putBoolean("serverUpdates", on).remove("serverChecked").apply()
        if (on) { if (state == "running") lookForUpdate() } else worker.execute { if (!updates) script.dropNext(); main.post { changed(status()) } }
    }

    /** The connection is back: tries a download that failed again. */
    fun retry() { if (state == "failed" && !script.ready) start() }

    fun restart() { if (enabled) { stop(); start() } }

    fun start() {
        if (!enabled || bound || state == "downloading") return
        deaths = 0
        val mine = ++run
        if (script.ready) {
            runCatching { if (updates) script.useNext() }.onFailure { AppLog.warn("server", "update not used: ${it.message}") }
            if (script.ready) return bind(mine)
        }
        progress = 0
        update("downloading")
        worker.execute {
            val failure = runCatching {
                val show = { p: Int -> main.post { if (run == mine && p != progress) { progress = p; update("downloading") } }; Unit }
                val newest = if (updates) runCatching { script.newest() }.getOrNull() else null
                if (newest == null || runCatching { script.download(newest, show) }.isFailure) script.download(ServerScript.VERSION, show)
                script.useNext()
            }.exceptionOrNull()
            main.post {
                if (run != mine) return@post
                if (failure == null) bind(mine) else update("failed", failure.message ?: "the download failed")
            }
        }
    }

    fun stop() {
        run++
        state = "off"
        if (bound) { context.unbindService(connection); bound = false }
    }

    private fun bind(mine: Int) {
        if (run != mine) return
        bound = context.bindService(Intent(context, ServerService::class.java).putExtra(ServerService.PORT, URL(address).port), connection, Context.BIND_AUTO_CREATE)
        if (bound) waitUntilUp() else update("failed", "Android didn't start it")
    }

    private fun waitUntilUp() {
        val mine = run
        update("starting")
        worker.execute {
            // 40 seconds, without the time the phone slept
            var left = 40_000L
            var up = false
            while (!up && run == mine && left > 0) {
                val from = SystemClock.elapsedRealtime()
                up = answers()
                if (!up) Thread.sleep(250)
                left -= minOf(SystemClock.elapsedRealtime() - from, 3500)
            }
            main.post {
                if (run != mine) return@post
                if (up) { runCatching { script.markWorking() }; upAt = SystemClock.elapsedRealtime(); update("running"); return@post lookForUpdate() }
                stop()
                if (script.proven || !goBack()) update("failed", "it didn't answer")
            }
        }
    }

    /** An update that doesn't work here makes way for the version before it. */
    private fun goBack(): Boolean {
        val version = script.installed
        if (!runCatching { script.reject() }.getOrDefault(false)) return false
        AppLog.warn("server", "$version doesn't work here, going back")
        start()
        return true
    }

    // once a day. It's used from the next start, so nothing stops while a film plays
    private fun lookForUpdate() {
        if (!updates || System.currentTimeMillis() - settings.getLong("serverChecked", 0) in 0..DAY) return
        worker.execute {
            runCatching {
                val newest = script.newest()
                if (newest != null && newest != script.waiting) script.download(newest) {}
                if (!updates) script.dropNext()
                settings.edit().putLong("serverChecked", System.currentTimeMillis()).apply()
            }.onFailure { AppLog.warn("server", "no update: ${it.message}") }
            main.post { changed(status()) }
        }
    }

    private fun answers() = runCatching {
        val c = URL("$address/settings").openConnection() as HttpURLConnection
        c.connectTimeout = 1000; c.readTimeout = 2000
        try { c.responseCode == 200 } finally { c.disconnect() }
    }.getOrDefault(false)

    private fun update(newState: String, why: String = "") {
        // a download says "downloading" for every percent
        if (newState != state && newState == "failed") AppLog.warn("server", "failed: $why")
        else if (newState != state) AppLog.info("server", if (newState == "running") "running ${script.installed}" else newState)
        state = newState
        error = why
        changed(status())
    }

    companion object {
        // not the usual 11470: Stremio's own app may hold it. The server tries 5 in a row
        private val PORTS = 11480..11575 step 5
        private var chosen = 0

        /**
         * Ports are shared by the whole phone: the app in another profile has a server too, so each copy takes a free one and keeps it.
         * Ours may still be closing after a quick restart.
         */
        private fun port(context: Context, settings: SharedPreferences): Int {
            if (chosen != 0) return chosen
            val last = settings.getInt("serverPort", PORTS.first)
            val processes = context.getSystemService(ActivityManager::class.java).runningAppProcesses.orEmpty()
            chosen = choosePort(last, PORTS) { free(it) || it == last && settings.contains("serverPort") && processes.any { p -> p.processName.endsWith(":server") } }
            if (chosen != last || !settings.contains("serverPort")) settings.edit().putInt("serverPort", chosen).apply()
            return chosen
        }

        fun choosePort(last: Int, ports: Iterable<Int>, free: (Int) -> Boolean) = (listOf(last) + ports).firstOrNull(free) ?: last

        private fun free(port: Int) = runCatching { ServerSocket(port, 1, InetAddress.getByName("127.0.0.1")).close() }.isSuccess

        private const val DAY = 24 * 60 * 60 * 1000L
    }
}
