// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

package studio.million.engine;

/**
 * Where the song stands under the line, and how far it is zoomed in. There is
 * one of these, and every picture of the song reads it once for each frame it
 * draws. Place and zoom are therefore always from the same moment, in every
 * picture, whatever the rest of the app is busy with.
 *
 * Times are in milliseconds, places in frames of sound, zoom in points a second.
 */
final class SongClock {
  static final double RATE = 48; // frames in a millisecond
  private static final long WAIT = 1500; // ms it runs on without hearing from the app
  private static final double CATCH = 110, JUMP = 12000;

  private double at, speed, error, from, to, k = 1;
  private long since, begun;
  private double ms;
  private volatile double zoom = 48;
  private boolean running;
  private double glow, way = 1;
  private long glowAt;
  private long touched;

  /** The song stands at `place`. When it runs, it goes on from there by itself. */
  synchronized void at(double place, boolean runs, boolean busy, long now) {
    final double shown = place(now), next = runs && ms == 0 ? shown - place : 0;
    // A small difference is made up for without being seen. A large one is a jump, as at the end of a loop.
    error = Math.abs(next) < JUMP ? next : 0;
    if (!runs && place != at) way = place > at ? 1 : -1;
    if (runs) way = 1;
    if (busy) touched = now;
    at = place; since = now; running = runs; speed = runs ? RATE : 0; ms = 0;
  }
  /** One long movement that fades out, as after a swipe. */
  synchronized void glide(double a, double b, double time, double curve, long now) { from = a; to = b; ms = Math.max(1, time); k = curve; begun = now; running = false; error = 0; way = b >= a ? 1 : -1; touched = now; }
  void zoom(double z) { zoom = z; }
  double zoom() { return zoom; }

  synchronized double place(long now) {
    if (ms > 0) { final double x = (now - begun) / ms; return x >= 1 ? to : from + (to - from) * (1 - Math.exp(-k * x)) / (1 - Math.exp(-k)); }
    final double t = Math.max(0, Math.min(WAIT, now - since));
    return at + speed * t + (error == 0 ? 0 : error * Math.exp(-t / CATCH));
  }
  synchronized boolean moving(long now) { return ms > 0 ? now - begun < ms : running && now - since < WAIT; }
  synchronized boolean runs() { return running; }
  synchronized double way() { return way; }
  /** How much of the light behind the line is there: it comes up as the song begins to run, and fades when it stands. */
  synchronized double glow(long now) {
    final double want = running && now - since < WAIT ? 1 : ms > 0 && now - begun < ms * 0.5 ? 0.7 : 0, gone = Math.min(100, Math.max(0, now - glowAt));
    glowAt = now; glow += (want - glow) * (1 - Math.exp(-gone / 90.0));
    if (want == 0 && glow < 0.01) glow = 0;
    return glow;
  }
  synchronized long rested(long now) { return now - touched; }
}
