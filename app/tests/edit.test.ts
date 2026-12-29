// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import * as E from '../src/edit.ts';
import { createProject, newId, parseProject, serialiseProject, toEngineSong, type Asset, type AudioClip, type Project } from '../src/format.ts';

const sound = (name: string, seconds: number, kind: Asset['kind'] = 'recording'): Asset => ({ id: newId('a'), file: `audio/${name}.wav`, kind, name, channels: 1, frames: Math.round(seconds * 48000), sampleRate: 48000 });
const s = (n: number) => Math.round(n * 48000);
const vocal = (p: Project) => p.tracks[E.vocalIndex(p)];
/** Which recording is heard at a moment: the loudest clip there, by file name. */
function heard(p: Project, seconds: number): string {
  const f = s(seconds), names = new Map(p.assets.map((a) => [a.id, a.name]));
  const here = vocal(p).clips.filter((c): c is AudioClip => c.type === 'audio' && c.startFrame <= f && f < c.startFrame + c.lengthFrames);
  return here.map((c) => names.get(c.asset)).join('+');
}
/** Where in its own file the sound at this moment comes from. */
function source(p: Project, seconds: number): number {
  const f = s(seconds), c = vocal(p).clips.find((x): x is AudioClip => x.type === 'audio' && x.startFrame <= f && f < x.startFrame + x.lengthFrames)!;
  return c.sourceStartFrame + f - c.startFrame;
}
const song = () => E.addTake(E.addImport(createProject('Song'), sound('beat', 60, 'import')), sound('one', 10), 0, 0);
const onlyRegion = (p: Project) => { const r = E.regions(p, vocal(p)); assert.equal(r.length, 1); return r[0]; };

