// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addImport, copyTrack, findRegion, regions, setTempo, unusedSounds } from '../src/edit.ts';
import { createProject, parseProject, type Project } from '../src/format.ts';
import { engineLanes, pointsOf, setPoints, targetOf, valueOn, WHOLE, wholeOf } from '../src/lanes.ts';
import * as CH from '../src/chords.ts';
import * as MA from '../src/master.ts';
import * as MO from '../src/mods.ts';
import * as PA from '../src/parts.ts';
import { layPart } from '../src/partclip.ts';
import * as SL from '../src/slicer.ts';
import * as WA from '../src/warp.ts';

// ---- Slicer and Time Warp ----
const P0 = (at: number): SL.Pad => ({ ...SL.PAD, at });
const plan0 = (pads: number[], steps: (SL.Step | null)[] = SL.NO_STEPS(4)): SL.SlicePlan => ({ cut: 'hand', many: 0.5, pads: pads.map(P0), steps, fine: 4, swing: 0, short: true, over: 1 });
test('slicer: cuts come from hits, beats and equal pieces, and a pad keeps its settings', () => {
  const hits = [{ at: 0, strength: 1 }, { at: 12000, strength: 0.4 }, { at: 24000, strength: 1 }, { at: 36000, strength: 0.5 }, { at: 36600, strength: 0.1 }];
  assert.deepEqual(SL.cutsOf('hit', 0, 48000, hits, 24000, 4), [24000]);
  assert.deepEqual(SL.padsAt(SL.cutsOf('hit', 1, 48000, hits, 24000, 4), 48000).map((x) => x.at), [0, 12000, 24000, 36000]); // two hits 12 ms apart are one cut
  assert.deepEqual(SL.padsAt(SL.cutsOf('beat', 3, 48000, hits, 24000, 4), 48000).map((x) => x.at), [0, 12000, 24000, 36000]);
  assert.equal(SL.padsAt(SL.cutsOf('equal', 32, 480000, hits, 24000, 4), 480000).length, 32);
  const old = SL.setPad(plan0([0, 12000, 24000]), 1, { semitones: 5 }); assert.equal(SL.padsAt([12100, 30000], 48000, old.pads)[1].semitones, 5);
  const a = SL.addCut({ ...old, steps: [{ pad: 0 }, { pad: 1 }, { pad: 2 }] }, 6000, 48000)!; assert.deepEqual(a.plan.steps.map((x) => x!.pad), [0, 2, 3]); assert.equal(a.pad, 1); assert.deepEqual(SL.dropCut(a.plan, 1).steps.map((x) => x!.pad), [0, 1, 2]);
  assert.equal(SL.addCut(old, 12100, 48000), null); assert.equal(SL.moveCut(old, 1, 99999, 48000).pads[1].at, 24000 - SL.LEAST_CUT); assert.equal(SL.moveCut(old, 0, 500, 48000), old);
});
test('slicer: a plan becomes rows in time, stopped at the next piece, with rolls and swing', () => {
  const p = plan0([0, 12000, 24000], [{ pad: 2 }, null, { pad: 0, up: 3, times: 2 }, { pad: 1, back: true }]), { rows, frames } = SL.rowsOf(p, { from: 1000, length: 48000, framesPerBeat: 24000 });
  assert.equal(frames, 24000); assert.deepEqual(rows.map((r) => [r.from, r.at, r.most, r.semitones, r.reverse]), [[25000, 0, 12000, 0, false], [1000, 12000, 3000, 3, false], [1000, 15000, 3000, 3, false], [13000, 18000, 6000, 0, true]]);
  assert.equal(SL.rowsOf({ ...p, swing: 1 }, { from: 0, length: 48000, framesPerBeat: 24000 }).rows[3].at, 21000); assert.equal(SL.rowsOf({ ...p, over: 3 }, { from: 0, length: 48000, framesPerBeat: 24000 }).rows.length, 12);
  assert.equal(SL.rowsOf({ ...p, short: false }, { from: 0, length: 48000, framesPerBeat: 24000 }).rows[0].most, 24000); assert.match(SL.rowText(rows), /^25000,24000,0,12000,0,1,0,48,240,0,0;/);
  for (const o of SL.ORDERS) for (const pads of [[0], [0, 12000, 24000, 36000, 60000, 90000]]) { const q = o.make(plan0(pads), { length: 192000, framesPerBeat: 24000, beatsPerBar: 4, key: { root: 9, scale: 'minor' } as never, seed: 3 }); assert.ok(SL.soundPlan(q), o.id); assert.ok(q.steps.some(Boolean), o.id); assert.ok(q.steps.every((s) => !s || s.pad < pads.length), o.id); }
  const same = SL.ORDERS[0].make(plan0([0, 24000, 48000, 72000]), { length: 96000, framesPerBeat: 24000, beatsPerBar: 4, seed: 1 }); assert.deepEqual(same.steps.flatMap((s, i) => (s ? [[i, s.pad]] : [])), [[0, 0], [4, 1], [8, 2], [12, 3]]);
  assert.equal(SL.setFine(same, 2, 4).steps.filter(Boolean).length, 4); assert.equal(SL.barsOf(SL.setBars(same, 3, 4), 4), 3);
});
test('time warp: marks never cross, go to the lines, and lead there and back', () => {
  const L = 96000, hits = [0, 25000, 47000, 73500].map((at) => ({ at, strength: 1 })), marks = WA.marksOf(hits, L, 1); assert.equal(marks.length, 4);
  const g = WA.toGrid(marks, L, { grid: 0, strength: 1, swing: 0 }, 0, 24000); assert.deepEqual(g.map((m) => m.to), [0, 24000, 48000, 72000]); assert.deepEqual(WA.toGrid(marks, L, { grid: 0, strength: 0.5, swing: 0 }, 0, 24000).map((m) => m.to), [0, 24500, 47500, 72750]);
  for (const at of [0, 10000, 25000, 60000, 95999]) assert.ok(Math.abs(WA.source(g, L, WA.heard(g, L, at)) - at) < 1e-6);
  assert.deepEqual(WA.pinsOf(g, L, 2), { text: '0,0;25000,48000;47000,96000;73500,144000;96000,192000;', frames: 192000 });
  assert.equal(WA.pullMark(g, 1, 90000, L)[1].to, 48000 - WA.LEAST); assert.equal(WA.pullMark(g, 3, 200000, L)[3].to, L - WA.LEAST); assert.equal(WA.addMark(g, 60000, L).length, 5); assert.equal(WA.addMark(g, 24100, L).length, 4);
  // Two hits near one line: the nearest one gets it, the other goes along.
  const two = WA.toGrid([{ at: 23000, to: 23000 }, { at: 26500, to: 26500 }], L, { grid: 0, strength: 1, swing: 0 }, 0, 24000); assert.equal(two[0].to, 24000); assert.ok(two[1].to > 25000);
  assert.equal(WA.suggestKind('voice', 'Vocal', hits, 2), 'voice'); assert.equal(WA.suggestKind('beat', 'Beat', hits, 2), 'song'); assert.equal(WA.suggestKind('other', 'Drum loop', hits, 2), 'beats');
});
test('time warp: in the song the clip gets the new sound, and the first one comes back', () => {
  let p = createProject('w'); const a = { id: 'a1', file: 'audio/a1.wav', kind: 'import' as const, name: 'Loop', channels: 2, frames: 96000, sampleRate: 48000 }; p = addImport(p, a, 'other'); const r = regions(p, p.tracks[0])[0].id, q = WA.pieceFor(p, r)!; assert.equal(q.length, 96000);
  const w = { ...a, id: 'a2', file: 'audio/a2.wav', frames: 192000, warp: { asset: 'a1', from: 0, length: 96000, marks: [{ at: 25000, to: 24000 }], kind: 'song' as const, beat: 120, bpm: 60 } }; p = setTempo(p, 60); const n = WA.layWarp(p, r, w), f = findRegion(n, r)!.region; assert.equal(f.end - f.start, 192000); assert.equal(f.clips.length, 1); parseProject(JSON.stringify(n));
  assert.equal(WA.pieceFor(n, r)!.asset.id, 'a1'); assert.equal(WA.behindTempo(n).length, 0); assert.equal(WA.behindTempo(setTempo(n, 90)).length, 1); assert.deepEqual(unusedSounds(n).map((x) => x.id), []); const back = WA.unwarp(n, r); assert.equal(findRegion(back, r)!.region.end, 96000); assert.deepEqual(unusedSounds(back).map((x) => x.id), ['a2']);
  assert.throws(() => parseProject(JSON.stringify({ ...n, assets: n.assets.map((x) => (x.warp ? { ...x, warp: { ...x.warp, marks: [{ at: 5, to: 9 }, { at: 4, to: 20 }] } } : x)) })));
});

