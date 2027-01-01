// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import type { Effect, Project, Track } from './format.ts';
import { newId } from './format.ts';
import { READY, USES, type Setting } from './readyfx.ts';
export { USES };

// Every effect of the app, what can be turned on it, and the ready-made chains.
// Kept apart from the screen so it can be tested alone.

type Params = Record<string, number>;
export type UnitId = 'eq' | 'comp' | 'deess' | 'gate' | 'limit' | 'space' | 'echo' | 'motion' | 'dirt' | 'heat' | 'wide' | 'voice' | 'muffle' | 'smash' | 'shimmer' | 'stack' | 'rattle' | 'chop' | 'backwards' | 'lofi' | 'pingpong' | 'tape' | 'slap' | 'twin' | 'taps' | 'drift' | 'room' | 'plate' | 'hall' | 'spring' | 'crush' | 'rotary' | 'ring' | 'punch' | 'bands';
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
  settings: Setting[];
  words: string; // what else people call it, for the search
  /** A choice between a few ways to work, shown as buttons under the picture. */
  ways?: { key: string; rest: number; names: string[]; help: string; /** What its line is called. */ name?: string };
  /** What can be heard alone while the song plays: one band, or what an effect takes away. Never saved. */
  alone?: { names: string[]; help: string };
  /** It changes how loud a sound is, so its levels stand under it. `down`: it also says how far it turns down. */
  levels?: 'down' | 'plain';
  /** What a setting is in songs from before it existed, where that differs from a new one. */
  old?: Record<string, number>;
}
export const GROUPS = ['Vocal', 'EQ', 'Dynamics', 'Delay', 'Reverb', 'Modulation', 'Distortion'] as const;
export type Group = (typeof GROUPS)[number];
/** More than this on one track helps nobody, and a phone has its limits. */
export const MOST_UNITS = 12;