test('a second take of the same part joins the first, is heard, and nothing is lost', () => {
  const p = E.addTake(song(), sound('two', 10), 0, 0), r = onlyRegion(p);
  assert.equal(r.takes, 2); assert.equal(heard(p, 5), 'two'); assert.equal(p.assets.length, 3);
  assert.equal(vocal(p).clips.length, 1); // the other one is muted by not being in the mix at all
  const back = E.pickTake(p, r.id, r.group.takes[0].id); assert.equal(heard(back, 5), 'one'); assert.equal(onlyRegion(back).takes, 2);
});
test('singing one line again replaces only that line', () => {
  const p = E.addTake(song(), sound('line', 2), s(4), 0);
  assert.deepEqual([heard(p, 3), heard(p, 5), heard(p, 7)], ['one', 'line', 'one']);
  assert.equal(source(p, 7), s(7)); assert.equal(source(p, 5), s(1)); assert.equal(E.songLength(p), s(60));
});
test('the best take can be picked line by line, and every line stays in time', () => {
  let p = E.addTake(E.addTake(song(), sound('two', 10), 0, 0), sound('three', 10), 0, 0);
  const [one, two] = onlyRegion(p).group.takes;
  p = E.pickTake(p, onlyRegion(p).id, one.id, s(2.5), s(5)); p = E.pickTake(p, onlyRegion(p).id, two.id, s(5), s(7.5));
  assert.deepEqual([1, 3, 6, 9].map((x) => heard(p, x)), ['three', 'one', 'two', 'three']);
  for (const x of [1, 3, 6, 9]) assert.equal(source(p, x), s(x));
  assert.equal(E.takeAt(onlyRegion(p).group, s(3)), one.id);
  // Around a change both takes sound for 10 ms, one fading out while the other fades in.
  assert.equal(heard(p, 2.501).split('+').length, 2); assert.equal(heard(p, 2.6), 'one');
  const less = E.keepChosen(E.pickTake(p, onlyRegion(p).id, two.id), onlyRegion(p).id); assert.equal(onlyRegion(less).takes, 1); assert.equal(vocal(less).takeGroups.length, 0);
});
test('takes elsewhere in the song do not join', () => {
  const p = E.addTake(song(), sound('verse 2', 8), s(20), 0);
  assert.deepEqual(E.regions(p, vocal(p)).map((r) => r.takes), [1, 1]);
  assert.equal(E.addTake(p, sound('all', 40), 0, 0).tracks[1].takeGroups[0].takes.length, 3);
});
test('a group moves, splits, copies and is deleted as one thing, with its takes', () => {
  const p = E.addTake(song(), sound('two', 10), 0, 96), id = onlyRegion(p).id;
  const moved = E.moveRegion(p, id, s(12)); assert.equal(onlyRegion(moved).start, s(12)); assert.equal(source(moved, 15), source(p, 3)); assert.equal(onlyRegion(moved).takes, 2);
  const cut = E.splitRegion(moved, id, s(16))!; const [a, b] = E.regions(cut.project, vocal(cut.project));
  assert.deepEqual([a.end, b.start, a.takes, b.takes], [s(16), s(16), 2, 2]); assert.equal(source(cut.project, 18), source(p, 6));
  assert.equal(E.splitRegion(p, id, s(30)), null);
  const twice = E.copyRegion(p, id)!; assert.equal(E.regions(twice.project, vocal(twice.project)).length, 2);
  assert.equal(E.deleteRegion(p, id).tracks[1].clips.length, 0);
});
test('edges can be pulled out again, but never past the recording', () => {
  let p = E.addTake(song(), sound('two', 10), s(20), 100); const id = E.regions(p, vocal(p))[1].id;
  p = E.trimRegion(p, id, s(22), s(25)); const at = source(p, 23);
  p = E.trimRegion(p, id, 0, s(99)); const r = E.regions(p, vocal(p))[1];
  assert.deepEqual([r.start, r.end], [s(20) - 4800, s(30) - 4800]); assert.equal(source(p, 23), at);
});
test('moving to another track takes everything along', () => {
  const extra = E.voiceTrack(song()); assert.equal(extra.name, 'Vocal 2');
  const p = E.addTrack(E.addTake(song(), sound('two', 10), 0, 0), extra), id = onlyRegion(p).id;
  const q = E.moveRegionTo(p, id, extra.id, s(3)); assert.equal(q.tracks[1].clips.length, 0); assert.equal(q.tracks[1].takeGroups.length, 0);
  const r = E.regions(q, q.tracks[2])[0]; assert.equal(r.start, s(3)); assert.equal(r.takes, 2);
});
test('snap goes to the nearest beat and stays exact over a long song', () => {
  const p = E.setTempo(createProject('x'), 93); const beat = E.framesPerBeat(p);
  assert.equal(E.snapFrame(p, beat * 700.4), Math.round(beat * 700)); assert.equal(E.snapFrame(p, beat * 2.3, 4), Math.round(beat * 2.25)); assert.equal(E.snapFrame(p, -5), 0);
});
test('presets are recognised until something is changed by hand', () => {
  let p = song(); const id = vocal(p).id; assert.equal(E.presetOf(vocal(p)), -1);
  p = E.applyPreset(p, id, 3); assert.equal(E.presetOf(vocal(p)), 3);
  p = E.changeEffect(p, id, 0, { params: { ...vocal(p).effects[0].params, midGainDb: 6 } }); assert.equal(E.presetOf(vocal(p)), -1);
  assert.ok(E.applyPreset(p, id, null).tracks[1].effects.every((e) => !e.enabled));
});
test('instrumental, acapella and stems hold the right tracks', () => {
  const p = E.setTrack(song(), song().tracks[0].id, {}), parts = (q: Project) => toEngineSong(q, (a) => a.file).song.tracks.map((t) => !t.mute);
  assert.deepEqual(parts(E.onlyTracks(p, (t) => t.role !== 'voice')), [true, false]); assert.deepEqual(parts(E.onlyTracks(p, (t) => t.role === 'voice')), [false, true]);
});
test('tracks can be reordered and copied', () => {
  const p = E.addTake(song(), sound('two', 10), 0, 0); assert.deepEqual(E.moveTrack(p, 1, 0).tracks.map((t) => t.name), ['Vocal', 'beat']);
  const c = E.copyTrack(p, p.tracks[1].id); assert.equal(c.tracks.length, 3); assert.equal(c.tracks[2].takeGroups[0].takes.length, 2); assert.doesNotThrow(() => serialiseProject(c));
});
test('ten thousand random edits never make a project that cannot be saved, and the original is never touched', () => {
  let seed = 7; const rnd = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % Math.max(1, Math.floor(n));
  for (let round = 0; round < 100; round++) {
    let p = song();
    for (let i = 0; i < 100; i++) {
      const before = JSON.stringify(p), all = p.tracks.flatMap((t) => E.regions(p, t)), r = all[rnd(all.length)];
      let q = p; const op = rnd(12);
      if (op < 2 && p.assets.length < 14) q = E.addTake(p, sound(`t${i}`, 1 + rnd(8)), rnd(s(20)), rnd(200), p.tracks[1 + rnd(p.tracks.length - 1)]?.id);
      else if (!r) q = song();
      else if (op === 2) q = E.moveRegion(p, r.id, rnd(s(30)) - s(2)); else if (op === 3) q = E.splitRegion(p, r.id, rnd(s(20)))?.project ?? p;
      else if (op === 4) q = E.trimRegion(p, r.id, rnd(s(20)), rnd(s(25))); else if (op === 5 && all.length < 12) q = E.copyRegion(p, r.id)!.project;
      else if (op === 6) q = E.pickTake(p, r.id, r.group.takes[rnd(r.takes)].id, r.start + rnd(r.end - r.start), r.end); else if (op === 7) q = E.deleteTake(p, r.id, r.group.takes[0].id);
      else if (op === 8 && p.tracks.length < 5) q = E.addTrack(p, E.voiceTrack(p)); else if (op === 9) q = E.moveRegionTo(p, r.id, p.tracks[rnd(p.tracks.length)].id, rnd(s(20)));
      else if (op === 10) q = E.setRegion(p, r.id, { fadeInFrames: rnd(s(3)), fadeOutFrames: rnd(s(3)), gainDb: rnd(12) - 6 }); else if (op === 11) q = E.keepChosen(p, r.id);
      assert.equal(JSON.stringify(p), before);
      const back = parseProject(serialiseProject(q)).project; assert.deepEqual({ ...back, modifiedAt: '' }, { ...q, modifiedAt: '' });
      const files = new Map(q.assets.map((a) => [a.id, a.frames]));
      for (const t of q.tracks) for (const c of t.clips) if (c.type === 'audio') assert.ok(c.lengthFrames > 0 && c.sourceStartFrame + c.lengthFrames <= files.get(c.asset)! && c.fadeInFrames + c.fadeOutFrames <= c.lengthFrames, JSON.stringify(c));
      p = q;
    }
  }
});
test('the loop keeps its bars when the tempo changes, and is never shorter than a beat', () => {
  const p = createProject('x'); assert.deepEqual(E.loopOf(p), { on: false, start: 0, end: s(8) });
  let q = E.setLoop(p, { on: true, start: s(4), end: s(8) }); q = E.setTempo(q, 60); assert.deepEqual(E.loopOf(q), { on: true, start: s(8), end: s(16) });
  assert.equal(E.loopOf(E.setLoop(p, { on: true, start: 1000, end: 1001 })).end, 1000 + s(0.5));
  assert.deepEqual(E.loopOf(parseProject(serialiseProject(q)).project), E.loopOf(q)); assert.equal(E.loopOf({ ...p, settings: { loop: { start: 'x' } } }).on, false);
});
test('an import with silence at its start is moved to beat one, and the silence can be pulled back', () => {
  const p = E.addImport(createProject('x'), sound('beat', 10, 'import')), id = E.regions(p, p.tracks[0])[0].id, q = E.skipSilence(p, id, 2400), c = q.tracks[0].clips[0] as AudioClip;
  assert.deepEqual([c.startFrame, c.sourceStartFrame, c.lengthFrames], [0, 2400, s(10) - 2400]); assert.equal(E.skipSilence(p, id, s(20)), p);
});
test('a tempo is read from a file name only when it says BPM', () => {
  for (const [n, t] of [['Afro 102bpm.mp3', 102], ['beat_140 BPM_Am.wav', 140], ['BPM 93.5 loop', 93.5], ['Track 102.mp3', null], ['Snapchat-302581.mp4', null], ['1999bpm', null], ['5 bpm', null]] as const) assert.equal(E.tempoInName(n), t, n);
});

