// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { addFix, addImport, addTake, clipToTrack, copyTrack, linesIn, loopOf, regions, setTempo, silentPart, setTrack } from '../src/edit.ts';
import { addEffect, applyPreset, PRESETS, removeEffect, UNITS } from '../src/effects.ts';
import { createProject, engineRoute, newTrack, parseProject, serialiseProject, toEngineSong, type Asset, type AutomationPoint, type Project } from '../src/format.ts';
import { addPoint, engineLanes, lineFor, movePoint, setPoints, shiftLine, targetOf, targetsOf, thin, tidyLanes, tuneMoves, valueOn, writeMoves } from '../src/lanes.ts';
import { addGroup, addShared, aloneWay, canListen, feeding, groupsOf, setBefore, setListen, setOut, setSend, settleRoutes, SETUPS, sharedOf, soundTracks, switchWay } from '../src/routes.ts';
import { addPart, freeFrom, loopPart, movePart, partEnd, partName, partsOf, removePart, setPart } from '../src/sections.ts';
import { masterChain, setFinish, unfinished } from '../src/master.ts';
import * as L from '../src/lanes.ts';
import { changeTune } from '../src/tune.ts';

const asset = (id: string, frames: number): Asset => ({ id, file: `audio/${id}.wav`, kind: 'import', name: id, channels: 1, frames, sampleRate: 48000 });
const song = (): Project => addTake(addImport(createProject('S'), asset('beat', 48000 * 60)), { ...asset('take', 48000 * 10), kind: 'recording' }, 48000 * 4, 0);
const voice = (p: Project) => p.tracks.find((t) => t.role === 'voice')!;
const pt = (frame: number, value: number, curve: AutomationPoint['curve'] = 'linear'): AutomationPoint => ({ frame, value, curve });
const again = (p: Project) => { assert.deepEqual({ ...parseProject(serialiseProject(p)).project, modifiedAt: '' }, { ...JSON.parse(JSON.stringify(p)), modifiedAt: '' }); };