const hz = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)} kHz` : `${Math.round(n)} Hz`), db = (n: number) => `${n > 0.05 ? '+' : ''}${(Math.abs(n) < 0.05 ? 0 : n).toFixed(1)} dB`, ms = (n: number) => `${n < 10 ? n.toFixed(1) : Math.round(n)} ms`, pc = (n: number) => `${Math.round(n * 100)}%`;
const k = (key: string, name: string, min: number, max: number, rest: number, show: (n: number) => string, help: string, more: Pick<Knob, 'log' | 'more'> = {}): Knob => ({ key, name, min, max, rest, show, help, ...more });
const half = (n: number) => (Math.abs(n) < 0.05 ? '0' : `${n > 0 ? '+' : ''}${n.toFixed(1)}`);
const mix = (rest: number, name = 'Amount') => k('mix', name, 0, 1, rest, pc, 'How much of the effect is heard beside the untouched voice.');

/** Every delay has these two behind its own knobs. */
const GUARDS: Knob[] = [k('duck', 'Wait for voice', 0, 1, 0, pc, 'Keeps the repeats low while somebody sings, and lets them out when the word is over.'), k('send', 'Goes in', 0, 1, 1, pc, 'How much goes into the echo. Turned down, nothing new is repeated, and what is inside still rings out. Draw it with Automation to send a single word.')];
/** And every room these: a pause before it begins, no rumble in it, and the patience of the delays. */
const WALLS: Knob[] = [k('preMs', 'Pause before', 0, 250, 0, ms, 'The room begins this much later. A little keeps the words clear.', { more: true }), k('lowCutHz', 'Low cut', 20, 1000, 120, hz, 'Keeps the deep part out of the room, so it does not rumble.', { log: true, more: true }), { ...GUARDS[0], help: 'Keeps the room low while somebody sings, and lets it out when the word is over.', more: true }];
const walls = (pre: number, cut: number): Knob[] => WALLS.map((x) => (x.key === 'preMs' ? { ...x, rest: pre } : x.key === 'lowCutHz' ? { ...x, rest: cut } : x));
const long = (min: number, max: number, rest: number) => k('decaySec', 'Length', min, max, rest, (n) => `${n.toFixed(1)} s`, 'How long it goes on sounding.', { log: true }), damp = (rest: number, more = false) => k('damping', 'Damping', 0, 1, rest, pc, 'Makes it darker and softer.', more ? { more: true } : {});
/** What a compressor or a gate hears of the sound it listens to. */
const EAR: Knob[] = [k('keyLowHz', 'Listens above', 20, 2000, 20, (n) => (n < 21 ? 'All' : hz(n)), 'It does not react to anything deeper than this. Keeps a kick or a rumble from pulling the voice down.', { log: true, more: true }), k('keyHighHz', 'Listens below', 500, 20000, 20000, (n) => (n > 19900 ? 'All' : hz(n)), 'It does not react to anything higher than this.', { log: true, more: true })];
const EARS = { names: ['What it listens to'], help: 'Lets you hear only what it reacts to, while you set Listens above and Listens below.' };
/** The bands of the equaliser from left to right. `n` is its number in the engine, for hearing it alone. */
export const EQ_BANDS: { n: number; name: string; hz: string; db?: string; q?: string }[] = [
  { n: 1, name: 'Low cut', hz: 'lowCutHz' }, { n: 2, name: 'Low', hz: 'lowHz', db: 'lowGainDb' }, { n: 6, name: 'Bell 1', hz: 'aHz', db: 'aDb', q: 'aQ' }, { n: 7, name: 'Bell 2', hz: 'bHz', db: 'bDb', q: 'bQ' }, { n: 3, name: 'Mid', hz: 'midHz', db: 'midGainDb', q: 'midQ' }, { n: 8, name: 'Bell 3', hz: 'cHz', db: 'cDb', q: 'cQ' }, { n: 4, name: 'High', hz: 'highHz', db: 'highGainDb' }, { n: 5, name: 'High cut', hz: 'highCutHz' },
];
const bell = (at: string, n: number, hzRest: number): Knob[] => [k(`${at}Hz`, `Bell ${n} at`, 40, 16000, hzRest, hz, 'Where this bell stands.', { log: true, more: true }), k(`${at}Db`, `Bell ${n}`, -18, 18, 0, db, 'Lifts or lowers the tones around it.', { more: true }), k(`${at}Q`, `Bell ${n} width`, 0.3, 12, 1, (q) => q.toFixed(1), 'High numbers are narrow, for one single ring. Low ones are wide.', { log: true, more: true })];
const time = (rest: number, name = 'Time', help = 'The time between two repeats.') => k('timeMs', name, 20, 1500, rest, ms, help, { log: true }), again = (rest: number, max = 0.9) => k('feedback', 'Repeats', 0, max, rest, pc, 'How many times it comes back.');

export const UNITS: Unit[] = [
  { id: 'eq', type: 'million.eq', name: 'Milli EQ', kind: 'Equaliser', about: 'Draw the tone with your finger', group: 'EQ', words: 'equalizer tone bass treble frequency low cut high pass muddy bright brighten',
    knobs: [k('lowCutHz', 'Low cut', 20, 400, 20, hz, 'Everything below this is taken away: rumble, wind and handling noise.', { log: true }), k('lowGainDb', 'Low', -18, 18, 0, db, 'The body of the voice. Less of it clears up a muddy sound.'), k('midGainDb', 'Mid', -18, 18, 0, db, 'The part that carries the words. The place is set with Mid at.'), k('highGainDb', 'High', -18, 18, 0, db, 'Air and sparkle on top.'), k('midHz', 'Mid at', 200, 8000, 2500, hz, 'Where the Mid knob works.', { log: true }), k('midQ', 'Mid width', 0.3, 6, 1, (n) => n.toFixed(1), 'Small numbers reach far to both sides, large ones touch only one spot.', { log: true, more: true }), k('lowHz', 'Low at', 40, 600, 160, hz, 'Everything below this is moved by Low.', { log: true, more: true }), k('highHz', 'High at', 2000, 16000, 7000, hz, 'Everything above this is moved by High.', { log: true, more: true }), k('highCutHz', 'High cut', 1000, 20000, 20000, (n) => (n > 19900 ? 'Off' : hz(n)), 'Everything above this is taken away.', { log: true, more: true }), k('steep', 'Steep low cut', 0, 1, 0, (n) => (n >= 0.5 ? 'On' : 'Off'), 'Cuts twice as steeply below Low cut.', { more: true }), ...bell('a', 1, 300), ...bell('b', 2, 1000), ...bell('c', 3, 5000)],
    levels: 'plain', alone: { names: [], help: 'The headphones beside a band let you hear only that band, or what a cut takes away.' },
    settings: READY.eq },
  { id: 'comp', type: 'million.compressor', name: 'Milli Comp', kind: 'Compressor', about: 'Keeps every word level', group: 'Dynamics', words: 'compression compress loud even level squeeze punch dynamics',
    knobs: [k('thresholdDb', 'Threshold', -60, 0, -18, db, 'Whatever is louder than this gets turned down.'), k('makeupDb', 'Gain', 0, 24, 3, db, 'Brings the whole voice back up afterwards.'), k('attackMs', 'Attack', 0.1, 200, 10, ms, 'How quickly it turns down. Slow lets the start of a word through.', { log: true }), k('releaseMs', 'Release', 10, 2000, 120, ms, 'How quickly it lets go again.', { log: true }), k('ratio', 'Ratio', 1, 20, 3, (n) => `${n.toFixed(1)} : 1`, 'How strongly it turns down.', { log: true }), k('mix', 'Mix', 0, 1, 1, pc, 'Blends the untouched voice back in.'), k('kneeDb', 'Knee', 0, 24, 6, db, 'How gently it begins around the threshold.', { more: true }), ...EAR], levels: 'down', alone: EARS,
    settings: READY.comp },
  { id: 'deess', type: 'million.deesser', name: 'Milli De-ess', kind: 'De-esser', about: 'Softens sharp S sounds', group: 'Vocal', words: 'deesser de esser sibilance s sharp harsh hiss',
    knobs: [k('amount', 'Amount', 0, 1, 0.5, pc, 'How early it reacts to a sharp S.'), k('freqHz', 'Frequency', 3000, 10000, 6500, hz, 'Where the sharp sound lies. Deeper voices need less.', { log: true }), k('rangeDb', 'Range', 0, 24, 10, (n) => `${n.toFixed(1)} dB`, 'The most it will turn an S down.')], levels: 'down', alone: { names: ['What it takes away'], help: 'Lets you hear only the sound it removes. It should be all S and no voice.' },
    settings: READY.deess },
  { id: 'gate', type: 'million.gate', name: 'Milli Gate', kind: 'Noise gate', about: 'Cuts noise between the words', group: 'Dynamics', words: 'noise gate silence background room fan expander',
    knobs: [k('thresholdDb', 'Threshold', -80, 0, -45, db, 'Sound quieter than this is shut out.'), k('holdMs', 'Hold', 0, 1000, 120, ms, 'How long it stays open after a word.'), k('releaseMs', 'Release', 10, 2000, 200, ms, 'How slowly it closes.', { log: true }), k('rangeDb', 'Range', 0, 80, 40, (n) => `${n.toFixed(1)} dB`, 'How far it turns down when it is closed.'), k('closeDb', 'Steady', 0, 20, 6, (n) => `${n.toFixed(1)} dB`, 'How much quieter it has to get before the gate closes again. More of it stops the gate from fluttering.', { more: true }), k('attackMs', 'Opens in', 0.1, 100, 0.8, ms, 'How quickly it opens. A little slower takes a click away from the first moment.', { log: true, more: true }), ...EAR], levels: 'down', alone: EARS, old: { closeDb: 4 },
    settings: READY.gate },
  { id: 'limit', type: 'million.limiter', name: 'Milli Limit', kind: 'Limiter', about: 'Louder, and never over the top', group: 'Dynamics', words: 'limiter loud peak ceiling maximizer clipping',
    knobs: [k('gainDb', 'Drive', -12, 24, 0, db, 'Pushes the sound into the ceiling. More is louder and denser.'), k('ceilingDb', 'Ceiling', -12, 0, -1, db, 'Nothing gets louder than this.'), k('releaseMs', 'Release', 10, 1000, 150, ms, 'How quickly it lets go after a peak.', { log: true })], levels: 'down', old: { truePeak: 0 },
    ways: { key: 'truePeak', name: 'Peaks', rest: 1, names: ['Samples', 'True peak'], help: 'Between two samples the real wave can be a little higher than both. True peak holds that down as well, so a phone or a streaming service never distorts it.' },
    settings: READY.limit },
  { id: 'space', type: 'million.reverb', name: 'Milli Space', kind: 'Reverb', about: 'Springs, rooms and long halls', group: 'Reverb', words: 'reverb room hall plate echo ambience wet church space',
    knobs: [k('decaySec', 'Size', 0.2, 8, 1.6, (n) => `${n.toFixed(1)} s`, 'How long the room goes on sounding.', { log: true }), k('damping', 'Damping', 0, 1, 0.4, pc, 'Makes the room darker and softer.'), mix(0.2)],
    settings: READY.space },
  { id: 'echo', type: 'million.delay', name: 'Milli Echo', kind: 'Delay', about: 'Repeats in time with the song', group: 'Delay', words: 'delay echo repeat throw duck ducking space',
    knobs: [k('timeMs', 'Time', 20, 1500, 320, ms, 'The time between two repeats.', { log: true }), k('feedback', 'Repeats', 0, 0.9, 0.3, pc, 'How many times it comes back.'), mix(0.2), ...GUARDS],
    settings: READY.echo },
  { id: 'pingpong', type: 'million.pingpong', name: 'Milli Ping Pong', kind: 'Ping pong delay', about: 'Repeats jump left and right', group: 'Delay', words: 'delay echo stereo bounce left right space pingpong',
    knobs: [time(320), again(0.45), k('width', 'Width', 0, 1, 1, pc, 'How far to the sides the repeats jump.'), mix(0.3), ...GUARDS],
    settings: READY.pingpong },
  { id: 'tape', type: 'million.tape', name: 'Milli Tape', kind: 'Tape delay', about: 'Warm repeats that wear out', group: 'Delay', words: 'delay echo analog analogue dub warm wobble vintage space cassette',
    knobs: [time(380), again(0.45, 0.95), k('wobble', 'Wobble', 0, 1, 0.3, pc, 'The pitch of the repeats drifts like a worn tape.'), mix(0.3), k('warmth', 'Warmth', 0, 1, 0.5, pc, 'Each repeat gets darker and thicker than the one before.'), ...GUARDS],
    settings: READY.tape },
  { id: 'slap', type: 'million.slap', name: 'Milli Slap', kind: 'Slapback', about: 'One quick repeat, close behind', group: 'Delay', words: 'delay echo slapback slap back short double doubler thicken space',
    knobs: [k('timeMs', 'Time', 30, 250, 110, ms, 'How close behind the voice it comes. Very short sounds like a second voice.', { log: true }), k('thick', 'Thick', 0, 1, 0.4, pc, 'Adds a second repeat right beside the first.'), k('tone', 'Tone', 0, 1, 0.5, pc, 'To the left darker, to the right brighter.'), mix(0.35), ...GUARDS.map((x) => ({ ...x, more: true }))],
    settings: READY.slap },
  { id: 'twin', type: 'million.twin', name: 'Milli Twin', kind: 'Two delays', about: 'One time left, another right', group: 'Delay', words: 'delay echo dual stereo left right two polyrhythm space',
    knobs: [time(320, 'Left', 'The time of the repeats on the left.'), k('time2Ms', 'Right', 20, 1500, 480, ms, 'The time of the repeats on the right.', { log: true }), again(0.3), mix(0.3), ...GUARDS],
    settings: READY.twin },
  { id: 'taps', type: 'million.taps', name: 'Milli Taps', kind: 'Rhythm delay', about: 'You draw when it repeats', group: 'Delay', words: 'delay echo multitap multi tap rhythm pattern draw steps space',
    knobs: [k('timeMs', 'Step', 30, 750, 144, ms, 'The time from one bar of the picture to the next.', { log: true }), k('width', 'Width', 0, 1, 0.6, pc, 'Every second repeat goes to the other side.'), mix(0.4), again(0), ...GUARDS, ...Array.from({ length: 8 }, (_, i) => k(`tap${i + 1}`, `Repeat ${i + 1}`, 0, 1, [0, 0, 0.9, 0, 0, 0.6, 0, 0.4][i], pc, `How loud repeat ${i + 1} is. Draw it in the picture.`, { more: true }))],
    settings: READY.taps },
  { id: 'drift', type: 'million.drift', name: 'Milli Drift', kind: 'Filter delay', about: 'The repeats open and close', group: 'Delay', words: 'delay echo filter sweep wah moving ambient dub space',
    knobs: [time(320), again(0.6, 0.95), k('depth', 'Depth', 0, 1, 0.7, pc, 'How far the repeats open and close.'), mix(0.4), k('rateHz', 'Speed', 0.05, 4, 0.3, (n) => `${n.toFixed(2)} Hz`, 'How fast they do it.', { log: true }), ...GUARDS],
    settings: READY.drift },
  { id: 'motion', type: 'million.motion', name: 'Milli Motion', kind: 'Chorus, flanger, phaser', about: 'Movement and width', group: 'Modulation', words: 'chorus flanger phaser modulation movement double swirl', ways: { key: 'kind', rest: 0, names: ['Chorus', 'Flanger', 'Phaser'], help: 'Chorus sounds like several voices, Flanger like a jet passing by, Phaser like a slow swirl.' },
    knobs: [k('rateHz', 'Speed', 0.05, 8, 0.7, (n) => `${n.toFixed(2)} Hz`, 'How fast it moves.', { log: true }), k('depth', 'Depth', 0, 1, 0.5, pc, 'How far it moves.'), mix(0.4)],
    settings: READY.motion },
  { id: 'dirt', type: 'million.drive', name: 'Milli Dirt', kind: 'Distortion', about: 'From crunch to broken speaker', group: 'Distortion', words: 'distortion overdrive fuzz crunch grit scream lofi',
    knobs: [k('drive', 'Drive', 0, 1, 0.5, pc, 'From a little crunch to a broken speaker.'), k('tone', 'Tone', 0, 1, 0.5, pc, 'Opens the top.'), k('levelDb', 'Level', -24, 12, 0, db, 'How loud it comes out.'), k('mix', 'Mix', 0, 1, 1, pc, 'Blends the clean voice back in.')],
    levels: 'plain', settings: READY.dirt },
  { id: 'heat', type: 'million.heat', name: 'Milli Heat', kind: 'Saturation', about: 'Warm tube colour', group: 'Distortion', words: 'saturation tube warm warmth tape analog colour color analogue',
    knobs: [k('drive', 'Heat', 0, 1, 0.4, pc, 'How hot the tubes run.'), k('tone', 'Tone', -1, 1, 0, (n) => (Math.abs(n) < 0.02 ? 'Even' : `${Math.round(Math.abs(n) * 100)}% ${n < 0 ? 'darker' : 'brighter'}`), 'To the left darker and fuller, to the right brighter.'), mix(0.6)],
    levels: 'plain', settings: READY.heat },
  { id: 'wide', type: 'million.wide', name: 'Milli Wide', kind: 'Stereo width', about: 'Spreads the sound left and right', group: 'Modulation', words: 'stereo width wide wider spread imager double sides',
    knobs: [k('width', 'Width', 0, 2, 1, pc, 'Below 100% it moves to the middle, above it spreads out. On one speaker the voice stays whole.'), k('bassHz', 'Bass mono', 20, 400, 120, hz, 'What lies below stays in the middle, so the low end keeps its weight.', { log: true })],
    settings: READY.wide },
  { id: 'voice', type: 'million.voice', name: 'Milli Voice', kind: 'Voice changer', about: 'Higher, deeper, or a robot', group: 'Vocal', words: 'pitch shift formant throat gender robot helium chipmunk deep monster octave harmony vocoder change',
    ways: { key: 'mode', rest: 0, names: ['Free', 'In tune', 'Robot'], help: 'Free moves the voice as it was sung. In tune puts every note on the nearest half tone first. Robot holds one single note, C, moved by Pitch.' },
    knobs: [k('pitch', 'Pitch', -12, 12, 0, half, 'Moves the notes up or down, in half tones. 12 is an octave.'), k('formant', 'Throat', -12, 12, 0, half, 'The size of the throat, without changing the notes. Left sounds bigger and deeper, right smaller and younger.'), k('drive', 'Drive', 0, 1, 0, pc, 'Heats the changed voice.'), mix(1)],
    settings: READY.voice },
  { id: 'stack', type: 'million.stack', name: 'Milli Stack', kind: 'Many voices', about: 'One take becomes a group', group: 'Vocal', words: 'double doubler doubles layers unison choir crowd gang harmonies whisper wide',
    knobs: [k('voices', 'Voices', 2, 16, 6, (n) => String(Math.round(n)), 'How many singers are added.'), k('loose', 'Loose', 0, 1, 0.4, pc, 'How far apart they sing. A little is tight, a lot is a crowd.'), k('width', 'Width', 0, 1, 0.9, pc, 'From all in the middle to hard left and right.'), mix(0.6)],
    settings: READY.stack },
  { id: 'muffle', type: 'million.muffle', name: 'Milli Muffle', kind: 'Filter', about: 'From under a blanket to a tiny speaker', group: 'EQ', words: 'filter low pass high pass sweep muffled blanket next door thin wash build up drop intro',
    knobs: [k('sweep', 'Sweep', -1, 1, -0.5, (n) => (Math.abs(n) < 0.02 ? 'Open' : `${Math.round(Math.abs(n) * 100)}% ${n < 0 ? 'darker' : 'thinner'}`), 'Left closes the top, as if it played next door. Right takes the bottom away. The middle is open. Move it with Automation for an intro that opens up.'), k('edge', 'Edge', 0, 1, 0.15, pc, 'A ring at the place where it cuts.'), mix(1)],
    settings: READY.muffle },
  { id: 'smash', type: 'million.smash', name: 'Milli Smash', kind: 'Overload', about: 'Louder than the speaker can take', group: 'Distortion', words: 'blown out overload fuzz clip clipping distortion distorted loud bass 808 drums crush destroy red',
    knobs: [k('push', 'Push', 0, 1, 0.5, pc, 'How much too loud it goes in. It also starts to pump.'), k('fuzz', 'Fuzz', 0, 1, 0.5, pc, 'From warm and round to torn.'), k('tone', 'Tone', 0, 1, 0.6, pc, 'Opens the top.'), k('levelDb', 'Level', -24, 12, 0, db, 'How loud it comes out.'), k('mix', 'Mix', 0, 1, 1, pc, 'Blends the clean sound back in.', { more: true })],
    levels: 'plain', settings: READY.smash },
  { id: 'lofi', type: 'million.lofi', name: 'Milli Lo-fi', kind: 'Old recording', about: 'Phone memo, tape or old record', group: 'Distortion', words: 'lofi lo fi phone memo voice note tape vinyl record crackle dust wobble cassette old vintage',
    knobs: [k('age', 'Age', 0, 1, 0.5, pc, 'Takes the top and the bottom away, as cheap and old machines do.'), k('wobble', 'Wobble', 0, 1, 0.3, pc, 'The pitch drifts like a worn tape.'), k('dust', 'Dust', 0, 1, 0.2, pc, 'Hiss and crackle. Only while something plays.'), mix(1)],
    settings: READY.lofi },
  { id: 'shimmer', type: 'million.shimmer', name: 'Milli Shimmer', kind: 'Rising reverb', about: 'A room that climbs an octave', group: 'Reverb', words: 'space reverb octave up shimmer ambient pad freeze infinite drone texture heaven angel dream',
    ways: { key: 'freeze', name: 'Freeze', rest: 0, names: ['Flowing', 'Frozen'], help: 'Frozen holds what is in the room right now for as long as it is on.' },
    knobs: [k('decaySec', 'Size', 0.5, 12, 4, (n) => `${n.toFixed(1)} s`, 'How long the room goes on sounding.', { log: true }), k('shine', 'Shine', 0, 1, 0.5, pc, 'How much comes back an octave higher each time round.'), mix(0.35)],
    settings: READY.shimmer },
  { id: 'backwards', type: 'million.backwards', name: 'Milli Backwards', kind: 'Reverse echo', about: 'Plays the last moment in reverse', group: 'Delay', words: 'reverse backwards delay echo reversed suck swell psychedelic space',
    knobs: [k('timeMs', 'Time', 60, 2000, 400, ms, 'How long the piece is that comes back in reverse.', { log: true }), k('repeat', 'Repeats', 0, 0.9, 0, pc, 'Reverses the reversed again.'), mix(0.5)],
    settings: READY.backwards },
  { id: 'chop', type: 'million.chop', name: 'Milli Chop', kind: 'Random chopper', about: 'Cuts it up and throws the pieces', group: 'Modulation', words: 'chop chopper glitch random slice arp arpeggio stutter staccato vocal chop scatter granular',
    knobs: [k('timeMs', 'Time', 30, 1000, 125, ms, 'The length of a piece. Counted from the start of each phrase.', { log: true }), k('wild', 'Wild', 0, 1, 0.5, pc, 'How often a piece from before is played instead of this one.'), k('jump', 'Jump', 0, 1, 0.3, pc, 'How often a piece leaps an octave or a fifth.'), k('length', 'Length', 0.1, 1, 0.6, pc, 'Short pieces are staccato, long ones run together.'), k('mix', 'Mix', 0, 1, 1, pc, 'Blends the uncut sound back in.', { more: true })],
    settings: READY.chop },
  { id: 'rattle', type: 'million.rattle', name: 'Milli Rattle', kind: 'Tremolo', about: 'Shakes the volume, soft or hard', group: 'Modulation', words: 'tremolo tremor pulse gate chopper rattlesnake shake flutter vibrate auto pan',
    knobs: [k('rateHz', 'Speed', 0.5, 60, 12, (n) => `${n.toFixed(1)} Hz`, 'How often it shakes in a second. Very fast turns into a growl.', { log: true }), k('hard', 'Hardness', 0, 1, 0.8, pc, 'From a round wave to a switch.'), k('depth', 'Depth', 0, 1, 1, pc, 'How quiet it gets in between.'), k('width', 'Side to side', 0, 1, 0, pc, 'Left and right take turns.', { more: true })],
    settings: READY.rattle },
  { id: 'room', type: 'million.room', name: 'Milli Room', kind: 'Small room', about: 'Walls close around the voice', group: 'Reverb', words: 'reverb room small ambience early reflections booth kitchen bathroom space drum',
    knobs: [k('size', 'Size', 0, 1, 0.4, pc, 'How far away the walls stand.'), { ...long(0.1, 3, 0.6) }, k('close', 'Close', 0, 1, 0.5, pc, 'More of the first echo from the walls, and less of the sound that stays in the room.'), mix(0.25), damp(0.45, true), ...WALLS],
    settings: READY.room },
  { id: 'plate', type: 'million.plate', name: 'Milli Plate', kind: 'Plate reverb', about: 'A sheet of steel, bright and dense', group: 'Reverb', words: 'reverb plate emt vocal bright dense smooth space steel',
    knobs: [long(0.3, 8, 1.8), damp(0.25), mix(0.22), k('width', 'Width', 0, 1, 1, pc, 'From the middle to both sides.', { more: true }), ...walls(15, 200)],
    settings: READY.plate },
  { id: 'hall', type: 'million.hall', name: 'Milli Hall', kind: 'Great hall', about: 'Big, slow and soft at the edges', group: 'Reverb', words: 'reverb hall church cathedral concert arena big long gospel space',
    knobs: [k('size', 'Size', 0, 1, 0.6, pc, 'How big the hall is.'), long(0.8, 15, 3), k('move', 'Move', 0, 1, 0.35, pc, 'The air in the hall moves a little, so a long tail never rings like metal.'), mix(0.2), damp(0.45, true), ...walls(30, 160)],
    settings: READY.hall },
  { id: 'spring', type: 'million.spring', name: 'Milli Spring', kind: 'Spring reverb', about: 'The boing of an old amplifier', group: 'Reverb', words: 'reverb spring amp guitar surf dub reggae vintage boing space',
    knobs: [long(0.5, 6, 2.2), k('bounce', 'Bounce', 0, 1, 0.6, pc, 'How far the spring tears a sound apart. More is more boing.'), mix(0.3), damp(0.4, true), ...walls(0, 150)],
    settings: READY.spring },
  { id: 'crush', type: 'million.crush', name: 'Milli Bits', kind: 'Bit crusher', about: 'First samplers and game machines', group: 'Distortion', words: 'bitcrusher bit crusher crush 8 bit 8bit digital lofi game console sampler sample rate alias downsample', levels: 'plain',
    ways: { key: 'smooth', name: 'Sound', rest: 0, names: ['Raw', 'Smooth'], help: 'Raw keeps the harsh tones that come with it. Smooth takes most of them out.' },
    knobs: [k('bits', 'Bits', 1, 16, 8, (n) => n.toFixed(1), 'How many steps of loudness there are. 16 is a CD, 8 an old game, 2 is rubble.'), k('rateHz', 'Rate', 500, 48000, 12000, hz, 'How many pictures of the sound are taken each second. Few sound like metal and stone.', { log: true }), k('tone', 'Tone', 0, 1, 1, pc, 'Closes the top behind it.'), mix(1)],
    settings: READY.crush },
  { id: 'rotary', type: 'million.rotary', name: 'Milli Rotary', kind: 'Rotary speaker', about: 'A horn and a drum that turn', group: 'Modulation', words: 'rotary leslie organ speaker spinning turning doppler gospel horn vibrato tremolo',
    ways: { key: 'speed', name: 'Speed', rest: 0, names: ['Slow', 'Fast', 'Stop'], help: 'The horn and the drum are heavy. They need a moment to get to another speed, and that is the best part.' },
    knobs: [k('depth', 'Depth', 0, 1, 0.6, pc, 'How close the microphones stand to what turns.'), k('drive', 'Drive', 0, 1, 0.25, pc, 'Heats the tubes of the cabinet.'), k('horn', 'Horn', 0, 1, 0.5, pc, 'To the left more of the deep drum, to the right more of the bright horn.'), mix(1)],
    settings: READY.rotary },
  { id: 'ring', type: 'million.ring', name: 'Milli Ring', kind: 'Ring modulator', about: 'Bells, robots and bent metal', group: 'Modulation', words: 'ring modulator modulation bell robot dalek metal frequency shifter shift inharmonic alien',
    ways: { key: 'kind', rest: 0, names: ['Ring', 'Up', 'Down'], help: 'Ring multiplies the sound with a tone. Up and Down move every part of it by the same number of hertz. One or two hertz is a slow swirl, a hundred is bent metal.' },
    knobs: [k('freqHz', 'Tone', 1, 5000, 220, (n) => (n < 20 ? `${n.toFixed(1)} Hz` : hz(n)), 'The tone it works with.', { log: true }), k('move', 'Move', 0, 1, 0, pc, 'Lets that tone wander up and down.'), k('spread', 'Spread', 0, 1, 0, pc, 'Another tone on each side.'), mix(0.5), k('moveHz', 'Move speed', 0.05, 10, 0.5, (n) => `${n.toFixed(2)} Hz`, 'How fast it wanders.', { log: true, more: true })],
    settings: READY.ring },
  { id: 'punch', type: 'million.punch', name: 'Milli Punch', kind: 'Punch shaper', about: 'Moves the hit and what rings after it', group: 'Dynamics', words: 'transient shaper designer attack sustain punch drums hit kick snare tight room dry transient', levels: 'down',
    knobs: [k('attackDb', 'Attack', -15, 15, 0, db, 'The first moment of every hit. It works on loud and quiet ones alike.'), k('bodyDb', 'Body', -24, 24, 0, db, 'What rings on afterwards. Less is dry and tight, more brings the room up.'), k('levelDb', 'Level', -24, 12, 0, db, 'How loud it comes out.'), k('mix', 'Mix', 0, 1, 1, pc, 'Blends the untouched sound back in.', { more: true })],
    settings: READY.punch },
  { id: 'bands', type: 'million.bands', name: 'Milli Bands', kind: 'Multiband compressor', about: 'Deep, middle and high, each held on its own', group: 'Dynamics', words: 'multiband multi band compressor ott upward dynamics maximizer glue master three bands loud', levels: 'down', alone: { names: ['Low', 'Middle', 'High'], help: 'Lets you hear one of the three alone.' },
    knobs: [k('lowAmt', 'Low', 0, 1, 0.4, pc, 'How firmly the deep part is held.'), k('midAmt', 'Middle', 0, 1, 0.4, pc, 'How firmly the middle is held.'), k('highAmt', 'High', 0, 1, 0.4, pc, 'How firmly the high part is held.'), k('lift', 'Lift', 0, 1, 0.2, pc, 'Brings up what is quiet, in every band that is held.'), k('lowDb', 'Low level', -18, 12, 0, db, 'How loud the deep part comes out.'), k('midDb', 'Middle level', -18, 12, 0, db, 'How loud the middle comes out.'), k('highDb', 'High level', -18, 12, 0, db, 'How loud the high part comes out.'), k('speed', 'Speed', 0, 1, 0.5, pc, 'Slow is smooth, fast is dense and loud.'), k('lowHz', 'Low ends at', 60, 600, 160, hz, 'Where the middle begins.', { log: true, more: true }), k('highHz', 'High begins at', 1000, 10000, 3200, hz, 'Where the high part begins.', { log: true, more: true }), k('mix', 'Mix', 0, 1, 1, pc, 'Blends the untouched sound back in.', { more: true })],
    settings: READY.bands },
];
export const unitOf = (type: string): Unit | undefined => UNITS.find((x) => x.type === type);
export const unitById = (id: string): Unit | undefined => UNITS.find((x) => x.id === id);
/** Every setting of a fresh unit, also those without a knob. */
/** The settings of an effect with everything in it, also what an older song does not know of yet. */
export const wholeParams = (x: Unit, p: Params): Params => ({ ...(x.ways ? { [x.ways.key]: x.old?.[x.ways.key] ?? x.ways.rest } : {}), ...Object.fromEntries(x.knobs.map((n) => [n.key, x.old?.[n.key] ?? n.rest])), ...p });
export const freshParams = (x: Unit): Params => ({ ...(x.ways ? { [x.ways.key]: x.ways.rest } : {}), ...Object.fromEntries(x.knobs.map((n) => [n.key, n.rest])), ...x.settings[0].params });
/** From a setting to the place of its knob, 0 to 1, and back. */
export const placeOf = (n: Knob, v: number): number => Math.max(0, Math.min(1, n.log ? Math.log(v / n.min) / Math.log(n.max / n.min) : (v - n.min) / (n.max - n.min)));
export const valueAt = (n: Knob, x: number): number => { const at = Math.max(0, Math.min(1, x)); return n.log ? n.min * Math.pow(n.max / n.min, at) : n.min + at * (n.max - n.min); };

/** The ready settings of an effect as a list, with what its time is called in this tempo. */
export const readyOf = (x: Unit, bpm: number): { id: string; name: string; note: string; group: string; words: string; setting: Setting }[] => USES.flatMap((use) => x.settings.filter((q) => q.use === use).map((setting) => { const t = setting.beats ? [setting.beats, setting.beats2].flatMap((b) => (b ? [noteName(bpm, beatTime(bpm, b))] : [])).filter(Boolean).join(' and ') : ''; return { id: setting.name, name: setting.name, note: t, group: use, words: `${x.name} ${x.kind}`, setting }; }));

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
const with_ = (id: UnitId, setting: string, more: Params = {}) => unit(id, { ...unitById(id)!.settings.find((x) => x.name === setting)!.params, ...more });
const wide = (width: number) => unit('wide', { width, bassHz: 150 });

export interface Preset { id: string; name: string; about: string; cover: string; tabs: string[]; effects: Omit<Effect, 'id'>[]; own?: boolean; auto?: boolean; words?: string }
export const TABS = ['Vocal', 'Rap', 'Afro', 'R&B', 'Hook', 'Backing', 'Ad-lib', 'Space', 'Vintage', 'Wild'];
const ready = (name: string, about: string, cover: string, tabs: string[], words: string, effects: Omit<Effect, 'id'>[]): Preset => ({ id: name, name, about, cover, tabs, words, effects });
export const PRESETS: Preset[] = [
  ready('Clean lead', 'Clear and steady, a little room', 'lead', ['Vocal'], 'natural pop podcast clear', [deess(0.5), eq(90, -1, 3000, 3, 0.9, 2), comp(-20, 3, 8, 120, 4), space(1.2, 0.5, 0.1)]),
  ready('Afro lead', 'Bright and warm, a short echo', 'afro', ['Vocal', 'Afro'], 'afrobeats afrobeat afropop amapiano', [deess(0.5), eq(95, -1.5, 2800, 3, 0.8, 3), comp(-22, 3.5, 7, 110, 5), echo(300, 0.25, 0.14), space(1.8, 0.4, 0.15)]),
  ready('Rap up front', 'Close, loud and dry', 'rap', ['Rap'], 'hip hop trap drill loud', [unit('gate', { thresholdDb: -46, holdMs: 150, releaseMs: 220, rangeDb: 24 }), eq(100, -1.5, 3200, 3.5, 0.9, 2.5), comp(-24, 4.5, 4, 90, 6), heat(0.3, 0.1, 0.35), unit('limit', { gainDb: 1.5, ceilingDb: -1, releaseMs: 120 })]),
  ready('Warm', 'Fuller low end, softer top', 'warm', ['Vocal', 'R&B', 'Vintage'], 'full deep soul rnb', [eq(70, 2.5, 2200, 1.5, 0.8, -1.5), comp(-22, 2.5, 15, 180, 4), heat(0.4, -0.3, 0.5)]),
  ready('Airy', 'Light, bright and soft', 'airy', ['Vocal', 'R&B', 'Backing'], 'breathy pop bright whisper', [deess(0.65), eq(140, -2, 6000, 2, 0.6, 5.5), comp(-24, 3, 5, 100, 5), wide(1.3), space(2.4, 0.2, 0.18)]),
  ready('Late night', 'Close and calm, a dark room', 'night', ['R&B', 'Space'], 'soft slow ballad rnb quiet', [eq(80, 1.5, 1500, -1.5, 0.8, -1), comp(-26, 2.5, 12, 200, 5), space(2.8, 0.6, 0.22)]),
  ready('Ad-lib echo', 'Repeats that fade away', 'adlib', ['Ad-lib', 'Rap'], 'adlib delay throw background', [eq(160, -4, 2800, 3, 1, 1), comp(-24, 4, 5, 100, 5), echo(375, 0.45, 0.34), space(1.8, 0.45, 0.16)]),
  ready('Megaphone', 'Shouted through a horn', 'mega', ['Ad-lib', 'Vintage'], 'loudhailer shout distorted', [eq(380, -12, 1900, 7, 0.8, -9), dirt(0.45, 0.35, 0.9), comp(-22, 5, 3, 80, 3)]),
  ready('Wide hook', 'Doubled and wide for choruses', 'hook', ['Hook'], 'chorus stereo wider double', [eq(110, -2, 3400, 3, 0.9, 3), comp(-22, 3.5, 6, 110, 5), motion(0, 0.8, 0.5, 0.35), wide(1.6), space(2.2, 0.35, 0.2)]),
  ready('Choir hall', 'Many voices in a big hall', 'choir', ['Backing', 'Space'], 'church gospel choir harmony', [eq(120, -1, 2500, 1, 0.8, 1), motion(0, 0.5, 0.7, 0.5), wide(1.5), space(3.6, 0.35, 0.34)]),
  ready('Stadium', 'Huge, with walls far away', 'stadium', ['Hook', 'Space'], 'arena live big concert', [eq(120, -1, 2800, 3, 0.8, 2), comp(-22, 3.5, 6, 120, 5), echo(140, 0.3, 0.2), space(4.4, 0.35, 0.28)]),
  ready('Dark room', 'Deep, long reverb', 'dark', ['Space'], 'reverb deep moody', [eq(80, 1, 1800, 1, 0.8, -5), comp(-20, 3, 12, 160, 4), space(3.4, 0.75, 0.34)]),
  ready('Underwater', 'Muffled and drifting', 'under', ['Space', 'Vintage'], 'muffled filter dream', [eq(30, 3, 600, 3, 0.7, -18), eq(20, 0, 5000, -14, 0.4, -12), motion(1, 0.18, 0.6, 0.5), space(3, 0.8, 0.3)]),
  ready('Radio', 'Thin and pushed forward', 'radio', ['Vintage', 'Rap'], 'am old speaker lofi', [eq(380, -14, 1800, 8, 0.7, -9), dirt(0.15, 0.4, 0.4), comp(-28, 8, 2, 80, 9)]),
  ready('Phone call', 'Someone on the line', 'phone', ['Vintage', 'Ad-lib'], 'telephone call skit intro', [eq(400, -18, 1500, 9, 0.9, -18), comp(-30, 8, 2, 90, 13), dirt(0.1, 0.25, 0.4)]),
  ready('Old tape', 'Soft, warm and a little wavy', 'tape', ['Vintage'], 'cassette lofi lo-fi analog', [eq(60, 1, 2500, -1, 0.8, -4), heat(0.55, -0.5, 0.8), motion(0, 0.4, 0.25, 0.25)]),
  ready('Whisper stack', 'Twelve soft voices around a close one', 'whisper', ['Backing', 'Hook'], 'layers quiet breathy doubles harmony bed close', [deess(0.7), eq(130, -3, 4500, 2.5, 0.7, 3), comp(-32, 4, 4, 110, 9), with_('stack', 'Whisper bed', { mix: 0.55 }), space(1.4, 0.45, 0.1)]),
  ready('Robot layers', 'A machine that sings along', 'robot', ['Wild', 'Hook'], 'vocoder harmony one note machine', [comp(-24, 4, 4, 100, 5), with_('voice', 'Robot', { mix: 0.75 }), with_('stack', 'Small group', { mix: 0.45 }), space(1.8, 0.4, 0.14)]),
  ready('Blown out', 'Far too loud, on purpose', 'blown', ['Wild', 'Rap'], 'distorted overload clip scream fuzz red', [eq(110, 0, 1800, 3, 0.8, 0), with_('smash', 'Blown out', { levelDb: -7 }), unit('limit', { gainDb: 0, ceilingDb: -1, releaseMs: 80 })]),
  ready('Muffled intro', 'Heard from the next room', 'muffled', ['Wild', 'Space'], 'filter low pass intro build up next door blanket', [comp(-28, 4, 8, 140, 15), with_('muffle', 'Next door'), with_('lofi', 'A little age'), space(1.2, 0.8, 0.12)]),
  ready('Phone in a tent', 'Recorded far away from any studio', 'tent', ['Vintage', 'Wild'], 'voice memo iphone field recording lofi demo', [comp(-30, 6, 3, 120, 8), with_('lofi', 'Phone memo'), space(0.4, 0.7, 0.1)]),
  ready('Shimmer trail', 'Every word leaves light behind', 'aurora', ['Space', 'Hook'], 'octave reverb ambient heaven dream angel', [deess(0.6), eq(130, -2, 3500, 2, 0.8, 2.5), comp(-24, 3, 6, 120, 5), with_('shimmer', 'Northern lights', { mix: 0.38 })]),
  ready('Backwards', 'The echo comes before the end', 'clock', ['Wild', 'Space'], 'reverse reversed swell psychedelic dream', [comp(-24, 3, 6, 120, 7), with_('backwards', 'Dream', { mix: 0.5 }), space(3, 0.5, 0.25)]),
  ready('Lucky pieces', 'Your voice, thrown like dice', 'dice', ['Wild', 'Hook'], 'chop glitch random arp stutter vocal chop', [comp(-26, 4, 4, 90, 6), with_('chop', 'Sixteenths'), echo(375, 0.35, 0.2), space(1.8, 0.4, 0.16)]),
  ready('Rattlesnake', 'Shakes and hisses in the heat', 'desert', ['Wild', 'Rap'], 'tremolo harsh pulse tremor shake', [comp(-26, 4, 4, 90, 6), with_('rattle', 'Rattlesnake'), heat(0.5, 0.1, 0.5), space(1, 0.5, 0.1)]),
  ready('Balloon', 'Small, high and bright', 'balloon', ['Wild', 'Ad-lib'], 'helium chipmunk high pitched baby child', [with_('voice', 'Small voice'), eq(140, -2, 3500, 2, 0.8, 2), comp(-22, 3, 6, 100, 4), space(0.9, 0.4, 0.08)]),
  ready('Radio ready', 'Polished, bright and even', 'trophy', ['Vocal', 'Hook'], 'pop modern shiny commercial', [deess(0.6), eq(95, -2, 3200, 3, 0.9, 3.5), comp(-26, 4, 5, 90, 7), heat(0.25, 0.1, 0.35), space(1.4, 0.35, 0.1), unit('limit', { gainDb: 1.5, ceilingDb: -1, releaseMs: 120 })]),
  ready('Podcast', 'Close, calm and easy to follow', 'mug', ['Vocal'], 'talk speech interview voice over narration', [with_('gate', 'Fan running'), deess(0.55), eq(80, 1.5, 3000, 2, 0.8, 1), comp(-24, 3.5, 8, 160, 6), unit('limit', { gainDb: 2, ceilingDb: -1, releaseMs: 150 })]),
  ready('Soft story', 'Near and quiet, a warm light', 'lantern', ['R&B', 'Vocal'], 'acoustic intimate folk slow', [deess(0.55), eq(75, 2, 2200, 1, 0.8, 1), comp(-28, 2.5, 15, 220, 6), space(1.6, 0.55, 0.12)]),
  ready('Ballad', 'Long hall behind every line', 'bulb', ['Vocal', 'R&B'], 'slow emotional big', [deess(0.55), eq(85, -1, 3000, 2, 0.8, 3), comp(-24, 3, 10, 180, 5), with_('echo', 'Waits for the voice', { mix: 0.22 }), space(3, 0.4, 0.22)]),
  ready('Gospel lead', 'Strong in front, a church behind', 'bell', ['Vocal', 'Hook'], 'worship praise church choir', [deess(0.5), eq(90, 0, 2800, 3, 0.8, 2), comp(-24, 4, 8, 120, 6), heat(0.3, 0, 0.4), space(2.8, 0.35, 0.24)]),
  ready('Highlife', 'Sunny, dry and close', 'oranges', ['Afro'], 'afrobeat juju live guitar band', [deess(0.45), eq(90, 0.5, 2400, 2.5, 0.8, 1.5), comp(-20, 3, 10, 120, 4), with_('slap', 'Rock and roll', { mix: 0.18 }), space(0.8, 0.45, 0.12)]),
  ready('Amapiano lead', 'Light voice over a heavy floor', 'bongos', ['Afro', 'Vocal'], 'piano log drum south africa dance', [deess(0.55), eq(120, -3, 3200, 3, 0.8, 3.5), comp(-24, 3.5, 6, 110, 6), with_('echo', 'Polite eighths', { mix: 0.18 }), space(2.2, 0.35, 0.18)]),
  ready('Street pop', 'Loud, tuned-up and restless', 'bulbs', ['Afro', 'Rap'], 'zanku hip hop lagos loud energetic', [eq(110, -2, 3400, 4, 0.9, 2.5), comp(-28, 6, 3, 70, 8), heat(0.45, 0.2, 0.5), with_('slap', 'Street corner', { mix: 0.24 }), unit('limit', { gainDb: 2, ceilingDb: -1, releaseMs: 90 })]),
  ready('Afro fusion', 'Dark warmth and wide echoes', 'cactus', ['Afro', 'R&B'], 'alte afro soul chill smooth', [deess(0.5), eq(85, 1, 2400, 2, 0.8, 1), comp(-24, 3, 10, 150, 5), with_('tape', 'Old friend', { mix: 0.2 }), space(2.4, 0.5, 0.18)]),
  ready('Cold drill', 'Hard, dark and right in front', 'chess', ['Rap'], 'drill uk grime trap dark', [unit('gate', { thresholdDb: -42, holdMs: 110, releaseMs: 140, rangeDb: 40 }), eq(95, 0, 2600, 4, 0.9, -1), comp(-28, 7, 2, 60, 8), dirt(0.18, 0.5, 0.3), space(0.7, 0.75, 0.1)]),
  ready('Trap melody', 'Sung rap with long trails', 'neon', ['Rap', 'Hook'], 'autotune melodic trap emo', [deess(0.6), eq(110, -2.5, 3200, 3.5, 0.9, 3.5), comp(-26, 5, 3, 80, 7), with_('pingpong', 'Dotted bounce', { mix: 0.2 }), space(2.2, 0.35, 0.18)]),
  ready('Old school rap', 'A small room and a quick slap', 'hoop', ['Rap', 'Vintage'], 'boom bap nineties 90s hip hop', [eq(90, 1, 2200, 3, 0.8, -1.5), comp(-22, 4, 12, 90, 5), heat(0.45, -0.15, 0.5), with_('slap', 'Street corner', { mix: 0.2 })]),
  ready('Freestyle', 'Raw and loud, no shine', 'cans', ['Rap'], 'cypher live raw battle', [unit('gate', { thresholdDb: -44, holdMs: 140, releaseMs: 200, rangeDb: 24 }), eq(105, -1, 2800, 3.5, 0.8, 1), comp(-26, 6, 3, 70, 8), heat(0.55, 0.15, 0.5)]),
  ready('Silk', 'Smooth and close to the ear', 'vases', ['R&B', 'Vocal'], 'rnb soul soft sensual', [deess(0.65), eq(80, 1, 4200, 1.5, 0.7, 4), comp(-28, 3, 6, 130, 7), with_('motion', 'Thin silk'), space(1.9, 0.4, 0.16)]),
  ready('Slow jam', 'Late, warm and a little blurred', 'lava', ['R&B'], 'rnb nineties 90s slow sensual', [deess(0.55), eq(75, 2, 2600, 1, 0.8, 0.5), comp(-24, 3, 12, 180, 5), with_('tape', 'Warm quarter', { mix: 0.18 }), space(2.8, 0.55, 0.22)]),
  ready('Neo soul', 'Dusty, round and easy', 'vinyl', ['R&B', 'Vintage'], 'soul jazz vintage organic', [eq(70, 2, 1800, 1, 0.8, -2), comp(-22, 2.5, 15, 160, 4), heat(0.5, -0.3, 0.6), with_('slap', 'Barely there'), space(1.2, 0.6, 0.12)]),
  ready('Falsetto', 'High notes that float', 'bubbles', ['R&B', 'Hook'], 'head voice high light', [deess(0.7), eq(160, -3, 2600, -1, 0.9, 4), comp(-28, 3, 6, 130, 7), wide(1.25), with_('shimmer', 'First light'), space(2.6, 0.3, 0.16)]),
  ready('Anthem', 'Everybody sings this one', 'rocket', ['Hook'], 'big chorus stadium pop rock', [deess(0.5), eq(110, -1.5, 3000, 3.5, 0.9, 3), comp(-26, 4.5, 5, 100, 7), with_('stack', 'Just thicker', { mix: 0.4 }), wide(1.4), with_('echo', 'Quarter note', { mix: 0.16 }), space(3, 0.35, 0.22)]),
  ready('Double hook', 'You, and you again', 'cherries', ['Hook', 'Rap'], 'double doubler thick twice', [deess(0.55), eq(110, -2, 3200, 3, 0.9, 2.5), comp(-25, 4, 5, 90, 6), with_('stack', 'Tight double', { mix: 0.55 }), space(1.3, 0.4, 0.12)]),
  ready('Festival', 'Wide, bright and full of light', 'disco', ['Hook', 'Afro'], 'dance edm party big', [eq(120, -2, 3600, 3.5, 0.9, 4), comp(-26, 5, 4, 80, 7), wide(1.6), with_('pingpong', 'Left and right', { mix: 0.2 }), space(2.6, 0.3, 0.24)]),
  ready('Octave hook', 'A deep voice walks below', 'stairs', ['Hook', 'Wild'], 'low octave double bass deep', [deess(0.5), eq(70, 0, 2800, 2.5, 0.9, 2), comp(-24, 4, 6, 100, 5), with_('voice', 'Octave below'), space(1.8, 0.45, 0.16)]),
  ready('Soft backing', 'Stays politely behind the lead', 'mushrooms', ['Backing'], 'background vocals bvs quiet gentle', [deess(0.8), eq(170, -5, 2600, -2.5, 0.7, 2), comp(-32, 6, 4, 160, 9), wide(1.5), space(2.2, 0.55, 0.28)]),
  ready('Wide backing', 'Two walls left and right', 'columns', ['Backing', 'Hook'], 'background vocals sides stereo bvs', [deess(0.75), eq(160, -4, 3000, 1, 0.8, 3), comp(-30, 6, 3, 140, 9), with_('stack', 'Small group', { mix: 0.5 }), wide(1.9), space(2, 0.4, 0.2)]),
  ready('Harmony bed', 'Many layers that sit still', 'stones', ['Backing', 'R&B'], 'harmonies pad oohs aahs stack', [deess(0.8), eq(150, -3, 1400, -2, 0.7, 2.5), comp(-34, 8, 3, 200, 13), with_('motion', 'Wide chorus', { mix: 0.4 }), space(3.2, 0.45, 0.32)]),
  ready('Gang shout', 'The whole street joins in', 'pins', ['Backing', 'Rap'], 'crowd shout hey group yell', [eq(200, -6, 2200, 4, 0.8, 1), comp(-30, 8, 2, 90, 10), with_('stack', 'Gang'), heat(0.5, 0.1, 0.5), space(0.9, 0.35, 0.2)]),
  ready('Ping pong', 'Thrown from ear to ear', 'pingball', ['Ad-lib', 'Space'], 'bounce left right stereo echo adlib', [eq(180, -5, 2800, 3, 1, 0), comp(-28, 5, 4, 90, 7), with_('pingpong', 'All around')]),
  ready('Paper plane', 'One word that flies away', 'plane', ['Ad-lib', 'Space'], 'throw delay long trail adlib', [eq(200, -6, 2600, 3, 0.9, -1), comp(-28, 5, 4, 100, 7), with_('echo', 'Long trail'), space(2.6, 0.5, 0.2)]),
  ready('Across the water', 'Somebody calls from far off', 'lighthouse', ['Ad-lib', 'Space'], 'distant far background adlib', [eq(280, -10, 2000, 2, 0.8, -6), comp(-30, 6, 4, 140, 9), with_('space', 'Far away')]),
  ready('Tin can', 'Two cans and a string', 'cups', ['Ad-lib', 'Vintage'], 'telephone thin adlib lofi skit', [eq(450, -16, 1900, 9, 1.1, -14), dirt(0.3, 0.4, 0.5), comp(-28, 8, 2, 80, 9), with_('slap', 'Tight double', { mix: 0.3 })]),
  ready('Polite echo', 'Waits until the word is over', 'ripple', ['Space', 'Vocal'], 'ducking duck delay clean wait', [deess(0.5), eq(95, -1.5, 3000, 2.5, 0.9, 2.5), comp(-23, 3.5, 7, 110, 5), with_('echo', 'Waits for the voice'), space(1.6, 0.4, 0.1)]),
  ready('Falling tiles', 'A rhythm behind every word', 'dominoes', ['Space', 'Wild'], 'tap delay pattern rhythm multitap', [eq(110, -2, 2800, 2.5, 0.9, 2), comp(-24, 4, 6, 100, 5), with_('taps', 'Three, three, two'), space(1.6, 0.45, 0.14)]),
  ready('Tape days', 'Repeats that wear out slowly', 'hourglass', ['Vintage', 'Space'], 'dub reggae analog analogue warm echo', [eq(80, 1, 2200, 1.5, 0.8, -2), comp(-22, 3, 12, 140, 4), heat(0.4, -0.3, 0.5), with_('tape', 'Dub', { mix: 0.34 })]),
  ready('Orbit', 'Huge, slow and weightless', 'planet', ['Space'], 'ambient endless long reverb space', [deess(0.6), eq(130, -2, 2600, 1, 0.8, 1), comp(-26, 3, 8, 160, 6), with_('drift', 'Night sea'), space(6, 0.5, 0.34)]),
  ready('Crystal cave', 'Cold walls that ring', 'crystals', ['Space', 'Hook'], 'bright reverb glass cave ring', [deess(0.7), eq(140, -3, 4000, 2, 0.8, 4), comp(-26, 3.5, 5, 110, 6), with_('shimmer', 'Soft halo'), space(4, 0.1, 0.26)]),
  ready('Monster', 'Big, hungry and too close', 'monster', ['Wild'], 'deep demon scary giant low', [with_('voice', 'Giant', { mix: 0.85 }), comp(-24, 5, 4, 90, 6), heat(0.6, -0.2, 0.6), space(1, 0.6, 0.14)]),
  ready('Steel plate', 'A bright plate behind a close voice', 'plates', ['Vocal', 'Hook'], 'plate reverb classic bright pop soul', [deess(0.6), eq(95, -2, 3200, 2.5, 0.9, 3), comp(-24, 3.5, 7, 110, 5), with_('plate', 'Waits for the voice', { mix: 0.28 })]),
  ready('Sunday choir', 'Many voices in a great hall', 'organ', ['Backing', 'Space'], 'gospel church worship choir hall praise', [deess(0.7), eq(140, -2, 2600, 1, 0.8, 2), comp(-28, 4, 6, 160, 7), with_('stack', 'Small group', { mix: 0.45 }), with_('hall', 'Gospel church', { mix: 0.3 })]),
  ready('Spring tank', 'Soul from a small amplifier', 'springs', ['Vintage', 'R&B'], 'spring reverb soul reggae old amp', [eq(95, 1, 2000, 2, 0.8, -2), comp(-22, 3, 12, 120, 4), heat(0.45, -0.2, 0.5), with_('spring', 'Soul singer', { mix: 0.24 })]),
  ready('Kitchen demo', 'Sung at home, and proud of it', 'kettle', ['Vintage', 'Vocal'], 'room small lofi bedroom demo intimate', [eq(85, 1, 2400, 1.5, 0.8, 0), comp(-22, 2.5, 15, 160, 4), with_('room', 'Empty kitchen', { mix: 0.3 })]),
  ready('Arcade', 'Insert coin to continue', 'joystick', ['Wild', 'Ad-lib'], 'bitcrusher 8 bit game console retro digital', [eq(150, -3, 2400, 3, 0.9, 0), comp(-26, 5, 4, 80, 7), with_('crush', 'Game machine', { mix: 0.75 }), with_('echo', 'Short and dry')]),
  ready('Spinning organ', 'Round and round, slow then fast', 'top', ['Wild', 'Backing'], 'rotary leslie organ gospel turning', [eq(110, -1, 2200, 1, 0.8, 1), comp(-26, 3.5, 8, 140, 6), with_('rotary', 'Spinning choir', { mix: 0.8 }), with_('hall', 'Theatre', { mix: 0.16 })]),
  ready('Broken city', 'Cut up and put together wrong', 'cubes', ['Wild', 'Ad-lib'], 'glitch stutter hyperpop digital', [comp(-28, 5, 3, 80, 7), with_('chop', 'Broken loop', { mix: 0.7 }), dirt(0.3, 0.7, 0.4), with_('pingpong', 'Tennis', { mix: 0.24 })]),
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
    case 'million.eq': return { ...v, lowCutHz: 20 * Math.pow(v.lowCutHz / 20, x), lowGainDb: v.lowGainDb * x, midGainDb: v.midGainDb * x, highGainDb: v.highGainDb * x, ...Object.fromEntries(['aDb', 'bDb', 'cDb'].filter((n) => v[n]).map((n) => [n, v[n] * x])), ...(v.highCutHz < 19900 ? { highCutHz: 20000 * Math.pow(v.highCutHz / 20000, x) } : {}) };
    case 'million.compressor': return { ...v, thresholdDb: v.thresholdDb * x, ratio: 1 + (v.ratio - 1) * x, makeupDb: v.makeupDb * x };
    case 'million.deesser': return { ...v, amount: v.amount * x };
    case 'million.gate': return { ...v, rangeDb: v.rangeDb * x };
    case 'million.limiter': return { ...v, gainDb: v.gainDb * x };
    case 'million.punch': return { ...v, attackDb: v.attackDb * x, bodyDb: v.bodyDb * x, levelDb: v.levelDb * x };
    case 'million.rattle': return { ...v, depth: v.depth * x };
    case 'million.wide': return { ...v, width: 1 + (v.width - 1) * x, bassHz: 20 * Math.pow(v.bassHz / 20, x) };
    default: return typeof v.mix === 'number' ? { ...v, mix: v.mix * x } : v;
  }
}
/** Are effects heard on this track? */
export const fxOn = (t: Track): boolean => !t.effectsOff && t.effects.some((e) => e.enabled);
/** Two chains that sound the same. */
export const sameChain = (a: Omit<Effect, 'id'>[], b: Omit<Effect, 'id'>[]): boolean => a.length === b.length && a.every((e, i) => { const x = unitOf(e.type), f = b[i], one = x ? wholeParams(x, e.params) : e.params, two = x ? wholeParams(x, f.params) : f.params; return e.type === f.type && e.enabled === f.enabled && Object.keys(one).every((n) => Math.abs(one[n] - (two[n] ?? NaN)) < 1e-6); });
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
export const noteName = (bpm: number, time: number): string => ([[2, '1/2'], [1, '1/4'], [0.75, '1/8 dotted'], [0.5, '1/8'], [2 / 3, '1/4 triplet'], [1 / 3, '1/8 triplet'], [0.25, '1/16']] as const).find(([b]) => Math.abs((60000 / bpm) * b - time) < time * 0.012)?.[1] ?? '';
export const paramsFor = (x: Pick<Setting, 'params' | 'beats' | 'beats2'>, bpm: number): Params => (!x.beats ? { ...x.params } : !('timeMs' in x.params) ? { ...x.params, rateHz: bpm / 60 / x.beats } : { ...x.params, timeMs: beatTime(bpm, x.beats), ...(x.beats2 ? { time2Ms: beatTime(bpm, x.beats2) } : {}) });
/** Which of its own settings a unit has right now, or -1. */
export const settingOf = (e: Effect, bpm: number): number => unitOf(e.type)?.settings.findIndex((x) => Object.entries(paramsFor(x, bpm)).every(([n, v]) => Math.abs((e.params[n] ?? unitOf(e.type)!.knobs.find((q) => q.key === n)?.rest ?? NaN) - v) <= Math.abs(v) * 1e-4 + 1e-6)) ?? -1;

// ---- Typing a value ----
/** Shares are typed in percent, everything else as it is shown. */
export const typed = (n: Knob): number => (n.show(n.max).includes('%') ? 100 : 1);
/** "6.5" on a knob that shows kHz means 6.5 kHz. */
export const typedIn = (k: Knob, n: number): number => Math.max(k.min, Math.min(k.max, n / typed(k) < 20 && k.min >= 20 && k.show(k.max).includes('kHz') ? n * 1000 : n / typed(k)));
