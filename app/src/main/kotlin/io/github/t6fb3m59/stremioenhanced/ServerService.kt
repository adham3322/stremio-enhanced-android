package io.github.t6fb3m59.stremioenhanced

import android.app.Service
import android.content.Intent
import android.os.Binder
import android.os.IBinder
import android.os.Process
import android.system.Os
import java.io.File
import kotlin.concurrent.thread

/** Runs Node with Stremio's server in a process of its own. Unbinding ends the process: Node can't be started twice in one. */
class ServerService : Service() {
    private external fun runNode(args: Array<String>, log: String): Int

    override fun onBind(intent: Intent): IBinder {
        start(intent.getIntExtra(PORT, 0))
        return Binder()
    }

    private fun start(port: Int) {
        val dir = File(filesDir, DIR)
        val data = File(cacheDir, "stremio-server").apply { mkdirs() }
        assets.open("launcher.js").use { input -> File(dir, "launcher.js").outputStream().use(input::copyTo) }
        mapOf("HOME" to dir.path, "TMPDIR" to cacheDir.path, "APP_PATH" to data.path, "SETTINGS_PATH" to dir.path,
            "NO_HTTPS_SERVER" to "1", "CASTING_DISABLED" to "1", "DOWNLOADER_DISABLED" to "1", "ENHANCED_PORT" to "$port").forEach { (k, v) -> Os.setenv(k, v, true) }
        System.loadLibrary("server")
        thread(name = "node", isDaemon = true) {
            Thread.currentThread().priority = Thread.NORM_PRIORITY
            runNode(arrayOf("node", "--max-old-space-size=256", File(dir, "launcher.js").path), File(filesDir, LOG).path)
            Process.killProcess(Process.myPid())
        }
    }

    override fun onDestroy() { super.onDestroy(); Process.killProcess(Process.myPid()) }

    companion object { const val DIR = "server"; const val LOG = "server.log"; const val PORT = "port" }
}
