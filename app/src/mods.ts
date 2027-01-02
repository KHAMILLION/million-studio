// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

// Modulators: something that moves knobs by itself, again and again. What it
// does is always the same at the same place of the song, so what was heard is
// what is exported. Here the movement is worked out as a line for the engine,
// on top of the line that somebody drew, if there is one.

import { addEffect, unitById, unitOf, type UnitId } from './effects.ts';
import type { AutomationPoint, Mod, Project, Track } from './format.ts';
import { beatsPerBar, newId, SAMPLE_RATE, tempoOf } from './format.ts';
import { heardLine, holderOf, pointsOf, setPoints, targetOf, targetsOf, thin, valueOn, WHOLE, type Target } from './lanes.ts';

// Worked out here and not taken from edit.ts: format.ts needs this file, and edit.ts needs format.ts.
const songLength = (p: Project): number => p.tracks.reduce((n, t) => t.clips.reduce((m, c) => (c.type === 'audio' ? Math.max(m, c.startFrame + c.lengthFrames) : m), n), 0) + SAMPLE_RATE * 3;
export const MOD_KINDS = [
  { id: 'wave', name: 'Wave', note: 'Up and down, always the same' }, { id: 'steps', name: 'Steps', note: 'You draw where it jumps' }, { id: 'random', name: 'Random', note: 'Wanders by itself' }, { id: 'follow', name: 'Follow', note: 'Goes along with a sound' }, { id: 'macro', name: 'Macro', note: 'One knob for several' },
] as const;
export const WAVES = [{ id: 'sine', name: 'Round' }, { id: 'tri', name: 'Straight' }, { id: 'saw', name: 'Rising' }, { id: 'fall', name: 'Falling' }, { id: 'square', name: 'On, off' }, { id: 'duck', name: 'Duck' }] as const;
/** How long one round takes, in beats. */
export const RATES = [{ name: '8 bars', bars: 8, beats: 0 }, { name: '4 bars', bars: 4, beats: 0 }, { name: '2 bars', bars: 2, beats: 0 }, { name: '1 bar', bars: 1, beats: 0 }, { name: '1/2', bars: 0, beats: 2 }, { name: '1/4', bars: 0, beats: 1 }, { name: '1/8', bars: 0, beats: 0.5 }, { name: '1/8 T', bars: 0, beats: 1 / 3 }, { name: '1/16', bars: 0, beats: 0.25 }] as const;
export const MOST_MODS = 8, MOST_KNOBS = 6;
const MOST_POINTS = 24000, JUMP = 144; // 3 ms, so a jump never clicks
export const NEW_MOD: Omit<Mod, 'id'> = { kind: 'wave', on: true, rate: 5, wave: 'sine', phase: 0, steps: [1, 0, 0.5, 0, 1, 0, 0.5, 0], smooth: 0.1, seed: 1, from: '', sense: 0.5, attack: 10, release: 150, value: 0, knobs: [] };
export const modsOf = (p: Project, id: string): Mod[] => (id === WHOLE ? p.master.mods : p.tracks.find((t) => t.id === id)?.mods) ?? [];
export function setMods(p: Project, id: string, mods: Mod[]): Project {
  const put = <T extends { mods?: Mod[] }>(x: T): T => { const { mods: _m, ...rest } = x; return (mods.length ? { ...rest, mods } : rest) as T; };
  return id === WHOLE ? { ...p, master: put(p.master) } : { ...p, tracks: p.tracks.map((t) => (t.id === id ? put(t) : t)) };
}
export const changeMod = (p: Project, id: string, mod: string, x: Partial<Mod>): Project => setMods(p, id, modsOf(p, id).map((m) => (m.id === mod ? { ...m, ...x } : m)));
/** Knobs a modulator can move: everything that moves smoothly. The autotune has lines of its own. */
export const moveable = (p: Project, t: Track): Target[] => targetsOf(p, t).filter((g) => !g.step && !g.id.startsWith('tune/') && !g.id.startsWith('finish/') && !g.id.startsWith('mods/'));
export const roundOf = (p: Project, m: Mod): number => { const r = RATES[m.rate] ?? RATES[5]; return (r.beats || r.bars * beatsPerBar(p)) * ((SAMPLE_RATE * 60) / tempoOf(p)); };

