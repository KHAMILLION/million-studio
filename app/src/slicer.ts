// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import type { SongKey } from './format.ts';
import { notesOf } from './tune.ts';

// Slicer: one sound is cut into pieces, every piece becomes a pad, and a grid of
// steps plays the pads in a new order. The engine makes one new clip of it.

export type CutBy = 'hit' | 'beat' | 'equal' | 'hand';
export const CUTS = [{ id: 'hit', name: 'Every hit' }, { id: 'beat', name: 'Beat' }, { id: 'equal', name: 'Equal' }, { id: 'hand', name: 'By hand' }] as const;
export const MOST_PADS = 32, MOST_BARS = 16, LEAST_CUT = 1200; // 25 ms
/** One piece of the sound. It lasts until the next one begins. Fades in ms. */
export interface Pad { at: number; semitones: number; gainDb: number; pan: number; fadeIn: number; fadeOut: number; filter: number; reverse: boolean }
export const PAD: Omit<Pad, 'at'> = { semitones: 0, gainDb: 0, pan: 0, fadeIn: 1, fadeOut: 5, filter: 0, reverse: false };
/** What a step plays. `up` in half tones, `times` so often within the step. */
export interface Step { pad: number; up?: number; back?: boolean; times?: number }
export interface SlicePlan { cut: CutBy; /** 0 to 1 for hits, a place in BEATS, or a number of pieces. */ many: number; pads: Pad[]; steps: (Step | null)[]; /** Steps in a beat. */ fine: 2 | 3 | 4; swing: number; /** A piece stops when the next one begins. */ short: boolean; over: number; /** For one sound in the middle of its bar: where its first beat lies. */ lead?: number }
export const BEATS = [{ name: '1 bar', beats: 0 }, { name: '1/2', beats: 2 }, { name: '1/4', beats: 1 }, { name: '1/8', beats: 0.5 }, { name: '1/16', beats: 0.25 }] as const;
export const FINE = [{ id: 2, name: '1/8' }, { id: 3, name: '1/8 T' }, { id: 4, name: '1/16' }] as const;
export interface HitAt { at: number; strength: number }
/** A clip remembers how it was cut, and can be opened here again. */
export interface SlicesMade { plan: SlicePlan; piece: { asset: string; from: number; length: number; semitones: number; voice: boolean; name: string }; bpm: number }

