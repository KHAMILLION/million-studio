// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

// Automation in blocks. A block lies on one clip, is never longer than it, and
// goes wherever the clip goes. Inside it a knob follows points somebody drew,
// or a movement that is described by a few words: its shape, how many beats one
// round takes and how far it goes. A movement is worked out from the tempo each
// time, so it follows the song. Plain data and pure functions.

import type { Asset, AudioClip, AutomationPoint, AutoBlock, Movement, Project, Track } from './format.ts';
import { newId, SAMPLE_RATE } from './format.ts';
import type { Target } from './lanes.ts';

export const WAVES: { id: Movement['wave']; name: string; note: string }[] = [
  { id: 'sine', name: 'Wave', note: 'Soft, to and fro' }, { id: 'triangle', name: 'Triangle', note: 'Straight, to and fro' }, { id: 'square', name: 'Switch', note: 'One or the other' }, { id: 'pump', name: 'Pump', note: 'Down at once, back in a bend' },
  { id: 'ramp', name: 'Rise', note: 'Up, and again from below' }, { id: 'fall', name: 'Fall', note: 'Down, and again from above' }, { id: 'steps', name: 'Steps', note: 'A pattern of eight' }, { id: 'random', name: 'Random', note: 'Never twice the same' },
];
/** How long one round takes, in beats. */
export const SPEEDS: { beats: number; name: string }[] = [[0.25, '1/16'], [1 / 3, '1/8 three'], [0.5, '1/8'], [0.75, '1/8 dot'], [1, '1/4'], [1.5, '1/4 dot'], [2, '1/2'], [4, '1 bar'], [8, '2 bars'], [16, '4 bars'], [32, '8 bars']].map(([beats, name]) => ({ beats: beats as number, name: name as string }));
export const NEW_MOVE: Movement = { wave: 'sine', beats: 4, depth: 0.7, from: 'around', first: -1, smooth: 0 };
export const PATTERN = [1, 0, 0.6, 0, 1, 0.3, 0.8, 0];
export const speedName = (beats: number): string => SPEEDS.reduce((a, b) => (Math.abs(b.beats - beats) < Math.abs(a.beats - beats) ? b : a)).name;

export interface Reach { from: number; to: number }
/** Where a clip lies in the song. A clip with takes is one clip. */
export function clipSpan(t: Track, id: string): Reach | null {
  const g = (t.takeGroups ?? []).find((x) => x.id === id);
  if (g) return { from: g.startFrame, to: g.startFrame + g.lengthFrames };
  // The voices that are only made for playing have the pieces of a clip, and not its takes.
  const all = t.clips.filter((x) => x.type === 'audio' && (x.id === id || x.group === id)) as AudioClip[];
  return all.length ? { from: Math.min(...all.map((c) => c.startFrame)), to: Math.max(...all.map((c) => c.startFrame + c.lengthFrames)) } : null;
}
/** Every clip of a track, in the order of the song. */
export const clipsOf = (t: Track): (Reach & { id: string })[] => [...(t.takeGroups ?? []).map((g) => ({ id: g.id, from: g.startFrame, to: g.startFrame + g.lengthFrames })), ...t.clips.flatMap((c) => (c.type === 'audio' && !c.group ? [{ id: c.id, from: c.startFrame, to: c.startFrame + c.lengthFrames }] : []))].sort((a, b) => a.from - b.from);
export const clipAt = (t: Track, frame: number): (Reach & { id: string }) | undefined => clipsOf(t).filter((c) => frame >= c.from && frame < c.to).pop();
/** Where a block is heard: its own length, and never more than its clip. */
export function blockSpan(t: Track, b: AutoBlock): Reach | null {
  const c = clipSpan(t, b.clip);
  if (!c) return null;
  if (b.length === undefined) return c;
  const from = Math.max(c.from, c.from + b.start), to = Math.min(c.to, c.from + b.start + b.length);
  return to - from > 1 ? { from, to } : null;
}
export const blocksOf = (t: Track | undefined, target: string): AutoBlock[] => (t?.blocks ?? []).filter((b) => b.target === target);
export const findBlock = (p: Project, id: string): { track: Track; block: AutoBlock } | null => { for (const track of p.tracks) { const block = track.blocks?.find((b) => b.id === id); if (block) return { track, block }; } return null; };
export const blockAt = (t: Track | undefined, target: string, frame: number): AutoBlock | undefined => (t ? blocksOf(t, target).filter((b) => { const s = blockSpan(t, b); return !!s && frame >= s.from && frame <= s.to; }).pop() : undefined);

