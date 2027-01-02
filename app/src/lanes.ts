// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

// Automation: lines that move a knob while the song plays. Plain data and
// pure functions. A line belongs to one knob of one track, and its points are
// places in the song. What the engine gets is worked out here as well.

import { blockPoints, blockSpan, blocksOf, clipsOf } from './blocks.ts';
import { placeOf, typed, typedIn, unitOf, valueAt as knobValue } from './effects.ts';
import { spread } from './curves.ts';
import type { AudioClip, AutomationLane, AutomationPoint, Project, Track, Tune } from './format.ts';
import { modLines } from './mods.ts';
import { newId, tempoOf } from './format.ts';
import { masterChain } from './master.ts';
import { numbersOf, resting } from './tune.ts';

// ---- Volume, as all sliders show it: most of the way for the loudness people really use ----
export const toSlider = (db: number): number => (db <= -60 ? 0 : db < -20 ? ((db + 60) / 40) * 0.3 : 0.3 + ((db + 20) / 32) * 0.7);
export const fromSlider = (x: number): number => Math.round((x >= 1 ? 12 : x <= 0 ? -60 : x < 0.3 ? -60 + (x / 0.3) * 40 : -20 + ((x - 0.3) / 0.7) * 32) * 10) / 10;
export const dbText = (n: number): string => (n <= -59.5 ? 'Off' : `${n > 0 ? '+' : ''}${n.toFixed(1)}`);

/** One knob that can have a line. `now` is where it stands without one, and `place` its height on the lane, 0 to 1. */
export interface Target { id: string; name: string; short: string; group: string; now: number; place: (v: number) => number; value: (x: number) => number; show: (v: number) => string; step?: boolean; /** How many steps it has, when more than on and off. */ steps?: number; straight?: boolean; /** A value as it is typed, and back. */ text: (v: number) => string; read: (n: number) => number }
const even = (min: number, max: number) => ({ place: (v: number) => Math.max(0, Math.min(1, (v - min) / (max - min))), value: (x: number) => min + Math.max(0, Math.min(1, x)) * (max - min), straight: true });
const pc = (n: number) => `${Math.round(n * 100)}%`;
const side = (v: number) => (Math.abs(v) < 0.005 ? 'Middle' : `${Math.round(Math.abs(v) * 100)} ${v < 0 ? 'left' : 'right'}`);
const TUNE: { key: 'level' | 'vibrato' | 'tone' | 'humanize' | 'amount' | 'voicesDb'; name: string; min: number; max: number; show: (v: number) => string }[] = [
  { key: 'level', name: 'Autotune', min: 0, max: 1, show: pc }, { key: 'amount', name: 'Strength', min: 0, max: 1, show: pc }, { key: 'humanize', name: 'Humanize', min: 0, max: 1, show: pc },
  { key: 'vibrato', name: 'Vibrato', min: 0, max: 100, show: (v) => `${Math.round(v)}` }, { key: 'tone', name: 'Voice tone', min: -6, max: 6, show: (v) => `${v > 0.05 ? '+' : ''}${v.toFixed(1)}` }, { key: 'voicesDb', name: 'Harmonies', min: -24, max: 12, show: (v) => `${dbText(v)} dB` },
];
const short = (v: number) => String(Math.round(v * 10) / 10), within = (min: number, max: number, by = 1) => ({ text: (v: number) => short(v * by), read: (n: number) => Math.max(min, Math.min(max, n / by)) });
const volume = { ...within(-60, 12), place: toSlider, value: fromSlider, show: (v: number) => (v <= -59.5 ? 'Off' : `${dbText(v)} dB`) };

