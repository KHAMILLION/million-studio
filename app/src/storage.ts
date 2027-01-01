// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { learn, unheard } from './mods';
import { Directory, File, Paths } from 'expo-file-system';

import type { Preset } from './effects';
import { addFix, addRounds, addTake, isMade, songLength, unusedSounds } from './edit';
import { signOf, type Local, type Phone } from './cloud';
import { afterWrites, engine, type InputKind, type Level } from './engine';
import { newId, parseProject, serialiseProject, type Asset, type Project } from './format';
import type { Own } from './ready';
import { soundTracks } from './routes';
import { sungUri, toListenTo } from './tune';

// Where things live on the phone. Each project is one ordinary folder:
//   projects/<id>/project.json   the song (project.json.bak is the version before)
//   projects/<id>/audio/         imported beats and recordings
//   projects/<id>/exports/       finished songs
const root = () => new Directory(Paths.document, 'projects');
const folder = (id: string) => new Directory(root(), id);

function ensure(d: Directory): Directory {
  if (!d.exists) d.create({ intermediates: true, idempotent: true });
  return d;
}

/** The address of a song's cover, or nothing when it has none. */
export const coverUri = (p: Pick<Project, 'id' | 'cover'>): string => (p.cover ? new File(folder(p.id), ...p.cover.split('/')).uri : '');
/** Makes a picture the cover of a song. Every version of the song shows it. */
export async function setCover(p: Project, picture: string): Promise<Project> {
  const cover = `cover/${newId('i')}.jpg`;
  await engine.makeCover(picture, new File(ensure(new Directory(folder(p.id), 'cover')), cover.split('/')[1]).uri);
  return changeCover(p, cover);
}
export async function changeCover(p: Project, cover?: string): Promise<Project> {
  const next = { ...p, cover }, old = p.cover;
  await saveProject(next, true);
  if (old) { const f = new File(folder(p.id), ...old.split('/')); if (f.exists) f.delete(); }
  return next;
}

export const assetUri = (p: Project) => (a: Asset) => new File(folder(p.id), ...a.file.split('/')).uri;

let written = 0;
/** Counts everything that was written, so the copy in Drive knows when there is something new. */
export const writes = (): number => written;
/** `quiet`: the music did not change, so the song does not move up in the list. */
export async function saveProject(p: Project, quiet = false): Promise<void> {
  written++;
  ensure(folder(p.id));
  await engine.writeTextSafely(new File(folder(p.id), 'project.json').uri, serialiseProject(p, quiet ? null : undefined));
}

// While a take is being recorded, a small note lies beside the project. If the
// app or the phone dies, the note is still there next time, and the take is
// put back where it belongs.
interface OpenTake { id: string; file: string; startFrame: number; trackId?: string; delayMs?: number; /** Length of the part that came round while it was recorded. */ round?: number; /** The line that was sung again. */ part?: { start: number; end: number } }
const takeNote = (id: string) => new File(folder(id), 'recording.json');

export async function beginTake(p: Project, take: OpenTake): Promise<void> {
  await saveProject(p); // a brand-new project must exist before its first take
  await engine.writeTextSafely(takeNote(p.id).uri, JSON.stringify(take));
}
export function endTake(p: Project): void {
  for (const f of [takeNote(p.id), new File(folder(p.id), 'recording.json.bak')]) if (f.exists) f.delete();
}

// While a song is worked on, its file always has the newest state, so nothing
// is lost when the app or the phone dies. The state it had when it was last
// saved by the user lies beside it, and comes back when they discard.
export interface Before { project: Project; /** The song was made just now and never saved. */ born?: boolean }
const beforeFile = (id: string) => new File(folder(id), 'before.json');
export const isUnsaved = (id: string): boolean => beforeFile(id).exists;
export const keepBefore = (b: Before): Promise<void> => { ensure(folder(b.project.id)); return engine.writeTextSafely(beforeFile(b.project.id).uri, JSON.stringify({ born: b.born, project: JSON.parse(serialiseProject(b.project, null)) })); };
export async function readBefore(id: string): Promise<Before | null> {
  for (const f of [beforeFile(id), new File(folder(id), 'before.json.bak')]) if (f.exists) try { const b = JSON.parse(await f.text()); return { born: b.born, project: parseProject(JSON.stringify(b.project)).project }; } catch { /* try the one before */ }
  return null;
}
export const dropBefore = (id: string): Promise<void> => afterWrites(() => { for (const f of [beforeFile(id), new File(folder(id), 'before.json.bak')]) if (f.exists) f.delete(); });