// ---- The sound that is followed ----
/** The loudness of every sound that is followed, a value for each 5 ms. It is looked up before the song plays. */
const heard = new Map<string, number[]>();
export const ONE = 240;
export const learn = (asset: string, shape: number[]): void => { heard.set(asset, shape); };
const sourceOf = (p: Project, t: Track, m: Mod): Track[] => { const x = p.tracks.find((y) => y.id === m.from) ?? t; return x.type === 'audio' ? [x] : p.tracks.filter((y) => y.out === x.id || (x.id === WHOLE && y.type === 'audio')); };
/** Sounds that have to be looked at first. */
export function unheard(p: Project): string[] {
  const out = new Set<string>();
  for (const t of [...p.tracks, holderOf(p, WHOLE)!]) for (const m of modsOf(p, t.id)) if (m.on && m.kind === 'follow') for (const s of sourceOf(p, t, m)) for (const c of s.clips) if (c.type === 'audio' && !heard.has(c.asset)) out.add(c.asset);
  return [...out];
}
const followed = new WeakMap<Project['tracks'], Map<string, Float32Array>>();
/** How loud the followed sound is, 0 to 1, for every 10 ms of the song. */
function envelope(p: Project, t: Track, m: Mod): Float32Array {
  const known = followed.get(p.tracks) ?? new Map<string, Float32Array>(), key = [t.id, m.from, m.attack, m.release, m.sense].join(); followed.set(p.tracks, known);
  const old = known.get(key);
  if (old) return old;
  const step = 480, n = Math.ceil(songLength(p) / step) + 1, raw = new Float32Array(n);
  for (const s of sourceOf(p, t, m)) for (const c of s.clips) {
    const shape = c.type === 'audio' ? heard.get(c.asset) : undefined;
    if (c.type !== 'audio' || !shape) continue;
    const gain = 10 ** (c.gainDb / 20);
    for (let i = Math.ceil(c.startFrame / step); i * step < c.startFrame + c.lengthFrames && i < n; i++) { const at = Math.floor((i * step - c.startFrame + c.sourceStartFrame) / ONE); raw[i] += Math.max(shape[at] ?? 0, shape[at + 1] ?? 0) * gain; }
  }
  const up = 1 - Math.exp(-10 / Math.max(1, m.attack)), down = 1 - Math.exp(-10 / Math.max(1, m.release)), strong = 0.5 * 20 ** (m.sense * 2 - 0.4);
  let now = 0;
  for (let i = 0; i < n; i++) { const v = Math.min(1, Math.sqrt(Math.max(0, raw[i])) * strong); now += (v > now ? up : down) * (v - now); raw[i] = now; }
  if ([...unheard(p)].length === 0) known.set(key, raw);
  return raw;
}

