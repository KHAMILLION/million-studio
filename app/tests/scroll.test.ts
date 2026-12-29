// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Finger, gentle, GLIDE, glideCurve, HARD, landing, magnet, restingLine, type Glide, type Swipe } from '../src/scroll.ts';

const LINES = { bar: 96000, beat: 24000, grid: 6000 }; // 120 BPM
const swipe = (points: number, zoom: number, more: Partial<Swipe> = {}): Swipe => ({ at: 48000 * 90 + 777, speed: points / (zoom / 48000), scale: zoom / 48000, end: 48000 * 180, snap: true, ...LINES, ...more });
/** Points per ms the song moves at right after the finger lifts. */
const firstSpeed = (s: Swipe, g: Glide) => ((g.to - s.at) * s.scale * glideCurve(0.5 / g.ms, g.k)) / 0.5;

test('a hard swipe flows freely and rests anywhere, with snap on or off', () => {
  for (const snap of [true, false]) for (const v of [0.6, 1.5, -1.5]) { const s = swipe(v, 48, { snap }), g = landing(s); assert.ok(Math.abs(g.to - s.at - s.speed * GLIDE) < Math.abs(s.speed * GLIDE) * 0.01); assert.notEqual(g.to % LINES.grid, 0); assert.ok(g.ms > 1500); }
});
test('both ways are equally light: the song leaves with the speed of the finger, also when it will reach an end', () => {
  for (const zoom of [12, 48, 400]) for (const at of [48000 * 2, 48000 * 90, 48000 * 178]) for (const v of [0.5, 1, 3, 6]) for (const way of [1, -1]) {
    const s = swipe(v * way, zoom, { at }), g = landing(s);
    if (g.to === at) continue;
    assert.ok(Math.abs(firstSpeed(s, g) / (v * way) - 1) < 0.05, `${zoom} ${at} ${v * way}: ${firstSpeed(s, g)}`); assert.ok(g.to >= 0 && g.to <= s.end);
  }
});
test('snap on: a careful move goes onto a line only right beside it, and rests anywhere else in the bar', () => {
  for (const [zoom, step] of [[12, LINES.bar], [48, LINES.bar], [120, LINES.beat], [400, LINES.grid]] as const) {
    assert.equal(restingLine(LINES, zoom / 48000), step);
    const scale = zoom / 48000, free: number[] = [];
    for (let at = step * 20; at <= step * 21; at += 1 / scale) { const g = landing(swipe(0.05, zoom, { at })), near = Math.min(at - step * 20, step * 21 - at) * scale; if (near <= Math.min(7, (step * scale) / 6)) { assert.equal(g.to % step, 0); assert.ok(g.ms <= 260); } else { assert.equal(g.to, Math.round(at)); free.push(g.to); } }
    // Two thirds of the way from line to line and more are free, the middle too.
    assert.ok(free.length / (step * scale) > 0.6, `${zoom}: ${free.length / (step * scale)}`);
  }
});
test('a control follows a quick finger, and a slow one moves it finely', () => {
  assert.equal(gentle(12, 16), 12); assert.ok(gentle(1, 50) < 0.2); assert.equal(gentle(-1, 50), -gentle(1, 50)); let last = 0; for (let v = 0.1; v < 20; v += 0.1) { const now = gentle(v, 16); assert.ok(now > last); last = now; }
});
test('snap off: a careful move stays where the finger leaves it', () => {
  const s = swipe(0, 400, { snap: false }); assert.deepEqual(landing(s), { to: s.at, ms: 0, k: 1 }); assert.ok(HARD > 0.1);
});
test('a careful finger feels a line, and the song never jumps or turns back under it', () => {
  const scale = 48 / 48000; let last = -1e9;
  for (let points = -40; points <= 40; points += 0.5) { const to = magnet(96000 * 5 + points / scale, 96000, scale); assert.ok(to >= last && (to - last) * scale < 1.1 || last < 0); last = to; }
  assert.equal(magnet(96000 * 5, 96000, scale), 96000 * 5); assert.ok(Math.abs(magnet(96000 * 5 + 4 / scale, 96000, scale) - 96000 * 5) * scale < 2.5);
});
test('a finger that stops before lifting has no speed', () => {
  const f = new Finger(); for (let i = 0; i < 8; i++) f.add(i * 10, 1000 + i * 16);
  assert.ok(Math.abs(f.speed(1115) - 10 / 16) < 0.01); assert.equal(f.speed(1400), 0);
});
test('the glide slows down all the way', () => {
  for (const k of [5, 1, 0.1]) { assert.equal(glideCurve(0, k), 0); assert.equal(glideCurve(1, k), 1); let last = 1e9; for (let x = 0; x < 0.99; x += 0.05) { const step = glideCurve(x + 0.05, k) - glideCurve(x, k); assert.ok(step > 0 && step < last); last = step; } }
});
