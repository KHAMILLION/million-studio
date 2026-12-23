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
class Entry { constructor(...a) { this.path = path.join(...a.map(p)); } get uri() { return pathToFileURL(this.path).href; } get exists() { return fs.existsSync(this.path); } delete() { fs.rmSync(this.path, { recursive: true }); } }
export class File extends Entry { async text() { return fs.readFileSync(this.path, 'utf8'); } }
export class Directory extends Entry { create() { fs.mkdirSync(this.path, { recursive: true }); } list() { return fs.readdirSync(this.path).map((n) => { const q = path.join(this.path, n); return fs.statSync(q).isDirectory() ? new Directory(q) : new File(q); }); } }
export const Paths = { document: new Directory(globalThis.home) };`;
const NATIVE = `
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
export const requireNativeModule = () => ({
  async writeTextSafely(uri, text) { const f = fileURLToPath(uri); if (fs.existsSync(f)) fs.copyFileSync(f, f + '.bak'); fs.writeFileSync(f, text); },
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
const { beginTake, endTake, listProjects, newAudioFile, openProject, saveProject, saveSettings, deleteProject, exportFile } = (await src('storage.ts')) as typeof import('../src/storage.ts');
const { createProject } = (await src('format.ts')) as typeof import('../src/format.ts');
const { vocalIndex } = (await src('edit.ts')) as typeof import('../src/edit.ts');
const inProject = (id: string, ...rest: string[]) => path.join(home, 'projects', id, ...rest);

test('a project is saved, listed, reopened and deleted', async () => {
  const p = createProject('Ọmọ mi / demo?');
  await saveProject(p);
  assert.equal((await openProject(p.id)).project.title, p.title);
  assert.deepEqual((await listProjects()).map((x) => x.id), [p.id]);
  assert.match(exportFile(p).name, /^Ọmọ mi  demo \d{8}-\d{4}\.wav$/); assert.match(exportFile(p, 'm4a').name, /\.m4a$/);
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
