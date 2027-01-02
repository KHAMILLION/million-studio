// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

package studio.million.engine;

import android.graphics.Canvas;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.Typeface;

import java.util.HashMap;
import java.util.Map;

/**
 * Draws everything that lies on the time of the song: lines, clips, waves,
 * names, points. What is to be drawn comes as text, one thing in each line, see
 * app/src/ui/scene.ts. Places in it are frames of the song, so neither moving
 * nor zooming needs anything new from the app.
 */
final class SongPainter {
  interface Shapes { SongShape shape(String file); }

  private static final int GRID = 1, RECT = 2, CLIP = 3, LINE = 4, DOT = 5, TAG = 6, BARS = 7, MARK = 8, LOOP = 9, HEAD = 10, TUNE = 11, LIVE = 12, GLOW = 13, NOW = 14;
  private static final class Wave { String file; double source, at, length; float gain; }
  private static final class Item {
    int kind, color, second, third, fourth;
    double a, b, c, d;
    float y, h, r, w, x, m;
    boolean on, more;
    String name = "", tag = "", pill = "";
    double[] list;
    Wave[] waves;
  }
  private Item[] items = new Item[0];
  private Map<String, int[]> curves = new HashMap<>();
  private final Paint fill = new Paint(), text = new Paint(Paint.ANTI_ALIAS_FLAG), stroke = new Paint(Paint.ANTI_ALIAS_FLAG);
  private final RectF box = new RectF();
  private final Path path = new Path();
  private final float[] radii = new float[8];
  private float[] bars = new float[4096];
  private final Typeface bold = Typeface.create("sans-serif-medium", Typeface.BOLD);
  private double[] live = new double[0];
  private int lives = 0;

  SongPainter() { fill.setAntiAlias(true); stroke.setStyle(Paint.Style.STROKE); stroke.setStrokeJoin(Paint.Join.ROUND); stroke.setStrokeCap(Paint.Cap.ROUND); text.setTypeface(bold); }

  // ---- What is drawn ----

