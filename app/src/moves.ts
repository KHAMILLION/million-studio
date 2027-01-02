// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

// What can be done with a block of automation as a whole, and the ready ones:
// movements that follow the tempo, and lines that are as long as their clip.
// What a block is stands in blocks.ts. Plain data and pure functions.

import { addBlock, blockPoints, blockSpan, blocksOf, changeBlock, clipAt, clipsOf, findBlock, NEW_MOVE, targetOn } from './blocks.ts';
import { spread } from './curves.ts';
import { UNITS, type UnitId } from './effects.ts';
import type { AutoBlock, AutomationPoint, Movement, Project, Track } from './format.ts';
import { tempoOf } from './format.ts';
import { drawnOn, heardLine, lineFor, movedKnobs, pointsOf, setPoints, shapeSpan, shiftLine, takeSpan, targetOf, thin, type Target } from './lanes.ts';
import { ECHOES, need, tuned, type Move, type MoveAt } from './ready.ts';

const bare = (t: Track): Track => { const { blocks: _b, ...rest } = t; return rest; };
const keep = (p: Project, id: string, blocks: AutoBlock[]): Project => ({ ...p, tracks: p.tracks.map((t) => (t.id === id ? { ...bare(t), ...(blocks.length ? { blocks } : {}) } : t)) });
const even = (points: AutomationPoint[], g: Target, a: number, b: number): AutomationPoint[] => { const x = takeSpan(points, { from: a, to: b }, g); return x.points; };

