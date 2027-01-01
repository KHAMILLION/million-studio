// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

// The Arranger: whole parts of the song in another order, twice, or not at all.
// Everything goes along: clips with all their takes, lines of automation, and
// plays with time. It is cut only where two parts are no longer neighbours.

import { spread } from './curves.ts';
import { layPieces, soundEnd } from './edit.ts';
import type { AutomationPoint, Project, SongPart, TimeFx, Track } from './format.ts';
import { newId } from './format.ts';
import { targetsOf, valueOn, wholeOf } from './lanes.ts';
import { partEnd, partsOf } from './sections.ts';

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
/** `order` names the stretches by their place now. One may come twice, or not at all. */
export function arrange(p: Project, order: number[]): Project {
  const all = stretches(p), list = order.filter((i) => all[i]);
  if (list.length === all.length && list.every((x, i) => x === i)) return p;
  // What stays together is moved in one piece.
  const blocks: { from: number; to: number; at: number }[] = [];
  let at = 0;
  list.forEach((i, k) => {
    const s = all[i];
    if (k && list[k - 1] === i - 1) blocks[blocks.length - 1].to = s.to; else blocks.push({ from: s.from, to: s.to, at });
    at += s.to - s.from;
  });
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
  const parts = list.reduce<{ at: number; out: SongPart[] }>((x, i) => { const s = all[i], long = s.to - s.from; if (s.part) x.out.push({ ...s.part, id: x.out.some((y) => y.id === s.part!.id) ? newId('s') : s.part.id, startFrame: x.at, lengthFrames: long }); return { at: x.at + long, out: x.out }; }, { at: 0, out: [] }).out;
  const times = (p.timeFx ?? []).length ? blocks.flatMap((b) => p.timeFx!.flatMap((x): TimeFx[] => { const from = Math.max(b.from, x.startFrame), to = Math.min(b.to, x.startFrame + x.lengthFrames); return to - from < 2400 ? [] : [{ ...x, startFrame: from + b.at - b.from, lengthFrames: to - from }]; })) : [];
  const { parts: _p, timeFx: _t, ...rest } = q, ids = new Set<string>();
  return { ...rest, ...(parts.length ? { parts } : {}), ...(times.length ? { timeFx: times.map((x) => { const id = ids.has(x.id) ? newId('w') : x.id; ids.add(id); return { ...x, id }; }) } : {}) };
}
/** Points in the middle of a straight stretch at one height say nothing. */
const tidy = (list: AutomationPoint[]): AutomationPoint[] => list.filter((x, i) => { const a = list[i - 1], b = list[i + 1]; return !(a && b && a.value === x.value && b.value === x.value && ['linear', 'hold'].includes(a.curve) && ['linear', 'hold'].includes(x.curve)); });
export const moveStretch = (p: Project, from: number, to: number): Project => { const order = stretches(p).map((_, i) => i), [x] = order.splice(from, 1); order.splice(to, 0, x); return arrange(p, order); };
export const repeatStretch = (p: Project, at: number): Project => arrange(p, stretches(p).flatMap((_, i) => (i === at ? [i, i] : [i])));
export const removeStretch = (p: Project, at: number): Project => arrange(p, stretches(p).flatMap((_, i) => (i === at ? [] : [i])));
