// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

package studio.million.engine;

import java.util.ArrayList;

/**
 * How loud a sound is, for drawing it: the loudest value of every slice, of
 * every two slices, every four, and so on. Any stretch is found in a moment and
 * never misses a short loud sound, so the picture stays the same while zooming.
 */
final class SongShape {
  static final double SLICE = 240; // frames in one slice
  /** Quiet words are drawn a little higher than they are, so they can be seen. */
  static final float[] HEIGHT = new float[256];
  static { for (int i = 0; i < 256; i++) HEIGHT[i] = (float) Math.pow(i / 255.0, 1.45); }
  final byte[][] level;

  /** Two hex digits for each slice. */
  SongShape(byte[] text, int length) {
    final ArrayList<byte[]> all = new ArrayList<>();
    byte[] now = new byte[length >> 1];
    for (int i = 0; i < now.length; i++) now[i] = (byte) (digit(text[2 * i]) * 16 + digit(text[2 * i + 1]));
    all.add(now);
    while (now.length > 1) {
      final byte[] half = new byte[(now.length + 1) >> 1];
      for (int i = 0; i < now.length; i++) if ((now[i] & 255) > (half[i >> 1] & 255)) half[i >> 1] = now[i];
      all.add(half); now = half;
    }
    level = all.toArray(new byte[0][]);
  }
  private static int digit(byte c) { return c < 58 ? c - 48 : (c | 32) - 87; }

  /** The height between two frames, 0 to 1. */
  float loudest(double from, double to) {
    final int a = Math.max(0, (int) Math.floor(from / SLICE)), b = Math.max(a, (int) Math.ceil(to / SLICE) - 1);
    if (level[0].length == 0 || to <= 0) return 0;
    final int k = Math.min(level.length - 1, Math.max(0, 31 - Integer.numberOfLeadingZeros(b - a + 1)));
    final byte[] l = level[k];
    int top = 0;
    for (int i = a >> k, end = Math.min(l.length - 1, b >> k); i <= end; i++) top = Math.max(top, l[i] & 255);
    return HEIGHT[top];
  }
  /** The height at one place, going smoothly from one slice to the next. For when a slice is wider than a point on the screen. */
  float between(double frame) {
    final byte[] l = level[0];
    final double at = frame / SLICE - 0.5;
    if (at < -0.5 || at > l.length - 0.5 || l.length == 0) return 0;
    final int i = (int) Math.floor(at);
    final float x = (float) ((1 - Math.cos(Math.PI * (at - i))) / 2);
    return height(l, i) * (1 - x) + height(l, i + 1) * x;
  }
  private static float height(byte[] l, int i) { return HEIGHT[l[Math.max(0, Math.min(l.length - 1, i))] & 255]; }
}
