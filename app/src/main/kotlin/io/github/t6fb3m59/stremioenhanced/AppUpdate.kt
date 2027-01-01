package io.github.t6fb3m59.stremioenhanced

import android.app.PendingIntent
import android.content.ActivityNotFoundException
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageInstaller
import android.content.pm.PackageInstaller.SessionParams
import android.os.Build
import androidx.core.content.ContextCompat
import androidx.core.content.IntentCompat
import androidx.core.content.pm.PackageInfoCompat
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Brings another version of this app from its own releases on GitHub and hands it to Android, which asks before it installs anything and
 * takes only what the same key has signed. [ended] hears why nothing was installed, or "" if the answer was no.
 */
class AppUpdate(private val context: Context, private val ended: (String) -> Unit) {
    private val busy = AtomicBoolean(false)
    private val action = "${context.packageName}.UPDATE"

    private val answers = object : BroadcastReceiver() {
        override fun onReceive(c: Context, intent: Intent) {
            when (val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
                PackageInstaller.STATUS_PENDING_USER_ACTION -> try {
                    val ask = IntentCompat.getParcelableExtra(intent, Intent.EXTRA_INTENT, Intent::class.java) ?: return ended("Android didn't ask")
                    context.startActivity(ask.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                } catch (_: ActivityNotFoundException) { ended("This device can't install apps by itself") }
                PackageInstaller.STATUS_SUCCESS -> {}   // the app starts anew
                PackageInstaller.STATUS_FAILURE_ABORTED -> ended("")
                PackageInstaller.STATUS_FAILURE_STORAGE -> ended("There isn't enough space on this device")
                else -> ended("Android didn't take it: ${intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE) ?: "status $status"}")
            }
        }
    }

    init { ContextCompat.registerReceiver(context, answers, IntentFilter(action), ContextCompat.RECEIVER_NOT_EXPORTED) }
    fun close() = context.unregisterReceiver(answers)

    /** Takes a while: not on the main thread. */
    fun install(version: String, progress: (Int) -> Unit) {
        require(VERSION.matches(version)) { "Not a version: $version" }
        if (!busy.compareAndSet(false, true)) throw IOException("An update is on its way already")
        val apk = File(context.cacheDir, "update.apk")
        try {
            val release = JSONObject(GitHub.get("$LIST/tags/v$version") { it.string() })
            // the libraries are in a folder named after the processor
            val name = NAMES[File(context.applicationInfo.nativeLibraryDir).name]
            val file = name?.let { GitHub.asset(release, it, "$FILES/v$version/") } ?: throw IOException("Version $version has no file for this device")
            GitHub.download(file, apk, progress)
            check(apk)
            hand(apk)
        } finally { apk.delete(); busy.set(false) }
    }

    /** Android would refuse these as well, or install something else beside this app. */
    private fun check(apk: File) {
        val new = context.packageManager.getPackageArchiveInfo(apk.path, 0) ?: throw IOException("The download isn't an app")
        if (new.packageName != context.packageName) throw IOException("The download is another app")
        if (PackageInfoCompat.getLongVersionCode(new) < BuildConfig.VERSION_CODE) throw IOException("The download is an older version")
    }

    private fun hand(apk: File) {
        val installer = context.packageManager.packageInstaller
        for (old in installer.mySessions) runCatching { installer.abandonSession(old.sessionId) }   // asked before, and never answered
        val params = SessionParams(SessionParams.MODE_FULL_INSTALL).apply { setAppPackageName(context.packageName); setSize(apk.length()) }
        installer.openSession(installer.createSession(params)).use { session ->
            session.openWrite("app.apk", 0, apk.length()).use { out -> apk.inputStream().use { it.copyTo(out) }; session.fsync(out) }
            // Android adds its answer to it
            val flags = PendingIntent.FLAG_UPDATE_CURRENT or if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0
            session.commit(PendingIntent.getBroadcast(context, 0, Intent(action).setPackage(context.packageName), flags).intentSender)
        }
    }

    companion object {
        private const val REPO = "adham3322/stremio-enhanced-android"
        // a test build gets its updates from the computer that runs the test
        private val LIST = if (BuildConfig.PAGE_DEBUGGING) "http://10.0.2.2:8099/releases" else "https://api.github.com/repos/$REPO/releases"
        private val FILES = if (BuildConfig.PAGE_DEBUGGING) "http://10.0.2.2:8099/download" else "https://github.com/$REPO/releases/download"
        private val NAMES = mapOf("arm64" to "stremio-upscaler-phone.apk", "arm" to "stremio-upscaler-tv-box.apk", "x86_64" to "stremio-upscaler-x86_64.apk")
        val VERSION = Regex("""\d{1,4}\.\d{1,4}\.\d{1,4}(-[a-z]{1,20}\.\d{1,4})?""")
    }
}
