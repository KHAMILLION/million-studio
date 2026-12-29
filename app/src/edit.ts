// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import type { Asset, AudioClip, Effect, Origin, Part, Project, Take, TakeGroup, Track } from './format.ts';
import { beatsPerBar, newId, newTrack, SAMPLE_RATE, tempoOf } from './format.ts';

// Editing steps, kept apart from the screen so they can be tested alone.
// Each returns a new project and leaves the old one untouched, which is what
// makes undo cheap: the studio simply keeps the earlier versions.

export const VOCAL_TRACK = 'Vocal';
const CROSSFADE = 240; // 5 ms on each side where one take hands over to another
const SAME_PART = SAMPLE_RATE / 4; // takes that overlap by this much belong together

// ---- Effects ----

const chain = (eq: number[], comp: number[], delay: number[] | null, verb: number[] | null): Omit<Effect, 'id'>[] => [
  { type: 'million.eq', version: 1, enabled: true, params: { lowCutHz: eq[0], lowGainDb: eq[1], midHz: eq[2], midGainDb: eq[3], midQ: eq[4], highGainDb: eq[5] } },
  { type: 'million.compressor', version: 1, enabled: true, params: { thresholdDb: comp[0], ratio: comp[1], attackMs: comp[2], releaseMs: comp[3], makeupDb: comp[4] } },
  { type: 'million.delay', version: 1, enabled: !!delay, params: { timeMs: delay?.[0] ?? 320, feedback: delay?.[1] ?? 0.25, mix: delay?.[2] ?? 0.18 } },
  { type: 'million.reverb', version: 1, enabled: !!verb, params: { decaySec: verb?.[0] ?? 1.6, damping: verb?.[1] ?? 0.4, mix: verb?.[2] ?? 0.22 } },
];
export const PRESETS: { name: string; about: string; effects: Omit<Effect, 'id'>[] }[] = [
  { name: 'Clean lead', about: 'Clear and steady, a little room', effects: chain([90, -1, 3000, 3, 0.9, 2], [-20, 3, 8, 120, 4], null, [1.2, 0.5, 0.1]) },
  { name: 'Warm', about: 'Fuller low end, softer top', effects: chain([70, 2.5, 2200, 1.5, 0.8, -1.5], [-22, 2.5, 15, 180, 4], null, [1.6, 0.65, 0.12]) },
  { name: 'Radio', about: 'Thin and pushed forward', effects: chain([380, -14, 1800, 8, 0.7, -9], [-28, 8, 2, 80, 8], null, null) },
  { name: 'Wide hook', about: 'Echo and room for choruses', effects: chain([110, -2, 3400, 3, 0.9, 3], [-22, 3.5, 6, 110, 5], [240, 0.2, 0.16], [2.2, 0.35, 0.24]) },
  { name: 'Dark room', about: 'Deep, long reverb', effects: chain([80, 1, 1800, 1, 0.8, -5], [-20, 3, 12, 160, 4], null, [3.4, 0.75, 0.34]) },
  { name: 'Ad-lib echo', about: 'Repeats that fade away', effects: chain([160, -4, 2800, 3, 1, 1], [-24, 4, 5, 100, 5], [375, 0.45, 0.34], [1.8, 0.45, 0.16]) },
];

/** A starting chain with ordinary, gentle settings, all switched off. */
export const vocalEffects = (): Effect[] => PRESETS[0].effects.map((e) => ({ ...e, params: { ...e.params, ...(e.type === 'million.reverb' ? { decaySec: 1.6, damping: 0.4, mix: 0.22 } : {}) }, enabled: false, id: newId('fx') }));
/** An effect turned back towards doing nothing. 1 is the preset as it was made, 0 the voice as it was sung. */
function less(e: Omit<Effect, 'id'>, x: number): Record<string, number> {
  if (x === 1) return { ...e.params };
  const v = e.params;
  if (e.type === 'million.eq') return { ...v, lowCutHz: 20 * Math.pow(v.lowCutHz / 20, x), lowGainDb: v.lowGainDb * x, midGainDb: v.midGainDb * x, highGainDb: v.highGainDb * x };
  if (e.type === 'million.compressor') return { ...v, thresholdDb: v.thresholdDb * x, ratio: 1 + (v.ratio - 1) * x, makeupDb: v.makeupDb * x };
  return { ...v, mix: v.mix * x };
}
const withPreset = (t: Track, index: number, amount: number): Track => ({
  ...t, effectsOff: undefined, preset: { id: PRESETS[index].name, amount },
  // The same effects keep their names, so a playing song only has to turn them.
  effects: PRESETS[index].effects.map((e, i) => ({ ...e, params: less(e, amount), id: t.effects[i]?.type === e.type ? t.effects[i].id : newId('fx') })),
});
export const applyPreset = (p: Project, trackId: string, index: number | null): Project =>
  mapTrack(p, trackId, (t) => (index === null ? { ...t, preset: undefined, effectsOff: undefined, effects: t.effects.map((e) => ({ ...e, enabled: false })) } : withPreset(t, index, 1)));