const clean = (v: number): number => Math.round(v * 1e5) / 1e5;
/** The same numbers every time, from a place and a seed. */
const dice = (n: number, seed: number): number => { const x = Math.sin(n * 127.1 + seed * 311.7) * 43758.5453; return x - Math.floor(x); };
/** A movement between two places of the song, as points. It counts from the first beat of the song, so every clip moves in time. */
export function movePoints(m: Movement, s: Reach, g: Pick<Target, 'now' | 'place' | 'value' | 'step' | 'steps'>, bpm: number): AutomationPoint[] {
  const one = Math.max(600, (m.beats * 60 * SAMPLE_RATE) / bpm), half = one / 2, rest = g.place(g.now), depth = Math.max(0, Math.min(1, m.depth)), long = Math.max(1, s.to - s.from);
  // A knob at its end has no room on one side, so the movement goes to the other.
  const base = m.from === 'around' ? Math.max(depth / 2, Math.min(1 - depth / 2, rest)) : rest, low = m.from === 'around' ? base - depth / 2 : m.from === 'below' ? Math.max(0, base - depth) : base, high = m.from === 'around' ? base + depth / 2 : m.from === 'below' ? base : Math.min(1, base + depth);
  const grown = (f: number) => (m.grow ? Math.max(0.06, Math.min(1, m.grow > 0 ? (f - s.from) / long : 1 - (f - s.from) / long)) : 1), put = (x: number, f: number) => { const h = low + (high - low) * (m.first > 0 ? 1 - x : x); return g.step && !g.steps ? (x >= 0.5 ? 1 : 0) : clean(g.value(rest + (h - rest) * grown(f))); };
  const out: AutomationPoint[] = [], add = (f: number, x: number, curve: AutomationPoint['curve'], amount?: number) => { const frame = Math.round(f), last = out[out.length - 1]; if (last && frame <= last.frame) return; out.push({ frame, value: put(x, f), curve: g.step ? 'hold' : curve, ...(amount === undefined || g.step ? {} : { amount }) }); };
  // A switch needs a moment, or it clicks. `smooth` makes that moment longer.
  const soft = (span: number) => Math.min(span * 0.98, Math.max(96, span * m.smooth)), jump = (at: number, x: number, until: number) => { add(at, x, 'linear'); add(until - soft(until - at), x, m.smooth > 0.05 ? 'smooth' : 'linear'); };
  for (let k = Math.floor(s.from / one); k * one < s.to && out.length < 9000; k++) {
    const a = k * one;
    if (m.wave === 'sine' || m.wave === 'triangle') { add(a, 0, m.wave === 'sine' ? 'smooth' : 'linear'); add(a + half, 1, m.wave === 'sine' ? 'smooth' : 'linear'); }
    else if (m.wave === 'square') { jump(a, 0, a + half); jump(a + half, 1, a + one); }
    else if (m.wave === 'steps') for (let i = 0; i < 8; i++) jump(a + (one * i) / 8, (m.steps ?? PATTERN)[i], a + (one * (i + 1)) / 8);
    else if (m.wave === 'random') jump(a, dice(k, m.seed ?? 1), a + one);
    else if (m.wave === 'pump') { add(a, 0, 'bend', -0.35 + 0.7 * m.smooth); add(a + one * 0.82, 1, 'linear'); add(a + one - 160, 1, 'linear'); }
    else { const up = m.wave === 'ramp'; add(a, up ? 0 : 1, 'linear'); add(a + one - soft(one) * 0.5 - 1, up ? 1 : 0, 'linear'); }
  }
  add(Math.max(s.to, (out[out.length - 1]?.frame ?? 0) + 1), m.wave === 'pump' ? 1 : 0, 'linear');
  return out;
}
/** What a block makes of its knob, as points of the song. They may reach over its ends; `lanes.ts` cuts them there. */
export function blockPoints(t: Track, b: AutoBlock, g: Target, bpm: number): AutomationPoint[] {
  const s = blockSpan(t, b), c = clipSpan(t, b.clip);
  if (!s || !c) return [];
  if (b.move) return movePoints(b.move, s, g, bpm);
  const begin = c.from + b.start - (b.turn ?? 0), one = b.round;
  if (!one || one < 960) return b.points.map((q) => ({ ...q, frame: q.frame + begin }));
  const out: AutomationPoint[] = [];
  for (let k = Math.floor((s.from - begin) / one); begin + k * one < s.to && out.length < 9000; k++) for (const q of b.points) { if (q.frame < 0 || q.frame > one) continue; const frame = begin + k * one + Math.min(q.frame, one - 96); if (!out.length || frame > out[out.length - 1].frame) out.push({ ...q, frame }); }
  return out;
}