// ---- Changing the sound of a clip ----

/** Which recording is heard at a place in the song, and which moment of it, seen through every change. */
function moment(p: Project, trackId: string, frame: number): { asset: string; at: number } | null {
  const c = p.tracks.find((t) => t.id === trackId)!.clips.filter((x): x is AudioClip => x.type === 'audio').reverse().find((x) => frame >= x.startFrame && frame < x.startFrame + x.lengthFrames);
  if (!c) return null;
  const a = p.assets.find((x) => x.id === c.asset)!, x = c.sourceStartFrame + frame - c.startFrame, o = a.origin;
  assert.ok(x >= 0 && x <= a.frames, 'a clip never reads past its sound');
  return o ? { asset: o.asset, at: o.reverse ? o.from + o.length - x * o.speed : o.from + x * o.speed } : { asset: a.id, at: x };
}
const treat = (p: Project, id: string, change: Partial<E.Treatment>) => { const r = E.treatRegion(p, id, { ...E.treatmentOf(p, id), ...change }, (n) => `audio/${n}.wav`)!; parseProject(serialiseProject(r.project)); return r; };

test('speed, reverse and pitch change a clip in place, and undoing them by hand gives the first recording back', () => {
  let p = E.moveRegion(song(), onlyRegion(song()).id, 0); p = song(); const id = onlyRegion(p).id, t = vocal(p).id;
  p = E.trimRegion(p, id, s(2), s(8)); const first = p.assets.length;
  let r = treat(p, id, { speed: 1.5 });
  assert.equal(onlyRegion(r.project).start, s(2)); assert.equal(onlyRegion(r.project).end, s(2) + s(4)); assert.equal(r.renders.length, 1); assert.deepEqual(r.renders[0].asset.origin, { asset: p.assets[1].id, from: s(1), length: s(8), semitones: 0, speed: 1.5, reverse: false, denoise: 0 });
  for (const q of [0.1, 1, 3.9]) assert.ok(Math.abs(moment(r.project, t, s(2 + q))!.at - s(2 + q * 1.5)) < 3);
  r = treat(r.project, id, { reverse: true, semitones: 3 });
  for (const q of [0.1, 1, 3.9]) assert.ok(Math.abs(moment(r.project, t, s(2 + q))!.at - s(8 - q * 1.5)) < 4);
  assert.equal(r.project.assets.find((a) => a.id === r.renders[0].asset.id)!.origin!.asset, p.assets[1].id, 'always made from the first recording');
  r = treat(r.project, id, { ...E.UNTREATED });
  assert.equal(r.renders.length, 0); assert.equal(vocal(r.project).clips[0].type === 'audio' && (vocal(r.project).clips[0] as AudioClip).asset, p.assets[1].id); assert.ok(Math.abs(moment(r.project, t, s(4))!.at - s(4)) < 4);
  assert.equal(E.unusedSounds(r.project).length, r.project.assets.length - first); assert.equal(E.unusedSounds(r.project, [treat(p, id, { speed: 2 }).project]).length, r.project.assets.length - first);
});
test('a clip with takes changes as one: every take keeps its place beside the others', () => {
  let p = E.addTake(song(), sound('two', 6), s(2), 0); const id = onlyRegion(p).id, t = vocal(p).id;
  const before = [1, 3, 7, 9].map((q) => moment(p, t, s(q))!);
  p = treat(p, id, { speed: 0.5 }).project; assert.equal(onlyRegion(p).takes, 2); assert.equal(onlyRegion(p).end, s(20));
  [1, 3, 7, 9].forEach((q, i) => { const m = moment(p, t, s(q * 2))!; assert.equal(m.asset, before[i].asset); assert.ok(Math.abs(m.at - before[i].at) < 3); });
  p = treat(p, id, { reverse: true }).project;
  [1, 3, 7, 9].forEach((q, i) => { const m = moment(p, t, s(20 - q * 2))!; assert.equal(m.asset, before[i].asset); assert.ok(Math.abs(m.at - before[i].at) < 4); });
});
test('hundreds of changes, cuts and trims in a row never lose the place in the recording', () => {
  let seed = 4; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let round = 0; round < 40; round++) {
    let p = E.addTake(song(), sound('two', 5), s(1 + rnd() * 3), 0); const t = vocal(p).id;
    for (let i = 0; i < 12; i++) {
      const list = E.regions(p, p.tracks.find((x) => x.id === t)!), r = list[Math.floor(rnd() * list.length)], what = rnd(), flip = rnd() < 0.3, by = 0.7 + rnd() * 0.7;
      if (what < 0.25) { p = E.splitRegion(p, r.id, r.start + rnd() * (r.end - r.start))?.project ?? p; continue; }
      if (what < 0.4) { p = E.trimRegion(p, r.id, r.start + rnd() * 9000 - 4500, r.end + rnd() * 9000 - 4500); continue; }
      const now = E.treatmentOf(p, r.id), speed = Math.max(0.5, Math.min(2, now.speed * by)), k = speed / now.speed, spots = [0.2, 0.5, 0.8].map((q) => r.start + (r.end - r.start) * q), was = spots.map((q) => moment(p, t, q));
      const others = list.filter((x) => x.id !== r.id).map((x) => [x.start, x.end]);
      const alone = list.every((x) => x.id === r.id || x.start > r.start + (r.end - r.start) * 3 || x.end <= r.start);
      p = treat(p, r.id, { speed, semitones: Math.round(rnd() * 24 - 12), reverse: flip ? !now.reverse : now.reverse, denoise: rnd() < 0.2 ? 0.5 : 0 }).project;
      assert.deepEqual(E.regions(p, p.tracks.find((x) => x.id === t)!).filter((x) => x.id !== r.id).map((x) => [x.start, x.end]), others);
      if (alone) spots.forEach((q, n) => { const m = moment(p, t, r.start + ((flip ? r.start + r.end - q : q) - r.start) / k), w = was[n]; if (m && w) { assert.equal(m.asset, w.asset); assert.ok(Math.abs(m.at - w.at) < 700, `${m.at - w.at}`); } });
    }
  }
});
test('a late voice at the start of the song can be moved earlier', () => {
  let p = song(); const id = onlyRegion(p).id, t = vocal(p).id; p = E.nudgeRegion(p, id, -2400);
  assert.equal(onlyRegion(p).start, 0); assert.equal(moment(p, t, 0)!.at, 2400); p = E.nudgeRegion(p, id, 4800); assert.equal(onlyRegion(p).start, 4800); assert.equal(moment(p, t, 4800)!.at, 2400);
});
test('a copied clip can be pasted again and again, on any track, and never lands inside another one', () => {
  let p = song(); const id = vocal(p).id, copied = onlyRegion(p).group, a = E.pasteRegion(p, copied, id, s(3))!;
  // The line stood inside the clip, so the copy goes right behind it.
  assert.equal(a.end, s(20)); assert.deepEqual(E.regions(a.project, vocal(a.project)).map((r) => [r.start, r.end]), [[0, s(10)], [s(10), s(20)]]);
  const b = E.pasteRegion(a.project, copied, id, a.end)!; assert.deepEqual(E.regions(b.project, vocal(b.project)).map((r) => r.start), [0, s(10), s(20)]);
  p = E.addTrack(b.project, E.voiceTrack(b.project)); const other = p.tracks[p.tracks.length - 1], c = E.pasteRegion(p, copied, other.id, s(33.3))!;
  assert.deepEqual(E.regions(c.project, c.project.tracks.find((t) => t.id === other.id)!).map((r) => [r.id, r.start, r.end]), [[c.id, s(33.3), s(43.3)]]);
  const ids = c.project.tracks.flatMap((t) => [...t.takeGroups.map((g) => g.id), ...t.clips.map((x) => x.id)]); assert.equal(new Set(ids).size, ids.length); parseProject(serialiseProject(c.project));
  assert.equal(E.pasteRegion(createProject('Other song'), copied, id, 0), null);
});
test('the switch of all effects keeps the choice, and starts with the first preset where there was none', () => {
  let p = song(); const id = vocal(p).id; assert.equal(E.fxOn(vocal(p)), false);
  p = E.switchEffects(p, id, true); assert.equal(E.presetOf(vocal(p)), 0); assert.ok(E.fxOn(vocal(p)));
  p = E.applyPreset(p, id, 3); p = E.switchEffects(p, id, false); assert.equal(E.fxOn(vocal(p)), false); assert.equal(E.presetOf(vocal(p)), 3);
  const at = E.vocalIndex(p), heardFx = (x: Project) => toEngineSong(x, () => '').song.tracks[at].effects.some((e) => e.enabled); assert.equal(heardFx(p), false);
  p = parseProject(serialiseProject(p)).project; assert.equal(vocal(p).effectsOff, true);
  assert.ok(heardFx(E.switchEffects(p, id, true))); assert.ok(E.fxOn(vocal(E.applyPreset(p, id, 1))));
});