const near = (pads: Pad[], at: number): Pad | undefined => pads.find((x) => Math.abs(x.at - at) < 480);
/** Pads for these cuts. One that was there already keeps its settings. */
export function padsAt(cuts: number[], length: number, old: Pad[] = []): Pad[] {
  const all = [...new Set([0, ...cuts.map(Math.round)])].filter((x) => x >= 0 && x < length - LEAST_CUT).sort((a, b) => a - b), out: number[] = [];
  for (const x of all) if (!out.length || x - out[out.length - 1] >= LEAST_CUT) out.push(x);
  return out.slice(0, MOST_PADS).map((at) => ({ ...PAD, ...near(old, at), at }));
}
/** So many hits are in the sound that are at least this clear. The slider goes from two pieces to all of them. */
export function cutsOf(cut: CutBy, many: number, length: number, hits: HitAt[], framesPerBeat: number, beatsPerBar: number, lead = 0): number[] {
  if (cut === 'hit') { const list = hits.filter((h) => h.at >= LEAST_CUT), n = Math.max(1, Math.round(Math.min(1, Math.max(0, many)) * Math.min(MOST_PADS - 1, list.length))); return [...list].sort((a, b) => b.strength - a.strength).slice(0, n).map((h) => h.at).sort((a, b) => a - b); }
  if (cut === 'beat') { const step = framesPerBeat * (BEATS[many]?.beats || beatsPerBar), out: number[] = []; for (let x = lead > 0 ? lead : step; x < length && out.length < MOST_PADS; x += step) out.push(x); return out; }
  if (cut === 'equal') { const n = Math.max(2, Math.min(MOST_PADS, Math.round(many))); return Array.from({ length: n - 1 }, (_, i) => ((i + 1) * length) / n); }
  return [];
}
export const padEnd = (pads: Pad[], i: number, length: number): number => pads[i + 1]?.at ?? length;
/** The steps point to the same pieces when a cut was put in or taken out. */
const shift = (steps: (Step | null)[], f: (pad: number) => number): (Step | null)[] => steps.map((x) => (x ? { ...x, pad: Math.max(0, f(x.pad)) } : x));
export function addCut(p: SlicePlan, at: number, length: number): { plan: SlicePlan; pad: number } | null {
  const i = p.pads.findIndex((x, k) => at > x.at && at < padEnd(p.pads, k, length));
  if (i < 0 || p.pads.length >= MOST_PADS || at - p.pads[i].at < LEAST_CUT || padEnd(p.pads, i, length) - at < LEAST_CUT) return null;
  return { plan: { ...p, pads: [...p.pads.slice(0, i + 1), { ...p.pads[i], at: Math.round(at) }, ...p.pads.slice(i + 1)], steps: shift(p.steps, (n) => (n > i ? n + 1 : n)) }, pad: i + 1 };
}
export function dropCut(p: SlicePlan, i: number): SlicePlan { return i < 1 || i >= p.pads.length ? p : { ...p, pads: p.pads.filter((_, k) => k !== i), steps: shift(p.steps, (n) => (n >= i ? n - 1 : n)) }; }
export function moveCut(p: SlicePlan, i: number, at: number, length: number): SlicePlan {
  if (i < 1 || i >= p.pads.length) return p;
  const low = p.pads[i - 1].at + LEAST_CUT, high = padEnd(p.pads, i, length) - LEAST_CUT;
  return { ...p, pads: p.pads.map((x, k) => (k === i ? { ...x, at: Math.round(Math.max(low, Math.min(high, at))) } : x)) };
}
export const setPad = (p: SlicePlan, i: number, x: Partial<Pad>): SlicePlan => ({ ...p, pads: p.pads.map((q, k) => (k === i ? { ...q, ...x } : q)) });
export const stepsPerBar = (p: Pick<SlicePlan, 'fine'>, beatsPerBar: number): number => p.fine * beatsPerBar;
export const barsOf = (p: SlicePlan, beatsPerBar: number): number => Math.max(1, Math.ceil(p.steps.length / stepsPerBar(p, beatsPerBar)));
export function setBars(p: SlicePlan, bars: number, beatsPerBar: number): SlicePlan {
  const n = Math.max(1, Math.min(MOST_BARS, bars)) * stepsPerBar(p, beatsPerBar), old = p.steps;
  return { ...p, steps: Array.from({ length: n }, (_, i) => (i < old.length ? old[i] : old.length ? old[i % old.length] : null)) };
}
/** Another fineness: every step stays at its moment as well as it can. */
export function setFine(p: SlicePlan, fine: SlicePlan['fine'], beatsPerBar: number): SlicePlan {
  const bars = barsOf(p, beatsPerBar), next: (Step | null)[] = Array.from({ length: bars * fine * beatsPerBar }, () => null);
  p.steps.forEach((x, i) => { const at = Math.round((i / p.fine) * fine); if (x && at < next.length && !next[at]) next[at] = x; });
  return { ...p, fine, steps: next };
}
// ---- New orders ----
const roller = (seed: number) => { let r = (Math.abs(Math.round(seed)) % 2147483646) + 1; return (n: number) => { r = (r * 48271) % 2147483647; return Math.floor((r / 2147483647) * n); }; };
export interface Order { id: string; name: string; note: string; group: string; make: (p: SlicePlan, x: { length: number; framesPerBeat: number; beatsPerBar: number; key?: SongKey; seed: number }) => SlicePlan }
/** Every piece at the step where it lies in the sound itself. */
function asItWas(p: SlicePlan, x: { length: number; framesPerBeat: number; beatsPerBar: number }): SlicePlan {
  const one = x.framesPerBeat / p.fine, per = stepsPerBar(p, x.beatsPerBar), bars = Math.max(1, Math.min(MOST_BARS, Math.round(x.length / one / per + 0.3))), steps: (Step | null)[] = Array.from({ length: bars * per }, () => null);
  p.pads.forEach((q, i) => { let at = Math.round((q.at - (p.lead ?? 0)) / one); while (at >= 0 && at < steps.length && steps[at]) at++; if (at >= 0 && at < steps.length) steps[at] = { pad: i }; });
  return { ...p, steps };
}
const over = (p: SlicePlan, f: (x: Step | null, i: number, all: (Step | null)[]) => Step | null): SlicePlan => ({ ...p, steps: p.steps.map(f) });
export const ORDERS: Order[] = [
  { id: 'same', name: 'Same order', note: 'As it was, every piece on the grid', group: 'Order', make: asItWas },
  { id: 'back', name: 'Last one first', note: 'The pieces from the end to the start', group: 'Order', make: (p, x) => { const a = asItWas(p, x), n = a.pads.length; return over(a, (q) => q && { pad: n - 1 - q.pad }); } },
  { id: 'rewind', name: 'Backwards', note: 'Every second piece turned round', group: 'Order', make: (p, x) => { let k = 0; return over(asItWas(p, x), (q) => q && (k++ % 2 ? { ...q, back: true } : q)); } },
  { id: 'random', name: 'Random', note: 'Thrown like dice. Tap again for another throw', group: 'Order', make: (p, x) => { const r = roller(x.seed * 7919 + 17), a = asItWas(p, x); return over(a, (q, i) => (q || (i % 2 === 0 && r(3) === 0) ? { pad: r(a.pads.length) } : null)); } },
  { id: 'swap', name: 'Halves swapped', note: 'The second half of every bar comes first', group: 'Order', make: (p, x) => { const a = asItWas(p, x), per = stepsPerBar(a, x.beatsPerBar), h = Math.floor(per / 2); return over(a, (_q, i, all) => all[Math.floor(i / per) * per + ((i % per) + h) % per] ?? null); } },
  { id: 'stutter', name: 'Stutter', note: 'The end of every bar stumbles', group: 'Rhythm', make: (p, x) => { const a = asItWas(p, x), per = stepsPerBar(a, x.beatsPerBar); return over(a, (q, i, all) => { const s = i % per, from = per - a.fine; if (s < from) return q; let k = i - (s - from); while (k > 0 && !all[k]) k--; return all[k] ? { pad: all[k]!.pad, times: s === per - 1 ? 2 : 1 } : q; }); } },
  { id: 'rolls', name: 'Rolls', note: 'The last beat plays faster and faster', group: 'Rhythm', make: (p, x) => { const a = asItWas(p, x), n = a.steps.length; let last = 0; return over(a, (q, i) => { if (i < n - a.fine) { if (q) last = q.pad; return q; } const k = i - (n - a.fine); return { pad: last, times: k + 1 }; }); } },
  { id: 'half', name: 'Half time', note: 'Half as fast, with room between', group: 'Rhythm', make: (p, x) => { const a = asItWas(p, x), n = Math.min(MOST_BARS * stepsPerBar(a, x.beatsPerBar), a.steps.length * 2), steps: (Step | null)[] = Array.from({ length: n }, () => null); a.steps.forEach((q, i) => { if (q && i * 2 < n) steps[i * 2] = q; }); return { ...a, steps, short: false }; } },
  { id: 'threes', name: '3 and 3 and 2', note: 'The rhythm under Afrobeats and dancehall', group: 'Rhythm', make: (p, x) => { const a = asItWas(p, x); let k = 0; return over(a, (_q, i) => { const s = i % 8; return s === 0 || s === 3 || s === 6 ? { pad: k++ % a.pads.length } : null; }); } },
  { id: 'melody', name: 'Vocal chop melody', note: 'One piece sings a tune in the key of the song', group: 'Melody', make: (p, x) => { const r = roller(x.seed * 104729 + 5), own = notesOf(x.key), set = own.length === 7 ? own : [0, 2, 3, 5, 7, 8, 10], root = own.length === 7 && x.key ? x.key.root : 0, from = Math.max(0, set.indexOf(root)), deg = (d: number) => { const j = from + d; return set[((j % 7) + 7) % 7] + 12 * Math.floor(j / 7) - root; }, lines = [[0, 2, 4, 2, 1, 0, -3, 0], [4, 4, 2, 0, 1, 2, 0, -1], [0, 4, 5, 4, 2, 4, 1, 0], [7, 4, 2, 4, 5, 4, 2, 1]], line = lines[r(lines.length)], beats = [0, 3, 6, 8, 11, 14], per = stepsPerBar({ fine: 4 }, x.beatsPerBar), pick = [r(p.pads.length), r(p.pads.length), r(p.pads.length)];
      let k = 0; const steps: (Step | null)[] = Array.from({ length: per * 2 }, (_, i) => { const s = i % per; if (!beats.includes(s)) return null; const d = deg(line[k % line.length]); k++; return { pad: pick[k % 3 === 2 ? 1 : k % 7 === 6 ? 2 : 0], ...(d ? { up: d } : {}) }; }); return { ...p, fine: 4, steps, short: true, pads: p.pads.map((q) => ({ ...q, fadeIn: Math.max(q.fadeIn, 4), fadeOut: Math.max(q.fadeOut, 30) })) }; } },
  { id: 'answer', name: 'Call and answer', note: 'One piece, then the same one lower', group: 'Melody', make: (p, x) => { const per = stepsPerBar(p, x.beatsPerBar), half = Math.floor(per / 2); let k = 0; return { ...p, steps: Array.from({ length: per * 4 }, (_, i) => { const s = i % per; if (s !== 0 && s !== half) return null; const pad = Math.floor(k / 2) % p.pads.length; return k++ % 2 ? { pad, up: -5 } : { pad }; }) }; } },
  { id: 'break', name: 'Drum break', note: 'A loop cut and thrown around, the first beat stays', group: 'Drums', make: (p, x) => { const r = roller(x.seed * 31337 + 3), a = asItWas(p, x), per = stepsPerBar(a, x.beatsPerBar), n = a.pads.length; return over(a, (q, i) => { const s = i % per; if (!q) return null; if (s === 0) return { pad: 0 }; const d = r(6); return d < 3 ? q : d === 3 ? { pad: r(n) } : d === 4 ? { ...q, times: 2 } : { ...q, back: r(2) === 0 }; }); } },
  { id: 'jungle', name: 'Jungle', note: 'Fast rolls and pieces a little higher', group: 'Drums', make: (p, x) => { const r = roller(x.seed * 65537 + 9), a = asItWas({ ...p, fine: 4 }, x), n = a.pads.length; return over(a, (q, i) => (i % 4 === 0 ? q ?? { pad: r(n) } : q && r(3) === 0 ? { pad: r(n), up: 2, times: 1 + r(3) } : q)); } },
];
export const ORDER_GROUPS = ['Order', 'Rhythm', 'Melody', 'Drums'] as const;
export const NO_STEPS = (beatsPerBar: number): (Step | null)[] => Array.from({ length: 4 * beatsPerBar }, () => null);