test('every knob of a track can have a line, and says its value on both ways', () => {
  for (const some of [UNITS.slice(0, 10), UNITS.slice(10, 20), UNITS.slice(20, 30), UNITS.slice(30)]) {
    let p = song(); const id = voice(p).id;
    for (const u of some) p = addEffect(p, id, u)!.project;
    p = changeTune(p, id, { style: 'duet' });
    const all = targetsOf(p, voice(p)); assert.equal(new Set(all.map((x) => x.id)).size, all.length);
    assert.equal(all.length, 2 + 6 + some.reduce((n, u) => n + u.knobs.length + 1 + (u.ways ? 1 : 0), 0));
    for (const g of all) for (const x of [0, 0.25, 0.5, 1]) if (!g.step) assert.ok(Math.abs(g.place(g.value(x)) - x) < 0.01, `${g.id} ${x}`);
  }
});
test('points are added, moved between their neighbours and read back', () => {
  const a = addPoint([], 48000, -6), b = addPoint(a.points, 0, 0), c = addPoint(b.points, 96000, -12);
  assert.deepEqual([a.at, b.at, c.at], [0, 0, 2]); assert.equal(valueOn(c.points, 24000), -3); assert.equal(valueOn(c.points, 72000), -9); assert.equal(valueOn(c.points, 5e6), -12); assert.equal(valueOn(c.points, -5), 0);
  const m = movePoint(c.points, 1, 5e6, -3); assert.equal(m[1].frame, 96000 - 240); assert.equal(movePoint(c.points, 0, -100, 1)[0].frame, 0);
  assert.equal(valueOn([pt(0, 1, 'hold'), pt(100, 0, 'hold')], 99), 1);
});
test('a turned knob takes its line along, inside its limits', () => {
  const p = song(), g = targetOf(p, voice(p), 'gainDb')!, l = [pt(0, -10), pt(100, 0)], up = shiftLine(l, g, -10, -4);
  assert.ok(Math.abs(up[0].value + 4) < 0.11 && Math.abs(up[1].value - 6) < 0.11); assert.equal(shiftLine(l, g, -10, 60)[1].value, 12);
});
test('moves while the song plays become a line with few points, and the old line goes on behind them', () => {
  const p = song(), g = targetOf(p, voice(p), 'gainDb')!, moves = Array.from({ length: 200 }, (_, i) => ({ frame: 48000 + i * 960, value: i < 100 ? -i / 10 : -10 }));
  const fresh = writeMoves([], moves, g); assert.ok(fresh.length < 9, `${fresh.length}`); assert.equal(valueOn(fresh, 0), 0); assert.equal(valueOn(fresh, 9e6), -10); assert.ok(Math.abs(valueOn(fresh, 48000 + 50 * 960) + 5) < 0.3);
  const over = writeMoves([pt(0, -20), pt(960000, -20)], moves, g); assert.equal(over[over.length - 1].frame, 960000); assert.equal(Math.round(valueOn(over, 40000)), -20); assert.equal(Math.round(valueOn(over, 300000)), -20); assert.ok(Math.abs(valueOn(over, 200000) + 10) < 0.3);
  over.forEach((q, i) => assert.ok(!i || q.frame > over[i - 1].frame)); assert.deepEqual(writeMoves(fresh, [], g), fresh);
  const step = targetOf(addEffect(p, voice(p).id, UNITS[0])!.project, voice(addEffect(p, voice(p).id, UNITS[0])!.project), 'nothing'); assert.equal(step, undefined); assert.equal(thin([pt(0, 0), pt(5, 0), pt(9, 0)], g).length, 2);
});
test('the engine gets every line by the place of its effect, bent knobs in small pieces', () => {
  let p = song(); const id = voice(p).id; p = addEffect(p, id, UNITS.find((u) => u.id === 'space')!)!.project; const e = voice(p).effects[0].id; p = addEffect(p, id, UNITS.find((u) => u.id === 'eq')!)!.project; const q = voice(p).effects[1].id;
  p = setPoints(p, id, 'gainDb', [pt(0, 0), pt(48000, -60)]); p = setPoints(p, id, `effects/${q}/lowCutHz`, [pt(0, 20), pt(48000, 400)]); p = setPoints(p, id, `effects/${e}/on`, [pt(0, 0, 'hold'), pt(9, 1, 'hold')]); p = setPoints(p, id, 'pan', []);
  const out = engineLanes(p, voice(p)); assert.deepEqual(out.map((l) => l.target), ['gain', 'fx:1:lowCutHz', 'fx:0:on']); assert.equal(out[2].points, '0,0,1;9,1,1;');
  const half = out[1].points.split(';').find((x) => x.startsWith('24000,'))!; assert.ok(Math.abs(Number(half.split(',')[1]) - Math.sqrt(20 * 400)) < 0.5, half); again(p); assert.deepEqual(toEngineSong(p, (a) => a.file).skipped, []);
  // An effect that goes takes its lines with it, also when a preset replaces it. A copy has lines of its own.
  assert.equal(tidyLanes(removeEffect(p, id, q)).tracks.find((t) => t.id === id)!.automation.length, 2); assert.equal(settleRoutes(applyPreset(p, id, PRESETS[2])).tracks.find((t) => t.id === id)!.automation.length <= 2, true); assert.equal(tidyLanes(p), p);
  const copy = copyTrack(p, id), twin = copy.tracks[copy.tracks.findIndex((t) => t.id === id) + 1]; assert.equal(twin.automation.length, 3); assert.equal(tidyLanes(copy), copy); assert.equal(engineLanes(copy, twin).length, 3); assert.notEqual(twin.effects[0].id, e);
});
test('a line on the autotune knob reaches the engine in the frames of the recording', () => {
  let p = song(); const id = voice(p).id; p = changeTune(p, id, { style: 'classic', level: 1 }); const c = voice(p).clips[0] as never as { startFrame: number; sourceStartFrame: number; lengthFrames: number }; assert.equal(tuneMoves(voice(p), c), '');
  p = setPoints(p, id, 'tune/level', [pt(48000 * 6, 0, 'hold'), pt(48000 * 8, 1, 'hold')]); const rows = tuneMoves(voice(p), c).slice(1).split(';').filter(Boolean).map((r) => r.split(',').map(Number));
  assert.deepEqual(rows.map((r) => r[0]), [0, 96000, 192000, 192000, 480000]); assert.deepEqual(rows.map((r) => r[2]), [0, 0, 0, 1, 1]); assert.ok(rows[2][1] > 200 && rows[3][1] === 0); assert.ok(toEngineSong(p, (a) => a.file).song.tracks[1].clips[0].edits.startsWith('|0,'));
  p = setPoints(changeTune(p, id, { style: 'duet' }), id, 'tune/voicesDb', [pt(0, 0), pt(48000 * 20, -20)]); assert.ok(tuneMoves(voice(p), c).includes(',')); const last = tuneMoves(voice(p), c).split(';').filter(Boolean).pop()!.split(',').map(Number); assert.ok(last[7] < 0.21 && last[7] > 0.19, String(last[7]));
});
test('groups and shared effects stand behind the tracks, and their ways end with them', () => {
  let p = song(); const id = voice(p).id, g = addGroup(p, id)!; p = g.project; const r = addShared(p, 'space', id)!; p = r.project; p = { ...p, tracks: [...p.tracks, newTrack('New')] }; assert.equal(settleRoutes(p).tracks.map((t) => t.type).join(), 'audio,audio,audio,group,shared'); p = settleRoutes(p); assert.equal(settleRoutes(p), p);
  const e = toEngineSong(p, (a) => a.file).song; assert.deepEqual(e.tracks.map((t) => [t.kind, t.out, t.sends.map((s) => s.to)]), [['audio', -1, []], ['audio', 3, [4]], ['audio', -1, []], ['group', -1, []], ['shared', -1, []]]); assert.equal(soundTracks(p).length, 3); assert.equal(feeding(p, g.id).length, 1); again(p);
  p = setPoints(p, id, `sends/${r.id}`, [pt(0, 0)]); assert.equal(engineLanes(p, voice(p))[0].target, 'send:0'); assert.equal(setSend(p, id, r.id, null).tracks.find((t) => t.id === id)!.automation.length, 0);
  const without = settleRoutes({ ...p, tracks: p.tracks.filter((t) => t.id !== g.id && t.id !== r.id) }), v = voice(without); assert.equal(v.out, undefined); assert.equal(v.sends, undefined); assert.equal(v.automation.length, 0); assert.equal(setOut(p, id, '').tracks.find((t) => t.id === id)!.out, undefined);
  for (let i = 0; i < 20; i++) { p = addGroup(p)?.project ?? p; p = addShared(p, 'echo')?.project ?? p; } assert.equal(groupsOf(p).length, 8); assert.equal(sharedOf(p).length, 4); assert.equal(new Set(p.tracks.map((t) => t.name)).size, p.tracks.length);
});
test('a compressor can listen to another track, and forgets it when that one is gone', () => {
  let p = song(); const id = p.tracks[0].id, kick = newTrack('Kick'); p = addEffect({ ...p, tracks: [...p.tracks, kick] }, id, UNITS.find((u) => u.id === 'comp')!)!.project; p = setListen(p, id, p.tracks[0].effects[0].id, kick.id);
  assert.equal(toEngineSong(p, (a) => a.file).song.tracks[0].effects[0].key, 2); assert.equal(settleRoutes(p), p); again(p); assert.ok(canListen('million.gate') && !canListen('million.eq')); assert.equal(settleRoutes({ ...p, tracks: p.tracks.slice(0, 2) }).tracks[0].effects[0].key, undefined);
});
test('song parts: a new one begins at the line and is one bar long, they move and stretch like clips, and keep their bars with the tempo', () => {
  let p = song(); const bar = 96000, at = (q: typeof p) => partsOf(q).map((x) => [x.name, x.startFrame / bar, x.lengthFrames / bar]); p = addPart(p, bar, partName(p, 'Intro')).project;
  assert.deepEqual(at(p), [['Intro', 1, 1]]); p = setPart(p, partsOf(p)[0].id, bar, 9 * bar);
  for (const [i, n] of ['Verse', 'Chorus', 'Verse'].entries()) { const r = addPart(p, (9 + i * 8) * bar, partName(p, n)); assert.equal(partsOf(r.project).find((x) => x.id === r.id)!.lengthFrames, bar); p = setPart(r.project, r.id, (9 + i * 8) * bar, (17 + i * 8) * bar); }
  // The line may be anywhere, also inside another part or between two lines.
  const odd = addPart(p, 12345, 'Break'); assert.deepEqual([partsOf(odd.project)[0].name, partsOf(odd.project)[0].startFrame, partsOf(odd.project)[0].lengthFrames], ['Break', 12345, bar]);
  assert.deepEqual(at(p), [['Intro', 1, 8], ['Verse', 9, 8], ['Chorus', 17, 8], ['Verse 2', 25, 8]]); again(p);
  assert.equal(freeFrom(p, bar), 33 * bar); assert.equal(freeFrom(p, 2 * bar), 2 * bar); assert.equal(freeFrom(p, 0), 0);
  const [intro, verse, chorus] = partsOf(p);
  assert.equal(partEnd(verse), 17 * bar); assert.deepEqual(loopOf(loopPart(p, verse)), { on: true, start: 9 * bar, end: 17 * bar }); assert.deepEqual(at(setTempo(p, 60))[1], ['Verse', 18, 16]);
  // An end is pulled, and room stays behind. What is under a part makes room, on both sides if it has to.
  assert.deepEqual(at(setPart(p, verse.id, verse.startFrame, 13 * bar))[1], ['Verse', 9, 4]);
  assert.deepEqual(at(movePart(p, intro.id, 11 * bar)), [['Verse', 9, 2], ['Intro', 11, 8], ['Chorus', 19, 6], ['Verse 2', 25, 8]]);
  const short = setPart(p, intro.id, bar, 3 * bar), inside = movePart(short, intro.id, 19 * bar); assert.deepEqual(at(inside).slice(1, 4), [['Chorus', 17, 2], ['Intro', 19, 2], ['Chorus', 21, 4]]); again(inside);
  assert.equal(partsOf(setPart(p, chorus.id, 0, 99 * bar)).length, 1); assert.equal(partsOf(setPart(p, chorus.id, 17 * bar, 0)).find((x) => x.id === chorus.id)!.lengthFrames, bar / 4);
  for (const x of partsOf(p)) p = removePart(p, x.id); assert.equal(p.parts, undefined);
});
test('a song of 0.12 gives its parts an end', () => {
  const old = JSON.parse(serialiseProject(song())); old.formatVersion = '0.12.0'; old.parts = [{ id: 'a', name: 'Intro', startFrame: 0 }, { id: 'b', name: 'Verse', startFrame: 384000 }];
  const now = parseProject(JSON.stringify(old)).project; assert.deepEqual(partsOf(now).map((x) => x.lengthFrames), [384000, 48000 * 60 - 384000]);
});
test('lines of a voice are found between its pauses', () => {
  const shape = [...Array(20).fill(0), ...Array(60).fill(120), ...Array(6).fill(2), ...Array(40).fill(90), ...Array(40).fill(1), ...Array(50).fill(140), ...Array(2).fill(0)], l = linesIn(shape, 960); assert.equal(l.length, 2);
  assert.ok(Math.abs(l[0].from - 20 * 960) < 7000 && Math.abs(l[0].to - 126 * 960) < 7000); assert.ok(l[1].to <= shape.length * 960); assert.deepEqual(linesIn([], 960), []); assert.deepEqual(linesIn(Array(50).fill(0), 960), []);
});
test('a line sung again lies only where it was marked, and the old one is silent there meanwhile', () => {
  const p = song(), v = voice(p), part = { start: 48000 * 6, end: 48000 * 8 }, quiet = voice(silentPart(p, v.id, part.start, part.end)); assert.deepEqual(quiet.clips.map((c) => c.type === 'audio' && [c.startFrame, c.lengthFrames, c.sourceStartFrame]), [[192000, 96000, 0], [384000, 288000, 192000]]);
  const q = addFix(p, { ...asset('new', 48000 * 5), kind: 'recording' }, 48000 * 4, part, 100, v.id), r = regions(q, voice(q)); assert.equal(r.length, 1); assert.equal(r[0].takes, 2); assert.equal(r[0].start, 192000);
  const mine = r[0].clips.filter((c) => c.asset === 'new'); assert.equal(mine.length, 1); assert.ok(Math.abs(mine[0].startFrame - part.start) <= 240 && Math.abs(mine[0].startFrame + mine[0].lengthFrames - part.end) <= 240); assert.equal(mine[0].sourceStartFrame - mine[0].startFrame, 4800 - 48000 * 4); again(q);
  // Stopped before the line came: nothing changes but the list of recordings.
  assert.equal(regions(addFix(p, { ...asset('short', 48000), kind: 'recording' }, 48000 * 4, part, 0, v.id), v).length, 1); assert.equal(clipToTrack(q, r[0].id)!.track, v.id); assert.equal(setTrack(q, v.id, { name: 'x' }).tracks.length, 2);
});

