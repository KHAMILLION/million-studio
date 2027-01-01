// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { findRegion, putGroup, regions } from './edit.ts';
import type { WarpKind } from './engine.ts';
import type { Asset, Project } from './format.ts';
import { tempoOf } from './format.ts';

// Time Warp: every hit of a sound is a mark. A mark that is pulled takes the
// sound around it along, and its neighbours stay where they are. The engine
// makes a new sound, and the first one is always kept.

/** Frames from the start of the piece: where it lies in the first sound, and where it is heard. */
export interface Mark { at: number; to: number }
/** How a sound was warped. It leads back to the first one and can be changed again. `beat`: its own tempo, when it follows the song. */
export interface Warped { asset: string; from: number; length: number; marks: Mark[]; kind: WarpKind; beat?: number; bpm: number }
export const KIND_NAMES: { id: WarpKind; name: string; note: string }[] = [
  { id: 'voice', name: 'Voice', note: 'Singing and rap. Words stay clear' }, { id: 'beats', name: 'Beats', note: 'Drums. Every hit stays as it is' }, { id: 'song', name: 'Song', note: 'Whole beats, chords and pads' }, { id: 'tape', name: 'Tape', note: 'Faster is higher, slower is lower' },
];
export const GRIDS = [{ name: '1/4', beats: 1 }, { name: '1/8', beats: 0.5 }, { name: '1/8 T', beats: 1 / 3 }, { name: '1/16', beats: 0.25 }, { name: '1/32', beats: 0.125 }] as const;
export const LEAST = 1440; // two marks stay 30 ms apart
export interface Pull { grid: number; strength: number; swing: number }
export const PULLS: { id: string; name: string; note: string; group: string; pull: Pull; kind?: WarpKind }[] = [
  { id: 'gentle', name: 'Gently tighter', note: 'Half the way. Nobody hears that it was done', group: 'Voice', pull: { grid: 3, strength: 0.5, swing: 0 } },
  { id: 'rap', name: 'Rap on the beat', note: 'Nearly all the way, on sixteenths', group: 'Voice', pull: { grid: 3, strength: 0.85, swing: 0 }, kind: 'voice' },
  { id: 'laid', name: 'Laid back', note: 'Tight, with every second step a little late', group: 'Voice', pull: { grid: 3, strength: 0.7, swing: 0.22 } },
  { id: 'eighth', name: 'Sung on eighths', note: 'Long words onto the larger steps', group: 'Voice', pull: { grid: 1, strength: 0.6, swing: 0 }, kind: 'voice' },
  { id: 'drums', name: 'Drums tight', note: 'All the way, every hit on the line', group: 'Drums', pull: { grid: 3, strength: 1, swing: 0 }, kind: 'beats' },
  { id: 'swing', name: 'Swing', note: 'The bounce of house and old rap', group: 'Drums', pull: { grid: 3, strength: 1, swing: 0.4 }, kind: 'beats' },
  { id: 'shuffle', name: 'Shuffle', note: 'Triplets, like blues and amapiano fills', group: 'Drums', pull: { grid: 2, strength: 1, swing: 0 }, kind: 'beats' },
  { id: 'loose', name: 'Human drums', note: 'Most of the way, the player stays', group: 'Drums', pull: { grid: 3, strength: 0.65, swing: 0 }, kind: 'beats' },
];
/** The piece of a clip that is warped: of its first sound when it was warped before. */
export interface WarpPiece { region: string; track: string; asset: Asset; from: number; length: number; start: number; made?: Warped }
export function pieceFor(p: Project, id: string): WarpPiece | null {
  const f = findRegion(p, id), sounds = f?.region.clips.filter((c) => c.type === 'audio') ?? [], c = sounds[0], a = c && p.assets.find((x) => x.id === c.asset);
  if (!f || !c || !a || sounds.length !== 1) return null;
  const base = a.warp && p.assets.find((x) => x.id === a.warp!.asset);
  return base ? { region: id, track: f.track.id, asset: base, from: a.warp!.from, length: a.warp!.length, start: f.region.start, made: a.warp } : { region: id, track: f.track.id, asset: a, from: c.sourceStartFrame, length: c.lengthFrames, start: f.region.start };
}
/** Voice for voices, Beats for drums with clear hits, Whole song for the rest. */
export const suggestKind = (role: string, name: string, hits: { strength: number }[], seconds: number): WarpKind => (role === 'voice' ? 'voice' : /drum|kick|snare|hat|clap|perc|break|loop|shaker/i.test(name) || (role !== 'beat' && hits.length / Math.max(0.5, seconds) > 2.5 && hits.filter((h) => h.strength > 0.5).length > hits.length * 0.4) ? 'beats' : 'song');
/** Marks for hits that are clear enough, `many` from 0 to 1. Ones that were moved stay. */
export function marksOf(hits: { at: number; strength: number }[], length: number, many: number, old: Mark[] = []): Mark[] {
  const list = [...hits].filter((h) => h.at > LEAST / 2 || h.at === 0).sort((a, b) => b.strength - a.strength), n = Math.max(1, Math.round(Math.max(0, Math.min(1, many)) * list.length)), moved = old.filter((m) => Math.abs(m.to - m.at) > 1), out = [...moved];
  for (const h of list.slice(0, n)) if (h.at < length - LEAST && !out.some((m) => Math.abs(m.at - h.at) < LEAST || Math.abs(m.to - h.at) < LEAST)) out.push({ at: h.at, to: h.at });
  return inOrder(out.sort((a, b) => a.at - b.at), length);
}
/** Marks never cross each other and stay inside. */
function inOrder(marks: Mark[], length: number): Mark[] {
  const out = marks.map((m) => ({ ...m }));
  out.forEach((m, i) => { m.to = Math.round(Math.max(i ? out[i - 1].to + LEAST : 0, m.to)); });
  for (let i = out.length - 1; i >= 0; i--) out[i].to = Math.round(Math.min(out[i].to, (i < out.length - 1 ? out[i + 1].to : length) - LEAST));
  return out.filter((m) => m.to >= 0);
}
/** One mark to another moment. Its neighbours stay, so it cannot go past them. */
export function pullMark(marks: Mark[], i: number, to: number, length: number): Mark[] {
  const low = i ? marks[i - 1].to + LEAST : 0, high = (marks[i + 1]?.to ?? length) - LEAST;
  return marks.map((m, k) => (k === i ? { ...m, to: Math.round(Math.max(low, Math.min(Math.max(low, high), to))) } : m));
}
export const addMark = (marks: Mark[], to: number, length: number): Mark[] => { const at = Math.round(source(marks, length, to)); return marks.some((m) => Math.abs(m.to - to) < LEAST) || to < 0 || to > length - LEAST ? marks : [...marks, { at, to: Math.round(to) }].sort((a, b) => a.to - b.to); };
export const dropMark = (marks: Mark[], i: number): Mark[] => marks.filter((_, k) => k !== i);
const ends = (marks: Mark[], length: number): Mark[] => [...(marks[0]?.at === 0 || marks[0]?.to === 0 ? [] : [{ at: 0, to: 0 }]), ...marks, { at: length, to: length }].filter((m, i, all) => i === 0 || (m.at > all[i - 1].at && m.to > all[i - 1].to));
/** Where in the first sound a heard moment comes from. */
export function source(marks: Mark[], length: number, to: number): number { const all = ends(marks, length); let i = 0; while (i + 2 < all.length && to >= all[i + 1].to) i++; const a = all[i], b = all[i + 1]; return a.at + ((to - a.to) * (b.at - a.at)) / (b.to - a.to); }
/** And where a moment of the first sound is heard. */
export const heard = (marks: Mark[], length: number, at: number): number => { const all = ends(marks, length); let i = 0; while (i + 2 < all.length && at >= all[i + 1].at) i++; const a = all[i], b = all[i + 1]; return a.to + ((at - a.at) * (b.to - a.to)) / (b.at - a.at); };
/** All marks onto the lines of the song. `start`: where the piece begins in the song. Only the nearest mark gets a line, the others go along. */
export function toGrid(marks: Mark[], length: number, x: Pull, start: number, beat: number): Mark[] {
  const step = beat * (GRIDS[x.grid] ?? GRIDS[3]).beats, line = (n: number) => n * step + (Math.abs(n % 2) === 1 ? x.swing * step * 0.5 : 0), taken = new Map<number, { i: number; far: number }>();
  marks.forEach((m, i) => { const at = start + m.at, n0 = Math.round(at / step); let n = n0; for (const k of [n0 - 1, n0 + 1]) if (Math.abs(line(k) - at) < Math.abs(line(n) - at)) n = k; const far = Math.abs(line(n) - at), has = taken.get(n); if (!has || far < has.far) taken.set(n, { i, far }); });
  const to = new Map([...taken].map(([n, t]) => [t.i, line(n) - start])), own = marks.flatMap((m, i) => (to.has(i) ? [{ at: m.at, to: m.at + (to.get(i)! - m.at) * x.strength }] : [])).filter((m) => m.to >= 0 && m.to < length - LEAST);
  return inOrder(marks.map((m, i) => (to.has(i) ? { at: m.at, to: m.at + (to.get(i)! - m.at) * x.strength } : { at: m.at, to: own.length ? heard(own, length, m.at) : m.at })).filter((m) => m.at < length - LEAST), length);
}
/** So much longer it is heard when it follows the song: twice for half the tempo. */
export const slower = (w: Pick<Warped, 'beat'>, bpm: number): number => (w.beat ? Math.max(0.25, Math.min(4, w.beat / bpm)) : 1);
/** The pairs for the engine, and how long the new sound is. */
export function pinsOf(marks: Mark[], length: number, slow = 1): { text: string; frames: number } {
  const all = ends(marks, length), out = all.map((m) => ({ at: Math.round(m.at), to: Math.round(m.to * slow) })).filter((m, i, q) => i === 0 || (m.at > q[i - 1].at && m.to > q[i - 1].to));
  return { text: out.map((m) => `${m.at},${m.to};`).join(''), frames: out[out.length - 1].to };
}
export const moved = (marks: Mark[]): number => marks.filter((m) => Math.abs(m.to - m.at) > 24).length;
/** The warped sound in the place of the clip. Notes placed by hand go along. */
export function layWarp(p: Project, id: string, a: Asset): Project {
  const f = findRegion(p, id), w = a.warp!;
  if (!f) return p;
  const g = f.region.group, take = g.takes.find((k) => k.id === g.parts[0]?.take) ?? g.takes[0], was = p.assets.find((x) => x.id === take.asset), slow = slower(w, tempoOf(p)), end = pinsOf(w.marks, w.length, slow).frames;
  const back = was?.warp, edits = f.track.tune?.edits.filter((e) => e.asset === take.asset) ?? [], oldSlow = back ? slower(back, back.bpm) : 1;
  const first = (x: number) => (back ? source(back.marks, back.length, x / oldSlow) : x - w.from), now = (x: number) => Math.round(heard(w.marks, w.length, first(x)) * slow), more = edits.map((e) => ({ ...e, asset: a.id, from: now(e.from), to: now(e.to) })).filter((e) => e.to > 0 && e.from < end && e.to > e.from);
  return only({ ...p, assets: [...p.assets, a], tracks: p.tracks.map((t) => (t.id === f.track.id && t.tune && more.length ? { ...t, tune: { ...t.tune, edits: [...t.tune.edits, ...more] } } : t)) }, id, { ...take, asset: a.id, atFrame: g.startFrame }, a.frames);
}
/** Back to the first sound, as it was before. */
export function unwarp(p: Project, id: string): Project {
  const f = findRegion(p, id), g = f?.region.group, take = g?.takes.find((k) => k.id === g.parts[0]?.take) ?? g?.takes[0], w = take && p.assets.find((x) => x.id === take.asset)?.warp;
  return g && take && w && p.assets.some((x) => x.id === w.asset) ? only(p, id, { ...take, asset: w.asset, atFrame: g.startFrame - w.from }, w.length) : p;
}
function only(p: Project, id: string, take: Project['tracks'][number]['takeGroups'][number]['takes'][number], length: number): Project {
  const f = findRegion(p, id)!;
  return putGroup(p, id, { ...f.region.group, lengthFrames: length, takes: [take], parts: [{ ...f.region.group.parts[0], take: take.id, startFrame: f.region.group.startFrame }] });
}
/** The clips that follow the song and are not in its tempo yet. */
export const behindTempo = (p: Project): { region: string; w: Warped; start: number }[] => p.tracks.flatMap((t) => regions(p, t).flatMap(({ group: g }) => { const w = p.assets.find((a) => a.id === (g.takes.find((k) => k.id === g.parts[0]?.take) ?? g.takes[0])?.asset)?.warp; return w?.beat && Math.abs(w.bpm - tempoOf(p)) > 0.005 ? [{ region: g.id, w, start: g.startFrame }] : []; }));
