// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import * as E from '../src/edit.ts';
import { createProject, parseProject, serialiseProject, toEngineSong, type Asset, type Project } from '../src/format.ts';
import * as T from '../src/tune.ts';

const sound = (id: string, seconds: number, more: Partial<Asset> = {}): Asset => ({ id, file: `audio/${id}.wav`, kind: 'recording', name: id, channels: 1, frames: seconds * 48000, sampleRate: 48000, ...more });
const song = (): Project => E.addTake(E.addImport(createProject('Song'), sound('beat', 60, { kind: 'import' })), sound('one', 10), 0, 0);
const voice = (p: Project) => p.tracks[E.vocalIndex(p)];
const engine = (p: Project) => toEngineSong(p, (a) => `file:///songs/x/${a.file}`).song.tracks[E.vocalIndex(p)];

test('keys: their notes, their names, and one note more or less', () => {
  assert.deepEqual(T.notesOf({ root: 9, scale: 'minor' }), T.notesOf({ root: 0, scale: 'major' })); assert.equal(T.keyName({ root: 9, scale: 'minor' }), 'A minor'); assert.equal(T.notesOf(undefined).length, 12);
  const own = T.toggleNote({ root: 0, scale: 'major' }, 6); assert.equal(own.scale, 'own'); assert.deepEqual(own.notes, [0, 2, 4, 5, 6, 7, 9, 11]);
  assert.deepEqual(T.toggleNote(own, 6), { root: 0, scale: 'major' }); // back to a scale that has a name
  assert.deepEqual(T.toggleNote(T.toggleNote({ root: 0, scale: 'major', cents: 12 }, 5), 11), { root: 0, scale: 'majorPentatonic', cents: 12 });
  const one = { root: 0, scale: 'own', notes: [4] }; assert.equal(T.toggleNote(one, 4), one);
  assert.equal(T.midiName(60), 'C4'); assert.equal(T.midiName(69), 'A4'); assert.equal(T.nearestNote([0, 4, 7], 62.4), 64); assert.equal(T.nearestNote([0, 4, 7], 61.6), 60); assert.equal(T.stepNote([0, 4, 7], 60, 1), 64); assert.equal(T.stepNote([0, 4, 7], 60, -1), 55);
});
test('one key for the whole song: every tuned track follows it, and the others stay as they are', () => {
  let p = song(); const a = voice(p).id; p = E.addTrack(p, E.voiceTrack(p)); const b = p.tracks.find((t) => t.role === 'voice' && t.id !== a)!.id; p = E.addTrack(p, E.voiceTrack(p));
  p = T.setKey(T.changeTune(T.changeTune(p, a, T.STYLES[2].set), b, {}), { root: 9, scale: 'minor' });
  const texts = (q: Project) => toEngineSong(q, () => 'file:///a').song.tracks.map((t) => t.tune.match(/notes=(\d+);/)?.[1] ?? '');
  assert.deepEqual(texts(p).filter(Boolean), ['2741', '2741']); // C D E F G A B
  assert.deepEqual(texts(T.setKey(p, { root: 2, scale: 'major' })).filter(Boolean), ['2774', '2774']); // D E F# G A B C#
  assert.equal(texts(p).filter((x) => !x).length, p.tracks.length - 2);
  const back = parseProject(serialiseProject(p)).project; assert.deepEqual(back.key, { root: 9, scale: 'minor' }); assert.deepEqual(back.tracks.map((t) => t.tune), p.tracks.map((t) => t.tune));
  assert.ok(engine(p).clips[0].sung.endsWith('/songs/x/cache/one.pitch')); assert.equal(engine(T.changeTune(p, a, { on: false })).tune, '');
});
test('a new key takes placed notes along, and leaves alone what was outside the key on purpose', () => {
  let p = T.setKey(song(), { root: 0, scale: 'major' }); const id = voice(p).id;
  p = T.placeNotes(p, id, 'one', 0, 9600, [{ from: 0, to: 9600, note: 64 }]); p = T.placeNotes(p, id, 'one', 9600, 19200, [{ from: 9600, to: 19200, note: 66 }]); p = T.placeNotes(p, id, 'one', 19200, 28800, [{ from: 19200, to: 28800, note: null }]); p = T.placeNotes(p, id, 'one', 28800, 38400, [{ from: 28800, to: 38400, note: 67 }]);
  assert.deepEqual(voice(T.setKey(p, { root: 0, scale: 'minor' })).tune!.edits.map((e) => e.note), [63, 66, null, 67]);
});
test('placed notes replace what they cover, can be taken back, and reach the engine', () => {
  let p = song(); const id = voice(p).id; const at = () => T.editsFor(voice(p), p.assets.find((a) => a.id === 'one')!).map((e) => [e.from, e.to, e.note]);
  p = T.placeNotes(p, id, 'one', 0, 48000, [{ from: 0, to: 48000, note: 60 }]); p = T.placeNotes(p, id, 'one', 20000, 30000, [{ from: 20000, to: 30000, note: 62 }]); assert.deepEqual(at(), [[0, 20000, 60], [20000, 30000, 62], [30000, 48000, 60]]);
  assert.equal(engine(p).clips[0].edits, '0,20000,60;20000,30000,62;30000,48000,60;');
  p = T.placeNotes(p, id, 'one', 20000, 30000, [{ from: 20000, to: 25000, note: 62 }, { from: 25000, to: 30000, note: null }]); assert.equal(at().length, 4); assert.ok(engine(p).clips[0].edits.includes('25000,30000,-1;'));
  p = T.placeNotes(p, id, 'one', 20000, 30000, []); assert.equal(at().length, 2); p = T.clearNotes(p, id); assert.equal(at().length, 0);
});
test('placed notes stay with the words when a clip is stretched, transposed or reversed', () => {
  let p = song(); const id = voice(p).id;
  const made = sound('fast', 4, { origin: { asset: 'one', from: 48000, length: 8 * 48000, semitones: 3, speed: 2, reverse: false, denoise: 0 } }), back = sound('back', 8, { origin: { ...made.origin!, speed: 1, semitones: 0, reverse: true } });
  p = { ...p, assets: [...p.assets, made, back] }; p = T.placeNotes(p, id, 'one', 96000, 144000, [{ from: 96000, to: 144000, note: 60 }]); const t = voice(p);
  assert.deepEqual(T.editsFor(t, made).map((e) => [e.from, e.to, e.note]), [[24000, 48000, 63]]); assert.deepEqual(T.editsFor(t, back).map((e) => [e.from, e.to, e.note]), [[288000, 336000, 60]]);
  // Placed on the changed clip, it lands at the same words of the first recording.
  p = T.placeNotes(p, id, 'fast', 24000, 48000, [{ from: 24000, to: 48000, note: 65 }]); assert.deepEqual(voice(p).tune!.edits, [{ asset: 'one', from: 96000, to: 144000, note: 62 }]);
});
test('styles are recognised, harmonies have a limit, and each can become a track', () => {
  let p = song(); const id = voice(p).id; for (let i = 0; i < T.STYLES.length; i++) { p = T.changeTune(p, id, T.STYLES[i].set); assert.equal(T.styleOf(voice(p).tune), i, T.STYLES[i].name); parseProject(serialiseProject(p)); }
  assert.equal(T.styleOf({ ...voice(p).tune!, speed: 77 }), -1);
  p = T.changeTune(p, id, T.STYLES.find((s) => s.name === 'Choir')!.set); assert.equal(voice(p).tune!.voices.length, T.MOST_VOICES); assert.equal(T.toggleVoice(voice(p).tune!, 'up8').length, T.MOST_VOICES); assert.equal(T.toggleVoice(voice(p).tune!, 'up3').length, 3); assert.equal(engine(p).tune.match(/voice=/g)!.length, 4);
  const { project, count } = T.splitVoices(p, id); assert.equal(count, 4); assert.equal(project.tracks.length, p.tracks.length + 4); parseProject(serialiseProject(project));
  const lead = project.tracks.find((t) => t.id === id)!, texts = toEngineSong(project, () => 'file:///a').song.tracks.map((t) => t.tune); assert.equal(lead.tune!.voices.length, 0); assert.equal(texts.filter((x) => x.includes('lead=0;')).length, 4);
  const ids = project.tracks.flatMap((t) => t.clips.map((c) => c.id)); assert.equal(new Set(ids).size, ids.length);
});
test('reading the notes the engine found', () => {
  const r = T.readNotes({ notes: '0,28800,5965,6000,0;28800,57600,6165,6300,1;60000,70000,6165,6165,3;', sung: '0000174d', result: '00001770' });
  assert.deepEqual(r.notes[1], { from: 28800, to: 57600, sung: 61.65, note: 63, edited: true, kept: false }); assert.ok(r.notes[2].kept); assert.deepEqual([...r.sung], [0, 5965]); assert.deepEqual([...r.result], [0, 6000]);
});
