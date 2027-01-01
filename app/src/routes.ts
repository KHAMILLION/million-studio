// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

// Where the sound of a track goes. A group is a track that others play into. A
// shared effect is one reverb or echo that several tracks give a part of
// themselves to. Both have effects, a volume and lines like any other track.
// They always stand behind the ordinary tracks in the list.

import { paramsFor, unitById, freshParams, type UnitId } from './effects.ts';
import type { Project, Track } from './format.ts';
import { newId, newTrack } from './format.ts';
import { tidyLanes } from './lanes.ts';

export const MOST_GROUPS = 8, MOST_SENDS = 4;
export const isGroup = (t: Pick<Track, 'type'>): boolean => t.type === 'group';
export const isShared = (t: Pick<Track, 'type'>): boolean => t.type === 'shared';
/** A track with sound of its own, and not one that others play into. */
export const isSound = (t: Pick<Track, 'type'>): boolean => !isGroup(t) && !isShared(t);
export const soundTracks = (p: Project): Track[] => p.tracks.filter(isSound);
export const groupsOf = (p: Project): Track[] => p.tracks.filter(isGroup);
export const sharedOf = (p: Project): Track[] => p.tracks.filter(isShared);
const mapTrack = (p: Project, id: string, f: (t: Track) => Track): Project => ({ ...p, tracks: p.tracks.map((t) => (t.id === id ? f(t) : t)) });
const freeName = (p: Project, name: string): string => { const used = new Set(p.tracks.map((t) => t.name)); let n = name; for (let i = 2; used.has(n); i++) n = `${name} ${i}`; return n; };

/** Keeps the order, and leaves out ways to tracks that are gone. */
export function settleRoutes(p: Project): Project {
  let q = p;
  const kinds = new Map(p.tracks.map((t) => [t.id, t.type]));
  const wrong = (t: Track) => (t.out !== undefined && (kinds.get(t.out) !== 'group' || !isSound(t))) || (t.sends ?? []).some((s) => kinds.get(s.to) !== 'shared' || isShared(t)) || t.effects.some((e) => e.key !== undefined && (!kinds.has(e.key) || !['audio', 'midi'].includes(kinds.get(e.key)!) || e.key === t.id));
  if (p.tracks.some(wrong)) q = { ...q, tracks: q.tracks.map((t) => {
    if (!wrong(t)) return t;
    const { out, sends, ...rest } = t, ways = isShared(t) ? [] : (sends ?? []).filter((s) => kinds.get(s.to) === 'shared');
    return { ...rest, ...(out !== undefined && kinds.get(out) === 'group' && isSound(t) ? { out } : {}), ...(ways.length ? { sends: ways } : {}), effects: t.effects.map((e) => { if (e.key === undefined || (kinds.has(e.key) && ['audio', 'midi'].includes(kinds.get(e.key)!) && e.key !== t.id)) return e; const { key: _k, ...x } = e; return x; }) };
  }) };
  const rank = (t: Track) => (isSound(t) ? 0 : isGroup(t) ? 1 : 2);
  if (q.tracks.some((t, i) => i > 0 && rank(q.tracks[i - 1]) > rank(t))) q = { ...q, tracks: [0, 1, 2].flatMap((n) => q.tracks.filter((t) => rank(t) === n)) };
  return tidyLanes(q);
}
export function addGroup(p: Project, trackId?: string, color?: string): { project: Project; id: string } | null {
  if (groupsOf(p).length >= MOST_GROUPS) return null;
  const g: Track = { ...newTrack(freeName(p, 'Group'), 'group'), ...(color ? { color } : {}) }, q = settleRoutes({ ...p, tracks: [...p.tracks, g] });
  return { project: trackId ? setOut(q, trackId, g.id) : q, id: g.id };
}
/** The whole song is ''. */
export const setOut = (p: Project, trackId: string, to: string): Project => mapTrack(p, trackId, ({ out: _o, ...t }) => (to ? { ...t, out: to } : t));
export const SHARES: { unit: UnitId; name: string; setting: string }[] = [{ unit: 'space', name: 'Reverb', setting: 'Vocal plate' }, { unit: 'echo', name: 'Echo', setting: 'Dotted eighth' }, { unit: 'pingpong', name: 'Ping pong', setting: 'Left and right' }, { unit: 'motion', name: 'Chorus', setting: 'Wide chorus' }];
/** One effect for many tracks. It gives only its own sound, because the untouched one is already in the song. */
export function addShared(p: Project, unit: UnitId, trackId?: string, color?: string): { project: Project; id: string } | null {
  if (sharedOf(p).length >= MOST_SENDS) return null;
  const x = unitById(unit)!, kind = SHARES.find((o) => o.unit === unit), setting = x.settings.find((s) => s.name === kind?.setting) ?? x.settings[0], params = { ...freshParams(x), ...paramsFor(setting, p.tempoMap[0].bpm), mix: 1 };
  const t: Track = { ...newTrack(freeName(p, kind?.name ?? x.kind), 'shared'), ...(color ? { color } : {}), effects: [{ id: newId('fx'), type: x.type, version: 1, enabled: true, params }] }, q = settleRoutes({ ...p, tracks: [...p.tracks, t] });
  return { project: trackId ? setSend(q, trackId, t.id, FIRST_SEND) : q, id: t.id };
}
export const FIRST_SEND = -12;
/** `gainDb` null takes the way away. */
export const setSend = (p: Project, trackId: string, to: string, gainDb: number | null): Project => {
  const q = mapTrack(p, trackId, ({ sends, ...t }) => { const old = sends ?? [], next = gainDb === null ? old.filter((s) => s.to !== to) : old.some((s) => s.to === to) ? old.map((s) => (s.to === to ? { ...s, gainDb } : s)) : [...old, { to, gainDb }]; return next.length ? { ...t, sends: next } : t; });
  return gainDb === null ? tidyLanes(q) : q;
};
export const sendOf = (t: Track, to: string): number | null => t.sends?.find((s) => s.to === to)?.gainDb ?? null;
/** The track a compressor or a gate listens to. '' is its own. */
export const setListen = (p: Project, trackId: string, effect: string, to: string): Project => mapTrack(p, trackId, (t) => ({ ...t, effects: t.effects.map((e) => { if (e.id !== effect) return e; const { key: _k, ...x } = e; return to ? { ...x, key: to } : x; }) }));
export const canListen = (type: string): boolean => type === 'million.compressor' || type === 'million.gate';
/** Everything that plays into a group or gives to a shared effect. */
export const feeding = (p: Project, id: string): Track[] => p.tracks.filter((t) => t.out === id || !!t.sends?.some((s) => s.to === id));
