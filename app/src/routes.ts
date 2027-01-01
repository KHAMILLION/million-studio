// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

// Where the sound of a track goes. A group is a track that others play into. A
// shared effect is one reverb or echo that several tracks give a part of
// themselves to. Both have effects, a volume and lines like any other track.
// They always stand behind the ordinary tracks in the list.

import { addEffect, paramsFor, unitById, freshParams, type UnitId } from './effects.ts';
import type { Project, Track } from './format.ts';
import { dbToGain, engineRoute, newId, newTrack } from './format.ts';
import { leadOf, voices } from './align.ts';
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
export const setOut = (p: Project, trackId: string, to: string): Project => mapTrack(p, trackId, ({ out: _o, outOff: _f, ...t }) => (to ? { ...t, out: to } : t));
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

/** A way is turned off and keeps its place on the map, or is turned on again. `to` '' is the way into the group or the whole song. */
export const switchWay = (p: Project, trackId: string, to: string, off: boolean): Project => mapTrack(p, trackId, ({ outOff: _f, ...t }) => (!to ? { ...t, ...(off ? { outOff: true } : {}) } : { ...t, ...(_f ? { outOff: true } : {}), sends: (t.sends ?? []).map((s) => { if (s.to !== to) return s; const { off: _o, ...x } = s; return off ? { ...x, off: true } : x; }) }));
/** A share that ignores the volume of its track: turned all the way down, its echo is still heard. */
export const setBefore = (p: Project, trackId: string, to: string, before: boolean): Project => mapTrack(p, trackId, (t) => ({ ...t, sends: (t.sends ?? []).map((s) => { if (s.to !== to) return s; const { before: _b, ...x } = s; return before ? { ...x, before: true } : x; }) }));

/** A way on the map. `to` '' is the one into the whole song or into a group. */
export interface Way { from: string; to: string }
/** What the engine is told so that only this way is heard, for every track in order. */
export function aloneWay(p: Project, from: string, to: string): { solo: boolean; out: number; sends: { to: number; gain: number; before?: boolean }[] }[] {
  const source = p.tracks.find((t) => t.id === from), shared = !!source && isShared(source);
  return p.tracks.map((t) => {
    const r = engineRoute(p, t), into = t.out === from;
    return {
      solo: t.id === (to || from) || (!!to && into), out: !to || t.id === to || into ? r.out : -2,
      sends: r.sends.map((s, k) => { const x = t.sends![k]; return { ...s, gain: (to && t.id === from && x.to === to) || (!to && shared && x.to === from) ? dbToGain(x.gainDb) : 0 }; }),
    };
  });
}

