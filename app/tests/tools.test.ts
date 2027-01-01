// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addImport, findRegion, regions, setTempo, unusedSounds } from '../src/edit.ts';
import { createProject, parseProject } from '../src/format.ts';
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
