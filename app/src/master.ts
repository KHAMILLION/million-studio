// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

// Mastering: what lies on the whole song. One colour, one knob for how loud,
// and out of them the settings of an equaliser, a compressor and a limiter.

import type { EngineSong, Finish, Project, Suite, SuiteStep } from './format.ts';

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

export function masterChain(f: Finish | undefined, /** Only this step of the suite is heard. */ alone = ''): Fx[] {
  if (f?.suite) return suiteChain(f, alone);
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
export const setFinish = (p: Project, change: Partial<Finish>): Project => { const { suite, ...f }: Finish = { on: true, color: 'clean', amount: FIRST_AMOUNT, lufs: -70, mix: '', ...p.master.finish, ...change }; return { ...p, master: { ...p.master, finish: suite ? { ...f, suite } : f } }; };
/** The song without mastering, for single tracks. */
export const unfinished = (p: Project): Project => (p.master.finish ? { ...p, master: { ...p.master, automation: p.master.automation.filter((l) => !l.target.startsWith('finish/')), finish: { ...p.master.finish, on: false } } } : p);

// ---- The Mastering Suite: every step by itself ----
export const STEPS = [
  { id: 'tone', name: 'Tone', note: 'Heavy or light, dark or bright', type: 'million.eq' }, { id: 'glue', name: 'Glue', note: 'Holds it all together', type: 'million.bands' }, { id: 'heat', name: 'Warmth', note: 'Colour, like old tape', type: 'million.heat' },
  { id: 'width', name: 'Width', note: 'Reach to the sides', type: 'million.wide' }, { id: 'loud', name: 'Loudness', note: 'Always the last step', type: 'million.limiter' },
] as const;
export type StepId = typeof STEPS[number]['id'];
const REST: Record<StepId, Record<string, number>> = {
  tone: { lowCutHz: 25, lowGainDb: 0, midHz: 2500, midGainDb: 0, midQ: 0.7, highGainDb: 0 }, glue: { lowAmt: 0.25, midAmt: 0.2, highAmt: 0.2, lift: 0.05, speed: 0.35, lowHz: 140, highHz: 3600, lowDb: 0, midDb: 0, highDb: 0, mix: 1 },
  heat: { drive: 0.15, tone: 0, mix: 0.35 }, width: { width: 1, bassHz: 110 }, loud: { ceilingDb: -1, releaseMs: 150 },
};
export const restOf = (id: StepId): Record<string, number> => REST[id];
export const stepOf = (f: Finish | undefined, id: StepId): SuiteStep | undefined => f?.suite?.steps.find((x) => x.id === id);
/** Every step that there is, in its order, the loudness always last. */
function whole(steps: Partial<Record<StepId, Partial<SuiteStep>>>, order: StepId[] = ['tone', 'glue', 'heat', 'width']): SuiteStep[] {
  return [...order.filter((x) => x !== 'loud'), 'loud' as const].map((id) => ({ id, on: steps[id]?.on ?? (id !== 'heat' && id !== 'width'), params: { ...REST[id], ...steps[id]?.params } }));
}
/** What a colour of the one knob does, opened up into steps. */
export function suiteOf(color: string): Suite { const c = COLORS.find((x) => x.id === color) ?? COLORS[0]; return { lift: 0, steps: whole({ tone: { params: { lowCutHz: c.eq[0], lowGainDb: c.eq[1], midHz: c.eq[2], midGainDb: c.eq[3], highGainDb: c.eq[4] } }, glue: { params: { lowAmt: Math.min(0.6, (c.glue[0] - 1) * 0.35), midAmt: Math.min(0.6, (c.glue[0] - 1) * 0.3), highAmt: Math.min(0.6, (c.glue[0] - 1) * 0.3) } } }) }; }
export const moveStep = (x: Suite, id: string, by: number): Suite => { const at = x.steps.findIndex((s) => s.id === id), to = at + by; if (at < 0 || to < 0 || to > x.steps.length - 2 || x.steps[at].id === 'loud') return x; const steps = [...x.steps]; steps.splice(to, 0, ...steps.splice(at, 1)); return { ...x, steps }; };
export const setStep = (x: Suite, id: string, change: Partial<SuiteStep>): Suite => ({ ...x, steps: x.steps.map((s) => (s.id === id ? { ...s, ...change, params: { ...s.params, ...change.params } } : s)) });
function suiteChain(f: Finish, alone: string): Fx[] {
  const on = f.on && f.lufs > -60, x = f.suite!;
  return x.steps.map((s): Fx => {
    const type = STEPS.find((q) => q.id === s.id)!.type, enabled = on && (alone ? s.id === alone : s.on);
    if (s.id !== 'loud') return { type, enabled, params: s.params };
    const target = targetOf(f.amount);
    return { type, enabled, params: { gainDb: Math.max(-24, Math.min(24, target + Math.max(0, target + 13) * 0.35 - f.lufs - (alone ? 0 : x.lift))), ceilingDb: s.params.ceilingDb, releaseMs: s.params.releaseMs, truePeak: 1 } };
  });
}
/** How the song sounds elsewhere. Only heard, never exported. */
export const PLACES = [{ id: '', name: 'Here' }, { id: 'mono', name: 'Mono' }, { id: 'phone', name: 'Phone' }, { id: 'car', name: 'Car' }] as const;
export const placeChain = (place: string): Fx[] => [
  { type: 'million.eq', enabled: place === 'phone' || place === 'car', params: place === 'car' ? { lowCutHz: 20, lowGainDb: 6, midHz: 2200, midGainDb: -3, midQ: 0.5, highGainDb: -4 } : { lowCutHz: 400, lowGainDb: -9, midHz: 1800, midGainDb: 4, midQ: 0.6, highGainDb: -2 } },
  { type: 'million.wide', enabled: place === 'mono' || place === 'phone', params: { width: 0, bassHz: 20 } },
];
// ---- What it suggests ----
/** What finished songs of a kind are made of, in dB of the whole. */
export interface ToneWish { low: number; body: number; clear: number; air: number; sides: number; punch: number }
export interface ReadySuite { id: string; name: string; note: string; group: string; words?: string; own?: boolean; amount: number; wish: ToneWish; steps: Partial<Record<StepId, Partial<SuiteStep>>>; /** One of the user's own. */ suite?: Suite }
const SUITE = (id: string, name: string, note: string, amount: number, wish: number[], steps: ReadySuite['steps']): ReadySuite => ({ id, name, note, group: 'Kind of music', amount, wish: { low: wish[0], body: wish[1], clear: wish[2], air: wish[3], sides: wish[4], punch: wish[5] }, steps });
export const SUITES: ReadySuite[] = [
  SUITE('afrobeats', 'Afrobeats', 'Round kick, clear words, drums in front', 0.55, [-3.2, -3.6, -11, -19, -11, 11], { tone: { params: { lowGainDb: 1, highGainDb: 1.5 } }, glue: { params: { lowAmt: 0.35, midAmt: 0.25, highAmt: 0.25 } }, heat: { on: true, params: { drive: 0.18 } }, width: { on: true, params: { width: 1.1 } } }),
  SUITE('rap', 'Rap', 'A heavy 808 that leaves the words alone', 0.65, [-2.6, -4.2, -11.5, -20, -13, 10], { tone: { params: { lowGainDb: 1.5, midHz: 350, midGainDb: -1.5, highGainDb: 1 } }, glue: { params: { lowAmt: 0.45, midAmt: 0.3, highAmt: 0.25, speed: 0.45 } }, heat: { on: true, params: { drive: 0.22 } }, width: { on: false } }),
  SUITE('pop', 'Pop', 'Bright and close', 0.55, [-4, -3.4, -10, -17.5, -10.5, 10.5], { tone: { params: { midHz: 3500, midGainDb: 1, highGainDb: 2 } }, glue: { params: { lowAmt: 0.3, midAmt: 0.3, highAmt: 0.3, lift: 0.1 } }, width: { on: true, params: { width: 1.15 } } }),
  SUITE('gospel', 'Gospel', 'Choir and room, and it may get louder', 0.35, [-4.6, -3, -11, -19, -10, 13], { tone: { params: { highGainDb: 1 } }, glue: { params: { lowAmt: 0.2, midAmt: 0.15, highAmt: 0.15, speed: 0.2 } }, heat: { on: true, params: { drive: 0.12 } }, width: { on: true, params: { width: 1.1 } } }),
  SUITE('acoustic', 'Acoustic', 'Almost as you mixed it', 0.2, [-6, -2.4, -11, -19, -12, 15], { tone: { params: { lowCutHz: 35 } }, glue: { params: { lowAmt: 0.12, midAmt: 0.1, highAmt: 0.1, speed: 0.15 } } }),
  SUITE('club', 'Club', 'For big speakers, the deep part in the middle', 0.8, [-2.2, -4.6, -11.5, -18.5, -12, 9], { tone: { params: { lowGainDb: 2, midHz: 320, midGainDb: -2, highGainDb: 1.5 } }, glue: { params: { lowAmt: 0.5, midAmt: 0.35, highAmt: 0.35, speed: 0.5, lift: 0.12 } }, heat: { on: true, params: { drive: 0.2 } }, width: { on: true, params: { width: 1.1, bassHz: 160 } } }),
  SUITE('podcast', 'Podcast', 'Every word even and easy to follow', 0.3, [-9, -2, -9, -19, -25, 12], { tone: { params: { lowCutHz: 80, lowGainDb: -2, midHz: 3000, midGainDb: 1.5 } }, glue: { params: { lowAmt: 0.3, midAmt: 0.45, highAmt: 0.35, lift: 0.25, speed: 0.4 } } }),
];
export const suiteFrom = (x: ReadySuite): Suite => x.suite ?? { lift: 0, steps: whole(x.steps) };
const near = (v: number, most: number) => Math.round(Math.max(-most, Math.min(most, v)) * 2) / 2;
/** Looks at how the mix is made up and says what it would do, each with its reason. Only part of the way, so the mix stays itself. */
export function suggest(mix: ToneWish, wish: ToneWish, from: Suite): { suite: Suite; why: string[] } {
  const low = near((wish.low - wish.body - (mix.low - mix.body)) * 0.5, 4), high = near((wish.air - wish.body - (mix.air - mix.body)) * 0.45, 4), clear = near((wish.clear - wish.body - (mix.clear - mix.body)) * 0.4, 3), dense = Math.max(0, Math.min(1, (mix.punch - wish.punch) / 8)), why: string[] = [];
  let s = setStep(from, 'tone', { on: true, params: { lowGainDb: low, highGainDb: high, midHz: 3000, midGainDb: clear, midQ: 0.7 } });
  why.push(Math.abs(low) < 1 ? 'The deep part sits right' : low < 0 ? `Heavy below, so ${-low} dB less of it` : `Thin below, so ${low} dB more`, Math.abs(clear) < 1 ? 'The words come through' : clear < 0 ? `Sharp around the words, so ${-clear} dB less` : `The words hide a little, so ${clear} dB more`, Math.abs(high) < 1 ? 'The top is fine' : high < 0 ? `Very bright, so ${-high} dB less air` : `Dull on top, so ${high} dB more air`);
  const firm = Math.round((0.15 + dense * 0.35) * 100) / 100;
  s = setStep(s, 'glue', { on: true, params: { lowAmt: firm, midAmt: Math.round(firm * 80) / 100, highAmt: Math.round(firm * 80) / 100 } });
  why.push(dense > 0.5 ? 'It jumps a lot, so the glue holds firmly' : dense > 0.1 ? 'A little glue is enough' : 'It is dense already, so hardly any glue');
  const wider = mix.sides < -40 ? 1 : Math.max(0.85, Math.min(1.25, 1 + (wish.sides - mix.sides) * 0.02)), on = Math.abs(wider - 1) >= 0.04;
  s = setStep(s, 'width', { on, params: { width: Math.round(wider * 100) / 100 } });
  why.push(mix.sides < -40 ? 'Everything is in the middle, so width has nothing to work with' : !on ? 'The width is right' : wider > 1 ? 'A bit narrow, so a little wider' : 'Very wide, so a little closer');
  return { suite: s, why };
}
