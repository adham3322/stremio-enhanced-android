package io.github.t6fb3m59.stremioenhanced

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.RectF
import android.os.Handler
import android.os.HandlerThread
import android.os.SystemClock
import android.view.PixelCopy
import android.view.Surface
import android.view.View
import android.widget.ImageView
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.math.abs

/** The film's last frame, shown after the screen was off or the app left, until mpv has loaded the picture again. */
class LastFrame(context: Context) : ImageView(context) {
    private val thread = HandlerThread("last-frame").apply { start() }
    private val copier = Handler(thread.looper)
    private var waiting: Runnable? = null
    private var whole: Bitmap? = null
    private var film: Bitmap? = null   // without the bars around it

    init { visibility = View.GONE }

    /** The surface has to stay until this returns: a few milliseconds. [part] is where the film is on it, from 0 to 1. */
    fun keep(surface: Surface, width: Int, height: Int, part: RectF?) {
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
        whole = frame
        film = part?.let {
            val x = (it.left * frame.width).toInt(); val y = (it.top * frame.height).toInt()
            val w = (it.width() * frame.width).toInt(); val h = (it.height() * frame.height).toInt()
            if (w > 0 && h > 0) Bitmap.createBitmap(frame, x, y, w, h) else null
        }
        fit(this.width, this.height)
        visibility = View.VISIBLE
    }

    /** Phones turn upright as they lock: in the wide player, that picture would be tiny. */
    private fun fit(width: Int, height: Int) {
        val frame = whole ?: return
        if (width <= 0 || height <= 0) return
        val same = abs(frame.width.toFloat() / frame.height * height / width - 1) < 0.02f
        setImageBitmap(if (same) frame else film ?: frame)
    }

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) { super.onSizeChanged(w, h, oldw, oldh); fit(w, h) }

    /**
     * Gives way once the film's picture is really on the surface. mpv reads the film anew for that, so without a connection it
     * can take long. [decoded] says whether mpv has a picture to draw, [ask] makes it try again.
     */
    fun clearWhenDrawn(surface: Surface, decoded: () -> Boolean, ask: () -> Unit) {
        if (visibility == View.GONE || waiting != null) return
        var since = 0L
        var asked = SystemClock.uptimeMillis()
        val small = Bitmap.createBitmap(64, 36, Bitmap.Config.ARGB_8888)
        val check = object : Runnable {
            override fun run() {
                if (waiting !== this) return
                val now = SystemClock.uptimeMillis()
                if (!decoded()) { since = 0; if (now - asked > ASK_AGAIN) { asked = now; ask() } } else if (since == 0L) since = now
                // a black scene looks the same as nothing drawn
                if (since > 0 && now - since > LONGEST_WAIT) return clear()
                if (!surface.isValid) { postDelayed(this, 50); return }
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
        whole = null; film = null
    }

    fun destroy() { thread.quitSafely() }

    private companion object { const val MOST = 1920f; const val LONGEST_WAIT = 2500L; const val ASK_AGAIN = 1000L }
}