/** How much of the preset, 0 to 1. */
export const setAmount = (p: Project, trackId: string, amount: number): Project => mapTrack(p, trackId, (t) => { const i = presetOf(t); return i < 0 ? t : withPreset(t, i, amount); });
export const amountOf = (t: Track): number => t.preset?.amount ?? 1;
export const changeEffect = (p: Project, trackId: string, index: number, change: Partial<Pick<Effect, 'enabled' | 'params'>>): Project =>
  mapTrack(p, trackId, (t) => ({ ...t, preset: undefined, effectsOff: undefined, effects: t.effects.map((e, i) => (i === index ? { ...e, ...change } : e)) }));
/** Are effects heard on this track? */
export const fxOn = (t: Track): boolean => !t.effectsOff && t.effects.some((e) => e.enabled);
/** One switch for all effects. Switched on where none was chosen yet, it starts with the first preset. */
export const switchEffects = (p: Project, trackId: string, on: boolean): Project => {
  const t = p.tracks.find((x) => x.id === trackId);
  return !t ? p : on && !t.effects.some((e) => e.enabled) ? applyPreset(p, trackId, 0) : mapTrack(p, trackId, (x) => ({ ...x, effectsOff: on ? undefined : true }));
};
/** The preset a track uses, or -1 when it was changed by hand or uses none. */
export const presetOf = (t: Track): number => (t.preset ? PRESETS.findIndex((x) => x.name === t.preset!.id) : PRESETS.findIndex((x) => x.effects.length === t.effects.length && x.effects.every((e, i) => {
  const o = t.effects[i];
  return o.type === e.type && o.enabled === e.enabled && Object.keys(e.params).every((k) => o.params[k] === e.params[k]);
})));

// ---- Tracks ----

const mapTrack = (p: Project, id: string, f: (t: Track) => Track): Project => ({ ...p, tracks: p.tracks.map((t) => (t.id === id ? f(t) : t)) });
export const setTrack = (p: Project, id: string, change: Partial<Pick<Track, 'name' | 'gainDb' | 'pan' | 'mute' | 'solo' | 'role'>>): Project => mapTrack(p, id, (t) => ({ ...t, ...change }));
export const setTrackGain = (p: Project, id: string, gainDb: number): Project => setTrack(p, id, { gainDb });
export const removeTrack = (p: Project, id: string): Project => ({ ...p, tracks: p.tracks.filter((t) => t.id !== id) });
export const addTrack = (p: Project, t: Track): Project => ({ ...p, tracks: [...p.tracks, t] });
export function voiceTrack(p: Project): Track {
  const names = new Set(p.tracks.map((t) => t.name));
  let name = VOCAL_TRACK;
  for (let n = 2; names.has(name); n++) name = `${VOCAL_TRACK} ${n}`;
  return { ...newTrack(name, 'audio', 'voice'), effects: vocalEffects() };
}
export function moveTrack(p: Project, from: number, to: number): Project {
  const tracks = [...p.tracks], [t] = tracks.splice(from, 1);
  tracks.splice(Math.max(0, Math.min(tracks.length, to)), 0, t);
  return { ...p, tracks };
}
export function copyTrack(p: Project, id: string): Project {
  const at = p.tracks.findIndex((t) => t.id === id), t = p.tracks[at];
  if (!t) return p;
  const copy: Track = { ...t, id: newId('t'), name: `${t.name} copy`, effects: t.effects.map((e) => ({ ...e, id: newId('fx') })), clips: t.clips.filter((c) => c.type !== 'audio').map((c) => ({ ...c, id: newId('c') })), takeGroups: [] };
  const filled = regions(p, t).reduce((x, r) => write(p, x, freshIds(r.group)), copy);
  return { ...p, tracks: [...p.tracks.slice(0, at + 1), filled, ...p.tracks.slice(at + 1)] };
}