  private static final class Reader {
    final String[] part; int i = 1;
    Reader(String line) { part = line.split("\t", -1); }
    String word() { return i < part.length ? part[i++] : ""; }
    double number() { final String s = word(); return s.isEmpty() ? 0 : Double.parseDouble(s); }
    float point() { return (float) number(); }
    boolean yes() { return word().equals("1"); }
    /** #RRGGBB or #RRGGBBAA. Nothing is nothing. */
    int color() { final String s = word(); if (s.length() < 7) return 0; final int rgb = Integer.parseInt(s.substring(1, 7), 16), a = s.length() > 8 ? Integer.parseInt(s.substring(7, 9), 16) : 255; return (a << 24) | rgb; }
    double[] numbers() { final String s = word(); if (s.isEmpty()) return new double[0]; final String[] x = s.split(","); final double[] out = new double[x.length]; for (int n = 0; n < x.length; n++) out[n] = Double.parseDouble(x[n]); return out; }
  }
  void scene(String all) {
    if (all.isEmpty()) { items = new Item[0]; return; }
    final String[] lines = all.split("\n");
    final Item[] next = new Item[lines.length];
    for (int n = 0; n < lines.length; n++) next[n] = item(new Reader(lines[n]));
    items = next;
  }
  private static Item item(Reader r) {
    final Item x = new Item();
    switch (r.part[0]) {
      case "grid": x.kind = GRID; x.y = r.point(); x.h = r.point(); x.list = r.numbers(); x.a = r.number(); x.color = r.color(); x.second = r.color(); break;
      case "rect": x.kind = RECT; x.a = r.number(); x.b = r.number(); x.y = r.point(); x.h = r.point(); x.r = r.point(); x.color = r.color(); x.second = r.color(); x.w = r.point(); x.name = r.word(); x.third = r.color(); x.x = r.point(); x.m = r.point(); x.fourth = r.color(); break;
      case "clip": x.kind = CLIP; x.a = r.number(); x.b = r.number(); x.y = r.point(); x.h = r.point(); x.w = r.point(); x.color = r.color(); x.second = r.color(); x.third = r.color(); x.fourth = r.color(); x.on = r.yes(); x.more = r.yes(); x.pill = r.word(); x.name = r.word(); x.tag = r.word(); x.c = r.number(); x.d = r.number(); x.x = r.point(); x.list = r.numbers();
        x.waves = new Wave[(r.part.length - r.i) / 5];
        for (int n = 0; n < x.waves.length; n++) { final Wave w = new Wave(); w.file = r.word(); w.source = r.number(); w.at = r.number(); w.length = r.number(); w.gain = (float) Math.pow(r.number(), 0.725); x.waves[n] = w; } // the square root of it, and that as a height
        break;
      case "line": x.kind = LINE; x.list = r.numbers(); x.color = r.color(); x.w = r.point(); x.on = r.yes(); break;
      case "dot": x.kind = DOT; x.a = r.number(); x.y = r.point(); x.r = r.point(); x.color = r.color(); x.second = r.color(); x.w = r.point(); break;
      case "tag": x.kind = TAG; x.a = r.number(); x.y = r.point(); x.w = r.point(); x.h = r.point(); x.name = r.word(); break;
      case "bars": x.kind = BARS; x.a = r.number(); x.color = r.color(); break;
      case "mark": x.kind = MARK; x.a = r.number(); x.color = r.color(); break;
      case "loop": x.kind = LOOP; x.a = r.number(); x.b = r.number(); x.y = r.point(); x.h = r.point(); x.on = r.yes(); x.more = r.yes(); x.color = r.color(); x.second = r.color(); x.third = r.color(); break;
      case "head": x.kind = HEAD; x.y = r.point(); x.h = r.point(); x.name = r.word(); x.color = r.color(); x.tag = r.word(); x.second = r.color(); x.third = r.color(); x.x = r.point(); break;
      case "tune": x.kind = TUNE; x.name = r.word(); x.c = r.number(); x.a = r.number(); x.b = r.number(); x.d = r.number(); x.h = r.point(); x.color = r.color(); x.w = r.point(); break;
      case "live": x.kind = LIVE; x.y = r.point(); x.h = r.point(); x.color = r.color(); x.second = r.color(); break;
      case "glow": x.kind = GLOW; x.color = r.color(); break;
      case "now": x.kind = NOW; x.color = r.color(); x.on = r.yes(); x.more = r.yes(); break;
      default: break;
    }
    return x;
  }
  /** What was sung, and what it becomes: a note for every 480 frames in hundredths of a half tone, 0 where nothing is sung. */
  void curves(String all) {
    final Map<String, int[]> next = new HashMap<>();
    if (!all.isEmpty()) for (String line : all.split("\n")) {
      final int tab = line.indexOf('\t');
      final String[] v = line.substring(tab + 1).split(",");
      final int[] out = new int[v.length];
      for (int i = 0; i < v.length; i++) out[i] = v[i].isEmpty() ? 0 : Integer.parseInt(v[i]);
      next.put(line.substring(0, tab), out);
    }
    curves = next;
  }
  /** The take that is being sung, as it comes in: place and height, one after the other. */
  synchronized void live(double[] list, int count) { live = list; lives = count; }

  // ---- Drawing ----

  private float D, W, H, middle; private double place, scale; // points to pixels, the size, and where the song is
  private double frameAt(float x) { return place + (x - middle) / scale; }
  private float X(double frame) { final double x = middle + (frame - place) * scale; return (float) Math.max(-4000, Math.min(W + 4000, x)); }