// ---- The whole song, which has lines like a track ----
export const WHOLE = 'master';
const whole = new WeakMap<Project['master'], Track>();
/** The whole song as something that carries lines. It has no clips and stands in no list of tracks. */
export function wholeOf(p: Project): Track {
  let t = whole.get(p.master);
  if (!t) { t = { id: WHOLE, type: 'group', role: 'other', name: 'Whole song', color: '#C9CEC7', gainDb: p.master.gainDb, pan: 0, mute: false, solo: false, effects: [], automation: p.master.automation, ...(p.master.mods ? { mods: p.master.mods } : {}), clips: [], takeGroups: [] }; whole.set(p.master, t); }
  return t;
}
/** What a line belongs to: a track, or the whole song. */
export const holderOf = (p: Project, id: string): Track | undefined => (id === WHOLE ? wholeOf(p) : p.tracks.find((t) => t.id === id));
function wholeTargets(p: Project): Target[] {
  const f = p.master.finish, out: Target[] = [{ id: 'gainDb', name: 'Volume', short: 'Volume', group: '', now: p.master.gainDb, ...volume }];
  if (f && f.lufs > -60) out.push(
    { id: 'finish/amount', name: 'How loud', short: 'How loud', group: 'Mastering', now: f.amount, ...even(0, 1), ...within(0, 1, 100), show: pc },
    { id: 'finish/on', name: 'On and off', short: 'On, off', group: 'Mastering', now: f.on ? 1 : 0, place: (v) => (v >= 0.5 ? 0.82 : 0.18), value: (x) => (x >= 0.5 ? 1 : 0), show: (v) => (v >= 0.5 ? 'On' : 'Off'), step: true, ...within(0, 1) });
  return out;
}
/** Every knob of a track that can move, in groups. The first group are the ones of the mixer. */
export function targetsOf(p: Project, t: Track): Target[] {
  if (t.id === WHOLE) return wholeTargets(p);
  const out: Target[] = [
    { id: 'gainDb', name: 'Volume', short: 'Volume', group: '', now: t.gainDb, ...volume },
    { id: 'pan', name: 'Left and right', short: 'Left, right', group: '', now: t.pan, ...even(-1, 1), ...within(-1, 1, 100), show: side },
  ];
  for (const m of t.mods ?? []) if (m.kind === 'macro') out.push({ id: `mods/${m.id}/value`, name: m.name || 'Macro', short: m.name || 'Macro', group: 'Modulators', now: m.value, ...even(0, 1), ...within(0, 1, 100), show: pc });
  for (const s of t.sends ?? []) { const to = p.tracks.find((x) => x.id === s.to); if (to) out.push({ id: `sends/${s.to}`, name: `Into ${to.name}`, short: to.name, group: '', now: s.gainDb, ...volume }); }
  if (t.tune?.on) for (const k of TUNE) if (k.key !== 'voicesDb' || numbersOf(t.tune).layers.length) out.push({ id: `tune/${k.key}`, name: k.name, short: k.name, group: 'Milli Tune', now: t.tune[k.key], ...even(k.min, k.max), ...within(k.min, k.max, k.show(k.max).includes('%') ? 100 : 1), show: k.show });
  const seen = new Map<string, number>();
  for (const e of t.effects) {
    const u = unitOf(e.type);
    if (!u) continue;
    const n = (seen.get(u.name) ?? 0) + 1, group = n > 1 ? `${u.name} ${n}` : u.name; seen.set(u.name, n);
    for (const k of u.knobs) out.push({ id: `effects/${e.id}/${k.key}`, name: k.name, short: k.name, group, now: e.params[k.key] ?? k.rest, place: (v) => placeOf(k, v), value: (x) => knobValue(k, x), show: k.show, straight: !k.log, text: (v) => short(v * typed(k)), read: (n) => typedIn(k, n) });
    if (u.ways) { const w = u.ways, n = w.names.length; out.push({ id: `effects/${e.id}/${w.key}`, name: w.name ?? 'Kind', short: w.name ?? 'Kind', group, now: e.params[w.key] ?? u.old?.[w.key] ?? w.rest, place: (v) => 0.16 + (0.68 * Math.round(v)) / (n - 1), value: (x) => Math.max(0, Math.min(n - 1, Math.round(((x - 0.16) / 0.68) * (n - 1)))), show: (v) => w.names[Math.max(0, Math.min(n - 1, Math.round(v)))], step: true, steps: n, ...within(0, n - 1) }); }
    out.push({ id: `effects/${e.id}/on`, name: 'On and off', short: 'On, off', group, now: e.enabled ? 1 : 0, place: (v) => (v >= 0.5 ? 0.82 : 0.18), value: (x) => (x >= 0.5 ? 1 : 0), show: (v) => (v >= 0.5 ? 'On' : 'Off'), step: true, ...within(0, 1) });
  }
  return out;
}
export const targetOf = (p: Project, t: Track | undefined, id: string): Target | undefined => (t ? targetsOf(p, t).find((x) => x.id === id) : undefined);