// ---- Ready set-ups ----
export interface SetUp { id: string; name: string; note: string; group: string; words?: string; make: (p: Project) => Project | string }
export const SETUP_GROUPS = ['Voices', 'Drums and bass', 'Room'] as const;
const DRUM = /drum|kick|snare|hat|perc|beat|clap|instrumental/i, KICK = /kick|drum|808 ?kick|beat/i, BASS = /bass|808|log ?drum/i, colors = ['#4DA3FF', '#FF9F43', '#B388FF', '#2ED3B7'];
const named = (p: Project, type: Track['type'], name: RegExp) => p.tracks.find((t) => t.type === type && name.test(t.name));
const withName = (p: Project, id: string, name: string): Project => mapTrack(p, id, (t) => ({ ...t, name }));
/** The group of that name, or a new one. */
function groupFor(p: Project, name: string, color: string): { project: Project; id: string } | string {
  const old = named(p, 'group', new RegExp(`^${name}`, 'i'));
  if (old) return { project: p, id: old.id };
  const r = addGroup(p, undefined, color);
  return r ? { project: withName(r.project, r.id, name), id: r.id } : `${MOST_GROUPS} groups are the most`;
}
function gather(p: Project, name: string, color: string, ids: string[]): Project | string {
  const g = groupFor(p, name, color);
  return typeof g === 'string' ? g : ids.reduce((q, id) => setOut(q, id, g.id), g.project);
}
/** One shared effect, and how much of each track goes into it. What goes there already stays as it is. */
function share(p: Project, unit: UnitId, name: string, color: string, into: [string, number][]): Project | string {
  const old = sharedOf(p).find((t) => t.effects[0]?.type === unitById(unit)!.type && (unit !== 'comp' || /press/i.test(t.name))), r = old ? { project: p, id: old.id } : addShared(p, unit, undefined, color);
  if (!r) return `${MOST_SENDS} shared effects are the most`;
  return into.reduce((q, [id, db]) => (sendOf(q.tracks.find((t) => t.id === id)!, r.id) === null ? setSend(q, id, r.id, db) : q), old ? r.project : withName(r.project, r.id, name));
}
const sung = (p: Project): Track[] => voices(p).filter((t) => t.role === 'voice'), drums = (p: Project): Track[] => soundTracks(p).filter((t) => t.type === 'audio' && t.role !== 'voice' && (t.role === 'beat' || DRUM.test(t.name)) && !BASS.test(t.name));
const NO_VOICE = 'There is no voice in this song yet', NO_BEAT = 'There is no beat in this song yet';
/** A compressor on `t` that listens to `to` and turns down while that one sounds. */
function makeRoom(p: Project, t: Track, to: Track, params: Record<string, number>): Project | string {
  const unit = unitById('comp')!, old = t.effects.find((e) => e.type === unit.type && e.key === to.id), r = old ? { project: p, id: old.id } : addEffect(p, t.id, unit);
  if (!r) return `There is no room for another effect on ${t.name}`;
  return setListen(mapTrack(r.project, t.id, (x) => ({ ...x, effects: x.effects.map((e) => (e.id === r.id ? { ...e, enabled: true, params: { ...freshParams(unit), ...params } } : e)) })), t.id, r.id, to.id);
}
export const SETUPS: SetUp[] = [
  { id: 'vocals', name: 'All voices in one group', note: 'One volume and one chain for all of them', group: 'Voices', words: 'bus vocal stack', make: (p) => { const v = sung(p); return v.length ? gather(p, 'Voices', colors[0], v.map((t) => t.id)) : NO_VOICE; } },
  { id: 'backing', name: 'Backing voices in one group', note: 'The lead stays on its own', group: 'Voices', words: 'bus doubles harmony adlib', make: (p) => { const lead = leadOf(p), v = sung(p).filter((t) => t.id !== lead?.id); return v.length ? gather(p, 'Backing', colors[2], v.map((t) => t.id)) : 'There is only one voice so far'; } },
  { id: 'apart', name: 'Voices here, music there', note: 'Two groups and two volumes for the whole song', group: 'Voices', words: 'bus stems beat', make: (p) => { const v = sung(p), m = soundTracks(p).filter((t) => t.type === 'audio' && t.role !== 'voice'); if (!v.length) return NO_VOICE; if (!m.length) return NO_BEAT; const q = gather(p, 'Voices', colors[0], v.map((t) => t.id)); return typeof q === 'string' ? q : gather(q, 'Music', colors[1], m.map((t) => t.id)); } },
  { id: 'oneroom', name: 'One reverb for all voices', note: 'They stand in the same room, the backing further back', group: 'Room', words: 'space plate shared send', make: (p) => { const lead = leadOf(p), v = sung(p); return v.length ? share(p, 'space', 'Reverb', colors[3], v.map((t) => [t.id, t.id === lead?.id ? -14 : -9])) : NO_VOICE; } },
  { id: 'oneecho', name: 'One echo for all voices', note: 'In the tempo of the song', group: 'Room', words: 'delay shared send', make: (p) => { const lead = leadOf(p), v = sung(p); return v.length ? share(p, 'echo', 'Echo', colors[2], v.map((t) => [t.id, t.id === lead?.id ? -15 : -18])) : NO_VOICE; } },
  { id: 'pressed', name: 'Hard-pressed drums under the clean ones', note: 'Fuller and louder, and the hits stay sharp', group: 'Drums and bass', words: 'parallel new york compression', make: (p) => {
    const d = drums(p); if (!d.length) return NO_BEAT;
    const q = share(p, 'comp', 'Pressed', colors[1], d.map((t) => [t.id, -9]));
    return typeof q === 'string' ? q : { ...q, tracks: q.tracks.map((t) => (isShared(t) && /^press/i.test(t.name) && !p.tracks.includes(t) ? { ...t, effects: t.effects.map((e, i) => (i ? e : { ...e, params: { ...e.params, thresholdDb: -38, ratio: 12, attackMs: 4, releaseMs: 90, makeupDb: 12, mix: 1 } })) } : t)) };
  } },
  { id: 'kickbass', name: 'Bass makes room for the kick', note: 'The bass goes down for a moment with every hit', group: 'Drums and bass', words: 'sidechain duck 808 pump', make: (p) => { const all = soundTracks(p).filter((t) => t.type === 'audio'), b = all.find((t) => BASS.test(t.name)), k = all.find((t) => t.id !== b?.id && /kick/i.test(t.name)) ?? all.find((t) => t.id !== b?.id && KICK.test(t.name)); return b && k ? makeRoom(p, b, k, { thresholdDb: -30, ratio: 6, attackMs: 2, releaseMs: 110, makeupDb: 0 }) : 'It needs a track with Kick or Drums in its name, and one with Bass or 808'; } },
  { id: 'beatvoice', name: 'Beat makes room for the voice', note: 'A little softer while somebody sings', group: 'Voices', words: 'sidechain duck instrumental', make: (p) => { const lead = leadOf(p), b = soundTracks(p).find((t) => t.type === 'audio' && t.role === 'beat') ?? drums(p)[0]; return !lead || lead.role !== 'voice' ? NO_VOICE : !b ? NO_BEAT : makeRoom(p, b, lead, { thresholdDb: -32, ratio: 1.8, attackMs: 25, releaseMs: 260, makeupDb: 0 }); } },
];