// Recordings of changes that were discarded stay a while, so that Undo can
// bring them back. They go when the song is opened the next time.
const goneNote = (id: string) => new File(folder(id), 'discarded.json');
export const noteDiscarded = (id: string, files: string[]): Promise<void> => engine.writeTextSafely(goneNote(id).uri, JSON.stringify(files));
export async function sweepDiscarded(p: Project): Promise<void> {
  const note = goneNote(p.id);
  if (!note.exists) return;
  try {
    const used = new Set([p, ...(await Promise.all((await listVersions(p.id)).map((v) => readVersion(p.id, v.name)))), (await readBefore(p.id))?.project].flatMap((x) => x?.assets.map((a) => a.file) ?? []));
    for (const file of JSON.parse(await note.text()) as string[]) if (/^audio\/[\w-]+\.wav$/.test(file) && !used.has(file)) { const id = file.slice(6, -4); for (const f of [new File(folder(p.id), 'audio', `${id}.wav`), new File(folder(p.id), 'cache', `${id}.shape`)]) if (f.exists) f.delete(); }
  } catch { return; }
  forgetDiscarded(p.id);
}
export const forgetDiscarded = (id: string): void => { for (const f of [goneNote(id), new File(folder(id), 'discarded.json.bak')]) if (f.exists) f.delete(); };

/** Opens a project and rescues a take that was cut short by a crash. */
export async function openProject(id: string): Promise<{ project: Project; warnings: string[] }> {
  const r = await readProject(id), note = takeNote(id);
  if (!note.exists) return r;
  try {
    const take = JSON.parse(await note.text()) as OpenTake;
    if (!r.project.assets.some((a) => a.file === take.file)) {
      const wav = await engine.inspectWav(new File(folder(id), ...take.file.split('/')).uri);
      if (wav.frames > 0) {
        const delay = take.delayMs ?? (await loadSettings()).speakerDelayMs ?? 0;
        const asset: Asset = { id: take.id, file: take.file, kind: 'recording', name: 'Rescued take', channels: wav.channels, frames: wav.frames, sampleRate: wav.sampleRate };
        r.project = take.part && take.trackId && r.project.tracks.some((t) => t.id === take.trackId) ? addFix(r.project, asset, take.startFrame, take.part, delay, take.trackId) : take.round ? addRounds(r.project, asset, { start: take.startFrame, length: take.round }, delay, r.project.assets.filter((a) => a.kind === 'recording').length + 1, take.trackId) : addTake(r.project, asset, take.startFrame, delay, take.trackId);
        await saveProject(r.project);
        r.warnings.push('The app was closed while you were recording. Your take is saved and back in its place.');
      }
    }
  } catch { r.warnings.push('An interrupted recording could not be rescued.'); }
  endTake(r.project);
  return r;
}

async function readProject(id: string): Promise<{ project: Project; warnings: string[] }> {
  const main = new File(folder(id), 'project.json'), backup = new File(folder(id), 'project.json.bak');
  try {
    return parseProject(await main.text());
  } catch (error) {
    if (!backup.exists) throw error;
    const r = parseProject(await backup.text());
    return { ...r, warnings: [...r.warnings, 'The latest save was damaged, so the one before it was opened.'] };
  }
}

