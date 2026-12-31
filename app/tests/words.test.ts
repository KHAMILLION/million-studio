// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { plainly } from '../src/words.ts';

const native = (cause: string) => new Error(`Call to function 'MillionEngine.importAudio' has been rejected.\n→ Caused by: ${cause}`);

test('What went wrong is said without the names of functions and classes', () => {
  assert.equal(plainly(native('java.io.IOException: This file has no sound in it')), 'This file has no sound in it');
  assert.equal(plainly(native('java.lang.SecurityException: studio.million.poc has no access to content://media/external/audio/media/18')), 'This file cannot be opened. Save it on your phone, then try again.');
  assert.equal(plainly(native('java.io.IOException: write failed: ENOSPC (No space left on device)')), 'There is no space left on your phone.');
  assert.equal(plainly(native('java.lang.IllegalStateException')), 'Something went wrong. Try again.');
  assert.equal(plainly(native('studio.million.engine.DriveHttp$Refused: 403 Not allowed: x')), '403 Not allowed: x');
  assert.equal(plainly(new Error("Call to function 'MillionEngine.play' has been rejected.")), 'Something went wrong. Try again.');
});
test('Our own sentences stay as they are', () => {
  for (const x of ['The project file is damaged: lyrics', 'This is not a Million Studio project', 'Google Drive is busy', 'SIGN_IN', 'song.wav: no sound']) assert.equal(plainly(new Error(x)), x);
  assert.equal(plainly('Cancelled'), 'Cancelled');
});