test('the value of a point can be typed the way it is shown, and stays inside its limits', () => {
  const p = song(), t = voice(p), pan = targetOf(p, t, 'pan')!, gain = targetOf(p, t, 'gainDb')!;
  assert.equal(pan.text(-0.3), '-30'); assert.equal(pan.read(-30), -0.3); assert.equal(pan.read(500), 1);
  assert.equal(gain.text(-6), '-6'); assert.equal(gain.read(-6.5), -6.5); assert.ok(gain.read(99) <= 12);
  for (const g of targetsOf(p, t).filter((x) => !x.step)) { const v = g.value(0.7); assert.ok(Math.abs(g.place(g.read(Number(g.text(v)))) - g.place(v)) < 0.03, g.id); }
});
test('a line is pasted into another knob by its height', () => {
  const p = song(), t = voice(p), pan = targetOf(p, t, 'pan')!, gain = targetOf(p, t, 'gainDb')!, line = [pt(0, -1), pt(48000, 1)];
  const there = lineFor(line, pan, gain);
  assert.deepEqual(there.map((q) => q.frame), [0, 48000]); assert.ok(Math.abs(gain.place(there[1].value) - 1) < 0.01 && gain.place(there[0].value) < 0.01);
});
test('making a line thinner never takes a point that has a shape of its own', () => {
  const p = song(), t = voice(p), pan = targetOf(p, t, 'pan')!, flat = Array.from({ length: 9 }, (_, i) => pt(i * 4800, i / 10));
  assert.equal(thin(flat, pan).length, 2);
  const bent = flat.map((q, i) => (i === 4 ? { ...q, curve: 'bend' as const, amount: 0.6 } : q));
  assert.ok(thin(bent, pan).some((q) => q.frame === 4 * 4800 && q.curve === 'bend'));
});

