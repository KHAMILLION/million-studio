// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { framesPerBar } from '../src/edit.ts';
import { createProject } from '../src/format.ts';
import { HELP } from '../src/help.ts';
import { addPart, mergeParts, nextPart, partEnd, partsOf, pastePart, splitPart } from '../src/sections.ts';

const song = () => { let p = addPart(createProject('x'), 0, 'Verse').project; const bar = framesPerBar(p); p = { ...p, parts: [{ ...partsOf(p)[0], lengthFrames: bar * 4 }] }; return { p, bar, id: partsOf(p)[0].id }; };

test('A part is cut at the line, and only when the line is on it', () => {
  const { p, bar, id } = song(), r = splitPart(p, id, bar * 1.5)!;
  assert.deepEqual(partsOf(r.project).map((x) => [x.name, x.startFrame, x.lengthFrames]), [['Verse', 0, bar * 1.5], ['Verse 2', bar * 1.5, bar * 2.5]]);
  assert.equal(splitPart(p, id, bar * 5), null); assert.equal(splitPart(p, id, 10), null); assert.equal(splitPart(p, 'nobody', bar), null);
});
test('A copied part is as long as the first and makes room for itself', () => {
  const { p, bar } = song(), [x] = partsOf(p), two = pastePart(p, x, partEnd(x)).project, on = pastePart(two, x, bar * 2).project;
  assert.deepEqual(partsOf(two).map((y) => [y.name, y.startFrame / bar, y.lengthFrames / bar]), [['Verse', 0, 4], ['Verse 2', 4, 4]]);
  assert.deepEqual(partsOf(on).map((y) => [y.startFrame / bar, y.lengthFrames / bar]), [[0, 2], [2, 4], [6, 2]]);
});
test('Two parts become one, also over room between them', () => {
  const { p, bar, id } = song(), [x] = partsOf(p), two = pastePart(p, x, bar * 6).project;
  assert.equal(nextPart(two, id)?.startFrame, bar * 6);
  const one = mergeParts(two, id); assert.deepEqual(partsOf(one).map((y) => [y.name, y.startFrame, y.lengthFrames / bar]), [['Verse', 0, 10]]);
  assert.equal(mergeParts(one, id), one);
});
test('Every question mark says what, when and how, in few words', () => {
  for (const [id, x] of Object.entries(HELP)) { assert.equal(x.how.length, 3, id); for (const t of [x.what, x.when, ...x.how]) assert.ok(t.length > 12 && t.length < 130 && t.endsWith('.'), `${id}: ${t}`); }
});