export function addImport(p: Project, asset: Asset, role: Track['role'] = 'beat', trackId?: string): Project {
  const q = { ...p, assets: [...p.assets, asset] }, group = single(newId('c'), asset, 0, 0, asset.frames);
  const target = p.tracks.find((t) => t.id === trackId && !t.clips.length);
  if (target) return mapTrack(q, target.id, (t) => write(q, t, group));
  const track = newTrack(asset.name.replace(/\.[^.]+$/, '') || 'Beat', 'audio', role);
  return { ...q, tracks: [...q.tracks, write(q, track, group)] };
}

/**
 * Places a take so it lines up with what the singer heard. The microphone
 * signal arrives `delayMs` late, so that much is skipped at its start.
 * If something was already recorded there, both are kept: the new take joins
 * the earlier ones and is the one heard.
 */
export function addTake(p: Project, asset: Asset, startFrame: number, delayMs: number, trackId?: string): Project {
  const existing = p.tracks.find((t) => t.id === trackId) ?? p.tracks.find((t) => t.role === 'voice' && t.type === 'audio');
  const track = existing ?? voiceTrack(p);
  const q: Project = { ...p, assets: [...p.assets, asset], tracks: existing ? p.tracks : [...p.tracks, track] };
  const skip = Math.min(Math.max(0, Math.round((delayMs * p.sampleRate) / 1000)), asset.frames);
  const end = startFrame + asset.frames - skip, take: Take = { id: newId('k'), name: asset.name, asset: asset.id, atFrame: startFrame - skip };
  const old = regions(q, track).filter((r) => Math.min(end, r.end) - Math.max(startFrame, r.start) >= Math.min(SAME_PART, r.end - r.start));
  if (!old.length) return mapTrack(q, track.id, (t) => write(q, t, { ...single(newId('c'), asset, startFrame, skip, asset.frames - skip), takes: [take], parts: [{ startFrame, take: take.id }] }));
  // Join everything the new take covers into one group, then let it take over.
  const from = Math.min(startFrame, old[0].start), to = Math.max(end, ...old.map((r) => r.end));
  const takes: Take[] = [], parts: Part[] = [];
  let at = from;
  for (const { group: g, start, end: stop } of old) {
    if (start > at) parts.push({ startFrame: at, take: '' });
    const names = new Map<string, string>();
    for (const k of g.takes) {
      const same = takes.find((x) => x.asset === k.asset && x.atFrame === k.atFrame);
      const id = same?.id ?? (takes.some((x) => x.id === k.id) ? newId('k') : k.id);
      if (!same) takes.push({ ...k, id });
      names.set(k.id, id);
    }
    for (const q2 of g.parts) parts.push({ startFrame: Math.max(start, q2.startFrame), take: names.get(q2.take) ?? '' });
    at = stop;
  }
  if (at < to) parts.push({ startFrame: at, take: '' });
  const joined: TakeGroup = { ...old[0].group, id: old[0].group.id, startFrame: from, lengthFrames: to - from, fadeOutFrames: old[old.length - 1].group.fadeOutFrames, takes: [...takes, take], parts };
  return mapTrack(q, track.id, (t) => write(q, old.reduce((x, r) => erase(x, r.id), t), choose(joined, startFrame, end, take.id)));
}

// ---- Regions: what a finger touches on the timeline. Either one clip, or a
// group of takes. Both are handled in the same way, as a group. ----

export interface Region { id: string; start: number; end: number; takes: number; name: string; group: TakeGroup; clips: AudioClip[] }

export function regions(p: Project, t: Track): Region[] {
  const names = new Map(p.assets.map((a) => [a.id, a.name]));
  const out = (t.takeGroups ?? []).map((g): Region => ({
    id: g.id, start: g.startFrame, end: g.startFrame + g.lengthFrames, takes: g.takes.length, name: t.name, group: g,
    clips: t.clips.filter((c): c is AudioClip => c.type === 'audio' && c.group === g.id),
  }));
  for (const c of t.clips) {
    if (c.type !== 'audio' || c.group) continue;
    const take = { id: `${c.id}.t`, name: names.get(c.asset) ?? 'Take', asset: c.asset, atFrame: c.startFrame - c.sourceStartFrame };
    out.push({
      id: c.id, start: c.startFrame, end: c.startFrame + c.lengthFrames, takes: 1, name: take.name, clips: [c],
      group: { id: c.id, startFrame: c.startFrame, lengthFrames: c.lengthFrames, gainDb: c.gainDb, fadeInFrames: c.fadeInFrames, fadeOutFrames: c.fadeOutFrames, takes: [take], parts: [{ startFrame: c.startFrame, take: take.id }] },
    });
  }
  return out.sort((a, b) => a.start - b.start);
}
export function findRegion(p: Project, id: string): { track: Track; region: Region } | null {
  for (const track of p.tracks) { const region = regions(p, track).find((r) => r.id === id); if (region) return { track, region }; }
  return null;
}

