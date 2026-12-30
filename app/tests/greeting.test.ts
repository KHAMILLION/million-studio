// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { greeting, ofTheDay } from '../src/greeting.ts';
import { beatsOf, secondsOf, syllables } from '../src/guide.ts';
import { clockIn } from '../src/ui/time.ts';

const at = (h: number, d = 30) => new Date(2026, 11, d, h, 15);
test('Home says hello by the time of day, and has many lines', () => {
  assert.deepEqual([3, 8, 13, 18, 23].map((h) => greeting({ now: at(h), name: 'A', turn: 0 }).hello), ['Good evening', 'Good morning', 'Good afternoon', 'Good evening', 'Good evening']);
  const lines = new Set(Array.from({ length: 200 }, (_, turn) => greeting({ now: at(9), name: 'A', turn, song: 'Without You', days: 1 }).line)); assert.ok(lines.size > 18); assert.ok(lines.has('"Without You" is waiting for you.'));
  for (const l of lines) assert.ok(l.length < 48 && !l.includes('\u2014'), l);
  assert.equal(ofTheDay([1, 2, 3], at(1)), ofTheDay([1, 2, 3], at(23))); assert.notEqual(ofTheDay([1, 2, 3], at(9, 30)), ofTheDay([1, 2, 3], at(9, 31)));
});
test('words flow as long as their syllables need', () => {
  assert.equal(beatsOf(5, 100), 2); assert.equal(beatsOf(9, 100), 4); assert.equal(beatsOf(18, 100), 8); assert.equal(beatsOf(60, 100), 16); assert.equal(beatsOf(0, 100), 0);
  // A faster song gives a line more beats, and never more than about four and a half syllables a second.
  for (const bpm of [60, 90, 120, 160]) for (const n of [3, 8, 12, 20]) assert.ok(n / ((beatsOf(n, bpm) * 60) / bpm) <= 4.4 || beatsOf(n, bpm) === 16);
  assert.ok(secondsOf('Oh my love, stay with me', 100) < secondsOf('I was walking down the road in the morning when nobody told me anything', 100)); assert.ok(syllables('Oh my love') === 3); assert.ok(secondsOf('', 120) > 0);
});
test('the clock counts in four ways', () => {
  const s = 48000, beat = 24000; assert.equal(clockIn('time', 83.45 * s, beat, 4), '1:23.4'); assert.equal(clockIn('exact', 83.4567 * s, beat, 4), '1:23.456'); assert.equal(clockIn('frames', 83.5 * s, beat, 4), '1:23:15');
  assert.equal(clockIn('bars', 0, beat, 4), '1.1.1'); assert.equal(clockIn('bars', beat * 5.5, beat, 4), '2.2.3'); assert.equal(clockIn('bars', beat * 3, beat, 3), '2.1.1'); assert.equal(clockIn('time', -s, beat, 4), '-0:01.0');
});
