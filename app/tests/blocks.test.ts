// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { addOrder, compose, stretches, switchOrder } from '../src/arrange.ts';
import { addBlock, againBlock, blockSpan, changeBlock, clipsOf, findBlock, linksOf, moveBlock, movePoints, NEW_MOVE, pullBlock, putInBlock, settleBlocks, SPEEDS, splitBlock, WAVES } from '../src/blocks.ts';
import { addImport, addTake, clipToTrack, copyTrack, deleteRegions, duplicateRegions, moveRegion, regions, setTempo, splitRegion, trimRegion } from '../src/edit.ts';
import { addEffect, unitById } from '../src/effects.ts';
import { createProject, parseProject, serialiseProject, type Asset, type AutomationPoint, type Project } from '../src/format.ts';
import { engineLanes, heardLine, setPoints, targetOf, tidyLanes, tuneMoves, valueOn } from '../src/lanes.ts';
import { modLines, NEW_MOD, setMods } from '../src/mods.ts';
import { isMix, keepMix, recallMix } from '../src/snapshots.ts';
import { clipFor, keepBlock, liftBlocks, putBlocks, putMove, READY_BLOCKS, sendBlock, toBlocks, toPoints, toTrackLine, turnBlock } from '../src/moves.ts';
import { MOVES } from '../src/ready.ts';
import { changeTune, resting } from '../src/tune.ts';

const S = 48000, asset = (id: string, frames: number): Asset => ({ id, file: `audio/${id}.wav`, kind: 'import', name: id, channels: 1, frames, sampleRate: S });
const song = (): Project => addTake(addImport(createProject('S'), asset('beat', S * 60)), { ...asset('take', S * 10), kind: 'recording' }, S * 4, 0);
const voice = (p: Project) => p.tracks.find((t) => t.role === 'voice')!, clip = (p: Project) => regions(p, voice(p))[0];
const pt = (frame: number, value: number, curve: AutomationPoint['curve'] = 'linear'): AutomationPoint => ({ frame, value, curve });
const line = (p: Project, id = voice(p).id, target = 'pan') => { const t = p.tracks.find((x) => x.id === id)!; return heardLine(p, t, targetOf(p, t, target)); };
const at = (p: Project, f: number, id = voice(p).id, target = 'pan') => valueOn(line(p, id, target), f);
const near = (a: number, b: number, far = 0.01) => assert.ok(Math.abs(a - b) <= far, `${a} is not ${b}`);
const sound = (p: Project) => { const l = line(p); for (let i = 1; i < l.length; i++) assert.ok(l[i].frame > l[i - 1].frame && Number.isInteger(l[i].frame)); };
const again = (p: Project) => assert.deepEqual({ ...parseProject(serialiseProject(p)).project, modifiedAt: '' }, { ...JSON.parse(JSON.stringify(p)), modifiedAt: '' });
/** A voice from 4 to 14 s with a ramp of left and right over all of it. */
const ramp = () => { const p = song(), r = addBlock(p, voice(p).id, { target: 'pan', clip: clip(p).id, start: 0, points: [pt(0, -1), pt(S * 10, 1)] }); return { p: r.project, id: r.id }; };
const step = (was: Project, now: Project) => settleBlocks(was, now);

