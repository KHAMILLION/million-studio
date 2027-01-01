// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

// The parts of a song, as they stand on the ruler: Intro, Verse, Chorus. They
// behave like clips: they are moved and pulled at their ends, there may be room
// between them, and one that is put on another cuts what is under it.

import { framesPerBar, framesPerBeat, setLoop } from './edit.ts';
import type { Project, SongPart } from './format.ts';
import { newId } from './format.ts';

export const PART_NAMES = ['Intro', 'Verse', 'Pre-chorus', 'Chorus', 'Hook', 'Bridge', 'Outro'];
export const partsOf = (p: Project): SongPart[] => p.parts ?? [];
/** Where a part ends. */
export const partEnd = (x: SongPart): number => x.startFrame + x.lengthFrames;
const put = (p: Project, list: SongPart[]): Project => { const { parts: _p, ...rest } = p; return list.length ? { ...rest, parts: [...list].sort((a, b) => a.startFrame - b.startFrame) } : rest; };
/** Puts a part down. What lies under it makes room; a part it falls into goes on behind it. */
function lay(p: Project, x: SongPart): Project {
  const from = x.startFrame, to = partEnd(x), least = framesPerBeat(p) / 2;
  const rest = partsOf(p).filter((q) => q.id !== x.id).flatMap((q) => {
    const end = partEnd(q);
    if (end <= from || q.startFrame >= to) return [q];
    return [{ ...q, lengthFrames: from - q.startFrame }, { ...q, id: q.startFrame < from ? newId('s') : q.id, startFrame: to, lengthFrames: end - to }].filter((y) => y.lengthFrames >= least);
  });
  return put(p, [...rest, x]);
}
/** "Verse" becomes "Verse 2" when there is one before. */
export const partName = (p: Project, kind: string): string => { const n = partsOf(p).filter((x) => x.name.replace(/ \d+$/, '') === kind).length; return n && PART_NAMES.includes(kind) && kind !== 'Intro' && kind !== 'Outro' ? `${kind} ${n + 1}` : kind; };
/** A new part begins at `frame` and is one bar long. What lies there makes room. */
/** Where a part begins already, the next one goes behind it, so two in a row do not wipe each other out. */
export function freeFrom(p: Project, frame: number): number { let at = frame; for (const x of partsOf(p)) if (Math.abs(x.startFrame - at) < 480) at = partEnd(x); return at; }
export function addPart(p: Project, frame: number, name: string): { project: Project; id: string } {
  const x: SongPart = { id: newId('s'), name, startFrame: Math.max(0, Math.round(frame)), lengthFrames: Math.round(framesPerBar(p)) };
  return { id: x.id, project: lay(p, x) };
}
export const renamePart = (p: Project, id: string, name: string): Project => put(p, partsOf(p).map((x) => (x.id === id ? { ...x, name } : x)));
export const removePart = (p: Project, id: string): Project => put(p, partsOf(p).filter((x) => x.id !== id));
/** Moves a part, or pulls one of its ends. */
export function setPart(p: Project, id: string, start: number, end: number): Project {
  const x = partsOf(p).find((q) => q.id === id), from = Math.max(0, Math.round(start));
  return x ? lay(p, { ...x, startFrame: from, lengthFrames: Math.max(Math.round(framesPerBeat(p)), Math.round(end) - from) }) : p;
}
export const movePart = (p: Project, id: string, frame: number): Project => { const x = partsOf(p).find((q) => q.id === id), from = Math.max(0, frame); return x ? setPart(p, id, from, from + x.lengthFrames) : p; };
export const loopPart = (p: Project, x: SongPart): Project => setLoop(p, { on: true, start: x.startFrame, end: partEnd(x) });
/** What a part is coloured like: its kind, without the number. */
export const kindOfPart = (name: string): string => name.replace(/ \d+$/, '');

/** Cuts a part in two at `frame`. Nothing when that is not on it, or leaves less than half a beat. */
export function splitPart(p: Project, id: string, frame: number): { project: Project; right: string } | null {
  const x = partsOf(p).find((q) => q.id === id), at = Math.round(frame), least = framesPerBeat(p) / 2;
  if (!x || at - x.startFrame < least || partEnd(x) - at < least) return null;
  const right = newId('s'), kind = kindOfPart(x.name);
  return { right, project: put(p, partsOf(p).flatMap((q) => (q.id !== id ? [q] : [{ ...q, lengthFrames: at - q.startFrame }, { ...q, id: right, name: partName(p, kind), startFrame: at, lengthFrames: partEnd(q) - at }]))) };
}
/** The same part once more, beginning at `frame`. Only its name and length: the music stays where it is. */
export function pastePart(p: Project, x: Pick<SongPart, 'name' | 'lengthFrames'>, frame: number): { project: Project; id: string } {
  const y: SongPart = { id: newId('s'), name: partName(p, kindOfPart(x.name)), startFrame: Math.max(0, Math.round(frame)), lengthFrames: x.lengthFrames };
  return { id: y.id, project: lay(p, y) };
}
/** The part behind this one, as long as nothing lies between them but room. */
export const nextPart = (p: Project, id: string): SongPart | undefined => { const all = partsOf(p), i = all.findIndex((q) => q.id === id); return i < 0 ? undefined : all[i + 1]; };
/** One part that goes on to the end of the next. It keeps its name. */
export function mergeParts(p: Project, id: string): Project {
  const x = partsOf(p).find((q) => q.id === id), y = nextPart(p, id);
  return x && y ? put(p, partsOf(p).filter((q) => q.id !== y.id).map((q) => (q.id === id ? { ...q, lengthFrames: partEnd(y) - q.startFrame } : q))) : p;
}
