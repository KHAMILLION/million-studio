// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import type { Asset, AudioClip, Origin, Part, Project, Take, TakeGroup, Track } from './format.ts';
import { ownEffects } from './lanes.ts';
import type { FadeShape } from './format.ts';
import { beatsPerBar, newId, newTrack, SAMPLE_RATE, tempoOf } from './format.ts';

// Editing steps, kept apart from the screen so they can be tested alone.
// Each returns a new project and leaves the old one untouched, which is what
// makes undo cheap: the studio simply keeps the earlier versions.

export const VOCAL_TRACK = 'Vocal';
const CROSSFADE = 240; // 5 ms on each side where one take hands over to another
const SAME_PART = SAMPLE_RATE / 4; // takes that overlap by this much belong together

// ---- Tracks ----

const mapTrack = (p: Project, id: string, f: (t: Track) => Track): Project => ({ ...p, tracks: p.tracks.map((t) => (t.id === id ? f(t) : t)) });
export const setTrack = (p: Project, id: string, change: Partial<Pick<Track, 'name' | 'gainDb' | 'pan' | 'mute' | 'solo' | 'safe' | 'role' | 'color' | 'input'>>): Project => mapTrack(p, id, (t) => { const n = { ...t, ...change }; if (!n.color) delete n.color; if (!n.input) delete n.input; return n; });
export const setTrackGain = (p: Project, id: string, gainDb: number): Project => setTrack(p, id, { gainDb });
export const removeTrack = (p: Project, id: string): Project => ({ ...p, tracks: p.tracks.filter((t) => t.id !== id) });
export const addTrack = (p: Project, t: Track): Project => ({ ...p, tracks: [...p.tracks, t] });
export function voiceTrack(p: Project): Track {
  const names = new Set(p.tracks.map((t) => t.name));
  let name = VOCAL_TRACK;
  for (let n = 2; names.has(name); n++) name = `${VOCAL_TRACK} ${n}`;
  return newTrack(name, 'audio', 'voice');
}
export function moveTrack(p: Project, from: number, to: number): Project {
  const tracks = [...p.tracks], [t] = tracks.splice(from, 1);
  tracks.splice(Math.max(0, Math.min(tracks.length, to)), 0, t);
  return { ...p, tracks };
}
export function copyTrack(p: Project, id: string): Project {
  const at = p.tracks.findIndex((t) => t.id === id), t = p.tracks[at];
  if (!t) return p;
  const copy: Track = { ...t, ...ownEffects(t), id: newId('t'), name: `${t.name} copy`, clips: t.clips.filter((c) => c.type !== 'audio').map((c) => ({ ...c, id: newId('c') })), takeGroups: [] };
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
  return placeTake(q, track, { id: newId('k'), name: asset.name, asset: asset.id, atFrame: startFrame - skip }, startFrame, startFrame + asset.frames - skip);
}
/**
 * One recording that went round and round over a part of the song. Every round
 * becomes a take, and the last whole one is heard. They all use the same file.
 */
