// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

// Pitch correction as the project knows it: the key of the song, how each
// voice is tuned, and notes placed by hand. Plain data and pure functions.
//
// There is one key for the whole song. No track has a key of its own, so a
// new key always reaches every tuned track.

import { newId, type Asset, type AudioClip, type Project, type SongKey, type Track, type Tune, type TuneEdit } from './format.ts';
import { ownEffects } from './lanes.ts';

export const NOTES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
/** As they stand in the key picker. */
export const ROOTS = ['C', 'C#/Db', 'D', 'D#/Eb', 'E', 'F', 'F#/Gb', 'G', 'G#/Ab', 'A', 'A#/Bb', 'B'];
export const SCALES: Record<string, { name: string; steps: number[] }> = {
  chromatic: { name: 'Chromatic', steps: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] },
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
};
const wrap = (n: number) => ((n % 12) + 12) % 12;
/** The notes a key allows, 0 is C. */
export const notesOf = (k: SongKey | undefined): number[] => (!k ? SCALES.chromatic.steps : k.scale === 'own' ? [...(k.notes ?? [])].sort((a, b) => a - b) : (SCALES[k.scale] ?? SCALES.chromatic).steps.map((s) => wrap(s + k.root)).sort((a, b) => a - b));
/** Two keys that allow the same notes sound the same, like A minor and C major. */
/** What a track is tuned to: its own key, or the one of the song. */
export const keyOf = (p: Project, t: Track | undefined): SongKey | undefined => t?.key ?? p.key;
export const sameNotes = (a: SongKey | undefined, b: SongKey | undefined): boolean => String(notesOf(a)) === String(notesOf(b));
export const scaleName = (k: SongKey): string => (k.scale === 'own' ? 'Own notes' : SCALES[k.scale]?.name ?? 'Chromatic');
export const keyName = (k: SongKey | undefined): string => (!k || k.scale === 'chromatic' ? 'Chromatic' : `${NOTES[k.root]} ${scaleName(k).toLowerCase()}`);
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