// ---- Build 10: drawing, pieces, shaping, and the whole song ----
const vol = (): { p: Project; g: L.Target } => { const p = { ...createProject('x'), tracks: [newTrack('Lead', 'audio')] }; return { p, g: L.targetOf(p, p.tracks[0], 'gainDb')! }; };
test('a drawn line takes the place of what lay there, and nothing beside it changes', () => {
  const { g } = vol(), old = [pt(0, 0), pt(48000, -6), pt(96000, -6), pt(144000, 0)];
  const drawn = Array.from({ length: 50 }, (_, i) => ({ frame: 60000 + i * 400, value: -6 - 6 * Math.sin((i / 49) * Math.PI) })), next = L.drawOver(old, drawn, g);
  assert.ok(next.every((q, i) => !i || q.frame > next[i - 1].frame)); assert.ok(next.length < 24, `${next.length} points`);
  for (const f of [0, 24000, 48000, 59000, 100000, 120000, 144000]) assert.ok(Math.abs(L.valueOn(next, f) - L.valueOn(old, f)) < 0.05, `${f}`);
  assert.ok(Math.abs(L.valueOn(next, 69800) + 12) < 0.4);
  const first = L.drawOver([], drawn, g); assert.equal(first[0].value, 0); assert.ok(Math.abs(first[first.length - 1].value + 6) < 0.3); // a fade drawn at the end does not jump back
  const on = L.targetOf({ ...vol().p }, { ...vol().p.tracks[0], effects: [{ id: 'e', type: 'million.eq', version: 1, enabled: true, params: {} }] }, 'effects/e/on')!, steps = L.drawOver([], [{ frame: 0, value: 1 }, { frame: 1000, value: 1 }, { frame: 2000, value: 0 }], on);
  assert.deepEqual(steps.map((q) => [q.frame, q.value, q.curve]), [[0, 1, 'hold'], [2000, 0, 'hold']]);
});
test('a piece of a line is copied, laid down, repeated to the end, moved and deleted', () => {
  const { g } = vol(), old = [pt(0, 0), pt(48000, -12), pt(96000, 0)], s = { from: 24000, to: 72000 }, x = L.takeSpan(old, s, g);
  assert.equal(x.long, 48000); assert.deepEqual(x.points.map((q) => q.frame), [0, 24000, 48000]);
  const laid = L.laySpan(old, x, 200000, g); assert.equal(L.valueOn(laid, 96000), 0); assert.equal(L.valueOn(laid, 224000), -12); assert.equal(L.valueOn(laid, 300000), 0);
  const many = L.repeatSpan(old, s, 480000, g); for (let k = 0; k < 8; k++) assert.ok(Math.abs(L.valueOn(many, 48000 + k * 48000) + 12) < 0.01, `round ${k}`);
  assert.ok(many.every((q, i) => !i || q.frame > many[i - 1].frame));
  const moved = L.moveSpan(old, { from: 40000, to: 50000 }, 12000, 0, g); assert.deepEqual(moved.map((q) => q.frame), [0, 60000, 96000]);
  assert.deepEqual(L.clearSpan(old, { from: 40000, to: 50000 }).length, 2);
  // A bend that is cut through keeps its shape in the copy.
  const bent = [{ ...pt(0, 0, 'bend'), amount: 0.6 }, pt(96000, -20)], half = L.takeSpan(bent, { from: 48000, to: 96000 }, g); assert.ok(Math.abs(L.valueOn(half.points, 24000) - L.drawnOn(bent, 72000, g)) < 0.3);
});
test('a line is pulled higher, lower, stronger and weaker', () => {
  const { g } = vol(), old = [pt(0, -6), pt(48000, -12), pt(96000, -6)], up = L.shapeSpan(old, null, 0.1, 1, g), flat = L.shapeSpan(old, null, 0, 0, g), strong = L.shapeSpan(old, null, 0, 2, g);
  assert.ok(up.every((q, i) => q.value > old[i].value)); assert.ok(Math.abs(flat[0].value - flat[1].value) < 0.11); assert.ok(strong[0].value > -6 && strong[1].value < -12);
  const part = L.shapeSpan(old, { from: 24000, to: 72000 }, 0.1, 1, g); assert.ok(Math.abs(L.valueOn(part, 12000) - L.valueOn(old, 12000)) < 0.02); assert.ok(L.valueOn(part, 48000) > -12);
  assert.equal(L.shapeSpan(old, null, 0, 1, g)[1].value, -12);
});
test('the whole song has lines for its volume and its mastering, and they go along when parts change places', () => {
  let p = setFinish({ ...vol().p, tracks: [newTrack('Lead', 'audio')] }, { on: true, lufs: -20 });
  assert.deepEqual(L.targetsOf(p, L.wholeOf(p)).map((g) => g.id), ['gainDb', 'finish/amount', 'finish/on']);
  p = L.setPoints(p, L.WHOLE, 'gainDb', [pt(0, 0), pt(48000, -12)]); p = L.setPoints(p, L.WHOLE, 'finish/amount', [pt(0, 0), pt(48000, 1)]); p = L.setPoints(p, L.WHOLE, 'finish/on', [pt(0, 1, 'hold')]);
  const lanes = L.engineLanes(p, L.wholeOf(p)); assert.deepEqual(lanes.map((l) => l.target), ['gain', 'fx:2:gainDb', 'fx:0:on', 'fx:1:on', 'fx:2:on']);
  const ends = lanes[1].points.split(';').filter(Boolean).map((x) => x.split(',').map(Number)), db = (amount: number) => masterChain({ ...p.master.finish!, amount })[2].params.gainDb; assert.ok(Math.abs(ends[0][1] - db(0)) < 1e-3); assert.ok(Math.abs(ends[ends.length - 1][1] - db(1)) < 1e-3); assert.ok(ends.length > 6);
  assert.equal(toEngineSong(p, () => '').song.masterLanes.length, 5); assert.equal(unfinished(p).master.automation.length, 1);
  assert.deepEqual(parseProject(serialiseProject(p)).project.master.automation, p.master.automation);
});
test('a knob that stays where it was left holds until the song stops, and then the old line comes back', () => {
  const { g } = vol(), old = [pt(0, 0), pt(480000, 0)], moves = [{ frame: 48000, value: 0 }, { frame: 96000, value: -12 }];
  const held = L.writeMoves(old, moves, g, Infinity); assert.equal(L.valueOn(held, 400000), -12); assert.ok(held.every((q) => Number.isFinite(q.frame)));
  const back = L.giveBack(held, old, 200000, g); assert.equal(L.valueOn(back, 199999), -12); assert.equal(L.valueOn(back, 204800), 0); assert.equal(L.valueOn(back, 300000), 0);
});

