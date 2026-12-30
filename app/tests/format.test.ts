// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { addImport, addTake, moveRegion, regions, songLength, vocalIndex } from '../src/edit.ts';
import { createProject, dbToGain, FORMAT_VERSION, FormatError, newId, parseProject, serialiseProject, tickToFrame, toEngineSong, type Asset, type AudioClip, type Project } from '../src/format.ts';

const asset = (name: string, frames: number, kind: Asset['kind'] = 'import'): Asset => ({ id: newId('a'), file: `audio/${name}`, kind, name, channels: 1, frames, sampleRate: 48000 });
const full = (): Project => {
  let p = addImport(createProject('Test'), asset('beat.wav', 480000));
  p = addTake(p, asset('take 1.wav', 200000, 'recording'), 48000, 90);
  p.tracks.push({
    id: 'keys', type: 'midi', role: 'other', takeGroups: [], name: 'Keys', gainDb: -3, pan: 0.2, mute: false, solo: false, instrument: { type: 'million.piano', params: { tone: 0.5 } }, effects: [],
    automation: [{ target: 'gainDb', points: [{ frame: 0, value: -6, curve: 'linear' }, { frame: 48000, value: 0, curve: 'hold' }] }],
    clips: [{ id: 'm1', type: 'midi', startTick: 960, lengthTicks: 3840, notes: [{ tick: 0, lengthTicks: 480, pitch: 60, velocity: 100 }], controls: [{ tick: 0, controller: 64, value: 127 }] }],
  });
  p.settings = { metronome: { on: true, volumeDb: -6 } };
  return p;
};

