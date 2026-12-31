// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { plainly } from './words.ts';

// Songs in the user's own Google Drive. This file only decides what goes where;
// how files are read and sent is handed in, so all of it can be tested alone.
//
// In Drive there is one folder "Million Studio", and in it one folder for each
// song with the same files as on the phone. Recordings never change, so each is
// sent once. The small project file, "Song name.million", goes last, so the song in Drive is always
// whole. Nothing is ever overwritten that was not seen here before: when a song
// was changed in two places, both are kept.

export interface Local { id: string; title: string; sign: string; deleted: boolean; files: Record<string, number> } // `files` without project.json
export interface Remote { id: string; name: string; size: number; md5: string; mark: Record<string, string> } // `mark`: what we wrote on it
export interface Drive {
  list: () => Promise<Remote[]>;
  folder: (name: string, parent: string, mark: Record<string, string>) => Promise<string>;
  rename: (id: string, name: string) => Promise<void>;
  send: (uri: string, id: string, name: string, parent: string, mark: Record<string, string>) => Promise<void>;
  get: (id: string, uri: string, md5: string) => Promise<void>;
  trash: (id: string) => Promise<void>;
}
export interface Phone {
  songs: () => Promise<Local[]>;
  /** A copy of the project file as it is right now, and its sign. */
  snapshot: (id: string) => Promise<{ uri: string; sign: string }>;
  fileUri: (id: string, path: string) => string;
  /** A place for a project file that is on its way in. */
  incoming: (id: string) => string;
  /** Reads what came in: the files it needs. Throws when this app cannot open it. */
  look: (id: string) => Promise<{ title: string; needs: string[] }>;
  /** Puts it in place. `beside`: as a second song. Returns the id of the song. */
  accept: (id: string, beside: boolean) => Promise<string>;
  /** Where the sounds of a second song go before it is accepted. */
  open: (id: string) => boolean; // is it being worked on right now?
  allowed: () => 'yes' | 'offline' | 'wifi'; // may something be sent right now?
}
export interface Memory { base: Record<string, string>; gone: string[] }
export type Verdict = 'same' | 'send' | 'fetch' | 'both';

/** What has to happen with one song. `base` is its sign when both sides were the same the last time. */
export function verdict(local: string | undefined, remote: string | undefined, base: string | undefined): Verdict {
  if (local === remote) return 'same';
  if (remote === undefined) return 'send';
  if (local === undefined) return 'fetch';
  return base === remote ? 'send' : base === local ? 'fetch' : 'both';
}
/** A short sign of a text. Another text has another sign. */
export function signOf(text: string): string {
  let a = 0x811c9dc5, b = 5381;
  for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193) >>> 0; b = (Math.imul(b, 33) + c) >>> 0; }
  return a.toString(36) + b.toString(36);
}
export class Wait extends Error { why: 'offline' | 'wifi'; constructor(why: 'offline' | 'wifi') { super(why); this.why = why; } }