export interface SongInfo { id: string; title: string; modifiedAt: string; frames: number; tracks: number; bpm: number; cover: string; deletedAt?: string }
/** Songs, newest first. Deleted ones are kept for 30 days in their own list. */
export async function listProjects(deleted = false): Promise<SongInfo[]> {
  const found: SongInfo[] = [];
  for (const d of ensure(root()).list()) {
    if (!(d instanceof Directory)) continue;
    const id = d.uri.replace(/\/$/, '').split('/').pop()!;
    try {
      const note = deletedNote(id), deletedAt = note.exists ? String(JSON.parse(await note.text()).at) : undefined;
      if (deletedAt && Date.now() - Date.parse(deletedAt) > 30 * 86400e3) { d.delete(); continue; }
      if (!!deletedAt !== deleted) continue;
      const { project } = await readProject(id);
      found.push({ id, title: project.title, modifiedAt: project.modifiedAt, frames: songLength(project), tracks: soundTracks(project).length, bpm: project.tempoMap[0].bpm, cover: coverUri(project), deletedAt });
    } catch { /* an unreadable folder must not hide the others */ }
  }
  return found.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
}

const deletedNote = (id: string) => new File(folder(id), 'deleted.json');
/** Puts a song in the Deleted list. Nothing is erased yet. */
export const trashProject = (id: string): Promise<void> => { written++; return engine.writeTextSafely(deletedNote(id).uri, JSON.stringify({ at: new Date().toISOString() })); };
export function restoreProject(id: string): void {
  written++;
  for (const f of [deletedNote(id), new File(folder(id), 'deleted.json.bak')]) if (f.exists) f.delete();
}
/** Erases a song and its recordings for good. */
export function deleteProject(id: string): void {
  const d = folder(id);
  if (d.exists) d.delete();
}

export function deleteFile(uri: string): void {
  const f = new File(uri);
  if (f.exists) f.delete();
}

export function newAudioFile(p: Project): { id: string; file: string; uri: string } {
  const id = newId('a');
  ensure(new Directory(folder(p.id), 'audio'));
  return { id, file: `audio/${id}.wav`, uri: new File(folder(p.id), 'audio', `${id}.wav`).uri };
}

/** A sound that is only tried. Four places are used in turn, so nothing piles up. From 1000 on it is four others, for the tools, so nobody writes into what is being heard. */
export function roughFile(p: Project, n: number): string {
  ensure(new Directory(folder(p.id), 'cache'));
  return new File(folder(p.id), 'cache', `try${(n >= 1000 ? 4 : 0) + (n % 4)}.wav`).uri;
}

/** A pad that was heard keeps its sound for the next touch. These places are its own, so nothing that is only tried takes them away. */
export const PAD_PLACES = 24;
/** How often the room for such things was emptied. */
export let emptied = 0;
export function padFile(p: Project, n: number): string {
  ensure(new Directory(folder(p.id), 'cache'));
  return new File(folder(p.id), 'cache', `pad${n % PAD_PLACES}.wav`).uri;
}

export type ExportType = 'wav' | 'aiff' | 'mp3' | 'm4a';
const clean = (s: string) => s.replace(/[^\p{L}\p{N} _-]/gu, '').trim();
export function exportFile(p: Project, type: ExportType = 'wav', part = ''): { uri: string; name: string } {
  const safe = [clean(p.title) || 'Song', clean(part)].filter(Boolean).join(' - ');
  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-');
  const name = `${safe} ${stamp}.${type}`;
  return { uri: new File(ensure(new Directory(folder(p.id), 'exports')), name).uri, name };
}

// ---- Earlier versions of a song. Sound files are never changed or deleted by
// editing, so a version is only the small project file. ----

