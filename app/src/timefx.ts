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

// ---- Several at once ----
/** Moves some of them together. None goes before the beginning of the song. */
export function moveTimes(p: Project, ids: string[], by: number): Project {
  const all = timesOf(p).filter((x) => ids.includes(x.id)), step = Math.max(by, -Math.min(...all.map((x) => x.startFrame)));
  const off = put(p, timesOf(p).filter((x) => !ids.includes(x.id)));
  return all.reduce((q, x) => lay(q, { ...x, startFrame: Math.round(x.startFrame + step) }), off);
}
export const removeTimes = (p: Project, ids: string[]): Project => put(p, timesOf(p).filter((x) => !ids.includes(x.id)));
/** What was copied, counted from the beginning of the first. */
export const takeTimes = (p: Project, ids: string[]): TimeFx[] => { const all = timesOf(p).filter((x) => ids.includes(x.id)), from = Math.min(...all.map((x) => x.startFrame)); return all.map((x) => ({ ...x, startFrame: x.startFrame - from })); };
export function pasteTimes(p: Project, list: TimeFx[], at: number): { project: Project; ids: string[] } {
  const fresh = list.map((x) => ({ ...x, id: newId('w'), startFrame: Math.max(0, Math.round(at + x.startFrame)), track: p.tracks.some((t) => t.id === x.track) ? x.track : '' }));
  return { project: fresh.reduce(lay, p), ids: fresh.map((x) => x.id) };
}
/** The same ones again, right behind the last of them. */
export const repeatTimes = (p: Project, ids: string[]): { project: Project; ids: string[] } => pasteTimes(p, takeTimes(p, ids), Math.max(...timesOf(p).filter((x) => ids.includes(x.id)).map(timeEnd)));
export function splitTime(p: Project, id: string, frame: number): { project: Project; right: string } | null {
  const x = timesOf(p).find((q) => q.id === id), at = Math.round(frame);
  if (!x || at - x.startFrame < LEAST || timeEnd(x) - at < LEAST) return null;
  const right = newId('w');
  return { right, project: put(p, timesOf(p).flatMap((q) => (q.id === id ? [{ ...q, lengthFrames: at - q.startFrame }, { ...q, id: right, startFrame: at, lengthFrames: timeEnd(q) - at }] : [q]))) };
}

// ---- Put it at ----
export const PLACES = [
  { id: 'start', name: 'The beginning' }, { id: 'end', name: 'The end of the vocal' }, { id: 'lines', name: 'The end of every line' }, { id: 'bars4', name: 'Every 4 bars' }, { id: 'bars8', name: 'Every 8 bars' }, { id: 'hooks', name: 'Before every chorus' },
] as const;
export type Placing = (typeof PLACES)[number]['id'];
/**
 * Puts one where it is meant to be. "Every" makes as many of it as there are
 * places, and each one ends where the next part begins.
 * `lines`: where lines that are sung end. `end`: of the song.
 */
export function placeTime(p: Project, id: string, where: Placing, x: { first: number; end: number; lines: number[]; hooks: number[] }): { project: Project; ids: string[] } | string {
  const one = timesOf(p).find((q) => q.id === id), bar = framesPerBar(p), long = one?.lengthFrames ?? 0;
  if (!one) return 'Choose an effect first';
  const every = (n: number) => Array.from({ length: Math.floor((x.end + bar / 2) / (bar * n)) }, (_, i) => (i + 1) * bar * n - long), ends = (list: number[]) => list.map((f) => f - long);
  const starts = (where === 'start' ? [Math.max(0, x.first)] : where === 'end' ? ends(x.lines.slice(-1)) : where === 'lines' ? ends(x.lines) : where === 'bars4' ? every(4) : where === 'bars8' ? every(8) : ends(x.hooks)).map((f) => Math.round(Math.max(0, f)));
  if (!starts.length) return where === 'hooks' ? 'Give your song parts first: Verse, Chorus' : where === 'end' || where === 'lines' ? 'Nothing is sung here yet' : 'The song is too short for that';
  const fresh = [...new Set(starts)].slice(0, 200).map((startFrame, i) => ({ ...one, id: i ? newId('w') : one.id, startFrame }));
  return { project: fresh.reduce(lay, removeTime(p, id)), ids: fresh.map((q) => q.id) };
}