const single = (id: string, asset: Asset, startFrame: number, sourceStart: number, lengthFrames: number): TakeGroup => {
  const take = { id: `${id}.t`, name: asset.name, asset: asset.id, atFrame: startFrame - sourceStart };
  return { id, startFrame, lengthFrames, gainDb: 0, fadeInFrames: 0, fadeOutFrames: 0, takes: [take], parts: [{ startFrame, take: take.id }] };
};
const erase = (t: Track, id: string): Track => ({ ...t, takeGroups: t.takeGroups.filter((g) => g.id !== id), clips: t.clips.filter((c) => c.id !== id && !(c.type === 'audio' && c.group === id)) });

/** Puts parts in order, drops useless ones, and starts the first where the group starts. */
function tidy(g: TakeGroup): TakeGroup {
  const end = g.startFrame + g.lengthFrames, parts: Part[] = [];
  for (const q of [...g.parts].sort((a, b) => a.startFrame - b.startFrame)) {
    const startFrame = Math.max(q.startFrame, g.startFrame);
    if (startFrame >= end && parts.length) break;
    if (parts.length && parts[parts.length - 1].startFrame === startFrame) parts.pop();
    if (parts.length && parts[parts.length - 1].take === q.take) continue;
    parts.push({ startFrame, take: q.take });
  }
  if (parts[0]) parts[0] = { ...parts[0], startFrame: g.startFrame };
  return { ...g, parts };
}

/** Writes a group into a track as the clips that are heard. */
function write(p: Project, t: Track, group: TakeGroup): Track {
  const g = tidy(group), end = g.startFrame + g.lengthFrames, frames = new Map(p.assets.map((a) => [a.id, a.frames]));
  if (g.lengthFrames <= 0 || !g.takes.length) return t;
  if (g.takes.length === 1 && g.parts.length === 1 && g.parts[0].take) {
    const k = g.takes[0], start = Math.max(g.startFrame, k.atFrame), stop = Math.min(end, k.atFrame + frames.get(k.asset)!);
    if (stop <= start) return t;
    return { ...t, clips: [...t.clips, { id: g.id, type: 'audio', asset: k.asset, startFrame: start, sourceStartFrame: start - k.atFrame, lengthFrames: stop - start, gainDb: g.gainDb, fadeInFrames: g.fadeInFrames, fadeOutFrames: g.fadeOutFrames }] };
  }
  const clips: AudioClip[] = [];
  g.parts.forEach((q, i) => {
    const k = g.takes.find((x) => x.id === q.take);
    if (!k) return;
    const last = i === g.parts.length - 1, first = i === 0, has = [k.atFrame, k.atFrame + frames.get(k.asset)!];
    const from = first ? q.startFrame : q.startFrame - CROSSFADE, to = last ? end : g.parts[i + 1].startFrame + CROSSFADE;
    const start = Math.max(from, has[0], g.startFrame), stop = Math.min(to, has[1], end);
    if (stop <= start) return;
    const half = Math.floor((stop - start) / 2);
    clips.push({
      id: newId('c'), type: 'audio', asset: k.asset, startFrame: start, sourceStartFrame: start - k.atFrame, lengthFrames: stop - start, gainDb: g.gainDb,
      fadeInFrames: Math.min(half, first ? g.fadeInFrames : start === from ? CROSSFADE * 2 : CROSSFADE), fadeOutFrames: Math.min(half, last ? g.fadeOutFrames : stop === to ? CROSSFADE * 2 : CROSSFADE), group: g.id,
    });
  });
  return { ...t, takeGroups: [...t.takeGroups, g], clips: [...t.clips, ...clips] };
}
const freshIds = (g: TakeGroup): TakeGroup => ({ ...g, id: newId('c') });
const slide = (g: TakeGroup, by: number): TakeGroup => ({ ...g, startFrame: g.startFrame + by, takes: g.takes.map((k) => ({ ...k, atFrame: k.atFrame + by })), parts: g.parts.map((q) => ({ ...q, startFrame: q.startFrame + by })) });

function edit(p: Project, id: string, f: (g: TakeGroup) => TakeGroup[]): Project {
  const found = findRegion(p, id);
  if (!found) return p;
  return mapTrack(p, found.track.id, (t) => f(found.region.group).reduce((x, g) => write(p, x, g), erase(t, id)));
}