// ---- Lines ----
export const pointsOf = (t: Track | undefined, target: string): AutomationPoint[] => t?.automation.find((l) => l.target === target)?.points ?? [];
export function valueOn(points: AutomationPoint[], frame: number): number {
  if (!points.length) return 0;
  if (frame <= points[0].frame) return points[0].value;
  const last = points[points.length - 1];
  if (frame >= last.frame) return last.value;
  let lo = 0, hi = points.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (points[m].frame <= frame) lo = m; else hi = m; }
  const a = points[lo], b = points[hi];
  return a.curve === 'hold' ? a.value : a.value + ((b.value - a.value) * (frame - a.frame)) / (b.frame - a.frame);
}
const MOMENT = 96; // 2 ms, so that a line that begins somewhere else never clicks
const heard = new WeakMap<Track, Map<string, AutomationPoint[]>>();
/** What a knob does through the whole song, in straight pieces: its line, and over it the blocks that lie on the clips. Nothing when nobody moves it. */
export function heardLine(p: Project, t: Track | undefined, g: Target | undefined): AutomationPoint[] {
  if (!t || !g) return [];
  const own = pointsOf(t, g.id), blocks = blocksOf(t, g.id).filter((b) => !b.off);
  if (!blocks.length) return spread(own, g);
  const bpm = tempoOf(p), key = `${g.id}|${g.now}|${bpm}`, known = heard.get(t) ?? new Map<string, AutomationPoint[]>(), old = known.get(key);
  if (old) return old;
  heard.set(t, known);
  // Where two lie over each other, the one that was made last is heard.
  let all: { from: number; to: number; points: AutomationPoint[]; /** It goes up to the end of its clip. */ out: boolean }[] = [];
  const clips = clipsOf(t);
  for (const b of blocks) {
    const s = blockSpan(t, b), points = s ? blockPoints(t, b, g, bpm) : [];
    if (!s || !points.length) continue;
    all = all.flatMap((x) => (x.to <= s.from || x.from >= s.to ? [x] : [...(x.from < s.from ? [{ ...x, to: s.from, out: false }] : []), ...(x.to > s.to ? [{ ...x, from: s.to }] : [])]));
    all.push({ ...s, points: thin(spread(points, g), g, 0.004), out: clips.some((c) => c.id === b.clip && c.to <= s.to) });
  }
  all.sort((a, b) => a.from - b.from);
  const base = spread(own, g), rest = (f: number) => clean(base.length ? drawnOn(base, f, g, base) : g.now), curve = g.step ? 'hold' as const : 'linear' as const, out: AutomationPoint[] = [];
  const put = (frame: number, value: number, c: AutomationPoint['curve'] = curve) => { const f = Math.round(frame), last = out[out.length - 1]; if (last && f <= last.frame) { if (f === last.frame) out[out.length - 1] = { frame: f, value, curve: c }; } else out.push({ frame: f, value, curve: c }); };
  const jump = (at: number, value: number) => { if (!g.step && out.length) { put(at, out[out.length - 1].value); put(at + MOMENT, value); } else put(at, value); };
  const under = (from: number, to: number) => { for (const q of base) if (q.frame > from && q.frame < to) put(q.frame, q.value, q.curve); };
  if (all.length && all[0].from > 0) { put(0, rest(0)); under(0, all[0].from); if (base.length) put(all[0].from, rest(all[0].from - 1)); }
  all.forEach((x, i) => {
    const at = (f: number) => clean(drawnOn(x.points, f, g, x.points)), next = all[i + 1]?.from ?? Infinity;
    jump(x.from, at(x.from + (g.step || !out.length ? 0 : MOMENT)));
    for (const q of x.points) if (q.frame > x.from + MOMENT && q.frame < x.to) put(q.frame, q.value, q.curve);
    put(x.to, at(x.to - 1));
    if (next <= x.to) return;
    // Behind its clip there is only what rings out, and that stays as the block left it.
    const clip = clips.find((c) => c.from >= x.to)?.from ?? Infinity, back = x.out && !base.length ? clip : x.to;
    if (back >= next || back === Infinity) return;
    jump(back, rest(back + MOMENT)); under(back + MOMENT, next); if (next < Infinity && base.length) put(next, rest(next - 1));
  });
  known.set(key, out);
  return out;
}
/** Every knob of a track that is moved, by a line or by a block. */
export const movedKnobs = (t: Track): string[] => [...new Set([...t.automation.filter((l) => l.points.length).map((l) => l.target), ...(t.blocks ?? []).map((b) => b.target)])];
/** The same, as straight as it is drawn: in the way of the knob. */
export const drawnOn = (line: AutomationPoint[], frame: number, g: Pick<Target, 'place' | 'value' | 'straight' | 'step'>, points = spread(line, g)): number =>
  (g.straight || g.step ? valueOn(points, frame) : g.value(valueOn(points.map((q) => ({ ...q, value: g.place(q.value) })), frame)));
