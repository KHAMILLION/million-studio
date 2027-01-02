// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

package studio.million.engine

import android.content.Context
import android.graphics.Canvas
import android.graphics.ColorMatrix
import android.graphics.ColorMatrixColorFilter
import android.graphics.LinearGradient
import android.graphics.Outline
import android.graphics.Paint
import android.graphics.RenderEffect
import android.graphics.RenderNode
import android.graphics.RuntimeShader
import android.graphics.Shader
import android.os.Build
import android.view.View
import android.view.ViewOutlineProvider
import android.view.ViewParent
import android.view.ViewTreeObserver
import androidx.annotation.RequiresApi
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.views.ExpoView

// Real glass: what lies under a pane is seen through it, soft, and bent a little
// at the edge. Nothing is copied or read back. The screen below is drawn into a
// node of the graphics chip anyway, and the pane asks the chip to draw the piece
// of it that lies under itself once more, through a lens.
//
// Blur needs Android 12, the bent edge Android 13. Before that a pane is a
// plain dark one.

/** Something that panes can lie on. It remembers how it was drawn. */
class GlassUnder(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  internal var node: Any? = null
    private set
  private var name = ""

  fun name(x: String) { if (x == name) return; all.remove(this); name = x; if (isAttachedToWindow) all.add(this) }
  override fun onAttachedToWindow() { super.onAttachedToWindow(); all.add(this) }
  override fun onDetachedFromWindow() { all.remove(this); super.onDetachedFromWindow() }
  // The places of what is inside come from the app, as in every other view of it.
  override fun onMeasure(wide: Int, high: Int) = setMeasuredDimension(MeasureSpec.getSize(wide), MeasureSpec.getSize(high))
  override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {}
  override fun hasOverlappingRendering() = false

  override fun dispatchDraw(canvas: Canvas) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S || !canvas.isHardwareAccelerated || width < 1 || height < 1) { super.dispatchDraw(canvas); return }
    val to = (node as RenderNode?) ?: RenderNode("glass under").also { node = it }
    to.setPosition(0, 0, width, height)
    val inner = to.beginRecording()
    try { super.dispatchDraw(inner) } finally { to.endRecording() }
    canvas.drawRenderNode(to)
  }

  companion object {
    private val all = ArrayList<GlassUnder>()
    /** The newest one of that name that `pane` does not itself lie in: that would be a picture of itself without an end. */
    internal fun find(name: String, pane: View): GlassUnder? = all.lastOrNull { it.name == name && it.node != null && it.isShown && !holds(it, pane) }
    private fun holds(box: GlassUnder, pane: View): Boolean { var at: ViewParent? = pane.parent; while (at != null) { if (at === box) return true; at = at.parent }; return false }
  }
}

class GlassPane(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private var of = ""
  private var corner = 0f
  private var tint = 0
  private var soft = 0f
  private var lens = 0f
  private var back: GlassLook? = null
  private val dp = resources.displayMetrics.density
  private val rim = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; strokeWidth = dp }
  private val sheen = Paint()
  private var found: GlassUnder? = null
  // While the pane or the page under it moves, another piece of it has to be seen.
  private val look = ViewTreeObserver.OnPreDrawListener {
    val now = GlassUnder.find(of, this)
    if (now !== found) { found = now; invalidate() } else if (now != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) back?.place(this, now)
    true
  }

  init {
    setWillNotDraw(false)
    outlineProvider = object : ViewOutlineProvider() { override fun getOutline(v: View, o: Outline) = o.setRoundRect(0, 0, v.width, v.height, corner) }
    clipToOutline = true
    elevation = 0f
  }

  fun of(x: String) { of = x; invalidate() }
  fun corner(x: Float) { corner = x * dp; invalidateOutline(); invalidate() }
  fun tint(x: Int) { tint = x; invalidate() }
  fun soft(x: Float) { soft = x * dp; invalidate() }
  fun lens(x: Float) { lens = x * dp; invalidate() }

  override fun onAttachedToWindow() { super.onAttachedToWindow(); viewTreeObserver.addOnPreDrawListener(look) }
  override fun onDetachedFromWindow() { viewTreeObserver.removeOnPreDrawListener(look); found = null; if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) back?.gone(); back = null; super.onDetachedFromWindow() }
  override fun onSizeChanged(w: Int, h: Int, oldW: Int, oldH: Int) {
    super.onSizeChanged(w, h, oldW, oldH)
    // Light from above left, and a little of it again at the other end.
    // A breath of light of its own, so that a pane is a pane on a black page as well.
    sheen.shader = LinearGradient(0f, 0f, 0f, h.toFloat(), intArrayOf(0x1CFFFFFF, 0x0AFFFFFF, 0x10FFFFFF), floatArrayOf(0f, 0.55f, 1f), Shader.TileMode.CLAMP)
    rim.shader = LinearGradient(0f, 0f, w * 0.35f, h.toFloat(), intArrayOf(0x4DFFFFFF, 0x12FFFFFF, 0x2EFFFFFF), floatArrayOf(0f, 0.5f, 1f), Shader.TileMode.CLAMP)
  }

  override fun onDraw(canvas: Canvas) {
    super.onDraw(canvas)
    val under = found
    if (under != null && soft > 0 && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && canvas.isHardwareAccelerated) {
      val b = back ?: GlassLook().also { back = it }
      b.draw(canvas, this, under, soft, lens, corner)
      canvas.drawColor(tint)
      canvas.drawPaint(sheen)
      if (corner < 1) return // a strip from edge to edge has no rim
      val half = rim.strokeWidth / 2
      canvas.drawRoundRect(half, half, width - half, height - half, corner - half, corner - half, rim)
    } else canvas.drawColor(tint or (0xFF shl 24))
  }
}