export interface Version { name: string; at: string; note: string; title?: string; frames: number }
const versions = (id: string) => new Directory(folder(id), 'versions');
const VERSIONS_KEPT = 30;
export async function keepVersion(p: Project, note: string, title?: string): Promise<void> {
  const d = ensure(versions(p.id));
  let when = Date.now(), at = '', file: File;
  do { at = new Date(when++).toISOString(); file = new File(d, `${at.replace(/[:.]/g, '-')}.json`); } while (file.exists);
  await engine.writeTextSafely(file.uri, JSON.stringify({ at, note, ...(title ? { title } : {}), project: JSON.parse(serialiseProject(p, null)) }));
  // Versions the user gave a name are never thrown away.
  for (const v of (await listVersions(p.id)).slice(VERSIONS_KEPT)) if (!v.title) deleteVersion(p.id, v.name);
}
const versionFiles = (id: string): File[] => {
  const d = versions(id);
  return d.exists ? d.list().filter((f): f is File => f instanceof File && f.uri.endsWith('.json')).sort((a, b) => b.uri.localeCompare(a.uri)) : [];
};
export async function listVersions(id: string): Promise<Version[]> {
  const out: Version[] = [];
  for (const f of versionFiles(id)) try { const v = JSON.parse(await f.text()); out.push({ name: f.uri.split('/').pop()!, at: v.at, note: v.note, title: v.title, frames: songLength(v.project) }); } catch { /* skip a damaged one */ }
  return out;
}
export async function renameVersion(id: string, name: string, title: string): Promise<void> {
  const f = new File(versions(id), name);
  await engine.writeTextSafely(f.uri, JSON.stringify({ ...JSON.parse(await f.text()), title }));
}
export function deleteVersion(id: string, name: string): void {
  for (const n of [name, `${name}.bak`]) { const f = new File(versions(id), n); if (f.exists) f.delete(); }
}
/** A second, independent song with the same recordings. Its versions stay with the first one. */
export async function copyProject(id: string): Promise<string> {
  const { project } = await readProject(id), copy: Project = { ...project, id: newId('p'), title: `${project.title} copy`, createdAt: new Date().toISOString() };
  ensure(folder(copy.id));
  for (const part of ['audio', 'cover']) { const d = new Directory(folder(id), part); if (d.exists) await d.copy(new Directory(folder(copy.id), part)); }
  await saveProject(copy);
  return copy.id;
}
/** Erases made sounds that neither the song nor any of its versions uses. */
export async function tidySounds(p: Project): Promise<Project> {
  if (!p.assets.some(isMade)) return p;
  const others = await Promise.all((await listVersions(p.id)).map((v) => readVersion(p.id, v.name))), gone = unusedSounds(p, others);
  if (!gone.length) return p;
  const next = { ...p, assets: p.assets.filter((a) => !gone.includes(a)) };
  await saveProject(next, true);
  for (const a of gone) for (const f of [new File(folder(p.id), ...a.file.split('/')), new File(folder(p.id), 'cache', `${a.id}.shape`), new File(folder(p.id), 'cache', `${a.id}.pitch`)]) if (f.exists) f.delete();
  return next;
}
export async function readVersion(id: string, name: string): Promise<Project> {
  return parseProject(JSON.stringify(JSON.parse(await new File(versions(id), name).text()).project)).project;
}

// ---- The shape of each sound, for drawing. Worked out once by the engine. ----

export const FRAMES_PER_PEAK = 240;
const shapes = new Map<string, Promise<string>>();
/** Where the shape of a sound is written down. */
export const shapeFile = (p: Project, a: Asset): string => new File(folder(p.id), 'cache', `${a.id}.shape`).uri;
export function soundShape(p: Project, a: Asset): Promise<string> {
  const uri = assetUri(p)(a), known = shapes.get(uri);
  if (known) return known;
  const work = (async () => {
    const saved = new File(ensure(new Directory(folder(p.id), 'cache')), `${a.id}.shape`);
    if (saved.exists) { const t = await saved.text(); if (t.length >= 2 * Math.floor(a.frames / FRAMES_PER_PEAK)) return t; }
    const t = await engine.peaks(uri, FRAMES_PER_PEAK);
    await engine.writeTextSafely(saved.uri, t);
    const old = new File(folder(p.id), 'cache', `${a.id}.peaks`); // from versions before 0.5
    if (old.exists) old.delete();
    return t;
  })();
  work.catch(() => shapes.delete(uri));
  shapes.set(uri, work);
  return work;
}

const listening = new Map<string, Promise<unknown>>();
/** Finds the notes in every tuned recording that was not listened to yet. Each one only once, and never two at a time. */
/** Looks at the sounds that modulators follow, so their movement is known before the song plays. True when something was new. */
export async function hearMods(p: Project): Promise<boolean> {
  const all = unheard(p);
  for (const id of all) { const a = p.assets.find((x) => x.id === id); if (!a) { learn(id, []); continue; } const t = await soundShape(p, a), out: number[] = []; for (let i = 0; i < t.length; i += 2) out.push((parseInt(t.slice(i, i + 2), 16) || 0) / 255); learn(id, out); }
  return all.length > 0;
}
export async function findNotes(p: Project, begun?: () => void, all: Asset[] = toListenTo(p)): Promise<void> {
  await hearMods(p);
  for (const a of all) {
    const uri = assetUri(p)(a), kept = sungUri(a, uri);
    ensure(new Directory(folder(p.id), 'cache'));
    if (new File(kept).exists) continue;
    const old = new File(kept.replace('.3.pitch', '.pitch')); if (old.exists) old.delete();
    begun?.();
    if (!listening.has(kept)) listening.set(kept, engine.findPitch(uri, kept).finally(() => listening.delete(kept)));
    await listening.get(kept);
  }
}