/** Puts a line on a knob. Without points there is none. */
export function setPoints(p: Project, trackId: string, target: string, points: AutomationPoint[]): Project {
  const lane: AutomationLane = { target, points }, put = (all: AutomationLane[]): AutomationLane[] => (!points.length ? all.filter((l) => l.target !== target) : all.some((l) => l.target === target) ? all.map((l) => (l.target === target ? lane : l)) : [...all, lane]);
  return trackId === WHOLE ? { ...p, master: { ...p.master, automation: put(p.master.automation) } } : { ...p, tracks: p.tracks.map((t) => (t.id === trackId ? { ...t, automation: put(t.automation) } : t)) };
}
const clean = (v: number): number => Math.round(v * 1e5) / 1e5;
/** A new point. Where one is already, it moves there. */
export function addPoint(points: AutomationPoint[], frame: number, value: number, step = false): { points: AutomationPoint[]; at: number } {
  const f = Math.max(0, Math.round(frame)), next: AutomationPoint = { frame: f, value: clean(value), curve: step ? 'hold' : 'linear' }, all = [...points.filter((q) => q.frame !== f), next].sort((a, b) => a.frame - b.frame);
  return { points: all, at: all.indexOf(next) };
}
/** A point goes with the finger, and never past the ones beside it. */
export function movePoint(points: AutomationPoint[], at: number, frame: number, value: number): AutomationPoint[] {
  const low = at > 0 ? points[at - 1].frame + 240 : 0, high = at < points.length - 1 ? points[at + 1].frame - 240 : Infinity;
  return points.map((q, i) => (i === at ? { ...q, frame: Math.max(low, Math.min(high, Math.round(Math.max(0, frame)))), value: clean(value) } : q));
}
/** The whole line up or down, as when its knob is turned. */
export function shiftLine(points: AutomationPoint[], g: Target, from: number, to: number): AutomationPoint[] {
  const by = g.place(to) - g.place(from);
  return points.map((q) => ({ ...q, value: clean(g.step ? to : g.value(g.place(q.value) + by)) }));
}
/** The same line for another knob, as high there as it was here. */
export const lineFor = (points: AutomationPoint[], from: Pick<Target, 'place'>, to: Pick<Target, 'value' | 'step'>): AutomationPoint[] => points.map((q) => ({ ...q, value: clean(to.value(from.place(q.value))), curve: to.step ? 'hold' : q.curve }));
/** Leaves out points nobody would miss: closer than `near` (0 to 1) to the line between the others. */
export function thin(points: AutomationPoint[], g: Pick<Target, 'place'>, near = 0.006): AutomationPoint[] {
  if (points.length < 3) return points;
  // Points with a shape of their own, and the ones behind them, always stay.
  if (points.some((q) => q.curve !== 'linear')) { const cuts = [0, ...points.flatMap((q, i) => (q.curve !== 'linear' ? [i, i + 1] : [])), points.length - 1].filter((x, i, a) => x < points.length && a.indexOf(x) === i).sort((a, b) => a - b), out: AutomationPoint[] = []; cuts.forEach((c, i) => { const n = cuts[i + 1] ?? c, part = points.slice(c, n + 1); out.push(...(part.length > 2 ? thin(part.map((q) => ({ ...q, curve: 'linear' as const })), g, near) : part).slice(0, -1)); }); return [...out, points[points.length - 1]].map((q) => points.find((x) => x.frame === q.frame)!); }
  const keep = new Set([0, points.length - 1]), work: [number, number][] = [[0, points.length - 1]];
  while (work.length) {
    const [a, b] = work.pop()!, A = points[a], B = points[b];
    let worst = 0, at = -1;
    for (let i = a + 1; i < b; i++) { const x = (points[i].frame - A.frame) / Math.max(1, B.frame - A.frame), off = Math.abs(g.place(points[i].value) - (g.place(A.value) + (g.place(B.value) - g.place(A.value)) * x)); if (off > worst) { worst = off; at = i; } }
    if (at > 0 && worst > near) { keep.add(at); work.push([a, at], [at, b]); }
  }
  return points.filter((_, i) => keep.has(i));
}
/** A knob that was moved while the song ran. The line takes the movement, and goes back to what it was a moment after the finger lifts. Without a line before, the knob stays where it was left. */
export function writeMoves(old: AutomationPoint[], moves: { frame: number; value: number }[], g: Target, /** The last value stays until here, and only then the old line comes back. */ until = -1): AutomationPoint[] {
  const list: AutomationPoint[] = [];
  for (const m of moves) { const frame = Math.max(0, Math.round(m.frame)); if (list.length && frame <= list[list.length - 1].frame) list[list.length - 1].value = clean(m.value); else list.push({ frame, value: clean(m.value), curve: g.step ? 'hold' : 'linear' }); }
  if (!list.length) return old;
  const from = list[0].frame, to = list[list.length - 1].frame, back = Math.max(to, until) + 4800, curve = g.step ? 'hold' as const : 'linear' as const;
  const before = old.filter((q) => q.frame < from), after = old.filter((q) => q.frame > back), start = old.length ? drawnOn(old, from, g) : g.now;
  const lead: AutomationPoint[] = from > 0 ? [{ frame: from - 1, value: clean(start), curve }] : [];
  const middle = g.step ? list.filter((q, i) => !i || q.value !== list[i - 1].value) : thin(list, g);
  return [...before.filter((q) => q.frame < from - 1), ...lead, ...middle, ...(old.length && until > to && until < Infinity ? [{ frame: until, value: list[list.length - 1].value, curve }] : []), ...(old.length && back < Infinity ? [{ frame: back, value: clean(drawnOn(old, back, g)), curve }] : []), ...after];
}
// ---- Drawing with a finger, and many points at once ----
/** From one moment of the song to another, `to` is not part of it any more. */
export interface Span { from: number; to: number }
export const within2 = (q: { frame: number }, s: Span): boolean => q.frame >= s.from && q.frame <= s.to;
/** What was drawn takes the place of what lay there. To the left and right of it nothing changes. */
export function drawOver(old: AutomationPoint[], drawn: { frame: number; value: number }[], g: Target): AutomationPoint[] {
  const list = new Map<number, number>();
  for (const d of drawn) list.set(Math.max(0, Math.round(d.frame)), clean(d.value));
  const all = [...list].sort((a, b) => a[0] - b[0]).map(([frame, value]): AutomationPoint => ({ frame, value, curve: g.step ? 'hold' : 'linear' }));
  if (!all.length) return old;
  const from = all[0].frame, to = all[all.length - 1].frame, curve = g.step ? 'hold' as const : 'linear' as const, line = cut(old, g, [from, to]);
  const lead: AutomationPoint[] = from > 0 ? [{ frame: from - 1, value: clean(old.length ? drawnOn(old, from, g) : g.now), curve }] : [], tail: AutomationPoint[] = old.length && to < old[old.length - 1].frame ? [{ frame: to + 1, value: clean(drawnOn(old, to, g)), curve }] : [];
  // A line that only begins later on stays as it is there.
  return [...line.filter((q) => q.frame < from - 1), ...lead, ...(g.step ? all.filter((q, i) => !i || q.value !== all[i - 1].value) : thin(all, g, 0.008)), ...tail, ...line.filter((q) => q.frame > to + 1)];
}
/** A round piece of the line that is cut in the middle becomes straight pieces, so that it keeps its shape. */
function cut(points: AutomationPoint[], g: Target, at: number[]): AutomationPoint[] {
  if (points.every((q) => q.curve === 'linear' || q.curve === 'hold')) return points;
  return points.flatMap((q, i) => { const n = points[i + 1]; return n && q.curve !== 'linear' && q.curve !== 'hold' && at.some((f) => f > q.frame && f < n.frame) ? spread([q, n], g).slice(0, -1) : [q]; });
}
/** A piece of a line to lay somewhere else: counted from its beginning, and by height, so that it fits any knob. */
export interface Piece { long: number; points: AutomationPoint[]; from: Target }
export function takeSpan(points: AutomationPoint[], s: Span, g: Target): Piece {
  const line = cut(points, g, [s.from, s.to]), curve = g.step ? 'hold' as const : 'linear' as const, inside = line.filter((q) => within2(q, s)), at = (f: number) => clean(points.length ? drawnOn(points, f, g) : g.now);
  const all = [...(inside[0]?.frame === s.from ? [] : [{ frame: s.from, value: at(s.from), curve }]), ...inside, ...(inside.length && inside[inside.length - 1].frame === s.to ? [] : [{ frame: s.to, value: at(s.to), curve }])];
  return { long: s.to - s.from, from: g, points: all.map((q) => ({ ...q, frame: q.frame - s.from })) };
}
/** Lays a piece down. Under it the old line is gone, and around it nothing changes. */
export function laySpan(old: AutomationPoint[], x: Piece, frame: number, g: Target): AutomationPoint[] {
  const from = Math.max(0, Math.round(frame)), to = from + x.long, line = cut(old, g, [from, to]), curve = g.step ? 'hold' as const : 'linear' as const, at = (f: number) => clean(old.length ? drawnOn(old, f, g) : g.now);
  return [...line.filter((q) => q.frame < from - 1), ...(from > 0 ? [{ frame: from - 1, value: at(from - 1), curve }] : []), ...lineFor(x.points, x.from, g).map((q) => ({ ...q, frame: q.frame + from })), { frame: to + 1, value: at(to + 1), curve }, ...line.filter((q) => q.frame > to + 1)];
}
/** The piece again and again behind itself, up to `end`. */
export function repeatSpan(points: AutomationPoint[], s: Span, end: number, g: Target): AutomationPoint[] {
  const x = takeSpan(points, s, g);
  let list = points;
  // One behind the other without a gap, so the last point of one is the first of the next.
  if (x.long < 480) return points;
  for (let at = s.to, n = 0; at < end && n < 400; at += x.long, n++) list = laySpan(list, { ...x, points: x.points.map((q, i) => (i === 0 ? { ...q, frame: 1 } : q)) }, at, g);
  return tidyPoints(list, g);
}
/** The chosen points go `by` frames and `up` the height of the lane. What they run into makes room. */
export function moveSpan(points: AutomationPoint[], s: Span, by: number, up: number, g: Target): AutomationPoint[] {
  const shift = Math.max(-s.from, Math.round(by)), mine = points.filter((q) => within2(q, s)), to = { from: s.from + shift, to: s.to + shift };
  if (!mine.length) return points;
  const rest = points.filter((q) => !within2(q, s) && !within2(q, to));
  return [...rest, ...mine.map((q) => ({ ...q, frame: q.frame + shift, value: clean(g.step ? q.value : g.value(g.place(q.value) + up)) }))].sort((a, b) => a.frame - b.frame);
}
export const clearSpan = (points: AutomationPoint[], s: Span): AutomationPoint[] => points.filter((q) => !within2(q, s));
/** Pulls a line higher or lower (`up`, by the height of the lane), and makes what moves in it stronger or weaker around its middle (`strength` 1 is as it was). Without a span: all of it. */
export function shapeSpan(points: AutomationPoint[], s: Span | null, up: number, strength: number, g: Target): AutomationPoint[] {
  if (g.step || (!points.length && !s)) return points;
  const all = s ? laySpan(points, takeSpan(points, s, g), s.from, g) : points, mine = all.filter((q) => !s || within2(q, s));
  if (!mine.length) return points;
  // The middle of the line as it is heard, so a long rest counts more than a short turn.
  let sum = 0, long = 0;
  for (let i = 1; i < mine.length; i++) { const d = mine[i].frame - mine[i - 1].frame; sum += d * (g.place(mine[i].value) + g.place(mine[i - 1].value)) / 2; long += d; }
  const middle = long ? sum / long : g.place(mine[0].value), same = new Set(mine);
  return all.map((q) => (same.has(q) ? { ...q, value: clean(g.value(middle + (g.place(q.value) - middle) * strength + up)) } : q));
}
/** Takes out points that say the same as the line without them. */
export const tidyPoints = (points: AutomationPoint[], g: Target): AutomationPoint[] => points.filter((q, i) => { const a = points[i - 1], b = points[i + 1]; return !a || !b || a.curve === 'hold' || q.curve !== 'linear' || a.curve !== 'linear' || Math.abs(g.place(a.value) - g.place(q.value)) > 1e-6 || Math.abs(g.place(b.value) - g.place(q.value)) > 1e-6; });