/** The line of a whole track as blocks, one on every clip that it does something to. */
export function toBlocks(p: Project, trackId: string, target: string): Project {
  const t = p.tracks.find((x) => x.id === trackId), g = targetOf(p, t, target), points = pointsOf(t, target);
  if (!t || !g || !points.length || !clipsOf(t).length) return p;
  let q = setPoints(p, trackId, target, []);
  for (const c of clipsOf(t)) {
    // A block that lies there already is heard over the line, so it stays.
    if (blocksOf(t, target).some((b) => b.clip === c.id)) continue;
    const inner = even(points, g, c.from, c.to).filter((x, i, a) => !i || x.frame > a[i - 1].frame);
    if (inner.every((x) => Math.abs(g.place(x.value) - g.place(g.now)) < 0.002)) continue;
    q = addBlock(q, trackId, { target, clip: c.id, start: 0, points: inner }).project;
  }
  return q;
}
/** Everything that moves a knob as one line of the whole track. */
export function toTrackLine(p: Project, trackId: string, target: string): Project {
  const t = p.tracks.find((x) => x.id === trackId), g = targetOf(p, t, target);
  if (!t || !g || !blocksOf(t, target).length) return p;
  const line = thin(heardLine(p, t, g), g, 0.006);
  return setPoints(keep(p, trackId, t.blocks!.filter((b) => b.target !== target)), trackId, target, line);
}
/** A movement as points that can be changed one by one. */
export function toPoints(p: Project, id: string): Project {
  const f = findBlock(p, id), s = f && blockSpan(f.track, f.block), g = f && targetOf(p, f.track, f.block.target);
  if (!f || !s || !g || !f.block.move) return p;
  const c = clipsOf(f.track).find((x) => x.id === f.block.clip)!, begin = c.from + f.block.start;
  return changeBlock(p, id, { move: undefined, points: thin(even(blockPoints(f.track, f.block, g, tempoOf(p)), g, s.from, s.to), g, 0.008).map((q) => ({ ...q, frame: q.frame + s.from - begin })) });
}
export type Turn = 'flip' | 'back' | 'stronger' | 'calmer' | 'thin' | 'fill';
/** One step for a whole block. A movement keeps following the tempo. */
export function turnBlock(p: Project, id: string, how: Turn): Project {
  const f = findBlock(p, id), s = f && blockSpan(f.track, f.block), g = f && targetOf(p, f.track, f.block.target), m = f?.block.move;
  if (!f || !s || !g) return p;
  if (m) {
    const back: Partial<Record<Movement['wave'], Movement['wave']>> = { ramp: 'fall', fall: 'ramp' };
    if (how === 'flip') return changeBlock(p, id, { move: { ...m, first: m.first > 0 ? -1 : 1 } });
    if (how === 'back' && (back[m.wave] || m.grow)) return changeBlock(p, id, { move: { ...m, wave: back[m.wave] ?? m.wave, ...(m.grow ? { grow: -m.grow } : {}) } });
    if (how === 'stronger' || how === 'calmer') return changeBlock(p, id, { move: { ...m, depth: Math.round(Math.max(0.05, Math.min(1, m.depth * (how === 'stronger' ? 1.25 : 0.8))) * 100) / 100 } });
    return how === 'fill' || how === 'thin' ? p : turnBlock(toPoints(p, id), id, how);
  }
  const pts = f.block.points, c = clipsOf(f.track).find((x) => x.id === f.block.clip)!, one = f.block.round, begin = c.from + f.block.start - (f.block.turn ?? 0), from = one ? 0 : s.from - begin, to = one ?? s.to - begin;
  if (!pts.length) return p;
  const put = (points: AutomationPoint[]) => changeBlock(p, id, { points });
  if (how === 'flip') { const h = pts.map((q) => g.place(q.value)), mid = (Math.max(...h) + Math.min(...h)) / 2; return put(pts.map((q) => ({ ...q, value: g.step ? (g.steps ? q.value : 1 - q.value) : g.value(2 * mid - g.place(q.value)) }))); }
  if (how === 'back') { const line = spread(even(pts, g, from, to).map((q) => ({ ...q, frame: q.frame + from })), g), out: AutomationPoint[] = []; for (let i = line.length - 1; i >= 0; i--) { const q = line[i], a = line[i - 1]; out.push({ frame: from + to - q.frame, value: a?.curve === 'hold' ? a.value : q.value, curve: a?.curve ?? 'linear' }); } return put(out); }
  if (how === 'stronger' || how === 'calmer') return put(shapeSpan(pts, null, 0, how === 'stronger' ? 1.25 : 0.8, g));
  if (how === 'thin') return put(thin(pts, g, 0.02));
  const a = pts[0].frame, z = pts[pts.length - 1].frame;
  return z - a < 1 || one ? p : put(pts.map((q) => ({ ...q, frame: Math.round(from + ((q.frame - a) * (to - from)) / (z - a)) })).filter((q, i, x) => !i || q.frame > x[i - 1].frame));
}
/** The knob is turned while blocks move it: it goes, and everything in the blocks goes along. */
export function liftBlocks(p: Project, trackId: string, g: Target, from: number, to: number): Project {
  const by = g.place(to) - g.place(from), up = (v: number) => g.value(Math.max(0, Math.min(1, g.place(v) + by))), [what, id, key] = g.id.split('/'), rest = up(g.now);
  return { ...p, tracks: p.tracks.map((t): Track => {
    if (t.id !== trackId) return t;
    const blocks = t.blocks?.map((b) => (b.target === g.id && !b.move ? { ...b, points: shiftLine(b.points, g, from, to) } : b)), own = { ...t, ...(blocks ? { blocks } : {}) };
    return what === 'gainDb' || what === 'pan' ? { ...own, [what]: rest } : what === 'effects' ? { ...own, effects: t.effects.map((e) => (e.id === id ? { ...e, params: { ...e.params, [key]: rest } } : e)) } : what === 'tune' && t.tune ? { ...own, tune: { ...t.tune, [id]: rest } } : what === 'sends' ? { ...own, sends: t.sends?.map((s) => (s.to === id ? { ...s, gainDb: rest } : s)) } : what === 'mods' ? { ...own, mods: t.mods?.map((m) => (m.id === id ? { ...m, value: rest } : m)) } : own;
  }) };
}
/** The same block for another knob, or for a clip of another track at the same moment of the song. */
export function sendBlock(p: Project, id: string, trackId: string, target = ''): { project: Project; id: string } | string {
  const f = findBlock(p, id), s = f && blockSpan(f.track, f.block), to = p.tracks.find((t) => t.id === trackId);
  if (!f || !s || !to) return 'This block is gone';
  const name = target || targetOn(f.track, to, f.block.target), g = targetOf(p, f.track, f.block.target), h = name ? targetOf(p, to, name) : undefined;
  if (!name || !g || !h) return `${to.name} has no such knob`;
  const shared = (c: { from: number; to: number }) => Math.min(c.to, s.to) - Math.max(c.from, s.from), c = clipsOf(to).filter((x) => shared(x) > 0).sort((a, b) => shared(b) - shared(a))[0];
  if (!c) return `${to.name} has no clip there`;
  const { id: _i, link: _l, length: _n, ...rest } = f.block, from = Math.max(s.from, c.from), end = Math.min(s.to, c.to), own = clipsOf(f.track).find((x) => x.id === f.block.clip)!, by = from - own.from - f.block.start, whole = from === c.from && end === c.to;
  const inner = f.block.move ? { points: [] } : f.block.round ? { points: lineFor(f.block.points, g, h), turn: ((((f.block.turn ?? 0) + by) % f.block.round) + f.block.round) % f.block.round } : { points: lineFor(f.block.points, g, h).map((q) => ({ ...q, frame: q.frame - by })) };
  return addBlock(p, to.id, { ...rest, ...inner, target: name, clip: c.id, start: from - c.from, ...(whole ? {} : { length: end - from }) });
}

