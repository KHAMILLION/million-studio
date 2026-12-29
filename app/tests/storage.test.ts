// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

// Runs the real storage code on a computer. Only the two outer edges are
// replaced: Expo's file classes and the native module, both on normal files.
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'million-'));
const wavs = new Map<string, number>(); // file name -> frames the fake engine reports
Object.assign(globalThis, { home, wavs });
const FILES = `
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath, pathToFileURL } from 'node:url';
const p = (x) => typeof x === 'string' ? (x.startsWith('file:') ? fileURLToPath(x) : x) : x.path;
class Entry { constructor(...a) { this.path = path.join(...a.map(p)); } get uri() { return pathToFileURL(this.path).href; } get exists() { return fs.existsSync(this.path); } delete() { fs.rmSync(this.path, { recursive: true }); } async copy(to) { fs.cpSync(this.path, to.path, { recursive: true }); } }
export class File extends Entry { async text() { return fs.readFileSync(this.path, 'utf8'); } }
export class Directory extends Entry { create() { fs.mkdirSync(this.path, { recursive: true }); } list() { return fs.readdirSync(this.path).map((n) => { const q = path.join(this.path, n); return fs.statSync(q).isDirectory() ? new Directory(q) : new File(q); }); } }
export const Paths = { document: new Directory(globalThis.home) };`;
const NATIVE = `
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
export const requireNativeModule = () => ({
  // As the phone does it, and as slow: two writes of one file at the same time fail here too.
  async writeTextSafely(uri, text) { const f = fileURLToPath(uri); fs.writeFileSync(f + '.tmp', text); await new Promise((r) => setTimeout(r, 1)); if (fs.existsSync(f)) fs.copyFileSync(f, f + '.bak'); fs.renameSync(f + '.tmp', f); },
  async makeCover(from, to) { fs.copyFileSync(fileURLToPath(from), fileURLToPath(to)); },
  async peaks() { globalThis.shapesMade = (globalThis.shapesMade ?? 0) + 1; return JSON.stringify({ ok: true, error: '', peaks: '10ff' }); },
  async inspectWav(uri) { const n = globalThis.wavs.get(path.basename(fileURLToPath(uri))); return JSON.stringify(n ? { ok: true, error: '', frames: n, channels: 1, sampleRate: 48000, bits: 24 } : { ok: false, error: 'Cannot open audio file' }); },
});`;
const fake = (source: string) => 'data:text/javascript,' + encodeURIComponent(source);
registerHooks({
  resolve(name, context, next) {
    if (name === 'expo-file-system') return { url: fake(FILES), shortCircuit: true };
    if (name === 'expo') return { url: fake(NATIVE), shortCircuit: true };
    if (/^\.\/\w+$/.test(name)) return next(name + '.ts', context);
    return next(name, context);
  },
});
const src = (n: string) => import(pathToFileURL(path.join(import.meta.dirname, '..', 'src', n)).href);
const { setCover, changeCover, coverUri, renameVersion, deleteVersion, copyProject, tidySounds, beginTake, endTake, listProjects, lastSession, saveSession, clearSession, trashProject, restoreProject, keepVersion, listVersions, readVersion, soundShape, newAudioFile, openProject, saveProject, saveSettings, deleteProject, exportFile } = (await src('storage.ts')) as typeof import('../src/storage.ts');
const { createProject } = (await src('format.ts')) as typeof import('../src/format.ts');
const { vocalIndex, addTrack, voiceTrack } = (await src('edit.ts')) as typeof import('../src/edit.ts');
const inProject = (id: string, ...rest: string[]) => path.join(home, 'projects', id, ...rest);