// ---- Changing them ----
const inTrack = (p: Project, id: string, change: (t: Track) => AutoBlock[]): Project => ({ ...p, tracks: p.tracks.map((t) => { if (t.id !== id) return t; const blocks = change(t), { blocks: _b, ...rest } = t; return blocks.length ? { ...rest, blocks } : rest; }) });
export const addBlock = (p: Project, trackId: string, b: Omit<AutoBlock, 'id'>): { project: Project; id: string } => { const id = newId('b'); return { project: inTrack(p, trackId, (t) => [...(t.blocks ?? []), { ...b, id }]), id }; };
export const dropBlock = (p: Project, id: string): Project => { const f = findBlock(p, id); return f ? inTrack(p, f.track.id, (t) => t.blocks!.filter((b) => b.id !== id)) : p; };
/** Changes a block. What is inside goes to its linked copies as well; where it lies does not. */
export function changeBlock(p: Project, id: string, x: Partial<AutoBlock>): Project {
  const f = findBlock(p, id);
  if (!f) return p;
  const tidy = (b: AutoBlock): AutoBlock => Object.fromEntries(Object.entries(b).filter(([, v]) => v !== undefined)) as unknown as AutoBlock, inner = Object.fromEntries(Object.entries(x).filter(([k]) => k === 'points' || k === 'move' || k === 'round')), link = f.block.link;
  return { ...p, tracks: p.tracks.map((t) => (!t.blocks?.some((b) => b.id === id || (link && b.link === link)) ? t : { ...t, blocks: t.blocks.map((b) => (b.id === id ? tidy({ ...b, ...x }) : link && b.link === link && Object.keys(inner).length ? tidy({ ...b, ...inner }) : b)) })) };
}
/** Where the points of a block are changed: the first round of it that is there from its beginning. */
export const editFrom = (t: Track, b: AutoBlock): number => { const c = clipSpan(t, b.clip)!, s = blockSpan(t, b), at = c.from + b.start - (b.turn ?? 0); return b.round && s && at < s.from && at + b.round < s.to ? at + b.round * Math.ceil((s.from - at) / b.round) : at; };
/** Puts new points into a block; their frames are those of the song. */
export function putInBlock(p: Project, id: string, points: AutomationPoint[]): Project {
  const f = findBlock(p, id), c = f && clipSpan(f.track, f.block.clip);
  if (!f || !c) return p;
  const s = blockSpan(f.track, f.block), begin = editFrom(f.track, f.block), one = f.block.round, from = s ? s.from - begin : 0, to = s ? Math.min(s.to - begin, one ?? Infinity) : Infinity, seen = new Set<number>();
  return changeBlock(p, id, { points: points.map((q) => ({ ...q, frame: q.frame - begin })).filter((q) => q.frame >= (one ? 0 : from) && q.frame <= to && !seen.has(q.frame) && seen.add(q.frame)), move: undefined });
}
/** What is inside a block when its left end lies `by` frames further on. What repeats begins at another place of its round. */
const rebase = (b: AutoBlock, by: number): Pick<AutoBlock, 'points' | 'turn'> => (!by || b.move ? { points: b.points, ...(b.turn ? { turn: b.turn } : {}) } : b.round ? { points: b.points, turn: Math.round(((((b.turn ?? 0) + by) % b.round) + b.round) % b.round) } : { points: b.points.map((q) => ({ ...q, frame: Math.round(q.frame - by) })) });
const without = (b: AutoBlock): Omit<AutoBlock, 'length' | 'turn'> => { const { length: _l, turn: _t, ...rest } = b; return rest; };
/** Moves a block. Over another clip of the track it goes to that one, and it always stays inside a clip. */
export function moveBlock(p: Project, id: string, start: number): Project {
  const f = findBlock(p, id), s = f && blockSpan(f.track, f.block);
  if (!f || !s) return p;
  const long = s.to - s.from, all = clipsOf(f.track), shared = (c: Reach) => Math.min(c.to, start + long) - Math.max(c.from, start), c = all.reduce((a, b) => (shared(b) > shared(a) ? b : a)), fits = Math.min(long, c.to - c.from), at = Math.max(c.from, Math.min(c.to - fits, start)), own = clipSpan(f.track, f.block.clip)!;
  if (c.id === f.block.clip && Math.abs(at - s.from) < 1) return p;
  const moved: AutoBlock = { ...without(f.block), clip: c.id, start: Math.round(at - c.from), ...rebase(f.block, s.from - own.from - f.block.start), ...(fits >= c.to - c.from - 1 ? {} : { length: Math.round(fits) }) };
  return inTrack(p, f.track.id, (t) => t.blocks!.map((b) => (b.id === id ? moved : b)));
}
/** Pulls the ends of a block. Points stay where they are heard. A block that is pulled longer than what is in it says it again when `repeat` is set. */
export function pullBlock(p: Project, id: string, from: number, to: number, repeat = false): Project {
  const f = findBlock(p, id), c = f && clipSpan(f.track, f.block.clip), s = f && blockSpan(f.track, f.block);
  if (!f || !c || !s) return p;
  const a = Math.max(c.from, Math.min(from, c.to - 480)), z = Math.min(c.to, Math.max(to, a + 480)), b = f.block, inner = rebase(b, a - c.from - b.start), whole = a <= c.from + 1 && z >= c.to - 1;
  const round = b.round ?? (repeat && !b.move && a === s.from && z > s.to + 480 && b.points.length > 1 ? Math.round(s.to - s.from) : undefined);
  return inTrack(p, f.track.id, (t) => t.blocks!.map((x) => (x.id === id ? { ...without(x), start: Math.round(a - c.from), ...inner, ...(round ? { round } : {}), ...(whole ? {} : { length: Math.round(z - a) }) } : x)));
}
export function splitBlock(p: Project, id: string, at: number): { project: Project; right: string } | null {
  const f = findBlock(p, id), s = f && blockSpan(f.track, f.block);
  if (!f || !s || at < s.from + 480 || at > s.to - 480) return null;
  const { link: _k, ...own } = f.block, copy = addBlock(p, f.track.id, own), left = pullBlock(copy.project, id, s.from, at);
  return { project: pullBlock(left, copy.id, at, s.to), right: copy.id };
}
/** The same again right behind it, in this clip or the next one. Nothing when there is no clip any more. */
export function againBlock(p: Project, id: string, linked = false): { project: Project; id: string } | null {
  const f = findBlock(p, id), s = f && blockSpan(f.track, f.block);
  if (!f || !s) return null;
  const long = s.to - s.from, all = clipsOf(f.track), here = all.find((c) => c.id === f.block.clip)!, room = here.to - s.to, next = room >= Math.min(long, 4800) ? { at: s.to, clip: here } : (() => { const c = all.find((x) => x.from >= here.to - 1); return c ? { at: c.from, clip: c } : null; })();
  if (!next) return null;
  const link = linked ? f.block.link ?? newId('k') : undefined, base = linked ? changeLink(p, id, link!) : p, { link: _k, length: _l, ...rest } = f.block, whole = f.block.length === undefined && next.at === next.clip.from;
  return addBlock(base, f.track.id, { ...rest, ...(link ? { link } : {}), clip: next.clip.id, start: Math.round(next.at - next.clip.from), ...(whole ? {} : { length: Math.round(Math.min(long, next.clip.to - next.at)) }) });
}
const changeLink = (p: Project, id: string, link: string): Project => { const f = findBlock(p, id)!; return inTrack(p, f.track.id, (t) => t.blocks!.map((b) => (b.id === id ? { ...b, link } : b))); };
export const linksOf = (p: Project, b: AutoBlock): number => (b.link ? p.tracks.reduce((n, t) => n + (t.blocks ?? []).filter((x) => x.link === b.link).length, 0) : 0);