export function addRounds(p: Project, asset: Asset, part: { start: number; length: number }, delayMs: number, first: number, trackId?: string): Project {
  const track = p.tracks.find((t) => t.id === trackId) ?? p.tracks.find((t) => t.role === 'voice' && t.type === 'audio') ?? voiceTrack(p);
  let q: Project = { ...p, assets: [...p.assets, { ...asset, name: `Take ${first}` }], tracks: p.tracks.includes(track) ? p.tracks : [...p.tracks, track] };
  const skip = Math.min(Math.max(0, Math.round((delayMs * p.sampleRate) / 1000)), asset.frames), sung = asset.frames - skip, all = [];
  for (let i = 0; i * part.length < sung; i++) { const long = Math.min(part.length, sung - i * part.length); if (i === 0 || long >= SAMPLE_RATE / 2) all.push({ i, long }); }
  // A round that was cut short is kept, but it is not the one that is heard.
  const last = all[all.length - 1];
  if (all.length > 1 && last.long < part.length * 0.9) all.splice(-1, 1), all.splice(-1, 0, last);
  for (const { i, long } of all) q = placeTake(q, q.tracks.find((t) => t.id === track.id)!, { id: newId('k'), name: `Take ${first + i}`, asset: asset.id, atFrame: part.start - skip - i * part.length }, part.start, part.start + long);
  return q;
}
function placeTake(q: Project, track: Track, take: Take, startFrame: number, end: number): Project {
  const asset = q.assets.find((a) => a.id === take.asset)!, skip = startFrame - take.atFrame;
  const old = regions(q, track).filter((r) => Math.min(end, r.end) - Math.max(startFrame, r.start) >= Math.min(SAME_PART, r.end - r.start));
  if (!old.length) { const fresh = { ...single(newId('c'), asset, startFrame, skip, end - startFrame), takes: [take], parts: [{ startFrame, take: take.id }] }; return cutUnder(mapTrack(q, track.id, (t) => write(q, t, fresh)), [fresh.id]); }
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
  const joined: TakeGroup = { ...old[0].group, id: old[0].group.id, startFrame: from, lengthFrames: to - from, fadeOutFrames: old[old.length - 1].group.fadeOutFrames, fadeOutShape: old[old.length - 1].group.fadeOutShape, takes: [...takes, take], parts };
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
      group: { id: c.id, startFrame: c.startFrame, lengthFrames: c.lengthFrames, gainDb: c.gainDb, fadeInFrames: c.fadeInFrames, fadeOutFrames: c.fadeOutFrames, ...shapes(c.fadeInShape, c.fadeOutShape), takes: [take], parts: [{ startFrame: c.startFrame, take: take.id }] },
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
/** One sound as a clip on a track, from `skip` of its file on. */
export function laySound(p: Project, trackId: string, asset: Asset, at: number, skip: number, long: number): { project: Project; id: string } {
  const g = single(newId('c'), asset, at, skip, long);
  return { project: cutUnder(mapTrack(p, trackId, (t) => write(p, t, g)), [g.id]), id: g.id };
}
export const soundOf = (name: string): Track => newTrack(name, 'audio', 'other');
/** The piece of a first recording that a clip plays where it begins, whatever was done to it since. */
export function pieceOf(p: Project, id: string, most: number): { asset: Asset; from: number; length: number; semitones: number } | null {
  const r = findRegion(p, id)?.region, clip = r?.clips.find((c) => c.type === 'audio'), a = clip && p.assets.find((x) => x.id === clip.asset);
  if (!r || !clip || !a) return null;
  const o = originOf(a), base = p.assets.find((x) => x.id === o.asset), long = Math.min(most, clip.lengthFrames);
  if (!base) return null;
  const from = Math.round(o.reverse ? o.from + o.length - (clip.sourceStartFrame + long) * o.speed : o.from + clip.sourceStartFrame * o.speed);
  return { asset: base, from: Math.max(0, from), length: Math.min(base.frames - Math.max(0, from), Math.round(long * o.speed)), semitones: o.semitones };
}
const erase = (t: Track, id: string): Track => ({ ...t, takeGroups: t.takeGroups.filter((g) => g.id !== id), clips: t.clips.filter((c) => c.id !== id && !(c.type === 'audio' && c.group === id)) });

const shapes = (fadeInShape?: FadeShape, fadeOutShape?: FadeShape) => ({ ...(fadeInShape && fadeInShape !== 'straight' ? { fadeInShape } : {}), ...(fadeOutShape && fadeOutShape !== 'straight' ? { fadeOutShape } : {}) });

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
  const { fadeInShape, fadeOutShape, ...rest } = g;
  return { ...rest, ...shapes(fadeInShape, fadeOutShape), parts };
}