export const moveRegion = (p: Project, id: string, startFrame: number): Project => edit(p, id, (g) => [slide(g, Math.max(0, Math.round(startFrame)) - g.startFrame)]);
/** Moves a region to another track as well as in time. */
export function moveRegionTo(p: Project, id: string, trackId: string, startFrame: number): Project {
  const found = findRegion(p, id);
  if (!found || found.track.id === trackId || !p.tracks.some((t) => t.id === trackId && t.type === 'audio')) return moveRegion(p, id, startFrame);
  const g = slide(found.region.group, Math.max(0, Math.round(startFrame)) - found.region.start);
  return mapTrack(mapTrack(p, found.track.id, (t) => erase(t, id)), trackId, (t) => write(p, t, g));
}
/** Drags the edges in or out, but never past the recorded sound. */
export function trimRegion(p: Project, id: string, start: number, end: number): Project {
  const frames = new Map(p.assets.map((a) => [a.id, a.frames]));
  return edit(p, id, (g) => {
    const low = Math.max(0, Math.min(...g.takes.map((k) => k.atFrame))), high = Math.max(...g.takes.map((k) => k.atFrame + frames.get(k.asset)!));
    const from = Math.round(Math.max(low, Math.min(start, end - 480))), to = Math.round(Math.min(high, Math.max(end, from + 480)));
    return [{ ...g, startFrame: from, lengthFrames: to - from, parts: g.parts.map((q, i) => (i === 0 ? { ...q, startFrame: Math.min(q.startFrame, from) } : q)) }];
  });
}
export function splitRegion(p: Project, id: string, at: number): { project: Project; right: string } | null {
  const r = findRegion(p, id)?.region, cut = Math.round(at);
  if (!r || cut <= r.start + 480 || cut >= r.end - 480) return null;
  const right = newId('c');
  const project = edit(p, id, (g) => {
    const running = [...g.parts].reverse().find((q) => q.startFrame <= cut)!;
    const kept = (parts: Part[]) => (g.takes.length > 1 ? g.takes : g.takes.filter((k) => parts.some((q) => q.take === k.id)));
    const after = [{ startFrame: cut, take: running.take }, ...g.parts.filter((q) => q.startFrame > cut)];
    return [
      { ...g, lengthFrames: cut - g.startFrame, fadeOutFrames: 0, parts: g.parts.filter((q) => q.startFrame < cut) },
      { ...g, id: right, startFrame: cut, lengthFrames: g.startFrame + g.lengthFrames - cut, fadeInFrames: 0, takes: kept(after), parts: after },
    ];
  });
  return { project, right };
}
export const deleteRegion = (p: Project, id: string): Project => edit(p, id, () => []);
/** Puts a copied clip on a track. Where another clip already lies, it goes right behind that one. */
export function pasteRegion(p: Project, copied: TakeGroup, trackId: string, at: number): { project: Project; id: string; end: number } | null {
  const track = p.tracks.find((t) => t.id === trackId && t.type === 'audio');
  if (!track || !copied.takes.every((k) => p.assets.some((a) => a.id === k.asset))) return null;
  let start = Math.max(0, Math.round(at));
  for (const r of regions(p, track)) if (start >= r.start && start < r.end - 480) start = r.end;
  const g = { ...freshIds(copied), startFrame: copied.startFrame }, placed = slide(g, start - g.startFrame);
  return { project: mapTrack(p, trackId, (t) => write(p, t, placed)), id: placed.id, end: start + placed.lengthFrames };
}
/** A copy straight after the original. */
export function copyRegion(p: Project, id: string, at?: number): { project: Project; copy: string } | null {
  const r = findRegion(p, id)?.region;
  if (!r) return null;
  const copy = newId('c');
  return { project: edit(p, id, (g) => [g, { ...slide(g, Math.round(at ?? r.end) - g.startFrame), id: copy }]), copy };
}
export const setRegion = (p: Project, id: string, change: Partial<Pick<TakeGroup, 'gainDb' | 'fadeInFrames' | 'fadeOutFrames'>>): Project => edit(p, id, (g) => {
  const n = { ...g, ...change }, fadeInFrames = Math.min(n.fadeInFrames, n.lengthFrames);
  return [{ ...n, fadeInFrames, fadeOutFrames: Math.min(n.fadeOutFrames, n.lengthFrames - fadeInFrames) }];
});

// ---- Changing the sound of a clip. The engine makes a new file from the first
// recording; here it is only worked out what to make and where it goes. ----

