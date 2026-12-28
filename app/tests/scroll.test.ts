// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Finger, GLIDE, GLIDE_MS, glideCurve, landing, type Swipe } from '../src/scroll.ts';

const BAR = 96000, GRID = 6000; // 120 BPM
const swipe = (points: number, zoom: number, more: Partial<Swipe> = {}): Swipe => ({ at: 500123, speed: points / (zoom / 48000), scale: zoom / 48000, width: 360, end: 48000 * 180, snap: true, bar: BAR, grid: GRID, moved: 120, ...more });

test('snap off: every swipe glides on and rests anywhere', () => {
  for (const zoom of [12, 48, 400]) for (const v of [0.2, 1, 3, -2]) {
    const s = swipe(v, zoom, { snap: false }), { to } = landing(s), free = Math.max(0, Math.min(s.end, s.at + s.speed * GLIDE));
    assert.ok(Math.abs(to - free) <= 1);
  }
});
test('snap on: a small move is free, a big swipe rests on a bar and never turns back', () => {
  const small = landing(swipe(0.15, 48));
  assert.notEqual(small.to % GRID, 0);
  for (const v of [1.5, 3, -1.5, -3]) { const s = swipe(v, 48, { at: 48000 * 90 + 777 }), { to, ms } = landing(s); assert.equal(to % BAR, 0); assert.ok((to - s.at) * v > 0); assert.ok(ms > 1500); }
});
test('snap on, zoomed right in: a careful move rests on the nearest line of the ruler', () => {
  const s = swipe(0, 400, { moved: 60, at: 500123 }), { to, ms } = landing(s);
  assert.equal(to, Math.round(500123 / GRID) * GRID); assert.ok(ms > 0 && ms < 300);
});
test('a finger that stops before lifting leaves the song where it is', () => {
  assert.deepEqual(landing(swipe(0, 48)), { to: 500123, ms: 0 });
  const f = new Finger(); for (let i = 0; i < 8; i++) f.add(i * 10, 1000 + i * 16);
  assert.ok(Math.abs(f.speed(1115) - 10 / 16) < 0.01); assert.equal(f.speed(1400), 0);
});
test('the song never glides past its ends', () => {
  assert.equal(landing(swipe(-5, 48, { at: 60000 })).to, 0);
  assert.equal(landing(swipe(5, 12, { at: 48000 * 179 })).to, 48000 * 180);
});
test('the glide starts at the speed of the finger and slows down all the way', () => {
  assert.equal(glideCurve(0), 0); assert.equal(glideCurve(1), 1);
  let last = 1e9; for (let x = 0; x < 1; x += 0.05) { const step = glideCurve(x + 0.05) - glideCurve(x); assert.ok(step > 0 && step < last); last = step; }
  assert.ok(Math.abs((glideCurve(0.001) / (0.001 * GLIDE_MS)) * GLIDE - 1) < 0.02);
});
