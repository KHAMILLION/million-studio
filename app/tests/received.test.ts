// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { isProjectFile, songName } from '../src/received.ts';

test('a file from another app is a sound, or a song of ours', () => {
  for (const [name, type] of [['beat.mp3', 'audio/mpeg'], ['clip.mp4', 'video/mp4'], ['voice.opus', 'application/ogg'], ['old.flac', 'application/octet-stream'], ['1000045', 'audio/x-wav']]) assert.ok(!isProjectFile({ name, type }), name);
  for (const [name, type] of [['Rain 2026-12-31.million', 'application/octet-stream'], ['Rain.million', 'audio/mpeg'], ['document', 'application/octet-stream'], ['Rain.million.zip', 'application/zip']]) assert.ok(isProjectFile({ name, type }), name);
});
test('the name of the file is a name for the song, when people can read it', () => {
  assert.equal(songName('afro_beat  102bpm (1).mp3'), 'afro beat 102bpm'); assert.equal(songName('Rain on me.final.wav'), 'Rain on me.final'); assert.equal(songName('1000034567'), ''); assert.equal(songName('msf:1234.mp3'), ''); assert.equal(songName('x'.repeat(99) + '.mp3').length, 60);
});
