// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { nameSections, syllables } from '../src/guide.ts';
const t: [string, number][] = [['City lights are fading slow', 7], ['I still know the road back home', 7], ['If the night forgets my name', 7], ["I'll be singing all the same", 7], ['Carry me, carry me, over the line', 10], ['Carry me till the morning is mine', 9], ['radio', 3], ['station', 2], ['wanted', 2], ['walked', 1], ['little', 2], ['places', 2], ['Ọmọ mi', 3], ['beautiful people', 5], ['', 0], ['fire burning', 3], ['are the ones', 3], ['I radio Lagos at midnight', 9]];
test('syllables are counted well enough to compare lines', () => { for (const [line, n] of t) assert.equal(syllables(line), n, line); });
test('verses are numbered in the order they stand', () => {
  const kinds = ['Verse', 'Chorus', 'Verse', 'Bridge', 'Verse'].map((kind) => ({ kind, name: 'old' }));
  assert.deepEqual(nameSections(kinds).map((x) => x.name), ['Verse 1', 'Chorus', 'Verse 2', 'Bridge', 'Verse 3']);
});
