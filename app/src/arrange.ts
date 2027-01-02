// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

// The Arranger: whole parts of the song in another order, twice, or not at all.
// Everything goes along: clips with all their takes, lines of automation, and
// plays with time. It is cut only where two parts are no longer neighbours.

import { spread } from './curves.ts';
import { framesPerBar, layPieces, soundEnd } from './edit.ts';
import type { AutomationPoint, Project, SongOrder, SongPart, TimeFx, Track } from './format.ts';
import { newId } from './format.ts';
import { targetsOf, valueOn, wholeOf } from './lanes.ts';
import { kindOfPart, partEnd, partsOf, splitPart } from './sections.ts';

/** One stretch of the song. Between the parts there may be room, which counts as a stretch without a name. */
export interface Stretch { key: string; name: string; part?: SongPart; from: number; to: number }
export function stretches(p: Project): Stretch[] {
  const out: Stretch[] = [], end = Math.max(soundEnd(p), ...partsOf(p).map(partEnd), 0);
  let at = 0;
  for (const x of partsOf(p)) {
    if (x.startFrame > at) out.push({ key: `gap${at}`, name: '', from: at, to: x.startFrame });
    out.push({ key: x.id, name: x.name, part: x, from: x.startFrame, to: partEnd(x) });
    at = partEnd(x);
  }
  if (end > at) out.push({ key: `gap${at}`, name: '', from: at, to: end });
  return out;
}
/** A piece of the song as it is now, to lay into the new one. `from` below 0 is silence of `to` frames. */
export interface Piece { from: number; to: number; part?: { name: string; id?: string } }
export const silence = (frames: number, name = ''): Piece => ({ from: -1, to: Math.round(frames), ...(name ? { part: { name } } : {}) });
const longOf = (x: Piece): number => (x.from < 0 ? x.to : x.to - x.from);
const whole = (x: Stretch): Piece => ({ from: x.from, to: x.to, ...(x.part ? { part: { name: x.name, id: x.part.id } } : {}) });
/** `order` names the stretches by their place now. One may come twice, or not at all. */
export function arrange(p: Project, order: number[]): Project {
  const all = stretches(p), list = order.filter((i) => all[i]);
  return list.length === all.length && list.every((x, i) => x === i) ? p : compose(p, list.map((i) => whole(all[i])));
}
/** The song made of these pieces, one behind the other. */
export function compose(p: Project, pieces: Piece[]): Project {
  const list = pieces.filter((x) => longOf(x) > 0);
  // What stays together is moved in one piece.
  const blocks: { from: number; to: number; at: number }[] = [];
  let at = 0;
  for (const x of list) {
    const last = blocks[blocks.length - 1];
    if (x.from >= 0) { if (last && last.to === x.from && last.at + last.to - last.from === at) last.to = x.to; else blocks.push({ from: x.from, to: x.to, at }); }
    at += longOf(x);
  }
  // What lies behind the last stretch does not exist: the last one ends with the sound.
  let q = layPieces(p, blocks);
  const along = <T extends Pick<Track, 'automation'>>(held: T, t: Track): T => {
    if (!t.automation.length) return held;
    const knobs = targetsOf(p, t);
    return { ...held, automation: t.automation.map((l) => {
      if (!l.points.length) return l;
      const g = knobs.find((x) => x.id === l.target), even = spread(l.points, g), out: AutomationPoint[] = [];
      for (const b of blocks) {
        const by = b.at - b.from, inside = l.points.filter((x) => x.frame >= b.from && x.frame < b.to), whole = inside.every((x, i) => i === inside.length - 1 || x.frame < b.to);
        // The line at both borders, so every part sounds as it did where it came from. A bend over a border goes on in small pieces.
        const last = inside[inside.length - 1], first = inside[0], cut = (from: number, to: number) => even.filter((x) => x.frame > from && x.frame < to);
        const rows: AutomationPoint[] = [];
        const hold = (f: number): AutomationPoint['curve'] => ([...even].reverse().find((x) => x.frame <= f)?.curve === 'hold' ? 'hold' : 'linear');
        if (!first || first.frame > b.from) rows.push({ frame: b.from, value: valueOn(even, b.from), curve: hold(b.from) }, ...cut(b.from, first ? first.frame : b.to - 1));
        rows.push(...(whole ? inside : []));
        if (last && last.frame < b.to - 1) { const next = l.points.find((x) => x.frame >= b.to); if (next && !['linear', 'hold'].includes(last.curve)) { rows[rows.length - 1] = { frame: last.frame, value: last.value, curve: hold(last.frame) }; rows.push(...cut(last.frame, b.to - 1)); } }
        rows.push({ frame: b.to - 1, value: valueOn(even, b.to - 1), curve: hold(b.to - 1) });
        for (const x of rows) if (!out.length || x.frame + by > out[out.length - 1].frame) out.push({ ...x, frame: x.frame + by });
      }
      return { ...l, points: tidy(out) };
    }) };
  };
  q = { ...q, tracks: q.tracks.map((t) => along(t, t)), master: along(q.master, wholeOf(p)) };
  const parts: SongPart[] = [];
  at = 0;
  for (const x of list) { const long = longOf(x); if (x.part) parts.push({ id: x.part.id && !parts.some((y) => y.id === x.part!.id) ? x.part.id : newId('s'), name: x.part.name, startFrame: at, lengthFrames: long }); at += long; }
  const times = (p.timeFx ?? []).length ? blocks.flatMap((b) => p.timeFx!.flatMap((x): TimeFx[] => { const from = Math.max(b.from, x.startFrame), to = Math.min(b.to, x.startFrame + x.lengthFrames); return to - from < 2400 ? [] : [{ ...x, startFrame: from + b.at - b.from, lengthFrames: to - from }]; })) : [];
  const { parts: _p, timeFx: _t, ...rest } = q, ids = new Set<string>();
  return { ...rest, ...(parts.length ? { parts } : {}), ...(times.length ? { timeFx: times.map((x) => { const id = ids.has(x.id) ? newId('w') : x.id; ids.add(id); return { ...x, id }; }) } : {}) };
}
/** Points in the middle of a straight stretch at one height say nothing. */
const tidy = (list: AutomationPoint[]): AutomationPoint[] => list.filter((x, i) => { const a = list[i - 1], b = list[i + 1]; return !(a && b && a.value === x.value && b.value === x.value && ['linear', 'hold'].includes(a.curve) && ['linear', 'hold'].includes(x.curve)); });
export const moveStretch = (p: Project, from: number, to: number): Project => { const order = stretches(p).map((_, i) => i), [x] = order.splice(from, 1); order.splice(to, 0, x); return arrange(p, order); };
export const repeatStretch = (p: Project, at: number): Project => arrange(p, stretches(p).flatMap((_, i) => (i === at ? [i, i] : [i])));
export const removeStretch = (p: Project, at: number): Project => arrange(p, stretches(p).flatMap((_, i) => (i === at ? [] : [i])));

