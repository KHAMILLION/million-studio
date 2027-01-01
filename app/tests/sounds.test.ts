// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import * as E from '../src/edit.ts';
import { createProject, newId, parseProject, serialiseProject, type Asset, type Project } from '../src/format.ts';
import { asKind, chordName, chordsOf, closeChords, hitsOf, hitText, KINDS, kindOfChord, middleNote, mostTimes, NEW_KEYS, PATTERNS, PLAIN, rootOf, STEPS, toggleKey, turnOver, type KeysPlan } from '../src/keys.ts';
import { MOODS, phrase } from '../src/ready.ts';
import { regions, swapSound, unusedSounds } from '../src/edit.ts';
import { midiOf, phraseNote, putSound, recipe, SOUNDS } from '../src/sounds.ts';

const S = 48000, sound = (name: string, seconds: number, kind: Asset['kind'] = 'recording'): Asset => ({ id: newId('a'), file: `audio/${name}.wav`, kind, name, channels: 1, frames: Math.round(seconds * S), sampleRate: S });
const song = () => E.addTake(E.addImport(createProject('Song'), sound('beat', 60, 'import')), sound('one', 20), 0, 0), voice = (p: Project) => p.tracks.find((t) => t.role === 'voice')!, list = (p: Project) => E.regions(p, voice(p));
const cutAt = (p: Project, id: string, at: number): Project => E.splitRegion(p, id, at)!.project;
const place = (p: Project) => list(p).map((r) => [r.start / S, r.end / S, r.clips.map((c) => [c.startFrame / S, c.sourceStartFrame / S, c.lengthFrames / S])]);
const again = (p: Project) => assert.deepEqual({ ...parseProject(serialiseProject(p)).project, modifiedAt: '' }, { ...JSON.parse(JSON.stringify(p)), modifiedAt: '' });