// ---- The movement ----
const dice = (seed: number, n: number): number => { let h = (Math.imul(seed + 7, 374761393) ^ Math.imul(n + 11, 668265263)) >>> 0; h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };
/** Goes both ways from the middle, or only one way. */
export const bothWays = (m: Mod): boolean => m.kind === 'random' || (m.kind === 'wave' && m.wave !== 'duck');
/** Where a modulator is, -1 to 1 or 0 to 1. `x`: rounds since the song began. */
export function waveAt(m: Mod, x: number): number {
  const f = (((x + m.phase) % 1) + 1) % 1;
  if (m.kind === 'steps') { const n = Math.max(1, m.steps.length), i = Math.floor(f * n), part = f * n - i, a = m.steps[i] ?? 0, before = m.steps[(i + n - 1) % n] ?? 0, s = Math.max(0.001, m.smooth); return part < s ? before + (a - before) * (part / s) : a; }
  if (m.kind === 'random') { const i = Math.floor(x + m.phase), part = x + m.phase - i, a = dice(m.seed, i - 1) * 2 - 1, b = dice(m.seed, i) * 2 - 1, s = Math.max(0.001, m.smooth), y = Math.min(1, part / s); return a + (b - a) * (y * y * (3 - 2 * y)); }
  switch (m.wave) {
    case 'tri': return f < 0.25 ? f * 4 : f < 0.75 ? 2 - f * 4 : f * 4 - 4;
    case 'saw': return f * 2 - 1;
    case 'fall': return 1 - f * 2;
    case 'square': return f < 0.5 ? 1 : -1;
    // Down at once on the beat, and softly back.
    case 'duck': return (1 - f) ** 2.2;
    default: return Math.sin(2 * Math.PI * f);
  }
}
/** The places inside one round where something happens: how often it is looked at, and where it jumps. */
function marksOf(m: Mod): number[] {
  const even = (n: number) => Array.from({ length: n }, (_, i) => i / n);
  if (m.kind === 'steps') { const n = Math.max(1, m.steps.length); return even(n).flatMap((x) => [x, x + Math.max(0.001, m.smooth) / n]); }
  if (m.kind === 'random') return m.smooth < 0.05 ? [0, 0.01] : [...even(6).map((x) => x * m.smooth), m.smooth];
  return m.wave === 'sine' ? even(16) : m.wave === 'tri' ? [0.25, 0.75] : m.wave === 'duck' ? [0, 0.06, 0.14, 0.24, 0.36, 0.5, 0.68, 0.999] : m.wave === 'square' ? [0, 0.499, 0.5, 0.999] : [0, 0.999];
}
/** Where a modulator is at a moment of the song. */
export function modAt(p: Project, t: Track, m: Mod, frame: number): number {
  if (m.kind === 'macro') { const line = heardLine(p, t, targetOf(p, t, `mods/${m.id}/value`)); return line.length ? valueOn(line, frame) : m.value; }
  if (m.kind === 'follow') { const e = envelope(p, t, m), i = Math.max(0, frame / 480), a = Math.floor(i); return (e[a] ?? 0) + ((e[a + 1] ?? 0) - (e[a] ?? 0)) * (i - a); }
  return waveAt(m, frame / roundOf(p, m));
}
/** The spans where a track can be heard at all. Groups, shared effects and the whole song: all of it. */
function spans(p: Project, t: Track): { from: number; to: number }[] {
  const end = songLength(p), out: { from: number; to: number }[] = [];
  if (t.type !== 'audio') return [{ from: 0, to: end }];
  for (const r of t.clips.flatMap((c) => (c.type === 'audio' ? [{ start: c.startFrame, end: c.startFrame + c.lengthFrames }] : [])).sort((a, b) => a.start - b.start)) { const from = Math.max(0, r.start - 4800), to = Math.min(end, r.end + SAMPLE_RATE * 3), last = out[out.length - 1]; if (last && from <= last.to) last.to = Math.max(last.to, to); else out.push({ from, to }); }
  return out;
}
const made = new WeakMap<Project['tracks'], Map<string, AutomationPoint[]>>();
/** The lines that modulators make: every knob that is moved, with what somebody drew on it below. */
export function modLines(p: Project, t: Track): { target: string; points: AutomationPoint[] }[] {
  const mods = modsOf(p, t.id).filter((m) => m.on && m.knobs.length);
  if (!mods.length) return [];
  const all = moveable(p, t), known = made.get(p.tracks) ?? new Map<string, AutomationPoint[]>(), out: { target: string; points: AutomationPoint[] }[] = []; made.set(p.tracks, known);
  for (const id of new Set(mods.flatMap((m) => m.knobs.map((k) => k.target)))) {
    const g = all.find((x) => x.id === id);
    if (!g) continue;
    const mine = mods.filter((m) => m.knobs.some((k) => k.target === id)), key = JSON.stringify([t.id, id, g.now, tempoOf(p), beatsPerBar(p), mine, pointsOf(t, id), mine.map((m) => pointsOf(t, `mods/${m.id}/value`)), (t.blocks ?? []).filter((b) => b.target === id || b.target.startsWith('mods/')), t.blocks ? t.clips.map((c) => (c.type === 'audio' ? [c.startFrame, c.lengthFrames] : 0)) : 0, unheard(p).length]), old = known.get(key);
    const points = old ?? movement(p, t, g, mine); if (!old) known.set(key, points);
    if (points.length) out.push({ target: id, points });
  }
  return out;
}
function movement(p: Project, t: Track, g: Target, mods: Mod[]): AutomationPoint[] {
  const line = heardLine(p, t, g), base = (f: number) => g.place(line.length ? valueOn(line, f) : g.now), area = spans(p, t), long = area.reduce((n, s) => n + s.to - s.from, 0), frames = new Set<number>();
  // So many looks that the line stays small, however fast it goes.
  const count = mods.reduce((n, m) => n + (m.kind === 'macro' ? 0 : m.kind === 'follow' ? long / 960 : (long / roundOf(p, m)) * marksOf(m).length), 0), every = Math.max(1, Math.ceil(count / MOST_POINTS));
  for (const s of area) {
    frames.add(s.from); frames.add(s.to);
    for (const q of line) if (q.frame > s.from && q.frame < s.to) { frames.add(q.frame); if (q.curve === 'hold') frames.add(Math.max(s.from, q.frame - 1)); }
    for (const m of mods) {
      if (m.kind === 'macro') { for (const q of heardLine(p, t, targetOf(p, t, `mods/${m.id}/value`))) if (q.frame > s.from && q.frame < s.to) frames.add(q.frame); continue; }
      if (m.kind === 'follow') { for (let f = Math.ceil(s.from / 960) * 960; f < s.to; f += 960 * every) frames.add(f); continue; }
      const round = roundOf(p, m), marks = marksOf(m);
      for (let k = Math.floor(s.from / round + m.phase) - 1; (k - m.phase) * round < s.to; k++) for (let i = 0; i < marks.length; i += marks.length > 4 ? every : 1) { const f = Math.round((k - m.phase + marks[i]) * round); if (f > s.from && f < s.to) frames.add(f); }
    }
  }
  const points = [...frames].sort((a, b) => a - b).map((frame): AutomationPoint => { const on = base(frame) + mods.reduce((n, m) => n + modAt(p, t, m, frame) * (m.knobs.find((k) => k.target === g.id)?.depth ?? 0), 0); return { frame, value: Math.round(g.value(Math.max(0, Math.min(1, on))) * 1e5) / 1e5, curve: 'linear' }; });
  // A jump takes a few thousandths of a second.
  return thin(points.flatMap((q, i) => { const a = points[i - 1]; return a && q.frame - a.frame < JUMP && q.frame - a.frame > 0 && i > 1 ? [{ ...q, frame: a.frame + JUMP }] : [q]; }).filter((q, i, x) => i === 0 || q.frame > x[i - 1].frame), g, 0.004);
}
/** Writes what it does into a line of Automation, and lets go of that knob. */
export function toLine(p: Project, id: string, mod: string, target: string): Project {
  const t = holderOf(p, id), m = modsOf(p, id).find((x) => x.id === mod), g = t && moveable(p, t).find((x) => x.id === target);
  if (!t || !m || !g) return p;
  const points = thin(movement(p, t, g, [m]), g, 0.012);
  return changeMod(setPoints(p, id, target, points), id, mod, { knobs: m.knobs.filter((k) => k.target !== target) });
}
/** Knobs that went with their effect are let go. */
export function tidyMods(p: Project): Project {
  const fix = (id: string, t: Track | undefined, mods: Mod[] | undefined): Mod[] | undefined => { if (!mods?.length || !t) return mods; const has = new Set(moveable(p, t).map((g) => g.id)); return mods.some((m) => m.knobs.some((k) => !has.has(k.target) && !k.target.startsWith('finish/'))) ? mods.map((m) => ({ ...m, knobs: m.knobs.filter((k) => has.has(k.target)) })) : mods; };
  let q = p;
  for (const t of p.tracks) { const m = fix(t.id, t, t.mods); if (m !== t.mods) q = setMods(q, t.id, m!); }
  return q;
}
// ---- Ready movements ----
export interface ReadyMod { id: string; name: string; note: string; group: string; words?: string; own?: boolean; mod: Partial<Mod>; /** What it moves: volume, left and right, or a knob of an effect, which is added when it is missing. */ knobs: { target?: 'gainDb' | 'pan'; unit?: UnitId; key?: string; params?: Record<string, number>; depth: number }[]; /** Listens to the track that looks like this, if there is one. */ listens?: RegExp }
export const READY_MODS: ReadyMod[] = [
  { id: 'pump', name: 'Pump with the kick', note: 'Ducks on every beat and swells back', group: 'Volume', words: 'sidechain duck house', mod: { kind: 'wave', wave: 'duck', rate: 5 }, knobs: [{ target: 'gainDb', depth: -0.3 }] },
  { id: 'duckvoice', name: 'Make room for the voice', note: 'Steps back while somebody sings', group: 'Volume', words: 'sidechain duck beat', mod: { kind: 'follow', attack: 20, release: 350, sense: 0.6 }, knobs: [{ target: 'gainDb', depth: -0.14 }], listens: /voc|voice|lead|rap/i },
  { id: 'gate', name: 'Trance gate', note: 'Chops a held sound into a rhythm', group: 'Volume', words: 'chop rhythm', mod: { kind: 'steps', rate: 3, steps: [0, 1, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1, 0, 1, 0], smooth: 0.12 }, knobs: [{ target: 'gainDb', depth: -1 }] },
  { id: 'breathe', name: 'Breathing', note: 'Comes and goes over two bars', group: 'Volume', mod: { kind: 'wave', wave: 'sine', rate: 2 }, knobs: [{ target: 'gainDb', depth: 0.08 }] },
  { id: 'wobble', name: 'Wobble', note: 'The filter opens and closes on eighths', group: 'Filter', words: 'dubstep bass', mod: { kind: 'wave', wave: 'sine', rate: 6 }, knobs: [{ unit: 'muffle', key: 'sweep', params: { sweep: -0.5, edge: 0.35 }, depth: 0.22 }] },
  { id: 'sweep', name: 'Slow sweep', note: 'Opens and closes over eight bars', group: 'Filter', mod: { kind: 'wave', wave: 'tri', rate: 0 }, knobs: [{ unit: 'muffle', key: 'sweep', params: { sweep: -0.42 }, depth: 0.2 }] },
  { id: 'sing', name: 'Opens when you sing louder', note: 'Quiet is dark, loud is bright', group: 'Filter', words: 'envelope follower auto wah', mod: { kind: 'follow', attack: 15, release: 200, sense: 0.5 }, knobs: [{ unit: 'muffle', key: 'sweep', params: { sweep: -0.6 }, depth: 0.3 }] },
  { id: 'stepfilter', name: 'Filter in steps', note: 'Jumps to another colour on every step', group: 'Filter', mod: { kind: 'steps', rate: 3, steps: [0, 0.8, 0.3, 1, 0.1, 0.6, 0.9, 0.4], smooth: 0.1 }, knobs: [{ unit: 'muffle', key: 'sweep', params: { sweep: -0.8, edge: 0.3 }, depth: 0.4 }] },
  { id: 'sides', name: 'Side to side', note: 'Walks from left to right and back', group: 'Left and right', words: 'auto pan', mod: { kind: 'wave', wave: 'sine', rate: 3 }, knobs: [{ target: 'pan', depth: 0.4 }] },
  { id: 'pingpong', name: 'Left, right, left', note: 'Jumps on every quarter', group: 'Left and right', mod: { kind: 'wave', wave: 'square', rate: 4 }, knobs: [{ target: 'pan', depth: 0.35 }] },
  { id: 'drift', name: 'Never still', note: 'Wanders a little, like an old tape', group: 'Left and right', mod: { kind: 'random', rate: 3, smooth: 1 }, knobs: [{ target: 'pan', depth: 0.2 }, { target: 'gainDb', depth: 0.03 }] },
  { id: 'throw', name: 'More room at the end', note: 'The reverb grows on the last beat of a bar', group: 'Rooms', mod: { kind: 'steps', rate: 3, steps: [0, 0, 0, 1], smooth: 0.3 }, knobs: [{ unit: 'space', key: 'mix', params: { mix: 0.12 }, depth: 0.5 }] },
  { id: 'build', name: 'One knob for a build-up', note: 'Darker, wetter and quieter with one macro', group: 'Macros', words: 'riser drop', mod: { kind: 'macro', value: 0 }, knobs: [{ unit: 'muffle', key: 'sweep', params: { sweep: 0 }, depth: 0.3 }, { unit: 'space', key: 'mix', params: { mix: 0.05 }, depth: 0.5 }, { target: 'gainDb', depth: -0.05 }] },
];
export const MOD_GROUPS = ['Volume', 'Filter', 'Left and right', 'Rooms', 'Macros'] as const;
export function putReady(p: Project, id: string, x: ReadyMod): { project: Project; mod: string } | string {
  if (modsOf(p, id).length >= MOST_MODS) return `${MOST_MODS} movements are the most for one track`;
  let q = p; const knobs: Mod['knobs'] = [];
  for (const k of x.knobs) {
    if (k.target) { if (id === WHOLE && k.target === 'pan') return 'The whole song has no left and right'; knobs.push({ target: k.target, depth: k.depth }); continue; }
    const u = unitById(k.unit!)!, t = q.tracks.find((y) => y.id === id);
    if (!t) return 'This needs an effect, and the whole song has none. Choose a track';
    let e = t.effects.find((y) => unitOf(y.type)?.id === u.id)?.id;
    if (!e) { const r = addEffect(q, id, u); if (!r) return 'There is no room for another effect'; e = r.id; q = { ...r.project, tracks: r.project.tracks.map((y) => (y.id === id ? { ...y, effects: y.effects.map((z) => (z.id === e ? { ...z, params: { ...z.params, ...k.params } } : z)) } : y)) }; }
    knobs.push({ target: `effects/${e}/${k.key}`, depth: k.depth });
  }
  const from = x.listens ? p.tracks.find((t) => t.id !== id && t.type === 'audio' && (t.role === 'voice' || x.listens!.test(t.name)))?.id ?? '' : '', m: Mod = { ...NEW_MOD, ...x.mod, id: newId('mod'), name: x.name, from, knobs };
  return { project: setMods(q, id, [...modsOf(q, id), m]), mod: m.id };
}