/** The piece of the page under one pane, soft and bent. */
@RequiresApi(Build.VERSION_CODES.S)
private class GlassLook {
  private val node = RenderNode("glass")
  private val mine = IntArray(2)
  private val theirs = IntArray(2)
  private var dx = Int.MIN_VALUE
  private var dy = Int.MIN_VALUE
  private var made = ""
  private var seen: Any? = null
  private var around = 0

  fun draw(canvas: Canvas, pane: View, under: GlassUnder, soft: Float, lens: Float, corner: Float) {
    val sign = "${pane.width} ${pane.height} $soft $lens $corner"
    if (sign != made) {
      made = sign
      // A little more than the pane, so that what comes in from outside is soft already at the edge.
      around = Math.ceil(soft * 1.5).toInt()
      node.setPosition(-around, -around, pane.width + around, pane.height + around)
      val calm = ColorMatrix().apply { setSaturation(1.7f) }
      var x = RenderEffect.createChainEffect(RenderEffect.createBlurEffect(soft, soft, Shader.TileMode.CLAMP), RenderEffect.createColorFilterEffect(ColorMatrixColorFilter(calm)))
      if (lens > 0 && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) x = Lens.over(x, pane.width.toFloat(), pane.height.toFloat(), around.toFloat(), corner, lens)
      node.setRenderEffect(x)
      dx = Int.MIN_VALUE
    }
    place(pane, under)
    canvas.drawRenderNode(node)
  }
  /** Draws the page anew where the pane stands now. Nothing when neither of them moved. */
  fun place(pane: View, under: GlassUnder) {
    if (made.isEmpty()) return
    pane.getLocationInWindow(mine); under.getLocationInWindow(theirs)
    val x = mine[0] - theirs[0]; val y = mine[1] - theirs[1]; val page = under.node as RenderNode? ?: return
    if (x == dx && y == dy && seen === page && node.hasDisplayList()) return
    dx = x; dy = y; seen = page
    val c = node.beginRecording()
    try { c.translate((around - x).toFloat(), (around - y).toFloat()); c.drawRenderNode(page) } finally { node.endRecording() }
  }
  fun gone() { node.discardDisplayList(); seen = null; made = "" }
}

@RequiresApi(Build.VERSION_CODES.TIRAMISU)
private object Lens {
  // How far a place is from the edge of a rounded box, and which way out is. Near
  // the edge the picture is pulled together, as in the thick rim of a glass.
  private const val CODE = """
    uniform shader content;
    uniform float2 size;
    uniform float around;
    uniform float corner;
    uniform float deep;
    float off(float2 p) { float2 q = abs(p) - size * 0.5 + corner; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - corner; }
    half4 main(float2 at) {
      float2 p = at - around - size * 0.5;
      float d = off(p);
      if (d > 0.0 || d < -deep) return content.eval(at);
      float2 e = float2(1.0, 0.0);
      float2 n = float2(off(p + e.xy) - off(p - e.xy), off(p + e.yx) - off(p - e.yx));
      float l = length(n); n = l > 0.001 ? n / l : float2(0.0);
      float k = 1.0 + d / deep;
      float bend = 1.0 - sqrt(max(0.0, 1.0 - k * k));
      half4 c = content.eval(at - n * bend * deep * 1.1);
      float light = max(0.0, dot(n, float2(-0.55, -0.83))) + 0.35 * max(0.0, dot(n, float2(0.55, 0.83)));
      c.rgb += half3(0.16 * k * k * k * light);
      return c;
    }
  """
  fun over(inner: RenderEffect, wide: Float, high: Float, around: Float, corner: Float, deep: Float): RenderEffect {
    val s = RuntimeShader(CODE)
    s.setFloatUniform("size", wide, high); s.setFloatUniform("around", around)
    s.setFloatUniform("corner", Math.min(corner, Math.min(wide, high) / 2)); s.setFloatUniform("deep", Math.min(deep, Math.min(wide, high) / 2))
    return RenderEffect.createChainEffect(RenderEffect.createRuntimeShaderEffect(s, "content"), inner)
  }
}