export interface Treatment { semitones: number; speed: number; reverse: boolean; denoise: number }
export const UNTREATED: Treatment = { semitones: 0, speed: 1, reverse: false, denoise: 0 };
const PADDING = SAMPLE_RATE; // sound kept on both sides, so the edges can still be pulled out afterwards
const originOf = (a: Asset): Origin => a.origin ?? { asset: a.id, from: 0, length: a.frames, ...UNTREATED };
/** The change a clip has now. With several takes: that of the first one heard. */
export function treatmentOf(p: Project, id: string): Treatment {
  const g = findRegion(p, id)?.region.group, first = g?.parts.find((q) => q.take)?.take, asset = p.assets.find((a) => a.id === (g?.takes.find((k) => k.id === first) ?? g?.takes[0])?.asset);
  if (!asset) return UNTREATED;
  const { semitones, speed, reverse, denoise } = originOf(asset);
  return { semitones, speed, reverse, denoise };
}
export interface Render { asset: Asset; source: Asset; voice: boolean }
/**
 * The song with a clip changed to `want`, and the sounds that must be made
 * before it can be heard. The clip keeps its start; its length follows the
 * speed. Every take in it changes alike, so they stay lined up.
 */
export function treatRegion(p: Project, id: string, want: Treatment, fileFor: (id: string) => string): { project: Project; renders: Render[] } | null {
  const found = findRegion(p, id);
  if (!found) return null;
  const { region: r, track } = found, now = treatmentOf(p, id), faster = want.speed / now.speed, flip = want.reverse !== now.reverse, S = r.start, E = r.end;
  const move = (t: number) => S + ((flip ? S + E - t : t) - S) / faster;
  const assets = [...p.assets], renders: Render[] = [], takes: Take[] = [], limit = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
  for (const k of r.group.takes) {
    const a = p.assets.find((x) => x.id === k.asset)!, o = originOf(a), source = assets.find((x) => x.id === o.asset)!;
    const next = { semitones: limit(o.semitones + want.semitones - now.semitones, -24, 24), speed: limit(o.speed * faster, 0.25, 4), reverse: o.reverse !== flip, denoise: want.denoise };
    if (Math.abs(next.speed - 1) < 1e-4) next.speed = 1;
    // Where a moment of the first recording lies in the song, before and after.
    const was = (z: number) => k.atFrame + (o.reverse ? o.from + o.length - z : z - o.from) / o.speed, at = (t: number) => (o.reverse ? o.from + o.length - (t - k.atFrame) * o.speed : (t - k.atFrame) * o.speed + o.from);
    const plain = !next.semitones && next.speed === 1 && !next.reverse && !next.denoise;
    const seen = [at(Math.max(S, k.atFrame)), at(Math.min(E, k.atFrame + a.frames))].sort((x, y) => x - y);
    const from = plain ? 0 : Math.round(limit(seen[0] - PADDING, 0, source.frames)), to = plain ? source.frames : Math.round(limit(seen[1] + PADDING, 0, source.frames));
    if (!plain && to - from < 480) { takes.push(k); continue; }
    const origin: Origin = { asset: source.id, from, length: to - from, ...next };
    let made = plain ? source : assets.find((x) => x.origin && JSON.stringify({ ...x.origin }) === JSON.stringify(origin));
    if (!made) {
      const name = newId('a');
      made = { id: name, file: fileFor(name), kind: source.kind, name: source.name, channels: source.channels, frames: Math.max(1, Math.round((to - from) / next.speed)), sampleRate: SAMPLE_RATE, ...(source.bpm ? { bpm: source.bpm } : {}), origin };
      assets.push(made);
      renders.push({ asset: made, source, voice: track.role === 'voice' });
    }
    takes.push({ ...k, asset: made.id, atFrame: Math.round(move(was(next.reverse ? to : from))) });
  }
  const g = r.group, long = Math.max(480, Math.round((E - S) / faster)), fades = [g.fadeInFrames, g.fadeOutFrames].map((f) => Math.round(f / faster));
  if (flip) fades.reverse();
  const parts = flip ? g.parts.map((q, i) => ({ startFrame: Math.round(move(g.parts[i + 1]?.startFrame ?? E)), take: q.take })).reverse() : g.parts.map((q) => ({ ...q, startFrame: Math.round(move(q.startFrame)) }));
  return { project: edit({ ...p, assets }, id, (x) => [{ ...x, lengthFrames: long, fadeInFrames: fades[0], fadeOutFrames: fades[1], takes, parts }]), renders };
}
/** Made sounds that no clip uses. They can be made again at any time. */
export function unusedSounds(p: Project, others: Project[] = []): Asset[] {
  const used = new Set([p, ...others].flatMap((x) => x.tracks.flatMap((t) => [...t.clips.map((c) => (c.type === 'audio' ? c.asset : '')), ...t.takeGroups.flatMap((g) => g.takes.map((k) => k.asset))])));
  return p.assets.filter((a) => a.origin && !used.has(a.id));
}
/** Moves a clip by a few samples. At the start of the song there is nothing before it, so its sound slides under its edge. */
export const nudgeRegion = (p: Project, id: string, frames: number): Project => edit(p, id, (g) => {
  const n = slide(g, Math.round(frames)), over = Math.min(0, n.startFrame);
  return [{ ...n, startFrame: n.startFrame - over, lengthFrames: Math.max(480, n.lengthFrames + over) }];
});