// ---- Copying, several at once, longer and shorter, and silence ----
/** The stretches `ids` (by place) go as one block to where `to` is now. */
export function moveMany(p: Project, ids: number[], to: number): Project {
  const all = stretches(p).map((_, i) => i), mine = all.filter((i) => ids.includes(i)), rest = all.filter((i) => !ids.includes(i));
  // `to` is the place the first of them takes among the others.
  return arrange(p, [...rest.slice(0, to), ...mine, ...rest.slice(to)]);
}
export const removeMany = (p: Project, ids: number[]): Project => arrange(p, stretches(p).map((_, i) => i).filter((i) => !ids.includes(i)));
export const repeatMany = (p: Project, ids: number[]): Project => { const all = stretches(p).map((_, i) => i), mine = all.filter((i) => ids.includes(i)), last = mine[mine.length - 1]; return arrange(p, all.flatMap((i) => (i === last ? [i, ...mine] : [i]))); };
/** Parts that were copied with their music are laid in behind the stretch `behind`, or at the very front with -1. */
export const pasteMany = (p: Project, ids: number[], behind: number): Project => { const all = stretches(p).map((_, i) => i), mine = ids.filter((i) => i in all); return arrange(p, behind < 0 ? [...mine, ...all] : all.flatMap((i) => (i === behind ? [i, ...mine] : [i]))); };
/** The pieces of the song with a cut at `frame`. A part that is cut there goes on behind it under its name. */
function cutAt(p: Project, frame: number): { before: Piece[]; behind: Piece[] } {
  const before: Piece[] = [], behind: Piece[] = [];
  for (const x of stretches(p)) {
    const w = whole(x);
    if (x.to <= frame) before.push(w); else if (x.from >= frame) behind.push(w);
    else { before.push({ ...w, to: frame }); behind.push({ ...w, from: frame, ...(w.part ? { part: { name: w.part.name } } : {}) }); }
  }
  return { before, behind };
}
/** Silence at any place. Everything behind it moves. */
export function insertSilence(p: Project, frame: number, frames: number): Project {
  const c = cutAt(p, Math.max(0, Math.round(frame))), mine = silence(frames);
  // In the middle of a part the part simply gets longer.
  const last = c.before[c.before.length - 1], first = c.behind[0];
  if (last?.part && first?.part && !first.part.id) return joined(compose(p, [...c.before, { ...mine, part: { name: last.part.name } }, ...c.behind]), last.part.id!);
  return compose(p, [...c.before, mine, ...c.behind]);
}
/** Three pieces of one part become one again. */
function joined(p: Project, id: string): Project {
  const all = partsOf(p), i = all.findIndex((x) => x.id === id), b = all[i + 1], c = all[i + 2];
  return i < 0 || !b || !c ? p : { ...p, parts: all.flatMap((x) => (x === b || x === c ? [] : x.id === id ? [{ ...x, lengthFrames: partEnd(c) - x.startFrame }] : [x])) };
}
/** Parts that were copied with their music, laid in at any place. What lies there is cut and goes on behind them. */
export function pasteAt(p: Project, ids: number[], frame: number): Project {
  const c = cutAt(p, Math.max(0, Math.round(frame))), all = stretches(p);
  return compose(p, [...c.before, ...ids.filter((i) => all[i]).map((i): Piece => ({ from: all[i].from, to: all[i].to, ...(all[i].part ? { part: { name: all[i].name } } : {}) })), ...c.behind]);
}
/** A stretch of another length. Shorter: its end goes. Longer: silence, or its last `again` frames once more and once more. */
export function resizeStretch(p: Project, at: number, frames: number, again = 0): Project {
  const all = stretches(p), x = all[at], long = x ? x.to - x.from : 0, want = Math.round(frames);
  if (!x || want <= 0 || want === long) return p;
  const made: Piece[] = [], part = x.part ? { name: x.name, id: x.part.id } : undefined;
  if (want < long) made.push({ from: x.from, to: x.from + want, part });
  else {
    made.push({ from: x.from, to: x.to, part });
    let rest = want - long;
    const turn = Math.min(long, Math.round(again));
    while (rest > 0) { const n = turn > 0 ? Math.min(turn, rest) : rest; made.push({ ...(turn > 0 ? { from: x.to - turn, to: x.to - turn + n } : silence(n)), ...(part ? { part: { name: x.name } } : {}) }); rest -= n; }
  }
  const q = compose(p, all.flatMap((y, i) => (i === at ? made : [whole(y)])));
  if (!part) return q;
  // However many pieces it is made of, it is one part.
  const parts = partsOf(q), i = parts.findIndex((y) => y.id === part.id);
  return { ...q, parts: parts.flatMap((y, k) => (k === i ? [{ ...y, lengthFrames: want }] : k > i && k < i + made.length ? [] : [y])) };
}
/** Two stretches where one was, the music stays. */
export function splitStretch(p: Project, at: number, frame: number): Project | null {
  const x = stretches(p)[at];
  if (!x?.part) return null;
  return splitPart(p, x.part.id, frame)?.project ?? null;
}

