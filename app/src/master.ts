// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

// Mastering: what lies on the whole song. One colour, one knob for how loud,
// and out of them the settings of an equaliser, a compressor and a limiter.

import type { EngineSong, Finish, Project } from './format.ts';

type Fx = EngineSong['master'][number];
interface Color { id: string; name: string; about: string; eq: [lowCutHz: number, lowGainDb: number, midHz: number, midGainDb: number, highGainDb: number]; glue: [ratio: number, attackMs: number, releaseMs: number]; lift: number }
/** `lift` is how much louder the equaliser and the compressor make an ordinary song by themselves, in dB. */
export const COLORS: Color[] = [
  { id: 'clean', name: 'Clean', about: 'Your mix, only louder and safe', eq: [25, 0, 2500, 0, 0], glue: [1.4, 20, 160], lift: -0.3 },
  { id: 'warm', name: 'Warm', about: 'Fuller below, softer above', eq: [25, 2.5, 3200, -1.5, -2], glue: [1.8, 25, 200], lift: 0 },
  { id: 'bright', name: 'Bright', about: 'Clear words and air', eq: [35, -1, 3500, 1.5, 3], glue: [1.6, 12, 120], lift: -0.2 },
  { id: 'punch', name: 'Punch', about: 'Hits hard, for drums and 808', eq: [30, 2, 380, -2.5, 1.5], glue: [2.6, 32, 90], lift: -0.7 },
];
export const colorOf = (f: Finish | undefined): Color => COLORS.find((c) => c.id === f?.color) ?? COLORS[0];
export const FIRST_AMOUNT = 0.35;
/** How loud the song is meant to become, in LUFS. The streaming services play at about -14. */
export const targetOf = (amount: number): number => -17 + 9 * amount;
export const loudWord = (amount: number): string => (amount < 0.2 ? 'Gentle' : amount < 0.5 ? 'Streaming' : amount < 0.8 ? 'Loud' : 'Loudest');

export function masterChain(f: Finish | undefined): Fx[] {
  const c = colorOf(f), on = !!f?.on && f.lufs > -60, lufs = f?.lufs ?? -20, amount = f?.amount ?? FIRST_AMOUNT;
  return [
    { type: 'million.eq', enabled: on, params: { lowCutHz: c.eq[0], lowGainDb: c.eq[1], midHz: c.eq[2], midGainDb: c.eq[3], midQ: 0.7, highGainDb: c.eq[4] } },
    // It starts to work a little above the average, however loud the mix is.
    { type: 'million.compressor', enabled: on, params: { thresholdDb: Math.max(-60, Math.min(0, lufs + 5)), ratio: c.glue[0], attackMs: c.glue[1], releaseMs: c.glue[2], makeupDb: 0 } },
    // A limiter takes back some of what it is given, the more the louder it gets.
    { type: 'million.limiter', enabled: on, params: { gainDb: Math.max(-24, Math.min(24, targetOf(amount) + Math.max(0, targetOf(amount) + 13) * 0.35 - lufs - c.lift)), ceilingDb: -1, releaseMs: 150, truePeak: 1 } },
  ];
}

/** A short sign of everything that changes how loud the mix is. Another sign means: listen again. */
export function mixSign(song: Pick<EngineSong, 'tracks'>): string {
  const text = JSON.stringify(song.tracks);
  let a = 0x811c9dc5, b = 5381;
  for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193) >>> 0; b = (Math.imul(b, 33) + c) >>> 0; }
  return a.toString(36) + b.toString(36);
}
export const setFinish = (p: Project, change: Partial<Finish>): Project => ({ ...p, master: { ...p.master, finish: { on: true, color: 'clean', amount: FIRST_AMOUNT, lufs: -70, mix: '', ...p.master.finish, ...change } } });
/** The song without mastering, for single tracks. */
export const unfinished = (p: Project): Project => (p.master.finish ? { ...p, master: { ...p.master, automation: p.master.automation.filter((l) => !l.target.startsWith('finish/')), finish: { ...p.master.finish, on: false } } } : p);