// ---- Ready ones ----

/** Which knob a ready one moves. An effect that is missing comes with a setting of its own. */
type Knob = { target: string } | { units: UnitId[]; key: string; setting: string; /** Of one's own: how the effect stood. */ params?: Record<string, number> } | { tune: 'level' | 'tone' | 'vibrato' };
/** `line`: shares of the clip, and heights from where the knob stands (0) to the end of its way: 1 up, -1 down. */
export interface ReadyBlock { id: string; name: string; note: string; group: string; words: string; own?: boolean; knob: Knob; move?: Movement; line?: [number, number, AutomationPoint['curve']?, number?][] }
const pan: Knob = { target: 'pan' }, vol: Knob = { target: 'gainDb' }, filter: Knob = { units: ['muffle'], key: 'sweep', setting: 'Open' }, echo: Knob = { units: ECHOES, key: 'send', setting: 'Throw', params: { send: 0 } }, room: Knob = { units: ['space'], key: 'mix', setting: 'Vocal plate' };
const go = (wave: Movement['wave'], beats: number, depth: number, x: Partial<Movement> = {}): Movement => ({ ...NEW_MOVE, wave, beats, depth, ...x });
const row = (group: string, name: string, note: string, words: string, knob: Knob, move?: Movement, line?: ReadyBlock['line']): ReadyBlock => ({ id: `b/${name}`, name, note, group, words, knob, ...(move ? { move } : {}), ...(line ? { line } : {}) });
export const READY_BLOCKS: ReadyBlock[] = [
  row('Left and right', 'Side to side', 'Left and back in one bar', 'pan auto bpm', pan, go('sine', 4, 0.8)),
  row('Left and right', 'Slow drift', 'To and fro over eight bars', 'pan auto bpm', pan, go('sine', 32, 0.5)),
  row('Left and right', 'Left, right on the beat', 'One beat left, one beat right', 'pan auto jump bpm side', pan, go('square', 2, 0.7)),
  row('Left and right', 'Quick flutter', 'Eighths, for ad-libs and hats', 'pan auto fast bpm', pan, go('triangle', 1, 0.6)),
  row('Left and right', 'Steps across', 'Another place on every eighth', 'pan pattern arp bpm', pan, go('steps', 4, 0.9)),
  row('Left and right', 'Wider and wider', 'Begins in the middle and grows', 'pan auto build bpm', pan, go('sine', 4, 1, { grow: 1 })),
  row('Left and right', 'From left to right over the clip', 'One way, as long as the clip', 'pan sweep pass', pan, undefined, [[0, -1], [1, 1]]),
  row('Volume', 'Pump on every beat', 'Ducks and comes back, like a club', 'sidechain duck house bpm', vol, go('pump', 1, 0.45, { from: 'below', smooth: 0.5 })),
  row('Volume', 'Pump on every other beat', 'Slower, with the snare', 'sidechain duck bpm', vol, go('pump', 2, 0.45, { from: 'below', smooth: 0.5 })),
  row('Volume', 'Chopped in sixteenths', 'On, off, on, off', 'gate trance stutter bpm', vol, go('square', 0.5, 1, { from: 'below', first: 1, smooth: 0.1 })),
  row('Volume', 'Gate with a pattern', 'A rhythm out of a held sound', 'trance gate chop bpm', vol, go('steps', 4, 1, { from: 'below', smooth: 0.15 })),
  row('Volume', 'Tremolo', 'Trembles on eighths', 'shake wave bpm', vol, go('sine', 0.5, 0.18, { from: 'below' })),
  row('Volume', 'Breathing', 'Comes and goes over two bars', 'swell pad bpm', vol, go('sine', 8, 0.25, { from: 'below' })),
  row('Volume', 'Swells over the clip', 'From nothing up to its volume', 'rise build in', vol, undefined, [[0, -1, 'bend', 0.3], [1, 0]]),
  row('Volume', 'Fades over the clip', 'From its volume to nothing', 'out end', vol, undefined, [[0, 0, 'bend', 0.3], [1, -1]]),
  row('Filter', 'Wobble', 'Opens and closes on eighths', 'dubstep bass wah bpm', filter, go('sine', 0.5, 0.35, { from: 'below' })),
  row('Filter', 'Opens and closes', 'Over four bars', 'low pass sweep bpm', filter, go('triangle', 16, 0.42, { from: 'below' })),
  row('Filter', 'Another colour on every step', 'Jumps in eighths', 'pattern sample hold bpm', filter, go('steps', 4, 0.4, { from: 'below', smooth: 0.1 })),
  row('Filter', 'Opens over the clip', 'From the next room to right here', 'low pass build rise', filter, undefined, [[0, -0.85, 'bend', 0.35], [1, 0]]),
  row('Filter', 'Closes over the clip', 'Goes under water', 'low pass down drown', filter, undefined, [[0, 0, 'bend', 0.35], [1, -0.9]]),
  row('Filter', 'Gets thin over the clip', 'The bass goes before the drop', 'high pass build', filter, undefined, [[0, 0, 'bend', 0.35], [1, 0.8]]),
  row('Echo', 'Echo on every other bar', 'One bar dry, one bar thrown', 'throw delay bpm', echo, go('square', 8, 1)),
  row('Echo', 'Echo on the last beat', 'The fourth beat is thrown', 'throw delay bpm', echo, go('steps', 4, 1, { steps: [0, 0, 0, 0, 0, 0, 1, 1] })),
  row('Echo', 'Echo swells over the clip', 'More and more repeats', 'delay build', echo, undefined, [[0, -1, 'bend', 0.4], [1, 1]]),
  row('Reverb', 'The room breathes', 'Closer and further over two bars', 'hall space bpm', room, go('sine', 8, 0.35, { from: 'above' })),
  row('Reverb', 'Drowns over the clip', 'Close at first, far at the end', 'hall space wash build', room, undefined, [[0, 0, 'bend', 0.4], [1, 0.9]]),
  row('Reverb', 'Comes out of the hall', 'Far at first, then right here', 'hall space close', room, undefined, [[0, 0.9, 'bend', -0.4], [1, 0]]),
  row('Tuning', 'Tighter at the end', 'Natural at first, hard at last', 'autotune pitch build', { tune: 'level' }, undefined, [[0, -0.9, 'bend', 0.3], [1, 1]]),
  row('Tuning', 'Soft and hard by turns', 'Changes every bar', 'autotune pitch bpm', { tune: 'level' }, go('square', 8, 0.9, { smooth: 0.1 })),
  row('Tuning', 'The voice sinks', 'Deeper and deeper over the clip', 'autotune tone slow down demon', { tune: 'tone' }, undefined, [[0, 0, 'bend', 0.3], [1, -0.9]]),
];
const heights = (line: NonNullable<ReadyBlock['line']>, g: Target, long: number): AutomationPoint[] => { const rest = g.place(g.now); return line.map(([x, h, curve = 'linear', amount]) => ({ frame: Math.round(x * long), value: g.value(h >= 0 ? rest + h * (1 - rest) : rest + h * rest), curve, ...(amount === undefined ? {} : { amount }) })); };
/** Lays a ready one on clips of a track. What moved that knob there before makes room. */
export function putBlocks(p: Project, trackId: string, clips: string[], x: ReadyBlock): { project: Project; ids: string[]; target: string } | string {
  const t = p.tracks.find((q) => q.id === trackId), k = x.knob;
  if (!t || !clips.length) return 'Record or import something first';
  let q = p, target = '';
  if ('target' in k) target = k.target;
  else if ('tune' in k) { const r = tuned({ p, t, at: 0, voice: { lines: [] } }); q = r.p; target = `tune/${k.tune}`; }
  else { const r = need(p, t, k.units, k.setting); if (typeof r === 'string') return r; const fresh = !t.effects.some((e) => e.id === r.e.id) && k.params; q = fresh ? { ...r.p, tracks: r.p.tracks.map((y) => (y.id === trackId ? { ...y, effects: y.effects.map((e) => (e.id === r.e.id ? { ...e, params: { ...e.params, ...k.params } } : e)) } : y)) } : r.p; target = `effects/${r.e.id}/${k.key}`; }
  const at = q.tracks.find((y) => y.id === trackId)!, g = targetOf(q, at, target), ids: string[] = [];
  if (!g) return `${t.name} has no such knob`;
  q = keep(q, trackId, (at.blocks ?? []).filter((b) => b.target !== target || !clips.includes(b.clip)));
  for (const c of clipsOf(t).filter((y) => clips.includes(y.id))) { const r = addBlock(q, trackId, { target, clip: c.id, start: 0, points: x.line ? heights(x.line, g, c.to - c.from) : [], ...(x.move ? { move: { ...x.move } } : {}), name: x.name }); q = r.project; ids.push(r.id); }
  return ids.length ? { project: q, ids, target } : 'This clip is gone';
}
/** A move that is worked out from the words and the parts of the song. What it does to a track with clips becomes blocks, unless a line was there. */
export function putMove(x: MoveAt, m: Pick<Move, 'make'>): Project | string {
  return asBlocks(x, m.make(x));
}
/** What a move added to a track, as blocks on its clips. */
export function asBlocks(x: Pick<MoveAt, 't'>, r: Project | string): Project | string {
  if (typeof r === 'string' || !clipsOf(x.t).length) return r;
  const now = r.tracks.find((t) => t.id === x.t.id)!, had = new Set(movedKnobs(x.t));
  return now.automation.filter((l) => !had.has(l.target)).reduce((q, l) => toBlocks(q, x.t.id, l.target), r);
}
/** One of the user's own: a block by heights and shares, so that it fits any clip and any song. */
export interface OwnBlock { knob: Knob; move?: Movement; line?: NonNullable<ReadyBlock['line']> }
export function keepBlock(p: Project, id: string): OwnBlock | null {
  const f = findBlock(p, id), s = f && blockSpan(f.track, f.block), g = f && targetOf(p, f.track, f.block.target);
  if (!f || !s || !g || f.block.target.startsWith('sends/') || f.block.target.startsWith('mods/')) return null;
  const [what, e, key] = f.block.target.split('/'), unit = f.track.effects.find((x) => x.id === e), knob: Knob = what === 'tune' ? { tune: e as 'level' } : what === 'effects' ? { units: [(UNITS.find((u) => u.type === unit?.type)?.id ?? 'echo') as UnitId], key, setting: '', params: unit?.params } : { target: f.block.target };
  if (f.block.move) return { knob, move: f.block.move };
  const rest = g.place(g.now), pts = even(blockPoints(f.track, f.block, g, tempoOf(p)), g, s.from, s.to), long = s.to - s.from;
  return { knob, line: pts.map((q) => { const h = g.place(q.value) - rest; return [q.frame / long, h >= 0 ? h / Math.max(1e-6, 1 - rest) : h / Math.max(1e-6, rest), q.curve, ...(q.amount === undefined ? [] : [q.amount])] as [number, number, AutomationPoint['curve'], number?]; }) };
}
/** The clip a ready one goes to: the chosen one, the one under the line of the song, or the next one. */
export const clipFor = (t: Track, chosen: string, at: number): string => { const all = clipsOf(t); return all.find((c) => c.id === chosen)?.id ?? clipAt(t, at)?.id ?? all.find((c) => c.from >= at)?.id ?? all[all.length - 1]?.id ?? ''; };
/** How high a knob stands at a moment of a block, for its picture. */
export const heightIn = (p: Project, b: AutoBlock, t: Track, frame: number): number => { const g = targetOf(p, t, b.target); return g ? g.place(drawnOn(blockPoints(t, b, g, tempoOf(p)), frame, g)) : 0; };
