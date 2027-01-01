// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { addFix, addImport, addTake, clipToTrack, copyTrack, linesIn, loopOf, regions, setTempo, silentPart, setTrack } from '../src/edit.ts';
import { addEffect, applyPreset, PRESETS, removeEffect, UNITS } from '../src/effects.ts';
import { createProject, newTrack, parseProject, serialiseProject, toEngineSong, type Asset, type AutomationPoint, type Project } from '../src/format.ts';
import { addPoint, engineLanes, lineFor, movePoint, setPoints, shiftLine, targetOf, targetsOf, thin, tidyLanes, tuneMoves, valueOn, writeMoves } from '../src/lanes.ts';
import { addGroup, addShared, canListen, feeding, groupsOf, setListen, setOut, setSend, settleRoutes, sharedOf, soundTracks } from '../src/routes.ts';
import { addPart, freeFrom, loopPart, movePart, partEnd, partName, partsOf, removePart, setPart } from '../src/sections.ts';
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