/** The old line comes back behind `until`; up to there the last value of the new one stays. */
export function giveBack(now: AutomationPoint[], old: AutomationPoint[], until: number, g: Target): AutomationPoint[] {
  const last = now[now.length - 1], back = until + 4800, curve = g.step ? 'hold' as const : 'linear' as const;
  return [...now, ...(until > last.frame ? [{ frame: Math.round(until), value: last.value, curve }] : []), { frame: Math.round(back), value: clean(drawnOn(old, back, g)), curve }, ...cut(old, g, [back]).filter((q) => q.frame > back)];
}
/** Lines of knobs that are not there any more are left out. */
export function tidyLanes(p: Project): Project {
  const lost = (t: Track) => (l: { target: string }) => { const [what, id] = l.target.split('/'); return (what === 'effects' && !t.effects.some((e) => e.id === id)) || (what === 'sends' && !(t.sends ?? []).some((s) => s.to === id)); };
  if (!p.tracks.some((t) => t.automation.some(lost(t)) || t.blocks?.some(lost(t)))) return p;
  return { ...p, tracks: p.tracks.map((t) => { const gone = lost(t); if (!t.automation.some(gone) && !t.blocks?.some(gone)) return t; const { blocks, ...own } = t, left = blocks?.filter((b) => !gone(b)); return { ...own, automation: t.automation.filter((l) => !gone(l)), ...(left?.length ? { blocks: left } : {}) }; }) };
}
/** The lines of a copied track, for the new names of its effects. */
export const renameLanes = <T extends { target: string }>(lanes: T[], names: Map<string, string>): T[] => lanes.map((l) => { const [what, id, key] = l.target.split('/'); return what === 'effects' ? { ...l, target: `effects/${names.get(id) ?? id}/${key}` } : l; });

