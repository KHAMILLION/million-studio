// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

// Pitch correction as the project knows it: the key of the song, how each
// voice is tuned, and notes placed by hand. Plain data and pure functions.
//
// There is one key for the whole song. No track has a key of its own, so a
// new key always reaches every tuned track.

import { newId, type Asset, type AudioClip, type Project, type SongKey, type Track, type Tune, type TuneEdit } from './format.ts';

export const NOTES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
export const SCALES: Record<string, { name: string; steps: number[] }> = {
  major: { name: 'Major', steps: [0, 2, 4, 5, 7, 9, 11] },
  minor: { name: 'Minor', steps: [0, 2, 3, 5, 7, 8, 10] },
  harmonicMinor: { name: 'Harmonic minor', steps: [0, 2, 3, 5, 7, 8, 11] },
  melodicMinor: { name: 'Melodic minor', steps: [0, 2, 3, 5, 7, 9, 11] },
  majorPentatonic: { name: 'Major pentatonic', steps: [0, 2, 4, 7, 9] },
  minorPentatonic: { name: 'Minor pentatonic', steps: [0, 3, 5, 7, 10] },
  blues: { name: 'Blues', steps: [0, 3, 5, 6, 7, 10] },
  dorian: { name: 'Dorian', steps: [0, 2, 3, 5, 7, 9, 10] },
  phrygian: { name: 'Phrygian', steps: [0, 1, 3, 5, 7, 8, 10] },
  lydian: { name: 'Lydian', steps: [0, 2, 4, 6, 7, 9, 11] },
  mixolydian: { name: 'Mixolydian', steps: [0, 2, 4, 5, 7, 9, 10] },
  chromatic: { name: 'All notes', steps: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] },
};
const wrap = (n: number) => ((n % 12) + 12) % 12;
/** The notes a key allows, 0 is C. */
export const notesOf = (k: SongKey | undefined): number[] => (!k ? SCALES.chromatic.steps : k.scale === 'own' ? [...(k.notes ?? [])].sort((a, b) => a - b) : (SCALES[k.scale] ?? SCALES.chromatic).steps.map((s) => wrap(s + k.root)).sort((a, b) => a - b));
export const scaleName = (k: SongKey): string => (k.scale === 'own' ? 'Own notes' : SCALES[k.scale]?.name ?? 'All notes');
export const keyName = (k: SongKey | undefined): string => (!k ? 'Not set' : k.scale === 'chromatic' ? 'All notes' : `${NOTES[k.root]} ${scaleName(k).toLowerCase()}`);
export const midiName = (midi: number): string => `${NOTES[wrap(Math.round(midi))]}${Math.floor(Math.round(midi) / 12) - 1}`;
/** Allows or leaves out one note. A key always keeps at least one. */
export function toggleNote(k: SongKey, note: number): SongKey {
  const now = notesOf(k), next = now.includes(note) ? now.filter((n) => n !== note) : [...now, note].sort((a, b) => a - b);
  if (!next.length) return k;
  const same = Object.keys(SCALES).find((s) => String(notesOf({ root: k.root, scale: s })) === String(next));
  return { root: k.root, scale: same ?? 'own', ...(same ? {} : { notes: next }), ...(k.cents ? { cents: k.cents } : {}) };
}
export const nearestNote = (allowed: number[], midi: number): number => { for (let d = 0; d < 12; d++) for (const n of midi % 1 > 0.5 ? [Math.round(midi) - d, Math.round(midi) + d] : [Math.round(midi) + d, Math.round(midi) - d]) if (allowed.includes(wrap(n))) return n; return Math.round(midi); };
/** The next allowed note above or below. */
export const stepNote = (allowed: number[], midi: number, way: number): number => { for (let n = Math.round(midi) + way, i = 0; i < 12; i++, n += way) if (allowed.includes(wrap(n))) return n; return midi; };

// ---- How a voice is tuned ----

