// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { Directory, File, Paths } from 'expo-file-system';

import { engine, type Level } from './engine';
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

export async function openProject(id: string): Promise<{ project: Project; warnings: string[] }> {
  const main = new File(folder(id), 'project.json'), backup = new File(folder(id), 'project.json.bak');
  try {
    return parseProject(await main.text());
  } catch (error) {
    if (!backup.exists) throw error;
    const r = parseProject(await backup.text());
    return { ...r, warnings: [...r.warnings, 'The latest save was damaged, so the one before it was opened.'] };
  }
}

export async function listProjects(): Promise<{ id: string; title: string; modifiedAt: string }[]> {
  const found = [];
  for (const d of ensure(root()).list()) {
    if (!(d instanceof Directory)) continue;
    const id = d.uri.replace(/\/$/, '').split('/').pop()!;
    try {
      const { project } = await openProject(id);
      found.push({ id, title: project.title, modifiedAt: project.modifiedAt });
    } catch { /* an unreadable folder must not hide the others */ }
  }
  return found.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
}

export function deleteProject(id: string): void {
  const d = folder(id);
  if (d.exists) d.delete();
}

export function newAudioFile(p: Project): { id: string; file: string; uri: string } {
  const id = newId('a');
  ensure(new Directory(folder(p.id), 'audio'));
  return { id, file: `audio/${id}.wav`, uri: new File(folder(p.id), 'audio', `${id}.wav`).uri };
}

export function exportFile(p: Project): { uri: string; name: string } {
  const safe = p.title.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'Song';
  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-');
  const name = `${safe} ${stamp}.wav`;
  return { uri: new File(ensure(new Directory(folder(p.id), 'exports')), name).uri, name };
}

// ---- Settings that belong to this phone, not to a song ----

export interface PhoneSettings {
  level?: Level;
  speakerDelayMs?: number; // measured by the delay test
}
const settingsFile = () => new File(Paths.document, 'settings.json');
export async function loadSettings(): Promise<PhoneSettings> {
  try { return JSON.parse(await settingsFile().text()); } catch { return {}; }
}
export const saveSettings = (s: PhoneSettings) => engine.writeTextSafely(settingsFile().uri, JSON.stringify(s));