export interface Progress { song: string; title: string; way: 'up' | 'down'; done: number; all: number }
export interface Outcome { sent: number; fetched: number; copies: string[]; skipped: string[] }
const ROOT = 'Million Studio';
/** The project file has the name of its song and our own ending. */
const safe = (title: string): string => title.replace(/[\\/:*?"<>|]/g, ' ').trim() || 'Song';
/** Drive marks may only be short. A long path is kept by its sign, and its name says the rest. */
const short = (path: string): string => (path.length <= 90 ? path : `#${signOf(path)}`);
const inside = (path: string): boolean => !!path && !/^[/\\]|^[a-z]+:|\\|(^|\/)\.\.?(\/|$)|\0/i.test(path);

export async function sync(drive: Drive, phone: Phone, memory: Memory, keep: (m: Memory) => Promise<void>, tell: (p: Progress | null) => void): Promise<Outcome> {
  const out: Outcome = { sent: 0, fetched: 0, copies: [], skipped: [] }, m: Memory = { base: { ...memory.base }, gone: [...memory.gone] };
  const may = () => { const a = phone.allowed(); if (a !== 'yes') throw new Wait(a); };
  may();
  const all = await drive.list(), songs = await phone.songs(), here = new Map(songs.map((s) => [s.id, s]));
  let root = all.find((f) => f.mark.kind === 'root')?.id ?? '';
  const folders = new Map(all.filter((f) => f.mark.kind === 'song').map((f) => [f.mark.song, f])), heads = new Map(all.filter((f) => f.mark.kind === 'project').map((f) => [f.mark.song, f]));
  const parts = (id: string) => all.filter((f) => f.mark.kind === 'file' && f.mark.song === id);

  // Erased for good on this phone, by the user: it goes to the bin of Drive, where it stays for 30 days more.
  for (const id of m.gone) if (!here.has(id) && folders.has(id)) { may(); await drive.trash(folders.get(id)!.id); folders.delete(id); heads.delete(id); }
  const dropped = new Set(m.gone); m.gone = [];

  const send = async (s: Local) => {
    let folder = folders.get(s.id);
    may();
    root ||= await drive.folder(ROOT, '', { kind: 'root' });
    if (!folder) { folder = { id: await drive.folder(s.title, root, { kind: 'song', song: s.id }), name: s.title, size: 0, md5: '', mark: {} }; folders.set(s.id, folder); } else if (folder.name !== s.title) await drive.rename(folder.id, s.title);
    const there = new Map(parts(s.id).map((f) => [f.mark.path, f])), work = Object.entries(s.files).filter(([path, size]) => size > 0 && there.get(short(path))?.size !== size);
    let done = 0;
    for (const [path] of work) {
      may(); tell({ song: s.id, title: s.title, way: 'up', done: done++, all: work.length + 1 });
      await drive.send(phone.fileUri(s.id, path), there.get(short(path))?.id ?? '', path.split('/').pop()!, folder.id, { kind: 'file', song: s.id, path: short(path) });
    }
    may(); tell({ song: s.id, title: s.title, way: 'up', done, all: work.length + 1 });
    // The song may have changed while its sounds were sent. What it is now goes up, and the sounds that came since go with the next round.
    const now = await phone.snapshot(s.id);
    await drive.send(now.uri, heads.get(s.id)?.id ?? '', `${safe(s.title)}.million`, folder.id, { kind: 'project', song: s.id, sign: now.sign, deleted: s.deleted ? '1' : '' });
    m.base[s.id] = now.sign; out.sent++;
    await keep(m);
  };
  const bring = async (id: string, head: Remote, beside: boolean) => {
    may(); tell({ song: id, title: folders.get(id)?.name ?? '', way: 'down', done: 0, all: 1 });
    await drive.get(head.id, phone.incoming(id), head.md5);
    let look;
    // A song from a newer app stays in Drive, untouched.
    try { look = await phone.look(id); } catch { out.skipped.push(folders.get(id)?.name ?? id); return false; }
    const there = new Map(parts(id).map((f) => [f.mark.path, f])), mine = here.get(id)?.files ?? {}, work = look.needs.filter((path) => inside(path) && (!there.has(short(path)) || mine[path] !== there.get(short(path))!.size));
    if (work.some((path) => !there.has(short(path)) && mine[path] === undefined)) { out.skipped.push(look.title); return false; }
    // Earlier versions come along, but no song waits for one.
    if (!beside) work.push(...[...there.keys()].filter((path) => /^versions\/[\w.-]+\.json$/.test(path) && mine[path] === undefined));
    let done = 0;
    for (const path of work) {
      const f = there.get(short(path));
      if (!f) continue;
      may(); tell({ song: id, title: look.title, way: 'down', done: done++, all: work.length });
      await drive.get(f.id, phone.fileUri(id, path), f.md5);
    }
    const now = await phone.accept(id, beside);
    if (beside) out.copies.push(look.title); else m.base[id] = head.mark.sign;
    out.fetched++;
    await keep(m);
    return now !== '';
  };

  try {
    for (const id of new Set([...here.keys(), ...heads.keys()])) {
      const s = here.get(id), head = heads.get(id), gone = head?.mark.deleted === '1';
      // What was put in Deleted elsewhere does not come to a phone that never had it.
      if (!s && (gone || dropped.has(id))) continue;
      if (phone.open(id) && head) { const v = verdict(s?.sign, head.mark.sign, m.base[id]); if (v === 'fetch' || v === 'both') continue; }
      const v = verdict(s?.sign, head?.mark.sign, m.base[id]);
      if (v === 'same') { m.base[id] = s!.sign; if (s!.deleted !== gone) await send(s!); else { const there = new Map(parts(id).map((f) => [f.mark.path, f.size])); if (Object.entries(s!.files).some(([p, size]) => size > 0 && there.get(short(p)) !== size)) await send(s!); } }
      else if (v === 'send') await send(s!);
      else if (v === 'fetch') await bring(id, head!, false);
      // Changed here and there since they last met: the other one comes in beside this one, and this one goes up.
      else if (await bring(id, head!, true) || out.skipped.length === 0) { m.base[id] = head!.mark.sign; await send(s!); }
    }
  } finally { tell(null); await keep(m); }
  return out;
}

/** Google's no, in words that help. */
export function explain(message: string): string {
  if (message.includes('SIGN_IN')) return 'Please sign in again';
  if (/storageQuotaExceeded/.test(message)) return 'Your Google Drive is full';
  if (/accessNotConfigured|SERVICE_DISABLED|has not been used/.test(message)) return 'The Google Drive API is not switched on in the Google setup yet';
  if (/UNREGISTERED|INVALID_AUDIENCE|INVALID_CLIENT|ServiceDisabled|unknown|DEVELOPER|BadAuthentication|UNKNOWN/i.test(message) && !/unknownhost/i.test(message)) return `Google does not know this app yet. The package name or the fingerprint in the Google setup may be different (${message.slice(0, 80)})`;
  if (/insufficient|PERMISSION|403/i.test(message)) return 'Google Drive refused. Please sign in again and allow access';
  if (/Unable to resolve|UnknownHost|timeout|timed out|connect|network|reset|abort|Stopped/i.test(message)) return 'The connection was lost. It goes on by itself later';
  return plainly(message);
}
