// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { createProject, parseProject, serialiseProject, toEngineSong, type Project } from '../src/format.ts';
import * as M from '../src/master.ts';

const heard = (p: Project) => toEngineSong(p, () => 'file:///a').song.master;

test('mastering: off without a measured mix, on with one, and saved with the song', () => {
  let p = createProject('Song'); assert.ok(heard(p).every((e) => !e.enabled)); assert.equal(heard(p).length, 3);
  p = M.setFinish(p, {}); assert.ok(heard(p).every((e) => !e.enabled)); // nothing is known about the mix yet
  p = M.setFinish(p, { lufs: -23, mix: 'x' }); assert.ok(heard(p).every((e) => e.enabled)); assert.deepEqual(parseProject(serialiseProject(p)).project.master, p.master);
  assert.ok(heard(M.unfinished(p)).every((e) => !e.enabled)); assert.equal(M.colorOf({ ...p.master.finish!, color: 'from a newer version' }).id, 'clean');
  const old = JSON.parse(serialiseProject(createProject('Old'))); old.formatVersion = '0.7.0'; assert.equal(parseProject(JSON.stringify(old)).project.master.finish, undefined);
});
test('a quiet mix is turned up by as much as a loud one is turned down', () => {
  const gain = (lufs: number, amount: number) => heard(M.setFinish(createProject('Song'), { lufs, amount, mix: 'x' }))[2].params.gainDb;
  assert.ok(Math.abs(gain(-30, 0.4) - gain(-10, 0.4) - 20) < 1e-9); assert.ok(gain(-20, 1) > gain(-20, 0) + 8.9); assert.equal(gain(-59, 1), 24);
});
test('the sign of a mix changes with the mix and not with the mastering', () => {
  const p = createProject('Song'), sign = (q: Project) => M.mixSign(toEngineSong(q, () => 'file:///a').song), t = { id: 't', type: 'audio' as const, role: 'voice' as const, name: 'V', gainDb: 0, pan: 0, mute: false, solo: false, effects: [], automation: [], clips: [], takeGroups: [] };
  const one = { ...p, tracks: [t] }, louder = { ...p, tracks: [{ ...t, gainDb: 0.1 }] }; assert.notEqual(sign(one), sign(louder)); assert.equal(sign(one), sign(M.setFinish(one, { lufs: -12, amount: 0.9 })));
});
test('what the engine is told is what its own test listens to', () => {
  // The engine test plays a song of -20 LUFS through every line here and measures what comes out.
  const lines = M.COLORS.flatMap((c) => [0, M.FIRST_AMOUNT, 0.7, 1].map((amount) => `${c.id} ${M.targetOf(amount)} ${heard(M.setFinish(createProject('Song'), { color: c.id, amount, lufs: -20, mix: 'x' })).map((e) => `${e.type}:${Object.entries(e.params).map(([k, v]) => `${k}=${Math.round(v * 1000) / 1000}`).join(',')}`).join(';')}`)).join('\n') + '\n', file = fileURLToPath(new URL('./master.txt', import.meta.url).href);
  if (process.env.WRITE_STYLES) writeFileSync(file, lines);
  assert.equal(readFileSync(file, 'utf8'), lines, 'run WRITE_STYLES=1 npm test, then the engine tests');
});
