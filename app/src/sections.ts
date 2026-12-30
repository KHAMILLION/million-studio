// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

// The parts of a song, as they stand on the ruler: Intro, Verse, Chorus. Each
// one goes on until the next begins, and the last one until the song ends.

import { framesPerBar, setLoop, songLength } from './edit.ts';
import type { Project, SongPart } from './format.ts';
import { newId } from './format.ts';

export const PART_NAMES = ['Intro', 'Verse', 'Pre-chorus', 'Chorus', 'Hook', 'Bridge', 'Outro'];
export const partsOf = (p: Project): SongPart[] => p.parts ?? [];
/** Where a part ends. */
export const partEnd = (p: Project, x: SongPart): number => { const next = partsOf(p).find((q) => q.startFrame > x.startFrame); return next?.startFrame ?? Math.max(songLength(p), Math.round(x.startFrame + framesPerBar(p) * 4)); };
const put = (p: Project, list: SongPart[]): Project => { const { parts: _p, ...rest } = p; return list.length ? { ...rest, parts: [...list].sort((a, b) => a.startFrame - b.startFrame) } : rest; };
/** "Verse" becomes "Verse 2" when there is one before. */
export const partName = (p: Project, kind: string): string => { const n = partsOf(p).filter((x) => x.name.replace(/ \d+$/, '') === kind).length; return n && PART_NAMES.includes(kind) && kind !== 'Intro' && kind !== 'Outro' ? `${kind} ${n + 1}` : kind; };
/** Marks a part. One that already begins there gets the new name. */
export function addPart(p: Project, frame: number, name: string): { project: Project; id: string } {
  const at = Math.max(0, Math.round(frame)), same = partsOf(p).find((x) => Math.abs(x.startFrame - at) < 2400);
  if (same) return { id: same.id, project: renamePart(p, same.id, name) };
  const x: SongPart = { id: newId('s'), name, startFrame: at };
  return { id: x.id, project: put(p, [...partsOf(p), x]) };
}
export const renamePart = (p: Project, id: string, name: string): Project => put(p, partsOf(p).map((x) => (x.id === id ? { ...x, name } : x)));
export const removePart = (p: Project, id: string): Project => put(p, partsOf(p).filter((x) => x.id !== id));
/** Never past the ones beside it. */
export function movePart(p: Project, id: string, frame: number): Project {
  const all = partsOf(p), i = all.findIndex((x) => x.id === id);
  if (i < 0) return p;
  const gap = Math.round(framesPerBar(p) / 4), low = i ? all[i - 1].startFrame + gap : 0, high = all[i + 1] ? all[i + 1].startFrame - gap : Infinity;
  return put(p, all.map((x) => (x.id === id ? { ...x, startFrame: Math.max(low, Math.min(high, Math.round(frame))) } : x)));
}
export const loopPart = (p: Project, x: SongPart): Project => setLoop(p, { on: true, start: x.startFrame, end: partEnd(p, x) });
/** What a part is coloured like: its kind, without the number. */
export const kindOfPart = (name: string): string => name.replace(/ \d+$/, '');
