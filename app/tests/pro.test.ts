// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { alignedTo, alignTracks, leadOf, SHARES, unalign, voices } from '../src/align.ts';
import { arrange, moveStretch, removeStretch, repeatStretch, stretches } from '../src/arrange.ts';
import { CURVES, curveKey, setCurve, shapeAt, spread } from '../src/curves.ts';
import { addImport, addTake, regions, setTrack, songLength, unusedSounds } from '../src/edit.ts';
import { addEffect, UNITS } from '../src/effects.ts';
import { createProject, parseProject, serialiseProject, toEngineSong, type Asset, type AudioClip, type AutomationPoint, type Project } from '../src/format.ts';
import { drawnOn, engineLanes, setPoints, targetOf, tuneMoves, valueOn } from '../src/lanes.ts';
import { addPart, partsOf, setPart } from '../src/sections.ts';
import { isMix, keepMix, recallMix, removeMix, renameMix, snapshotsOf, updateMix } from '../src/snapshots.ts';
import { addTime, copyTime, engineTimes, removeTime, setKind, setTime, tidyTimes, TIME_KINDS, timeEnd, timesOf } from '../src/timefx.ts';
import { changeTune } from '../src/tune.ts';

const S = 48000, asset = (id: string, frames: number, kind: Asset['kind'] = 'import'): Asset => ({ id, file: `audio/${id}.wav`, kind, name: id, channels: 1, frames, sampleRate: S });
const song = (): Project => addTake(addImport(createProject('S'), asset('beat', S * 60)), asset('lead', S * 20, 'recording'), S * 4, 0);
const voice = (p: Project) => p.tracks.find((t) => t.role === 'voice')!;
const again = (p: Project) => { assert.deepEqual({ ...parseProject(serialiseProject(p)).project, modifiedAt: '' }, { ...JSON.parse(JSON.stringify(p)), modifiedAt: '' }); };
const pt = (frame: number, value: number, curve: AutomationPoint['curve'] = 'linear', amount?: number): AutomationPoint => ({ frame, value, curve, ...(amount === undefined ? {} : { amount }) });
/** What is heard at a place: which sound, and where in it. */
const heard = (p: Project, track: number, frame: number): string => { const c = p.tracks[track].clips.find((x): x is AudioClip => x.type === 'audio' && x.startFrame <= frame && x.startFrame + x.lengthFrames > frame); return c ? `${c.asset}@${c.sourceStartFrame + frame - c.startFrame}` : ''; };
/** A second voice beside the lead, sung a little late, and a third one. */
const choir = (): Project => {
  let p = song();
  for (const [id, at] of [['dub', S * 4 + 3000], ['high', S * 5]] as const) { p = { ...p, tracks: [...p.tracks, { ...voice(p), id: `t-${id}`, name: id, clips: [], takeGroups: [], effects: [], automation: [] }] }; p = addTake(p, asset(id, S * 12, 'recording'), at, 0, `t-${id}`); }
  return p;
};

