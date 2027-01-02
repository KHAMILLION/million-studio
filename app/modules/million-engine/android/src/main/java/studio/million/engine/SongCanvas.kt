// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

package studio.million.engine

import android.content.Context
import android.graphics.Canvas
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.views.ExpoView
import java.io.File
import java.util.concurrent.Executors

/** What all pictures of the song share: where it is, and the shapes of its sounds. */
object SongView {
  internal val clock = SongClock()
  internal val open = HashSet<SongCanvas>()
  private val main = Handler(Looper.getMainLooper())
  private val worker = Executors.newSingleThreadExecutor()
  private val shapes = object : LinkedHashMap<String, SongShape?>(32, 0.75f, true) { override fun removeEldestEntry(old: MutableMap.MutableEntry<String, SongShape?>) = size > 80 }
  private var live = DoubleArray(512)
  private var lives = 0
  // For the app's own test: how many pictures were drawn, the slowest one, and the longest wait between two while the song moved.
  @Volatile private var drawn = 0
  @Volatile private var slowest = 0.0
  @Volatile private var longest = 0L
  private var last = 0L
  // How often two fingers changed the zoom, and the longest wait between two changes.
  @Volatile private var zooms = 0
  @Volatile private var wait = 0L
  @Volatile private var zoomed = 0L
  private var told = 0L

  fun at(frame: Double, runs: Boolean, busy: Boolean) { clock.at(frame, runs, busy, SystemClock.uptimeMillis()); wake() }
  fun glide(from: Double, to: Double, ms: Double, curve: Double) { clock.glide(from, to, ms, curve, SystemClock.uptimeMillis()); wake() }
  fun zoom(z: Double) { val now = SystemClock.uptimeMillis(); if (now - zoomed < 2000 && now - zoomed > wait) wait = now - zoomed; zoomed = now; zooms++; clock.zoom(z); wake() }
  /** One more moment of the take that is being sung. Less than nothing forgets all of it. */
  fun sung(frame: Double, height: Double) {
    if (height < 0) lives = 0 else { if (live.size < 2 * lives + 2) live = live.copyOf(live.size * 2); live[2 * lives] = frame; live[2 * lives + 1] = height; lives++ }
    val list = live; val n = lives
    main.post { open.forEach { it.painter.live(list, n); if (!it.still) it.postInvalidateOnAnimation() } }
  }
  private fun wake() { main.post { open.forEach { if (!it.still) it.postInvalidateOnAnimation() } } }

  /** Null until it has been read. Then everything is drawn once more. */
  internal fun shape(file: String): SongShape? {
    if (shapes.containsKey(file)) return shapes[file]
    shapes[file] = null
    worker.execute {
      val made = try { File(file.removePrefix("file://")).readBytes().let { SongShape(it, it.size) } } catch (_: Exception) { null }
      main.post { if (made == null) shapes.remove(file) else { shapes[file] = made; open.forEach { it.postInvalidateOnAnimation() } } }
    }
    return null
  }
  internal fun count(ms: Double, now: Long, moving: Boolean) {
    drawn++
    if (ms > slowest) slowest = ms
    if (moving && last > 0 && now - last > longest) longest = now - last
    last = if (moving) now else 0
    // One short line in the phone's log now and then, which the test on the virtual phone reads.
    if (now - told > 2000) { told = now; Log.i("MillionSong", stats()) }
  }
  fun stats(): String {
    val out = "{\"drawn\":$drawn,\"slowest\":${Math.round(slowest * 10) / 10.0},\"longest\":$longest,\"zooms\":$zooms,\"wait\":$wait,\"zoom\":${Math.round(clock.zoom())}}"
    drawn = 0; slowest = 0.0; longest = 0; zooms = 0; wait = 0
    return out
  }
}

class SongCanvas(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  internal val painter = SongPainter()
  private val density = resources.displayMetrics.density
  init { setWillNotDraw(false) }
  /** Something whole lies over it, so it rests. */
  internal var still = false
  fun still(on: Boolean) { if (on == still) return; still = on; if (!on) postInvalidateOnAnimation() }
  fun scene(text: String) { painter.scene(text); postInvalidateOnAnimation() }
  fun curves(text: String) { painter.curves(text); postInvalidateOnAnimation() }
  override fun onAttachedToWindow() { super.onAttachedToWindow(); SongView.open.add(this) }
  override fun onDetachedFromWindow() { SongView.open.remove(this); super.onDetachedFromWindow() }
  override fun onDraw(canvas: Canvas) {
    super.onDraw(canvas)
    // The same moment for every picture of this frame.
    val now = drawingTime.takeIf { it > 0 } ?: SystemClock.uptimeMillis(); val begun = System.nanoTime()
    val again = painter.draw(canvas, width.toFloat(), height.toFloat(), density, SongView.clock, now, SongView::shape)
    val moving = SongView.clock.moving(now)
    SongView.count((System.nanoTime() - begun) / 1e6, now, moving)
    if ((moving || again) && !still) postInvalidateOnAnimation()
  }
}
