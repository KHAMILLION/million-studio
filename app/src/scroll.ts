// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

// How the song moves under a finger and after it. Only numbers here, so it can be tested alone.
//
// A hard swipe always flows freely, at the speed the finger had. A careful
// move, with the finger held on the song, rests exactly where it is left. Only
// right beside a line of the ruler, with snap on, it goes onto that line.

export const GLIDE = 480; // ms in which the speed falls to about a third
export const HARD = 0.45; // points per ms: from here on it is a swipe and not a careful move
const ROOM = 44; // points a line must have around it before the song rests on it
const PULL = 7; // points from a line in which it draws the song in. Everywhere else is free
const pull = (step: number, scale: number): number => Math.min(PULL, (step * scale) / 6);

export interface Lines { bar: number; beat: number; grid: number } // frames
/** The finest line that still has room around it: bars from far away, parts of a beat close up. */
export const restingLine = (l: Lines, scale: number): number => [l.grid, l.beat, l.bar].find((s) => s * scale >= ROOM) ?? l.bar;

export interface Glide { to: number; ms: number; k: number }
export interface Swipe extends Lines {
  at: number; // frame under the line when the finger lifts
  speed: number; // frames per ms, forwards is positive
  scale: number; // points per frame
  end: number; // last frame that makes sense
  snap: boolean;
}
/** Where a movement comes to rest and how long it takes. */
export function landing(s: Swipe): Glide {
  const end = Math.max(s.end, s.at), fast = Math.abs(s.speed * s.scale);
  if (!s.snap || fast >= HARD) {
    if (fast < 0.04) return { to: Math.round(s.at), ms: 0, k: 1 };
    const way = s.speed * GLIDE, free = s.at + way * (1 - Math.exp(-5));
    if (free >= 0 && free <= end) return { to: Math.round(free), ms: GLIDE * 5, k: 5 };
    // It reaches the start or the end on the way. It must not slow down for
    // that before it gets there, or the song would feel heavy.
    const to = free < 0 ? 0 : end, share = Math.min(0.9932, (to - s.at) / way), k = -Math.log(1 - share);
    return { to: Math.round(to), ms: Math.max(0, GLIDE * k), k: Math.max(0.01, k) };
  }
  const step = restingLine(s, s.scale), line = Math.max(0, Math.round(s.at / step) * step), points = Math.abs(line - s.at) * s.scale;
  if (points > pull(step, s.scale)) return { to: Math.round(s.at), ms: 0, k: 1 };
  return { to: Math.round(line), ms: points < 0.5 ? 0 : 120 + points * 3, k: 4 };
}
/** Share of the way after `x` (0 to 1) of the time. Starts at the finger's speed and fades out. */
export const glideCurve = (x: number, k = 5): number => (x >= 1 ? 1 : (1 - Math.exp(-k * x)) / (1 - Math.exp(-k)));

/** A careful finger feels the lines: close to one, the song moves less than the finger. Never a jump. */
export function magnet(frame: number, step: number, scale: number): number {
  const line = Math.round(frame / step) * step, off = (frame - line) * scale, reach = pull(step, scale);
  return Math.abs(off) >= reach ? frame : line + (off * Math.abs(off)) / reach / scale;
}

/** Remembers the last moments of a finger, to know its speed. */
export class Finger {
  private seen: { x: number; t: number }[] = [];
  reset(): void { this.seen = []; }
  add(x: number, t = Date.now()): void { this.seen.push({ x, t }); if (this.seen.length > 12) this.seen.shift(); }
  /** Points per ms. A finger that rested before lifting has none. */
  speed(t = Date.now()): number {
    const last = this.seen[this.seen.length - 1], from = this.seen.find((s) => last && last.t - s.t <= 90);
    if (!last || !from || t - last.t > 70 || last.t - from.t < 8) return 0;
    return Math.max(-7, Math.min(7, (last.x - from.x) / (last.t - from.t)));
  }
}

/**
 * How far a control goes for a movement of the finger. A quick finger takes it
 * along, a slow one moves it in small steps, so 0.1 can be reached as well.
 */
export function gentle(points: number, ms: number): number {
  const speed = Math.abs(points) / Math.max(1, Math.min(50, ms)); // a rest before the movement does not count
  return points * Math.max(0.15, Math.min(1, 0.15 + (speed - 0.025) * 9));
}