// ---- The last session. Android may close an app at any moment, most of all
// on phones with little memory. This small note says where the user was. ----

export interface Session { projectId: string; position: number; tab: string; panel: string; trackId: string; zoom: number; at: string; tries?: number; version?: string }
/** Where the released song to compare with is kept. Only on this phone, and never in a song or a backup. */
export function releasedFile(name = `${Date.now().toString(36)}.wav`): string { const d = ensure(new Directory(Paths.document, 'released')); return new File(d, name).uri; }
export function forgetReleased(keep = ''): void { const d = new Directory(Paths.document, 'released'); if (d.exists) for (const f of d.list()) if (f instanceof File && f.name !== keep) f.delete(); }
/** The user's own sounds, for every song on this phone. */
export const libraryFile = (name: string): string => new File(ensure(new Directory(Paths.document, 'library')), name).uri;
export function forgetLibrary(name: string): void { const f = new File(libraryFile(name)); if (f.exists) f.delete(); }
export async function copyFile(from: string, to: string): Promise<void> { await new File(from).copy(new File(to)); }
const sessionFile = () => new File(Paths.document, 'session.json');
export const saveSession = (s: Omit<Session, 'at'> & { at?: string }): Promise<void> => engine.writeTextSafely(sessionFile().uri, JSON.stringify({ ...s, at: new Date().toISOString() }));
export function clearSession(): void {
  const gone = () => { for (const f of [sessionFile(), new File(Paths.document, 'session.json.bak')]) if (f.exists) f.delete(); };
  gone();
  void afterWrites(gone); // a note that was still being written must not come back
}
export async function lastSession(): Promise<Session | null> {
  for (const f of [sessionFile(), new File(Paths.document, 'session.json.bak')])
    try {
      const s = JSON.parse(await f.text()) as Session;
      if (typeof s.projectId === 'string' && new File(folder(s.projectId), 'project.json').exists && !deletedNote(s.projectId).exists) return s;
    } catch { /* try the one before */ }
  return null;
}

// ---- Room on the phone ----

const each = (id?: string): Directory[] => (id ? [folder(id)] : root().exists ? root().list().filter((x): x is Directory => x instanceof Directory) : []);
/** Bytes used by one song, or by all of them. */
export const sizeOf = (id?: string): number => each(id).reduce((sum, d) => sum + (d.exists ? d.size ?? 0 : 0), 0);
/** Clears finished exports and what the app worked out for itself. It makes the second kind again when it needs it. */
export async function tidyFiles(id?: string): Promise<void> {
  emptied++;
  await afterWrites(() => { for (const d of each(id)) for (const name of ['exports', 'cache']) { const x = new Directory(d, name); if (x.exists) x.delete(); } });
}

// ---- Songs in one file, to keep somewhere else ----

// ---- The same songs in the user's own Google Drive, see cloud.ts ----