// ---- Ready ones ----
export const TIME_GROUPS = ['Stops', 'Stutters', 'Slow', 'Backwards', 'Gates', 'Scratches'] as const;
export interface ReadyTime { id: string; name: string; note: string; group: (typeof TIME_GROUPS)[number]; kind: string; /** Its length in beats, and that of the piece it plays with. */ beats: number; step: number; smooth: number; mix: number; words: string }
const ready = (group: ReadyTime['group'], kind: string, rows: [name: string, note: string, beats: number, step: number, smooth: number, mix?: number][]): ReadyTime[] => rows.map(([name, note, beats, step, smooth, mix = 1]) => ({ id: name, name, note, group, kind, beats, step, smooth, mix, words: `${kindOf(kind)?.name ?? ''} ${kindOf(kind)?.note ?? ''}` }));
export const READY_TIMES: ReadyTime[] = [
  ...ready('Stops', 'stop', [['Quick stop', 'Half a beat', 0.5, 1, 0.3], ['Tape stop', 'One beat', 1, 1, 0.3], ['Long stop', 'Half a bar', 2, 1, 0.35], ['Power cut', 'A whole bar, slow to die', 4, 1, 0.7], ['Drop to nothing', 'Falls fast, then hangs', 2, 1, 0.05], ['Vinyl brake', 'Two bars, a heavy plate', 8, 1, 0.5]]), ...ready('Stops', 'start', [['Record starts', 'One beat to get going', 1, 1, 0.3], ['Slow engine', 'A whole bar', 4, 1, 0.6], ['Kick off', 'Half a beat', 0.5, 1, 0.1]]),
  ...ready('Stutters', 'stutter', [['Eighths', 'One beat', 1, 0.5, 0.05], ['Sixteenths', 'One beat', 1, 0.25, 0.05], ['Triplets', 'One beat', 1, 1 / 3, 0.05], ['Machine', 'Thirty-seconds', 1, 0.125, 0.02], ['Hold the word', 'One bar of eighths', 4, 0.5, 0.08], ['Said twice', 'Half a bar, once again', 4, 2, 0.05]]),
  ...ready('Stutters', 'build', [['Into the drop', 'One bar, faster and faster', 4, 1, 0.05], ['Long build', 'Two bars', 8, 2, 0.05], ['Short roll', 'Half a bar', 2, 0.5, 0.05], ['Snare rush', 'Four bars', 16, 1, 0.04]]),
  ...ready('Slow', 'half', [['Half speed', 'Two bars, slow and deep', 8, 4, 0.2], ['Half speed, one bar', 'For the end of a part', 4, 4, 0.2], ['Slow beats', 'Every beat by itself', 4, 1, 0.1], ['Heavy hook', 'Four bars', 16, 4, 0.25], ['Under the song', 'Half slow, half as it was', 8, 4, 0.3, 0.5]]),
  ...ready('Backwards', 'reverse', [['One bar back', 'The bar turned around', 4, 4, 0.05], ['One beat back', '', 1, 1, 0.05], ['Every beat back', 'For a whole bar', 4, 1, 0.08], ['Sucked in', 'Half a beat before the word', 0.5, 0.5, 0.05], ['Dream', 'Two bars, softly', 8, 4, 0.4, 0.6]]),
  ...ready('Gates', 'gate', [['On the eighths', 'Two bars', 8, 0.5, 0.1], ['On the sixteenths', 'One bar', 4, 0.25, 0.1], ['Trance', 'Four bars', 16, 0.25, 0.2], ['Triplet gate', 'One bar', 4, 1 / 3, 0.1], ['Soft pulse', 'Two bars, round', 8, 1, 0.8, 0.7], ['Radio breaks', 'Hard and short', 4, 0.5, 0.01]]),
  ...ready('Scratches', 'scratch', [['Baby scratch', 'One beat', 1, 0.5, 0.1], ['Slow hand', 'Half a bar', 2, 2, 0.2], ['Fast hand', 'One beat of sixteenths', 1, 0.25, 0.1], ['DJ break', 'One bar', 4, 1, 0.1], ['Chirps', 'Half a bar, quick', 2, 1 / 3, 0.05]]),
];
/** Puts a ready one on: in the place of `old`, or as a new one at `frame`. */
export function layReady(p: Project, x: Pick<ReadyTime, 'kind' | 'beats' | 'step' | 'smooth' | 'mix'>, frame: number, track: string, old = ''): { project: Project; id: string } {
  const was = timesOf(p).find((q) => q.id === old), y: TimeFx = { id: was?.id ?? newId('w'), track: was?.track ?? track, kind: x.kind, startFrame: was?.startFrame ?? Math.max(0, Math.round(frame)), lengthFrames: Math.max(LEAST, Math.round(x.beats * framesPerBeat(p))), step: x.step, smooth: x.smooth, mix: x.mix };
  return { id: y.id, project: lay(p, y) };
}