export const HARMONIES: Record<string, { name: string; short: string; interval: number }> = {
  up8: { name: 'Octave above', short: '8 up', interval: 12 }, up5: { name: 'Fifth above', short: '5 up', interval: 7 }, up3: { name: 'Third above', short: '3 up', interval: 3.5 },
  double: { name: 'Double', short: 'Double', interval: 0 },
  down3: { name: 'Third below', short: '3 down', interval: -3.5 }, down4: { name: 'Fourth below', short: '4 down', interval: -5 }, down8: { name: 'Octave below', short: '8 down', interval: -12 },
};
export const MOST_VOICES = 4;
const PLAIN: Omit<Tune, 'on' | 'edits'> = { speed: 35, amount: 1, humanize: 0.3, vibrato: 0, tone: 0, voices: [], voicesDb: -8 };
export const STYLES: { name: string; about: string; set: Omit<Tune, 'on' | 'edits'> }[] = [
  { name: 'Natural', about: 'In tune, and nobody hears why', set: { ...PLAIN, speed: 120, amount: 0.9, humanize: 0.5 } },
  { name: 'Pop', about: 'Clean and steady, still a person', set: PLAIN },
  { name: 'Hard tune', about: 'Jumps from note to note', set: { ...PLAIN, speed: 0, humanize: 0 } },
  { name: 'Wide', about: 'Pop with a double beside it', set: { ...PLAIN, voices: ['double'], voicesDb: -5 } },
  { name: 'Duet', about: 'A third above, always in key', set: { ...PLAIN, voices: ['up3'] } },
  { name: 'Choir', about: 'Four voices around yours', set: { ...PLAIN, voices: ['up3', 'up5', 'down4', 'down8'], voicesDb: -10 } },
  { name: 'Deep', about: 'A bigger throat and an octave below', set: { ...PLAIN, speed: 10, humanize: 0, tone: -3, voices: ['down8'], voicesDb: -6 } },
  { name: 'Angel', about: 'Light and high, with a slow vibrato', set: { ...PLAIN, speed: 60, tone: 2, vibrato: 25, voices: ['up8'], voicesDb: -12 } },
  { name: 'Robot', about: 'No movement left at all', set: { ...PLAIN, speed: 0, humanize: 0, tone: -1.5, voices: ['double', 'down8'], voicesDb: -7 } },
];
const settingsOf = ({ on: _on, edits: _edits, ...rest }: Tune) => rest;
/** Which style this is, -1 when a knob was turned. */
export const styleOf = (t: Tune | undefined): number => (!t ? -1 : STYLES.findIndex((s) => (Object.keys(s.set) as (keyof typeof s.set)[]).every((k) => String(s.set[k]) === String(settingsOf(t)[k]))));
export const NEW_TUNE: Tune = { on: true, ...PLAIN, edits: [] };
export const tuned = (t: Track): boolean => !!t.tune?.on;
const mapTrack = (p: Project, id: string, f: (t: Track) => Track): Project => ({ ...p, tracks: p.tracks.map((t) => (t.id === id ? f(t) : t)) });
/** Turning any knob also switches the correction on, unless it is switched off itself. */
export const changeTune = (p: Project, trackId: string, change: Partial<Tune>): Project => mapTrack(p, trackId, (t) => ({ ...t, tune: { ...(t.tune ?? NEW_TUNE), on: true, ...change } }));
export const toggleVoice = (t: Tune, voice: string): string[] => (t.voices.includes(voice) ? t.voices.filter((v) => v !== voice) : t.voices.length >= MOST_VOICES ? t.voices : Object.keys(HARMONIES).filter((v) => v === voice || t.voices.includes(v)));

/**
 * A new key for the whole song. Notes placed by hand that belonged to the old
 * key move to the nearest note of the new one. A note that was put outside the
 * key on purpose stays where it is.
 */
export function setKey(p: Project, key: SongKey): Project {
  const before = notesOf(p.key), now = notesOf(key), step = (k: SongKey | undefined, list: number[]) => list.map((n) => wrap(n - (k?.root ?? 0))).sort((a, b) => a - b), old = step(p.key, before), next = step(key, now);
  // From major to minor on the same root, the third stays the third.
  const better = (note: number): number => { const at = old.indexOf(wrap(note - key.root)); return p.key?.root === key.root && old.length === next.length && at >= 0 ? note + next[at] - old[at] : nearestNote(now, note); };
  const move = (e: TuneEdit): TuneEdit => (e.note === null || !before.includes(wrap(e.note)) || now.includes(wrap(e.note)) ? e : { ...e, note: better(e.note) });
  return { ...p, key, tracks: p.tracks.map((t) => (t.tune?.edits.length ? { ...t, tune: { ...t.tune, edits: t.tune.edits.map(move) } } : t)) };
}

// ---- Notes placed by hand. They are kept in the frames and the pitch of the
// first recording, so they stay with the words when a clip is stretched,
// transposed or made again. ----

const rootOf = (a: Asset): string => a.origin?.asset ?? a.id;
interface Place { from: number; to: number; note: number | null }
const toRoot = (a: Asset, x: Place): Place => {
  const o = a.origin;
  if (!o) return x;
  const f = (v: number) => Math.round(o.reverse ? o.from + o.length - v * o.speed : o.from + v * o.speed), [m, n] = [f(x.from), f(x.to)];
  return { from: Math.min(m, n), to: Math.max(m, n), note: x.note === null ? null : x.note - o.semitones };
};
const fromRoot = (a: Asset, x: Place): Place => {
  const o = a.origin;
  if (!o) return x;
  const f = (v: number) => Math.round(o.reverse ? (o.from + o.length - v) / o.speed : (v - o.from) / o.speed), [m, n] = [f(x.from), f(x.to)];
  return { from: Math.min(m, n), to: Math.max(m, n), note: x.note === null ? null : x.note + o.semitones };
};
export const editsFor = (t: Track, a: Asset): Place[] => (t.tune?.edits ?? []).filter((e) => e.asset === rootOf(a)).map((e) => fromRoot(a, e)).filter((e) => e.to > 0 && e.from < a.frames).sort((x, y) => x.from - y.from);
/** Puts notes in place of whatever was placed by hand there. An empty list takes it back. */
export function placeNotes(p: Project, trackId: string, asset: string, from: number, to: number, notes: Place[]): Project {
  const a = p.assets.find((x) => x.id === asset);
  if (!a) return p;
  const gone = toRoot(a, { from, to, note: null }), root = rootOf(a);
  return mapTrack(p, trackId, (t) => {
    const tune = t.tune ?? NEW_TUNE, kept: TuneEdit[] = tune.edits.flatMap((e) => {
      if (e.asset !== root || e.to <= gone.from || e.from >= gone.to) return [e];
      // A longer note that was there keeps what lies outside.
      return [{ ...e, to: gone.from }, { ...e, from: gone.to }].filter((x) => x.to - x.from > 960);
    });
    return { ...t, tune: { ...tune, edits: [...kept, ...notes.map((n) => ({ asset: root, ...toRoot(a, n) }))] } };
  });
}
export const clearNotes = (p: Project, trackId: string): Project => mapTrack(p, trackId, (t) => (t.tune ? { ...t, tune: { ...t.tune, edits: [] } } : t));