const incomingFile = (id: string) => new File(ensure(new Directory(Paths.cache, 'cloud')), `${id}.json`);
const nameOf = (d: Directory): string => d.uri.replace(/\/$/, '').split('/').pop()!;
const read = async (id: string): Promise<string> => new File(folder(id), 'project.json').text();
/** `busy`: a song that is open, whose newest state is not in its file. */
export const cloudPhone = (open: (id: string) => boolean, allowed: Phone['allowed']): Phone => ({
  songs: async () => {
    const out: Local[] = [];
    for (const d of ensure(root()).list()) {
      if (!(d instanceof Directory)) continue;
      const id = nameOf(d);
      try { const text = await read(id), { project } = parseProject(text), { 'project.json': _p, 'deleted.json': _d, 'before.json': _b, 'discarded.json': _g, ...files } = await engine.filesIn(d.uri); out.push({ id, title: project.title, sign: signOf(text), deleted: deletedNote(id).exists, files }); } catch { /* a damaged song does not go up over a good one */ }
    }
    return out;
  },
  snapshot: async (id) => { const text = await afterWrites(() => read(id)), copy = cloudNote(`${id}.out.json`); parseProject(text); await engine.writeTextSafely(copy.uri, text); return { uri: copy.uri, sign: signOf(text) }; },
  fileUri: (id, path) => { if (!/^[\w-]+$/.test(id)) throw new Error('This song is damaged'); return new File(folder(id), ...path.split('/')).uri; },
  incoming: (id) => { if (!/^[\w-]+$/.test(id)) throw new Error('This song is damaged'); return incomingFile(id).uri; },
  look: async (id) => { const { project: p } = parseProject(await incomingFile(id).text()); if (p.id !== id) throw new Error('This song is damaged'); return { title: p.title, needs: [...p.assets.map((a) => a.file), ...(p.cover ? [p.cover] : [])] }; },
  accept: async (id, beside) => {
    const text = await incomingFile(id).text(), { project } = parseProject(text);
    ensure(folder(id));
    if (!beside) {
      const old = await readProject(id).catch(() => null);
      if (old) await keepVersion(old.project, 'Before the change from another phone');
      await engine.writeTextSafely(new File(folder(id), 'project.json').uri, text);
      return id;
    }
    const copy: Project = { ...project, id: newId('p'), title: `${project.title} (other phone)` };
    ensure(folder(copy.id));
    for (const path of [...project.assets.map((a) => a.file), ...(project.cover ? [project.cover] : [])]) { const from = new File(folder(id), ...path.split('/')), names = path.split('/'); if (!from.exists) continue; ensure(new Directory(folder(copy.id), ...names.slice(0, -1))); await from.copy(new File(folder(copy.id), ...names)); }
    await saveProject(copy, true);
    return copy.id;
  },
  open, allowed,
});
/** A small file of our own on its way to or from Drive. */
export const cloudNote = (name: string): File => new File(ensure(new Directory(Paths.cache, 'cloud')), name);

export const backupFile = (title: string, what = new Date().toISOString().slice(0, 10)): { uri: string; name: string } => { const name = `${clean(title) || 'Songs'} ${what}.million`; return { uri: new File(ensure(new Directory(Paths.cache, 'backup')), name).uri, name }; };
/** Every song with its recordings, covers and versions, and the presets of one's own. */
export async function packSongs(ids: string[], uri: string, presets: Preset[]): Promise<void> {
  await afterWrites(() => engine.packFolders(ids.map((id) => folder(id).uri), JSON.stringify({ app: 'million-studio', kind: 'backup', version: 1, at: new Date().toISOString(), songs: ids, presets }), uri));
}
/**
 * Puts the songs of a backup beside those on the phone. A song that is here
 * already, just as it is in the backup, is left alone. One that was changed
 * since comes in as a second song, so nothing is ever overwritten.
 */
export async function openBackup(source: string): Promise<{ added: number; same: number; presets: Preset[]; first: string; /** A song whose sounds are not in the file, but in Google Drive. */ loose?: { id: string; title: string } }> {
  const temp = new Directory(Paths.cache, 'unpacked');
  try {
    let note: { app?: string; presets?: Preset[]; loose?: string };
    try { note = JSON.parse(await engine.unpackFolders(source, temp.uri)); } catch (e) { if (e instanceof SyntaxError) throw new Error('This is not a Million Studio project'); throw e; }
    if (note.app !== 'million-studio') throw new Error('This is not a Million Studio project');
    if (note.loose) {
      let project: Project;
      try { project = parseProject(note.loose).project; } catch { throw new Error('This is not a Million Studio project'); }
      return { added: 0, same: 0, presets: [], first: '', loose: { id: project.id, title: project.title } };
    }
    const songs = new Directory(temp, 'songs');
    let added = 0, same = 0, first = '';
    for (const d of songs.exists ? songs.list() : []) {
      if (!(d instanceof Directory)) continue;
      const { project } = parseProject(await new File(d, 'project.json').text());
      if (!/^[\w-]+$/.test(project.id)) throw new Error('This file is damaged');
      let id = project.id, title = project.title;
      if (folder(id).exists) {
        const here = await readProject(id).catch(() => null);
        if (here && here.project.modifiedAt === project.modifiedAt) { if (deletedNote(id).exists) { restoreProject(id); added++; first ||= id; } else { same++; first ||= id; } continue; }
        id = newId('p'); title = `${project.title} (copy)`;
      }
      ensure(root());
      await d.copy(folder(id));
      if (id !== project.id) await saveProject({ ...project, id, title }, true);
      restoreProject(id);
      added++; first ||= id;
    }
    return { added, same, presets: note.presets ?? [], first };
  } finally { if (temp.exists) temp.delete(); }
}