// ---- For the engine ----
export interface Row { from: number; length: number; at: number; most: number; semitones: number; gain: number; pan: number; in: number; out: number; filter: number; reverse: boolean }
const rowOf = (q: Pad, from: number, length: number, at: number, most: number, up = 0, back = false, base = 0): Row => ({ from: Math.round(from), length: Math.round(length), at: Math.round(at), most: Math.max(1, Math.round(most)), semitones: Math.max(-24, Math.min(24, Math.round((q.semitones + up + base) * 100) / 100)), gain: q.gainDb <= -59.5 ? 0 : 10 ** (q.gainDb / 20), pan: q.pan, in: Math.round(q.fadeIn * 48), out: Math.round(q.fadeOut * 48), filter: q.filter, reverse: q.reverse !== back });
/** Every piece that is heard, where it lies in the new clip, and how long that is. `base`: where the piece begins in its file. */
export function rowsOf(p: SlicePlan, x: { from: number; length: number; framesPerBeat: number; semitones?: number }): { rows: Row[]; frames: number } {
  const one = x.framesPerBeat / p.fine, whole = Math.round(one * p.steps.length), rows: Row[] = [], late = Math.max(0, Math.min(1, p.swing)) * one * 0.5, when = (i: number) => i * one + (i % 2 ? late : 0);
  for (let round = 0; round < p.over; round++) p.steps.forEach((s, i) => {
    const q = s && p.pads[s.pad];
    if (!s || !q) return;
    let next = i + 1;
    while (next < p.steps.length && !p.steps[next]) next++;
    const at = round * whole + when(i), room = (next < p.steps.length ? when(next) : whole) - when(i), long = padEnd(p.pads, s.pad, x.length) - q.at, n = Math.max(1, s.times ?? 1), each = one / n;
    for (let k = 0; k < n; k++) rows.push(rowOf(q, x.from + q.at, long, at + k * each, Math.min(k < n - 1 ? each : p.short ? room - (n - 1) * each : long, long), s.up ?? 0, !!s.back, x.semitones ?? 0));
  });
  return { rows, frames: whole * p.over };
}
/** One pad by itself. */
export const padRow = (p: SlicePlan, i: number, x: { from: number; length: number; semitones?: number }, step?: Step): { rows: Row[]; frames: number } => { const q = p.pads[i], long = padEnd(p.pads, i, x.length) - q.at; return { rows: [rowOf(q, x.from + q.at, long, 0, long, step?.up ?? 0, !!step?.back, x.semitones ?? 0)], frames: Math.max(4800, Math.round(long)) }; };
const n5 = (n: number) => String(Math.round(n * 1e4) / 1e4);
export const rowText = (rows: Row[]): string => rows.map((r) => `${r.from},${r.length},${r.at},${r.most},${n5(r.semitones)},${n5(r.gain)},${n5(r.pan)},${r.in},${r.out},${n5(r.filter)},${r.reverse ? 1 : 0};`).join('');
/** So often it can be laid one after the other, so that the sound stays under five minutes. */
export const mostOver = (p: SlicePlan, framesPerBeat: number): number => Math.max(1, Math.min(8, Math.floor((48000 * 290) / ((framesPerBeat / p.fine) * Math.max(1, p.steps.length)))));
export const soundPlan = (plan: unknown): plan is SlicePlan => { const p = plan as SlicePlan, ok = (...n: unknown[]) => n.every((x) => typeof x === 'number' && Number.isFinite(x)); return !!p && Array.isArray(p.pads) && p.pads.length > 0 && p.pads.length <= MOST_PADS && p.pads.every((q, i) => q && ok(q.at, q.semitones, q.gainDb, q.pan, q.fadeIn, q.fadeOut, q.filter) && (i === 0 || q.at > p.pads[i - 1].at)) && Array.isArray(p.steps) && p.steps.length <= 2000 && p.steps.every((s) => s === null || (s && Number.isInteger(s.pad) && s.pad >= 0)) && ok(p.many, p.swing, p.over) && [2, 3, 4].includes(p.fine); };