export const HARMONIES: Record<string, { name: string; interval: number }> = {
  up8: { name: 'Octave above', interval: 12 }, up5: { name: 'Fifth above', interval: 7 }, up3: { name: 'Third above', interval: 4 },
  double: { name: 'Double', interval: 0 },
  down3: { name: 'Third below', interval: -3.5 }, down4: { name: 'Fourth below', interval: -5 }, down8: { name: 'Octave below', interval: -12 },
};
export const MOST_VOICES = 4;
/** One more singer: how far away, how loud, where, how late (ms), how much off (cents), and with a deeper or brighter voice (semitones). */
type Layer = [interval: number, gain: number, pan: number, late: number, cents: number, tone: number];
interface Style {
  id: string; name: string; about: string; lead: number; tone: number; layers: Layer[];
  /** A style that is a machine: the knob says how much of one, and the notes always jump. */
  machine?: { hold: [number, number]; hum: boolean };
  slow?: number; // ms, never quicker than this
}
// Every style has to sound like something of its own beside Classic, at the
// same level of the knob. tests/styles.txt is what the engine test listens to.
export const STYLES: Style[] = [
  { id: 'classic', name: 'Classic', about: 'Your voice, tuned', lead: 1, tone: 0, layers: [] },
  { id: 'hard', name: 'Hard Tune', about: 'Locked to the note, with an electric edge', lead: 0.72, tone: 0, layers: [[0, 0.62, 0, 0, 0, 5]], machine: { hold: [10, 34], hum: false } },
  { id: 'deep', name: 'Deep', about: 'A deeper voice with an octave below', lead: 0.5, tone: -3, layers: [[-12, 0.75, 0, 0, 0, -2]] },
  { id: 'duet', name: 'Duet', about: 'A second singer, a third above', lead: 0.85, tone: 0, layers: [[4, 0.68, 0.4, 14, 4, 1]] },
  { id: 'choir', name: 'Choir', about: 'Five more singers around you', lead: 0.62, tone: 0, layers: [[4, 0.42, -0.85, 16, -9, 1], [7, 0.38, 0.85, 24, 8, 1.5], [-5, 0.4, -0.5, 31, 7, -1], [12, 0.2, 0.55, 21, -6, 2], [-12, 0.38, 0.1, 12, 4, -1.5]], slow: 8 },
  { id: 'robot', name: 'Robot', about: 'A machine that sings a chord', lead: 0.6, tone: 0, layers: [[-12, 0.66, 0, 0, 0, 0], [7, 0.44, 0, 0, 0, 0]], machine: { hold: [22, 40], hum: true } },
  { id: 'high', name: 'High', about: 'A small, bright voice with an octave above', lead: 0.5, tone: 3, layers: [[12, 0.85, 0, 0, 0, 2]] },
];
export const styleOf = (t: Tune | undefined): Style => STYLES.find((s) => s.id === t?.style) ?? STYLES[0];
/** Where the knob stands for a new voice: clearly tuned, as people expect it. */
export const FIRST_LEVEL = 0.88;
/** How many notes of the key lie between two, counted with a sign, and a note moved by that many. So a whole phrase keeps its shape and stays in the key. */
export const stepsBetween = (allowed: number[], from: number, to: number): number => { let n = Math.round(from), k = 0; const way = to > n ? 1 : -1; while (k < 128 && (way > 0 ? n < Math.round(to) : n > Math.round(to))) { n = stepNote(allowed, n, way); if (way > 0 ? n > Math.round(to) : n < Math.round(to)) break; k++; } return k ? way * k : 0; };
export const moveSteps = (allowed: number[], midi: number, steps: number, snap: boolean): number => { let n = Math.round(midi); if (!snap) n += steps; else for (let i = 0; i < Math.abs(steps); i++) n = stepNote(allowed, n, Math.sign(steps)); return Math.max(12, Math.min(115, n)); };
export const NEW_TUNE: Tune = { on: true, style: 'classic', level: FIRST_LEVEL, amount: 1, humanize: 0, vibrato: 0, tone: 0, voices: [], voicesDb: 0, edits: [] };
/** The knob is the retune speed, as in the studio tuners: from slow and free to a jump from note to note. */
export const speedOf = (level: number): number => (level >= 0.995 ? 0 : 300 * Math.pow(1 - level, 2.6));
/** Low down, notes also go only part of the way. At the very bottom nothing is touched. */
export const reachOf = (level: number): number => Math.min(1, level / 0.35);
/** How much of a style is in the voice. Low down it comes in little by little, whatever the style; from the middle on all of it is there. */
export const styleShare = (level: number): number => Math.pow(Math.min(1, Math.max(0, level) / 0.6), 1.15);
export const levelWord = (level: number): string => (level < 0.01 ? 'Untouched' : level < 0.3 ? 'Light' : level < 0.6 ? 'Natural' : level < 0.8 ? 'Tuned' : level < 0.97 ? 'Heavy' : 'Heaviest');
/** Whether anything under Advanced tuning was changed. */
export const isAdvanced = (t: Tune | undefined): boolean => !!t && (t.amount !== 1 || t.humanize !== 0 || t.vibrato !== 0 || t.tone !== 0 || t.voices.length > 0 || t.voicesDb !== 0);
export const tuned = (t: Track): boolean => !!t.tune?.on;
const mapTrack = (p: Project, id: string, f: (t: Track) => Track): Project => ({ ...p, tracks: p.tracks.map((t) => (t.id === id ? f(t) : t)) });
/** Turning any knob also switches the correction on, unless it is switched off itself. */
export const changeTune = (p: Project, trackId: string, change: Partial<Tune>): Project => mapTrack(p, trackId, (t) => ({ ...t, tune: { ...(t.tune ?? NEW_TUNE), on: true, ...change } }));
export const toggleVoice = (t: Tune, voice: string): string[] => (t.voices.includes(voice) ? t.voices.filter((v) => v !== voice) : t.voices.length >= MOST_VOICES ? t.voices : Object.keys(HARMONIES).filter((v) => v === voice || t.voices.includes(v)));

/**
 * A new key: for the whole song ("all"), for the song and every track without a
 * key of its own ("free"), or for one track, by its id. Notes placed by hand that belonged to the old
 * key move to the nearest note of the new one. A note that was put outside the
 * key on purpose stays where it is.
 */
