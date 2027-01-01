// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

// Vocal Align: other voices follow the lead, word for word. The engine makes a
// new sound from each recording; here it is worked out which ones, where they
// go, and how to come back. See million/align.h.

import { regions, setTakes } from './edit.ts';
import type { Aligning, AlignMarks, Asset, AudioClip, Project, Spot, Take, Track } from './format.ts';
import { dbToGain, newId, SAMPLE_RATE } from './format.ts';

export interface Shares { timing: number; pitch: number; loudness: number }
export const SHARES: Shares = { timing: 0.85, pitch: 0.4, loudness: 0.6 };
const MARGIN = SAMPLE_RATE; // the engine takes a second along on both sides, so the clip can still be opened up
/** What the engine is asked for. Frames of the song, except `source`. */
export interface AlignJob { asset: Asset; source: Asset; guide: { asset: string; start: number; source: number; length: number; gain: number }[]; start: number; from: number; length: number; /** Pairs of places in the song for the engine, see parsePairs. */ pins: string; leave: string }

const sounds = (t: Track): AudioClip[] => t.clips.filter((c): c is AudioClip => c.type === 'audio');
/** Tracks that can lead or follow: those somebody sang on. */
export const voices = (p: Project): Track[] => p.tracks.filter((t) => t.type === 'audio' && t.role !== 'beat' && sounds(t).length > 0);
/** The track others most likely follow: the one with the most singing on it. */
const SECOND = /doubl|harmon|back|ad.?lib|choir|stack|low|high/i;
export function leadOf(p: Project): Track | undefined {
  const all = voices(p), long = (t: Track) => sounds(t).reduce((n, c) => n + c.lengthFrames, 0), sung = all.filter((t) => t.role === 'voice'), first = sung.filter((t) => !SECOND.test(t.name)), list = first.length ? first : sung.length ? sung : all, most = Math.max(0, ...list.map(long));
  // The first voice, unless another one sings clearly more.
  return list.find((t) => long(t) > most * 0.7);
}
/** How a track was aligned the last time, or nothing. */
export function alignedTo(p: Project, t: Track): Aligning | undefined {
  for (const c of sounds(t)) { const a = p.assets.find((x) => x.id === c.asset)?.aligned; if (a) return a; }
  return undefined;
}
/** Where the recording behind a take lies: an aligned sound leads back to what it was made from. */
function base(p: Project, k: Take): { asset: Asset; atFrame: number } | null {
  const a = p.assets.find((x) => x.id === k.asset);
  if (!a) return null;
  const from = a.aligned && p.assets.find((x) => x.id === a.aligned!.asset);
  return from ? { asset: from, atFrame: k.atFrame - a.aligned!.from } : { asset: a, atFrame: k.atFrame };
}
/** The song with `followers` on the guide, and the sounds to make before it can be heard. Always worked out from the first recordings. */
export function alignTracks(p: Project, guideId: string, followers: string[], s: Shares, fileFor: (id: string) => string, /** Only this clip. */ only = ''): { project: Project; jobs: AlignJob[] } {
  const guide = p.tracks.find((t) => t.id === guideId), jobs: AlignJob[] = [];
  let q = p;
  if (!guide) return { project: p, jobs };
  const lead = sounds(guide).map((c) => ({ asset: c.asset, start: c.startFrame, source: c.sourceStartFrame, length: c.lengthFrames, gain: dbToGain(c.gainDb) }));
  for (const t of p.tracks) {
    if (t.id === guideId || !followers.includes(t.id)) continue;
    const marks = t.align ?? NO_MARKS;
    for (const r of regions(p, t)) {
      if (only && r.id !== only) continue;
      const heard = new Set(r.group.parts.map((x) => x.take)), swap = new Map<string, Take>();
      for (const k of r.group.takes) {
        const b = heard.has(k.id) ? base(p, k) : null;
        if (!b) continue;
        const start = Math.max(r.start, b.atFrame), end = Math.min(r.end, b.atFrame + b.asset.frames), long = end - start;
        // Nothing of the lead is near: this one stays as it is.
        if (long < SAMPLE_RATE / 4 || !lead.some((g) => g.start < end + MARGIN && g.start + g.length > start - MARGIN)) continue;
        const from = start - b.atFrame, before = Math.min(from, MARGIN), after = Math.min(b.asset.frames - from - long, MARGIN), id = newId('a');
        const made: Asset = { id, file: fileFor(id), kind: b.asset.kind, name: b.asset.name, channels: b.asset.channels, frames: before + long + after, sampleRate: SAMPLE_RATE, ...(b.asset.bpm ? { bpm: b.asset.bpm } : {}), aligned: { asset: b.asset.id, from: from - before, guide: guideId, ...s } };
        // What was set by hand, as places in the song. Only what lies in this recording counts.
        const pins = marks.pins.flatMap((x) => { const g = whereIs(p, guide, x.guide); return x.voice.asset === b.asset.id && g !== null ? [`${g},${b.atFrame + x.voice.at};`] : []; }).join(''), leave = marks.leave.filter((x) => x.asset === b.asset.id).map((x) => `${b.atFrame + x.from},${b.atFrame + x.to};`).join('');
        jobs.push({ asset: made, source: b.asset, guide: lead, start, from, length: long, pins, leave });
        swap.set(k.id, { ...k, asset: id, atFrame: start - before });
      }
      if (swap.size) q = notesAlong(setTakes({ ...q, assets: [...q.assets, ...jobs.map((j) => j.asset).filter((a) => !q.assets.includes(a))] }, r.id, (k) => swap.get(k.id) ?? k), t.id, [...swap.values()]);
    }
  }
  return { project: q, jobs };
}
/** Notes that were placed by hand go along, as far as the words moved only a little. */
function notesAlong(p: Project, trackId: string, takes: Take[]): Project {
  return { ...p, tracks: p.tracks.map((t) => {
    if (t.id !== trackId || !t.tune?.edits.length) return t;
    const more = takes.flatMap((k) => { const a = p.assets.find((x) => x.id === k.asset)!; return t.tune!.edits.filter((e) => e.asset === a.aligned!.asset && e.to > a.aligned!.from && e.from < a.aligned!.from + a.frames).map((e) => ({ ...e, asset: a.id, from: e.from - a.aligned!.from, to: e.to - a.aligned!.from })); });
    return more.length ? { ...t, tune: { ...t.tune, edits: [...t.tune.edits, ...more] } } : t;
  }) };
}
// ---- Set by hand ----
export const NO_MARKS: AlignMarks = { pins: [], leave: [] };
/** The moment of the recording that is heard at a place of the song. An aligned sound has no exact way back, so it is none. */
export function spotAt(p: Project, t: Track, frame: number): Spot | null {
  const c = sounds(t).find((x) => frame >= x.startFrame && frame < x.startFrame + x.lengthFrames), a = c && p.assets.find((x) => x.id === c.asset);
  return c && a && !a.aligned ? { asset: a.id, at: Math.round(frame - c.startFrame + c.sourceStartFrame) } : null;
}
/** Where a moment of a recording is heard in the song right now. */
export function whereIs(p: Project, t: Track, s: Spot): number | null {
  const c = sounds(t).find((x) => x.asset === s.asset && s.at >= x.sourceStartFrame && s.at < x.sourceStartFrame + x.lengthFrames);
  return c ? c.startFrame + s.at - c.sourceStartFrame : null;
}
const withMarks = (p: Project, id: string, f: (m: AlignMarks) => AlignMarks): Project => ({ ...p, tracks: p.tracks.map((t) => { if (t.id !== id) return t; const { align, ...rest } = t, m = f(align ?? NO_MARKS); return m.pins.length || m.leave.length ? { ...rest, align: m } : rest; }) });
/** A word of a voice belongs to this word of the lead. One that is pinned already gets the new place. */
export const addPin = (p: Project, id: string, guide: Spot, voice: Spot): Project => withMarks(p, id, (m) => ({ ...m, pins: [...m.pins.filter((x) => !(x.voice.asset === voice.asset && Math.abs(x.voice.at - voice.at) < SAMPLE_RATE / 10) && !(x.guide.asset === guide.asset && Math.abs(x.guide.at - guide.at) < SAMPLE_RATE / 10)), { guide, voice }].sort((a, b) => a.guide.at - b.guide.at) }));
export const addLeave = (p: Project, id: string, asset: string, from: number, to: number): Project => withMarks(p, id, (m) => ({ ...m, leave: [...m.leave.filter((x) => x.asset !== asset || x.to < from || x.from > to), { asset, from: Math.min(from, to, ...m.leave.filter((x) => x.asset === asset && x.to >= from && x.from <= to).map((x) => x.from)), to: Math.max(from, to, ...m.leave.filter((x) => x.asset === asset && x.to >= from && x.from <= to).map((x) => x.to)) }] }));
export const dropMark = (p: Project, id: string, kind: 'pins' | 'leave', at: number): Project => withMarks(p, id, (m) => ({ ...m, [kind]: (m[kind] as unknown[]).filter((_, i) => i !== at) }));
/** What was set by hand, where it lies in the song: on an aligned voice a pinned word stands at the word of the lead. */
export function marksOn(p: Project, t: Track, lead: Track | undefined): { kind: 'pins' | 'leave'; i: number; from: number; to: number }[] {
  const at = (asset: string, f: number): number | null => { const own = whereIs(p, t, { asset, at: f }); if (own !== null) return own; for (const a of p.assets) if (a.aligned?.asset === asset) { const q = whereIs(p, t, { asset: a.id, at: f - a.aligned.from }); if (q !== null) return q; } return null; };
  const aligned = !!alignedTo(p, t), m = t.align ?? NO_MARKS;
  return [...m.pins.flatMap((x, i) => { const f = aligned && lead ? whereIs(p, lead, x.guide) : at(x.voice.asset, x.voice.at); return f === null ? [] : [{ kind: 'pins' as const, i, from: f, to: f }]; }),
    ...m.leave.flatMap((x, i) => { const a = at(x.asset, x.from), b = at(x.asset, x.to - 1); return a === null && b === null ? [] : [{ kind: 'leave' as const, i, from: a ?? b! - (x.to - x.from), to: b ?? a! + x.to - x.from }]; })];
}
/** Back to how it was sung. */
export function unalign(p: Project, trackId: string, only = ''): Project {
  const t = p.tracks.find((x) => x.id === trackId);
  if (!t) return p;
  return regions(p, t).reduce((q, r) => ((!only || r.id === only) && r.group.takes.some((k) => p.assets.find((a) => a.id === k.asset)?.aligned) ? setTakes(q, r.id, (k) => { const b = base(p, k); return b ? { ...k, asset: b.asset.id, atFrame: b.atFrame } : k; }) : q), p);
}
