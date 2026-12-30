// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { formOf, inWords, mbPerMinute, START, stepsOf, timeLeft, withType } from '../src/exportform.ts';

const part = { from: 48000, to: 96000 };
test('the usual export needs no extra step, everything else gets one', () => {
  assert.equal(formOf(START, part), null); assert.equal(stepsOf(START), 1); assert.equal(inWords(START), '24-bit, 48 kHz, stereo');
  assert.deepEqual(formOf({ ...START, bits: 16, rate: 44100, mono: true, part: true, normalise: true }, part), { rate: 44100, channels: 1, bits: 16, from: 48000, to: 96000, normalise: true });
  const mp3 = withType({ ...START, normalise: true }, 'mp3'); assert.equal(mp3.kbps, 320); assert.equal(stepsOf(mp3), 3); assert.equal(formOf(mp3, part)!.bits, 24); assert.equal(formOf(mp3, part)!.to, 0);
});
test('formats keep what they can', () => {
  assert.equal(withType({ ...START, bits: 32 }, 'aiff').bits, 24); assert.equal(withType(withType(START, 'mp3'), 'm4a').kbps, 256); assert.equal(withType({ ...START, bits: 32 }, 'mp3').bits, 32);
  assert.ok(Math.abs(mbPerMinute(START) - 17.28) < 0.01); assert.ok(Math.abs(mbPerMinute(withType(START, 'mp3')) - 2.4) < 0.01);
});
test('the time left is said only when it can be known', () => {
  assert.equal(timeLeft(0.01, 9000), ''); assert.equal(timeLeft(0.5, 20000), 'About 20 seconds left'); assert.equal(timeLeft(0.1, 20000), 'About 3 minutes left'); assert.equal(timeLeft(0.98, 60000), 'Almost done');
});