// ---- Takes ----

function choose(g: TakeGroup, from: number, to: number, take: string): TakeGroup {
  const before = g.parts.filter((q) => q.startFrame < from), running = [...g.parts].reverse().find((q) => q.startFrame <= to);
  const after = g.parts.filter((q) => q.startFrame > to), end = g.startFrame + g.lengthFrames;
  return { ...g, parts: [...before, { startFrame: from, take }, ...(to < end ? [{ startFrame: to, take: running?.take ?? '' }] : []), ...after] };
}
/** Uses one take between two places in the song. Without places: everywhere. */
export const pickTake = (p: Project, id: string, take: string, from?: number, to?: number): Project =>
  edit(p, id, (g) => [choose(g, Math.round(from ?? g.startFrame), Math.round(to ?? g.startFrame + g.lengthFrames), take)]);
export const takeAt = (g: TakeGroup, frame: number): string => [...g.parts].reverse().find((q) => q.startFrame <= frame)?.take ?? '';
/** Removes one take from the group. Its sound file stays in the project's folder. */
export const deleteTake = (p: Project, id: string, take: string): Project => edit(p, id, (g) => {
  const takes = g.takes.filter((k) => k.id !== take), next = takes[takes.length - 1]?.id ?? '';
  return takes.length ? [{ ...g, takes, parts: g.parts.map((q) => (q.take === take ? { ...q, take: next } : q)) }] : [];
});
/** Keeps only the takes that are heard. */
export const keepChosen = (p: Project, id: string): Project => edit(p, id, (g) => {
  const heard = tidy(g).parts.map((q) => q.take), takes = g.takes.filter((k) => heard.includes(k.id));
  return takes.length ? [{ ...g, takes }] : [];
});

// ---- Song ----

/** Sound stays where it is. The loop keeps its bars, so it moves with the tempo. */
export function setTempo(p: Project, bpm: number): Project {
  const next = { ...p, tempoMap: [{ tick: 0, bpm: Math.round(Math.max(40, Math.min(240, bpm)) * 10) / 10 }] }, by = tempoOf(p) / tempoOf(next), loop = p.settings.loop ? loopOf(p) : null;
  return loop ? setLoop(next, { ...loop, start: loop.start * by, end: loop.end * by }) : next;
}
export interface Loop { on: boolean; start: number; end: number }
/** The part that repeats. Until the user picks one, it lies over the first four bars, switched off. */
export function loopOf(p: Project): Loop {
  const l = p.settings.loop as Partial<Loop> | undefined;
  if (l && Number.isFinite(l.start) && Number.isFinite(l.end) && l.start! >= 0 && l.end! > l.start!) return { on: l.on === true, start: Math.round(l.start!), end: Math.round(l.end!) };
  return { on: false, start: 0, end: Math.round(framesPerBar(p) * 4) };
}
export function setLoop(p: Project, l: Loop): Project {
  const start = Math.max(0, Math.round(l.start));
  return { ...p, settings: { ...p.settings, loop: { on: l.on, start, end: Math.max(start + Math.round(framesPerBeat(p)), Math.round(l.end)) } } };
}
/** Moves the first sound of an import to the start of the song, on beat one. Nothing is cut from the file. */
export function skipSilence(p: Project, regionId: string, frames: number): Project {
  const r = findRegion(p, regionId)?.region;
  return r && frames > 0 && frames < r.end - r.start - 480 ? moveRegion(trimRegion(p, regionId, r.start + frames, r.end), regionId, r.start) : p;
}
/** A tempo written in a file name, as in "Afro 102bpm.mp3". */
export function tempoInName(name: string): number | null {
  const m = /(?:^|[^\d.])(\d{2,3}(?:\.\d+)?)[\s_-]*bpm/i.exec(name) ?? /bpm[\s_-]*(\d{2,3}(?:\.\d+)?)(?!\d)/i.exec(name), n = m ? Number(m[1]) : 0;
  return n >= 40 && n <= 240 ? n : null;
}
export const setBeatsPerBar = (p: Project, numerator: number, denominator = 4): Project => ({ ...p, timeSignatures: [{ tick: 0, numerator, denominator }] });
export const framesPerBeat = (p: Project) => (p.sampleRate * 60) / tempoOf(p);
export const framesPerBar = (p: Project) => framesPerBeat(p) * beatsPerBar(p);
export const snapFrame = (p: Project, frame: number, stepsPerBeat = 1): number => { const s = framesPerBeat(p) / stepsPerBeat; return Math.max(0, Math.round(Math.round(frame / s) * s)); };

