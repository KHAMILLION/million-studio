// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import type { SongKey } from './format.ts';
import { NOTES, notesOf } from './tune.ts';

// Play on keys: one sound becomes an instrument. A bar for each chord, and a
// pattern that runs through its notes. The engine makes one new clip of it.

export const PATTERNS = [
  { id: 'chord', name: 'Together', note: 'All notes at once' }, { id: 'up', name: 'Up', note: 'One after the other, from the lowest' }, { id: 'down', name: 'Down', note: 'From the highest' },
  { id: 'round', name: 'Up and down', note: 'There and back' }, { id: 'random', name: 'Random', note: 'Thrown like dice, with leaps of an octave' },
] as const;
export type Pattern = (typeof PATTERNS)[number]['id'];
/** How often it plays. `beats` 0 is a whole bar. */
export const STEPS = [{ name: 'Bar', beats: 0 }, { name: '1/2', beats: 2 }, { name: '1/4', beats: 1 }, { name: '1/8', beats: 0.5 }, { name: '1/8 T', beats: 1 / 3 }, { name: '1/16', beats: 0.25 }] as const;
export const LENGTHS = [{ name: 'Short', share: 0.35 }, { name: 'Half', share: 0.6 }, { name: 'Full', share: 1 }, { name: 'Ring', share: 0 }] as const;
export const MOST_BARS = 8;
export interface KeysPlan { chords: number[][]; pattern: Pattern; step: number; length: number; times: number; dice: number }
export const NEW_KEYS: KeysPlan = { chords: [[60, 64, 67]], pattern: 'up', step: 3, length: 0, times: 1, dice: 1 };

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
  for (const r of set) { const s = set.map((n) => (n - r + 12) % 12).sort((a, b) => a - b).join(); const kind = { '0,4,7': '', '0,3,7': 'm', '0,3,6': 'dim', '0,4,8': 'aug', '0,4,7,10': '7', '0,4,7,11': 'maj7', '0,3,7,10': 'm7', '0,5,7': 'sus4', '0,2,7': 'sus2', '0,7': '5' }[s]; if (kind !== undefined) return `${NOTES[r]}${kind}`; }
  return notes.length ? [...notes].sort((a, b) => a - b).slice(0, 3).map((n) => NOTES[n % 12]).join(' ') : 'Rest';
}
export interface Hit { at: number; length: number; semitones: number; gain: number }
/** Every note of a plan, for a sound that has the note `root` and is `long` frames. */
export function hitsOf(plan: KeysPlan, root: number, long: number, framesPerBeat: number, beats: number): { hits: Hit[]; frames: number } {
  const bar = framesPerBeat * beats, step = (STEPS[plan.step] ?? STEPS[3]).beats || beats, share = (LENGTHS[plan.length] ?? LENGTHS[0]).share, hits: Hit[] = [];
  let dice = plan.dice * 7919 + 13;
  const roll = (n: number) => { dice = (dice * 48271) % 2147483647; return Math.floor((dice / 2147483647) * n); };
  for (let round = 0; round < plan.times; round++) plan.chords.forEach((chord, c) => {
    const notes = [...chord].sort((a, b) => a - b), n = notes.length;
    if (!n) return;
    const from = (round * plan.chords.length + c) * bar, count = Math.max(1, Math.floor(beats / step + 1e-6)), there = n > 2 ? [...notes, ...notes.slice(1, -1).reverse()] : notes;
    let last = -1;
    for (let i = 0; i < count; i++) {
      let pick = plan.pattern === 'chord' ? notes : [plan.pattern === 'up' ? notes[i % n] : plan.pattern === 'down' ? notes[n - 1 - (i % n)] : there[i % there.length]];
      if (plan.pattern === 'random') { let k = roll(n); if (n > 1 && k === last) k = (k + 1) % n; last = k; const leap = roll(6); pick = [notes[k] + (leap === 0 ? 12 : leap === 1 ? -12 : 0)]; }
      const at = Math.round(from + i * step * framesPerBeat), length = Math.max(480, Math.min(long, share ? Math.round(step * framesPerBeat * share) : long));
      for (const note of pick) { let semitones = note - root; while (semitones > 24) semitones -= 12; while (semitones < -24) semitones += 12; hits.push({ at, length, semitones: Math.round(semitones * 100) / 100, gain: Math.round((1 / Math.sqrt(pick.length)) * 1000) / 1000 }); }
    }
  });
  return { hits, frames: Math.round(bar * plan.chords.length * plan.times) };
}
export const hitText = (hits: Hit[]): string => hits.map((h) => `${h.at},${h.length},${h.semitones},${h.gain};`).join('');
/** Lays a note into a chord, or takes it out. */
export const toggleKey = (chord: number[], note: number): number[] => (chord.includes(note) ? chord.filter((n) => n !== note) : chord.length >= 6 ? chord : [...chord, note].sort((a, b) => a - b));
/** The middle of what was sung or played, for a sound whose note is not known. */
export function middleNote(notes: { from: number; to: number; sung: number }[]): number {
  const all = notes.filter((n) => n.to > n.from).sort((a, b) => a.sung - b.sung), sum = all.reduce((t, n) => t + n.to - n.from, 0);
  let t = 0;
  for (const n of all) { t += n.to - n.from; if (t >= sum / 2) return Math.round(n.sung * 100) / 100; }
  return 0;
}
