// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import * as E from '../src/edit.ts';
import { createProject, parseProject, serialiseProject, toEngineSong, type Asset, type Project } from '../src/format.ts';
import * as T from '../src/tune.ts';

const sound = (id: string, seconds: number, more: Partial<Asset> = {}): Asset => ({ id, file: `audio/${id}.wav`, kind: 'recording', name: id, channels: 1, frames: seconds * 48000, sampleRate: 48000, ...more });
const song = (): Project => E.addTake(E.addImport(createProject('Song'), sound('beat', 60, { kind: 'import' })), sound('one', 10), 0, 0);
const voice = (p: Project) => p.tracks[E.vocalIndex(p)];
const engine = (p: Project) => toEngineSong(p, (a) => `file:///songs/x/${a.file}`).song.tracks[E.vocalIndex(p)];

test('keys: their notes, their names, and one note more or less', () => {
  assert.deepEqual(T.notesOf({ root: 9, scale: 'minor' }), T.notesOf({ root: 0, scale: 'major' })); assert.equal(T.keyName({ root: 9, scale: 'minor' }), 'A minor'); assert.equal(T.keyName(undefined), 'Chromatic'); assert.ok(T.sameNotes({ root: 9, scale: 'minor' }, { root: 0, scale: 'major' })); assert.ok(!T.sameNotes(undefined, { root: 0, scale: 'major' })); assert.equal(T.notesOf(undefined).length, 12);
  const own = T.toggleNote({ root: 0, scale: 'major' }, 6); assert.equal(own.scale, 'own'); assert.deepEqual(own.notes, [0, 2, 4, 5, 6, 7, 9, 11]);
  assert.deepEqual(T.toggleNote(own, 6), { root: 0, scale: 'major' }); // back to a scale that has a name
  assert.deepEqual(T.toggleNote(T.toggleNote({ root: 0, scale: 'major', cents: 12 }, 5), 11), { root: 0, scale: 'majorPentatonic', cents: 12 });
  const one = { root: 0, scale: 'own', notes: [4] }; assert.equal(T.toggleNote(one, 4), one);
  assert.equal(T.midiName(60), 'C4'); assert.equal(T.midiName(69), 'A4'); assert.equal(T.nearestNote([0, 4, 7], 62.4), 64); assert.equal(T.nearestNote([0, 4, 7], 61.6), 60); assert.equal(T.stepNote([0, 4, 7], 60, 1), 64); assert.equal(T.stepNote([0, 4, 7], 60, -1), 55);
});
test('one key for the whole song: every tuned track follows it, and the others stay as they are', () => {
  let p = song(); const a = voice(p).id; p = E.addTrack(p, E.voiceTrack(p)); const b = p.tracks.find((t) => t.role === 'voice' && t.id !== a)!.id; p = E.addTrack(p, E.voiceTrack(p));
  p = T.setKey(T.changeTune(T.changeTune(p, a, { style: 'hard' }), b, {}), { root: 9, scale: 'minor' });
  const texts = (q: Project) => toEngineSong(q, () => 'file:///a').song.tracks.map((t) => t.tune.match(/notes=(\d+);/)?.[1] ?? '');
  assert.deepEqual(texts(p).filter(Boolean), ['2741', '2741']); // C D E F G A B
  assert.deepEqual(texts(T.setKey(p, { root: 2, scale: 'major' })).filter(Boolean), ['2774', '2774']); // D E F# G A B C#
  assert.equal(texts(p).filter((x) => !x).length, p.tracks.length - 2);
  const back = parseProject(serialiseProject(p)).project; assert.deepEqual(back.key, { root: 9, scale: 'minor' }); assert.deepEqual(back.tracks.map((t) => t.tune), p.tracks.map((t) => t.tune));
  assert.ok(engine(p).clips[0].sung.endsWith('/songs/x/cache/one.3.pitch')); assert.equal(engine(T.changeTune(p, a, { on: false })).tune, '');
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
test('the knob goes from untouched to a jump from note to note, and never backwards', () => {
  let last = 1e9, reach = 0; for (let l = 0; l <= 100; l++) { const now = T.speedOf(l / 100), far = T.reachOf(l / 100); assert.ok(now < last || now === 0); assert.ok(far >= reach); last = now; reach = far; }
  assert.equal(T.speedOf(1), 0); assert.equal(T.reachOf(0), 0); assert.equal(T.reachOf(0.5), 1); assert.ok(T.speedOf(T.FIRST_LEVEL) < 3); assert.ok(T.speedOf(0.5) > 30 && T.speedOf(0.5) < 80);
  const p = song(), id = voice(p).id; assert.ok(engine(T.changeTune(p, id, { level: 0 })).tune.includes('amount=0;')); assert.ok(engine(T.changeTune(p, id, { level: 1 })).tune.startsWith('speed=0;amount=1;'));
  assert.ok(!T.isAdvanced(T.NEW_TUNE)); assert.ok(T.isAdvanced({ ...T.NEW_TUNE, humanize: 0.2 }));
});
test('styles: what the engine is told is what its own test listens to', () => {
  // native/million-core/tests/core_tests.cpp measures that every line here sounds clearly different from the first.
  let p = song(); const id = voice(p).id, lines = T.STYLES.map((s) => { p = T.changeTune(p, id, { style: s.id }); parseProject(serialiseProject(p)); return `${s.id} ${engine(p).tune.replace('notes=4095;', '')}`; }).join('\n') + '\n', file = fileURLToPath(new URL('./styles.txt', import.meta.url).href);
  if (process.env.WRITE_STYLES) writeFileSync(file, lines);
  assert.equal(readFileSync(file, 'utf8'), lines, 'run WRITE_STYLES=1 npm test, then the engine tests');
  assert.equal(T.styleOf({ ...voice(p).tune!, style: 'from a newer version' }).id, 'classic');
});
test('every style comes in with the knob, and at the bottom nothing is left of it', () => {
  let p = song(); const id = voice(p).id, out: string[] = [], file = fileURLToPath(new URL('./knob.txt', import.meta.url).href);
  for (const s of T.STYLES) for (const level of [0, 0.1, 0.3, 0.6, 1]) { p = T.changeTune(p, id, { style: s.id, level }); out.push(`${s.id} ${level} ${engine(p).tune.replace('notes=4095;', '')}`); }
  if (process.env.WRITE_STYLES) writeFileSync(file, out.join('\n') + '\n');
  assert.equal(readFileSync(file, 'utf8'), out.join('\n') + '\n', 'run WRITE_STYLES=1 npm test, then the engine tests');
  for (const s of T.STYLES) { const n = T.numbersOf({ ...T.NEW_TUNE, style: s.id, level: 0 }); assert.deepEqual([n.amount, n.tone, n.hold, n.hum, n.lead, n.layers.every((l) => l[1] === 0)], [0, 0, 0, false, 1, true], s.id); }
  // A voice that was added by hand stays, whatever the knob says.
  assert.equal(T.numbersOf({ ...T.NEW_TUNE, level: 0, voices: ['down8'] }).layers[0][1], 0.45);
});
test('harmonies have a limit, and every voice can become a track that sounds as before', () => {
  let p = song(); const id = voice(p).id, all = Object.keys(T.HARMONIES).slice(0, T.MOST_VOICES); p = T.changeTune(p, id, { voices: all }); assert.equal(T.toggleVoice(voice(p).tune!, 'down8').length, T.MOST_VOICES); assert.equal(T.toggleVoice(voice(p).tune!, all[0]).length, 3); assert.equal(engine(p).tune.match(/voice=/g)!.length, 4);
  assert.ok(engine(T.changeTune(p, id, { style: 'choir' })).tune.match(/voice=/g)!.length <= 6); assert.equal(T.splitVoices(song(), id).count, 0);
  p = T.changeTune(p, id, { style: 'duet', voices: ['down8'], voicesDb: -3 }); const { project, count } = T.splitVoices(p, id); assert.equal(count, 2); assert.equal(project.tracks.length, p.tracks.length + 2); parseProject(serialiseProject(project));
  const texts = toEngineSong(project, () => 'file:///a').song.tracks.filter((t) => t.tune); assert.equal(texts.length, 3); assert.equal(texts.filter((x) => x.tune.includes('lead=0;')).length, 2); assert.equal(texts[0].tune.includes('voice='), false); assert.ok(texts[1].tune.includes('voice=4,1,0,14,4,1;')); assert.ok(texts[2].tune.includes('voice=-12,1,0,'));
  assert.ok(Math.abs(texts[1].gain / texts[0].gain - (0.68 / 0.85) * Math.pow(10, -3 / 20)) < 0.02);
  const ids = project.tracks.flatMap((t) => t.clips.map((c) => c.id)); assert.equal(new Set(ids).size, ids.length); assert.equal(T.splitVoices(project, id).count, 0);
});
test('songs tuned with an older version keep their sound as near as it goes', () => {
  const from = (tune: object) => { const p = JSON.parse(serialiseProject(T.changeTune(song(), voice(song()).id, {}))); p.formatVersion = '0.6.0'; for (const t of p.tracks) if (t.role === 'voice') t.tune = { on: true, amount: 1, humanize: 0.3, vibrato: 0, tone: 0, voices: [], voicesDb: -8, edits: [], ...tune }; return voice(parseProject(JSON.stringify(p)).project).tune!; };
  assert.deepEqual([from({ speed: 35 }).style, from({ speed: 35 }).level, from({ speed: 35 }).humanize], ['classic', 0.88, 0]); assert.equal(from({ speed: 0, humanize: 0 }).level, 1); assert.ok(Math.abs(T.speedOf(from({ speed: 120 }).level) - 120) < 5);
  assert.equal(from({ speed: 35, voices: ['up3', 'up5', 'down4', 'down8'], voicesDb: -10 }).style, 'choir'); assert.equal(from({ speed: 10, tone: -3, voices: ['down8'] }).style, 'deep'); const wide = from({ speed: 35, voices: ['double'], voicesDb: -5 }); assert.deepEqual([wide.style, wide.voices, wide.voicesDb], ['classic', ['double'], 3]);
});
test('reading the notes the engine found', () => {
  const r = T.readNotes({ notes: '0,28800,5965,6000,0;28800,57600,6165,6300,1;60000,70000,6165,6165,3;', sung: '0000174d', result: '00001770' });
  assert.deepEqual(r.notes[1], { from: 28800, to: 57600, sung: 61.65, note: 63, edited: true, kept: false }); assert.ok(r.notes[2].kept); assert.deepEqual([...r.sung], [0, 5965]); assert.deepEqual([...r.result], [0, 6000]);
});

test('a track can have a key of its own, and the key of the song brings all of them back together', () => {
  let p = song(); const a = voice(p).id; p = T.setKey(T.changeTune(p, a, { style: 'hard' }), { root: 0, scale: 'major' });
  const text = (q: Project, id: string) => /notes=(\d+)/.exec(T.tuneText(q, q.tracks.find((t) => t.id === id)!))![1];
  const two = E.copyTrack(p, a), b = two.tracks.find((t) => t.role === 'voice' && t.id !== a)!.id, before = text(two, a);
  const own = T.setKey(two, { root: 2, scale: 'major' }, b);
  assert.equal(own.key!.root, 0); assert.equal(text(own, a), before); assert.notEqual(text(own, b), before); parseProject(serialiseProject(own));
  // Found by itself, the key of the song leaves a track alone that has its own. Chosen in Settings, it is for all.
  assert.equal(text(T.setKey(own, { root: 5, scale: 'major' }, 'free'), b), text(own, b));
  const all = T.setKey(own, { root: 5, scale: 'major' }); assert.equal(text(all, a), text(all, b)); assert.ok(all.tracks.every((t) => !('key' in t)));
  // The same key as the song is no key of its own.
  assert.ok(!('key' in T.setKey(own, { root: 0, scale: 'major' }, b).tracks.find((t) => t.id === b)!));
});
test('several notes move by the same number of steps, so a phrase keeps its shape and stays in the key', () => {
  const c = T.SCALES.major.steps; // C major
  assert.equal(T.stepsBetween(c, 60, 64), 2); assert.equal(T.stepsBetween(c, 64, 60), -2); assert.equal(T.stepsBetween(c, 60, 60), 0); assert.equal(T.stepsBetween(c, 60, 72), 7);
  assert.deepEqual([60, 62, 64, 65].map((n) => T.moveSteps(c, n, 2, true)), [64, 65, 67, 69]); assert.deepEqual([60, 62, 64].map((n) => T.moveSteps(c, n, 1, false)), [61, 63, 65]); assert.deepEqual([64, 65, 67, 69].map((n) => T.moveSteps(c, n, -2, true)), [60, 62, 64, 65]); assert.equal(T.moveSteps(c, 115, 5, false), 115);
});
