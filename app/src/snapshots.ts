// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

// Mix snapshots: how the mixer stood at a moment, to come back to or to
// compare. Only knobs are kept, never sounds, so one costs next to nothing.

import type { Project, Snapshot, SnapshotTrack, Track } from './format.ts';
import { newId } from './format.ts';
import { tidyLanes } from './lanes.ts';

export type Kept = 'volume' | 'effects' | 'tune';
export const KEPT: { id: Kept; name: string }[] = [{ id: 'volume', name: 'Volumes' }, { id: 'effects', name: 'Effects' }, { id: 'tune', name: 'Autotune' }];
export const snapshotsOf = (p: Project): Snapshot[] => p.snapshots ?? [];
const put = (p: Project, list: Snapshot[]): Project => { const { snapshots: _s, ...rest } = p; return list.length ? { ...rest, snapshots: list } : rest; };
const of = (t: Track): SnapshotTrack => JSON.parse(JSON.stringify({ id: t.id, gainDb: t.gainDb, pan: t.pan, mute: t.mute, solo: t.solo, effects: t.effects, effectsOff: t.effectsOff, blend: t.blend, preset: t.preset, tune: t.tune }));
const look = (p: Project): Pick<Snapshot, 'master' | 'tracks'> => ({ master: JSON.parse(JSON.stringify({ gainDb: p.master.gainDb, finish: p.master.finish })), tracks: p.tracks.map(of) });
export function keepMix(p: Project, now = new Date()): { project: Project; id: string } {
  const list = snapshotsOf(p), names = new Set(list.map((x) => x.name));
  let n = list.length + 1;
  while (names.has(`Mix ${n}`)) n++;
  const x: Snapshot = { id: newId('m'), name: `Mix ${n}`, at: now.toISOString(), ...look(p) };
  return { id: x.id, project: put(p, [...list, x]) };
}
export const renameMix = (p: Project, id: string, name: string): Project => put(p, snapshotsOf(p).map((x) => (x.id === id ? { ...x, name } : x)));
export const removeMix = (p: Project, id: string): Project => put(p, snapshotsOf(p).filter((x) => x.id !== id));
/** The same tile, with the mix as it is now. */
export const updateMix = (p: Project, id: string, now = new Date()): Project => put(p, snapshotsOf(p).map((x) => (x.id === id ? { ...x, at: now.toISOString(), ...look(p) } : x)));
const without = <T extends object>(t: T, ...keys: string[]): T => Object.fromEntries(Object.entries(t).filter(([k]) => !keys.includes(k))) as T;
const some = (x: Record<string, unknown>) => Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined));
/** Brings a mix back. Tracks that came later stay as they are. */
export function recallMix(p: Project, id: string, what: Kept[] = ['volume', 'effects', 'tune']): Project {
  const s = snapshotsOf(p).find((x) => x.id === id);
  if (!s) return p;
  const has = (k: Kept) => what.includes(k), copy = <T,>(x: T): T => (x === undefined ? x : JSON.parse(JSON.stringify(x)));
  const tracks = p.tracks.map((t) => {
    const k = s.tracks.find((x) => x.id === t.id);
    if (!k) return t;
    let n = t;
    if (has('volume')) n = { ...n, gainDb: k.gainDb, pan: k.pan, mute: k.mute, solo: k.solo };
    if (has('effects')) n = { ...without(n, 'effectsOff', 'blend', 'preset'), effects: copy(k.effects), ...some({ effectsOff: k.effectsOff, blend: k.blend, preset: copy(k.preset) }) };
    // Notes placed by hand belong to the singing, not to the mix.
    if (has('tune')) n = { ...without(n, 'tune'), ...some({ tune: k.tune ? { ...copy(k.tune), edits: t.tune?.edits ?? k.tune.edits } : t.tune?.edits.length ? { ...t.tune, on: false } : undefined }) };
    return n;
  });
  const master = { ...p.master, ...(has('volume') ? { gainDb: s.master.gainDb } : {}) };
  return tidyLanes({ ...p, tracks, master: has('effects') ? { ...without(master, 'finish'), ...some({ finish: copy(s.master.finish) }) } as Project['master'] : master });
}
/** Does the song sound like this one right now? */
export function isMix(p: Project, id: string): boolean {
  const s = snapshotsOf(p).find((x) => x.id === id);
  return !!s && s.tracks.length === p.tracks.length && JSON.stringify(look(p)) === JSON.stringify({ master: s.master, tracks: s.tracks });
}
