// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { explain, signOf, sync, verdict, Wait, type Drive, type Local, type Memory, type Phone, type Remote } from '../src/cloud.ts';

// A Drive and phones made of maps. A song is { title, words, sounds }.
type File = { name: string; parent: string; mark: Record<string, string>; data: string };
class FakeDrive implements Drive {
  files = new Map<string, File>(); n = 0; sends: string[] = []; phone!: FakePhone; failAt = -1;
  list = async (): Promise<Remote[]> => [...this.files].map(([id, f]) => ({ id, name: f.name, size: f.data.length, md5: signOf(f.data), mark: f.mark }));
  folder = async (name: string, parent: string, mark: Record<string, string>) => { const id = `d${this.n++}`; this.files.set(id, { name, parent, mark, data: '' }); return id; };
  rename = async (id: string, name: string) => { this.files.get(id)!.name = name; };
  send = async (uri: string, id: string, name: string, parent: string, mark: Record<string, string>) => { if (this.sends.length === this.failAt) { this.failAt = -1; throw new Error('connection reset'); } this.sends.push(name); const data = this.phone.read(uri); assert.ok(data !== undefined, uri); this.files.set(id || `f${this.n++}`, { name, parent, mark, data }); };
  get = async (id: string, uri: string, md5: string) => { const f = this.files.get(id)!; assert.equal(signOf(f.data), md5); this.phone.disk.set(uri, f.data); };
  trash = async (id: string) => { for (const [k, f] of [...this.files]) if (k === id || f.parent === id) this.files.delete(k); };
  names = () => [...this.files.values()].filter((f) => f.mark.kind === 'song').map((f) => f.name).sort();
}
interface Song { title: string; words: string; sounds: string[]; newer?: boolean }
class FakePhone implements Phone {
  disk = new Map<string, string>(); deleted = new Set<string>(); working = ''; net: 'yes' | 'offline' | 'wifi' = 'yes'; memory: Memory = { base: {}, gone: [] }; n = 0;
  read = (uri: string) => this.disk.get(uri);
  write(id: string, s: Song) { this.disk.set(`${id}/project.json`, JSON.stringify(s)); for (const x of s.sounds) if (!this.disk.has(`${id}/${x}`)) this.disk.set(`${id}/${x}`, `sound of ${x} `.repeat(3)); }
  song = (id: string): Song => JSON.parse(this.disk.get(`${id}/project.json`)!);
  ids = () => [...this.disk.keys()].filter((k) => k.endsWith('/project.json')).map((k) => k.split('/')[0]);
  songs = async (): Promise<Local[]> => this.ids().map((id) => ({ id, title: this.song(id).title, sign: signOf(this.disk.get(`${id}/project.json`)!), deleted: this.deleted.has(id), files: Object.fromEntries([...this.disk].filter(([k]) => k.startsWith(`${id}/`) && !k.endsWith('project.json') && !k.endsWith('.in')).map(([k, v]) => [k.slice(id.length + 1), v.length])) }));
  snapshot = async (id: string) => ({ uri: `${id}/project.json`, sign: signOf(this.disk.get(`${id}/project.json`)!) });
  fileUri = (id: string, path: string) => `${id}/${path}`; incoming = (id: string) => `${id}/project.in`;
  look = async (id: string) => { const s = JSON.parse(this.disk.get(`${id}/project.in`)!) as Song; if (s.newer) throw new Error('newer'); return { title: s.title, needs: s.sounds }; };
  accept = async (id: string, beside: boolean) => { const text = this.disk.get(`${id}/project.in`)!; this.disk.delete(`${id}/project.in`); if (!beside) { this.disk.set(`${id}/project.json`, text); return id; } const s = JSON.parse(text) as Song, to = `${id}x${this.n++}`; for (const x of s.sounds) this.disk.set(`${to}/${x}`, this.disk.get(`${id}/${x}`)!); this.disk.set(`${to}/project.json`, JSON.stringify({ ...s, title: `${s.title} (other phone)` })); return to; };
  open = (id: string) => this.working === id; allowed = () => this.net;
  run = async (d: FakeDrive) => { d.phone = this; return sync(d, this, this.memory, async (m) => { this.memory = structuredClone(m); }, () => {}); };
  titles = () => this.ids().map((id) => this.song(id).title).sort();
}
const start = async () => { const d = new FakeDrive(), a = new FakePhone(); a.write('s1', { title: 'One', words: 'la', sounds: ['audio/beat.wav', 'audio/voice.wav'] }); a.write('s2', { title: 'Two', words: 'li', sounds: [] }); await a.run(d); return { d, a }; };

