package io.github.t6fb3m59.stremioenhanced

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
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
    private var state = "off"
    private var error = ""
    private var progress = 0

    val enabled get() = settings.getBoolean("server", false)

    private val connection = object : ServiceConnection {
        override fun onServiceConnected(name: ComponentName, service: IBinder) {}
        // the process died: Android starts it again by itself
        override fun onServiceDisconnected(name: ComponentName) {
            if (++deaths > 3) { stop(); update("failed", "it keeps stopping. Export the log from General and report it") } else waitUntilUp()
        }
    }

    fun status(): JSONObject = JSONObject().put("enabled", enabled).put("state", state).put("error", error)
        .put("version", ServerScript.VERSION).put("progress", progress)

    fun enable(on: Boolean) {
        settings.edit().putBoolean("server", on).apply()
        if (on) start() else { stop(); update("off") }
    }

    fun restart() { if (enabled) { stop(); start() } }

    fun start() {
        if (!enabled || bound || state == "downloading") return
        deaths = 0
        val mine = ++run
        if (script.ready) return bind(mine)
        progress = 0
        update("downloading")
        worker.execute {
            val failure = runCatching { script.download { p -> main.post { if (run == mine && p != progress) { progress = p; update("downloading") } } } }.exceptionOrNull()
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
        bound = context.bindService(Intent(context, ServerService::class.java), connection, Context.BIND_AUTO_CREATE)
        if (bound) waitUntilUp() else update("failed", "Android didn't start it")
    }

    private fun waitUntilUp() {
        val mine = run
        update("starting")
        worker.execute {
            val end = System.currentTimeMillis() + 40_000
            var up = false
            while (!up && run == mine && System.currentTimeMillis() < end) { up = answers(); if (!up) Thread.sleep(250) }
            main.post { if (run == mine) if (up) update("running") else { stop(); update("failed", "it didn't answer") } }
        }
    }

    private fun answers() = runCatching {
        val c = URL("$ADDRESS/settings").openConnection() as HttpURLConnection
        c.connectTimeout = 1000; c.readTimeout = 2000
        try { c.responseCode == 200 } finally { c.disconnect() }
    }.getOrDefault(false)

    private fun update(newState: String, why: String = "") { state = newState; error = why; changed(status()) }

    // not Stremio's usual 11470: its own app may hold that, and answers nothing while Android has it paused
    companion object { const val ADDRESS = "http://127.0.0.1:11480" }
}
