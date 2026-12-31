// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { addTrack, laySound, regions, soundOf } from './edit.ts';
import { beatsPerBar, tempoOf, type Asset, type Project } from './format.ts';
import { NOTES } from './tune.ts';
import type { IconName } from './ui/icons';

// Sounds of our own. The engine works them out for the song (see sounds.cpp),
// so they are in its tempo and on its note, and none of them belongs to anyone.

export const SOUND_GROUPS = ['Hits', 'Bass', 'Transitions', 'Notes', 'Places'] as const;
export interface Sound {
  id: string; name: string; note: string; group: (typeof SOUND_GROUPS)[number]; icon: IconName; words: string;
  /** It leads into something, so it is laid to end at the line. */
  leads?: boolean;
  /** The note a C has, when it can be played on keys. */
  midi?: number;
  /** On keys it is played this much lower than what is written. */
  low?: number;
  beat?: boolean; // its length follows the tempo
}
export const SOUNDS: Sound[] = [
  { id: 'match', name: 'Match strike', note: 'Scratch and flare, good as a snare', group: 'Hits', icon: 'cWave', words: 'fire snare light percussion' },
  { id: 'clap', name: 'Room clap', note: 'One clap in a small room', group: 'Hits', icon: 'cWave', words: 'snare hand' },
  { id: 'kick', name: 'Heavy kick', note: 'Overloaded and short', group: 'Hits', icon: 'cWave', words: 'drum bass distorted 808' },
  { id: 'glass', name: 'Glass impact', note: 'In place of a crash cymbal', group: 'Hits', icon: 'cWave', words: 'crash cymbal break shatter boom' },
  { id: 'clock', name: 'Clock ticks', note: 'One bar, in the tempo', group: 'Hits', icon: 'time', words: 'hi hat percussion time', beat: true },
  { id: 'alarm', name: 'Alarm', note: 'One bar, in the tempo', group: 'Hits', icon: 'time', words: 'beep wake phone', beat: true },
  { id: 'sub', name: 'Sub bass', note: 'Half a bar on the note of the song', group: 'Bass', icon: 'curve', words: '808 low deep', midi: 36, low: 24, beat: true },
  { id: 'drop', name: 'Bass drop', note: 'Falls and shakes the floor', group: 'Bass', icon: 'curve', words: '808 boom fall dive sub', beat: true },
  { id: 'whoosh', name: 'Whoosh', note: 'One bar that ends at the line', group: 'Transitions', icon: 'right', words: 'swoosh wind transition fx sweep', leads: true, beat: true },
  { id: 'riser', name: 'Riser', note: 'Two bars that end at the line', group: 'Transitions', icon: 'right', words: 'build up uplifter tension', leads: true, beat: true },
  { id: 'bell', name: 'Reversed bell', note: 'Swells and ends at the line', group: 'Transitions', icon: 'reverse', words: 'reverse cymbal snare suck', leads: true, beat: true },
  { id: 'ding', name: 'Cabin ding', note: 'The call sign of an aeroplane', group: 'Notes', icon: 'note', words: 'plane airplane button chime bell', midi: 72 },
  { id: 'flute', name: 'Flute note', note: 'With breath, best on keys', group: 'Notes', icon: 'note', words: 'wind staccato melody', midi: 72 },
  { id: 'pluck', name: 'Plucked string', note: 'Between a guitar and a harp', group: 'Notes', icon: 'note', words: 'guitar harp kora string', midi: 60 },
  { id: 'wind', name: 'Wind', note: 'Four bars, goes round without a seam', group: 'Places', icon: 'sine', words: 'nature ambience texture noise air', beat: true },
  { id: 'field', name: 'Night field', note: 'Crickets and frogs, four bars', group: 'Places', icon: 'sine', words: 'nature ambience frog insects texture outside', beat: true },
];
/** The note our sounds stand on: the first note of the key. */
export const songNote = (p: Project): number => p.key?.root ?? 0;
/** The note a made sound has. The sub stays where it can be felt. */
export const midiOf = (s: Sound, note: number): number => (s.id === 'sub' ? (note >= 4 ? 24 : 36) + note : (s.midi ?? 60) + note);
/** The note one of our sounds is made on for a phrase: in its middle, so no note is far from it. */
export function phraseNote(s: Sound, notes: number[]): number { const all = [...notes].sort((a, b) => a - b); return Math.max(24, Math.min(100, (all[all.length >> 1] ?? 60) - (s.low ?? 0))); }
/** Two songs with the same recipe can use the same file. */
export const recipe = (s: Sound, p: Project): string => [s.id, s.beat || s.midi ? '' : 'x', s.beat ? `${tempoOf(p)}/${beatsPerBar(p)}` : '', ['sub', 'riser', 'bell'].includes(s.id) || s.midi ? songNote(p) : ''].join('|');
export const soundLine = (s: Sound, p: Project): string => (s.midi || s.id === 'bell' || s.id === 'riser' ? `${s.note}, ${NOTES[songNote(p)]}` : s.note);
/**
 * Lays a sound into the song: on the track that has its name already, else on
 * a new one. `end`: it ends there, and is cut at the front when the song has
 * no room for all of it.
 */
export function putSound(p: Project, asset: Asset, name: string, at: number, end = false): { project: Project; track: string; id: string } {
  const q = p.assets.some((a) => a.id === asset.id) ? p : { ...p, assets: [...p.assets, asset] }, from = Math.round(end ? at - asset.frames : at), skip = Math.max(0, -from), start = Math.max(0, from), stop = from + asset.frames;
  const mine = q.tracks.find((t) => t.type === 'audio' && t.name === name && regions(q, t).every((r) => r.end <= start + 480 || r.start >= stop - 480));
  const s = soundOf(name), r = mine ? q : addTrack(q, s), track = mine?.id ?? s.id, laid = laySound(r, track, asset, start, skip, asset.frames - skip);
  return { project: laid.project, track, id: laid.id };
}