/** How many lines the ruler and the snap have for each beat, so that they are never too close to use. */
export const gridSteps = (p: Project, scale: number): number => { const w = framesPerBeat(p) * scale; return w > 160 ? 4 : w > 90 ? 2 : 1; };

export function setVocalEffect(p: Project, index: number, enabled: boolean): Project {
  const at = vocalIndex(p);
  return at < 0 ? p : changeEffect(p, p.tracks[at].id, index, { enabled });
}
export const vocalIndex = (p: Project) => p.tracks.findIndex((t) => t.role === 'voice' && t.type === 'audio');

export function songLength(p: Project): number {
  return Math.max(0, ...p.tracks.flatMap((t) => t.clips.map((c) => (c.type === 'audio' ? c.startFrame + c.lengthFrames : 0))));
}

/** The song with only some of its tracks heard, for stems and acapellas. */
export function onlyTracks(p: Project, keep: (t: Track) => boolean): Project {
  return { ...p, tracks: p.tracks.map((t) => ({ ...t, mute: t.mute || !keep(t), solo: false })) };
}

// ---- Moving a song over from another app ----

const BEAT_WORDS = /beat|instrumental|\binst\b|drum|kick|snare|hat|808|bass|perc|guitar|piano|keys|synth|pad|strings|melody|loop|sample|music/i, VOICE_WORDS = /vocal|voice|vox|lead|hook|verse|chorus|ad.?lib|harmon|backing|\bbv|double|sing|rap|mic/i;
/** What a file name says about the sound in it, if anything. */
export const roleInName = (name: string): Track['role'] | null => (VOICE_WORDS.test(name) ? 'voice' : BEAT_WORDS.test(name) ? 'beat' : null);
/**
 * Track names out of file names. What stands in front of all of them is the
 * song and not the track, and long numbers and endings mean nothing to a singer.
 */
export function stemNames(files: string[]): string[] {
  const bare = files.map((f) => f.replace(/\.[^.]+$/, '').replace(/_+/g, ' ').replace(/\s*\(\d+\)$/, '').replace(/[\s.-]*\d{9,}$/, '').trim());
  let same = bare.length > 1 ? bare[0].length : 0;
  for (const b of bare) { let i = 0; while (i < same && i < b.length && b[i].toLowerCase() === bare[0][i].toLowerCase()) i++; same = i; }
  // Only whole words are left out in front, and a number belongs to the word before it.
  while (same > 0 && !/[\s-]/.test(bare[0][same - 1])) same--;
  if (bare.some((b) => /^\d*$/.test(b.slice(same).replace(/^[\s-]+/, '')))) same = Math.max(0, bare[0].slice(0, same).trimEnd().search(/[^\s-]+[\s-]*$/));
  const used = new Map<string, number>();
  return bare.map((b, i) => {
    const name = b.slice(same).replace(/^[\s-]+|[\s-]+$/g, '').slice(0, 40) || b || `Track ${i + 1}`, n = (used.get(name.toLowerCase()) ?? 0) + 1;
    used.set(name.toLowerCase(), n);
    return n > 1 ? `${name} ${n}` : name;
  });
}
/** Tracks that belong together: all of them begin at the start of the song and none is moved. */
export function addStems(p: Project, stems: { asset: Asset; name: string; role: Track['role'] }[]): Project {
  return stems.reduce((q, x) => {
    const next = addImport(q, x.asset, x.role), t = next.tracks[next.tracks.length - 1];
    return { ...next, tracks: next.tracks.map((k) => (k === t ? { ...k, name: x.name, effects: x.role === 'voice' ? vocalEffects() : k.effects } : k)) };
  }, p);
}
