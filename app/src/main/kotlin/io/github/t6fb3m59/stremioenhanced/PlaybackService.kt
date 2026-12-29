package io.github.t6fb3m59.stremioenhanced

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.session.MediaSession
import android.os.Build
import android.os.IBinder

/** Keeps the app alive while it plays in the background, with the media notification that Android asks for. */
class PlaybackService : Service() {
    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        getSystemService(NotificationManager::class.java).createNotificationChannel(
            NotificationChannel(CHANNEL, getString(R.string.playback_channel), NotificationManager.IMPORTANCE_LOW))
        val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        val style = Notification.MediaStyle().apply { session?.let(::setMediaSession) }
        val notification = Notification.Builder(this, CHANNEL).setSmallIcon(R.drawable.notification)
            .setContentTitle(title.ifEmpty { getString(R.string.app_name) }).setContentIntent(open).setStyle(style).setOngoing(true).build()
        if (Build.VERSION.SDK_INT >= 29) startForeground(1, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK)
        else startForeground(1, notification)
        if (wanted) foreground = true else stopSelf()
        return START_NOT_STICKY
    }

    override fun onDestroy() { super.onDestroy(); foreground = false }
    override fun onTaskRemoved(rootIntent: Intent?) { wanted = false; stopSelf() }

    companion object {
        private const val CHANNEL = "playback"
        // handed over by the activity, which owns the player
        var session: MediaSession.Token? = null
        var title = ""
        private var wanted = false
        private var foreground = false
        fun start(context: Context) {
            if (wanted) return
            wanted = true
            // Android may refuse it to an app in the background
            try { context.startForegroundService(Intent(context, PlaybackService::class.java)) }
            catch (e: IllegalStateException) { wanted = false; AppLog.warn("player", "no background playback: ${e.message}") }
        }
        // stopping it before it's in the foreground would crash the app
        fun stop(context: Context) { wanted = false; if (foreground) context.stopService(Intent(context, PlaybackService::class.java)) }
    }
}