// ---- Settings that belong to this phone, not to a song ----

/** The artist who uses this phone. `kind` is from before several could be picked. */
export interface Artist { name: string; age?: string; kind?: string; kinds?: string[]; photo?: string }
export const kindsOf = (a: Artist | undefined): string[] => a?.kinds ?? (a?.kind ? [a.kind] : []);
const profile = () => new Directory(Paths.document, 'profile');
export const photoUri = (name: string): string => new File(profile(), name).uri;
/** Keeps a square copy of a picture as the photo of the artist. The one before goes when the new one is saved. */
export async function makePhoto(picture: string): Promise<string> { const name = `${newId('i')}.jpg`; await engine.makeCover(picture, new File(ensure(profile()), name).uri, 512); return name; }
export function tidyPhotos(keep = ''): void { const d = profile(); if (d.exists) for (const f of d.list()) if (f instanceof File && f.name !== keep) f.delete(); }

/** The picture of the Google account. It lies apart from the photo of the artist. */
const account = () => new Directory(Paths.document, 'account');
export const faceUri = (name: string): string => new File(account(), name).uri;
export const newFace = (): { name: string; uri: string } => { const name = `${newId('i')}.jpg`; return { name, uri: new File(ensure(account()), name).uri }; };
export function tidyFaces(keep = ''): void { const d = account(); if (d.exists) for (const f of d.list()) if (f instanceof File && f.name !== keep) f.delete(); }

export interface PhoneSettings {
  level?: Level;
  speakerDelayMs?: number; // measured by the delay test
  countInBars?: number;
  leadBars?: number; // this many bars of the song are heard before a recording begins
  glass?: boolean; // left out: on, where the phone can do it
  latch?: boolean; // while moves are written, a knob stays where it was left until the song stops
  hear?: boolean; // who sings hears himself, with a wire in the phone
  hearDb?: number;
  input?: InputKind; // the chosen microphone; left out: the one of the phone
  clickVolume?: number; // 0 to 1
  clickSound?: string; // the metronome, see CLICKS in studio.ts
  chains?: Preset[]; // effect chains of one's own
  own?: Record<string, Own[]>; // ready settings of one's own, by tool
  loved?: string[]; // starred units and presets
  recent?: string[]; // units, the last one first
  me?: Artist; // only on this phone
  seen?: string; // the greetings that were seen, see greeting.ts
  released?: { name: string; file: string; frames: number; lufs: number; tone: { low: number; body: number; clear: number; air: number; sides: number; punch: number } }; // a song somebody else released, to compare with
  brought?: { id: string; name: string; file: string; frames: number; channels: number; bpm?: number; group?: string }[]; // the sound library: what somebody brought along
  clock?: string; // how the studio's clock counts
  cloud?: { account: string; mobile?: boolean; at?: string; base: Record<string, string>; gone: string[]; face?: string }; // the user's own Google Drive, once signed in
}
const settingsFile = () => new File(Paths.document, 'settings.json');
export async function loadSettings(): Promise<PhoneSettings> {
  try { return JSON.parse(await settingsFile().text()); } catch { return {}; }
}
export const saveSettings = (s: PhoneSettings) => engine.writeTextSafely(settingsFile().uri, JSON.stringify(s));