// ---- Other orders of the same song ----
export const MOST_ORDERS = 8;
type Held = NonNullable<SongOrder['held']>;
const hold = (p: Project): Held => ({ tracks: p.tracks.map((t) => ({ id: t.id, clips: t.clips, takeGroups: t.takeGroups, automation: t.automation, ...(t.blocks ? { blocks: t.blocks } : {}) })), ...(p.parts ? { parts: p.parts } : {}), ...(p.timeFx ? { timeFx: p.timeFx } : {}), lines: p.master.automation });
export const ordersOf = (p: Project): SongOrder[] => p.orders ?? [];
export const openOrder = (p: Project): SongOrder | undefined => ordersOf(p).find((x) => !x.held);
/** A second order, which begins as a copy of this one and is opened at once. */
export function addOrder(p: Project): Project | null {
  const all: SongOrder[] = p.orders ?? [{ id: newId('o'), name: 'Order 1' }], names = new Set(all.map((x) => x.name));
  if (all.length >= MOST_ORDERS) return null;
  let n = all.length + 1;
  while (names.has(`Order ${n}`)) n++;
  return { ...p, orders: [...all.map((x) => (x.held ? x : { ...x, held: hold(p) })), { id: newId('o'), name: `Order ${n}` }] };
}
/** Opens another order. The one that was open waits beside it. A track that was added meanwhile keeps its clips. */
export function switchOrder(p: Project, id: string): Project {
  const to = ordersOf(p).find((x) => x.id === id);
  if (!to?.held) return p;
  const { parts: _p, timeFx: _t, ...rest } = p, held = to.held;
  return { ...rest, tracks: p.tracks.map((t) => { const k = held.tracks.find((x) => x.id === t.id); if (!k) return t; const { blocks: _b, ...own } = t; return { ...own, clips: k.clips, takeGroups: k.takeGroups, automation: k.automation, ...(k.blocks ? { blocks: k.blocks } : {}) }; }), master: { ...p.master, automation: held.lines }, ...(held.parts ? { parts: held.parts } : {}), ...(held.timeFx ? { timeFx: held.timeFx } : {}),
    orders: p.orders!.map((x) => (x.id === id ? { id: x.id, name: x.name } : x.held ? x : { ...x, held: hold(p) })) };
}
export const renameOrder = (p: Project, id: string, name: string): Project => ({ ...p, orders: ordersOf(p).map((x) => (x.id === id ? { ...x, name } : x)) });
/** The last one that is left is simply the song. */
export function removeOrder(p: Project, id: string): Project {
  const all = ordersOf(p), gone = all.find((x) => x.id === id), q = gone && !gone.held ? switchOrder(p, (all.find((x) => x.held) ?? gone).id) : p, left = ordersOf(q).filter((x) => x.id !== id);
  const { orders: _o, ...rest } = q;
  return left.length > 1 ? { ...rest, orders: left } : rest;
}
/** Lines and clips of tracks that are gone do not wait either. */
export function tidyOrders(p: Project): Project {
  if (!p.orders?.some((x) => x.held?.tracks.some((k) => !p.tracks.some((t) => t.id === k.id)))) return p;
  return { ...p, orders: p.orders.map((x) => (x.held ? { ...x, held: { ...x.held, tracks: x.held.tracks.filter((k) => p.tracks.some((t) => t.id === k.id)) } } : x)) };
}

