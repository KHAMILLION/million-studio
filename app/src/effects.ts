// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import type { Effect, Project, Track } from './format.ts';
import { newId } from './format.ts';

// Every effect of the app, what can be turned on it, and the ready-made chains.
// Kept apart from the screen so it can be tested alone.

type Params = Record<string, number>;
export type UnitId = 'eq' | 'comp' | 'deess' | 'gate' | 'limit' | 'space' | 'echo' | 'motion' | 'dirt' | 'heat' | 'wide';
export interface Knob {
  key: string; name: string; min: number; max: number; rest: number;
  /** Shown when the "i" is tapped, and never by itself. */
  help: string;
  show: (n: number) => string;
  log?: boolean; more?: boolean; // `more`: behind the More button
}
export interface Unit {
  id: UnitId; type: string; name: string; kind: string; about: string; group: Group;
  knobs: Knob[]; // the first ones stand on its picture, in the same order
  settings: { name: string; params: Params; beats?: number }[]; // `beats`: its time follows the tempo
  words: string; // what else people call it, for the search
}
export const GROUPS = ['Vocal', 'EQ', 'Dynamics', 'Space', 'Modulation', 'Distortion'] as const;
export type Group = (typeof GROUPS)[number];
/** More than this on one track helps nobody, and a phone has its limits. */
export const MOST_UNITS = 12;

