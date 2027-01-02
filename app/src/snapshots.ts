// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

// Mix snapshots: how the mixer stood at a moment, to come back to or to
// compare. Only knobs, lines and ways are kept, never sounds, so one costs next to nothing.

import { leadOf } from './align.ts';
import { beginOf, clipSpan } from './blocks.ts';
import type { AutoBlock, AutomationLane, Project, Snapshot, SnapshotTrack, Track } from './format.ts';
import { newId, newTrack } from './format.ts';
import { settleRoutes } from './routes.ts';

export type Kept = 'volume' | 'effects' | 'tune' | 'ways';
export const KEPT: { id: Kept; name: string }[] = [{ id: 'volume', name: 'Volumes' }, { id: 'effects', name: 'Effects' }, { id: 'tune', name: 'Autotune' }, { id: 'ways', name: 'Groups' }];
export const ALL_KEPT: Kept[] = KEPT.map((x) => x.id);
export const snapshotsOf = (p: Project): Snapshot[] => p.snapshots ?? [];
const put = (p: Project, list: Snapshot[]): Project => { const { snapshots: _s, ...rest } = p; return list.length ? { ...rest, snapshots: list } : rest; };
const of = (t: Track): SnapshotTrack => JSON.parse(JSON.stringify({ id: t.id, gainDb: t.gainDb, pan: t.pan, mute: t.mute, solo: t.solo, effects: t.effects, effectsOff: t.effectsOff, blend: t.blend, preset: t.preset, mods: t.mods, tune: t.tune, type: t.type, name: t.name, color: t.color, out: t.out, outOff: t.outOff, sends: t.sends, automation: t.automation, blocks: (t.blocks ?? []).map((b) => ({ ...b, sound: beginOf(t, b.clip) })) }));
const look = (p: Project): Pick<Snapshot, 'master' | 'tracks'> => ({ master: JSON.parse(JSON.stringify({ gainDb: p.master.gainDb, finish: p.master.finish, automation: p.master.automation, mods: p.master.mods })), tracks: p.tracks.map(of) });
export function keepMix(p: Project, now = new Date()): { project: Project; id: string } {
  const list = snapshotsOf(p), names = new Set(list.map((x) => x.name));
  let n = list.length + 1;
  while (names.has(`Mix ${n}`)) n++;
  const x: Snapshot = { id: newId('m'), name: `Mix ${n}`, at: now.toISOString(), ...look(p) };
  return { id: x.id, project: put(p, [...list, x]) };
}
export const renameMix = (p: Project, id: string, name: string): Project => put(p, snapshotsOf(p).map((x) => (x.id === id ? { ...x, name } : x)));
/** A few words about it. Without any there is no note. */
export const noteMix = (p: Project, id: string, note: string): Project => put(p, snapshotsOf(p).map((x) => { if (x.id !== id) return x; const { note: _n, ...rest } = x; return note.trim() ? { ...rest, note: note.trim() } : rest; }));
export const removeMix = (p: Project, id: string): Project => put(p, snapshotsOf(p).filter((x) => x.id !== id));
/** The same tile, with the mix as it is now. */
export const updateMix = (p: Project, id: string, now = new Date()): Project => put(p, snapshotsOf(p).map((x) => (x.id === id ? { ...x, at: now.toISOString(), ...look(p) } : x)));
const without = <T extends object>(t: T, ...keys: string[]): T => Object.fromEntries(Object.entries(t).filter(([k]) => !keys.includes(k))) as T;
const some = (x: Record<string, unknown>) => Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined));
/** Which part of a mix a line belongs to. */
const sortOf = (target: string): Kept => (target.startsWith('effects/') ? 'effects' : target.startsWith('tune/') ? 'tune' : target.startsWith('finish/') ? 'effects' : target.startsWith('sends/') ? 'ways' : 'volume');
/** Brings a mix back, or only one track of it. Tracks that came later stay as they are, and a group that was deleted since comes back with its ways. */
export function recallMix(p: Project, id: string, what: Kept[] = ALL_KEPT, only = ''): Project {
  const s = snapshotsOf(p).find((x) => x.id === id);
  if (!s) return p;
  const has = (k: Kept) => what.includes(k), copy = <T,>(x: T): T => (x === undefined ? x : JSON.parse(JSON.stringify(x)));
  const lines = (now: AutomationLane[], then: AutomationLane[] | undefined): AutomationLane[] => (then ? [...now.filter((l) => !has(sortOf(l.target))), ...copy(then.filter((l) => has(sortOf(l.target))))] : now);
  const gone = has('ways') && !only ? s.tracks.filter((k) => (k.type === 'group' || k.type === 'shared') && !p.tracks.some((t) => t.id === k.id)) : [];
  const all = [...p.tracks, ...gone.map((k): Track => ({ ...newTrack(k.name ?? 'Group', k.type), id: k.id, ...(k.color ? { color: k.color } : {}), gainDb: k.gainDb, pan: k.pan, mute: k.mute, solo: k.solo, effects: copy(k.effects) }))];
  const tracks = all.map((t) => {
    const k = s.tracks.find((x) => x.id === t.id);
    if (!k || (only && t.id !== only)) return t;
    let n: Track = { ...t, automation: lines(t.automation, k.automation) };
    // Blocks go back to the clips that are still there, to the same words of them.
    if (k.blocks) { const then = k.blocks.filter((b) => has(sortOf(b.target))).flatMap((b): AutoBlock[] => { const { sound, ...own } = copy(b), at = beginOf(t, b.clip); return !clipSpan(t, b.clip) ? [] : [sound && at && sound[0] === at[0] ? { ...own, start: own.start + sound[1] - at[1] } : own]; }), all = [...(t.blocks ?? []).filter((b) => !has(sortOf(b.target))), ...then]; n = { ...without(n, 'blocks'), ...(all.length ? { blocks: all } : {}) }; }
    if (has('volume')) n = { ...n, gainDb: k.gainDb, pan: k.pan, mute: k.mute, solo: k.solo };
    if (has('effects')) n = { ...without(n, 'effectsOff', 'blend', 'preset', 'mods'), effects: copy(k.effects), ...some({ mods: copy(k.mods), effectsOff: k.effectsOff, blend: k.blend, preset: copy(k.preset) }) };
    // Notes placed by hand belong to the singing, not to the mix.
    if (has('tune')) n = { ...without(n, 'tune'), ...some({ tune: k.tune ? { ...copy(k.tune), edits: t.tune?.edits ?? k.tune.edits } : t.tune?.edits.length ? { ...t.tune, on: false } : undefined }) };
    // A mix from before there were ways in it says nothing about them.
    if (has('ways') && k.type) n = { ...without(n, 'out', 'outOff', 'sends'), ...some({ out: k.out, outOff: k.outOff, sends: copy(k.sends) }) };
    return n;
  });
  if (only) return settleRoutes({ ...p, tracks });
  const master = { ...p.master, automation: lines(p.master.automation, s.master.automation), ...(has('volume') ? { gainDb: s.master.gainDb } : {}) };
  return settleRoutes({ ...p, tracks, master: has('effects') ? { ...without(master, 'finish', 'mods'), ...some({ finish: copy(s.master.finish), mods: copy(s.master.mods) }) } as Project['master'] : master });
}
/** Does the song sound like this one right now? */
export function isMix(p: Project, id: string): boolean {
  const s = snapshotsOf(p).find((x) => x.id === id), now = look(p);
  if (!s || s.tracks.length !== p.tracks.length) return false;
  // Names and colours are not heard. What an older mix does not know does not count either.
  const bare = s.tracks.some((t) => !t.blocks);
  const sign = (x: Pick<Snapshot, 'master' | 'tracks'>, old: boolean) => JSON.stringify([x.master.gainDb, x.master.finish ?? 0, old ? 0 : x.master.automation ?? [], x.master.mods ?? 0, [...x.tracks].sort((a, b) => (a.id < b.id ? -1 : 1)).map(({ name: _n, color: _c, type: _t, out, outOff, sends, automation, blocks, ...t }) => [t, ...(old ? [] : [out, outOff, sends, automation]), ...(bare ? [] : [(blocks ?? []).map(({ sound: _s, ...b }) => b)])])]);
  const old = s.tracks.some((t) => !t.type);
  return sign(now, old) === sign({ master: s.master, tracks: s.tracks }, old);
}

