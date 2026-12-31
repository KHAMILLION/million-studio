// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

// Time FX: playing with time on a part of a track or of the whole song. Each
// one lies on the song like a clip. The engine works them out while it plays,
// so nothing that was recorded is changed.

import type { Project, TimeFx, Track } from './format.ts';
import { newId } from './format.ts';

// Counted here and not in edit.ts, because the project format needs this file first.
const framesPerBeat = (p: Project): number => (p.sampleRate * 60) / p.tempoMap[0].bpm;
const framesPerBar = (p: Project): number => framesPerBeat(p) * (p.timeSignatures[0]?.numerator ?? 4);

export interface TimeKind { id: string; name: string; note: string; /** Its number in the engine, see million/timefx.h. */ n: number; /** The piece that is repeated, turned or slowed, in beats. Not every kind has one. */ step?: number; bars: number; smooth: number }
export const TIME_KINDS: TimeKind[] = [
  { id: 'stop', name: 'Tape stop', note: 'Slows down to nothing', n: 0, bars: 0.5, smooth: 0.3 },
  { id: 'start', name: 'Tape start', note: 'Comes up to speed', n: 1, bars: 0.5, smooth: 0.3 },
  { id: 'stutter', name: 'Stutter', note: 'Repeats one piece', n: 2, step: 0.5, bars: 1, smooth: 0.05 },
  { id: 'build', name: 'Build', note: 'Repeats faster and faster', n: 3, step: 1, bars: 1, smooth: 0.05 },
  { id: 'half', name: 'Half speed', note: 'Slow and deep, in time', n: 4, step: 4, bars: 2, smooth: 0.2 },
  { id: 'reverse', name: 'Backwards', note: 'Turns every piece around', n: 5, step: 4, bars: 1, smooth: 0.05 },
  { id: 'gate', name: 'Gate', note: 'Opens and closes on the beat', n: 6, step: 0.5, bars: 2, smooth: 0.1 },
  { id: 'scratch', name: 'Scratch', note: 'To and fro, like a record', n: 7, step: 1, bars: 1, smooth: 0.1 },
];
export const kindOf = (id: string): TimeKind | undefined => TIME_KINDS.find((x) => x.id === id);
export const STEPS: { beats: number; name: string }[] = [{ beats: 4, name: '1 bar' }, { beats: 2, name: '1/2' }, { beats: 1, name: '1/4' }, { beats: 0.5, name: '1/8' }, { beats: 1 / 3, name: '1/8 T' }, { beats: 0.25, name: '1/16' }, { beats: 1 / 6, name: '1/16 T' }, { beats: 0.125, name: '1/32' }];
export const stepName = (beats: number): string => STEPS.find((x) => Math.abs(x.beats - beats) < 0.001)?.name ?? `${beats}`;
export const timesOf = (p: Project): TimeFx[] => p.timeFx ?? [];
export const timeEnd = (x: TimeFx): number => x.startFrame + x.lengthFrames;
const LEAST = 2400; // 50 ms
const put = (p: Project, list: TimeFx[]): Project => { const { timeFx: _t, ...rest } = p; return list.length ? { ...rest, timeFx: [...list].sort((a, b) => a.startFrame - b.startFrame) } : rest; };
/** Two of them on the same sound cannot run at once. The one that is put down cuts what is under it. */
const meets = (a: TimeFx, b: TimeFx): boolean => !a.track || !b.track || a.track === b.track;
function lay(p: Project, x: TimeFx): Project {
  const from = x.startFrame, to = timeEnd(x);
  const rest = timesOf(p).filter((q) => q.id !== x.id).flatMap((q) => {
    const end = timeEnd(q);
    if (!meets(q, x) || end <= from || q.startFrame >= to) return [q];
    return [{ ...q, lengthFrames: from - q.startFrame }, { ...q, id: q.startFrame < from ? newId('w') : q.id, startFrame: to, lengthFrames: end - to }].filter((y) => y.lengthFrames >= LEAST);
  });
  return put(p, [...rest, x]);
}
/** A new one begins at `frame`. `track` is empty for the whole song. */
export function addTime(p: Project, frame: number, track: string, kind: string): { project: Project; id: string } {
  const k = kindOf(kind) ?? TIME_KINDS[0], bar = framesPerBar(p), x: TimeFx = { id: newId('w'), track, kind: k.id, startFrame: Math.max(0, Math.round(frame)), lengthFrames: Math.round(bar * k.bars), step: k.step ?? 1, smooth: k.smooth, mix: 1 };
  return { id: x.id, project: lay(p, x) };
}
export function setTime(p: Project, id: string, change: Partial<Omit<TimeFx, 'id'>>): Project {
  const old = timesOf(p).find((x) => x.id === id);
  if (!old) return p;
  const x = { ...old, ...change };
  return lay(p, { ...x, startFrame: Math.max(0, Math.round(x.startFrame)), lengthFrames: Math.max(LEAST, Math.round(x.lengthFrames)) });
}
/** Another kind takes its own piece and edges with it, and keeps its place. */
export const setKind = (p: Project, id: string, kind: string): Project => { const k = kindOf(kind); return k ? setTime(p, id, { kind: k.id, step: k.step ?? 1, smooth: k.smooth }) : p; };
export const removeTime = (p: Project, id: string): Project => put(p, timesOf(p).filter((x) => x.id !== id));
/** The same once more, right behind itself. */
export function copyTime(p: Project, id: string): { project: Project; id: string } | null {
  const x = timesOf(p).find((q) => q.id === id);
  if (!x) return null;
  const y = { ...x, id: newId('w'), startFrame: timeEnd(x) };
  return { id: y.id, project: lay(p, y) };
}
/** What the engine plays on a track. Groups and shared effects have no sound of their own. */
export function engineTimes(p: Project, t: Pick<Track, 'id' | 'type'>): string {
  if (t.type === 'group' || t.type === 'shared') return '';
  const beat = framesPerBeat(p);
  return timesOf(p).filter((x) => !x.track || x.track === t.id).flatMap((x) => { const k = kindOf(x.kind); return k ? [`${x.startFrame},${x.lengthFrames},${k.n},${Math.max(240, Math.round(x.step * beat))},${x.smooth},${x.mix};`] : []; }).join('');
}
/** Those of tracks that are gone go with them. */
export const tidyTimes = (p: Project): Project => (timesOf(p).some((x) => x.track && !p.tracks.some((t) => t.id === x.track)) ? put(p, timesOf(p).filter((x) => !x.track || p.tracks.some((t) => t.id === x.track))) : p);