// ---- For the engine ----

const num = (n: number) => String(Math.round(n * 1000) / 1000);
export function tuneText(p: Project, t: Track): string {
  const x = t.tune;
  if (!x?.on) return '';
  const notes = notesOf(p.key).reduce((m, n) => m | (1 << n), 0), gain = Math.pow(10, x.voicesDb / 20), settings = `speed=${num(x.speed)};amount=${num(x.amount)};humanize=${num(x.humanize)};vibrato=${num(x.vibrato)};tone=${num(x.tone)};notes=${notes};cents=${num(p.key?.cents ?? 0)};`;
  if (x.only && HARMONIES[x.only]) return `${settings}lead=0;voice=${HARMONIES[x.only].interval},1,0,${x.only === 'double' ? 18 : 10},${x.only === 'double' ? 9 : -4};`;
  const voices = x.voices.filter((v) => HARMONIES[v]).map((v, i) => `voice=${HARMONIES[v].interval},${num(gain)},${v === 'down8' ? 0 : (i % 2 ? 1 : -1) * (v === 'double' ? 0.7 : 0.55)},${v === 'double' ? 18 : 8 + 5 * i},${v === 'double' ? 9 : i % 2 ? 4 : -4};`).join('');
  return settings + voices;
}
export const editsText = (t: Track, a: Asset): string => editsFor(t, a).map((e) => `${e.from},${e.to},${e.note ?? -1};`).join('');
/** Where the found notes of a sound are kept, beside its other worked-out files. */
export const sungUri = (a: Asset, uri: string): string => `${uri.slice(0, uri.length - a.file.length)}cache/${a.id}.pitch`;
/** Every sound whose notes have to be known before this song can be heard. */
export const toListenTo = (p: Project): Asset[] => { const ids = new Set(p.tracks.filter(tuned).flatMap((t) => t.clips.filter((c): c is AudioClip => c.type === 'audio').map((c) => c.asset))); return p.assets.filter((a) => ids.has(a.id)); };

// ---- Notes as they are drawn ----

export interface SungNote { from: number; to: number; sung: number; note: number; edited: boolean; kept: boolean }
export interface SungLines { notes: SungNote[]; sung: Uint16Array; result: Uint16Array } // cents, 0 is no pitch, one for every 10 ms
export function readNotes(r: { notes: string; sung: string; result: string }): SungLines {
  const line = (s: string) => { const v = new Uint16Array(s.length >> 2); for (let i = 0; i < v.length; i++) v[i] = parseInt(s.slice(4 * i, 4 * i + 4), 16); return v; };
  return { notes: r.notes.split(';').filter(Boolean).map((n) => { const [from, to, sung, note, flags] = n.split(',').map(Number); return { from, to, sung: sung / 100, note: note / 100, edited: !!(flags & 1), kept: !!(flags & 2) }; }), sung: line(r.sung), result: line(r.result) };
}

/** Its own track for each harmony, to mix and treat by itself. The lead keeps its tuning. */
export function splitVoices(p: Project, trackId: string): { project: Project; count: number } {
  const at = p.tracks.findIndex((t) => t.id === trackId), t = p.tracks[at];
  if (!t?.tune?.voices.length) return { project: p, count: 0 };
  const tune = t.tune, made = tune.voices.map((v, i): Track => ({
    ...t, id: newId('t'), name: `${t.name}, ${HARMONIES[v].name.toLowerCase()}`, gainDb: Math.max(-60, t.gainDb + tune.voicesDb), pan: v === 'down8' ? 0 : i % 2 ? 0.5 : -0.5, solo: false,
    effects: t.effects.map((e) => ({ ...e, id: newId('fx') })), takeGroups: [], tune: { ...tune, voices: [], only: v },
    clips: t.clips.map((c) => { const { group: _group, ...rest } = c as AudioClip; return { ...rest, id: newId('c') } as AudioClip; }),
  }));
  return { project: { ...p, tracks: [...p.tracks.slice(0, at), { ...t, tune: { ...tune, voices: [] } }, ...made, ...p.tracks.slice(at + 1)] }, count: made.length };
}
