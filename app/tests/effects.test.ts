// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { test } from 'node:test';

import * as E from '../src/edit.ts';
import * as F from '../src/effects.ts';
import { createProject, engineEffects, parseProject, serialiseProject, toEngineSong, type Project } from '../src/format.ts';

const song = (): Project => { const p = createProject('Song'); return E.addTrack(p, E.voiceTrack(p)); }, id = (p: Project) => p.tracks[0].id, voice = (p: Project) => p.tracks[0], save = (p: Project) => parseProject(serialiseProject(p));

test('every knob of every unit goes there and back, rests inside its range and starts with a named setting', () => {
  for (const x of F.UNITS) {
    const fresh = F.freshParams(x);
    assert.ok(x.settings.length >= 3, x.name); assert.equal(F.settingOf({ id: 'e', type: x.type, version: 1, enabled: true, params: { ...fresh, ...F.paramsFor(x.settings[0], 120) } }, 120), 0, x.name);
    for (const n of x.knobs) {
      assert.ok(n.rest >= n.min && n.rest <= n.max && n.help.length > 5 && n.show(n.rest), `${x.name} ${n.name}`); assert.ok(n.key in fresh, `${x.name} ${n.key}`);
      for (const at of [0, 0.3, 1]) assert.ok(Math.abs(F.placeOf(n, F.valueAt(n, at)) - at) < 1e-9);
    }
    for (const q of x.settings) for (const [k, v] of Object.entries(F.paramsFor(q, 95))) { const n = x.knobs.find((o) => o.key === k); if (n) assert.ok(v >= n.min - 1e-9 && v <= n.max + 1e-9, `${x.name} ${q.name} ${k} ${v}`); }
  }
});
test('presets hold known units, have their own names and stand in a tab', () => {
  assert.equal(new Set(F.PRESETS.map((x) => x.id)).size, F.PRESETS.length);
  for (const x of F.PRESETS) { assert.ok(x.effects.length && x.effects.length <= F.MOST_UNITS); assert.ok(x.tabs.length && x.tabs.every((t) => F.TABS.includes(t))); assert.ok(x.effects.every((e) => F.unitOf(e.type))); }
  for (const t of F.TABS) assert.ok(F.PRESETS.filter((x) => x.tabs.includes(t)).length >= 3, t);
});
test('a preset stays the preset until something in it is changed, and is saved with the song', () => {
  let p = song(); assert.equal(voice(p).effects.length, 0); assert.equal(F.fxOn(voice(p)), false);
  p = F.applyPreset(p, id(p), F.PRESETS[1]); assert.deepEqual(voice(p).preset, { id: 'Afro lead' }); assert.ok(F.sameChain(voice(p).effects, F.PRESETS[1].effects));
  const e = voice(p).effects[1], q = F.changeEffect(p, id(p), e.id, { params: { ...e.params, midGainDb: 6 } }); assert.deepEqual(voice(q).preset, { id: 'Afro lead', edited: true }); assert.equal(F.sameChain(voice(q).effects, F.PRESETS[1].effects), false);
  const back = save(q); assert.deepEqual(back.warnings, []); assert.deepEqual(voice(back.project), voice(q));
  // The same units keep their names when another preset uses them in the same place.
  const r = F.applyPreset(p, id(p), F.PRESETS[0]); assert.equal(voice(r).effects[0].id, voice(p).effects[0].id);
});
test('the switch of all effects keeps the choice, and starts with the first preset where there was none', () => {
  let p = song(); const heard = (x: Project) => toEngineSong(x, () => '').song.tracks[0].effects.some((e) => e.enabled);
  p = F.switchEffects(p, id(p), true); assert.equal(voice(p).preset?.id, F.PRESETS[0].id); assert.ok(heard(p));
  p = F.switchEffects(p, id(p), false); assert.equal(F.fxOn(voice(p)), false); assert.equal(heard(p), false); assert.equal(voice(p).preset?.id, F.PRESETS[0].id);
  p = save(p).project; assert.equal(voice(p).effectsOff, true); assert.ok(heard(F.switchEffects(p, id(p), true))); assert.ok(F.fxOn(voice(F.applyPreset(p, id(p), F.PRESETS[2]))));
});
test('blend: all of a chain is the chain, none of it is the voice as it was, and what is saved stays untouched', () => {
  for (const x of F.PRESETS) {
    let p = song(); p = F.applyPreset(p, id(p), x); const whole = engineEffects(voice(p));
    assert.deepEqual(whole.map((e) => e.params), x.effects.map((e) => e.params));
    p = F.setBlend(p, id(p), 0); assert.ok(F.sameChain(voice(p).effects, x.effects));
    for (const e of engineEffects(voice(p))) {
      const v = e.params;
      if (e.type === 'million.eq') assert.deepEqual([v.lowCutHz, v.lowGainDb, v.midGainDb, v.highGainDb].map(Math.abs), [20, 0, 0, 0]);
      else if (e.type === 'million.compressor') assert.deepEqual([v.ratio, Math.abs(v.makeupDb)], [1, 0]);
      else if (e.type === 'million.deesser') assert.equal(v.amount, 0); else if (e.type === 'million.gate') assert.equal(v.rangeDb, 0); else if (e.type === 'million.limiter') assert.equal(v.gainDb, 0); else if (e.type === 'million.rattle') assert.equal(v.depth, 0); else if (e.type === 'million.wide') assert.deepEqual([v.width, v.bassHz], [1, 20]); else assert.equal(v.mix, 0);
    }
    assert.equal(save(F.setBlend(p, id(p), 0.5)).project.tracks[0].blend, 0.5); assert.equal(voice(F.setBlend(p, id(p), 1)).blend, undefined); assert.equal(voice(p).preset?.edited, undefined);
  }
});
test('units are added behind the open one, moved, removed, and never more than the most', () => {
  let p = song(); p = F.applyPreset(p, id(p), F.PRESETS[0]); const types = () => voice(p).effects.map((e) => F.unitOf(e.type)!.id).join(' ');
  assert.equal(types(), 'deess eq comp space');
  const r = F.addEffect(p, id(p), F.unitById('heat')!, voice(p).effects[1].id)!; p = r.project; assert.equal(types(), 'deess eq heat comp space'); assert.equal(voice(p).effects[2].id, r.id);
  p = F.moveEffect(p, id(p), 2, 4); assert.equal(types(), 'deess eq comp space heat'); p = F.moveEffect(p, id(p), 4, 0); assert.equal(types(), 'heat deess eq comp space'); p = F.removeEffect(p, id(p), r.id); assert.equal(types(), 'deess eq comp space'); assert.equal(voice(p).preset?.edited, true);
  for (let n = 4; n < F.MOST_UNITS; n++) p = F.addEffect(p, id(p), F.unitById('eq')!)!.project; assert.equal(F.addEffect(p, id(p), F.unitById('eq')!), null); assert.equal(new Set(voice(p).effects.map((e) => e.id)).size, F.MOST_UNITS); assert.deepEqual(save(p).warnings, []);
  while (voice(p).effects.length) p = F.removeEffect(p, id(p), voice(p).effects[0].id); assert.equal(voice(p).preset, undefined);
});
test('a chain of one\'s own can be kept and used again', () => {
  let p = song(); p = F.addEffect(p, id(p), F.unitById('echo')!)!.project; p = F.addEffect(p, id(p), F.unitById('dirt')!)!.project;
  const mine = F.keepChain(voice(p), 'Mine', 'tape'); assert.equal(mine.about, 'Echo, Dirt'); assert.ok(mine.own);
  const other = song(), q = F.applyPreset(other, id(other), mine); assert.ok(F.sameChain(voice(q).effects, voice(p).effects)); assert.notEqual(voice(q).effects[0].id, voice(p).effects[0].id);
});
test('echo times follow the tempo and carry the name of their note', () => {
  assert.equal(F.beatTime(120, 0.5), 250); assert.equal(F.noteName(120, 250), '1/8'); assert.equal(F.noteName(100, F.beatTime(100, 0.75)), '1/8 dotted'); assert.equal(F.noteName(120, 333), '1/4 triplet'); assert.equal(F.noteName(120, 300), ''); assert.ok(F.beatTime(40, 1) <= 1500);
});
test('the engine test listens to every ready setting of today', () => {
  const file = 'tests/settings.txt', lines = F.UNITS.flatMap((u) => u.settings.map((x) => { const p = { ...Object.fromEntries(u.knobs.map((n) => [n.key, n.rest])), ...F.paramsFor(x, 120) }; return `${u.name}, ${x.name}|${u.type} ${Object.entries(p).map(([k, v]) => `${k}=${Math.round(v * 1e5) / 1e5}`).join(';')}\n`; })).join('');
  if (process.env.WRITE_STYLES) writeFileSync(file, lines);
  assert.equal(readFileSync(file, 'utf8'), lines, 'run WRITE_STYLES=1 npm test, then the engine tests');
  for (const u of F.UNITS) {
    assert.equal(new Set(u.settings.map((x) => x.name)).size, u.settings.length, u.name); assert.ok(u.settings.length >= 5, u.name); assert.equal(F.readyOf(u, 120).length, u.settings.length);
    // Nothing that stands beyond what its knob can do, and nothing that has no knob.
    for (const x of u.settings) for (const [k, v] of Object.entries(F.paramsFor(x, 97))) { const n = u.knobs.find((q) => q.key === k); assert.ok(n ? v >= n.min - 1e-9 && v <= n.max + 1e-9 : k === u.ways?.key || k === 'freeze', `${u.name}, ${x.name}: ${k} ${v}`); }
  }
  for (const id of ['eq', 'comp', 'deess', 'gate', 'echo', 'space']) assert.ok(F.unitById(id)!.settings.length >= 12, id);
});
test('the engine test listens to the presets of today', () => {
  const file = 'tests/presets.txt', lines = F.PRESETS.map((x) => `${x.name}|${engineEffects({ ...voice(song()), effects: x.effects.map((e) => ({ ...e, id: e.type })) }).map((e) => `${e.type} ${Object.entries(e.params).map(([k, v]) => `${k}=${v}`).join(';')}`).join('|')}\n`).join('');
  if (process.env.WRITE_STYLES) writeFileSync(file, lines);
  assert.equal(readFileSync(file, 'utf8'), lines, 'run WRITE_STYLES=1 npm test, then the engine tests');
});