// ---- Clips that were moved, cut, copied or deleted take their blocks along ----
interface Sounds { t: Track; id: string; from: number; to: number; /** Each sound in it, and the moment of that sound it begins with. */ at: Map<string, number> }
function soundsOf(t: Track): Sounds[] {
  return [...(t.takeGroups ?? []).map((g): Sounds => ({ t, id: g.id, from: g.startFrame, to: g.startFrame + g.lengthFrames, at: new Map(g.takes.map((k) => [k.asset, g.startFrame - k.atFrame])) })), ...t.clips.flatMap((c): Sounds[] => (c.type === 'audio' && !c.group ? [{ t, id: c.id, from: c.startFrame, to: c.startFrame + c.lengthFrames, at: new Map([[c.asset, c.sourceStartFrame]]) }] : []))];
}
/** What a clip begins with: a sound, and the moment of it. */
export const beginOf = (t: Track, id: string): [string, number] | undefined => soundsOf(t).find((c) => c.id === id)?.at.entries().next().value;
/** How much later in the same sound one clip begins than another one. Nothing when they share no sound. */
function later(a: Sounds, b: Sounds): number | null { for (const [asset, at] of b.at) { const x = a.at.get(asset); if (x !== undefined) return at - x; } return null; }
/** The name a knob has on another track: the same effect there, or nothing. */
export function targetOn(from: Track, to: Track, target: string): string | null {
  const [what, id, key] = target.split('/');
  if (from.id === to.id || what === 'gainDb' || what === 'pan') return target;
  if (what === 'tune') return to.tune?.on ? target : null;
  if (what === 'sends') return (to.sends ?? []).some((s) => s.to === id) ? target : null;
  if (what !== 'effects') return null;
  if (to.effects.some((e) => e.id === id)) return target;
  const type = from.effects.find((e) => e.id === id)?.type, e = to.effects.find((x) => x.type === type);
  return e ? `effects/${e.id}/${key}` : null;
}
/** A clip that was made faster or slower: how much longer it is now. */
function longer(was: Project, now: Project, o: Sounds, c: Sounds): number {
  const [x] = o.at.keys(), [y] = c.at.keys(), a = was.assets.find((q) => q.id === x), b = now.assets.find((q) => q.id === y), root = (q: Asset) => q.origin?.asset ?? q.id;
  return a && b && a !== b && root(a) === root(b) ? (a.origin?.speed ?? 1) / (b.origin?.speed ?? 1) : 1;
}
const stretched = (b: AutoBlock, by: number): AutoBlock => (Math.abs(by - 1) < 1e-4 ? b : { ...b, start: Math.round(b.start * by), points: b.points.map((q) => ({ ...q, frame: Math.round(q.frame * by) })).filter((q, i, a) => !i || q.frame > a[i - 1].frame), ...(b.length === undefined ? {} : { length: Math.round(b.length * by) }), ...(b.round ? { round: Math.round(b.round * by) } : {}), ...(b.turn ? { turn: Math.round(b.turn * by) } : {}) });
/** Called after every change of the song. Blocks stand on clips, so this is the one place that knows what becomes of them. */
export function settleBlocks(was: Project, now: Project): Project {
  if (was.tracks === now.tracks || (!now.tracks.some((t) => t.blocks?.length) && !was.tracks.some((t) => t.blocks?.length))) return now;
  const before = was.tracks.flatMap(soundsOf), after = now.tracks.flatMap(soundsOf), old = new Map(before.map((o) => [o.id, o])), here = new Map(after.map((c) => [c.id, c])), out = new Map<string, AutoBlock[]>(now.tracks.map((t) => [t.id, []]));
  const lay = (b: AutoBlock, from: Track, c: Sounds, start: number): void => { const target = targetOn(from, c.t, b.target); if (!target) return; const x = b.clip === c.id && b.target === target && b.start === start ? b : { ...b, clip: c.id, target, start }; if (blockSpan(c.t, x)) out.get(c.t.id)!.push(x); };
  // One that comes from somewhere else, like another order of the song, fits its clip already.
  const known = new Set(was.tracks.flatMap((t) => t.blocks ?? [])), born = now.tracks.filter((t) => !was.tracks.some((x) => x.id === t.id)), filled = new Set<string>();
  for (const t of now.tracks) for (const b of t.blocks ?? []) {
    const c = here.get(b.clip), o = old.get(b.clip);
    if (c && !known.has(b) && !born.includes(t)) { lay(b, t, c, b.start); filled.add(c.id); continue; }
    if (c && !(born.includes(t) && c.t !== t)) { const same = o ? later(o, c) : null, x = o && same === null ? stretched(b, longer(was, now, o, c)) : b; lay(x, t, c, x.start - (same ?? 0)); filled.add(c.id); continue; }
    // A track that was copied has clips of its own, which sound the same and stand in the same places.
    if (o && born.includes(t)) { const twin = after.find((q) => q.t === t && later(o, q) === 0 && q.from === o.from && q.to === o.to); if (twin) { lay(b, t, twin, b.start); filled.add(twin.id); } }
  }
  const carry = before.filter((o) => o.t.blocks?.some((b) => b.clip === o.id)), gone = carry.filter((o) => !here.has(o.id));
  for (const c of after) {
    if (old.has(c.id) || filled.has(c.id)) continue;
    // A piece of a clip, or a copy of it: the same sound, and nothing in it that was not in the other.
    const like = carry.flatMap((o) => { const by = later(o, c); return by !== null && by >= -1 && by + c.to - c.from <= o.to - o.from + 1 ? [{ o, by, far: (o.t.id === c.t.id ? 0 : 1e12) + Math.abs(c.from - o.from - by) + (Math.abs(c.to - c.from - (o.to - o.from)) > 1 && Math.abs(c.from - o.from - by) > 1 ? 1e9 : 0) }] : []; }).sort((a, b) => a.far - b.far)[0];
    if (like) { for (const b of like.o.t.blocks!.filter((x) => x.clip === like.o.id)) { const { link, ...rest } = b, whole = Math.abs(c.to - c.from - (like.o.to - like.o.from)) <= 1; lay({ ...rest, ...(link && whole ? { link } : {}), id: newId('b') }, like.o.t, c, b.start - like.by); } continue; }
    // Several clips that became one keep theirs where they were.
    for (const o of gone) if (o.t.id === c.t.id && o.from >= c.from - 1 && o.to <= c.to + 1) for (const b of o.t.blocks!.filter((x) => x.clip === o.id)) { const s = blockSpan(o.t, b)!; lay({ ...b, ...rebase(b, s.from - o.from - b.start), length: s.to - s.from }, o.t, c, s.from - c.from); }
  }
  const alike = (a: AutoBlock[] | undefined, b: AutoBlock[]) => (a ?? []).length === b.length && (a ?? []).every((x, i) => x === b[i]);
  return now.tracks.every((t) => alike(t.blocks, out.get(t.id)!)) ? now : { ...now, tracks: now.tracks.map((t) => { const list = out.get(t.id)!; if (alike(t.blocks, list)) return t; const { blocks: _b, ...rest } = t; return list.length ? { ...rest, blocks: list } : rest; }) };
}