test('Rejoin: pieces of one recording become the whole recording again, also when something between them was thrown away', () => {
  const p = song(), whole = place(p), one = list(p)[0].id, a = cutAt(p, one, 5 * S), b = cutAt(a, list(a)[1].id, 9 * S), ids = list(b).map((r) => r.id); assert.equal(ids.length, 3);
  assert.deepEqual(place(E.rejoin(b, ids)!.project), whole); again(E.rejoin(b, ids)!.project);
  // The middle was deleted: it comes back. Merge would leave silence there.
  const hole = E.deleteRegions(b, [ids[1]]); assert.deepEqual(place(E.rejoin(hole, [ids[0], ids[2]])!.project), whole);
  // Moved apart, and in another order: the first piece of the recording stays, the others come to it.
  const far = E.moveRegionTo(b, ids[2], voice(b).id, 40 * S); assert.deepEqual(place(E.rejoin(far, ids)!.project), whole);
  const swapped = E.moveRegionTo(E.moveRegionTo(b, ids[0], voice(b).id, 30 * S), ids[1], voice(b).id, 0), back = E.rejoin(swapped, [ids[0], ids[1]])!.project; assert.deepEqual(place(back).at(-1), [30, 39, [[30, 0, 9]]]);
  assert.equal(E.rejoin(b, [ids[0]]), null);
  const other = E.addTake(p, sound('two', 5), 30 * S, 0), two = list(other).map((r) => r.id); assert.equal(two.length, 2); assert.equal(E.rejoin(other, two), null);
});
test('Rejoin keeps the takes and the choice of every piece', () => {
  const p = E.addTake(song(), sound('two', 20), 0, 0), id = list(p)[0].id, cut = cutAt(p, id, 10 * S), [x, y] = list(cut), picked = E.pickTake(cut, x.id, x.group.takes[0].id), r = E.rejoin(picked, [x.id, y.id])!, now = list(r.project)[0];
  assert.equal(now.takes, 2); assert.deepEqual([now.start, now.end], [0, 20 * S]); assert.equal(now.group.parts.length, 2); assert.deepEqual(now.clips.map((c) => [Math.round(c.startFrame / S), Math.round(c.sourceStartFrame / S)]), [[0, 0], [10, 10]]); assert.notEqual(now.clips[0].asset, now.clips[1].asset); again(r.project);
});
test('an end that is pulled over the other end becomes the other end', () => {
  assert.deepEqual(E.crossed(100, 160, 10), { start: 100, end: 160 }); assert.deepEqual(E.crossed(100, 40, 10), { start: 40, end: 100 }); assert.deepEqual(E.crossed(100, 104, 10), { start: 100, end: 110 }); assert.deepEqual(E.crossed(100, 97, 10), { start: 90, end: 100 });
  // Never past the first or the last sound of a clip, nor before the song.
  assert.deepEqual(E.crossed(100, -50, 10), { start: 0, end: 100 }); assert.deepEqual(E.crossed(100, 40, 10, 95), { start: 100, end: 110 }); assert.deepEqual(E.crossed(5, 0, 10), { start: 5, end: 15 });
});
test('the app and the engine know the same sounds', () => {
  const text = readFileSync('../native/million-core/src/sounds.cpp', 'utf8'), names = /kSounds = \{([^}]*)\}/.exec(text)![1].split(',').map((x) => x.trim().replaceAll('"', ''));
  assert.deepEqual([...SOUNDS.map((x) => x.id)].sort(), [...names].sort()); assert.equal(new Set(SOUNDS.map((x) => x.name)).size, SOUNDS.length);
  const by = (id: string) => SOUNDS.find((x) => x.id === id)!; assert.equal(midiOf(by('ding'), 9), 81); assert.equal(phraseNote(by('flute'), [60, 64, 67]), 64); assert.equal(phraseNote(by('sub'), [60, 64, 67]), 40); assert.deepEqual([midiOf(by('sub'), 0), midiOf(by('sub'), 9)], [36, 33]);
  // Only what depends on the tempo or the key is made anew for another one.
  const p = song(), q = E.setTempo(p, 90), k = { ...p, key: { root: 5, scale: 'major' } }; assert.equal(recipe(by('match'), p), recipe(by('match'), q)); assert.notEqual(recipe(by('clock'), p), recipe(by('clock'), q)); assert.notEqual(recipe(by('flute'), p), recipe(by('flute'), k)); assert.equal(recipe(by('flute'), p), recipe(by('flute'), q));
});
test('a sound is laid at the line, on the track with its name, and one that leads in ends there', () => {
  const p = song(), hit = sound('Match strike', 1.5, 'import'), a = putSound(p, hit, 'Match strike', 10 * S), b = putSound(a.project, hit, 'Match strike', 14 * S); again(b.project);
  assert.equal(b.project.tracks.length, 3); assert.equal(b.track, a.track); assert.deepEqual(E.regions(b.project, b.project.tracks[2]).map((r) => r.start / S), [10, 14]); assert.equal(b.project.assets.length, 3);
  // Where there is no room on that track, it gets another one. Nothing is cut.
  const c = putSound(b.project, hit, 'Match strike', 10.5 * S); assert.equal(c.project.tracks.length, 4);
  const whoosh = sound('Whoosh', 2, 'import'), d = putSound(p, whoosh, 'Whoosh', 8 * S, true), r = E.regions(d.project, d.project.tracks[2])[0]; assert.deepEqual([r.start / S, r.end / S], [6, 8]);
  const early = putSound(p, whoosh, 'Whoosh', S, true), e = E.regions(early.project, early.project.tracks[2])[0]; assert.deepEqual([e.start, e.end, e.clips[0].sourceStartFrame], [0, S, S]); again(early.project);
});
test('the piece a clip plays is found in the first recording, whatever was done to it', () => {
  const p = song(), q = cutAt(p, list(p)[0].id, 5 * S), id = list(q)[1].id, first = p.assets[1].id;
  const at = (x: Project) => { const r = E.pieceOf(x, list(x)[1].id, 2 * S)!; return [r.asset.id === first, r.from / S, r.length / S, r.semitones]; };
  assert.deepEqual(at(q), [true, 5, 2, 0]);
  const change = (w: Partial<E.Treatment>) => E.treatRegion(q, id, { ...E.UNTREATED, ...w }, (n) => `audio/${n}.wav`)!.project;
  assert.deepEqual(at(change({ semitones: 3 })), [true, 5, 2, 3]); assert.deepEqual(at(change({ speed: 2 })), [true, 5, 4, 0]); assert.deepEqual(at(change({ reverse: true })), [true, 18, 2, 0]);
});
test('chords of the key, and what a handful of notes is called', () => {
  assert.deepEqual(chordsOf(undefined).map((c) => c.name), ['C', 'Dm', 'Em', 'F', 'G', 'Am', 'Bdim']); assert.deepEqual(chordsOf({ root: 9, scale: 'minor' }).map((c) => c.name), ['Am', 'Bdim', 'C', 'Dm', 'Em', 'F', 'G']);
  for (const root of [0, 4, 7, 11]) for (const c of chordsOf({ root, scale: 'major' })) { assert.equal(chordName(c.notes), c.name); assert.ok(c.notes[0] >= 60 && c.notes[0] < 72); assert.ok(c.notes[2] - c.notes[0] >= 6 && c.notes[2] - c.notes[0] <= 8); }
  assert.equal(chordName([60, 63, 67, 70]), 'Cm7'); assert.equal(chordName([62]), 'D'); assert.equal(chordName([]), 'Rest'); assert.deepEqual(toggleKey([60, 67], 64), [60, 64, 67]); assert.deepEqual(toggleKey([60, 64, 67], 64), [60, 67]);
});
test('Play on Keys: every pattern stays inside its bars, in the tempo and within two octaves', () => {
  const beat = 24000, plan = (x: Partial<KeysPlan>): KeysPlan => ({ ...NEW_KEYS, chords: [[60, 64, 67], [57, 60, 64]], ...x }), rows = (x: Partial<KeysPlan>, long = 9e9) => hitsOf(plan(x), 60, long, beat, 4);
  const up = rows({ pattern: 'up', step: 2, length: 2 }); assert.equal(up.frames, 8 * beat); assert.deepEqual(up.hits.map((h) => [h.at / beat, h.semitones]), [[0, 0], [1, 4], [2, 7], [3, 0], [4, -3], [5, 0], [6, 4], [7, -3]]); assert.ok(up.hits.every((h) => h.length === beat && h.gain === 1));
  assert.deepEqual(rows({ pattern: 'down', step: 2 }).hits.slice(0, 4).map((h) => h.semitones), [7, 4, 0, 7]); assert.deepEqual(rows({ pattern: 'round', step: 3 }).hits.slice(0, 5).map((h) => h.semitones), [0, 4, 7, 4, 0]);
  const all = rows({ pattern: 'chord', step: 0, length: 3, times: 2 }, 5000); assert.equal(all.hits.length, 12); assert.ok(all.hits.every((h) => h.length === 5000)); assert.equal(all.frames, 16 * beat);
  assert.deepEqual(rows({ pattern: 'random', step: 5 }), rows({ pattern: 'random', step: 5 })); assert.notDeepEqual(rows({ pattern: 'random', step: 5 }).hits, rows({ pattern: 'random', step: 5, dice: 2 }).hits);
  for (let step = 0; step < STEPS.length; step++) for (const beats of [3, 4, 5, 7]) { const r = hitsOf(plan({ pattern: 'random', step }), 95, 9e9, beat, beats); assert.ok(r.hits.length); for (const h of r.hits) { assert.ok(h.at >= 0 && h.at < r.frames && Math.abs(h.semitones) <= 24); } }
  assert.equal(rows({ chords: [[], [60]] }).hits.every((h) => h.at >= 4 * beat), true); assert.equal(hitText([{ at: 1, length: 2, semitones: -3, gain: 0.5 }]), '1,2,-3,0.5;');
  assert.equal(middleNote([{ from: 0, to: 10, sung: 50 }, { from: 10, to: 100, sung: 57.2 }, { from: 100, to: 110, sung: 70 }]), 57.2); assert.equal(middleNote([]), 0);
});