test('who changed decides which way a song goes', () => {
  assert.deepEqual([verdict('a', 'a', undefined), verdict('a', undefined, undefined), verdict('a', undefined, 'a'), verdict(undefined, 'b', undefined), verdict('b', 'a', 'a'), verdict('a', 'b', 'a'), verdict('b', 'c', 'a'), verdict('b', 'c', undefined)], ['same', 'send', 'send', 'fetch', 'send', 'fetch', 'both', 'both']); assert.notEqual(signOf('ab'), signOf('ba'));
});
test('songs go up once, the project file last, and only what is new after that', async () => {
  const { d, a } = await start(); assert.deepEqual(d.sends, ['beat.wav', 'voice.wav', 'One.million', 'Two.million']); assert.deepEqual(d.names(), ['One', 'Two']); assert.equal([...d.files.values()].filter((f) => f.mark.kind === 'root').length, 1);
  d.sends = []; await a.run(d); assert.deepEqual(d.sends, []); a.write('s1', { title: 'One more', words: 'la la', sounds: ['audio/beat.wav', 'audio/voice.wav', 'audio/new.wav'] }); const r = await a.run(d); assert.deepEqual(d.sends, ['new.wav', 'One more.million']); assert.equal(r.sent, 1); assert.deepEqual(d.names(), ['One more', 'Two']);
});
test('after installing again every song comes back whole, also when the phone remembers nothing or only its notes', async () => {
  const { d, a } = await start(); for (const memory of [{ base: {}, gone: [] }, a.memory]) { const b = new FakePhone(); b.memory = structuredClone(memory); const r = await b.run(d); assert.equal(r.fetched, 2); assert.deepEqual(b.titles(), ['One', 'Two']); assert.equal(b.read('s1/audio/voice.wav'), a.read('s1/audio/voice.wav')); d.sends = []; await b.run(d); assert.deepEqual(d.sends, []); }
});
test('a change on one phone reaches the other, and a change on both keeps both', async () => {
  const { d, a } = await start(), b = new FakePhone(); await b.run(d); b.write('s1', { title: 'One', words: 'from b', sounds: ['audio/beat.wav', 'audio/b.wav'] }); await b.run(d); await a.run(d); assert.equal(a.song('s1').words, 'from b'); assert.ok(a.read('s1/audio/b.wav')); assert.ok(a.read('s1/audio/voice.wav'), 'nothing is erased');
  a.write('s1', { title: 'One', words: 'a again', sounds: ['audio/beat.wav', 'audio/a.wav'] }); await a.run(d); b.write('s1', { title: 'One', words: 'b again', sounds: ['audio/beat.wav'] }); const r = await b.run(d); assert.deepEqual(r.copies, ['One']); assert.deepEqual(b.titles(), ['One', 'One (other phone)', 'Two']); assert.equal(b.song('s1').words, 'b again');
  await b.run(d); await a.run(d); assert.deepEqual(a.titles(), ['One', 'One (other phone)', 'Two']); assert.equal(a.song('s1').words, 'b again'); d.sends = []; await a.run(d); await b.run(d); assert.deepEqual(d.sends, []);
});
test('a lost connection leaves Drive whole, and the next round goes on', async () => {
  const d = new FakeDrive(), a = new FakePhone(); a.write('s1', { title: 'One', words: 'la', sounds: ['audio/1.wav', 'audio/2.wav', 'audio/3.wav'] }); d.failAt = 2; await assert.rejects(a.run(d), /reset/); const b = new FakePhone(); await b.run(d); assert.deepEqual(b.titles(), [], 'half a song never comes'); await a.run(d); assert.deepEqual(d.sends, ['1.wav', '2.wav', '3.wav', 'One.million']); await b.run(d); assert.deepEqual(b.titles(), ['One']);
});
test('mobile data and flight mode are respected', async () => {
  const { d, a } = await start(); for (const net of ['wifi', 'offline'] as const) { a.net = net; a.write('s3', { title: 'Three', words: '', sounds: [] }); await assert.rejects(a.run(d), (e) => e instanceof Wait && e.why === net); } assert.deepEqual(d.names(), ['One', 'Two']);
});
test('deleting: kept in Drive while it is in Deleted, not brought to a new phone, and gone for good only when the user says so', async () => {
  const { d, a } = await start(); a.deleted.add('s2'); await a.run(d); assert.deepEqual(d.names(), ['One', 'Two']); const b = new FakePhone(); await b.run(d); assert.deepEqual(b.titles(), ['One']); a.deleted.delete('s2'); await a.run(d); await b.run(d); assert.deepEqual(b.titles(), ['One', 'Two']);
  // Erased on this phone by hand. A song that is only missing comes back instead.
  for (const k of [...a.disk.keys()]) if (k.startsWith('s2/')) a.disk.delete(k); a.memory.gone = ['s2']; await a.run(d); assert.deepEqual(d.names(), ['One']); assert.deepEqual(a.memory.gone, []); for (const k of [...a.disk.keys()]) a.disk.delete(k); await a.run(d); assert.deepEqual(a.titles(), ['One']);
});
test('the song that is open is not changed under the fingers, and one from a newer app is left alone', async () => {
  const { d, a } = await start(), b = new FakePhone(); await b.run(d); b.write('s1', { title: 'One', words: 'b', sounds: [] }); b.write('n1', { title: 'New', words: '', sounds: [], newer: true }); await b.run(d); a.working = 's1'; const r = await a.run(d); assert.equal(a.song('s1').words, 'la'); assert.deepEqual(r.skipped, ['New']); a.write('s1', { title: 'One', words: 'a', sounds: [] }); await a.run(d); assert.equal(b.song('s1').words, 'b'); a.working = ''; await a.run(d); assert.deepEqual(a.titles(), ['One', 'One (other phone)', 'Two']); assert.equal(a.disk.has('n1/project.json'), false);
});
test('a path from Drive can never leave the folder of the song', async () => {
  const { d } = await start(), evil = new FakePhone(); evil.write('e1', { title: 'Evil', words: '', sounds: ['../../settings.json'] }); await evil.run(d); const b = new FakePhone(); await b.run(d); assert.equal([...b.disk.keys()].some((k) => k.includes('..')), false);
});
test('problems are said in words', () => { assert.equal(explain('403 storageQuotaExceeded: x'), 'Your Google Drive is full'); assert.match(explain('403 accessNotConfigured: Google Drive API has not been used'), /not switched on/); assert.match(explain('UNREGISTERED_ON_API_CONSOLE'), /does not know this app/); assert.match(explain('Unable to resolve host "www.googleapis.com"'), /connection/); assert.match(explain('SIGN_IN'), /sign in/); });
