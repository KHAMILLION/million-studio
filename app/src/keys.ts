// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import type { SongKey } from './format.ts';
import { NOTES, notesOf } from './tune.ts';

// Play on keys: one sound becomes an instrument. A bar for each chord, and a
// pattern that runs through its notes. The engine makes one new clip of it.

export const PATTERNS = [
  { id: 'chord', name: 'Together', note: 'All notes at once' }, { id: 'up', name: 'Up', note: 'One after the other, from the lowest' }, { id: 'down', name: 'Down', note: 'From the highest' },
  { id: 'round', name: 'Up and down', note: 'There and back' }, { id: 'bassup', name: 'Low, then the rest', note: 'The lowest first, the others answer' }, { id: 'strum', name: 'Strummed', note: 'All of them, one a hair after the other' },
  { id: 'offbeat', name: 'Off the beat', note: 'Always between the beats' }, { id: 'threes', name: '3 and 3 and 2', note: 'The rhythm under Afrobeats and dancehall' }, { id: 'random', name: 'Random', note: 'Thrown like dice, with leaps of an octave' },
] as const;
export type Pattern = (typeof PATTERNS)[number]['id'];
/** How often it plays. `beats` 0 is a whole bar. */
export const STEPS = [{ name: 'Bar', beats: 0 }, { name: '1/2', beats: 2 }, { name: '1/4', beats: 1 }, { name: '1/8', beats: 0.5 }, { name: '1/8 T', beats: 1 / 3 }, { name: '1/16', beats: 0.25 }] as const;
export const LENGTHS = [{ name: 'Short', share: 0.35 }, { name: 'Half', share: 0.6 }, { name: 'Full', share: 1 }, { name: 'Ring', share: 0 }] as const;
export const MOST_BARS = 32;
/** How the sound itself is played. All of it may be left out: then it is heard as it is. */
export interface KeysShape { /** Where in the sound a note begins and ends, 0 to 1. */ start: number; end: number; /** In ms. */ attack: number; release: number; glide: number }
export const PLAIN: KeysShape = { start: 0, end: 1, attack: 1, release: 10, glide: 0 };
export interface KeysPlan { chords: number[][]; pattern: Pattern; step: number; length: number; times: number; dice: number; /** 0 to 1: every second step comes later. */ swing?: number; shape?: Partial<KeysShape>; /** Its chords are those of the song, from this bar on. */ song?: number }
export const NEW_KEYS: KeysPlan = { chords: [[60, 64, 67]], pattern: 'up', step: 3, length: 0, times: 1, dice: 1 };
export const shapeOf = (p: KeysPlan): KeysShape => ({ ...PLAIN, ...p.shape });
/** So often it can be played over, so that the sound stays under five minutes. */
export const mostTimes = (p: KeysPlan, framesPerBar: number): number => Math.max(1, Math.min(8, Math.floor((48000 * 290) / (framesPerBar * p.chords.length))));