export function setKey(p: Project, key: SongKey, who: 'all' | 'free' | string = 'all'): Project {
  const same = (k: SongKey | undefined) => JSON.stringify(k) === JSON.stringify(key);
  if (who !== 'all' && who !== 'free') return { ...p, tracks: p.tracks.map((t) => { if (t.id !== who) return t; const { key: _old, ...rest } = moveNotes(t, keyOf(p, t), key); return same(p.key) ? rest : { ...rest, key }; }) };
  return { ...p, key, tracks: p.tracks.map((t) => { if (who === 'free' && t.key) return t; const { key: _old, ...rest } = moveNotes(t, keyOf(p, t), key); return rest; }) };
}
function moveNotes(t: Track, from: SongKey | undefined, key: SongKey): Track {
  if (!t.tune?.edits.length) return t;
  const before = notesOf(from), now = notesOf(key), step = (k: SongKey | undefined, list: number[]) => list.map((n) => wrap(n - (k?.root ?? 0))).sort((a, b) => a - b), old = step(from, before), next = step(key, now);
  // From major to minor on the same root, the third stays the third.
  const better = (note: number): number => { const at = old.indexOf(wrap(note - key.root)); return from?.root === key.root && old.length === next.length && at >= 0 ? note + next[at] - old[at] : nearestNote(now, note); };
  const move = (e: TuneEdit): TuneEdit => (e.note === null || !before.includes(wrap(e.note)) || now.includes(wrap(e.note)) ? e : { ...e, note: better(e.note) });
  return { ...t, tune: { ...t.tune, edits: t.tune.edits.map(move) } };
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
/** Notes that were put by hand go along when clips become one new sound. */
export function mergeEdits(p: Project, before: Project, m: { trackId: string; start: number; song: Project }, merged: string): Project {
  const parts = m.song.tracks[0].clips.filter((c): c is AudioClip => c.type === 'audio');
  return mapTrack(p, m.trackId, (t) => (!t.tune?.edits.length ? t : { ...t, tune: { ...t.tune, edits: [...t.tune.edits, ...parts.flatMap((c) => {
    const a = before.assets.find((x) => x.id === c.asset);
    // Sounds with another speed or pitch have their notes elsewhere, so those are not carried over.
    if (!a || a.origin) return [];
    const by = c.startFrame - c.sourceStartFrame, end = c.sourceStartFrame + c.lengthFrames;
    return t.tune!.edits.filter((e) => e.asset === a.id && e.from < end && e.to > c.sourceStartFrame).map((e) => ({ ...e, asset: merged, from: Math.max(e.from, c.sourceStartFrame) + by, to: Math.min(e.to, end) + by }));
  })] } }));
}
export const clearNotes = (p: Project, trackId: string): Project => mapTrack(p, trackId, (t) => (t.tune ? { ...t, tune: { ...t.tune, edits: [] } } : t));

// ---- For the engine ----

const num = (n: number) => String(Math.round(n * 1000) / 1000);
const layerNo = (only: string | undefined): number => (only?.startsWith('layer') ? Number(only.slice(5)) : -1);
/** How the voices of a tuned track are put together, as plain numbers. */
function voicesOf(x: Tune): { lead: number; tone: number; layers: Layer[] } {
  const style = styleOf(x), mix = Math.pow(10, x.voicesDb / 20), share = styleShare(x.level), edge = share * (style.id === 'hard' ? 0.3 + 0.7 * x.level : 1), n = layerNo(x.only);
  if (x.only === 'lead') return { lead: 1, tone: style.tone * share, layers: [] };
  if (style.layers[n]) { const [interval, , , late, cents, tone] = style.layers[n]; return { lead: 0, tone: style.tone, layers: [[interval, 1, 0, late, cents, tone]] }; }
  if (x.only && HARMONIES[x.only]) return { lead: 0, tone: 0, layers: [[HARMONIES[x.only].interval, 1, 0, x.only === 'double' ? 18 : 10, x.only === 'double' ? 9 : -4, 0]] };
  const more = x.voices.filter((v) => HARMONIES[v]).map((v, i): Layer => [HARMONIES[v].interval, 0.45, v === 'down8' ? 0 : (i % 2 ? 1 : -1) * (v === 'double' ? 0.7 : 0.55), v === 'double' ? 18 : 8 + 5 * i, v === 'double' ? 9 : i % 2 ? 4 : -4, 0]);
  // The voices of the style come in with the knob. Those that were added by hand are there as loud as they were made.
  return { lead: 1 - (1 - style.lead) * share, tone: style.tone * share, layers: [...style.layers, ...more].slice(0, 6).map(([interval, gain, ...rest], i) => [interval, gain * mix * (i < style.layers.length ? edge : 1), ...rest]) };
}
/** The knobs of a voice as the engine counts them. */
export function numbersOf(x: Tune): { speed: number; amount: number; humanize: number; vibrato: number; tone: number; hold: number; hum: boolean; lead: number; layers: Layer[] } {
  const style = styleOf(x), m = style.machine, share = styleShare(x.level), { lead, tone, layers } = voicesOf(x);
  return { speed: m ? 300 * Math.pow(1 - share, 1.6) : Math.max(style.slow ?? 0, speedOf(x.level)), amount: x.amount * reachOf(x.level), humanize: x.humanize, vibrato: x.vibrato, tone: Math.max(-12, Math.min(12, tone + x.tone)), hold: m ? (m.hold[0] + (m.hold[1] - m.hold[0]) * x.level) * share : 0, hum: !!m?.hum && share > 0.5, lead, layers };
}
/** A knob that moves through the song lays its voices with all of the style, and the moves turn them down. */
export const resting = (t: Track): Tune => (t.automation.some((l) => l.target === 'tune/level' && l.points.length) || t.blocks?.some((b) => b.target === 'tune/level' && !b.off) ? { ...t.tune!, level: 1 } : t.tune!);
export function tuneText(p: Project, t: Track): string {
  if (!t.tune?.on) return '';
  const { speed, amount, humanize, vibrato, tone, hold, hum, lead, layers } = numbersOf(resting(t)), key = keyOf(p, t), notes = notesOf(key).reduce((b, n) => b | (1 << n), 0);
  return `speed=${num(speed)};amount=${num(amount)};humanize=${num(humanize)};vibrato=${num(vibrato)};tone=${num(tone)};notes=${notes};cents=${num(key?.cents ?? 0)};`
    + (hold ? `hold=${num(hold)};${hum ? 'hum=1;' : ''}` : '') + (lead !== 1 ? `lead=${num(lead)};` : '') + layers.map((l) => `voice=${l.map(num).join(',')};`).join('');
}
export const editsText = (t: Track, a: Asset): string => editsFor(t, a).map((e) => `${e.from},${e.to},${e.note ?? -1};`).join('');
/** Where the found notes of a sound are kept, beside its other worked-out files. The number goes up when the engine listens in a new way. */
export const sungUri = (a: Asset, uri: string): string => `${uri.slice(0, uri.length - a.file.length)}cache/${a.id}.3.pitch`;
/** Every sound whose notes have to be known before this song can be heard. */
export const toListenTo = (p: Project): Asset[] => { const ids = new Set(p.tracks.filter(tuned).flatMap((t) => t.clips.filter((c): c is AudioClip => c.type === 'audio').map((c) => c.asset))); return p.assets.filter((a) => ids.has(a.id)); };

// ---- Notes as they are drawn ----

export interface SungNote { from: number; to: number; sung: number; note: number; edited: boolean; kept: boolean }
export interface SungLines { notes: SungNote[]; sung: Uint16Array; result: Uint16Array } // cents, 0 is no pitch, one for every 10 ms
export function readNotes(r: { notes: string; sung: string; result: string }): SungLines {
  const line = (s: string) => { const v = new Uint16Array(s.length >> 2); for (let i = 0; i < v.length; i++) v[i] = parseInt(s.slice(4 * i, 4 * i + 4), 16); return v; };
  return { notes: r.notes.split(';').filter(Boolean).map((n) => { const [from, to, sung, note, flags] = n.split(',').map(Number); return { from, to, sung: sung / 100, note: note / 100, edited: !!(flags & 1), kept: !!(flags & 2) }; }), sung: line(r.sung), result: line(r.result) };
}

const singer = (interval: number): string => (Object.values(HARMONIES).find((h) => h.interval === interval) ?? HARMONIES.double).name.toLowerCase();
/** Whether a track has more than one voice in it. */
export const hasLayers = (t: Tune | undefined): boolean => !!t && !t.only && styleOf(t).layers.length + t.voices.length > 0;
/** Its own track for each voice, to mix and treat by itself. Together they sound as before. */
export function splitVoices(p: Project, trackId: string): { project: Project; count: number } {
  const at = p.tracks.findIndex((t) => t.id === trackId), t = p.tracks[at];
  if (!t?.tune || !hasLayers(t.tune)) return { project: p, count: 0 };
  const tune = t.tune, { lead, layers } = voicesOf(tune), own = styleOf(tune).layers.length, dB = (gain: number) => Math.max(-60, Math.round(10 * (t.gainDb + 20 * Math.log10(Math.max(1e-3, gain)))) / 10);
  const made = layers.map(([interval, gain, pan], i): Track => ({
    ...t, id: newId('t'), name: `${t.name}, ${singer(interval)}`, gainDb: dB(gain), pan: Math.max(-1, Math.min(1, t.pan + pan)), solo: false,
    ...ownEffects(t), takeGroups: [], tune: { ...tune, voices: [], voicesDb: 0, only: i < own ? `layer${i}` : tune.voices[i - own] },
    clips: t.clips.map((c) => { const { group: _group, ...rest } = c as AudioClip; return { ...rest, id: newId('c') } as AudioClip; }),
  }));
  return { project: { ...p, tracks: [...p.tracks.slice(0, at), { ...t, gainDb: dB(lead), tune: { ...tune, voices: [], voicesDb: 0, only: 'lead' } }, ...made, ...p.tracks.slice(at + 1)] }, count: made.length };
}