// ---- Ready structures ----
export interface Structure { id: string; name: string; note: string; group: string; words?: string; parts: [kind: string, bars: number][]; rebuild?: boolean }
export const STRUCTURE_GROUPS = ['Plan', 'From my parts'] as const;
const FORMS: [string, string, string, [string, number][]][] = [
  ['afro', 'Afrobeats', 'afro naija hook early', [['Intro', 4], ['Hook', 8], ['Verse', 16], ['Hook', 8], ['Verse', 16], ['Hook', 8], ['Bridge', 8], ['Hook', 8], ['Outro', 4]]],
  ['rap', 'Rap', 'hip hop trap', [['Intro', 4], ['Verse', 16], ['Hook', 8], ['Verse', 16], ['Hook', 8], ['Verse', 16], ['Hook', 8], ['Outro', 4]]],
  ['pop', 'Pop', 'radio', [['Intro', 4], ['Verse', 8], ['Pre-chorus', 4], ['Chorus', 8], ['Verse', 8], ['Pre-chorus', 4], ['Chorus', 8], ['Bridge', 8], ['Chorus', 8], ['Outro', 4]]],
  ['gospel', 'Gospel', 'worship praise', [['Intro', 8], ['Verse', 16], ['Chorus', 8], ['Verse', 16], ['Chorus', 8], ['Bridge', 16], ['Chorus', 16], ['Outro', 8]]],
  ['short', 'Short for TikTok', 'reel clip shorts 30 seconds', [['Hook', 8], ['Verse', 8], ['Hook', 8]]],
];
const count = (parts: [string, number][]): string => `${parts.reduce((n, x) => n + x[1], 0)} bars: ${parts.map((x) => x[0]).join(', ')}`;
export const STRUCTURES: Structure[] = [
  ...FORMS.map(([id, name, words, parts]) => ({ id, name, words, parts, note: count(parts), group: 'Plan' })),
  ...FORMS.map(([id, name, words, parts]) => ({ id: `${id}-mine`, name: `${name}, with my music`, words, parts, note: 'Your parts in this order, music and all', group: 'From my parts', rebuild: true })),
];
const LIKE: Record<string, string> = { Hook: 'Chorus', Chorus: 'Hook' };
/** A plan lays only names on the ruler. The other kind puts the parts that are there into that order, with everything in them. */
export function structure(p: Project, x: Structure): Project | string {
  const bar = Math.round(framesPerBar(p));
  if (!x.rebuild) { let at = 0; const names = new Map<string, number>(), parts = x.parts.map(([kind, bars]): SongPart => { const n = (names.get(kind) ?? 0) + 1, y = { id: newId('s'), name: n > 1 && x.parts.filter((q) => q[0] === kind).length > 1 && !['Intro', 'Outro'].includes(kind) ? `${kind} ${n}` : kind, startFrame: at, lengthFrames: bars * bar }; names.set(kind, n); at += bars * bar; return y; }); return { ...p, parts }; }
  const all = stretches(p).filter((s) => s.part), used = new Map<string, number>(), missing = new Set<string>();
  if (!all.length) return 'Give your song parts first';
  const pieces = x.parts.flatMap(([kind]): Piece[] => {
    let mine = all.filter((s) => kindOfPart(s.name) === kind);
    if (!mine.length) mine = all.filter((s) => kindOfPart(s.name) === LIKE[kind]);
    // The second verse of the plan is the second verse of the song, and the first one again when there is no other.
    if (!mine.length) { missing.add(kind); return []; }
    const n = used.get(kind) ?? 0;
    used.set(kind, n + 1);
    return [whole(mine[Math.min(n, mine.length - 1)])];
  });
  if (!pieces.length || pieces.length < 2) return `Your song has no ${[...missing][0]?.toLowerCase() ?? 'such part'} yet`;
  return compose(p, pieces);
}
