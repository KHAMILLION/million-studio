// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

// How the song keeps moving after a swipe. Only numbers here, so it can be tested alone.

export const GLIDE = 480; // ms in which the speed falls to about a third
export const GLIDE_MS = GLIDE * 5; // after this it stands still
const BIG = 0.55; // of the screen: a swipe that goes further than this is a journey, not a small move
export const CLOSE_UP = 240; // points for each second of music: zoomed in for exact work

export interface Swipe {
  at: number; // frame under the line when the finger lifts
  speed: number; // frames per ms, forwards is positive
  scale: number; // points per frame
  width: number; // of the screen
  end: number; // last frame that makes sense
  snap: boolean;
  bar: number; // frames
  grid: number; // frames of the finest line on the ruler
  moved: number; // points the finger went
}
/**
 * Where a swipe comes to rest. With snap off it is always free. With snap on, a
 * big swipe lands on a bar, and close-up work lands on the nearest line of the
 * ruler. Everything in between is free too.
 */
export function landing(s: Swipe): { to: number; ms: number } {
  const hold = (f: number) => Math.max(0, Math.min(Math.max(s.end, s.at), f));
  const slow = Math.abs(s.speed * s.scale) < 0.08; // points per ms: the finger had stopped
  const free = hold(s.at + (slow ? 0 : s.speed * GLIDE)), way = Math.abs(free - s.at) * s.scale + Math.abs(s.moved);
  let to = free;
  if (s.snap && free > 0) {
    const near = (step: number) => {
      const n = hold(Math.round(free / step) * step);
      // Never back against the swipe.
      return slow || (n - s.at) * s.speed >= 0 ? n : hold((s.speed > 0 ? Math.ceil(s.at / step) : Math.floor(s.at / step)) * step);
    };
    if (!slow && way > s.width * BIG) to = near(s.bar);
    else if (s.scale * 48000 >= CLOSE_UP) to = near(s.grid);
  }
  to = Math.round(to);
  const points = Math.abs(to - s.at) * s.scale;
  return { to, ms: points < 0.5 ? 0 : slow ? 160 : GLIDE_MS };
}
/** Share of the way after `x` (0 to 1) of the time. Starts at the finger's speed and fades out. */
export const glideCurve = (x: number): number => (x >= 1 ? 1 : (1 - Math.exp(-5 * x)) / (1 - Math.exp(-5)));

/** Remembers the last moments of a finger, to know its speed when it lifts. */
export class Finger {
  private seen: { x: number; t: number }[] = [];
  reset(): void { this.seen = []; }
  add(x: number, t = Date.now()): void { this.seen.push({ x, t }); if (this.seen.length > 12) this.seen.shift(); }
  /** Points per ms. A finger that rested before lifting has none. */
  speed(t = Date.now()): number {
    const last = this.seen[this.seen.length - 1], from = this.seen.find((s) => last && last.t - s.t <= 90);
    if (!last || !from || t - last.t > 70 || last.t - from.t < 8) return 0;
    return Math.max(-6, Math.min(6, (last.x - from.x) / (last.t - from.t)));
  }
}