/** Writes a group into a track as the clips that are heard. */
function write(p: Project, t: Track, group: TakeGroup): Track {
  const g = tidy(group), end = g.startFrame + g.lengthFrames, frames = new Map(p.assets.map((a) => [a.id, a.frames]));
  if (g.lengthFrames <= 0 || !g.takes.length) return t;
  if (g.takes.length === 1 && g.parts.length === 1 && g.parts[0].take) {
    // A clip may go on in silence behind its sound, but there has to be some sound in it.
    const k = g.takes[0], start = Math.max(g.startFrame, k.atFrame), stop = end;
    if (Math.min(stop, k.atFrame + frames.get(k.asset)!) <= start) return t;
    return { ...t, clips: [...t.clips, { id: g.id, type: 'audio', asset: k.asset, startFrame: start, sourceStartFrame: start - k.atFrame, lengthFrames: stop - start, gainDb: g.gainDb, fadeInFrames: g.fadeInFrames, fadeOutFrames: g.fadeOutFrames, ...shapes(g.fadeInShape, g.fadeOutShape) }] };
  }
  const clips: AudioClip[] = [];
  g.parts.forEach((q, i) => {
    const k = g.takes.find((x) => x.id === q.take);
    if (!k) return;
    const last = i === g.parts.length - 1, first = i === 0, has = [k.atFrame, k.atFrame + frames.get(k.asset)!];
    const from = first ? q.startFrame : q.startFrame - CROSSFADE, to = last ? end : g.parts[i + 1].startFrame + CROSSFADE;
    const start = Math.max(from, has[0], g.startFrame), stop = last && start < has[1] ? end : Math.min(to, has[1], end);
    if (stop <= start) return;
    const half = Math.floor((stop - start) / 2);
    clips.push({
      id: newId('c'), type: 'audio', asset: k.asset, startFrame: start, sourceStartFrame: start - k.atFrame, lengthFrames: stop - start, gainDb: g.gainDb,
      fadeInFrames: Math.min(half, first ? g.fadeInFrames : start === from ? CROSSFADE * 2 : CROSSFADE), fadeOutFrames: Math.min(half, last ? g.fadeOutFrames : stop === to ? CROSSFADE * 2 : CROSSFADE), ...shapes(first ? g.fadeInShape : undefined, last ? g.fadeOutShape : undefined), group: g.id,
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

/** Another inside for a clip, in the same place. */
export const putGroup = (p: Project, id: string, g: TakeGroup): Project => edit(p, id, () => [g]);

const EDGE = 240; // 5 ms, so a cut never clicks
/** What of a clip lies between two places, with a soft edge where it was cut. Nothing when that is too short to be heard. */
function piece(g: TakeGroup, from: number, to: number, id = g.id): TakeGroup[] {
  const end = g.startFrame + g.lengthFrames, start = Math.max(g.startFrame, Math.round(from)), stop = Math.min(end, Math.round(to)), long = stop - start;
  if (long < EDGE * 4) return [];
  if (start === g.startFrame && stop === end) return [g];
  const fadeOutFrames = stop < end ? EDGE : Math.min(g.fadeOutFrames, long - EDGE), fadeInFrames = start > g.startFrame ? EDGE : Math.min(g.fadeInFrames, long - fadeOutFrames), now = g.parts.filter((q) => q.startFrame <= start).length - 1;
  return [{ ...g, id, startFrame: start, lengthFrames: long, fadeInFrames, fadeOutFrames, parts: g.parts.flatMap((q, i) => (i < now || q.startFrame >= stop ? [] : [{ ...q, startFrame: i === now ? start : q.startFrame }])) }];
}
/**
 * Clips never lie on each other. Where these ones were put, whatever is under
 * them is cut: its front goes on before them and its rest behind them. The
 * sound itself stays whole, so an edge can be pulled out again later.
 */
/** The song made of pieces of itself, in the order they are given: each goes from `from` to `to` now, and to `at` then. */
export function layPieces(p: Project, blocks: { from: number; to: number; at: number }[]): Project {
  return { ...p, tracks: p.tracks.map((t) => {
    const all = regions(p, t).map((r) => r.group), used = new Set<string>();
    const groups = blocks.flatMap((b) => all.flatMap((g) => piece(g, b.from, b.to)).map((g) => { const id = used.has(g.id) ? newId('c') : g.id; used.add(id); return slide({ ...g, id }, b.at - b.from); }));
    return groups.reduce((x, g) => write(p, x, g), { ...t, clips: t.clips.filter((c) => c.type !== 'audio'), takeGroups: [] } as Track);
  }) };
}
/** Another version of the same sound in the place of a clip. One that was not cut becomes as long as the new one. */
export function swapSound(p: Project, id: string, asset: Asset): Project {
  const f = findRegion(p, id);
  if (!f) return p;
  const old = p.assets.find((a) => a.id === f.region.clips.find((c) => c.type === 'audio')?.asset), q = { ...p, assets: [...p.assets, asset] };
  return edit(q, id, (g) => { const whole = !!old && g.lengthFrames >= old.frames - 480 && g.takes.length === 1, length = whole ? asset.frames : Math.min(g.lengthFrames, Math.max(480, g.takes[0].atFrame + asset.frames - g.startFrame)); return [{ ...g, lengthFrames: length, takes: g.takes.map((k) => (k.asset === old?.id ? { ...k, asset: asset.id } : k)) }]; });
}
/** Puts other sounds in the place of the takes of a clip. Where it lies and what is heard of it stays. */
export const setTakes = (p: Project, id: string, f: (k: Take) => Take): Project => edit(p, id, (g) => [{ ...g, takes: g.takes.map(f) }]);
export function cutUnder(p: Project, ids: string[]): Project {
  let q = p;
  for (const id of ids) {
    const f = findRegion(q, id);
    if (!f) continue;
    const { start, end } = f.region;
    for (const r of regions(q, f.track)) if (!ids.includes(r.id) && r.start < end - 2 && r.end > start + 2) q = edit(q, r.id, (g) => { const left = piece(g, g.startFrame, start), right = piece(g, end, r.end, left.length ? newId('c') : g.id); return [...left, ...right]; });
  }
  return q;
}
const shiftRegion = (p: Project, id: string, startFrame: number): Project => edit(p, id, (g) => [slide(g, Math.max(0, Math.round(startFrame)) - g.startFrame)]);
export const moveRegion = (p: Project, id: string, startFrame: number): Project => cutUnder(shiftRegion(p, id, startFrame), [id]);
/** Moves a region to another track as well as in time. */
export const moveRegionTo = (p: Project, id: string, trackId: string, startFrame: number): Project => cutUnder(shiftRegionTo(p, id, trackId, startFrame), [id]);
function shiftRegionTo(p: Project, id: string, trackId: string, startFrame: number): Project {
  const found = findRegion(p, id);
  if (!found || found.track.id === trackId || !p.tracks.some((t) => t.id === trackId && t.type === 'audio')) return shiftRegion(p, id, startFrame);
  const g = slide(found.region.group, Math.max(0, Math.round(startFrame)) - found.region.start);
  return mapTrack(mapTrack(p, found.track.id, (t) => erase(t, id)), trackId, (t) => write(p, t, g));
}
/** Several clips together. They keep their distance to each other, in time and in tracks. */
export function moveRegions(p: Project, ids: string[], by: number, rows = 0): Project {
  const list = p.tracks.filter((t) => t.type === 'audio'), found = ids.map((id) => findRegion(p, id)).filter((f) => !!f), at = found.map((f) => list.indexOf(f.track));
  if (!found.length) return p;
  const left = Math.max(by, -Math.min(...found.map((f) => f.region.start))), down = Math.max(-Math.min(...at), Math.min(list.length - 1 - Math.max(...at), rows));
  return cutUnder(found.reduce((q, f, i) => shiftRegionTo(q, f.region.id, list[at[i] + down].id, f.region.start + left), p), ids);
}
/** Drags the edges in or out: at the front never past the recorded sound, at the end as far as one likes. What lies behind the sound is silence. */
export function trimRegion(p: Project, id: string, start: number, end: number): Project {
  const frames = new Map(p.assets.map((a) => [a.id, a.frames]));
  return cutUnder(edit(p, id, (g) => {
    const low = Math.max(0, Math.min(...g.takes.map((k) => k.atFrame))), last = Math.max(...g.takes.map((k) => k.atFrame + frames.get(k.asset)!));
    const from = Math.round(Math.max(low, Math.min(start, end - 480, last - 480))), to = Math.round(Math.max(end, from + 480));
    return [{ ...g, startFrame: from, lengthFrames: to - from, parts: g.parts.map((q, i) => (i === 0 ? { ...q, startFrame: Math.min(q.startFrame, from) } : q)) }];
  }), [id]);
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
/** Puts a copied clip on a track, exactly there and on top of what lies there. `behind`: right behind whatever is in the way. */
export function pasteRegion(p: Project, copied: TakeGroup, trackId: string, at: number, behind = false): { project: Project; id: string; end: number } | null {
  const track = p.tracks.find((t) => t.id === trackId && t.type === 'audio');
  if (!track || !copied.takes.every((k) => p.assets.some((a) => a.id === k.asset))) return null;
  let start = Math.max(0, Math.round(at));
  if (behind) for (const r of regions(p, track)) if (start >= r.start && start < r.end - 480) start = r.end;
  const g = { ...freshIds(copied), startFrame: copied.startFrame }, placed = slide(g, start - g.startFrame);
  return { project: cutUnder(mapTrack(p, trackId, (t) => write(p, t, placed)), [placed.id]), id: placed.id, end: start + placed.lengthFrames };
}
/** One or more clips that wait to be pasted: how far each is from the first one, in time and in tracks. */
export interface Copied { ids: string[]; long: number; items: { row: number; at: number; group: TakeGroup }[] }
export function copyRegions(p: Project, ids: string[]): Copied | null {
  const found = ids.map((id) => findRegion(p, id)).filter((f) => !!f), list = p.tracks;
  if (!found.length) return null;
  const start = Math.min(...found.map((f) => f.region.start)), row = Math.min(...found.map((f) => list.indexOf(f.track)));
  return { ids, long: Math.max(...found.map((f) => f.region.end)) - start, items: found.map((f) => ({ row: list.indexOf(f.track) - row, at: f.region.start - start, group: f.region.group })) };
}
/** Puts them where the line is, from the chosen track downwards. What would fall under the last track stays on it. */
export function pasteRegions(p: Project, c: Copied, trackId: string, at: number): { project: Project; ids: string[]; end: number } | null {
  const list = p.tracks.filter((t) => t.type === 'audio'), row = list.findIndex((t) => t.id === trackId), ids: string[] = [];
  if (row < 0) return null;
  let q = p;
  for (const x of c.items) { const r = pasteRegion(q, x.group, list[Math.min(list.length - 1, row + x.row)].id, at + x.at); if (r) { q = r.project; ids.push(r.id); } }
  return ids.length ? { project: q, ids, end: Math.round(at) + c.long } : null;
}
/** The same clips once more, right behind the last of them. */
export function duplicateRegions(p: Project, ids: string[]): { project: Project; ids: string[]; end: number } | null {
  const c = copyRegions(p, ids), found = ids.map((id) => findRegion(p, id)).filter((f) => !!f), first = [...found].sort((a, b) => p.tracks.indexOf(a.track) - p.tracks.indexOf(b.track))[0];
  if (!c || !first) return null;
  const row = p.tracks.indexOf(first.track);
  let at = Math.min(...found.map((f) => f.region.start)) + c.long;
  // Where something lies already, they go behind it.
  for (let more = true; more;) {
    more = false;
    for (const x of c.items) for (const r of regions(p, p.tracks[row + x.row])) if (r.start < at + x.at + x.group.lengthFrames - 2 && r.end > at + x.at + 2) { at = r.end - x.at; more = true; }
  }
  return pasteRegions(p, c, first.track.id, at);
}
export const deleteRegions = (p: Project, ids: string[]): Project => ids.reduce(deleteRegion, p);

/**
 * Clips of one track that become one. `song` holds only them, dry and from the
 * beginning, ready to be written into one file. Pieces of one recording that
 * still follow each other need no new file: then `joined` is the finished song.
 */
export interface Merge { trackId: string; start: number; end: number; ids: string[]; song: Project; mono: boolean; joined?: Project }
export function mergePlan(p: Project, ids: string[]): Merge | null {
  const found = ids.map((id) => findRegion(p, id)).filter((f) => !!f), track = found[0]?.track;
  // One clip is enough when it is put together from several takes.
  if ((found.length < 2 && (found[0]?.region.clips.length ?? 0) < 2) || !track || found.some((f) => f.track !== track)) return null;
  const list = found.map((f) => f.region).sort((a, b) => a.start - b.start), start = list[0].start, end = Math.max(...list.map((r) => r.end)), keep = new Set(list.map((r) => r.id));
  const only: Track = { ...track, gainDb: 0, pan: 0, mute: false, solo: false, effects: [], automation: [], clips: track.clips.filter((c) => c.type === 'audio' && keep.has(c.group ?? c.id)), takeGroups: track.takeGroups.filter((g) => keep.has(g.id)) };
  delete only.tune; delete only.out; delete only.sends;
  const song = { ...p, master: { gainDb: 0, effects: [], automation: [] }, tracks: [list.reduce((q, r) => mapTrack(q, only.id, (t) => write(q, erase(t, r.id), slide(r.group, -start))), { ...p, tracks: [only] } as Project).tracks[0]] };
  const used = new Set(list.flatMap((r) => r.clips.map((c) => c.asset))), first = list[0].group, one = first.takes[0];
  const follows = list.every((r, i) => r.takes === 1 && r.group.takes[0].asset === one.asset && r.group.takes[0].atFrame === one.atFrame && r.group.gainDb === first.gainDb && (i === 0 ? !r.group.fadeOutFrames : !r.group.fadeInFrames && (i === list.length - 1 || !r.group.fadeOutFrames) && Math.abs(r.start - list[i - 1].end) < 2));
  const joined = follows ? edit(deleteRegions(p, list.slice(1).map((r) => r.id)), first.id, (g) => [{ ...g, lengthFrames: end - start, fadeOutFrames: list[list.length - 1].group.fadeOutFrames, fadeOutShape: list[list.length - 1].group.fadeOutShape }]) : undefined;
  return { trackId: track.id, start, end, ids: list.map((r) => r.id), song, mono: p.assets.filter((a) => used.has(a.id)).every((a) => a.channels === 1), ...(joined ? { joined } : {}) };
}
/**
 * Clips that were cut out of the same recording become that recording again,
 * with everything that was taken away between them. The piece that comes first
 * in the recording stays where it is, and the others go back to it. Null when
 * they do not belong together.
 */
export function rejoin(p: Project, ids: string[]): { project: Project; id: string } | null {
  const found = ids.map((id) => findRegion(p, id)).filter((f) => !!f), track = found[0]?.track;
  if (found.length < 2 || !track || found.some((f) => f.track !== track)) return null;
  // Where the beginning of the recording lies in the song, for every piece.
  const sound = found[0].region.group.takes.map((k) => k.asset).find((a) => found.every((f) => f.region.group.takes.some((k) => k.asset === a)));
  if (!sound) return null;
  const list = found.map((f) => { const g = f.region.group, at = g.takes.find((k) => k.asset === sound)!.atFrame; return { g, at, from: g.startFrame - at, to: g.startFrame + g.lengthFrames - at }; }).sort((a, b) => a.from - b.from || b.to - a.to);
  const first = list[0], pieces = list.map((x) => slide(x.g, first.at - x.at)), end = first.at + Math.max(...list.map((x) => x.to)), last = list.reduce((k, x) => (x.to > k.to ? x : k));
  // Takes keep their place in the recording, also those only one of the pieces has.
  const takes: Take[] = [], names = new Map<string, string>(), parts: Part[] = [];
  let reached = first.at + first.from;
  pieces.forEach((g, i) => {
    for (const k of g.takes) { const same = takes.find((t) => t.asset === k.asset && t.atFrame === k.atFrame); if (same) names.set(k.id, same.id); else { const id = takes.some((t) => t.id === k.id) ? newId('k') : k.id; names.set(k.id, id); takes.push({ ...k, id }); } }
    const stop = g.startFrame + g.lengthFrames;
    if (i > 0 && stop <= reached) return;
    for (const [j, q] of g.parts.entries()) { const start = j === 0 ? Math.max(g.startFrame, i ? reached : g.startFrame) : q.startFrame; if (start >= (parts.at(-1)?.startFrame ?? -Infinity) && q.startFrame < stop) { if (parts.at(-1)?.startFrame === start) parts.pop(); parts.push({ startFrame: start, take: names.get(q.take) ?? '' }); } }
    reached = Math.max(reached, stop);
  });
  const whole: TakeGroup = { ...pieces[0], lengthFrames: end - pieces[0].startFrame, fadeOutFrames: last.g.fadeOutFrames, fadeOutShape: last.g.fadeOutShape, takes, parts };
  const rest = deleteRegions(p, list.slice(1).map((x) => x.g.id));
  return { project: cutUnder(edit(rest, first.g.id, () => [whole]), [first.g.id]), id: first.g.id };
}
/** Puts the one file in place of the clips it was made from. */
export function finishMerge(p: Project, m: Merge, asset: Asset): { project: Project; id: string } {
  const q = { ...deleteRegions(p, m.ids), assets: [...p.assets, asset] }, group = single(newId('c'), asset, m.start, 0, Math.min(asset.frames, m.end - m.start));
  return { project: cutUnder(mapTrack(q, m.trackId, (t) => write(q, t, group)), [group.id]), id: group.id };
}
/** The same clip once more, right behind it. When something already lies there, right behind that. */
export const duplicateRegion = (p: Project, id: string): { project: Project; id: string; end: number } | null => { const f = findRegion(p, id); return f && pasteRegion(p, f.region.group, f.track.id, f.region.end, true); };
/** Puts a clip on a track of its own, right below, with the same sound. A track that has nothing else on it stays as it is. */
export function clipToTrack(p: Project, id: string): { project: Project; track: string } | null {
  const f = findRegion(p, id);
  if (!f) return null;
  if (regions(p, f.track).length < 2) return { project: p, track: f.track.id };
  const t = f.track, own: Track = { ...t, ...ownEffects(t), id: newId('t'), name: `${t.name} part`, clips: [], takeGroups: [] };
  const rest = mapTrack(p, t.id, (x) => erase(x, id)), at = p.tracks.indexOf(t) + 1;
  return { project: { ...rest, tracks: [...rest.tracks.slice(0, at), write(p, own, f.region.group), ...rest.tracks.slice(at)] }, track: own.id };
}
/** A copy straight after the original. */
export function copyRegion(p: Project, id: string, at?: number): { project: Project; copy: string } | null {
  const r = findRegion(p, id)?.region;
  if (!r) return null;
  const copy = newId('c');
  return { project: edit(p, id, (g) => [g, { ...slide(g, Math.round(at ?? r.end) - g.startFrame), id: copy }]), copy };
}
export const setRegion = (p: Project, id: string, change: Partial<Pick<TakeGroup, 'gainDb' | 'fadeInFrames' | 'fadeOutFrames' | 'fadeInShape' | 'fadeOutShape'>>): Project => edit(p, id, (g) => {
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
  return { project: cutUnder(edit({ ...p, assets }, id, (x) => [{ ...x, lengthFrames: long, fadeInFrames: fades[0], fadeOutFrames: fades[1], ...(flip ? { fadeInShape: x.fadeOutShape, fadeOutShape: x.fadeInShape } : {}), takes, parts }]), [id]), renders };
}
/** Made sounds that no clip uses. They can be made again at any time. */
/** Sounds worked out from others, which can be made again. */
export const isMade = (a: Asset): boolean => !!(a.origin || a.aligned || a.keys || a.slices || a.warp || a.part);
export function unusedSounds(p: Project, others: Project[] = []): Asset[] {
  const used = new Set([p, ...others].flatMap((x) => [...x.tracks, ...(x.orders ?? []).flatMap((o) => o.held?.tracks ?? [])].flatMap((t) => [...t.clips.map((c) => (c.type === 'audio' ? c.asset : '')), ...t.takeGroups.flatMap((g) => g.takes.map((k) => k.asset))])));
  // What a sound was made from is kept with it, so it can always go back or be opened again. And what that was made from.
  const from = (a: Asset): string[] => [a.aligned?.asset, a.origin?.asset, a.keys?.piece?.asset, a.slices?.piece.asset, a.warp?.asset, ...(a.part?.ins.zones ?? []).map((z) => z.asset)].filter((x): x is string => !!x), by = new Map([p, ...others].flatMap((x) => x.assets.map((a) => [a.id, a] as const)));
  for (const open = [...used]; open.length;) for (const x of from(by.get(open.pop()!) ?? ({} as Asset))) if (!used.has(x)) { used.add(x); open.push(x); }
  return p.assets.filter((a) => isMade(a) && !used.has(a.id));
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

/** Sound stays where it is. The loop and the parts of the song keep their bars, so they move with the tempo. */
export function setTempo(p: Project, bpm: number): Project {
  const same = { ...p, tempoMap: [{ tick: 0, bpm: Math.round(Math.max(40, Math.min(240, bpm)) * 10) / 10 }] }, by = tempoOf(p) / tempoOf(same), next: Project = p.parts ? { ...same, parts: p.parts.map((x) => ({ ...x, startFrame: Math.round(x.startFrame * by), lengthFrames: Math.round((x.startFrame + x.lengthFrames) * by) - Math.round(x.startFrame * by) })) } : same, loop = p.settings.loop ? loopOf(p) : null;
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

// ---- Lines and snap ----
//
// Every line halves the one above it: four bars, a bar, half a bar, a beat, half
// a beat, a step. The closer the song is looked at, the more of them there are.
// What snaps lands on the finest line that can be seen. Very close up, where
// steps are far apart, it goes in ticks between the lines, which feels free.

const LEAST = 9; // points between two lines, or they are not drawn
const CLOSE = 44; // points from step to step from which on ticks can be used
export const TICKS = 24; // in a step
/** All lines from the coarsest to the finest one, in frames. */
export function gridLevels(p: Project): number[] {
  const beat = framesPerBeat(p), beats = beatsPerBar(p), bar = beat * beats;
  return [bar * 32, bar * 16, bar * 8, bar * 4, bar * 2, bar, ...(beats % 2 === 0 && beats > 2 ? [bar / 2] : []), beat, beat / 2, beat / 4];
}
/** The finest line that can be seen at this zoom, in frames. */
export const gridLine = (p: Project, scale: number): number => { const all = gridLevels(p); return [...all].reverse().find((n) => n * scale >= LEAST) ?? all[0]; };
/** What a finger snaps to. */
export const snapStep = (p: Project, scale: number): number => { const step = framesPerBeat(p) / 4; return step * scale >= CLOSE ? step / TICKS : gridLine(p, scale); };
export const snapLine = (p: Project, frame: number, scale: number): number => { const s = snapStep(p, scale); return Math.max(0, Math.round(Math.round(frame / s) * s)); };
/**
 * An end that is pulled over the other one becomes the other one, and goes on
 * there. `still` is the end that nobody holds, `to` the one under the finger.
 * `low` and `last` are where the first and the last sound of a clip lie.
 */
export function crossed(still: number, to: number, least: number, low = 0, last = Infinity): { start: number; end: number } {
  const left = still - low >= least, right = last - still >= least, gap = to - still;
  return (gap < 0 && left) || !right ? { start: Math.max(low, Math.min(to, still - least)), end: still } : { start: still, end: Math.max(to, still + least) };
}
/** Where the first and the last sound of a clip can lie, when its ends are pulled as far as they go. */
export function reachOf(p: Project, r: Region): { low: number; last: number } {
  const frames = new Map(p.assets.map((a) => [a.id, a.frames]));
  return { low: Math.max(0, Math.min(...r.group.takes.map((k) => k.atFrame))), last: Math.max(...r.group.takes.map((k) => k.atFrame + (frames.get(k.asset) ?? 0))) };
}

export const vocalIndex = (p: Project) => p.tracks.findIndex((t) => t.role === 'voice' && t.type === 'audio');

export function songLength(p: Project): number {
  return Math.max(0, ...p.tracks.flatMap((t) => t.clips.map((c) => (c.type === 'audio' ? c.startFrame + c.lengthFrames : 0))));
}
/** Where the last sound ends. What clips go on for behind it is silence that was put there on purpose. */
export function soundEnd(p: Project): number {
  const frames = new Map(p.assets.map((a) => [a.id, a.frames]));
  return Math.max(0, ...p.tracks.flatMap((t) => t.clips.map((c) => (c.type === 'audio' ? Math.min(c.startFrame + c.lengthFrames, c.startFrame - c.sourceStartFrame + (frames.get(c.asset) ?? 0)) : 0))));
}

/** The song without the silence its clips go on for behind their sound. Echoes still ring out. */
export function cutRemainder(p: Project): Project {
  const frames = new Map(p.assets.map((a) => [a.id, a.frames]));
  return { ...p, tracks: p.tracks.map((t) => ({ ...t, clips: t.clips.map((c) => {
    if (c.type !== 'audio') return c;
    const sound = (frames.get(c.asset) ?? 0) - c.sourceStartFrame, silent = c.lengthFrames - sound;
    // A fade that reaches into the sound keeps its clip as it is.
    return silent <= 0 || c.fadeOutFrames > silent ? c : { ...c, lengthFrames: sound, fadeOutFrames: 0, fadeInFrames: Math.min(c.fadeInFrames, sound) };
  }) })) };
}
/** The song with only some of its tracks heard, for stems and acapellas. */
export function onlyTracks(p: Project, keep: (t: Track) => boolean): Project {
  return { ...p, tracks: p.tracks.map((t) => ({ ...t, mute: t.mute || (t.type !== 'group' && t.type !== 'shared' && !keep(t)), solo: false })) };
}

// ---- One line sung again ----

/** The song as it is heard while a line is sung again: the old one is silent there, and heard before and after. */
export function silentPart(p: Project, trackId: string, from: number, to: number): Project {
  return mapTrack(p, trackId, (t) => ({ ...t, clips: t.clips.flatMap((c) => {
    if (c.type !== 'audio' || c.startFrame >= to || c.startFrame + c.lengthFrames <= from) return [c];
    const out: AudioClip[] = [], end = c.startFrame + c.lengthFrames;
    if (from - c.startFrame > 480) { const lengthFrames = from - c.startFrame; out.push({ ...c, id: `${c.id}<`, lengthFrames, fadeInFrames: Math.min(c.fadeInFrames, lengthFrames - 240), fadeOutFrames: 240 }); }
    if (end - to > 480) { const by = to - c.startFrame, lengthFrames = end - to; out.push({ ...c, id: `${c.id}>`, startFrame: to, sourceStartFrame: c.sourceStartFrame + by, lengthFrames, fadeInFrames: 240, fadeOutFrames: Math.min(c.fadeOutFrames, lengthFrames - 240) }); }
    return out;
  }) }));
}
/** Puts a new take only between two places. The recording began earlier and stays whole, so its edges can be pulled out later. */
export function addFix(p: Project, asset: Asset, recordedAt: number, part: { start: number; end: number }, delayMs: number, trackId: string): Project {
  const track = p.tracks.find((t) => t.id === trackId);
  if (!track) return p;
  const skip = Math.min(Math.max(0, Math.round((delayMs * p.sampleRate) / 1000)), asset.frames), q: Project = { ...p, assets: [...p.assets, asset] };
  const from = Math.max(part.start, recordedAt), end = Math.min(part.end, recordedAt + asset.frames - skip);
  if (end - from < 480) return q;
  return placeTake(q, track, { id: newId('k'), name: asset.name, asset: asset.id, atFrame: recordedAt - skip }, from, end);
}
/**
 * The lines of a song as they were sung: where the voice is loud, with its
 * pauses between them. `shape` is how loud each slice of `step` frames is, 0 to
 * 255, from the start of the clip.
 */
export function linesIn(shape: number[], step: number, pause = SAMPLE_RATE * 0.28): { from: number; to: number }[] {
  const top = [...shape].sort((a, b) => a - b)[Math.floor(shape.length * 0.95)] ?? 0, least = Math.max(4, top * 0.1), rest = Math.max(1, Math.round(pause / step)), out: { from: number; to: number }[] = [];
  let begin = -1, last = -1;
  const close = () => { if (begin >= 0 && (last + 1 - begin) * step > SAMPLE_RATE * 0.12) out.push({ from: begin * step, to: (last + 1) * step }); begin = -1; };
  shape.forEach((v, i) => { if (v >= least) { if (begin < 0) begin = i; last = i; } else if (begin >= 0 && i - last >= rest) close(); });
  close();
  // A breath of room on both sides, and never into the line beside it.
  const room = SAMPLE_RATE * 0.12;
  return out.map((x, i) => ({ from: Math.round(Math.max(i ? (out[i - 1].to + x.from) / 2 : 0, x.from - room)), to: Math.round(Math.min(out[i + 1] ? (x.to + out[i + 1].from) / 2 : shape.length * step, x.to + room)) }));
}