// ---- Modulators ----
const modSong = (): Project => { let p = createProject('m'); p = addImport(p, { id: 'b', file: 'audio/b.wav', kind: 'import', name: 'Beat', channels: 2, frames: 480000, sampleRate: 48000 }, 'beat'); return setTempo(p, 120); };
test('modulators: they move a knob in time, on top of a drawn line, and the engine gets one line', () => {
  let p = modSong(); const id = p.tracks[0].id, r = MO.putReady(p, id, MO.READY_MODS.find((x) => x.id === 'pump')!); assert.ok(typeof r !== 'string'); p = r.project; parseProject(JSON.stringify(p));
  const line = MO.modLines(p, p.tracks[0]); assert.equal(line.length, 1); const at = (f: number) => valueOn(line[0].points, f); assert.ok(at(24000 * 3 + 200) < -6, String(at(72200))); assert.ok(at(24000 * 3 + 22000) > -1); assert.ok(line[0].points.every((q, i, a) => !i || q.frame > a[i - 1].frame));
  const e = engineLanes(p, p.tracks[0]); assert.equal(e.length, 1); assert.equal(e[0].target, 'gain');
  const drawn = setPoints(p, id, 'gainDb', [{ frame: 0, value: -12, curve: 'linear' }]); assert.ok(valueOn(MO.modLines(drawn, drawn.tracks[0])[0].points, 24000 * 3 + 23000) < -11); assert.equal(engineLanes(drawn, drawn.tracks[0]).length, 1);
  const off = MO.changeMod(p, id, r.mod, { on: false }); assert.equal(engineLanes(off, off.tracks[0]).length, 0);
  const l = MO.toLine(p, id, r.mod, 'gainDb'); assert.equal(MO.modsOf(l, id)[0].knobs.length, 0); assert.ok(Math.abs(valueOn(pointsOf(l.tracks[0], 'gainDb'), 72000 + 3000) - at(75000)) < 1.5); parseProject(JSON.stringify(l));
});
test('modulators: every ready one works, always the same way, and stays small however fast and long', () => {
  let p = modSong(); p = addImport(p, { id: 'v', file: 'audio/v.wav', kind: 'recording', name: 'Vocal', channels: 1, frames: 48000 * 280, sampleRate: 48000 }, 'voice'); const id = p.tracks[0].id, whole = WHOLE;
  for (const x of MO.READY_MODS) { const r = MO.putReady(p, id, x); assert.ok(typeof r !== 'string', x.id); MO.learn('b', Array.from({ length: 2000 }, (_, i) => (i % 400 < 200 ? 0.5 : 0))); MO.learn('v', Array.from({ length: 56000 }, (_, i) => (i % 800 < 400 ? 0.6 : 0))); parseProject(JSON.stringify(r.project)); const t = r.project.tracks[0], a = MO.modLines(r.project, t); if (x.mod.kind !== 'macro') { assert.ok(a.length === x.knobs.length && a[0].points.length > 2, x.id); } assert.deepEqual(a, MO.modLines(JSON.parse(JSON.stringify(r.project)), t), x.id); }
  const voice = p.tracks[1].id, fast = MO.putReady(p, voice, { ...MO.READY_MODS.find((x) => x.id === 'gate')!, mod: { kind: 'wave', wave: 'sine', rate: 8 } }); assert.ok(typeof fast !== 'string'); const n = MO.modLines(fast.project, fast.project.tracks[1])[0].points.length; assert.ok(n < 26000 && n > 5000, String(n));
  const w = MO.putReady(p, whole, MO.READY_MODS[0]); assert.ok(typeof w !== 'string'); assert.equal(engineLanes(w.project, wholeOf(w.project))[0].target, 'gain'); assert.equal(typeof MO.putReady(p, whole, MO.READY_MODS.find((x) => x.id === 'wobble')!), 'string');
});
test('modulators: what follows a voice steps back while it sings, and a macro can be moved by a line', () => {
  let p = modSong(); p = addImport(p, { id: 'v2', file: 'audio/v2.wav', kind: 'recording', name: 'Vocal', channels: 1, frames: 480000, sampleRate: 48000 }, 'voice'); const id = p.tracks[0].id; assert.equal(MO.unheard(p).length, 0);
  const r = MO.putReady(p, id, MO.READY_MODS.find((x) => x.id === 'duckvoice')!); assert.ok(typeof r !== 'string'); assert.deepEqual(MO.unheard(r.project), ['v2']); MO.learn('v2', Array.from({ length: 2000 }, (_, i) => (i >= 400 && i < 1200 ? 0.5 : 0))); const q = JSON.parse(JSON.stringify(r.project)) as Project, a = MO.modLines(q, q.tracks[0])[0].points; assert.ok(valueOn(a, 48000) > -0.5); assert.ok(valueOn(a, 240000) < -3, String(valueOn(a, 240000))); assert.ok(valueOn(a, 460000) > -1);
  const b = MO.putReady(p, id, MO.READY_MODS.find((x) => x.id === 'build')!); assert.ok(typeof b !== 'string'); const t = b.project.tracks[0]; assert.ok(targetOf(b.project, t, `mods/${b.mod}/value`)); const m = setPoints(b.project, id, `mods/${b.mod}/value`, [{ frame: 0, value: 0, curve: 'linear' }, { frame: 240000, value: 1, curve: 'linear' }]), lane = engineLanes(m, m.tracks[0]); assert.equal(lane.length, 3); assert.ok(lane.some((l) => l.target.endsWith(':sweep')));
  const c = copyTrack(m, id), e = c.tracks.find((x) => x.id !== id && x.mods)!; assert.ok(e.mods![0].knobs.every((k) => !k.target.startsWith('effects') || e.effects.some((f) => k.target.includes(f.id))));
  assert.throws(() => parseProject(JSON.stringify({ ...m, tracks: m.tracks.map((x) => (x.mods ? { ...x, mods: [{ ...x.mods[0], phase: 9 }] } : x)) })));
});