test('a project is saved, listed, reopened and deleted', async () => {
  const p = createProject('Ọmọ mi / demo?');
  await saveProject(p);
  assert.equal((await openProject(p.id)).project.title, p.title);
  assert.deepEqual((await listProjects()).map((x) => x.id), [p.id]);
  assert.match(exportFile(p).name, /^Ọmọ mi  demo \d{8}-\d{4}\.wav$/); assert.match(exportFile(p, 'm4a').name, /\.m4a$/); assert.match(exportFile(p, 'mp3', 'Lead/vocal').name, /^Ọmọ mi  demo - Leadvocal .*\.mp3$/);
  deleteProject(p.id); assert.deepEqual(await listProjects(), []);
});
test('a damaged save falls back to the one before it, and says so', async () => {
  const p = createProject('Safe'); await saveProject(p); await saveProject({ ...p, title: 'Newer' });
  fs.writeFileSync(inProject(p.id, 'project.json'), '{"format": "million-st');
  const r = await openProject(p.id); assert.equal(r.project.title, 'Safe'); assert.equal(r.warnings.length, 1);
  fs.rmSync(inProject(p.id, 'project.json.bak')); await assert.rejects(openProject(p.id)); assert.deepEqual(await listProjects(), []); deleteProject(p.id);
});
test('a take cut short by a crash is put back once, with the known delay', async () => {
  await saveSettings({ speakerDelayMs: 50 });
  const p = createProject('Crash'), t = newAudioFile(p);
  await beginTake(p, { id: t.id, file: t.file, startFrame: 9600 });   // recording starts, then the phone dies
  wavs.set(path.basename(t.file), 480000);
  const r = await openProject(p.id), clip = r.project.tracks[vocalIndex(r.project)].clips[0];
  assert.equal(r.warnings.length, 1); assert.ok(clip.type === 'audio' && clip.startFrame === 9600 && clip.sourceStartFrame === 2400 && clip.lengthFrames === 477600);
  const again = await openProject(p.id); assert.equal(again.warnings.length, 0); assert.equal(again.project.assets.length, 1);
});
test('an interrupted recording with no audio does not block the project, and a finished one leaves nothing behind', async () => {
  const p = createProject('Empty'), t = newAudioFile(p);
  await beginTake(p, { id: t.id, file: t.file, startFrame: 0 });
  const r = await openProject(p.id); assert.equal(r.warnings.length, 1); assert.equal(r.project.assets.length, 0); assert.equal((await openProject(p.id)).warnings.length, 0);
  await beginTake(p, { id: t.id, file: t.file, startFrame: 0 }); endTake(p); assert.ok(!fs.readdirSync(inProject(p.id)).some((f) => f.startsWith('recording'))); assert.equal((await openProject(p.id)).warnings.length, 0);
});
test('after Android closes the app, the last session is known: song, place, panel and an unfinished take on its own track', async () => {
  assert.equal(await lastSession(), null);
  let p = addTrack(createProject('Late night'), voiceTrack(createProject('x'))); p = addTrack(p, voiceTrack(p)); const second = p.tracks[1].id, t = newAudioFile(p);
  await beginTake(p, { id: t.id, file: t.file, startFrame: 96000, trackId: second, delayMs: 20 });
  await saveSession({ projectId: p.id, position: 96000, tab: 'tracks', panel: 'voice', trackId: second, zoom: 40 });
  wavs.set(path.basename(t.file), 240000);                         // the app is killed here, five seconds into the take
  const s = (await lastSession())!; assert.equal(s.projectId, p.id); assert.equal(s.position, 96000); assert.equal(s.panel, 'voice');
  const r = await openProject(s.projectId); assert.equal(r.project.tracks[0].clips.length, 0);
  const c = r.project.tracks[1].clips[0]; assert.ok(c.type === 'audio' && c.startFrame === 96000 && c.sourceStartFrame === 960); assert.match(r.warnings[0], /take is saved/);
  fs.writeFileSync(path.join(home, 'session.json'), '{"proj'); assert.equal(await lastSession(), null);
  await saveSession({ projectId: p.id, position: 5, tab: 'lyrics', panel: '', trackId: '', zoom: 40 }); fs.writeFileSync(path.join(home, 'session.json'), ''); await saveSession({ projectId: p.id, position: 6, tab: 'lyrics', panel: '', trackId: '', zoom: 40 });
  assert.equal((await lastSession())!.position, 6); await trashProject(p.id); assert.equal(await lastSession(), null); clearSession(); clearSession(); deleteProject(p.id);
});
test('deleted songs wait 30 days, can come back, and are then erased', async () => {
  const p = createProject('Bin'); await saveProject(p); await trashProject(p.id);
  assert.ok(!(await listProjects()).some((x) => x.id === p.id)); assert.equal((await listProjects(true))[0].id, p.id);
  restoreProject(p.id); assert.ok((await listProjects()).some((x) => x.id === p.id)); assert.equal((await listProjects(true)).length, 0);
  fs.writeFileSync(inProject(p.id, 'deleted.json'), JSON.stringify({ at: new Date(Date.now() - 31 * 86400e3).toISOString() })); assert.equal((await listProjects(true)).length, 0); assert.ok(!fs.existsSync(inProject(p.id)));
});
test('earlier versions are kept, listed newest first, limited, and can be read again', async () => {
  const p = createProject('v0'); await saveProject(p);
  for (let i = 1; i <= 33; i++) { await keepVersion({ ...p, title: `v${i}` }, `Change ${i}`); await new Promise((r) => setTimeout(r, 2)); }
  const v = await listVersions(p.id); assert.equal(v.length, 30); assert.equal(v[0].note, 'Change 33'); assert.equal((await readVersion(p.id, v[1].name)).title, 'v32'); deleteProject(p.id);
});
test('the shape of a sound is worked out once and then read from storage', async () => {
  const p = createProject('Shape'); await saveProject(p); const a = { id: 'a1', file: 'audio/a1.wav', kind: 'import' as const, name: 'x', channels: 1, frames: 960, sampleRate: 48000 };
  assert.equal(await soundShape(p, { ...a, frames: 480 }), '10ff'); assert.equal(fs.readFileSync(inProject(p.id, 'cache', 'a1.shape'), 'utf8'), '10ff'); assert.equal(await soundShape(p, a), '10ff'); assert.equal((globalThis as any).shapesMade, 1); deleteProject(p.id);
});
test('a named version is never thrown away, and versions can be renamed and deleted', async () => {
  const p = createProject('Named'); await saveProject(p); await keepVersion(p, 'First'); await renameVersion(p.id, (await listVersions(p.id))[0].name, 'The good one');
  for (let i = 0; i < 33; i++) { await keepVersion(p, `n${i}`); await new Promise((r) => setTimeout(r, 2)); }
  let v = await listVersions(p.id); assert.equal(v[v.length - 1].title, 'The good one'); assert.equal((await readVersion(p.id, v[v.length - 1].name)).title, 'Named');
  deleteVersion(p.id, v[0].name); v = await listVersions(p.id); assert.equal(v[0].note, 'n31'); deleteProject(p.id);
});
test('a cover belongs to the song, replaces the one before it, and goes along when the song is copied', async () => {
  const picture = path.join(home, 'photo.jpg'); fs.writeFileSync(picture, 'one'); let p = createProject('Cover'); await saveProject(p); assert.equal(coverUri(p), '');
  p = await setCover(p, pathToFileURL(picture).href); fs.writeFileSync(picture, 'two'); p = await setCover(p, pathToFileURL(picture).href);
  assert.equal(fs.readdirSync(inProject(p.id, 'cover')).length, 1); assert.equal(fs.readFileSync(inProject(p.id, p.cover!), 'utf8'), 'two'); assert.equal((await listProjects()).find((x) => x.id === p.id)!.cover, coverUri(p));
  const id = await copyProject(p.id), copy = (await openProject(id)).project; assert.equal(copy.title, 'Cover copy'); assert.equal(fs.readFileSync(inProject(id, copy.cover!), 'utf8'), 'two'); assert.notEqual(id, p.id);
  p = await changeCover(p); assert.equal((await openProject(p.id)).project.cover, undefined); assert.equal(fs.readdirSync(inProject(p.id, 'cover')).length, 0); deleteProject(p.id); deleteProject(id);
});
test('made sounds are erased only when neither the song nor a version uses them', async () => {
  const p = createProject('Tidy'), base = { kind: 'import' as const, name: 'x', channels: 1, frames: 48000, sampleRate: 48000 }, origin = { asset: 'a', from: 0, length: 48000, semitones: 1, speed: 1, reverse: false, denoise: 0 };
  const file = (n: string) => { fs.mkdirSync(inProject(p.id, 'audio'), { recursive: true }); fs.writeFileSync(inProject(p.id, 'audio', `${n}.wav`), n); return { ...base, id: n, file: `audio/${n}.wav` }; };
  const clip = (a: string) => ({ id: `c${a}`, type: 'audio' as const, asset: a, startFrame: 0, sourceStartFrame: 0, lengthFrames: 48000, gainDb: 0, fadeInFrames: 0, fadeOutFrames: 0 }), track = voiceTrack(p);
  const full = { ...p, assets: [file('a'), { ...file('b'), origin }, { ...file('c'), origin }, { ...file('d'), origin }] };
  await keepVersion({ ...full, tracks: [{ ...track, clips: [clip('b')] }] }, 'with b');
  const left = await tidySounds({ ...full, tracks: [{ ...track, clips: [clip('c')] }] });
  assert.deepEqual(left.assets.map((a) => a.id), ['a', 'b', 'c']); assert.deepEqual(fs.readdirSync(inProject(p.id, 'audio')).sort(), ['a.wav', 'b.wav', 'c.wav']); deleteProject(p.id);
});
test('a new name or cover does not move a song up in the list', async () => {
  const [a, b] = [createProject('First'), createProject('Second')]; await saveProject(a); await new Promise((r) => setTimeout(r, 5)); await saveProject(b);
  const list = async () => (await listProjects()).filter((x) => x.id === a.id || x.id === b.id), before = await list(); await new Promise((r) => setTimeout(r, 5));
  await saveProject({ ...(await openProject(a.id)).project, title: 'Another name' }, true); const now = await list();
  assert.deepEqual(now.map((x) => x.id), [b.id, a.id]); assert.equal(now[1].title, 'Another name'); assert.equal(now[1].modifiedAt, before[1].modifiedAt); deleteProject(a.id); deleteProject(b.id);
});
test('saving the same song many times at once keeps the newest and never fails', async () => {
  const p = createProject('Busy'); await saveProject(p);
  await Promise.all([...Array.from({ length: 12 }, (_, i) => saveProject({ ...p, title: `Busy ${i}` })), beginTake({ ...p, title: 'Busy last' }, { id: 'a_x', file: 'audio/x.wav', startFrame: 0 })]);
  endTake(p); assert.equal((await openProject(p.id)).project.title, 'Busy last'); deleteProject(p.id);
});