export interface Chord { name: string; notes: number[] }
/** The seven chords of a key, in the middle of the keyboard. Without a clear key: those of C major. */
export function chordsOf(key: SongKey | undefined): Chord[] {
  const own = notesOf(key), scale = own.length === 7 ? own : [0, 2, 4, 5, 7, 9, 11], root = own.length === 7 && key ? key.root : 0, from = Math.max(0, scale.indexOf(root));
  return scale.map((_, i) => {
    const at = (n: number) => { const j = from + i + n; return scale[j % 7] + 12 * Math.floor(j / 7); }, base = at(0), low = 60 + (base % 12), notes = [low, low + at(2) - base, low + at(4) - base], third = notes[1] - low, fifth = notes[2] - low;
    return { name: `${NOTES[low % 12]}${third === 3 ? (fifth === 6 ? 'dim' : 'm') : fifth === 8 ? 'aug' : ''}`, notes };
  });
}
/** What a handful of notes is called: a chord when it is one, else its notes. */
export function chordName(notes: number[]): string {
  const set = [...new Set(notes.map((n) => n % 12))];
  for (const r of set) { const s = set.map((n) => (n - r + 12) % 12).sort((a, b) => a - b).join(); const kind = { '0,4,7': '', '0,3,7': 'm', '0,3,6': 'dim', '0,4,8': 'aug', '0,4,7,10': '7', '0,4,7,11': 'maj7', '0,3,7,10': 'm7', '0,5,7': 'sus4', '0,2,7': 'sus2', '0,7': '5', '0,4,7,9': '6', '0,3,7,9': 'm6', '0,2,4,7': 'add9', '0,2,3,7': 'm(add9)', '0,2,4,7,10': '9', '0,2,4,7,11': 'maj9', '0,2,3,7,10': 'm9', '0,3,6,10': 'm7b5', '0,3,6,9': 'dim7', '0,3,7,11': 'm(maj7)', '0,5,7,10': '7sus4' }[s]; if (kind !== undefined) return `${NOTES[r]}${kind}`; }
  return notes.length ? [...notes].sort((a, b) => a - b).slice(0, 3).map((n) => NOTES[n % 12]).join(' ') : 'Rest';
}
/** What a chord is called from its lowest note first, so C6 is not taken for Am7. */
export function rootOf(notes: number[]): number {
  const low = Math.min(...notes), all = [...new Set(notes.map((n) => n % 12))];
  // The lowest note when it can be one, then one with a true fifth above it, then any other.
  for (const [list, fifths] of [[[low % 12], [7, 6]], [all, [7]], [all, [6, 8]]] as const) for (const r of list) { const s = new Set(all.map((n) => (n - r + 12) % 12)); if ((s.has(3) || s.has(4) || s.has(2) || s.has(5)) && fifths.some((x) => s.has(x))) return r; }
  return low % 12;
}
// ---- Other kinds of a chord, and the same one turned over ----
export const KINDS = [{ id: '', name: 'Plain' }, { id: '7', name: '7' }, { id: 'maj7', name: 'maj7' }, { id: '9', name: '9' }, { id: '6', name: '6' }, { id: 'sus2', name: 'sus2' }, { id: 'sus4', name: 'sus4' }] as const;
export type Kind = (typeof KINDS)[number]['id'];
/** The chord on the same root as another kind. Minor stays minor. */
export function asKind(notes: number[], kind: Kind, key?: SongKey): number[] {
  if (!notes.length) return notes;
  const r = rootOf(notes), s = new Set(notes.map((n) => (n - r + 120) % 12)), low = Math.min(...notes.filter((n) => n % 12 === r), 127), base = low === 127 ? Math.min(...notes) : low;
  // A chord that lost its third gets back the one of the key.
  const own = chordsOf(key).find((c) => c.notes[0] % 12 === r), minor = s.has(3) || (!s.has(4) && !!own && (own.notes[1] - own.notes[0]) === 3), flat = s.has(6) && !s.has(7), third = minor ? 3 : 4, fifth = flat ? 6 : 7;
  const steps = { '': [0, third, fifth], '7': [0, third, fifth, 10], maj7: [0, third, fifth, 11], '9': [0, third, fifth, minor ? 10 : 11, 14], '6': [0, third, fifth, 9], sus2: [0, 2, 7], sus4: [0, 5, 7] }[kind];
  return steps.map((x) => base + x).sort((a, b) => a - b);
}
export function kindOfChord(notes: number[]): Kind | null {
  const r = rootOf(notes), s = [...new Set(notes.map((n) => (n - r + 120) % 12))].sort((a, b) => a - b).join();
  return ({ '0,4,7': '', '0,3,7': '', '0,3,6': '', '0,4,7,10': '7', '0,3,7,10': '7', '0,3,6,10': '7', '0,4,7,11': 'maj7', '0,3,7,11': 'maj7', '0,2,4,7,11': '9', '0,2,3,7,10': '9', '0,4,7,9': '6', '0,3,7,9': '6', '0,3,6,11': 'maj7', '0,2,3,6,10': '9', '0,3,6,9': '6', '0,2,7': 'sus2', '0,5,7': 'sus4' } as Record<string, Kind>)[s] ?? null;
}
/** The lowest note goes up an octave, or the highest one down. The same chord, closer to its neighbours. */
export function turnOver(notes: number[], up: boolean): number[] {
  const all = [...notes].sort((a, b) => a - b);
  if (all.length < 2) return notes;
  const next = up ? [...all.slice(1), all[0] + 12] : [all[all.length - 1] - 12, ...all.slice(0, -1)];
  return next[0] < 36 || next[next.length - 1] > 96 ? notes : next.sort((a, b) => a - b);
}
/** Every chord turned so that it lies as close as possible to the one before, as long as it keeps its name. */
export function closeChords(chords: number[][]): number[][] {
  const out: number[][] = [];
  for (const c of chords) {
    const before = [...out].reverse().find((x) => x.length);
    if (!before || c.length < 2) { out.push(c); continue; }
    const middle = (x: number[]) => x.reduce((t, n) => t + n, 0) / x.length;
    let best = c;
    for (const up of [true, false]) { let x = c; for (let i = 0; i < 5; i++) { x = turnOver(x, up); if (chordName(x) === chordName(c) && Math.abs(middle(x) - middle(before)) < Math.abs(middle(best) - middle(before)) - 1e-9) best = x; } }
    out.push(best);
  }
  return out;
}
export interface Hit { at: number; length: number; semitones: number; gain: number; slide?: number }
/** Every note of a plan, for a sound that has the note `root` and is `long` frames. */
export function hitsOf(plan: KeysPlan, root: number, long: number, framesPerBeat: number, beats: number): { hits: Hit[]; frames: number } {
  const bar = framesPerBeat * beats, step = (STEPS[plan.step] ?? STEPS[3]).beats || beats, share = (LENGTHS[plan.length] ?? LENGTHS[0]).share, hits: Hit[] = [];
  let dice = plan.dice * 7919 + 13;
  const roll = (n: number) => { dice = (dice * 48271) % 2147483647; return Math.floor((dice / 2147483647) * n); };
  const late = Math.round(Math.max(0, Math.min(1, plan.swing ?? 0)) * step * framesPerBeat * 0.5);
  const put = (at: number, length: number, pick: number[], gain = 1, apart = 0) => pick.forEach((note, k) => { let semitones = note - root; while (semitones > 24) semitones -= 12; while (semitones < -24) semitones += 12; hits.push({ at: at + Math.round(k * apart), length, semitones: Math.round(semitones * 100) / 100, gain: Math.round((gain / Math.sqrt(pick.length)) * 1000) / 1000 }); });
  const held = (beatsLong: number) => Math.max(480, Math.min(long, share ? Math.round(beatsLong * framesPerBeat * share) : long));
  for (let round = 0; round < plan.times; round++) plan.chords.forEach((chord, c) => {
    const notes = [...chord].sort((a, b) => a - b), n = notes.length;
    if (!n) return;
    const from = (round * plan.chords.length + c) * bar, count = Math.max(1, Math.floor(beats / step + 1e-6)), there = n > 2 ? [...notes, ...notes.slice(1, -1).reverse()] : notes;
    if (plan.pattern === 'threes') {
      // Groups of three, three and two steps, as many as fit into the bar.
      const unit = Math.min(0.5, step);
      for (let t = 0, g = 0; t < beats - 1e-6; g++) { const size = Math.min((g % 3 === 2 ? 2 : 3) * unit, beats - t); put(Math.round(from + t * framesPerBeat), held(size), notes, g % 3 ? 0.85 : 1); t += size; }
      return;
    }
    let last = -1;
    for (let i = 0; i < count; i++) {
      const swung = i % 2 === 1 && count > 1 ? late : 0;
      if (plan.pattern === 'bassup') { put(Math.round(from + i * step * framesPerBeat) + swung, held(step), i % 2 === 0 || n === 1 ? [notes[0]] : notes.slice(1), i % 4 === 2 ? 0.85 : 1); continue; }
      if (plan.pattern === 'strum') { put(Math.round(from + i * step * framesPerBeat) + swung, held(step), i % 2 ? [...notes].reverse() : notes, i % 2 ? 0.8 : 1, Math.min(1100, (step * framesPerBeat) / (n * 3))); continue; }
      if (plan.pattern === 'offbeat') { put(Math.round(from + (i + 0.5) * step * framesPerBeat), held(step / 2), notes); continue; }
      let pick = plan.pattern === 'chord' ? notes : [plan.pattern === 'up' ? notes[i % n] : plan.pattern === 'down' ? notes[n - 1 - (i % n)] : there[i % there.length]];
      if (plan.pattern === 'random') { let k = roll(n); if (n > 1 && k === last) k = (k + 1) % n; last = k; const leap = roll(6); pick = [notes[k] + (leap === 0 ? 12 : leap === 1 ? -12 : 0)]; }
      put(Math.round(from + i * step * framesPerBeat) + swung, held(step), pick);
    }
  });
  if (shapeOf(plan).glide > 0) gliding(hits);
  return { hits, frames: Math.round(bar * plan.chords.length * plan.times) };
}
/** Each note begins on the one that was played before it: in chords voice by voice, the lowest from the lowest. */
function gliding(hits: Hit[]): void {
  let before: Hit[] = [], now: Hit[] = [];
  const close = () => { const a = [...before].sort((x, y) => x.semitones - y.semitones), b = [...now].sort((x, y) => x.semitones - y.semitones); if (a.length) b.forEach((h, i) => { const d = a[Math.min(i, a.length - 1)].semitones - h.semitones; if (d) h.slide = Math.max(-12, Math.min(12, Math.round(d * 100) / 100)); }); if (now.length) before = now; now = []; };
  for (const h of hits) { if (now.length && h.at - now[now.length - 1].at > 1200) close(); now.push(h); }
  close();
}
/** The rows for the engine, see parseHits. */
export const hitText = (hits: Hit[], x?: KeysShape): string => { const ms = (n: number) => Math.round(Math.max(0, n) * 48); return hits.map((h) => `${h.at},${h.length},${h.semitones},${h.gain}${x ? `,${ms(x.attack)},${ms(x.release)}${h.slide && x.glide ? `,${h.slide},${ms(x.glide)}` : ''}` : ''};`).join(''); };
/** A phrase in a clip remembers how it was made, and can be opened again. */
export interface KeysMade { plan: KeysPlan; /** One of our sounds, or a piece of a recording. */ sound?: string; piece?: { asset: string; from: number; length: number; semitones: number; voice: boolean; name: string }; root: number; bpm: number }
/** Lays a note into a chord, or takes it out. */
export const toggleKey = (chord: number[], note: number): number[] => (chord.includes(note) ? chord.filter((n) => n !== note) : chord.length >= 6 ? chord : [...chord, note].sort((a, b) => a - b));
/** The middle of what was sung or played, for a sound whose note is not known. */
export function middleNote(notes: { from: number; to: number; sung: number }[]): number {
  const all = notes.filter((n) => n.to > n.from).sort((a, b) => a.sung - b.sung), sum = all.reduce((t, n) => t + n.to - n.from, 0);
  let t = 0;
  for (const n of all) { t += n.to - n.from; if (t >= sum / 2) return Math.round(n.sung * 100) / 100; }
  return 0;
}