test('blend: all of a preset is the preset, none of it is the voice as it was, and a change by hand ends it', () => {
  let p = song(); const id = vocal(p).id;
  for (let i = 0; i < E.PRESETS.length; i++) {
    p = E.applyPreset(p, id, i); assert.equal(E.presetOf(vocal(p)), i); assert.equal(E.amountOf(vocal(p)), 1); assert.deepEqual(vocal(p).effects.map((e) => e.params), E.PRESETS[i].effects.map((e) => e.params)); const ids = vocal(p).effects.map((e) => e.id);
    p = E.setAmount(p, id, 0); const [eq, comp, delay, verb] = vocal(p).effects.map((e) => e.params); assert.deepEqual([eq.lowCutHz, eq.lowGainDb, eq.midGainDb, eq.highGainDb, comp.ratio, comp.makeupDb, delay.mix, verb.mix].map((x) => Math.abs(x)), [20, 0, 0, 0, 1, 0, 0, 0]);
    p = E.setAmount(p, id, 0.5); assert.equal(E.presetOf(vocal(p)), i); assert.deepEqual(vocal(p).effects.map((e) => e.id), ids); parseProject(serialiseProject(p)); p = E.setAmount(p, id, 1); assert.deepEqual(vocal(p).effects.map((e) => e.params), E.PRESETS[i].effects.map((e) => e.params));
  }
  p = E.changeEffect(E.setAmount(p, id, 0.4), id, 0, { enabled: false }); assert.equal(E.presetOf(vocal(p)), -1); assert.equal(vocal(E.setAmount(p, id, 1)), vocal(p)); assert.equal(E.presetOf(vocal(E.applyPreset(p, id, null))), -1);
});
test('file names become track names, without the song in front and numbers behind', () => {
  assert.deepEqual(E.stemNames(['KHAMILLION - Without You - Lead Vocal.wav', 'KHAMILLION - Without You - Ad libs.wav', 'KHAMILLION - Without You - Beat.wav']), ['Lead Vocal', 'Ad libs', 'Beat']);
  assert.deepEqual(E.stemNames(['Voice_Audio.m4a', 'Voice_Audio (1).m4a', 'Drums-1798456581107.m4a']), ['Voice Audio', 'Voice Audio 2', 'Drums']);
  assert.deepEqual(E.stemNames(['Without You Voice 1.wav', 'Without You Voice 2.wav']), ['Voice 1', 'Voice 2']); assert.deepEqual(E.stemNames(['beat.mp3']), ['beat']); assert.deepEqual(E.stemNames(['01.wav', '02.wav']), ['01', '02']); assert.deepEqual(E.stemNames(['Song.wav', 'Song.wav']), ['Song', 'Song 2']);
  assert.equal(E.roleInName('Lead Vocal'), 'voice'); assert.equal(E.roleInName('808 bass'), 'beat'); assert.equal(E.roleInName('Track 4'), null); assert.equal(E.roleInName('Beat hook'), 'voice');
});
test('tracks from another app all begin together, and the ones already there stay', () => {
  const p = song(), of = (id: string, role: 'voice' | 'beat') => ({ asset: sound(id, 60), name: id, role }), q = E.addStems(p, [of('Beat 2', 'beat'), of('Lead', 'voice'), of('Double', 'voice')]);
  assert.equal(q.tracks.length, p.tracks.length + 3); assert.deepEqual(q.tracks.slice(0, p.tracks.length), p.tracks); const fresh = q.tracks.slice(p.tracks.length); assert.deepEqual(fresh.map((t) => t.name), ['Beat 2', 'Lead', 'Double']);
  assert.ok(fresh.every((t) => t.clips.length === 1 && (t.clips[0] as { startFrame: number }).startFrame === 0)); assert.ok(fresh[1].effects.length && fresh[1].effects.every((e) => !e.enabled)); assert.equal(fresh[0].effects.length, 0); parseProject(serialiseProject(q));
});