test('a block moves its knob under its clip only, and what rings out behind it stays as it was left', () => {
  const { p } = ramp(); sound(p); again(p);
  near(at(p, S * 2), 0); near(at(p, S * 5), -0.8); near(at(p, S * 9), 0); near(at(p, S * 13), 0.8); near(at(p, S * 30), 1);
  const lanes = engineLanes(p, voice(p)); assert.equal(lanes.length, 1); assert.equal(lanes[0].target, 'pan');
  // Over a line of the whole track, the line comes back.
  const q = setPoints(p, voice(p).id, 'pan', [pt(0, 0.5)]); near(at(q, S * 2), 0.5); near(at(q, S * 9), 0); near(at(q, S * 15), 0.5); sound(q);
  const off = changeBlock(q, voice(q).blocks![0].id, { off: true }); near(at(off, S * 9), 0.5);
  assert.equal(engineLanes(changeBlock(p, voice(p).blocks![0].id, { off: true }), { ...voice(p), blocks: [{ ...voice(p).blocks![0], off: true }] }).filter((l) => l.points).length, 0);
});
test('a clip takes its block along when it is moved, trimmed, cut, copied and deleted', () => {
  const { p } = ramp(), c = clip(p);
  let q = step(p, moveRegion(p, c.id, S * 20)); near(at(q, S * 25), 0); near(at(q, S * 9), 0); near(at(q, S * 29), 0.8);
  // Trimmed: what is heard at a word stays with that word, and pulled out again it is all back.
  q = step(p, trimRegion(p, c.id, S * 7, S * 12)); near(at(q, S * 8), -0.2); near(at(q, S * 11), 0.4); assert.deepEqual(blockSpan(voice(q), voice(q).blocks![0]), { from: S * 7, to: S * 12 });
  q = step(q, trimRegion(q, c.id, S * 4, S * 14)); near(at(q, S * 5), -0.8); near(at(q, S * 13), 0.8);
  const cut = splitRegion(p, c.id, S * 9)!; q = step(p, cut.project); assert.equal(voice(q).blocks!.length, 2); for (const s of [5, 8, 10, 13]) near(at(q, S * s), (s - 9) / 5); again(q); sound(q);
  // The right half goes away alone.
  const r = step(q, moveRegion(q, cut.right, S * 30)); near(at(r, S * 31), 0.2); near(at(r, S * 34), 0.8); near(at(r, S * 8), -0.2);
  const d = duplicateRegions(p, [c.id])!; q = step(p, d.project); const two = clipsOf(voice(q)); assert.equal(two.length, 2); assert.equal(voice(q).blocks!.length, 2); near(at(q, two[1].from + S * 5), 0); near(at(q, two[1].from + S * 9), 0.8);
  q = step(p, deleteRegions(p, [c.id])); assert.equal(voice(q).blocks, undefined); again(q);
});
test('whatever is done to clips, a word keeps the automation it had', () => {
  let seed = 7; const dice = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let n = 0; n < 40; n++) {
    let { p } = ramp();
    for (let k = 0; k < 8; k++) {
      const all = regions(p, voice(p)), r = all[Math.floor(dice() * all.length)], what = Math.floor(dice() * 4); if (!r) break;
      const next = what === 0 ? moveRegion(p, r.id, Math.round(dice() * S * 40)) : what === 1 ? splitRegion(p, r.id, Math.round(r.start + dice() * (r.end - r.start)))?.project : what === 2 ? trimRegion(p, r.id, Math.round(r.start + dice() * 0.3 * (r.end - r.start)), Math.round(r.end - dice() * 0.3 * (r.end - r.start))) : duplicateRegions(p, [r.id])?.project;
      if (!next) continue;
      p = step(p, next); again(p); sound(p);
      for (const x of regions(p, voice(p))) if (x.end - x.start > 2400) for (const share of [0.2, 0.5, 0.8]) { const f = Math.round(x.start + share * (x.end - x.start)), word = f - x.group.takes[0].atFrame; if (regions(p, voice(p)).filter((y) => f >= y.start - 200 && f <= y.end + 200).length === 1) near(at(p, f), word / (S * 5) - 1, 0.02); }
    }
  }
});
test('a track that is copied has blocks of its own, and a clip on another track finds the same knob there', () => {
  let p = song(); const a = addEffect(p, voice(p).id, unitById('echo')!)!; p = a.project; const made = addBlock(p, voice(p).id, { target: `effects/${a.id}/mix`, clip: clip(p).id, start: 0, points: [pt(0, 0), pt(S * 10, 1)] }); p = made.project;
  const q = step(p, copyTrack(p, voice(p).id)), twins = q.tracks.filter((t) => t.role === 'voice'); assert.equal(twins.length, 2); for (const t of twins) { assert.equal(t.blocks!.length, 1); assert.ok(targetOf(q, t, t.blocks![0].target)); assert.ok(blockSpan(t, t.blocks![0])); near(at(q, S * 9, t.id, t.blocks![0].target), 0.5); }
  assert.notEqual(twins[0].blocks![0].id, twins[1].blocks![0].id); again(q);
  // Without that effect over there, the block is not forced on another knob.
  const plain = addTake(p, { ...asset('two', S * 5), kind: 'recording' }, 0, 0, undefined), pan = addBlock(song(), '', { target: 'pan', clip: '', start: 0, points: [] }); assert.ok(plain && pan);
  const r = ramp().p, own = clipToTrack(r, clip(r).id)!; const moved = step(r, own.project); const to = moved.tracks.find((t) => clipsOf(t).length && t.blocks?.length); assert.ok(to, 'the block went with its clip'); near(at(moved, S * 9, to!.id), 0);
  // An effect that is removed takes its blocks along.
  const gone = tidyLanes({ ...p, tracks: p.tracks.map((t) => (t.role === 'voice' ? { ...t, effects: [] } : t)) }); assert.equal(voice(gone).blocks, undefined);
});
test('blocks are moved, pulled, cut, repeated and copied inside their clips', () => {
  const { p, id } = ramp(); let q = pullBlock(p, id, S * 6, S * 8); near(at(q, S * 7), -0.4); near(at(q, S * 5), 0); near(at(q, S * 10), 0); assert.deepEqual(blockSpan(voice(q), voice(q).blocks![0]), { from: S * 6, to: S * 8 });
  // Never longer than the clip.
  assert.deepEqual(blockSpan(voice(p), findBlock(pullBlock(p, id, 0, S * 99), id)!.block), { from: S * 4, to: S * 14 });
  q = moveBlock(q, id, S * 11); near(at(q, S * 12), -0.4); near(at(q, S * 7), 0); const far = moveBlock(q, id, S * 50); assert.deepEqual(blockSpan(voice(far), voice(far).blocks![0]), { from: S * 12, to: S * 14 }); near(at(far, S * 13), -0.4);
  // Pulled longer, it says itself again.
  let z = pullBlock(p, id, S * 4, S * 6); z = putInBlock(z, id, [pt(S * 4, -1), pt(S * 6, 1)]); z = pullBlock(z, id, S * 4, S * 12, true); for (const k of [0, 2, 4, 6]) { near(at(z, S * (5 + k)), 0, 0.02); near(at(z, S * (4.5 + k)), -0.5, 0.02); } again(z); sound(z);
  const left = pullBlock(z, id, S * 5, S * 12); near(at(left, S * 8.5), -0.5, 0.02); near(at(left, S * 5.5), 0.5, 0.02);
  const s = splitBlock(z, id, S * 9)!; assert.equal(voice(s.project).blocks!.length, 2); for (const f of [4.5, 6.5, 8.5, 9.5, 11.5]) near(at(s.project, S * f), at(z, S * f), 0.03);
  // Linked copies change together, others do not.
  const link = againBlock(pullBlock(p, id, S * 4, S * 6), id, true)!; assert.equal(linksOf(link.project, findBlock(link.project, link.id)!.block), 2); const turned = putInBlock(link.project, id, [pt(S * 4, 1), pt(S * 6, 1)]); near(at(turned, S * 7), 1); assert.deepEqual(blockSpan(voice(turned), findBlock(turned, link.id)!.block), { from: S * 6, to: S * 8 });
  const free = againBlock(pullBlock(p, id, S * 4, S * 6), id)!; near(at(putInBlock(free.project, id, [pt(S * 4, 1)]), S * 7), -0.8); assert.equal(againBlock(p, id), null);
});
test('a movement follows the tempo, keeps time with the song, and never leaves its knob', () => {
  let p = song(); const c = clip(p), made = addBlock(p, voice(p).id, { target: 'pan', clip: c.id, start: 0, points: [], move: { ...NEW_MOVE, wave: 'sine', beats: 4, depth: 1 } }); p = setTempo(made.project, 120); sound(p); again(p);
  // At 120 one bar is two seconds: left on the first beat, right in the middle of the bar.
  for (const s of [4, 6, 8, 12]) { near(at(p, S * s + 100), -1, 0.02); near(at(p, S * (s + 1)), 1, 0.02); }
  const slow = setTempo(p, 60); near(at(slow, S * 8), -1, 0.02); near(at(slow, S * 10), 1, 0.02);
  // Moved by half a bar, it still begins where the bar begins.
  const q = step(p, moveRegion(p, c.id, S * 5)); near(at(q, S * 8), -1, 0.02); near(at(q, S * 9), 1, 0.02);
  const g = targetOf(p, voice(p), 'gainDb')!, kn = targetOf(p, voice(p), 'pan')!;
  for (const w of WAVES) for (const sp of SPEEDS) for (const from of ['around', 'below', 'above'] as const) for (const first of [-1, 1]) for (const smooth of [0, 1]) for (const k of [g, kn]) {
    const pts = movePoints({ wave: w.id, beats: sp.beats, depth: 0.8, from, first, smooth, seed: 3, grow: smooth ? 1 : undefined }, { from: S * 4, to: S * 14 }, k, 137);
    assert.ok(pts.length > 1, w.id); for (let i = 0; i < pts.length; i++) { assert.ok(Number.isFinite(pts[i].value) && k.place(pts[i].value) >= 0 && k.place(pts[i].value) <= 1); if (i) assert.ok(pts[i].frame > pts[i - 1].frame, `${w.id} ${sp.name}`); }
    assert.ok(pts[0].frame <= S * 4 && pts[pts.length - 1].frame >= S * 14, `${w.id} ${sp.name} covers its clip`);
  }
  // A pump is quiet on the beat and back before the next one.
  let v = addBlock(song(), voice(song()).id, { target: 'gainDb', clip: '', start: 0, points: [] }).project; v = song(); v = setTempo(addBlock(v, voice(v).id, { target: 'gainDb', clip: clip(v).id, start: 0, points: [], move: { wave: 'pump', beats: 1, depth: 0.6, from: 'below', first: -1, smooth: 0.5 } }).project, 120);
  for (const s of [5, 7.5, 9]) { assert.ok(at(v, S * s + 200, voice(v).id, 'gainDb') < -15); near(at(v, S * (s + 0.46), voice(v).id, 'gainDb'), 0, 0.3); }
});
test('blocks reach Autotune, modulators, mix snapshots and other orders of the song', () => {
  let p = song(); const id = voice(p).id; p = changeTune(p, id, { style: 'classic', level: 1 }); const c = voice(p).clips[0] as never, quiet = tuneMoves(voice(p), c, p); assert.equal(quiet, '');
  const b = addBlock(p, id, { target: 'tune/level', clip: clip(p).id, start: 0, points: [pt(0, 0), pt(S * 10, 1)] }); p = b.project; assert.ok(tuneMoves(voice(p), c, p).split(';').length > 5); assert.equal(resting(voice(p)).level, 1);
  const r = ramp().p, q = setMods(r, voice(r).id, [{ ...NEW_MOD, id: 'm', knobs: [{ target: 'pan', depth: 0.05 }] }]);
  const l = modLines(q, voice(q)).find((x) => x.target === 'pan')!.points; near(valueOn(l, S * 5), -0.8, 0.12); near(valueOn(l, S * 13), 0.8, 0.12);
  // A mix brings its blocks back.
  const snap = keepMix(r), cleared = { ...snap.project, tracks: snap.project.tracks.map(({ blocks: _b, ...t }) => t) } as Project; assert.ok(isMix(snap.project, snap.id)); assert.ok(!isMix(cleared, snap.id)); const back = recallMix(cleared, snap.id); near(at(back, S * 5), -0.8); assert.ok(isMix(back, snap.id)); again(back);
  const short = recallMix(step(snap.project, trimRegion(snap.project, clip(r).id, S * 7, S * 14)), snap.id); near(at(short, S * 8), -0.2);
  // Another order has its own, and each comes back as it was.
  const two = addOrder(r)!, first = two.orders![0].id, second = two.orders![1].id, changed = step(two, trimRegion(two, clip(two).id, S * 8, S * 14)); near(at(changed, S * 9), 0); const home = step(changed, switchOrder(changed, first)); near(at(home, S * 5), -0.8); near(at(home, S * 9), 0); again(home); const there = step(home, switchOrder(home, second)); near(at(there, S * 9), 0); near(at(there, S * 13), 0.8);
  const all = stretches(r); if (all.length) { const x = step(r, compose(r, [{ from: S * 9, to: S * 14 }, { from: 0, to: S * 9 }])); near(at(x, S * 1), 0.2); near(at(x, S * 4), 0.8); near(at(x, S * 10), -0.8); again(x); }
});