// ---- Build 10: ways that are off, ignore the volume, are heard alone, and ready set-ups ----
test('a way can be turned off and on, ignore the volume, and is kept in the file', () => {
  let p: Project = { ...createProject('x'), tracks: [newTrack('Lead', 'audio', 'voice'), newTrack('Beat', 'audio', 'beat')] }; const id = p.tracks[0].id;
  const g = addGroup(p, id)!; p = g.project; const s = addShared(p, 'space', id)!; p = s.project;
  p = setBefore(switchWay(p, id, '', true), id, s.id, true); let r = engineRoute(p, p.tracks[0]); assert.equal(r.out, -2); assert.equal(r.sends[0].before, true); again(p);
  p = switchWay(switchWay(p, id, '', false), id, s.id, true); r = engineRoute(p, p.tracks[0]); assert.equal(r.out, 2); assert.equal(r.sends[0].gain, 0); assert.equal(p.tracks[0].out, g.id);
  assert.equal(switchWay(switchWay(p, id, '', true), id, s.id, false).tracks[0].outOff, true); assert.equal(setOut(switchWay(p, id, '', true), id, '').tracks[0].outOff, undefined);
  // Alone: the share plays only what this track gives it.
  const a = aloneWay(switchWay(p, id, s.id, false), id, s.id); assert.deepEqual(a.map((x) => x.solo), [false, false, false, true]); assert.equal(a[0].out, -2); assert.ok(a[0].sends[0].gain > 0); assert.equal(a[3].out, -1);
  const b = aloneWay(p, id, ''); assert.deepEqual(b.map((x) => x.solo), [true, false, false, false]); assert.equal(b[0].out, 2);
  const q = setSend(p, g.id, s.id, -12), c = aloneWay(q, g.id, s.id); assert.equal(c[0].solo, true); assert.equal(c[0].out, 2); assert.equal(c[2].out, -2); assert.equal(c[0].sends[0].gain, 0);
});
test('every ready set-up fits a song with a beat and voices, can be saved, and says why when it does not fit', () => {
  const clip = (p: Project, name: string, role: 'voice' | 'beat' | 'other', k: number): Project => { const a = { ...asset(`a${k}`, 48000 * 10), kind: role === 'voice' ? 'recording' as const : 'import' as const }, t = { ...newTrack(name, 'audio', role), clips: [{ id: `c${k}`, type: 'audio' as const, asset: a.id, startFrame: 0, sourceStartFrame: 0, lengthFrames: 480000 - k, gainDb: 0, fadeInFrames: 0, fadeOutFrames: 0 }] }; return { ...p, assets: [...p.assets, a], tracks: [...p.tracks, t] }; };
  let full = createProject('x'); full = { ...full, tracks: [] }; (['Lead voice', 'Double', 'Harmony'] as const).forEach((n, i) => { full = clip(full, n, 'voice', i); }); full = clip(clip(full, 'Kick', 'other', 5), '808 Bass', 'other', 6);
  for (const x of SETUPS) { const q = x.make(full); assert.equal(typeof q, 'object', `${x.name}: ${q}`); again(settleRoutes(q as Project)); assert.notDeepEqual((q as Project).tracks, full.tracks); assert.equal(typeof x.make(createProject('e')), 'string'); // and twice is no more than once
    const t = x.make(q as Project) as Project; assert.equal(t.tracks.length, (q as Project).tracks.length, x.name); assert.deepEqual(t.tracks.map((o) => o.effects.length), (q as Project).tracks.map((o) => o.effects.length)); }
  const bass = (SETUPS.find((x) => x.id === 'kickbass')!.make(full) as Project).tracks[4]; assert.equal(bass.effects[0].key, full.tracks[3].id);
});