test('a chord becomes another kind, is turned over, and stays the same chord', () => {
  const C = [60, 64, 67], A = [57, 60, 64]; assert.deepEqual(KINDS.map((k) => chordName(asKind(C, k.id))), ['C', 'C7', 'Cmaj7', 'Cmaj9', 'C6', 'Csus2', 'Csus4']); assert.deepEqual(KINDS.map((k) => chordName(asKind(A, k.id))), ['Am', 'Am7', 'Am(maj7)', 'Am9', 'Am6', 'Asus2', 'Asus4']);
  for (const c of [C, A, [59, 62, 65]]) for (const k of KINDS) { const x = asKind(c, k.id); assert.equal(kindOfChord(x), k.id, `${c} ${k.id}`); assert.deepEqual(asKind(x, '', k.id.startsWith('sus') ? undefined : undefined).length, 3); }
  // A minor chord that was made into a sus chord finds its own third in the key again.
  assert.equal(chordName(asKind(asKind(A, 'sus4'), '', { root: 9, scale: 'minor' } as never)), 'Am');
  let x = C; for (let i = 0; i < 3; i++) { x = turnOver(x, true); assert.equal(chordName(x), 'C'); } assert.deepEqual(x, [72, 76, 79]); assert.deepEqual(turnOver(turnOver(C, true), false), C); assert.equal(rootOf([64, 67, 72]), 0);
  const close = closeChords([[60, 64, 67], [67, 71, 74], [57, 60, 64], [65, 69, 72]]), middle = (c: number[]) => c.reduce((t, n) => t + n, 0) / 3; for (let i = 1; i < 4; i++) assert.ok(Math.abs(middle(close[i]) - middle(close[i - 1])) <= 3, String(close)); assert.deepEqual(close.map(chordName), ['C', 'G', 'Am', 'F']);
});
test('every pattern plays inside its bars, swing comes later, and a glide starts on the note before', () => {
  const beat = 24000, plan = (x: Partial<KeysPlan>): KeysPlan => ({ ...NEW_KEYS, chords: [[60, 64, 67], [57, 60, 64]], ...x });
  for (const pt of PATTERNS) for (let step = 0; step < STEPS.length; step++) for (const beats of [3, 4, 5, 7]) { const r = hitsOf(plan({ pattern: pt.id, step, swing: 1, shape: { glide: 80 } }), 60, 9e9, beat, beats); assert.ok(r.hits.length, `${pt.id} ${step} ${beats}`); assert.ok(r.hits.every((h) => h.at >= 0 && h.at < r.frames && Math.abs(h.slide ?? 0) <= 12)); }
  const at = (x: Partial<KeysPlan>) => [...new Set(hitsOf(plan(x), 60, 9e9, beat, 4).hits.map((h) => h.at))]; assert.deepEqual(at({ pattern: 'threes', step: 3 }).slice(0, 4), [0, 36000, 72000, 96000]); assert.deepEqual(at({ pattern: 'chord', step: 3, swing: 0.5 }).slice(0, 3), [0, 15000, 24000]); assert.deepEqual(at({ pattern: 'offbeat', step: 2 }).slice(0, 2), [12000, 36000]);
  const g = hitsOf(plan({ pattern: 'up', step: 2, shape: { glide: 100 } }), 60, 9e9, beat, 4).hits; assert.equal(g[0].slide, undefined); assert.equal(g[1].slide, -4); assert.equal(hitText([g[1]], { ...PLAIN, glide: 100 }).split(',').length, 8); assert.equal(hitText([g[0]], PLAIN).split(',').length, 6);
  assert.equal(mostTimes(plan({ chords: Array(32).fill([60]) }), 96000), 4); assert.equal(mostTimes(plan({}), 96000), 8);
});
test('chords by mood fit major and minor songs, and a phrase can be changed where it lies', () => {
  for (const key of [undefined, { root: 9, scale: 'minor' }, { root: 2, scale: 'major' }, { root: 7, scale: 'minor' }] as never[]) for (const x of MOODS) { const q = phrase(x, key, 1); assert.ok(q.chords.length >= 2 && q.chords.every((c) => c.length >= 3 && c.every((n) => n >= 36 && n <= 96)), x.name); assert.ok(q.chords.every((c) => !/ /.test(chordName(c))), `${x.name}: ${q.chords.map(chordName)}`); }
  const rain = phrase(MOODS.find((x) => x.name === 'Rain on glass')!, { root: 9, scale: 'minor' } as never, 1); assert.deepEqual(rain.chords.map(chordName), ['Am', 'F', 'C', 'G']);
  let p = putSound(createProject('k'), { id: 'one', file: 'audio/one.wav', kind: 'import', name: 'Flute keys', channels: 2, frames: 96000, sampleRate: 48000, keys: { plan: rain, root: 0, sound: 'flute', bpm: 120 } }, 'Flute keys', 48000).project; const t = p.tracks.find((x) => x.clips.length)!, id = regions(p, t)[0].id;
  p = swapSound(p, id, { ...p.assets[0], id: 'two', file: 'audio/two.wav', frames: 192000 }); const r = regions(p, p.tracks.find((x) => x.id === t.id)!)[0]; assert.deepEqual([r.id, r.start, r.end - r.start, r.clips[0].type === 'audio' && r.clips[0].asset], [id, 48000, 192000, 'two']); assert.deepEqual(parseProject(serialiseProject(p)).project.assets.map((a) => a.keys), p.assets.map((a) => a.keys)); assert.deepEqual(unusedSounds(p).map((a) => a.id), ['one']);
});