const hz = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)} kHz` : `${Math.round(n)} Hz`), db = (n: number) => `${n > 0.05 ? '+' : ''}${(Math.abs(n) < 0.05 ? 0 : n).toFixed(1)} dB`, ms = (n: number) => `${n < 10 ? n.toFixed(1) : Math.round(n)} ms`, pc = (n: number) => `${Math.round(n * 100)}%`;
const k = (key: string, name: string, min: number, max: number, rest: number, show: (n: number) => string, help: string, more: Pick<Knob, 'log' | 'more'> = {}): Knob => ({ key, name, min, max, rest, show, help, ...more });
const mix = (rest: number, name = 'Amount') => k('mix', name, 0, 1, rest, pc, 'How much of the effect is heard beside the untouched voice.');
export const KINDS = ['Chorus', 'Flanger', 'Phaser'];

export const UNITS: Unit[] = [
  { id: 'eq', type: 'million.eq', name: 'Milli EQ', kind: 'Equaliser', about: 'Draw the tone with your finger', group: 'EQ', words: 'equalizer tone bass treble frequency low cut high pass muddy bright brighten',
    knobs: [k('lowCutHz', 'Low cut', 20, 400, 20, hz, 'Everything below this is taken away: rumble, wind and handling noise.', { log: true }), k('lowGainDb', 'Low', -18, 18, 0, db, 'The body of the voice. Less of it clears up a muddy sound.'), k('midGainDb', 'Mid', -18, 18, 0, db, 'The part that carries the words. The place is set with Mid at.'), k('highGainDb', 'High', -18, 18, 0, db, 'Air and sparkle on top.'), k('midHz', 'Mid at', 200, 8000, 2500, hz, 'Where the Mid knob works.', { log: true }), k('midQ', 'Mid width', 0.3, 6, 1, (n) => n.toFixed(1), 'Small numbers reach far to both sides, large ones touch only one spot.', { log: true, more: true })],
    settings: [{ name: 'Flat', params: { lowCutHz: 20, lowGainDb: 0, midHz: 2500, midGainDb: 0, midQ: 1, highGainDb: 0 } }, { name: 'Vocal air', params: { lowCutHz: 96, lowGainDb: -3, midHz: 3200, midGainDb: 3, midQ: 0.9, highGainDb: 4 } }, { name: 'Less mud', params: { lowCutHz: 110, lowGainDb: -4, midHz: 350, midGainDb: -4, midQ: 1.2, highGainDb: 1 } }, { name: 'Full voice', params: { lowCutHz: 70, lowGainDb: 3, midHz: 2200, midGainDb: 1.5, midQ: 0.8, highGainDb: -1 } }, { name: 'Small speaker', params: { lowCutHz: 400, lowGainDb: -12, midHz: 1700, midGainDb: 8, midQ: 0.8, highGainDb: -12 } }] },
  { id: 'comp', type: 'million.compressor', name: 'Milli Comp', kind: 'Compressor', about: 'Keeps every word level', group: 'Dynamics', words: 'compression compress loud even level squeeze punch dynamics',
    knobs: [k('thresholdDb', 'Threshold', -60, 0, -18, db, 'Whatever is louder than this gets turned down.'), k('makeupDb', 'Gain', 0, 24, 3, db, 'Brings the whole voice back up afterwards.'), k('attackMs', 'Attack', 0.1, 200, 10, ms, 'How quickly it turns down. Slow lets the start of a word through.', { log: true }), k('releaseMs', 'Release', 10, 2000, 120, ms, 'How quickly it lets go again.', { log: true }), k('ratio', 'Ratio', 1, 20, 3, (n) => `${n.toFixed(1)} : 1`, 'How strongly it turns down.', { log: true }), k('mix', 'Mix', 0, 1, 1, pc, 'Blends the untouched voice back in.'), k('kneeDb', 'Knee', 0, 24, 6, db, 'How gently it begins around the threshold.', { more: true })],
    settings: [{ name: 'Smooth vocal', params: { thresholdDb: -20, ratio: 3, attackMs: 8, releaseMs: 120, makeupDb: 4, kneeDb: 6, mix: 1 } }, { name: 'Up front', params: { thresholdDb: -26, ratio: 5, attackMs: 3, releaseMs: 80, makeupDb: 7, kneeDb: 4, mix: 1 } }, { name: 'Gentle', params: { thresholdDb: -18, ratio: 2, attackMs: 20, releaseMs: 200, makeupDb: 2, kneeDb: 12, mix: 1 } }, { name: 'Side by side', params: { thresholdDb: -38, ratio: 8, attackMs: 1, releaseMs: 90, makeupDb: 14, kneeDb: 6, mix: 0.4 } }] },
  { id: 'deess', type: 'million.deesser', name: 'Milli De-ess', kind: 'De-esser', about: 'Softens sharp S sounds', group: 'Vocal', words: 'deesser de esser sibilance s sharp harsh hiss',
    knobs: [k('amount', 'Amount', 0, 1, 0.5, pc, 'How early it reacts to a sharp S.'), k('freqHz', 'Frequency', 3000, 10000, 6500, hz, 'Where the sharp sound lies. Deeper voices need less.', { log: true }), k('rangeDb', 'Range', 0, 24, 10, (n) => `${n.toFixed(1)} dB`, 'The most it will turn an S down.')],
    settings: [{ name: 'Soft S', params: { amount: 0.5, freqHz: 6500, rangeDb: 8 } }, { name: 'Strong', params: { amount: 0.75, freqHz: 6000, rangeDb: 14 } }, { name: 'Bright voice', params: { amount: 0.6, freqHz: 8000, rangeDb: 10 } }] },
  { id: 'gate', type: 'million.gate', name: 'Milli Gate', kind: 'Noise gate', about: 'Cuts noise between the words', group: 'Dynamics', words: 'noise gate silence background room fan expander',
    knobs: [k('thresholdDb', 'Threshold', -80, 0, -45, db, 'Sound quieter than this is shut out.'), k('holdMs', 'Hold', 0, 1000, 120, ms, 'How long it stays open after a word.'), k('releaseMs', 'Release', 10, 2000, 200, ms, 'How slowly it closes.', { log: true }), k('rangeDb', 'Range', 0, 80, 40, (n) => `${n.toFixed(1)} dB`, 'How far it turns down when it is closed.')],
    settings: [{ name: 'Quiet room', params: { thresholdDb: -48, holdMs: 150, releaseMs: 250, rangeDb: 24 } }, { name: 'Noisy room', params: { thresholdDb: -38, holdMs: 120, releaseMs: 160, rangeDb: 40 } }, { name: 'Tight', params: { thresholdDb: -34, holdMs: 40, releaseMs: 60, rangeDb: 70 } }] },
  { id: 'limit', type: 'million.limiter', name: 'Milli Limit', kind: 'Limiter', about: 'Louder, and never over the top', group: 'Dynamics', words: 'limiter loud peak ceiling maximizer clipping',
    knobs: [k('gainDb', 'Drive', -12, 24, 0, db, 'Pushes the sound into the ceiling. More is louder and denser.'), k('ceilingDb', 'Ceiling', -12, 0, -1, db, 'Nothing gets louder than this.'), k('releaseMs', 'Release', 10, 1000, 150, ms, 'How quickly it lets go after a peak.', { log: true })],
    settings: [{ name: 'Safety', params: { gainDb: 0, ceilingDb: -1, releaseMs: 150 } }, { name: 'Louder', params: { gainDb: 5, ceilingDb: -1, releaseMs: 120 } }, { name: 'Dense', params: { gainDb: 10, ceilingDb: -1, releaseMs: 60 } }] },
  { id: 'space', type: 'million.reverb', name: 'Milli Space', kind: 'Reverb', about: 'Springs, rooms and long halls', group: 'Space', words: 'reverb room hall plate echo ambience wet church',
    knobs: [k('decaySec', 'Size', 0.2, 8, 1.6, (n) => `${n.toFixed(1)} s`, 'How long the room goes on sounding.', { log: true }), k('damping', 'Damping', 0, 1, 0.4, pc, 'Makes the room darker and softer.'), mix(0.2)],
    settings: [{ name: 'Small room', params: { decaySec: 0.6, damping: 0.5, mix: 0.16 } }, { name: 'Vocal plate', params: { decaySec: 1.8, damping: 0.25, mix: 0.2 } }, { name: 'Dark hall', params: { decaySec: 3.4, damping: 0.75, mix: 0.3 } }, { name: 'Cathedral', params: { decaySec: 6.5, damping: 0.4, mix: 0.36 } }] },
  { id: 'echo', type: 'million.delay', name: 'Milli Echo', kind: 'Delay', about: 'Repeats in time with the song', group: 'Space', words: 'delay echo repeat slapback tape ping throw',
    knobs: [k('timeMs', 'Time', 20, 1500, 320, ms, 'The time between two repeats.', { log: true }), k('feedback', 'Repeats', 0, 0.9, 0.3, pc, 'How many times it comes back.'), mix(0.2)],
    settings: [{ name: 'Quarter note', beats: 1, params: { timeMs: 500, feedback: 0.35, mix: 0.24 } }, { name: 'Eighth note', beats: 0.5, params: { timeMs: 250, feedback: 0.35, mix: 0.22 } }, { name: 'Dotted eighth', beats: 0.75, params: { timeMs: 375, feedback: 0.4, mix: 0.24 } }, { name: 'Half note', beats: 2, params: { timeMs: 1000, feedback: 0.3, mix: 0.24 } }, { name: 'Slap', params: { timeMs: 110, feedback: 0.05, mix: 0.3 } }] },
  { id: 'motion', type: 'million.motion', name: 'Milli Motion', kind: 'Chorus, flanger, phaser', about: 'Movement and width', group: 'Modulation', words: 'chorus flanger phaser modulation movement double swirl',
    knobs: [k('rateHz', 'Speed', 0.05, 8, 0.7, (n) => `${n.toFixed(2)} Hz`, 'How fast it moves.', { log: true }), k('depth', 'Depth', 0, 1, 0.5, pc, 'How far it moves.'), mix(0.4)],
    settings: [{ name: 'Soft chorus', params: { kind: 0, rateHz: 0.6, depth: 0.4, mix: 0.35 } }, { name: 'Wide chorus', params: { kind: 0, rateHz: 0.9, depth: 0.8, mix: 0.6 } }, { name: 'Jet', params: { kind: 1, rateHz: 0.2, depth: 0.8, mix: 0.6 } }, { name: 'Slow phaser', params: { kind: 2, rateHz: 0.3, depth: 0.8, mix: 0.8 } }] },
  { id: 'dirt', type: 'million.drive', name: 'Milli Dirt', kind: 'Distortion', about: 'From crunch to broken speaker', group: 'Distortion', words: 'distortion overdrive fuzz crunch grit scream lofi',
    knobs: [k('drive', 'Drive', 0, 1, 0.5, pc, 'From a little crunch to a broken speaker.'), k('tone', 'Tone', 0, 1, 0.5, pc, 'Opens the top.'), k('levelDb', 'Level', -24, 12, 0, db, 'How loud it comes out.'), k('mix', 'Mix', 0, 1, 1, pc, 'Blends the clean voice back in.')],
    settings: [{ name: 'Crunch', params: { drive: 0.25, tone: 0.6, levelDb: 0, mix: 0.6 } }, { name: 'Scream', params: { drive: 0.75, tone: 0.7, levelDb: -2, mix: 1 } }, { name: 'Broken speaker', params: { drive: 1, tone: 0.2, levelDb: 0, mix: 1 } }] },
  { id: 'heat', type: 'million.heat', name: 'Milli Heat', kind: 'Saturation', about: 'Warm tube colour', group: 'Distortion', words: 'saturation tube warm warmth tape analog colour color analogue',
    knobs: [k('drive', 'Heat', 0, 1, 0.4, pc, 'How hot the tubes run.'), k('tone', 'Tone', -1, 1, 0, (n) => (Math.abs(n) < 0.02 ? 'Even' : `${Math.round(Math.abs(n) * 100)}% ${n < 0 ? 'darker' : 'brighter'}`), 'To the left darker and fuller, to the right brighter.'), mix(0.6)],
    settings: [{ name: 'Tube glow', params: { drive: 0.45, tone: -0.1, mix: 0.6 } }, { name: 'Old tape', params: { drive: 0.55, tone: -0.6, mix: 0.9 } }, { name: 'Hot', params: { drive: 0.9, tone: 0.1, mix: 0.8 } }] },
  { id: 'wide', type: 'million.wide', name: 'Milli Wide', kind: 'Stereo width', about: 'Spreads the sound left and right', group: 'Modulation', words: 'stereo width wide wider spread imager double sides',
    knobs: [k('width', 'Width', 0, 2, 1, pc, 'Below 100% it moves to the middle, above it spreads out. On one speaker the voice stays whole.'), k('bassHz', 'Bass mono', 20, 400, 120, hz, 'What lies below stays in the middle, so the low end keeps its weight.', { log: true })],
    settings: [{ name: 'Wide', params: { width: 1.4, bassHz: 150 } }, { name: 'Very wide', params: { width: 1.9, bassHz: 180 } }, { name: 'Middle', params: { width: 0, bassHz: 20 } }] },
];
export const unitOf = (type: string): Unit | undefined => UNITS.find((x) => x.type === type);
export const unitById = (id: string): Unit | undefined => UNITS.find((x) => x.id === id);
/** Every setting of a fresh unit, also those without a knob. */
export const freshParams = (x: Unit): Params => ({ ...(x.id === 'motion' ? { kind: 0 } : {}), ...Object.fromEntries(x.knobs.map((n) => [n.key, n.rest])), ...x.settings[0].params });
/** From a setting to the place of its knob, 0 to 1, and back. */
export const placeOf = (n: Knob, v: number): number => Math.max(0, Math.min(1, n.log ? Math.log(v / n.min) / Math.log(n.max / n.min) : (v - n.min) / (n.max - n.min)));
export const valueAt = (n: Knob, x: number): number => { const at = Math.max(0, Math.min(1, x)); return n.log ? n.min * Math.pow(n.max / n.min, at) : n.min + at * (n.max - n.min); };

// ---- Ready-made chains ----

const unit = (id: UnitId, params: Params): Omit<Effect, 'id'> => { const x = unitById(id)!; return { type: x.type, version: 1, enabled: true, params: { ...freshParams(x), ...params } }; };
const eq = (lowCutHz: number, lowGainDb: number, midHz: number, midGainDb: number, midQ: number, highGainDb: number) => unit('eq', { lowCutHz, lowGainDb, midHz, midGainDb, midQ, highGainDb });
const comp = (thresholdDb: number, ratio: number, attackMs: number, releaseMs: number, makeupDb: number) => unit('comp', { thresholdDb, ratio, attackMs, releaseMs, makeupDb });
const echo = (timeMs: number, feedback: number, amount: number) => unit('echo', { timeMs, feedback, mix: amount });
const space = (decaySec: number, damping: number, amount: number) => unit('space', { decaySec, damping, mix: amount });
const deess = (amount: number) => unit('deess', { amount });
const heat = (drive: number, tone: number, amount: number) => unit('heat', { drive, tone, mix: amount });
const dirt = (drive: number, tone: number, amount: number) => unit('dirt', { drive, tone, mix: amount });
const motion = (kind: number, rateHz: number, depth: number, amount: number) => unit('motion', { kind, rateHz, depth, mix: amount });
const wide = (width: number) => unit('wide', { width, bassHz: 150 });

export interface Preset { id: string; name: string; about: string; cover: string; tabs: string[]; effects: Omit<Effect, 'id'>[]; own?: boolean; auto?: boolean; words?: string }
export const TABS = ['Vocal', 'Rap', 'Hook', 'Space', 'Vintage'];
const ready = (name: string, about: string, cover: string, tabs: string[], words: string, effects: Omit<Effect, 'id'>[]): Preset => ({ id: name, name, about, cover, tabs, words, effects });
export const PRESETS: Preset[] = [
  ready('Clean lead', 'Clear and steady, a little room', 'lead', ['Vocal'], 'natural pop podcast clear', [deess(0.5), eq(90, -1, 3000, 3, 0.9, 2), comp(-20, 3, 8, 120, 4), space(1.2, 0.5, 0.1)]),
  ready('Afro lead', 'Bright and warm, a short echo', 'afro', ['Vocal', 'Rap'], 'afrobeats afrobeat afropop amapiano', [deess(0.5), eq(95, -1.5, 2800, 3, 0.8, 3), comp(-22, 3.5, 7, 110, 5), echo(300, 0.25, 0.14), space(1.8, 0.4, 0.15)]),
  ready('Rap up front', 'Close, loud and dry', 'rap', ['Rap'], 'hip hop trap drill loud', [unit('gate', { thresholdDb: -46, holdMs: 150, releaseMs: 220, rangeDb: 24 }), eq(100, -1.5, 3200, 3.5, 0.9, 2.5), comp(-24, 4.5, 4, 90, 6), heat(0.3, 0.1, 0.35), unit('limit', { gainDb: 1.5, ceilingDb: -1, releaseMs: 120 })]),
  ready('Warm', 'Fuller low end, softer top', 'warm', ['Vocal', 'Vintage'], 'full deep soul rnb', [eq(70, 2.5, 2200, 1.5, 0.8, -1.5), comp(-22, 2.5, 15, 180, 4), heat(0.4, -0.3, 0.5)]),
  ready('Airy', 'Light, bright and soft', 'airy', ['Vocal', 'Hook'], 'breathy pop bright whisper', [deess(0.65), eq(140, -2, 6000, 2, 0.6, 5.5), comp(-24, 3, 5, 100, 5), wide(1.3), space(2.4, 0.2, 0.18)]),
  ready('Late night', 'Close and calm, a dark room', 'night', ['Vocal', 'Space'], 'soft slow ballad rnb quiet', [eq(80, 1.5, 1500, -1.5, 0.8, -1), comp(-26, 2.5, 12, 200, 5), space(2.8, 0.6, 0.22)]),
  ready('Ad-lib echo', 'Repeats that fade away', 'adlib', ['Rap', 'Space'], 'adlib delay throw background', [eq(160, -4, 2800, 3, 1, 1), comp(-24, 4, 5, 100, 5), echo(375, 0.45, 0.34), space(1.8, 0.45, 0.16)]),
  ready('Megaphone', 'Shouted through a horn', 'mega', ['Rap', 'Vintage'], 'loudhailer shout distorted', [eq(380, -12, 1900, 7, 0.8, -9), dirt(0.45, 0.35, 0.9), comp(-22, 5, 3, 80, 3)]),
  ready('Wide hook', 'Doubled and wide for choruses', 'hook', ['Hook'], 'chorus stereo wider double', [eq(110, -2, 3400, 3, 0.9, 3), comp(-22, 3.5, 6, 110, 5), motion(0, 0.8, 0.5, 0.35), wide(1.6), space(2.2, 0.35, 0.2)]),
  ready('Choir hall', 'Many voices in a big hall', 'choir', ['Hook', 'Space'], 'church gospel choir harmony', [eq(120, -1, 2500, 1, 0.8, 1), motion(0, 0.5, 0.7, 0.5), wide(1.5), space(3.6, 0.35, 0.34)]),
  ready('Stadium', 'Huge, with walls far away', 'stadium', ['Hook', 'Space'], 'arena live big concert', [eq(120, -1, 2800, 3, 0.8, 2), comp(-22, 3.5, 6, 120, 5), echo(140, 0.3, 0.2), space(4.4, 0.35, 0.28)]),
  ready('Dark room', 'Deep, long reverb', 'dark', ['Space'], 'reverb deep moody', [eq(80, 1, 1800, 1, 0.8, -5), comp(-20, 3, 12, 160, 4), space(3.4, 0.75, 0.34)]),
  ready('Underwater', 'Muffled and drifting', 'under', ['Space', 'Vintage'], 'muffled filter dream', [eq(30, 3, 600, 3, 0.7, -18), eq(20, 0, 5000, -14, 0.4, -12), motion(1, 0.18, 0.6, 0.5), space(3, 0.8, 0.3)]),
  ready('Radio', 'Thin and pushed forward', 'radio', ['Vintage', 'Rap'], 'am old speaker lofi', [eq(380, -14, 1800, 8, 0.7, -9), dirt(0.15, 0.4, 0.4), comp(-28, 8, 2, 80, 9)]),
  ready('Phone call', 'Someone on the line', 'phone', ['Vintage', 'Rap'], 'telephone call skit intro', [eq(400, -18, 1500, 9, 0.9, -18), comp(-30, 8, 2, 90, 13), dirt(0.1, 0.25, 0.4)]),
  ready('Old tape', 'Soft, warm and a little wavy', 'tape', ['Vintage'], 'cassette lofi lo-fi analog', [eq(60, 1, 2500, -1, 0.8, -4), heat(0.55, -0.5, 0.8), motion(0, 0.4, 0.25, 0.25)]),
];

// ---- What a track does with them ----

const mapTrack = (p: Project, id: string, f: (t: Track) => Track): Project => ({ ...p, tracks: p.tracks.map((t) => (t.id === id ? f(t) : t)) });
const named = (list: Omit<Effect, 'id'>[]): Effect[] => list.map((e) => ({ ...e, params: { ...e.params }, id: newId('fx') }));
const without = ({ preset: _p, blend: _b, effectsOff: _o, ...t }: Track): Track => t;

/** An effect turned back towards doing nothing. 1 is all of it, 0 the voice as it was sung. */
export function blended(e: Pick<Effect, 'type' | 'params'>, x: number): Params {
  const v = e.params;
  if (x >= 1) return v;
  switch (e.type) {
    case 'million.eq': return { ...v, lowCutHz: 20 * Math.pow(v.lowCutHz / 20, x), lowGainDb: v.lowGainDb * x, midGainDb: v.midGainDb * x, highGainDb: v.highGainDb * x };
    case 'million.compressor': return { ...v, thresholdDb: v.thresholdDb * x, ratio: 1 + (v.ratio - 1) * x, makeupDb: v.makeupDb * x };
    case 'million.deesser': return { ...v, amount: v.amount * x };
    case 'million.gate': return { ...v, rangeDb: v.rangeDb * x };
    case 'million.limiter': return { ...v, gainDb: v.gainDb * x };
    case 'million.wide': return { ...v, width: 1 + (v.width - 1) * x, bassHz: 20 * Math.pow(v.bassHz / 20, x) };
    default: return typeof v.mix === 'number' ? { ...v, mix: v.mix * x } : v;
  }
}
/** Are effects heard on this track? */
export const fxOn = (t: Track): boolean => !t.effectsOff && t.effects.some((e) => e.enabled);
/** Two chains that sound the same. */
export const sameChain = (a: Omit<Effect, 'id'>[], b: Omit<Effect, 'id'>[]): boolean => a.length === b.length && a.every((e, i) => e.type === b[i].type && e.enabled === b[i].enabled && Object.keys(e.params).every((n) => Math.abs(e.params[n] - (b[i].params[n] ?? NaN)) < 1e-6));
/** Puts a ready chain on a track. The same effects keep their names, so a playing song only has to turn them. */
export const applyPreset = (p: Project, trackId: string, x: Preset): Project => mapTrack(p, trackId, (t) => ({ ...without(t), preset: { id: x.id }, effects: named(x.effects).map((e, i) => (t.effects[i]?.type === e.type ? { ...e, id: t.effects[i].id } : e)) }));
/** All effects of a track rest or play. Switched on where there are none, it starts with the first preset. */
export const switchEffects = (p: Project, trackId: string, on: boolean): Project => {
  const t = p.tracks.find((x) => x.id === trackId);
  if (!t) return p;
  if (on && !t.effects.some((e) => e.enabled)) return applyPreset(p, trackId, PRESETS[0]);
  return mapTrack(p, trackId, ({ effectsOff: _o, ...x }) => (on ? x : { ...x, effectsOff: true }));
};
export const clearEffects = (p: Project, trackId: string): Project => mapTrack(p, trackId, (t) => ({ ...without(t), effects: [] }));
const byHand = (t: Track): Track => ({ ...t, ...(t.preset ? { preset: { ...t.preset, edited: true } } : {}) });
export const setBlend = (p: Project, trackId: string, x: number): Project => mapTrack(p, trackId, ({ blend: _b, ...t }) => (x >= 0.995 ? t : { ...t, blend: Math.max(0, x) }));
export const blendOf = (t: Track): number => t.blend ?? 1;
export const changeEffect = (p: Project, trackId: string, id: string, change: Partial<Pick<Effect, 'enabled' | 'params'>>): Project =>
  mapTrack(p, trackId, (t) => { const { effectsOff: _o, ...x } = byHand(t); return { ...x, effects: t.effects.map((e) => (e.id === id ? { ...e, ...change } : e)) }; });
/** Adds a unit at the end of the chain, or behind the one that is open. */
export function addEffect(p: Project, trackId: string, x: Unit, behind = ''): { project: Project; id: string } | null {
  const t = p.tracks.find((o) => o.id === trackId);
  if (!t || t.effects.length >= MOST_UNITS) return null;
  const [e] = named([unit(x.id, paramsFor(x.settings[0], p.tempoMap[0].bpm))]), at = t.effects.findIndex((o) => o.id === behind);
  return { id: e.id, project: mapTrack(p, trackId, (o) => { const { effectsOff: _o, ...n } = byHand(o), list = [...o.effects]; list.splice(at < 0 ? list.length : at + 1, 0, e); return { ...n, effects: list }; }) };
}
export const removeEffect = (p: Project, trackId: string, id: string): Project => mapTrack(p, trackId, (t) => { const effects = t.effects.filter((e) => e.id !== id); return effects.length ? { ...byHand(t), effects } : { ...without(t), effects }; });
export const moveEffect = (p: Project, trackId: string, from: number, to: number): Project => mapTrack(p, trackId, (t) => { const effects = [...t.effects]; effects.splice(Math.max(0, Math.min(effects.length - 1, to)), 0, ...effects.splice(from, 1)); return { ...byHand(t), effects }; });
/** A chain of one's own, ready to be kept. */
export const keepChain = (t: Track, name: string, cover: string, auto = false): Preset => ({ id: newId('mine'), name, about: t.effects.map((e) => (unitOf(e.type)?.name ?? '').replace('Milli ', '')).filter(Boolean).join(', '), cover, tabs: [], own: true, ...(auto ? { auto } : {}), effects: t.effects.map(({ id: _id, ...e }) => ({ ...e, params: { ...e.params } })) });
/** The time of an echo for the tempo of the song, kept inside what the unit can do. */
export const beatTime = (bpm: number, beats: number): number => { let t = (60000 / bpm) * beats; while (t > 1500) t /= 2; return t; };
/** What a note is called that has this time, or nothing. */
export const noteName = (bpm: number, time: number): string => ([[2, '1/2'], [1, '1/4'], [0.75, '1/8 dotted'], [0.5, '1/8'], [1 / 3, '1/8 triplet'], [0.25, '1/16']] as const).find(([b]) => Math.abs((60000 / bpm) * b - time) < time * 0.012)?.[1] ?? '';
export const paramsFor = (x: Unit['settings'][number], bpm: number): Params => (x.beats ? { ...x.params, timeMs: beatTime(bpm, x.beats) } : { ...x.params });
/** Which of its own settings a unit has right now, or -1. */
export const settingOf = (e: Effect, bpm: number): number => unitOf(e.type)?.settings.findIndex((x) => Object.entries(paramsFor(x, bpm)).every(([n, v]) => Math.abs((e.params[n] ?? NaN) - v) <= Math.abs(v) * 1e-4 + 1e-6)) ?? -1;

// ---- Typing a value ----
/** Shares are typed in percent, everything else as it is shown. */
export const typed = (n: Knob): number => (n.show(n.max).includes('%') ? 100 : 1);
/** "6.5" on a knob that shows kHz means 6.5 kHz. */
export const typedIn = (k: Knob, n: number): number => Math.max(k.min, Math.min(k.max, n / typed(k) < 20 && k.min >= 20 && k.show(k.max).includes('kHz') ? n * 1000 : n / typed(k)));
