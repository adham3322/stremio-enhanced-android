package io.github.t6fb3m59.stremioenhanced

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Color
import android.os.Handler
import android.os.HandlerThread
import android.os.SystemClock
import android.view.PixelCopy
import android.view.Surface
import android.view.View
import android.widget.ImageView
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/** The film's last frame, shown after the screen was off or the app left, until mpv has loaded the picture again. */
class LastFrame(context: Context) : ImageView(context) {
    private val thread = HandlerThread("last-frame").apply { start() }
    private val copier = Handler(thread.looper)
    private var waiting: Runnable? = null

    init { visibility = View.GONE }

    /** The surface has to stay until this returns: a few milliseconds. */
    fun keep(surface: Surface, width: Int, height: Int) {
        stopWaiting()
        // off again before mpv drew anything: the one we have is still right
        if (visibility == View.VISIBLE) return
        if (!surface.isValid || width <= 0 || height <= 0) return
        val scale = minOf(1f, MOST / maxOf(width, height))
        val frame = Bitmap.createBitmap((width * scale).toInt().coerceAtLeast(1), (height * scale).toInt().coerceAtLeast(1), Bitmap.Config.ARGB_8888)
        val done = CountDownLatch(1)
        var copied = false
        try {
            PixelCopy.request(surface, frame, { copied = it == PixelCopy.SUCCESS; done.countDown() }, copier)
        } catch (_: IllegalArgumentException) { return }   // nothing was drawn yet
        if (!done.await(300, TimeUnit.MILLISECONDS) || !copied) return
        setImageBitmap(frame)
        visibility = View.VISIBLE
    }

    /** Gives way once the film's picture is really on the surface: mpv can take a second to draw it. */
    fun clearWhenDrawn(surface: Surface) {
        if (visibility == View.GONE || waiting != null) return
        val until = SystemClock.uptimeMillis() + LONGEST_WAIT
        val small = Bitmap.createBitmap(64, 36, Bitmap.Config.ARGB_8888)
        val check = object : Runnable {
            override fun run() {
                if (waiting !== this) return
                if (!surface.isValid) { waiting = null; return }
                // a black scene looks the same as nothing drawn
                if (SystemClock.uptimeMillis() > until) return clear()
                try {
                    PixelCopy.request(surface, small, { result -> post {
                        if (waiting !== this) return@post
                        if (result == PixelCopy.SUCCESS && !isBlack(small)) clear() else postDelayed(this, 50)
                    } }, copier)
                } catch (_: IllegalArgumentException) { postDelayed(this, 50) }
            }
        }
        waiting = check
        check.run()
    }

    private fun isBlack(frame: Bitmap): Boolean {
        val pixels = IntArray(frame.width * frame.height)
        frame.getPixels(pixels, 0, frame.width, 0, 0, frame.width, frame.height)
        return pixels.all { Color.red(it) < 16 && Color.green(it) < 16 && Color.blue(it) < 16 }
    }

    private fun stopWaiting() { waiting?.let(::removeCallbacks); waiting = null }

    fun clear() {
        stopWaiting()
        if (visibility == View.GONE) return
        visibility = View.GONE
        setImageDrawable(null)
    }

    fun destroy() { thread.quitSafely() }

    private companion object { const val MOST = 1920f; const val LONGEST_WAIT = 2500L }
}