test('everything in a project survives saving and opening: audio, arrangement, MIDI, effects, automation, settings', () => {
  const p = full(), now = new Date('2026-12-23T12:00:00Z');
  const back = parseProject(serialiseProject(p, now));
  assert.deepEqual(back.project, { ...p, modifiedAt: now.toISOString() });
  assert.deepEqual(back.warnings, []);
});
test('parts this version does not know are kept, not deleted', () => {
  const raw = JSON.parse(serialiseProject(full()));
  raw.formatVersion = '0.12.0'; raw.poem = ['la']; raw.tracks[0].colour = 'teal'; raw.tracks[1].effects.push({ id: 'z', type: 'future.fx', version: 7, enabled: true, params: { x: 1 }, curve: [1, 2] });
  raw.tracks[0].clips.push({ id: 'v', type: 'video', whatever: true });
  const { project, warnings } = parseProject(JSON.stringify(raw));
  assert.equal(warnings.length, 1);
  const again = JSON.parse(serialiseProject(project));
  assert.deepEqual({ ...again, modifiedAt: 0 }, { ...raw, modifiedAt: 0 });
  assert.ok(toEngineSong(project, (a) => a.file).skipped.includes('the effect "future.fx"'));
});
test('a version 0.1 draft project is upgraded', () => {
  const { project } = parseProject(JSON.stringify({
    format: 'million-studio-project', formatVersion: '0.1.0', title: 'My first song', sampleRate: 48000, ticksPerBeat: 960, tempo: [{ tick: 0, bpm: 96 }],
    assets: [{ id: 'a1', file: 'audio/lead-take-3.wav', channels: 1 }],
    tracks: [{ id: 't1', type: 'audio', name: 'Lead vocal', volumeDb: -3, pan: 0, clips: [{ asset: 'a1', startTick: 3840, sourceStartSample: 12000, lengthSamples: 480000, fadeInMs: 10 }], effects: [{ type: 'million.compressor', version: 1, params: { thresholdDb: -18, ratio: 3 } }] }],
  }));
  const c = project.tracks[0].clips[0] as AudioClip;
  assert.equal(project.formatVersion, FORMAT_VERSION); assert.equal(c.startFrame, 120000); assert.equal(c.sourceStartFrame, 12000); assert.equal(c.fadeInFrames, 480); assert.equal(project.tracks[0].gainDb, -3);
});
test('damaged, foreign and too-new files are refused with a clear message', () => {
  const change = (f: (p: any) => void) => { const p = JSON.parse(serialiseProject(full())); f(p); return JSON.stringify(p); };
  for (const text of ['', '{', '[]', 'null', '{"format":"other"}', change((p) => (p.formatVersion = '1.0.0')), change((p) => (p.formatVersion = 'x')),
    change((p) => (p.tracks[0].clips[0].startFrame = -1)), change((p) => (p.tracks[0].clips[0].startFrame = 1.5)), change((p) => (p.tracks[0].gainDb = null)), change((p) => (p.tracks[0].clips[0].asset = 'gone')),
    change((p) => (p.tracks[1].id = p.tracks[0].id)), change((p) => delete p.tracks), change((p) => (p.tempoMap = [])), change((p) => (p.tempoMap[0].bpm = 0))])
    assert.throws(() => parseProject(text), FormatError, text.slice(0, 60));
});
test('a shared project cannot reach files outside its own folder', () => {
  for (const file of ['../../other/secret.wav', '/data/x.wav', 'audio/../../x.wav', 'C:\\x.wav', 'file:///x.wav', 'content://x', 'a\\b.wav', '..', '']) {
    const p = full(); p.assets[0].file = file;
    assert.throws(() => serialiseProject(p), FormatError, file);
  }
  const ok = full(); ok.assets[0].file = 'audio/Beat (final)..v2.wav'; assert.doesNotThrow(() => serialiseProject(ok));
});
test('ticks become frames across a tempo change', () => {
  const tempo = [{ tick: 0, bpm: 120 }, { tick: 1920, bpm: 60 }];
  assert.equal(tickToFrame(0, tempo), 0); assert.equal(tickToFrame(960, tempo), 24000); assert.equal(tickToFrame(1920, tempo), 48000); assert.equal(tickToFrame(2880, tempo), 96000);
});
test('a take is placed by skipping the measured delay, and can be nudged both ways', () => {
  const p = full(), c = (x: Project) => x.tracks[vocalIndex(x)].clips[0] as AudioClip;
  assert.deepEqual([c(p).startFrame, c(p).sourceStartFrame, c(p).lengthFrames], [48000, 4320, 195680]);
  const heard = (x: Project) => c(x).startFrame - c(x).sourceStartFrame; // where the file's first sample falls in the song
  const id = regions(p, p.tracks[vocalIndex(p)])[0].id;
  for (const by of [240, 4800, -240, -14400]) assert.equal(heard(moveRegion(p, id, 48000 + by)) - heard(p), by);
  assert.equal(moveRegion(p, id, -5000).tracks[vocalIndex(p)].clips[0].type === 'audio' && c(moveRegion(p, id, -5000)).startFrame, 0);
});
test('a version 0.2 project keeps its sound and gains lyrics, takes and track roles', () => {
  const old = JSON.parse(serialiseProject(full())); old.formatVersion = '0.2.0'; delete old.lyrics;
  for (const t of old.tracks) { delete t.role; delete t.takeGroups; }
  const { project, warnings } = parseProject(JSON.stringify(old));
  assert.deepEqual(warnings, []); assert.deepEqual(project.lyrics, []); assert.deepEqual(project.tracks.map((t) => t.role), ['beat', 'voice', 'other']);
  assert.deepEqual(toEngineSong(project, (a) => a.file).song, toEngineSong(full(), (a) => a.file).song);
});
test('the engine gets linear gains, file addresses and an honest list of what it cannot play', () => {
  const { song, skipped } = toEngineSong(full(), (a) => `file:///p/${a.file}`);
  assert.equal(song.tracks.length, 3); assert.equal(song.tracks[0].clips[0].uri, 'file:///p/audio/beat.wav');
  assert.ok(Math.abs(song.tracks[2].gain - 0.7079) < 1e-3); assert.deepEqual(skipped.sort(), ['MIDI', 'automation']);
  assert.equal(dbToGain(-200), 0); assert.equal(songLength(full()), 480000);
});
test('the four effects of older songs become a chain of today that sounds the same', () => {
  const p = JSON.parse(serialiseProject(full())), four = (on: boolean) => ['million.eq', 'million.compressor', 'million.delay', 'million.reverb'].map((type, i) => ({ id: `e${i}`, type, version: 1, enabled: on, params: { mix: 0.2 } }));
  p.formatVersion = '0.8.0'; p.tracks[0].effects = four(true); p.tracks[1].effects = four(false);
  const { project, warnings } = parseProject(JSON.stringify(p)); assert.deepEqual(warnings, []);
  assert.deepEqual(project.tracks[0].effects.map((e) => e.type), four(true).map((e) => e.type)); assert.deepEqual(project.tracks[1].effects, []);
});