// ---- Chord Track ----
const chord = (root: number, kind: string, at: number, beats = 4) => ({ at, beats, root, kind });
test('chords: put in, split, swapped, stretched and repeated like clips, never two at once', () => {
  let p = setTempo(createProject('c'), 120); const r = CH.putChords(p, 0, [chord(9, 'm', 0), chord(5, '', 4), chord(0, '', 8), chord(7, '', 12)]); p = r.project; const names = (x: Project) => CH.chordsIn(x).map((c) => `${CH.nameOf(c)}@${c.at}/${c.beats}`).join(' ');
  assert.equal(names(p), 'Am@0/4 F@4/4 C@8/4 G@12/4'); assert.equal(names(CH.splitChord(p, r.ids[1])), 'Am@0/4 F@4/2 F@6/2 C@8/4 G@12/4'); assert.equal(names(CH.swapChord(p, r.ids[0], 1)), 'F@0/4 Am@4/4 C@8/4 G@12/4'); assert.equal(names(CH.stretchChord(p, r.ids[0], 2)), 'Am@0/2 F@2/4 C@6/4 G@10/4');
  assert.equal(names(CH.putChords(p, 2, [chord(4, 'm7', 0, 4)]).project), 'Am@0/2 Em7@2/4 F@6/2 C@8/4 G@12/4'); assert.equal(names(CH.putChords(p, 4, [chord(4, 'm7', 0, 2)], true).project), 'Am@0/4 Em7@4/2 F@6/4 C@10/4 G@14/4'); assert.equal(names(CH.putChords(p, 1, [chord(2, '', 0, 1)]).project), 'Am@0/1 D@1/1 Am@2/2 F@4/4 C@8/4 G@12/4');
  const long = CH.repeatFrom(p, r.ids[1], 20); assert.equal(names(long), 'Am@0/4 F@4/4 Am@8/4 F@12/4 Am@16/4'); parseProject(JSON.stringify(long)); assert.deepEqual(CH.keyFor(p), { root: 9, scale: 'minor' }); assert.throws(() => parseProject(JSON.stringify({ ...p, chords: { ...p.chords, list: [...p.chords!.list, { id: 'x', at: 1, beats: 2, root: 3, kind: '' }] } })));
  for (const x of CH.PROGRESSIONS) for (const key of [{ root: 2, scale: 'major' }, { root: 7, scale: 'minor' }] as never[]) { const list = CH.stepsIn(x, key); assert.ok(list.length && list.every((c) => c.root >= 0 && c.root < 12 && CH.SHAPES.some((s) => s.id === c.kind)), x.id); }
  assert.deepEqual(CH.stepsIn(CH.PROGRESSIONS.find((x) => x.id === 'pop1')!, { root: 0, scale: 'major' } as never).map(CH.nameOf), ['C', 'G', 'Am', 'F']); assert.ok(CH.nextFor({ root: 0, scale: 'major' } as never, { root: 7, kind: '' }).some((c) => c.root === 0 && c.kind === ''));
});
test('chords: the tuner gets the notes that fit at each moment, and a voice only those of the chord', () => {
  let p = setTempo(createProject('c'), 120); p = { ...CH.putChords(p, 0, [chord(0, '', 0), chord(9, 'm', 4)]).project, key: { root: 0, scale: 'major' } as never };
  assert.equal(CH.chordText(p, p.key, { startFrame: 48000, sourceStartFrame: 1000, lengthFrames: 192000 }), '1000,2741,145;49000,2741,529;145000,2741,2741;'); // the scale for the lead, C E G, then A C E, then nothing
  const t = CH.withChords(p, { tune: true }); assert.equal(CH.chordText(t, t.key, { startFrame: 0, sourceStartFrame: 0, lengthFrames: 48000 }), `0,${0b1010010101},145;`); // no F and no B over C
  assert.equal(CH.chordText(CH.withChords(p, { voices: false }), p.key, { startFrame: 0, sourceStartFrame: 0, lengthFrames: 48000 }), ''); assert.deepEqual(CH.barsFor(p, 0, 3).map((c) => c.length), [3, 3, 0]); assert.deepEqual(CH.barsFor(p, 1, 1)[0].map((n) => n % 12), [9, 0, 4]);
});

