// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import assert from 'node:assert/strict';
import test from 'node:test';

import { framesPerBar, laySound, setTempo, songLength } from '../src/edit.ts';
import { applyPreset, PRESETS, TABS, UNITS } from '../src/effects.ts';
import { createProject, fadeAt, newTrack, parseProject, serialiseProject, toEngineSong, type Asset, type Project } from '../src/format.ts';
import { chordsOf, hitsOf } from '../src/keys.ts';
import { engineLanes, pointsOf, valueOn } from '../src/lanes.ts';
import { COLORS } from '../src/master.ts';
import { READY_BLOCKS } from '../src/moves.ts';
import { ALIGNS, fadeFrames, FADES, keepMoves, lastWord, MASTERS, MOVE_GROUPS, MOVES, PHRASES, phrase, putMoves, voiceOf, wordsIn, type Voice } from '../src/ready.ts';
import { addPart, partsOf } from '../src/sections.ts';
import { fromTemplate, TEMPLATES } from '../src/templates.ts';
import { addTime, engineTimes, kindOf, layReady, moveTimes, pasteTimes, PLACES, placeTime, READY_TIMES, removeTimes, repeatTimes, splitTime, takeTimes, TIME_GROUPS, timeEnd, timesOf } from '../src/timefx.ts';

const STEP = 480, S = 48000;
/** Three lines of three words each: 0.4 s sung, 0.1 s quiet, and two seconds between the lines. */
const shape = Array.from({ length: 1600 }, (_, i) => { const t = (i * STEP) / S, line = t % 4, word = line % 0.5; return t < 12 && line < 1.5 && word < 0.4 ? 180 : 1; });
function song(): { p: Project; voice: string; beat: string; sung: Voice } {
  const v = { ...newTrack('Lead', 'audio', 'voice') }, b = newTrack('Beat', 'audio', 'beat'), a: Asset = { id: 'a1', file: 'audio/a.wav', kind: 'recording', name: 'Lead', channels: 1, frames: 16 * S, sampleRate: S };
  let p: Project = { ...setTempo(createProject('Test'), 120), assets: [a, { ...a, id: 'a2', name: 'Beat', channels: 2, frames: 32 * S }], tracks: [v, b] };
  p = laySound(p, v.id, p.assets[0], 0, 0, 16 * S).project; p = laySound(p, b.id, p.assets[1], 0, 0, 32 * S).project;
  return { p, voice: v.id, beat: b.id, sung: voiceOf(p, p.tracks[0], new Map([['a1', shape]]), STEP) };
}
const parted = (p: Project): Project => { const bar = framesPerBar(p); return { ...p, parts: [['Intro', 0, 2], ['Verse', 2, 4], ['Chorus', 6, 4], ['Verse 2', 10, 4], ['Chorus 2', 14, 2]].map(([name, at, n], i) => ({ id: `s${i}`, name: String(name), startFrame: Number(at) * bar, lengthFrames: Number(n) * bar })) }; };
const sound = (p: Project): void => { const again = parseProject(serialiseProject(p)).project; assert.equal(again.tracks.length, p.tracks.length); const e = toEngineSong(again, (a) => a.file); assert.deepEqual(e.skipped, []); for (const t of e.song.tracks) for (const l of t.lanes) for (const q of l.points.split(';').filter(Boolean)) assert.ok(q.split(',').every((n) => Number.isFinite(Number(n))), q); };