  /** True when it has to be drawn again although nothing moves. */
  boolean draw(Canvas c, float width, float height, float density, SongClock clock, long now, Shapes shapes) {
    D = density; W = width; H = height; middle = width / 2; place = clock.place(now); scale = clock.zoom() * D / 48000.0;
    boolean again = false;
    c.save(); c.clipRect(0, 0, W, H);
    for (Item x : items) switch (x.kind) {
      case GRID: grid(c, x); break;
      case RECT: rect(c, x); break;
      case CLIP: clip(c, x, shapes); break;
      case LINE: line(c, x); break;
      case DOT: dot(c, x); break;
      case TAG: tag(c, x); break;
      case BARS: barNumbers(c, x); break;
      case MARK: mark(c, x); break;
      case LOOP: loop(c, x); break;
      case HEAD: head(c, x); break;
      case TUNE: tune(c, x); break;
      case LIVE: live(c, x); break;
      case GLOW: again |= glow(c, x, clock, now); break;
      case NOW: again |= now(c, x, clock, now); break;
      default: break;
    }
    c.restore();
    return again;
  }
  private void flat(Canvas c, float a, float y, float b, float z, int color) { if (b <= a) return; fill.setColor(color); fill.setAntiAlias(false); c.drawRect(a, y, b, z, fill); fill.setAntiAlias(true); }
  private static int faded(int color, double share) { return (color & 0xFFFFFF) | ((int) Math.round((color >>> 24) * Math.max(0, Math.min(1, share))) << 24); }
  /** Words on a line, as many of them as there is room for. Gives back where they end. */
  private float words(Canvas c, String s, float x, float middleY, float size, int color, float room) {
    if (s.isEmpty() || room < 6 * D) return x;
    text.setTextSize(size * D); text.setColor(color);
    float long_ = text.measureText(s);
    if (long_ > room) { final int n = text.breakText(s, true, room - 2 * D, null); if (n < 1) return x; s = s.substring(0, n); long_ = text.measureText(s); }
    c.drawText(s, x, middleY + size * D * 0.355f, text);
    return x + long_;
  }