test('every shape of a line starts at one point and ends at the next', () => {
  for (const c of CURVES) for (const amount of [c.amount, c.ask === 'bend' ? 1 : 7]) {
    const q = { curve: c.id, amount }; assert.equal(shapeAt(q, 0), 0); assert.equal(shapeAt(q, 1), 1);
    for (let x = 0; x <= 1; x += 0.01) assert.ok(shapeAt(q, x) >= 0 && shapeAt(q, x) <= 1, c.key);
  }
  assert.ok(shapeAt({ curve: 'bend', amount: 0.6 }, 0.5) < 0.2); assert.ok(shapeAt({ curve: 'bend', amount: -0.6 }, 0.5) > 0.75); assert.equal(shapeAt({ curve: 'bend', amount: 0 }, 0.3), 0.3);
  assert.deepEqual(CURVES.map((c) => curveKey({ curve: c.id, amount: c.amount })), CURVES.map((c) => c.key));
});
test('shapes become small straight pieces and steps for the engine, close to what is drawn', () => {
  const p = song(), id = voice(p).id, g = targetOf(p, voice(p), 'gainDb')!;
  for (const c of CURVES) {
    const points = [pt(0, -30), pt(S, -40, c.id, c.amount), pt(S * 3, 0), pt(S * 4, -10)], all = spread(points, g);
    all.forEach((q, i) => { assert.ok(['linear', 'hold'].includes(q.curve)); assert.ok(!i || q.frame > all[i - 1].frame); });
    for (const q of points) assert.ok(all.some((x) => x.frame === q.frame && x.value === q.value), c.key);
    if (!['stairs', 'pulse', 'hold'].includes(c.id)) for (let x = 0.03; x < 1; x += 0.05) assert.ok(Math.abs(g.place(drawnOn(points, S + x * S * 2, g)) - (g.place(-40) + (g.place(0) - g.place(-40)) * shapeAt(points[1], x))) < 0.02, `${c.key} ${x}`);
    const q = setPoints(p, id, 'gainDb', points), rows = engineLanes(q, voice(q))[0].points.split(';').filter(Boolean).map((r) => r.split(',').map(Number));
    rows.forEach((r, i) => assert.ok(!i || r[0] > rows[i - 1][0])); again(q);
  }
  const stairs = spread([pt(0, 0, 'stairs', 3), pt(4000, 1)]); assert.deepEqual(stairs.map((q) => [q.frame, q.value, q.curve]), [[0, 0, 'hold'], [1000, 0.25, 'hold'], [2000, 0.5, 'hold'], [3000, 0.75, 'hold'], [4000, 1, 'linear']]);
  const pulse = spread([pt(0, 0, 'pulse', 2), pt(4000, 1)]); assert.deepEqual(pulse.map((q) => q.value), [0, 1, 0, 1, 1]);
  const same = [pt(0, 0), pt(9, 1, 'hold')]; assert.equal(spread(same), same);
  assert.deepEqual(setCurve([pt(0, 0, 'wave', 4), pt(9, 1)], 0, 'linear')[0], { frame: 0, value: 0, curve: 'linear' });
  let q = changeTune(p, id, { style: 'classic' }); q = setPoints(q, id, 'tune/level', [pt(S * 5, 0, 'smooth'), pt(S * 7, 1)]); assert.ok(tuneMoves(voice(q), voice(q).clips[0] as AudioClip).split(';').length > 12);
});
test('plays with time lie on the song like clips, for one track or for all', () => {
  let p = song(); const id = voice(p).id;
  for (const k of TIME_KINDS) { const r = addTime(p, S * 10, id, k.id); assert.equal(timesOf(r.project)[0].lengthFrames, Math.round(S * 2 * k.bars)); again(r.project); const row = engineTimes(r.project, voice(r.project)).split(','); assert.equal(+row[2], k.n); assert.equal(+row[3], (k.step ?? 1) * 24000); }
  const a = addTime(p, S * 10, id, 'reverse'); p = a.project; const b = addTime(p, S * 11, id, 'stop'); p = b.project;
  assert.deepEqual(timesOf(p).map((x) => [x.kind, x.startFrame / S, timeEnd(x) / S]), [['reverse', 10, 11], ['stop', 11, 12]]);
  // On another track nothing is in the way. One for the whole song is in the way of all.
  p = addTime(p, S * 10, p.tracks[0].id, 'gate').project; assert.equal(timesOf(p).length, 3); assert.equal(engineTimes(p, p.tracks[0]).split(';').length, 2); assert.equal(engineTimes(p, voice(p)).split(';').length, 3);
  const all = addTime(p, S * 10.5, '', 'half').project; assert.deepEqual(timesOf(all).map((x) => [x.kind, x.track ? 1 : 0, x.startFrame / S, timeEnd(x) / S]), [['reverse', 1, 10, 10.5], ['gate', 1, 10, 10.5], ['half', 0, 10.5, 14.5]]);
  assert.equal(engineTimes(all, { id: 'x', type: 'group' }), ''); assert.equal(engineTimes(setTime(all, 'gone', { mix: 0 }), all.tracks[0]), engineTimes(all, all.tracks[0]));
  p = setTime(p, b.id, { startFrame: -5, lengthFrames: 3, mix: 0.5 }); assert.deepEqual([timesOf(p)[0].startFrame, timesOf(p)[0].lengthFrames, timesOf(p)[0].mix], [0, 2400, 0.5]);
  p = setKind(p, b.id, 'stutter'); assert.equal(timesOf(p)[0].step, 0.5); const c = copyTime(p, b.id)!; assert.equal(timesOf(c.project).find((x) => x.id === c.id)!.startFrame, 2400);
  assert.equal(timesOf(removeTime(p, b.id)).length, 2); const less = tidyTimes({ ...p, tracks: p.tracks.slice(0, 1) }); assert.equal(timesOf(less).length, 1); again(less); assert.ok(!('timeFx' in removeTime(less, timesOf(less)[0].id)));
  assert.equal(toEngineSong(all, (x) => x.file).song.tracks[0].times.split(';').length, 3);
});
test('doubles follow the lead in new sounds, and find back to their first recording', () => {
  let p = choir(); assert.deepEqual(voices(p).map((t) => t.name).sort(), ['Vocal', 'dub', 'high'].sort()); assert.equal(leadOf(p)!.id, voice(p).id);
  const lead = voice(p).id, r = alignTracks(p, lead, ['t-dub', 't-high'], SHARES, (id) => `audio/${id}.wav`); again(r.project); assert.equal(r.jobs.length, 2);
  const j = r.jobs[0]; assert.deepEqual([j.source.id, j.start, j.from, j.length], ['dub', S * 4 + 3000, 0, S * 12]); assert.deepEqual(j.guide.map((g) => [g.asset, g.start, g.source, g.length]), [['lead', S * 4, 0, S * 20]]); assert.equal(j.asset.frames, S * 12);
  for (const i of [2, 3]) { const was = heard(p, i, S * 7).split('@'), now = heard(r.project, i, S * 7).split('@'); assert.notEqual(now[0], was[0]); assert.equal(now[1], was[1]); }
  assert.equal(alignedTo(r.project, r.project.tracks[2])!.guide, lead); assert.equal(alignedTo(p, p.tracks[2]), undefined);
  // Once more with other shares: from the first recording again, and the sound in between is not needed.
  const two = alignTracks(r.project, lead, ['t-dub'], { ...SHARES, timing: 1 }, (id) => `audio/${id}.wav`); assert.equal(two.jobs[0].source.id, 'dub'); assert.equal(unusedSounds(two.project).length, 1); assert.ok(!unusedSounds(two.project).some((a) => a.id === 'dub'));
  const back = unalign(unalign(two.project, 't-dub'), 't-high'); assert.deepEqual(back.tracks, p.tracks); assert.equal(unusedSounds(back).length, 3); again(two.project);
  // A clip that was cut takes what lies beside it along.
  p = { ...p, tracks: p.tracks.map((t) => (t.id === 't-dub' ? { ...t, clips: [{ ...(t.clips[0] as AudioClip), group: undefined, id: 'cut', startFrame: S * 8, sourceStartFrame: S * 4, lengthFrames: S * 2 }] as AudioClip[], takeGroups: [] } : t)) };
  const cut = alignTracks(p, lead, ['t-dub'], SHARES, (id) => `audio/${id}.wav`); assert.equal(cut.jobs[0].asset.frames, S * 4); assert.equal(cut.jobs[0].asset.aligned!.from, S * 3); assert.equal(heard(cut.project, 2, S * 9).split('@')[1], String(S * 2));
  assert.deepEqual(alignTracks(p, 'nobody', ['t-dub'], SHARES, String).jobs, []); assert.deepEqual(alignTracks(p, lead, [lead], SHARES, String).jobs, []);
  // Notes placed by hand go along.
  let n = changeTune(choir(), 't-dub', { style: 'classic' }); n = { ...n, tracks: n.tracks.map((t) => (t.id === 't-dub' ? { ...t, tune: { ...t.tune!, edits: [{ asset: 'dub', from: 100, to: 900, note: 60 }] } } : t)) }; const m = alignTracks(n, voice(n).id, ['t-dub'], SHARES, String); assert.equal(m.project.tracks[2].tune!.edits.length, 2); assert.equal(m.project.tracks[2].tune!.edits[1].asset, m.jobs[0].asset.id);
});
test('a mix is kept, brought back in part or whole, and never touches the clips', () => {
  let p = song(); const id = voice(p).id; p = addEffect(p, id, UNITS[0])!.project; p = setTrack(p, id, { gainDb: -3 }); const k = keepMix(p); p = k.project; again(p); assert.ok(isMix(p, k.id)); const loud = p;
  p = setTrack(p, id, { gainDb: 4, mute: true }); p = addEffect(p, id, UNITS[1])!.project; p = setPoints(p, id, `effects/${voice(p).effects[1].id}/on`, [pt(0, 1, 'hold')]); assert.ok(!isMix(p, k.id));
  const only = recallMix(p, k.id, ['volume']); assert.equal(voice(only).gainDb, -3); assert.equal(voice(only).mute, false); assert.equal(voice(only).effects.length, 2);
  const whole = recallMix(p, k.id); assert.equal(voice(whole).effects.length, 1); assert.equal(voice(whole).automation.length, 0); assert.ok(isMix(whole, k.id)); assert.deepEqual(voice(whole).clips, voice(loud).clips); again(whole);
  // A track that came later stays as it is, one that is gone does no harm.
  const more = addImport(p, asset('more', S * 3)); assert.deepEqual(recallMix(more, k.id).tracks.at(-1), more.tracks.at(-1)); again(recallMix({ ...p, tracks: p.tracks.slice(1) }, k.id));
  const second = keepMix(p); assert.equal(snapshotsOf(second.project)[1].name, 'Mix 2'); assert.equal(snapshotsOf(renameMix(second.project, second.id, 'Club'))[1].name, 'Club'); assert.ok(isMix(updateMix(p, k.id), k.id)); assert.ok(!('snapshots' in removeMix(p, k.id))); assert.equal(recallMix(p, 'gone'), p);
});
test('whole parts of the song change places, with clips, takes, lines and plays with time', () => {
  let p = song(); const id = voice(p).id;
  p = addPart(p, 0, 'Intro').project; p = setPart(p, partsOf(p)[0].id, 0, S * 4); for (const n of ['Verse', 'Chorus']) p = addPart(p, 0, n).project; p = setPart(p, partsOf(p)[2].id, S * 12, S * 20); p = setPart(p, partsOf(p)[1].id, S * 4, S * 12);
  p = setPoints(p, id, 'gainDb', [pt(0, -20), pt(S * 6, -6, 'smooth'), pt(S * 14, 0), pt(S * 30, -12)]); p = addTime(p, S * 13, id, 'stop').project;
  assert.deepEqual(stretches(p).map((x) => [x.name, x.from / S, x.to / S]), [['Intro', 0, 4], ['Verse', 4, 12], ['Chorus', 12, 20], ['', 20, 60]]);
  const q = moveStretch(p, 2, 1); again(q); assert.equal(songLength(q), songLength(p)); assert.deepEqual(partsOf(q).map((x) => [x.name, x.startFrame / S]), [['Intro', 0], ['Chorus', 4], ['Verse', 12]]);
  const g = targetOf(p, voice(p), 'gainDb')!, line = (x: Project) => voice(x).automation[0].points, from = (t: number) => (t < 4 ? t : t < 12 ? t + 8 : t < 20 ? t - 8 : t);
  for (let t = 0.5; t < 60; t += 0.37) { for (const i of [0, 1]) assert.equal(heard(q, i, Math.round(t * S)), heard(p, i, Math.round(from(t) * S)), `${i} ${t}`); assert.ok(Math.abs(drawnOn(line(q), Math.round(t * S), g) - drawnOn(line(p), Math.round(from(t) * S), g)) < 0.4, `line ${t}: ${drawnOn(line(q), Math.round(t * S), g)} ${drawnOn(line(p), Math.round(from(t) * S), g)}`); }
  assert.deepEqual(timesOf(q).map((x) => x.startFrame / S), [5]);
  // The same order is the same song. There and back sounds as before.
  assert.equal(arrange(p, [0, 1, 2, 3]), p); const back = moveStretch(q, 1, 2); for (let t = 0.5; t < 60; t += 1.3) assert.equal(heard(back, 1, Math.round(t * S)), heard(p, 1, Math.round(t * S)));
  const twice = repeatStretch(p, 2); again(twice); assert.equal(songLength(twice), songLength(p) + S * 8); assert.equal(heard(twice, 0, S * 21), heard(p, 0, S * 13)); assert.equal(timesOf(twice).length, 2); assert.equal(new Set(twice.tracks.flatMap((t) => regions(twice, t).map((r) => r.id))).size, twice.tracks.flatMap((t) => regions(twice, t)).length);
  const less = removeStretch(p, 0); again(less); assert.equal(songLength(less), songLength(p) - S * 4); assert.equal(heard(less, 1, S), heard(p, 1, S * 5)); assert.equal(valueOn(line(less), 0) > -20, true);
});
test('the new fields of the format may be left out, and damaged ones are refused', () => {
  const p = addTime(keepMix(choir()).project, 0, '', 'gate').project, text = (f: (x: Record<string, any>) => void) => { const x = JSON.parse(serialiseProject(p)); f(x); return JSON.stringify(x); };
  for (const f of [(x: any) => { x.timeFx[0].mix = 2; }, (x: any) => { x.timeFx[0].lengthFrames = 0; }, (x: any) => { x.snapshots[0].tracks[0].pan = 'left'; }, (x: any) => { x.tracks[0].safe = 1; }, (x: any) => { x.assets[0].aligned = { asset: 'nobody', from: 0, guide: '', timing: 1, pitch: 0, loudness: 0 }; }, (x: any) => { x.assets[0].aligned = { asset: x.assets[0].id, from: 0, guide: '', timing: 1, pitch: 0, loudness: 0 }; }]) assert.throws(() => parseProject(text(f)), /damaged/);
  assert.doesNotThrow(() => parseProject(text((x) => { delete x.timeFx; delete x.snapshots; x.formatVersion = '0.13.0'; })));
});