test('the lines of a voice and the words in them are found', () => {
  const { sung } = song();
  assert.equal(sung.lines.length, 3);
  for (const [i, l] of sung.lines.entries()) { assert.equal(l.words.length, 3); const w = lastWord(l); assert.ok(Math.abs(w.from / S - (i * 4 + 1)) < 0.03 && Math.abs(w.to / S - (i * 4 + 1.4)) < 0.03, `${w.from / S} ${w.to / S}`); }
  // One long note is one word, and its end is taken, not all of it.
  const held = wordsIn(Array.from({ length: 500 }, () => 200), STEP, 0, 240000); assert.equal(held.length, 1); assert.equal(lastWord({ from: 0, to: 240000, words: held }).from, 240000 - 72000);
});
test('every ready move makes a song that can be saved and played, or says what it needs', () => {
  const { p, voice, sung } = song(), full = parted(p);
  assert.equal(new Set(MOVES.map((x) => x.id)).size, MOVES.length); for (const g of MOVE_GROUPS) assert.ok([...READY_BLOCKS, ...MOVES].filter((x) => x.group === g).length >= 3, g);
  for (const x of MOVES) {
    const r = x.make({ p: full, t: full.tracks[0], at: 4.6 * S, voice: sung }); assert.ok(typeof r !== 'string', `${x.name}: ${r}`);
    sound(r); const t = r.tracks.find((o) => o.id === voice)!; assert.ok(t.automation.some((l) => l.points.length > 1), x.name);
    for (const l of t.automation) { assert.ok(l.points.every((q, i) => !i || q.frame > l.points[i - 1].frame), `${x.name} in order`); assert.ok(l.points.length < 4001); }
    assert.ok(engineLanes(r, t).length || t.automation.every((l) => l.target.startsWith('tune/')), x.name);
    // An empty song with no parts gets words instead of a crash.
    const bare = { ...createProject('x'), tracks: [newTrack('Lead', 'audio', 'voice')] }, q = x.make({ p: bare, t: bare.tracks[0], at: 0, voice: { lines: [] } }); if (typeof q === 'string') assert.ok(q.length > 8); else sound(q);
  }
});
test('the last words go into the echo and nothing else does', () => {
  const { p, voice, sung } = song(), make = (name: string, q = p, at = 0) => { const r = MOVES.find((x) => x.name === name)!.make({ p: q, t: q.tracks[0], at, voice: sung }); assert.ok(typeof r !== 'string'); return r; };
  const r = make('Last word of every line'), t = r.tracks.find((x) => x.id === voice)!, line = t.automation[0]; assert.equal(line.target, `effects/${t.effects[0].id}/send`); assert.equal(t.effects[0].type, 'million.delay');
  for (const [s, on] of [[0.2, 0], [1.2, 1], [2, 0], [5.2, 1], [9.2, 1], [8.2, 0]]) assert.equal(valueOn(line.points, s * S), on, `${s} s`);
  // An echo that is there already is used, and its own settings stay.
  const had = applyPreset(p, voice, PRESETS.find((x) => x.name === 'Tape days')!), again = make('Last word of every other line', had).tracks[0]; assert.equal(again.effects.length, had.tracks[0].effects.length); assert.equal(valueOn(again.automation[0].points, 5.2 * S), 1); assert.equal(valueOn(again.automation[0].points, 1.2 * S), 0);
  const one = make('This word only', p, 4.55 * S).tracks[0].automation[0].points; assert.deepEqual([4.2, 4.7, 5.2].map((s) => valueOn(one, s * S)), [0, 1, 0]);
  // One bar out leaves the rest of the line as it was.
  const quiet = make('Out for one bar', make('Chorus a little louder', parted(p)), 2.5 * S), bar = framesPerBar(p), g = pointsOf(quiet.tracks[0], 'gainDb'); assert.deepEqual([0.5, 1.5, 2.5, 7].map((b) => Math.round(valueOn(g, b * bar) * 10) / 10), [0, -60, 0, 1.5]);
});
test('moves of ones own fit another track and another tempo', () => {
  const { p, beat, sung } = song(), r = MOVES[0].make({ p, t: p.tracks[0], at: 0, voice: sung }); assert.ok(typeof r !== 'string');
  const kept = JSON.parse(JSON.stringify(keepMoves(r, r.tracks[0]))), slow = setTempo(r, 60), q = putMoves(slow, beat, kept); assert.ok(typeof q !== 'string'); sound(q);
  const t = q.tracks.find((x) => x.id === beat)!; assert.equal(t.effects[0].type, 'million.delay'); assert.equal(t.automation[0].points[1].frame, kept.lanes[0].points[1].frame * 2); assert.equal(keepMoves(p, p.tracks[0]), null);
});
test('time effects are moved, copied, repeated, split and placed together', () => {
  const { p, voice, sung } = song(), a = addTime(p, 48000, voice, 'stop'), b = addTime(a.project, 144000, voice, 'stutter'), ids = [a.id, b.id];
  const m = moveTimes(b.project, ids, -96000); assert.deepEqual(timesOf(m).map((x) => x.startFrame), [0, 96000], 'none goes before the song'); assert.equal(timesOf(removeTimes(b.project, ids)).length, 0);
  const copied = takeTimes(b.project, ids), q = pasteTimes(b.project, copied, 480000); assert.deepEqual(timesOf(q.project).map((x) => x.startFrame), [48000, 144000, 480000, 576000]); sound(q.project);
  const last = Math.max(...timesOf(b.project).map(timeEnd)), r = repeatTimes(b.project, ids); assert.equal(Math.min(...timesOf(r.project).filter((x) => r.ids.includes(x.id)).map((x) => x.startFrame)), last);
  const s = splitTime(a.project, a.id, 60000)!; assert.deepEqual(timesOf(s.project).map((x) => [x.startFrame, x.lengthFrames]), [[48000, 12000], [60000, 36000]]); assert.equal(splitTime(a.project, a.id, 1000), null);
  const where = { first: 0, end: songLength(p), lines: sung.lines.map((l) => l.to), hooks: partsOf(parted(p)).filter((x) => /Chorus/.test(x.name)).map((x) => x.startFrame) }, bar = framesPerBar(p);
  const at = Object.fromEntries(PLACES.map((x) => { const o = placeTime(a.project, a.id, x.id, where); assert.ok(typeof o !== 'string', x.id); sound(o.project); return [x.id, timesOf(o.project).map((y) => timeEnd(y))]; }));
  assert.equal(at.lines.length, 3); assert.deepEqual(at.bars4, [4, 8, 12, 16].map((n) => n * bar)); assert.deepEqual(at.bars8, [8 * bar, 16 * bar]); assert.deepEqual(at.hooks, [6 * bar, 14 * bar]); assert.equal(at.start.length, 1); assert.equal(typeof placeTime(a.project, a.id, 'hooks', { ...where, hooks: [] }), 'string');
});
test('forty ready time effects, each one different and heard by the engine', () => {
  assert.equal(READY_TIMES.length, 40); assert.equal(new Set(READY_TIMES.map((x) => x.id)).size, 40); for (const g of TIME_GROUPS) assert.ok(READY_TIMES.some((x) => x.group === g));
  const { p, voice } = song(), seen = new Set<string>();
  for (const x of READY_TIMES) { assert.ok(kindOf(x.kind), x.name); const r = layReady(p, x, 96000, voice), text = engineTimes(r.project, r.project.tracks[0]); assert.ok(text, x.name); assert.ok(!seen.has(text), `${x.name} is like another`); seen.add(text); }
  const a = layReady(p, READY_TIMES[0], 96000, voice), b = layReady(a.project, READY_TIMES[20], 0, '', a.id); assert.equal(b.id, a.id); assert.equal(timesOf(b.project)[0].startFrame, 96000); assert.equal(timesOf(b.project)[0].track, voice);
});
test('ready masters, fades, tightness and phrases are all possible', () => {
  for (const x of MASTERS) assert.ok(COLORS.some((c) => c.id === x.color) && x.amount >= 0 && x.amount <= 1, x.name); assert.equal(new Set(MASTERS.map((x) => x.id)).size, MASTERS.length);
  for (const x of FADES) { const f = fadeFrames(x, 48000, 120, { into: 100, out: 200 }); assert.ok(f.into >= 0 && f.out >= 0 && f.into + f.out <= 48000, x.name); }
  assert.deepEqual(fadeFrames(FADES.find((x) => x.name === 'In over a beat')!, 480000, 120, { into: 0, out: 777 }), { into: 24000, out: 777 });
  for (const x of ALIGNS) for (const v of Object.values(x.shares)) assert.ok(v >= 0 && v <= 1);
  for (const key of [undefined, { root: 9, scale: 'minor', cents: 0 }] as never[]) for (const x of PHRASES) { const plan = phrase(x, key, 3), notes = new Set(chordsOf(key).flatMap((c) => c.notes)); assert.ok(plan.chords.flat().every((n) => notes.has(n)), x.name); assert.ok(hitsOf(plan, 60, 48000, 24000, 4).hits.length > 1); }
  for (let s = 0; s < 4; s++) { assert.ok(Math.abs(fadeAt(0, s)) < 1e-9 && Math.abs(fadeAt(1, s) - 1) < 1e-9); for (let i = 1; i <= 20; i++) assert.ok(fadeAt(i / 20, s) >= fadeAt((i - 1) / 20, s)); }
});
test('a song from a template has its tracks, effects and parts, and can be played', () => {
  for (const x of TEMPLATES) {
    for (const s of x.seats) if (s.preset) assert.ok(PRESETS.some((y) => y.name === s.preset), s.preset);
    const p = fromTemplate(createProject('New'), x); sound(p); assert.equal(p.tempoMap[0].bpm, x.bpm); assert.equal(partsOf(p).length, x.parts.length);
    assert.deepEqual(p.tracks.filter((t) => t.type === 'audio').map((t) => t.name), x.seats.map((s) => s.name)); assert.ok(p.tracks.filter((t) => t.role === 'voice').every((t) => t.effects.length > 1)); assert.equal(p.tracks.some((t) => t.type === 'shared'), !!x.room);
    for (const [i, q] of partsOf(p).entries()) if (i) assert.ok(Math.abs(q.startFrame - partsOf(p)[i - 1].startFrame - partsOf(p)[i - 1].lengthFrames) < 2);
  }
});
test('sixty vocal presets, each with a place, a picture and a name of its own', () => {
  assert.ok(PRESETS.length >= 60); assert.equal(new Set(PRESETS.map((x) => x.name)).size, PRESETS.length); assert.equal(new Set(PRESETS.map((x) => x.cover)).size, PRESETS.length);
  for (const x of PRESETS) { assert.ok(x.tabs.length && x.tabs.every((t) => TABS.includes(t)), x.name); assert.ok(x.effects.length <= 12); }
  for (const t of TABS) assert.ok(PRESETS.filter((x) => x.tabs.includes(t)).length >= 5, t); assert.equal(UNITS.length, 35); void addPart;
});
