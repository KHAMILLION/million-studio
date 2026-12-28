// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { Directory, File, Paths } from 'expo-file-system';

import { addTake, songLength } from './edit';
import { engine, type InputKind, type Level } from './engine';
import { newId, parseProject, serialiseProject, type Asset, type Project } from './format';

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

export const assetUri = (p: Project) => (a: Asset) => new File(folder(p.id), ...a.file.split('/')).uri;

export async function saveProject(p: Project): Promise<void> {
  ensure(folder(p.id));
  await engine.writeTextSafely(new File(folder(p.id), 'project.json').uri, serialiseProject(p));
}

// While a take is being recorded, a small note lies beside the project. If the
// app or the phone dies, the note is still there next time, and the take is
// put back where it belongs.
interface OpenTake { id: string; file: string; startFrame: number; trackId?: string; delayMs?: number }
const takeNote = (id: string) => new File(folder(id), 'recording.json');

export async function beginTake(p: Project, take: OpenTake): Promise<void> {
  await saveProject(p); // a brand-new project must exist before its first take
  await engine.writeTextSafely(takeNote(p.id).uri, JSON.stringify(take));
}
export function endTake(p: Project): void {
  for (const f of [takeNote(p.id), new File(folder(p.id), 'recording.json.bak')]) if (f.exists) f.delete();
}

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
        r.project = addTake(r.project, { id: take.id, file: take.file, kind: 'recording', name: 'Rescued take', channels: wav.channels, frames: wav.frames, sampleRate: wav.sampleRate }, take.startFrame, delay, take.trackId);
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

export interface SongInfo { id: string; title: string; modifiedAt: string; frames: number; tracks: number; deletedAt?: string }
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
      found.push({ id, title: project.title, modifiedAt: project.modifiedAt, frames: songLength(project), tracks: project.tracks.length, deletedAt });
    } catch { /* an unreadable folder must not hide the others */ }
  }
  return found.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
}

const deletedNote = (id: string) => new File(folder(id), 'deleted.json');
/** Puts a song in the Deleted list. Nothing is erased yet. */
export const trashProject = (id: string): Promise<void> => engine.writeTextSafely(deletedNote(id).uri, JSON.stringify({ at: new Date().toISOString() }));
export function restoreProject(id: string): void {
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

export interface Version { name: string; at: string; note: string }
const versions = (id: string) => new Directory(folder(id), 'versions');
const VERSIONS_KEPT = 30;
export async function keepVersion(p: Project, note: string): Promise<void> {
  const d = ensure(versions(p.id)), at = new Date().toISOString();
  await engine.writeTextSafely(new File(d, `${at.replace(/[:.]/g, '-')}.json`).uri, JSON.stringify({ at, note, project: JSON.parse(serialiseProject(p)) }));
  for (const f of versionFiles(p.id).slice(VERSIONS_KEPT)) f.delete();
}
const versionFiles = (id: string): File[] => {
  const d = versions(id);
  return d.exists ? d.list().filter((f): f is File => f instanceof File && f.uri.endsWith('.json')).sort((a, b) => b.uri.localeCompare(a.uri)) : [];
};
export async function listVersions(id: string): Promise<Version[]> {
  const out: Version[] = [];
  for (const f of versionFiles(id)) try { const v = JSON.parse(await f.text()); out.push({ name: f.uri.split('/').pop()!, at: v.at, note: v.note }); } catch { /* skip a damaged one */ }
  return out;
}
export async function readVersion(id: string, name: string): Promise<Project> {
  return parseProject(JSON.stringify(JSON.parse(await new File(versions(id), name).text()).project)).project;
}

// ---- The shape of each sound, for drawing. Worked out once by the engine. ----

export const FRAMES_PER_PEAK = 480;
const shapes = new Map<string, Promise<string>>();
export function soundShape(p: Project, a: Asset): Promise<string> {
  const uri = assetUri(p)(a), known = shapes.get(uri);
  if (known) return known;
  const work = (async () => {
    const saved = new File(ensure(new Directory(folder(p.id), 'cache')), `${a.id}.peaks`);
    if (saved.exists) { const t = await saved.text(); if (t.length >= 2 * Math.floor(a.frames / FRAMES_PER_PEAK)) return t; }
    const t = await engine.peaks(uri, FRAMES_PER_PEAK);
    await engine.writeTextSafely(saved.uri, t);
    return t;
  })();
  work.catch(() => shapes.delete(uri));
  shapes.set(uri, work);
  return work;
}

// ---- The last session. Android may close an app at any moment, most of all
// on phones with little memory. This small note says where the user was. ----

export interface Session { projectId: string; position: number; tab: string; panel: string; trackId: string; zoom: number; at: string; tries?: number }
const sessionFile = () => new File(Paths.document, 'session.json');
export const saveSession = (s: Omit<Session, 'at'> & { at?: string }): Promise<void> => engine.writeTextSafely(sessionFile().uri, JSON.stringify({ ...s, at: new Date().toISOString() }));
export function clearSession(): void {
  for (const f of [sessionFile(), new File(Paths.document, 'session.json.bak')]) if (f.exists) f.delete();
}
export async function lastSession(): Promise<Session | null> {
  for (const f of [sessionFile(), new File(Paths.document, 'session.json.bak')])
    try {
      const s = JSON.parse(await f.text()) as Session;
      if (typeof s.projectId === 'string' && new File(folder(s.projectId), 'project.json').exists && !deletedNote(s.projectId).exists) return s;
    } catch { /* try the one before */ }
  return null;
}

// ---- Settings that belong to this phone, not to a song ----

export interface PhoneSettings {
  level?: Level;
  speakerDelayMs?: number; // measured by the delay test
  countInBars?: number;
  input?: InputKind; // the chosen microphone; left out: Android chooses
  clickVolume?: number; // 0 to 1
}
const settingsFile = () => new File(Paths.document, 'settings.json');
export async function loadSettings(): Promise<PhoneSettings> {
  try { return JSON.parse(await settingsFile().text()); } catch { return {}; }
}
export const saveSettings = (s: PhoneSettings) => engine.writeTextSafely(settingsFile().uri, JSON.stringify(s));