  /** The lines behind the clips. Dark on grey: a bar almost black, and every finer line lighter. A finer one comes up softly as the song is zoomed in. */
  private void grid(Canvas c, Item x) {
    final float y = x.y * D, z = y + x.h * D, first = Math.max(0, X(0));
    if (first >= W) return;
    flat(c, first, y, W, z, x.color);
    final double bar = x.a, s = scale / D; // points for a frame
    double least = x.list[0];
    int fine = 0;
    for (int i = x.list.length - 1; i >= 0; i--) if (x.list[i] * s >= 9) { least = x.list[i]; fine = i; break; }
    final double four = Math.max(bar * 4, least * 2), from = Math.max(0, frameAt(0)), to = frameAt(W);
    for (long i = (long) Math.floor(from / four); i * four < to; i++) if ((i & 1) == 1) flat(c, Math.max(first, X(i * four)), y, Math.min(W, X((i + 1) * four)), z, x.second);
    int barAt = 0;
    for (int i = 0; i < x.list.length; i++) if (Math.abs(x.list[i] - bar) < 1e-6) barAt = i;
    final float wide = Math.max(1, Math.round(D * 0.75f));
    for (long i = (long) Math.floor(from / least); i * least < to; i++) {
      final double f = i * least;
      // Each line belongs to the coarsest level it lies on.
      int k = fine;
      for (int j = 0; j <= fine; j++) { final double q = f / x.list[j]; if (Math.abs(q - Math.rint(q)) < 1e-6) { k = j; break; } }
      final int depth = Math.max(0, k - barAt);
      final double strong = depth == 0 ? 0.95 : depth == 1 ? 0.72 : depth == 2 ? 0.58 : depth == 3 ? 0.42 : 0.3, come = k == fine ? Math.min(1, 0.45 + (least * s - 9) / 16) : 1;
      final float at = Math.round(X(f));
      flat(c, at, y, at + wide, z, faded(0xFF000000, strong * come));
    }
  }
  private void rect(Canvas c, Item x) {
    float a = X(x.a), b = X(x.b) - D;
    if (b < 0 || a > W) return;
    b = Math.max(b, a + 3 * D);
    final float y = x.y * D, z = y + x.h * D, r = x.r * D, wide = b - a;
    box.set(a, y, b, z); fill.setColor(x.color); c.drawRoundRect(box, r, r, fill);
    if (!x.name.isEmpty() && wide > x.m * D) { final float from = Math.max(a + x.x * D, 6 * D); words(c, x.name, from, (y + z) / 2, x.h < 16 ? 9 : 11.5f, x.third, b - x.x * 0.6f * D - from); }
    if (x.w > 0) { stroke.setStrokeWidth(x.w * D); stroke.setColor(x.second); final float in = x.w * D / 2; box.set(a + in, y + in, b - in, z - in); c.drawRoundRect(box, r, r, stroke); }
    if (x.fourth != 0 && wide > 26 * D) { fill.setColor(x.fourth); final float e = Math.min(5 * D, x.h * D * 0.2f); box.set(a + 3 * D, y + e, a + 5.5f * D, z - e); c.drawRoundRect(box, D, D, fill); box.set(b - 5.5f * D, y + e, b - 3 * D, z - e); c.drawRoundRect(box, D, D, fill); }
  }
  /** color: the clip, second: its bar, third: the name, fourth: the wave. */
  private void clip(Canvas c, Item x, Shapes shapes) {
    final float a = X(x.a), b = Math.max(X(x.b), a + 4 * D);
    if (b < 0 || a > W) return;
    final float y = x.y * D, z = y + x.h * D, bar = x.w * D, r = Math.min(7 * D, (b - a) / 2), left = Math.max(a, -20 * D), right = Math.min(b, W + 20 * D);
    final int alpha = x.more ? 0xD8 : 0xFF;
    // The clip itself, rounded below, under its bar, rounded above.
    for (int i = 0; i < 8; i++) radii[i] = i < 4 ? 0 : r;
    path.reset(); box.set(left, y + bar, right, z); path.addRoundRect(box, radii, Path.Direction.CW); fill.setColor(faded(x.color, alpha / 255.0)); c.drawPath(path, fill);
    for (Wave w : x.waves) wave(c, w, Math.max(a, 0), Math.min(b, W), y + bar + 2 * D, z - 2 * D, x.fourth, shapes);
    fade(c, a, X(x.a + x.c), y + bar, z, true, x.list.length > 0 ? (int) x.list[0] : 0); fade(c, X(x.b - x.d), b, y + bar, z, false, x.list.length > 1 ? (int) x.list[1] : 0);
    for (int i = 0; i < 8; i++) radii[i] = i < 4 ? r : 0;
    path.reset(); box.set(left, y, right, y + bar); path.addRoundRect(box, radii, Path.Direction.CW); fill.setColor(faded(x.second, alpha / 255.0)); c.drawPath(path, fill);
    // The name stays in sight while any of the clip is.
    final float mid = y + bar / 2, size = x.w > 17 ? 12.5f : 10.5f, end = Math.min(b, W) - 5 * D;
    float at = Math.max(a + 5 * D, x.x * D);
    if (!x.pill.isEmpty() && end - at > 24 * D) {
      text.setTextSize((size - 1) * D);
      final float wide = text.measureText(x.pill) + 9 * D;
      if (at + wide < end + 3 * D) { box.set(at - 2 * D, y + 1.5f * D, at - 2 * D + wide, y + bar - 1.5f * D); fill.setColor(x.third); c.drawRoundRect(box, bar / 2, bar / 2, fill); words(c, x.pill, at + 2.5f * D, mid, size - 1, x.second | 0xFF000000, wide); at += wide + 2 * D; }
    }
    at = words(c, x.name, at, mid, size, x.third, end - at);
    if (!x.tag.isEmpty() && end - at > 30 * D) words(c, x.tag, at + 7 * D, mid, size - 1, faded(x.third, 0.72), end - at - 7 * D);
    if (x.on) { stroke.setStrokeWidth(2 * D); stroke.setColor(0xFFFFFFFF); box.set(left + D, y + D, right - D, z - D); c.drawRoundRect(box, r, r, stroke); }
  }
  private void fade(Canvas c, float a, float b, float y, float z, boolean in, int shape) {
    if (b - a < 3 * D || b < 0 || a > W) return;
    // From the quiet end to the loud one, and along the top back again.
    final int parts = shape == 0 ? 1 : 16;
    final float quiet = in ? a : b, loud = in ? b : a;
    path.reset(); path.moveTo(quiet, y); path.lineTo(quiet, z);
    for (int i = 1; i <= parts; i++) path.lineTo(quiet + (loud - quiet) * i / parts, z - (z - y) * shaped((float) i / parts, shape));
    path.close(); fill.setColor(0x99000000); c.drawPath(path, fill);
    stroke.setStrokeWidth(1.4f * D); stroke.setColor(0xCCFFFFFF);
    for (int i = 1; i <= parts; i++) c.drawLine(quiet + (loud - quiet) * (i - 1) / parts, z - (z - y) * shaped((float) (i - 1) / parts, shape), quiet + (loud - quiet) * i / parts, z - (z - y) * shaped((float) i / parts, shape), stroke);
  }
  /** The same as in the engine, see session.cpp. */
  private static float shaped(float x, int shape) { return shape == 1 ? (float) Math.sin(x * Math.PI / 2) : shape == 2 ? x * x : shape == 3 ? x * x * (3 - 2 * x) : x; }
  private void wave(Canvas c, Wave w, float from, float to, float y, float z, int color, Shapes shapes) {
    final SongShape shape = shapes.shape(w.file);
    final double first = Math.max(w.at, frameAt(from)), last = Math.min(w.at + w.length, frameAt(to));
    if (shape == null || last <= first) return;
    // One upright line for every pixel. They keep to places in the song, so nothing flickers while it moves.
    final float step = D > 2.4f ? 1.5f : 1;
    final double wide = step / scale, by = w.source - w.at;
    final long k0 = (long) Math.floor(first / wide), k1 = (long) Math.ceil(last / wide);
    final boolean fine = wide < SongShape.SLICE * 1.2;
    final float mid = (y + z) / 2, room = (z - y) / 2, least = 0.5f * D;
    int n = 0;
    if (bars.length < (k1 - k0 + 1) * 4) bars = new float[(int) (k1 - k0 + 64) * 4];
    for (long k = k0; k < k1; k++) {
      final double f = k * wide + by;
      final float h = Math.max(least, Math.min(1, (fine ? shape.between(f + wide / 2) : shape.loudest(f, f + wide)) * w.gain) * room), at = (float) (middle + (k * wide - place) * scale) + step / 2;
      bars[n++] = at; bars[n++] = mid - h; bars[n++] = at; bars[n++] = mid + h;
    }
    fill.setColor(color); fill.setStrokeWidth(step + 0.02f); fill.setAntiAlias(false);
    c.drawLines(bars, 0, n, fill);
    fill.setAntiAlias(true);
  }
  /** Places and heights in threes: frame, height, and 1 when it stays there until the next. It goes on to both sides. */
  private void line(Canvas c, Item x) {
    final double[] p = x.list; final int n = p.length / 3;
    if (n == 0) return;
    path.reset();
    final float start = Math.max(0, X(0));
    int i = 0;
    while (i < n - 1 && X(p[3 * (i + 1)]) < start) i++;
    path.moveTo(x.on ? X(p[3 * i]) : Math.min(start, X(p[3 * i])), (float) p[3 * i + 1] * D); // `on`: it ends with its points
    for (; i < n; i++) {
      final float at = X(p[3 * i]), y = (float) p[3 * i + 1] * D;
      if (i > 0 && p[3 * i - 1] == 1) path.lineTo(at, (float) p[3 * i - 2] * D);
      path.lineTo(at, y);
      if (at > W) break;
    }
    if (i >= n && !x.on) path.lineTo(W, (float) p[3 * n - 2] * D);
    c.save(); c.clipRect(start, 0, W, H);
    stroke.setColor(x.color); stroke.setStrokeWidth(x.w * D); c.drawPath(path, stroke); c.restore();
  }
  private void dot(Canvas c, Item x) {
    final float at = X(x.a), r = x.r * D;
    if (at < -r * 2 || at > W + r * 2) return;
    if (x.color != 0) { fill.setColor(x.color); c.drawCircle(at, x.y * D, r, fill); }
    if (x.w > 0) { stroke.setColor(x.second); stroke.setStrokeWidth(x.w * D); c.drawCircle(at, x.y * D, r, stroke); }
  }
  private void tag(Canvas c, Item x) {
    final float at = X(x.a), y = x.y * D, half = x.w * D / 2;
    box.set(at - half, y, at + half, y + x.h * D); fill.setColor(0xFFFFFFFF); c.drawRoundRect(box, x.h * D / 2, x.h * D / 2, fill);
    text.setTextSize(12.5f * D); final float wide = Math.min(text.measureText(x.name), 2 * half);
    words(c, x.name, at - wide / 2, y + x.h * D / 2, 12.5f, 0xFF000000, 2 * half);
  }
  private void barNumbers(Canvas c, Item x) {
    final double bar = x.a, points = bar * scale / D;
    long every = 1;
    while (every < 128 && every * points < 44) every *= 2;
    for (long b = Math.max(0, (long) Math.floor(frameAt(-50 * D) / bar / every) * every); b * bar < frameAt(W); b += every) words(c, String.valueOf(b + 1), X(b * bar), 8 * D, 11, x.color, 50 * D);
  }
  private void mark(Canvas c, Item x) { final float at = X(x.a); path.reset(); path.moveTo(at - 5 * D, 0.5f * D); path.lineTo(at + 5 * D, 0.5f * D); path.lineTo(at, 8.5f * D); path.close(); fill.setColor(x.color); c.drawPath(path, fill); }
  /** color: the bar, second: what stands on it, third: its ends when it is too short for them. */
  private void loop(Canvas c, Item x) {
    final float a = X(x.a), b = Math.max(X(x.b), a + 4 * D), y = x.y * D, z = y + x.h * D, wide = (b - a) / D;
    box.set(Math.max(a, -20 * D), y, Math.min(b, W + 20 * D), z); fill.setColor(x.color); c.drawRoundRect(box, 5 * D, 5 * D, fill);
    final float at = wide > 46 ? Math.max(a + 11 * D, 2 * D) : wide >= 17 ? a + (wide - 13) / 2 * D : a + (wide + 11) * D, k = 13 * D / 20;
    path.reset();
    if (x.more) { // a microphone
      box.set(at + 7.2f * k, y + 2 * D + 2.5f * k, at + 12.8f * k, y + 2 * D + 11.5f * k); path.addRoundRect(box, 2.8f * k, 2.8f * k, Path.Direction.CW);
      box.set(at + 4 * k, y + 2 * D + 3.5f * k, at + 16 * k, y + 2 * D + 15.5f * k); path.addArc(box, 0, 180); path.moveTo(at + 10 * k, y + 2 * D + 15.5f * k); path.lineTo(at + 10 * k, y + 2 * D + 17.5f * k);
    } else { // two arrows that go round
      final float u = at, v = y + 2 * D;
      path.moveTo(u + 4 * k, v + 9 * k); path.quadTo(u + 4 * k, v + 5 * k, u + 8 * k, v + 5 * k); path.lineTo(u + 15 * k, v + 5 * k); path.moveTo(u + 12.5f * k, v + 2.5f * k); path.lineTo(u + 15 * k, v + 5 * k); path.lineTo(u + 12.5f * k, v + 7.5f * k);
      path.moveTo(u + 16 * k, v + 11 * k); path.quadTo(u + 16 * k, v + 15 * k, u + 12 * k, v + 15 * k); path.lineTo(u + 5 * k, v + 15 * k); path.moveTo(u + 7.5f * k, v + 12.5f * k); path.lineTo(u + 5 * k, v + 15 * k); path.lineTo(u + 7.5f * k, v + 17.5f * k);
    }
    stroke.setColor(wide >= 17 ? x.second : x.third); stroke.setStrokeWidth(1.25f * D); c.drawPath(path, stroke);
    if (!x.on) return;
    if (wide > 30) { fill.setColor(faded(x.second, 0.55)); for (float e : new float[] { a + 3 * D, b - 6 * D }) { box.set(e, y + 3 * D, e + 3 * D, z - 3 * D); c.drawRoundRect(box, 1.5f * D, 1.5f * D, fill); } }
    else { fill.setColor(x.third); for (float e : new float[] { a - 7 * D, b + 3 * D }) { box.set(e, y + 2 * D, e + 4 * D, z - 2 * D); c.drawRoundRect(box, 2 * D, 2 * D, fill); } }
  }
  /** The name of a track, left of where the song begins. */
  private void head(Canvas c, Item x) {
    final float at = X(0) - middle + x.x * D, room = middle - 46 * D, mid = (x.y + x.h / 2) * D;
    if (at + room < 0) return;
    words(c, x.name, at, mid - 11 * D, 13, x.color, room);
    text.setTextSize(11 * D); final float wide = text.measureText(x.tag) + 16 * D;
    box.set(at, mid + 1 * D, at + wide, mid + 20 * D); fill.setColor(x.second); c.drawRoundRect(box, 9.5f * D, 9.5f * D, fill); words(c, x.tag, at + 8 * D, mid + 10.5f * D, 11, x.third, wide);
  }
  /** c: where the sound begins in the song, d: the note of the top row, h: height of a row. */
  private void tune(Canvas c, Item x) {
    final int[] v = curves.get(x.name);
    if (v == null) return;
    final double a = Math.max(x.a, frameAt(0)), b = Math.min(x.b, frameAt(W));
    final int step = Math.max(1, (int) Math.floor(1.6 * D / (480 * scale)));
    boolean pen = false;
    path.reset();
    for (int i = Math.max(0, (int) Math.floor((a - x.c) / 480) / step * step); i < v.length && i * 480 + x.c < b; i += step) {
      if (v[i] == 0) { pen = false; continue; }
      final float at = X(i * 480 + 240 + x.c), y = (float) ((x.d + 0.5 - v[i] / 100.0) * x.h * D);
      if (pen) path.lineTo(at, y); else path.moveTo(at, y);
      pen = true;
    }
    stroke.setColor(x.color); stroke.setStrokeWidth(x.w * D); c.drawPath(path, stroke);
  }
  /** What is being sung, up to the line. */
  private synchronized void live(Canvas c, Item x) {
    if (lives == 0) return;
    final float from = Math.max(0, X(live[0])), y = x.y * D, z = y + x.h * D, mid = (y + z) / 2, room = (z - y) / 2 - 8 * D;
    box.set(from, y, middle, z); fill.setColor(x.color); c.drawRoundRect(box, 7 * D, 7 * D, fill);
    path.reset(); boolean pen = false; int first = 0;
    for (int i = 0; i < lives; i++) { if (X(live[2 * i]) < -20 * D) first = i; }
    for (int i = first; i < lives; i++) { final float at = Math.min(middle, X(live[2 * i])), h = (float) Math.max(0.6 * D, live[2 * i + 1] * room); if (pen) path.lineTo(at, mid - h); else path.moveTo(at, mid - h); pen = true; }
    for (int i = lives - 1; i >= first; i--) path.lineTo(Math.min(middle, X(live[2 * i])), mid + (float) Math.max(0.6 * D, live[2 * i + 1] * room));
    path.close(); c.save(); c.clipRect(from, y, middle, z); fill.setColor(x.second); c.drawPath(path, fill); c.restore();
  }
  /** The light the line leaves behind while the song runs. It is longer the faster things pass by. */
  private boolean glow(Canvas c, Item x, SongClock clock, long now) {
    final double g = clock.glow(now);
    if (g <= 0) return false;
    final float far = (float) (Math.max(18, Math.min(120, clock.zoom() * 0.5)) * D * (clock.way() > 0 ? -1 : 1));
    fill.setShader(new LinearGradient(middle, 0, middle + far, 0, new int[] { faded(x.color, 0.62 * g), faded(x.color, 0.26 * g), faded(x.color, 0) }, new float[] { 0, 0.4f, 1 }, Shader.TileMode.CLAMP));
    fill.setColor(0xFF000000); c.drawRect(Math.min(middle, middle + far), 0, Math.max(middle, middle + far), H, fill); fill.setShader(null);
    return !clock.runs();
  }
  private double light = 1; private long lightAt;
  /** The line in the middle. Bright while the song runs or a finger aims, and it steps back when nothing happens. */
  private boolean now(Canvas c, Item x, SongClock clock, long now) {
    final boolean need = x.more || clock.moving(now) || clock.rested(now) < 2000;
    final double want = need ? 1 : 0.6, gone = Math.max(0, Math.min(100, now - lightAt));
    lightAt = now; light += (want - light) * (1 - Math.exp(-gone / (need ? 40.0 : 220.0)));
    if (Math.abs(want - light) < 0.01) light = want;
    final float half = D;
    flat(c, middle - half, 0, middle + half, H, faded(x.color, light));
    if (x.on) { fill.setColor(faded(x.color, light)); c.drawCircle(middle, 5 * D, 5 * D, fill); }
    return light != want || (need && !x.more);
  }
}
