// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

// Vocal Align: other voices follow the lead, word for word. The engine makes a
// new sound from each recording; here it is worked out which ones, where they
// go, and how to come back. See million/align.h.

import { regions, setTakes } from './edit.ts';
import type { Aligning, Asset, AudioClip, Project, Take, Track } from './format.ts';
import { dbToGain, newId, SAMPLE_RATE } from './format.ts';

export interface Shares { timing: number; pitch: number; loudness: number }
export const SHARES: Shares = { timing: 0.85, pitch: 0.4, loudness: 0.6 };
const MARGIN = SAMPLE_RATE; // the engine takes a second along on both sides, so the clip can still be opened up
/** What the engine is asked for. Frames of the song, except `source`. */
export interface AlignJob { asset: Asset; source: Asset; guide: { asset: string; start: number; source: number; length: number; gain: number }[]; start: number; from: number; length: number }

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
export function alignTracks(p: Project, guideId: string, followers: string[], s: Shares, fileFor: (id: string) => string): { project: Project; jobs: AlignJob[] } {
  const guide = p.tracks.find((t) => t.id === guideId), jobs: AlignJob[] = [];
  let q = p;
  if (!guide) return { project: p, jobs };
  const lead = sounds(guide).map((c) => ({ asset: c.asset, start: c.startFrame, source: c.sourceStartFrame, length: c.lengthFrames, gain: dbToGain(c.gainDb) }));
  for (const t of p.tracks) {
    if (t.id === guideId || !followers.includes(t.id)) continue;
    for (const r of regions(p, t)) {
      const heard = new Set(r.group.parts.map((x) => x.take)), swap = new Map<string, Take>();
      for (const k of r.group.takes) {
        const b = heard.has(k.id) ? base(p, k) : null;
        if (!b) continue;
        const start = Math.max(r.start, b.atFrame), end = Math.min(r.end, b.atFrame + b.asset.frames), long = end - start;
        // Nothing of the lead is near: this one stays as it is.
        if (long < SAMPLE_RATE / 4 || !lead.some((g) => g.start < end + MARGIN && g.start + g.length > start - MARGIN)) continue;
        const from = start - b.atFrame, before = Math.min(from, MARGIN), after = Math.min(b.asset.frames - from - long, MARGIN), id = newId('a');
        const made: Asset = { id, file: fileFor(id), kind: b.asset.kind, name: b.asset.name, channels: b.asset.channels, frames: before + long + after, sampleRate: SAMPLE_RATE, ...(b.asset.bpm ? { bpm: b.asset.bpm } : {}), aligned: { asset: b.asset.id, from: from - before, guide: guideId, ...s } };
        jobs.push({ asset: made, source: b.asset, guide: lead, start, from, length: long });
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
/** Back to how it was sung. */
export function unalign(p: Project, trackId: string): Project {
  const t = p.tracks.find((x) => x.id === trackId);
  if (!t) return p;
  return regions(p, t).reduce((q, r) => (r.group.takes.some((k) => p.assets.find((a) => a.id === k.asset)?.aligned) ? setTakes(q, r.id, (k) => { const b = base(p, k); return b ? { ...k, asset: b.asset.id, atFrame: b.atFrame } : k; }) : q), p);
}