// ---- Mastering Suite ----
test('suite: steps in their order, each off, alone or moved, and the limiter always last', () => {
  let p = MA.setFinish(modSong(), { on: true, lufs: -20, amount: 0.35, suite: MA.suiteFrom(MA.SUITES[0]) }); parseProject(JSON.stringify(p)); const f = () => p.master.finish!, types = (alone = '') => MA.masterChain(f(), alone).map((e) => `${e.type.slice(8)}${e.enabled ? '' : '-'}`).join(' ');
  assert.equal(types(), 'eq bands heat wide limiter'); assert.equal(types('glue'), 'eq- bands heat- wide- limiter-'); p = MA.setFinish(p, { suite: MA.moveStep(MA.setStep(f().suite!, 'heat', { on: false }), 'width', -3) }); assert.equal(types(), 'wide eq bands heat- limiter'); assert.equal(MA.moveStep(f().suite!, 'loud', -1), f().suite); assert.equal(MA.moveStep(f().suite!, 'heat', 1).steps[4].id, 'loud');
  const gain = MA.masterChain(f())[4].params.gainDb; p = MA.setFinish(p, { suite: { ...f().suite!, lift: 2 } }); assert.ok(Math.abs(MA.masterChain(f())[4].params.gainDb - gain + 2) < 1e-9); // what the steps lift, the limiter does not lift again
  p = setPoints(p, WHOLE, 'finish/amount', [{ frame: 0, value: 0.2, curve: 'linear' }, { frame: 96000, value: 0.6, curve: 'linear' }]); assert.equal(engineLanes(p, wholeOf(p))[0].target, 'fx:4:gainDb');
  const plain = MA.setFinish(p, { suite: undefined }); assert.equal(plain.master.finish!.suite, undefined); assert.equal(MA.masterChain(plain.master.finish).length, 3); assert.equal(MA.masterChain(MA.unfinished(p).master.finish).every((e) => !e.enabled), true);
  assert.throws(() => parseProject(JSON.stringify({ ...p, master: { ...p.master, finish: { ...f(), suite: { lift: 0, steps: f().suite!.steps.slice(0, 3) } } } })));
});
test('suite: it listens first and says why, and a mix that is right is left alone', () => {
  for (const x of MA.SUITES) { const r = MA.suggest(x.wish, x.wish, MA.suiteFrom(x)), tone = r.suite.steps.find((s) => s.id === 'tone')!; assert.equal(tone.params.lowGainDb, 0); assert.equal(tone.params.highGainDb, 0); assert.equal(r.why.length, 5); }
  const w = MA.SUITES[0].wish, heavy = MA.suggest({ ...w, low: w.low + 6, air: w.air - 6, punch: w.punch + 8, sides: -25 }, w, MA.suiteOf('clean')), of = (id: string) => heavy.suite.steps.find((s) => s.id === id)!; assert.equal(of('tone').params.lowGainDb, -3); assert.ok(of('tone').params.highGainDb >= 2.5); assert.ok(of('glue').params.lowAmt > 0.4); assert.ok(of('width').on && of('width').params.width > 1.1); assert.match(heavy.why[0], /Heavy below, so 3 dB less/);
  assert.match(MA.suggest({ ...w, sides: -80 }, w, MA.suiteOf('clean')).why[4], /nothing to work with/); assert.deepEqual(MA.placeChain('mono').map((e) => e.enabled), [false, true]); assert.deepEqual(MA.placeChain('').map((e) => e.enabled), [false, false]);
});

