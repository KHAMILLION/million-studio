// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

// The chords of a song, written down once. Places are in beats, so they go
// along when the tempo changes. Tuning, harmonies and Play on Keys can follow.

import type { AudioClip, Project, SongChord, SongChords, SongKey } from './format.ts';
import { beatsPerBar, newId, SAMPLE_RATE, tempoOf } from './format.ts';
import { NOTES, notesOf } from './tune.ts';

export const SHAPES: { id: string; name: string; steps: number[] }[] = [
  { id: '', name: 'Major', steps: [0, 4, 7] }, { id: 'm', name: 'Minor', steps: [0, 3, 7] }, { id: '7', name: '7', steps: [0, 4, 7, 10] }, { id: 'm7', name: 'm7', steps: [0, 3, 7, 10] }, { id: 'maj7', name: 'maj7', steps: [0, 4, 7, 11] },
  { id: '9', name: '9', steps: [0, 4, 7, 10, 14] }, { id: 'm9', name: 'm9', steps: [0, 3, 7, 10, 14] }, { id: 'maj9', name: 'maj9', steps: [0, 4, 7, 11, 14] }, { id: '6', name: '6', steps: [0, 4, 7, 9] }, { id: 'm6', name: 'm6', steps: [0, 3, 7, 9] },
  { id: 'sus2', name: 'sus2', steps: [0, 2, 7] }, { id: 'sus4', name: 'sus4', steps: [0, 5, 7] }, { id: 'dim', name: 'dim', steps: [0, 3, 6] }, { id: 'aug', name: 'aug', steps: [0, 4, 8] }, { id: '5', name: '5', steps: [0, 7] },
];
const shapeOf = (kind: string) => SHAPES.find((x) => x.id === kind) ?? SHAPES[0];
export const MOST_CHORDS = 400;
export const chordsIn = (p: Project): SongChord[] => p.chords?.list ?? [];
export const nameOf = (c: Pick<SongChord, 'root' | 'kind'>): string => `${NOTES[c.root]}${shapeOf(c.kind).id}`;
/** Its notes in the middle of the keyboard. */
export const notesIn = (c: Pick<SongChord, 'root' | 'kind'>): number[] => shapeOf(c.kind).steps.map((s) => 60 + c.root - (c.root > 7 ? 12 : 0) + s);
export const maskOf = (c: Pick<SongChord, 'root' | 'kind'>): number => shapeOf(c.kind).steps.reduce((m, s) => m | (1 << ((c.root + s) % 12)), 0);
export const withChords = (p: Project, x: Partial<SongChords>): Project => { const next = { list: [], tune: false, voices: true, keys: true, ...p.chords, ...x }, { chords: _c, ...rest } = p; return next.list.length || p.chords ? { ...rest, chords: { ...next, list: tidy(next.list) } } : p; };
/** In order, and never two at once: the later one begins where it begins. */
function tidy(list: SongChord[]): SongChord[] {
  const all = [...list].sort((a, b) => a.at - b.at), out: SongChord[] = [];
  for (const c of all) { const last = out[out.length - 1]; if (last && last.at + last.beats > c.at) { if (c.at - last.at < 0.25) out.pop(); else out[out.length - 1] = { ...last, beats: c.at - last.at }; } out.push(c); }
  return out.filter((c) => c.beats >= 0.25).slice(0, MOST_CHORDS);
}
export const chordAt = (p: Project, beat: number): SongChord | undefined => chordsIn(p).find((c) => beat >= c.at - 1e-6 && beat < c.at + c.beats - 1e-6);
export const endOf = (p: Project): number => chordsIn(p).reduce((n, c) => Math.max(n, c.at + c.beats), 0);
// ---- Handled like clips ----
export const setChord = (p: Project, id: string, x: Partial<SongChord>): Project => withChords(p, { list: chordsIn(p).map((c) => (c.id === id ? { ...c, ...x } : c)) });
export const dropChord = (p: Project, id: string): Project => withChords(p, { list: chordsIn(p).filter((c) => c.id !== id) });
/** Puts some in, over what is there. `push`: what lies behind makes room. */
export function putChords(p: Project, at: number, x: { at: number; beats: number; root: number; kind: string }[], push = false): { project: Project; ids: string[] } {
  const long = x.reduce((n, c) => Math.max(n, c.at + c.beats), 0), made = x.map((c): SongChord => ({ id: newId('ch'), at: at + c.at, beats: c.beats, root: c.root, kind: c.kind })), old = chordsIn(p);
  const rest = push ? old.flatMap((c) => (c.at >= at - 1e-6 ? [{ ...c, at: c.at + long }] : [c])) : old.flatMap((c): SongChord[] => { const end = c.at + c.beats, out: SongChord[] = []; if (end <= at + 1e-6 || c.at >= at + long - 1e-6) return [c]; if (c.at < at) out.push({ ...c, beats: at - c.at }); if (end > at + long) out.push({ ...c, id: c.at < at ? newId('ch') : c.id, at: at + long, beats: end - at - long }); return out; });
  return { project: withChords(p, { list: [...rest, ...made] }), ids: made.map((c) => c.id) };
}
export function splitChord(p: Project, id: string): Project { const c = chordsIn(p).find((x) => x.id === id); if (!c || c.beats < 0.5) return p; const half = Math.max(0.25, Math.round(c.beats * 2) / 4); return withChords(p, { list: [...chordsIn(p).filter((x) => x.id !== id), { ...c, beats: half }, { ...c, id: newId('ch'), at: c.at + half, beats: c.beats - half }] }); }
/** One place earlier or later: it changes places with its neighbour. */
export function swapChord(p: Project, id: string, by: -1 | 1): Project {
  const list = chordsIn(p), i = list.findIndex((c) => c.id === id), a = list[Math.min(i, i + by)], b = list[Math.max(i, i + by)];
  return i < 0 || !a || !b ? p : withChords(p, { list: list.map((c) => (c === b ? { ...b, at: a.at } : c === a ? { ...a, at: a.at + b.beats + (b.at - a.at - a.beats) } : c)) });
}
/** Longer or shorter. What lies behind goes along. */
export function stretchChord(p: Project, id: string, beats: number): Project { const c = chordsIn(p).find((x) => x.id === id), long = Math.max(0.5, Math.min(64, beats)); return c ? withChords(p, { list: chordsIn(p).map((x) => (x.id === id ? { ...x, beats: long } : x.at > c.at ? { ...x, at: x.at + long - c.beats } : x)) }) : p; }
/** The row from this chord on, again and again until `end`. */
export function repeatFrom(p: Project, id: string, end: number): Project {
  const list = chordsIn(p), c = list.find((x) => x.id === id), block = c ? list.filter((x) => x.at <= c.at) : [], from = block[0]?.at ?? 0, long = c ? c.at + c.beats - from : 0;
  if (!c || long <= 0) return p;
  let q = p;
  for (let at = from + long; at < end - 1e-6 && chordsIn(q).length < MOST_CHORDS - block.length; at += long) q = putChords(q, at, block.map((x) => ({ at: x.at - from, beats: Math.min(x.beats, end - at - (x.at - from)), root: x.root, kind: x.kind })).filter((x) => x.beats >= 0.25)).project;
  return q;
}
// ---- What fits ----
/** The key that holds most of these chords, when the song has none. */
export function keyFor(p: Project): SongKey {
  if (p.key && notesOf(p.key).length === 7) return p.key;
  const list = chordsIn(p); let best: SongKey = { root: 0, scale: 'major' } as SongKey, most = -1;
  for (let root = 0; root < 12; root++) for (const scale of ['major', 'minor'] as const) { const k = { root, scale } as SongKey, own = notesOf(k).reduce((m, n) => m | (1 << n), 0); let n = 0; for (const c of list) { const m = maskOf(c); for (let i = 0; i < 12; i++) if ((m >> i) & 1) n += (own >> i) & 1 ? c.beats : -c.beats; if (c.root === root && (shapeOf(c.kind).steps[1] === 3) === (scale === 'minor')) n += c.beats * (c === list[0] ? 1 : 0.6); } if (n > most) { most = n; best = k; } }
  return best;
}
const isMinor = (k: SongKey): boolean => { const s = notesOf(k); return s.includes((k.root + 3) % 12) && !s.includes((k.root + 4) % 12); };
/** The chord on a step of the key, 1 to 7, with its own third and fifth. */
export function degree(key: SongKey, n: number, seventh = false): { root: number; kind: string } {
  const own = notesOf(key), set = own.length === 7 ? own : notesOf({ root: key.root, scale: 'major' } as SongKey), from = Math.max(0, set.indexOf(key.root)), at = (k: number) => set[(((from + k) % 7) + 7) % 7], root = at(n - 1), third = (at(n + 1) - root + 12) % 12, fifth = (at(n + 3) - root + 12) % 12, sev = (at(n + 5) - root + 12) % 12;
  const kind = third === 3 ? (fifth === 6 ? 'dim' : 'm') : fifth === 8 ? 'aug' : '';
  return { root, kind: seventh && fifth === 7 ? (sev === 11 ? (kind === 'm' ? 'm' : 'maj7') : `${kind}7`) : kind };
}
const NEXT_MAJOR: Record<number, number[]> = { 1: [4, 5, 6, 2], 2: [5, 4, 1, 6], 3: [6, 4, 2], 4: [5, 1, 2, 6], 5: [1, 6, 4, 3], 6: [4, 2, 5, 1], 7: [1, 6] };
const NEXT_MINOR: Record<number, number[]> = { 1: [6, 7, 4, 3], 2: [5, 7, 1], 3: [6, 7, 4, 1], 4: [1, 7, 5, 6], 5: [1, 6, 4], 6: [7, 3, 4, 1], 7: [1, 3, 6, 4] };
const FEEL_MAJOR: Record<number, string> = { 1: 'Home', 2: 'Soft', 3: 'Tender', 4: 'Opens up', 5: 'Wants home', 6: 'Sad side', 7: 'Tense' }, FEEL_MINOR: Record<number, string> = { 1: 'Home', 2: 'Tense', 3: 'Brighter', 4: 'Deeper', 5: 'Wants home', 6: 'Wide', 7: 'Lifts' };
/** What often comes after a chord, and two that surprise. */
export function nextFor(key: SongKey, c: Pick<SongChord, 'root' | 'kind'> | undefined): { root: number; kind: string; feel: string }[] {
  const minor = isMinor(key), seven = !!c && /7|9/.test(c.kind), list = Array.from({ length: 7 }, (_, i) => degree(key, i + 1)), at = c ? list.findIndex((x) => x.root === c.root) + 1 : 0, feel = minor ? FEEL_MINOR : FEEL_MAJOR, r = (n: number) => (key.root + n) % 12;
  const own = (at ? (minor ? NEXT_MINOR : NEXT_MAJOR)[at] : minor ? [1, 6, 4, 7] : [1, 6, 4, 5]).map((n) => ({ ...degree(key, n, seven), feel: feel[n] })), odd = minor ? [{ root: r(7), kind: '7', feel: 'Pulls hard' }, { root: r(1), kind: '', feel: 'Surprise' }] : [{ root: r(5), kind: 'm', feel: 'Bittersweet' }, { root: r(10), kind: '', feel: 'Surprise' }];
  return [...own, ...odd].filter((x) => !c || x.root !== c.root || x.kind !== c.kind);
}
export interface Progression { id: string; name: string; note: string; group: string; words?: string; own?: boolean; /** Steps of the key with the beats each lasts. */ steps: [number, number, string?][]; list?: { at: number; beats: number; root: number; kind: string }[] }
const row = (...n: number[]): [number, number][] => n.map((x) => [x, 4]);
/** As steps of a minor key when `minor`, else of a major one: see stepsIn. */
export const PROGRESSIONS: (Progression & { minor?: boolean })[] = [
  { id: 'afro1', name: 'Lagos night', note: 'The turn under many Afrobeats', group: 'Afrobeats', minor: true, steps: row(6, 7, 1, 1) }, { id: 'afro2', name: 'Sunday groove', note: 'Warm and rolling', group: 'Afrobeats', steps: row(4, 5, 6, 3) }, { id: 'afro3', name: 'Two chords', note: 'Back and forth, room for a melody', group: 'Afrobeats', minor: true, steps: row(1, 6) }, { id: 'ama', name: 'Log drum', note: 'Slow sevenths, amapiano', group: 'Afrobeats', words: 'amapiano', minor: true, steps: [[1, 4, 'm9'], [4, 4, 'm7'], [5, 4, 'm7'], [1, 4, 'm7']] },
  { id: 'pop1', name: 'The big one', note: 'Hundreds of hits', group: 'Pop', steps: row(1, 5, 6, 4) }, { id: 'pop2', name: 'Lifted', note: 'Begins away from home', group: 'Pop', steps: row(4, 1, 5, 6) }, { id: 'pop3', name: 'Old love song', note: 'Fifties, and still works', group: 'Pop', steps: row(1, 6, 4, 5) },
  { id: 'sad1', name: 'Looking back', note: 'Sad, and goes on', group: 'Sad', steps: row(6, 4, 1, 5) }, { id: 'sad2', name: 'Falling', note: 'Every chord one step lower', group: 'Sad', minor: true, steps: row(1, 7, 6, 5) }, { id: 'sad3', name: 'Empty room', note: 'Two minor chords', group: 'Sad', minor: true, steps: row(1, 4) },
  { id: 'rap1', name: 'Dark trap', note: 'Half a step away', group: 'Rap', minor: true, steps: [[1, 8], [6, 4], [5, 4]] }, { id: 'rap2', name: 'Boom bap', note: 'Jazzy, from old records', group: 'Rap', steps: [[2, 4, 'm7'], [5, 4, '7'], [1, 4, 'maj7'], [6, 4, 'm7']] }, { id: 'drill', name: 'Cold street', note: 'Drill, never comes home', group: 'Rap', minor: true, steps: row(6, 5, 1, 7) },
  { id: 'gos1', name: 'Sunday walk', note: 'Walks up to the praise', group: 'Gospel', steps: [[1, 4], [3, 2, '7'], [6, 2, 'm7'], [4, 4, 'maj7'], [5, 4, '7']] }, { id: 'gos2', name: 'Amen', note: 'Four, one, and again', group: 'Gospel', steps: [[4, 4, 'maj7'], [1, 4, 'maj9'], [2, 4, 'm7'], [5, 4, 'sus4']] },
  { id: 'rnb1', name: 'Late drive', note: 'Soft sevenths', group: 'R&B', steps: [[4, 4, 'maj7'], [3, 4, 'm7'], [2, 4, 'm7'], [1, 4, 'maj7']] }, { id: 'rnb2', name: 'Slow burn', note: 'Two bars for each', group: 'R&B', minor: true, steps: [[1, 8, 'm9'], [4, 8, 'm7']] },
];
export const PROGRESSION_GROUPS = ['Afrobeats', 'Pop', 'Sad', 'Rap', 'Gospel', 'R&B'] as const;
/** A progression in the key of the song. One that is minor takes the minor side of a major key, and the other way round. */
export function stepsIn(x: Progression & { minor?: boolean }, key: SongKey): { at: number; beats: number; root: number; kind: string }[] {
  if (x.list) return x.list;
  const minor = isMinor(key), k: SongKey = !!x.minor === minor ? key : ({ ...key, root: (key.root + (minor ? 3 : 9)) % 12, scale: x.minor ? 'minor' : 'major' } as SongKey); let at = 0;
  return x.steps.map(([n, beats, kind]) => { const d = degree(k, n), one = { at, beats, root: d.root, kind: kind ?? d.kind }; at += beats; return one; });
}
// ---- Who follows ----
/** Notes that may be tuned to while a chord sounds: its own, and those of the key that do not rub against them. */
export function leadMask(key: SongKey | undefined, c: SongChord | undefined): number {
  const own = notesOf(key).reduce((m, n) => m | (1 << n), 0);
  if (!c) return own;
  const chord = maskOf(c); let out = chord;
  for (let n = 0; n < 12; n++) if ((own >> n) & 1 && !((chord >> ((n + 11) % 12)) & 1) && !((chord >> ((n + 1) % 12)) & 1)) out |= 1 << n;
  return out;
}
/** For the engine: from where in a sound which notes are allowed, see parseChords. Empty when nothing follows. */
export function chordText(p: Project, key: SongKey | undefined, c: Pick<AudioClip, 'startFrame' | 'sourceStartFrame' | 'lengthFrames'>): string {
  const x = p.chords;
  if (!x?.list.length || (!x.tune && !x.voices)) return '';
  const one = (SAMPLE_RATE * 60) / tempoOf(p), scale = notesOf(key).reduce((m, n) => m | (1 << n), 0), from = c.startFrame, to = from + c.lengthFrames, at = (f: number) => Math.round(f - c.startFrame + c.sourceStartFrame), rows: string[] = []; let last = '';
  const put = (f: number, q: SongChord | undefined) => { const text = `${x.tune ? leadMask(key, q) : scale},${x.voices && q ? maskOf(q) : scale};`; if (text === last) return; last = text; rows.push(`${Math.max(0, at(f))},${text}`); };
  let now = from; put(from, chordAt(p, from / one));
  for (const q of x.list) { const a = q.at * one, b = (q.at + q.beats) * one; if (b <= from || a >= to) continue; if (a > now + 1) put(now, undefined); if (a > from) put(a, q); now = b; if (b < to && !x.list.some((y) => Math.abs(y.at - q.at - q.beats) < 1e-6)) put(b, undefined); }
  // Two that fall on the same moment: the later one counts.
  return rows.filter((r, i) => !rows[i + 1] || Number(rows[i + 1].split(',')[0]) > Number(r.split(',')[0])).join('');
}
/** The chords for Play on Keys: one for each bar, `bars` from a bar on. */
export const barsFor = (p: Project, from: number, bars: number): number[][] => { const b = beatsPerBar(p); return Array.from({ length: bars }, (_, i) => { const c = chordAt(p, (from + i) * b) ?? chordsIn(p).find((x) => x.at >= (from + i) * b && x.at < (from + i + 1) * b); return c ? notesIn(c) : []; }); };