// ---- Ready mixes ----
export interface ReadyMix { id: string; name: string; note: string; group: string; words?: string; make: (p: Project) => Project | string }
export const MIX_GROUPS = ['For the release', 'For shows', 'Only a part'] as const;
const isVoice = (t: Track) => t.role === 'voice' && t.type === 'audio' && t.clips.length > 0, isMusic = (t: Track) => t.type === 'audio' && !isVoice(t) && t.clips.length > 0;
const change = (p: Project, which: (t: Track) => boolean, to: (t: Track) => Partial<Track>): Project => ({ ...p, tracks: p.tracks.map((t) => (which(t) ? { ...t, ...to(t) } : t)) });
const louder = (p: Project, by: number): Project | string => {
  if (!p.tracks.some(isVoice)) return NO_VOICE;
  // A volume with a line goes up or down with all of it.
  return change(p, isVoice, (t) => ({ gainDb: Math.max(-60, Math.min(12, Math.round((t.gainDb + by) * 10) / 10)), automation: t.automation.map((l) => (l.target === 'gainDb' ? { ...l, points: l.points.map((q) => ({ ...q, value: q.value <= -59.5 ? q.value : Math.max(-60, Math.min(12, q.value + by)) })) } : l)), ...(t.blocks ? { blocks: t.blocks.map((b) => (b.target === 'gainDb' ? { ...b, points: b.points.map((q) => ({ ...q, value: q.value <= -59.5 ? q.value : Math.max(-60, Math.min(12, q.value + by)) })) } : b)) } : {}) }));
};
const NO_VOICE = 'There is no voice in this song yet', NO_BEAT = 'There is no beat in this song yet';
export const READY_MIXES: ReadyMix[] = [
  { id: 'up', name: 'Vocal up', note: 'All voices 1 dB louder', group: 'For the release', words: 'louder voice', make: (p) => louder(p, 1) },
  { id: 'down', name: 'Vocal down', note: 'All voices 1 dB softer', group: 'For the release', words: 'softer voice', make: (p) => louder(p, -1) },
  { id: 'show', name: 'No lead', note: 'Sing over it live. Backing voices stay', group: 'For shows', words: 'tv track performance stage', make: (p) => { const lead = leadOf(p), v = p.tracks.filter(isVoice); return !lead || !v.length ? NO_VOICE : change(p, (t) => t.id === lead.id, () => ({ mute: true })); } },
  { id: 'quiet', name: 'Quiet lead', note: 'The lead far back, to lean on while you perform', group: 'For shows', words: 'guide stage performance', make: (p) => { const lead = leadOf(p); return !lead || lead.role !== 'voice' ? NO_VOICE : change(p, (t) => t.id === lead.id, (t) => ({ gainDb: Math.max(-60, t.gainDb - 12) })); } },
  { id: 'beat', name: 'Beat only', note: 'The instrumental', group: 'Only a part', words: 'instrumental music karaoke', make: (p) => (!p.tracks.some(isMusic) ? NO_BEAT : change(p, (t) => isVoice(t) || isMusic(t), (t) => ({ mute: isVoice(t), solo: false }))) },
  { id: 'voices', name: 'Voices only', note: 'The acapella', group: 'Only a part', words: 'acapella a cappella remix', make: (p) => (!p.tracks.some(isVoice) ? NO_VOICE : change(p, (t) => isVoice(t) || isMusic(t), (t) => ({ mute: isMusic(t), solo: false }))) },
  { id: 'all', name: 'Everything', note: 'Nothing muted, nothing alone', group: 'Only a part', words: 'full unmute', make: (p) => change(p, () => true, () => ({ mute: false, solo: false })) },
];
