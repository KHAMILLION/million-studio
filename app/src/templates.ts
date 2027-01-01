// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

// Songs to start from: tracks with their effects, the parts and the tempo are
// there already, and nothing is recorded yet.

import { framesPerBar, setTempo } from './edit.ts';
import { applyPreset, PRESETS } from './effects.ts';
import { newId, newTrack, type Project } from './format.ts';
import { addShared, setSend, settleRoutes } from './routes.ts';
import type { IconName } from './ui/icons';

interface Seat { name: string; role: 'voice' | 'beat' | 'other'; preset?: string; gainDb?: number; pan?: number; color: string; send?: number }
export interface Template { id: string; name: string; note: string; icon: IconName; bpm: number; seats: Seat[]; room?: boolean; parts: [name: string, bars: number][] }
const G = '#66FF00', Y = '#FFD84D', O = '#FF9F43', P = '#FF7AC6', V = '#B68CFF', B = '#5AA9FF', T = '#3FE0D0';
const beat: Seat = { name: 'Beat', role: 'beat', gainDb: -4, color: B };
export const TEMPLATES: Template[] = [
  { id: 'rap', name: 'Rap vocal', note: 'Lead, double and ad-libs', icon: 'mic', bpm: 140, seats: [beat, { name: 'Lead', role: 'voice', preset: 'Rap up front', color: G }, { name: 'Double', role: 'voice', preset: 'Double hook', gainDb: -8, color: Y }, { name: 'Ad-libs', role: 'voice', preset: 'Ping pong', gainDb: -6, color: O }], parts: [['Intro', 4], ['Hook', 8], ['Verse', 16], ['Hook 2', 8], ['Verse 2', 16], ['Hook 3', 8], ['Outro', 4]] },
  { id: 'afro', name: 'Afrobeats', note: 'Lead, backing and ad-libs', icon: 'sine', bpm: 103, room: true, seats: [beat, { name: 'Lead', role: 'voice', preset: 'Afro lead', color: G, send: -14 }, { name: 'Backing', role: 'voice', preset: 'Wide backing', gainDb: -9, color: V, send: -10 }, { name: 'Ad-libs', role: 'voice', preset: 'Street pop', gainDb: -7, pan: 0.25, color: O, send: -12 }], parts: [['Intro', 4], ['Chorus', 8], ['Verse', 16], ['Chorus 2', 8], ['Verse 2', 16], ['Bridge', 8], ['Chorus 3', 16], ['Outro', 4]] },
  { id: 'piano', name: 'Amapiano', note: 'Light voices, long build', icon: 'keys', bpm: 113, room: true, seats: [beat, { name: 'Lead', role: 'voice', preset: 'Amapiano lead', color: G, send: -12 }, { name: 'Chants', role: 'voice', preset: 'Gang shout', gainDb: -8, color: Y, send: -12 }], parts: [['Intro', 16], ['Verse', 16], ['Chorus', 16], ['Verse 2', 16], ['Chorus 2', 16], ['Outro', 8]] },
  { id: 'rnb', name: 'R&B', note: 'A lead and harmonies', icon: 'curve', bpm: 78, room: true, seats: [beat, { name: 'Lead', role: 'voice', preset: 'Silk', color: G, send: -12 }, { name: 'Harmony low', role: 'voice', preset: 'Harmony bed', gainDb: -10, pan: -0.4, color: V, send: -9 }, { name: 'Harmony high', role: 'voice', preset: 'Harmony bed', gainDb: -10, pan: 0.4, color: P, send: -9 }, { name: 'Ad-libs', role: 'voice', preset: 'Paper plane', gainDb: -8, color: O }], parts: [['Intro', 4], ['Verse', 16], ['Pre-chorus', 4], ['Chorus', 8], ['Verse 2', 16], ['Pre-chorus 2', 4], ['Chorus 2', 8], ['Bridge', 8], ['Chorus 3', 8], ['Outro', 4]] },
  { id: 'gospel', name: 'Gospel', note: 'Strong lead and a choir', icon: 'voices', bpm: 72, room: true, seats: [beat, { name: 'Lead', role: 'voice', preset: 'Gospel lead', color: G, send: -12 }, { name: 'Choir left', role: 'voice', preset: 'Choir hall', gainDb: -9, pan: -0.6, color: Y, send: -10 }, { name: 'Choir right', role: 'voice', preset: 'Choir hall', gainDb: -9, pan: 0.6, color: T, send: -10 }], parts: [['Intro', 4], ['Verse', 8], ['Chorus', 8], ['Verse 2', 8], ['Chorus 2', 8], ['Bridge', 8], ['Chorus 3', 16]] },
  { id: 'podcast', name: 'Podcast', note: 'Two speakers and some music', icon: 'phones', bpm: 90, seats: [{ name: 'Host', role: 'voice', preset: 'Podcast', color: G }, { name: 'Guest', role: 'voice', preset: 'Podcast', color: B }, { name: 'Music', role: 'beat', gainDb: -18, color: V }], parts: [] },
];
/** Sets a new song up. Everything in it can be changed or taken out like in any other. */
export function fromTemplate(p: Project, x: Template): Project {
  let q = setTempo(p, x.bpm);
  const ids: string[] = [];
  for (const s of x.seats) {
    const t = { ...newTrack(s.name, 'audio', s.role), gainDb: s.gainDb ?? 0, pan: s.pan ?? 0, color: s.color };
    q = { ...q, tracks: [...q.tracks, t] }; ids.push(t.id);
    const preset = PRESETS.find((y) => y.name === s.preset);
    if (preset) q = applyPreset(q, t.id, preset);
  }
  if (x.room) { const r = addShared(q, 'space', undefined, '#FF6B6B'); if (r) { q = r.project; x.seats.forEach((s, i) => { if (s.send !== undefined) q = setSend(q, ids[i], r.id, s.send); }); } }
  const bar = framesPerBar(q);
  let at = 0;
  const parts = x.parts.map(([name, bars]) => { const part = { id: newId('s'), name, startFrame: Math.round(at * bar), lengthFrames: Math.round((at + bars) * bar) - Math.round(at * bar) }; at += bars; return part; });
  return settleRoutes(parts.length ? { ...q, parts } : q);
}