test('every ready movement lands on its clip, keeps its knob inside its way and can be kept as one\'s own', () => {
  assert.equal(new Set(READY_BLOCKS.map((x) => x.name)).size, READY_BLOCKS.length);
  for (const x of READY_BLOCKS) {
    const p = song(), r = putBlocks(p, voice(p).id, [clip(p).id], x); assert.ok(typeof r !== 'string', x.name); const q = r.project, t = voice(q), g = targetOf(q, t, r.target)!, l = heardLine(q, t, g); again(q);
    assert.ok(l.length > 1, x.name); const h = Array.from({ length: 400 }, (_, i) => g.place(valueOn(l, S * 4.01 + (S * 9.98 * i) / 400))); assert.ok(Math.max(...h) - Math.min(...h) > 0.05, `${x.name} moves`); assert.ok(h.every((y) => y >= 0 && y <= 1));
    if (!r.target.startsWith('tune/')) assert.ok(engineLanes(q, t).some((y) => y.points.length > 10), x.name); else assert.ok(tuneMoves(t, t.clips[0] as never, q).length > 10, x.name);
    // Chosen again it takes the place of itself, and a kept one sounds the same on the same clip.
    const two = putBlocks(q, t.id, [clip(q).id], x); assert.ok(typeof two !== 'string' && voice(two.project).blocks!.length === 1);
    const own = keepBlock(q, r.ids[0])!; assert.ok(own, x.name); const z = putBlocks(song(), voice(p).id, [], { ...x, ...own }); assert.equal(typeof z, 'string');
    const fresh = song(), k = putBlocks(fresh, voice(fresh).id, [clip(fresh).id], { ...x, line: undefined, move: undefined, ...own }); assert.ok(typeof k !== 'string'); for (const s of [5, 7.3, 9, 12.6]) near(g.place(at(k.project, S * s, voice(k.project).id, k.target)), g.place(at(q, S * s, t.id, r.target)), 0.03);
  }
  const p = song(), last = putBlocks(setTempo(p, 120), voice(p).id, [clip(p).id], READY_BLOCKS.find((x) => x.name === 'Echo on the last beat')!); assert.ok(typeof last !== 'string'); near(at(last.project, S * 5.7, voice(p).id, last.target), 1); near(at(last.project, S * 5.2, voice(p).id, last.target), 0);
});
test('lines become blocks and blocks a line, and the moves of before come as blocks', () => {
  const p = setPoints(song(), voice(song()).id, 'pan', []), id = voice(p).id, q = setPoints(p, id, 'pan', [pt(0, -1), pt(S * 20, 1)]), b = toBlocks(q, id, 'pan'); assert.equal(voice(b).automation.length, 0); assert.equal(voice(b).blocks!.length, 1); for (const s of [5, 9, 13]) near(at(b, S * s), at(q, S * s)); again(b);
  const l = toTrackLine(b, id, 'pan'); assert.equal(voice(l).blocks, undefined); for (const s of [5, 9, 13]) near(at(l, S * s), at(q, S * s), 0.02); again(l);
  const fade = MOVES.find((m) => m.name === 'Fade in')!, r = putMove({ p, t: voice(p), at: 0, voice: { lines: [] } }, fade); assert.ok(typeof r !== 'string'); assert.equal(voice(r).automation.length, 0); assert.equal(voice(r).blocks!.length, 1); again(r);
  const old = setPoints(p, id, 'gainDb', [pt(0, -3)]), stay = putMove({ p: old, t: voice(old), at: 0, voice: { lines: [] } }, fade); assert.ok(typeof stay !== 'string' && voice(stay).automation.length === 1 && !voice(stay).blocks);
  assert.equal(clipFor(voice(p), '', S * 5), clip(p).id); assert.equal(clipFor(voice(p), '', 0), clip(p).id); assert.equal(clipFor(voice(p), '', S * 50), clip(p).id);
});
test('a block is turned over, played backwards, made stronger, opened as points and sent on', () => {
  const { p, id } = ramp(); near(at(turnBlock(p, id, 'flip'), S * 5), 0.8); near(at(turnBlock(p, id, 'back'), S * 5), 0.8); near(at(turnBlock(p, id, 'calmer'), S * 5), -0.64); near(at(turnBlock(turnBlock(p, id, 'calmer'), id, 'stronger'), S * 5), -0.8);
  const am = (frame: number, value: number, curve: AutomationPoint['curve'], amount: number): AutomationPoint => ({ ...pt(frame, value, curve), amount }), bend = putInBlock(p, id, [am(S * 4, -1, 'bend', 0.6), pt(S * 8, 1, 'hold'), am(S * 10, 0, 'wave', 3), pt(S * 14, 0.5)]), back = turnBlock(bend, id, 'back'); for (const s of [5, 6.5, 7.5, 9, 10.7, 13]) near(at(back, S * (18 - s)), at(bend, S * s), 0.06); again(back);
  const short = putInBlock(p, id, [pt(S * 6, -1), pt(S * 8, 1)]); near(at(turnBlock(short, id, 'fill'), S * 9), 0);
  let v = putBlocks(song(), voice(song()).id, [], READY_BLOCKS[0]); assert.equal(typeof v, 'string'); const s = song(); v = putBlocks(s, voice(s).id, [clip(s).id], READY_BLOCKS[0]); assert.ok(typeof v !== 'string'); const m = v.ids[0], q = v.project;
  const pts = toPoints(q, m); assert.ok(!findBlock(pts, m)!.block.move && findBlock(pts, m)!.block.points.length > 4); for (const x of [4.5, 7, 11.2]) near(at(pts, S * x), at(q, S * x), 0.02); again(pts); near(at(turnBlock(q, m, 'flip'), S * 7), -at(q, S * 7), 0.02);
  const up = liftBlocks(p, voice(p).id, targetOf(p, voice(p), 'pan')!, 0, 0.1); near(at(up, S * 4 + 200), -0.9); near(voice(up).pan, 0.1); near(at(up, S * 2), 0.1); again(up);
  // To the volume of the same clip, and to the beat at the same moment.
  const same = sendBlock(p, id, voice(p).id, 'gainDb'); assert.ok(typeof same !== 'string'); assert.ok(at(same.project, S * 5, voice(p).id, 'gainDb') < -25); const beat = p.tracks.find((t) => t.role !== 'voice')!, over = sendBlock(p, id, beat.id); assert.ok(typeof over !== 'string'); for (const x of [5, 9, 13]) near(at(over.project, S * x, beat.id), at(p, S * x)); near(at(over.project, S * 2, beat.id), 0); again(over.project);
  assert.equal(typeof sendBlock(moveRegion(p, regions(p, beat)[0].id, S * 90), id, beat.id), 'string');
});