/** The effects of a copied track under names of their own, and its lines with them. */
export function ownEffects(t: Track): Pick<Track, 'effects' | 'automation' | 'mods' | 'blocks'> {
  const names = new Map(t.effects.map((e) => [e.id, newId('fx')]));
  return { effects: t.effects.map((e) => ({ ...e, id: names.get(e.id)! })), automation: renameLanes(t.automation, names), ...(t.blocks ? { blocks: renameLanes(t.blocks, names).map((b) => ({ ...b, id: newId('b') })) } : {}), ...(t.mods ? { mods: t.mods.map((m) => ({ ...m, knobs: m.knobs.map((k) => { const [what, id, key] = k.target.split('/'); return what === 'effects' ? { ...k, target: `effects/${names.get(id) ?? id}/${key}` } : k; }) })) } : {}) };
}

// ---- For the engine ----
const num = (n: number) => String(Math.round(n * 1e5) / 1e5);
/** The line in small straight pieces, where the knob itself is not straight. */
function pieces(points: AutomationPoint[], g: Target): AutomationPoint[] {
  if (g.straight || g.step) return points;
  return points.flatMap((a, i) => {
    const b = points[i + 1];
    if (!b || a.curve === 'hold' || Math.abs(g.place(a.value) - g.place(b.value)) < 0.01) return [a];
    const n = Math.min(12, Math.floor((b.frame - a.frame) / 240)), A = g.place(a.value), B = g.place(b.value);
    return [a, ...Array.from({ length: Math.max(0, n - 1) }, (_, k): AutomationPoint => ({ frame: a.frame + Math.round(((b.frame - a.frame) * (k + 1)) / n), value: g.value(A + ((B - A) * (k + 1)) / n), curve: 'linear' }))];
  });
}
export interface EngineLane { target: string; points: string }
const row = (q: AutomationPoint) => `${q.frame},${num(q.value)},${q.curve === 'hold' ? 1 : 0};`;
/** The lines of the whole song: its volume, and its mastering, which is a few effects behind each other. */
function wholeLanes(p: Project): EngineLane[] {
  const all = wholeTargets(p), f = p.master.finish, moved = modLines(p, wholeOf(p));
  return [...moved.map((l) => ({ target: 'gain', points: l.points.map(row).join('') })), ...p.master.automation.filter((l) => !moved.some((m) => m.target === l.target)).flatMap((l): EngineLane[] => {
    const g = all.find((x) => x.id === l.target);
    if (!g || !l.points.length) return [];
    if (l.target === 'gainDb') return [{ target: 'gain', points: pieces(spread(l.points, g), g).map(row).join('') }];
    const chain = masterChain(f), limiter = chain.findIndex((e) => e.type === 'million.limiter');
    if (l.target === 'finish/on') return chain.map((_, i) => ({ target: `fx:${i}:on`, points: l.points.map(row).join('') }));
    // How loud it gets does not go in a straight line with the slider, so the way is made of small pieces.
    const db = (v: number) => masterChain({ ...f!, on: true, amount: v })[limiter].params.gainDb;
    return [{ target: `fx:${limiter}:gainDb`, points: pieces(spread(l.points, g), { ...g, straight: false }).map((q) => row({ ...q, value: db(q.value) })).join('') }];
  })];
}
export function engineLanes(p: Project, t: Track): EngineLane[] {
  if (!t.automation.length && !t.mods?.length && !t.blocks?.length) return [];
  if (t.id === WHOLE) return wholeLanes(p);
  const all = targetsOf(p, t), moved = modLines(p, t);
  // What a modulator moves comes as small pieces already, with the drawn line in it.
  return [...moved.map((l) => ({ ...l, ready: true })), ...movedKnobs(t).filter((x) => !moved.some((m) => m.target === x)).map((target) => ({ target, points: heardLine(p, t, all.find((x) => x.id === target)), ready: false }))].flatMap((l) => {
    const g = all.find((x) => x.id === l.target), [what, id, key] = l.target.split('/');
    if (!g || !l.points.length || what === 'tune' || what === 'mods') return [];
    const target = what === 'gainDb' ? 'gain' : what === 'pan' ? 'pan' : what === 'sends' ? `send:${(t.sends ?? []).findIndex((s) => s.to === id)}` : `fx:${t.effects.findIndex((e) => e.id === id)}:${key}`;
    return [{ target, points: (l.ready ? l.points : pieces(l.points, g)).map(row).join('') }];
  });
}
/** What the lines on the autotune knobs make of one clip, in the frames of its sound. Empty without any. */
export function tuneMoves(t: Track, c: Pick<AudioClip, 'startFrame' | 'sourceStartFrame' | 'lengthFrames'>, p?: Project): string {
  const knobs = t.tune?.on ? movedKnobs(t).filter((x) => x.startsWith('tune/')) : [], all = p && knobs.length && t.blocks ? targetsOf(p, t) : [];
  const lines = knobs.map((target) => ({ target, points: all.length ? heardLine(p!, t, all.find((g) => g.id === target)) : spread(pointsOf(t, target)) })).filter((l) => l.points.length);
  if (!lines.length) return '';
  const from = c.startFrame, to = from + c.lengthFrames, marks = new Set([from, to]);
  for (const l of lines) l.points.forEach((q, i) => {
    if (q.frame > from && q.frame < to) marks.add(q.frame);
    // In between, the knob is not a straight line for the engine.
    const n = l.points[i + 1];
    if (!n || q.curve === 'hold' || q.value === n.value) return;
    const steps = Math.min(16, Math.floor((n.frame - q.frame) / 480));
    for (let k = 1; k < steps; k++) { const f = Math.round(q.frame + ((n.frame - q.frame) * k) / steps); if (f > from && f < to) marks.add(f); }
  });
  const jumps = new Set(lines.flatMap((l) => l.points.filter((q, i) => i && l.points[i - 1].curve === 'hold').map((q) => q.frame)));
  const row = (f: number, look: number) => {
    const x: Tune = { ...t.tune! };
    for (const l of lines) { const key = l.target.slice(5) as 'level'; x[key] = valueOn(l.points, look); }
    const n = numbersOf(x), rest = numbersOf(resting(t));
    // The other voices are laid with the volumes of the resting knob, so only the change counts.
    const others = rest.layers[0]?.[1] ? (n.layers[0]?.[1] ?? 0) / rest.layers[0][1] : 1;
    return `${Math.round(f - c.startFrame + c.sourceStartFrame)},${[n.speed, n.amount, n.humanize, n.vibrato, n.tone, n.hold, others, rest.lead ? n.lead / rest.lead : 1].map(num).join(',')};`;
  };
  return '|' + [...marks].sort((a, b) => a - b).flatMap((f) => (jumps.has(f) ? [row(f, f - 0.5), row(f, f)] : [row(f, f)])).join('');
}