// ---- Instruments ----
test('parts: every ready instrument and kit is a text the engine can read, and every beat lies on its grid', () => {
  for (const x of [...PA.INSTRUMENTS, ...PA.KITS]) { const t = PA.patchText(x.ins, () => undefined), rows = t.split('\n'); assert.match(rows[0], /^kind=\d;([a-zA-Z]+=-?[\d.]+;)*$/, x.id); if (x.ins.zones) { assert.equal(rows.length, 17, x.id); for (const r of rows.slice(1)) assert.equal(r.split(',').length, 16, r); } const all = new Set(PA.knobsOf(x.ins.kind).flatMap((g) => g.knobs.map((k) => k.key))); for (const [k, v] of Object.entries(x.ins.knobs)) { if (['kit', 'filter', 'tuneA', 'levelA'].includes(k)) continue; assert.ok(all.has(k), `${x.id} ${k}`); const q = PA.knobsOf(x.ins.kind).flatMap((g) => g.knobs).find((y) => y.key === k)!; assert.ok(v >= q.min && v <= q.max, `${x.id} ${k} ${v}`); } }
  assert.equal(new Set([...PA.INSTRUMENTS, ...PA.KITS].map((x) => x.id)).size, PA.INSTRUMENTS.length + PA.KITS.length);
  for (const b of PA.BEATS) { assert.ok(PA.KITS.some((k) => k.id === b.kit), b.id); for (const [pad, row] of b.rows) { assert.ok(pad < 16); for (const r of row.split('|')) assert.match(r, /^[xoX.234]{16}$/, `${b.id} ${pad} ${r}`); } const n = PA.beatNotes(b, 2, 4); assert.ok(n.length > 8 && n.every((x) => x.at < 8)); }
});
test('parts: notes become rows in time, with swing, a human hand and repeats, always the same', () => {
  const p: PA.Part = { ins: PA.readyIns('keys-grand'), notes: [{ at: 0, beats: 1, note: 60, vel: 0.8 }, { at: 0.25, beats: 0.25, note: 64, vel: 0.5 }], bars: 1, over: 2, swing: 1, human: 0, bpm: 120, beats: 4 };
  assert.equal(PA.noteText(p), '0,24000,60,0.8;9000,6000,64,0.5;96000,24000,60,0.8;105000,6000,64,0.5;'); assert.equal(PA.partFrames(p), 192000); const h = { ...p, human: 1 }; assert.equal(PA.noteText(h), PA.noteText(h)); assert.notEqual(PA.noteText(h), PA.noteText(p));
  const s = PA.setStep(p, 36, 3, 0.9, 3); assert.equal(PA.stepNotes(s, 36, 3).length, 3); assert.equal(PA.setStep(s, 36, 3, 0).notes.length, 2); assert.equal(PA.setBars(p, 3).notes.length, 6); assert.equal(PA.setBars(PA.setBars(p, 3), 1).notes.length, 2);
  const key = { root: 0, scale: 'major' } as never; assert.equal(PA.helpText({ ...PA.NO_HELP }, key, 120), ''); assert.equal(PA.helpText({ ...PA.NO_HELP, chord: 'triad', arp: 1 }, key, 120), '2741,0,0,1,6000,1,0.7,0:2,4'); assert.equal(PA.helpText({ ...PA.NO_HELP, chord: 'triad' }, undefined, 120), '4095,0,1,0,6000,1,0.7,0:4,7');
  const live = PA.fromPlayed([{ on: true, note: 60, vel: 0.7, frame: 26500 }, { on: true, note: 64, vel: 0.7, frame: 50000 }, { on: false, note: 60, vel: 0, frame: 51000 }, { on: false, note: 64, vel: 0, frame: 73000 }], 0, 24000, 2000); assert.equal(live.length, 2); assert.deepEqual(PA.quantise(live, 0.25, 1).map((n) => n.at), [1, 2]);
});
test('parts: a clip is as long as its bars, follows the tempo, and keeps the sounds it is made of', () => {
  let p = setTempo(createProject('i'), 120); const own = { id: 's', file: 'audio/s.wav', kind: 'import' as const, name: 'Hum', channels: 1, frames: 48000, sampleRate: 48000 }, part: PA.Part = PA.newPart(p, PA.samplerOf('s', 'Hum', 60), [{ at: 0, beats: 1, note: 60, vel: 1 }], 2), a = { id: 'p1', file: 'audio/p1.wav', kind: 'import' as const, name: 'Hum', channels: 2, frames: 210000, sampleRate: 48000, part };
  p = addImport({ ...p, assets: [own] }, a, 'other'); const id = regions(p, p.tracks[0])[0].id; p = layPart(p, id, { ...a, id: 'p2', file: 'audio/p2.wav' }); assert.equal(findRegion(p, id)!.region.end, 192000); parseProject(JSON.stringify(p)); assert.deepEqual(unusedSounds(p).map((x) => x.id), ['p1']);
  const slow = setTempo(p, 60), q = layPart(slow, id, { ...a, id: 'p3', file: 'audio/p3.wav', frames: 400000, part: { ...part, bpm: 60 } }); assert.equal(findRegion(q, id)!.region.end, 384000); assert.throws(() => parseProject(JSON.stringify({ ...p, assets: p.assets.filter((x) => x.id !== 's') })));
});
