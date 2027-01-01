// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

// Instruments and what is played on them. A clip that was made here is a sound
// like any other, and it remembers its notes, so it can be opened again.

import type { Project, SongKey } from './format.ts';
import { beatsPerBar, SAMPLE_RATE, tempoOf } from './format.ts';
import { notesOf } from './tune.ts';

export type Kind = 'synth' | 'bass' | 'keys' | 'sampler' | 'drums';
export const KINDS: { id: Kind; name: string; note: string }[] = [{ id: 'synth', name: 'Synth', note: 'Leads, pads and plucks' }, { id: 'bass', name: 'Bass', note: '808s and deep lines' }, { id: 'keys', name: 'Keys', note: 'Piano, organ, bells' }, { id: 'sampler', name: 'Sampler', note: 'Any sound of yours on keys' }];
/** A sound of the sampler, or a pad. Volumes in dB, times in ms. */
export interface ZoneSpec { name: string; low: number; high: number; root: number; gainDb: number; pan: number; tune: number; start: number; end: number; loop: boolean; reverse: boolean; attack: number; hold: number; release: number; tone: number; choke: number; /** One of our drums, or a sound of this song. */ drum?: string; asset?: string }
export interface Ins { kind: Kind; /** The ready one it began as. */ preset: string; name: string; knobs: Record<string, number>; zones?: ZoneSpec[] }
/** What helps the fingers. `rate` is a place in ARP_RATES, `chord` one in STACKS. */
export interface Fingers { scale: boolean; chord: string; arp: number; rate: number; octaves: number; gate: number; swing: number }
/** One note. Places and lengths in beats, velocity 0 to 1. */
export interface PNote { at: number; beats: number; note: number; vel: number }
export interface Part { ins: Ins; notes: PNote[]; bars: number; /** So often in one clip. */ over: number; /** 0 to 1: every second sixteenth comes later. */ swing: number; /** 0 to 1: a little beside the grid and not all equally loud. */ human: number; fingers?: Fingers; bpm: number; beats: number; key?: SongKey }
export const NO_HELP: Fingers = { scale: false, chord: '', arp: 0, rate: 3, octaves: 1, gate: 0.7, swing: 0 };
export const MOST_NOTES = 4000, MOST_PART_BARS = 32, LOW = 24, HIGH = 103;

// ---- Knobs ----
export interface PartKnob { key: string; name: string; min: number; max: number; rest: number; show: (n: number) => string; log?: boolean; help?: string; /** Its choices, when it is no slider. */ names?: string[] }
const pc = (n: number) => `${Math.round(n * 100)}%`, ms = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)} s` : `${Math.round(n)} ms`), hz = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)} kHz` : `${Math.round(n)} Hz`), half = (n: number) => `${n > 0 ? '+' : ''}${Math.round(n)}`, db = (n: number) => `${n > 0 ? '+' : ''}${n.toFixed(1)}`;
const K = (key: string, name: string, min: number, max: number, rest: number, show: (n: number) => string, help?: string, log = false): PartKnob => ({ key, name, min, max, rest, show, ...(help ? { help } : {}), ...(log ? { log } : {}) });
const time = (key: string, name: string, rest: number, max = 4000, help?: string): PartKnob => K(key, name, 1, max, rest, ms, help, true);
const WAVES = ['Round', 'Soft', 'Saw', 'Square', 'Noise'];
const SYNTH: { name: string; knobs: PartKnob[] }[] = [
  { name: 'Waves', knobs: [{ ...K('waveA', 'First wave', 0, 4, 2, (n) => WAVES[Math.round(n)]), names: WAVES }, { ...K('waveB', 'Second wave', 0, 4, 2, (n) => WAVES[Math.round(n)]), names: WAVES }, K('levelB', 'Second level', 0, 1, 0, pc), K('tuneB', 'Second tuning', -24, 24, 0, half, 'In half tones. 12 is an octave up, 7 a fifth.'), K('sub', 'Sub', 0, 1, 0, pc, 'A round tone one octave below.'), K('noise', 'Air', 0, 1, 0, pc, 'Noise, like breath.'), K('many', 'Voices', 1, 7, 1, (n) => String(Math.round(n)), 'So many of it at once, a little out of tune.'), K('spread', 'Out of tune', 0, 60, 12, (n) => `${Math.round(n)}`, 'How far these voices lie apart.'), K('wide', 'Width', 0, 1, 0.6, pc), K('fm', 'Metal', 0, 1, 0, pc, 'The second wave shakes the first one: bells and growls.'), K('pulse', 'Square width', 0.05, 0.95, 0.5, pc)] },
  { name: 'Filter', knobs: [K('cut', 'Opens at', 40, 18000, 6000, hz, 'Low is dark, high is bright.', true), K('res', 'Ring', 0, 1, 0.1, pc), K('cutEnv', 'Opens by itself', -5, 7, 0, (n) => `${n > 0 ? '+' : ''}${n.toFixed(1)}`, 'In octaves, with every note.'), time('fAttack', 'Opens in', 3), time('fDecay', 'Closes in', 300), K('fSustain', 'Stays open', 0, 1, 0.2, pc), K('drive', 'Grit', 0, 1, 0, pc)] },
  { name: 'Shape', knobs: [time('attack', 'Comes in', 5), time('decay', 'Falls in', 300), K('sustain', 'Stays at', 0, 1, 0.7, pc), time('release', 'Goes out', 120, 6000)] },
  { name: 'Movement', knobs: [K('lfo', 'Speed', 0.05, 20, 5, (n) => `${n.toFixed(1)} Hz`, undefined, true), K('lfoPitch', 'Vibrato', 0, 2, 0, (n) => `${Math.round(n * 100)}`), K('lfoCut', 'Filter swing', 0, 3, 0, (n) => n.toFixed(1)), K('lfoLevel', 'Shake', 0, 1, 0, pc), time('lfoIn', 'Begins after', 200)] },
  { name: 'Playing', knobs: [{ ...K('mono', 'Voices at once', 0, 1, 0, (n) => (n > 0.5 ? 'One' : 'Many')), names: ['Many', 'One'] }, K('glide', 'Glide', 0, 600, 0, (n) => (n < 1 ? 'Off' : ms(n))), K('touch', 'Feels the touch', 0, 1, 0.5, pc), K('level', 'Volume', -24, 12, 0, db)] },
];
const BASS = [{ name: 'Sound', knobs: [K('drop', 'Punch', 0, 36, 0, half, 'The note begins higher and falls. That is the hit of an 808.'), time('dropMs', 'Falls in', 60, 400), K('drive', 'Grit', 0, 1, 0, pc), K('glide', 'Glide', 0, 600, 0, (n) => (n < 1 ? 'Off' : ms(n)))] }, ...SYNTH.map((g) => (g.name === 'Playing' ? { ...g, knobs: g.knobs.filter((k) => k.key !== 'glide') } : g.name === 'Filter' ? { ...g, knobs: g.knobs.filter((k) => k.key !== 'drive') } : g))];
export const MODELS = ['Grand', 'Electric', 'Organ', 'Clav', 'Bells', 'Marimba', 'Strings', 'Music box'];
const KEYS = [{ name: 'Sound', knobs: [{ ...K('model', 'Model', 0, 7, 0, (n) => MODELS[Math.round(n)]), names: MODELS }, K('bright', 'Bright', 0, 1, 0.5, pc), K('length', 'Rings', 0, 1, 0.5, pc), K('knock', 'Knock', 0, 1, 0.4, pc, 'The hammer, the key and the finger.'), time('attack', 'Comes in', 1, 2000), time('release', 'Goes out', 180), K('wide', 'Width', 0, 1, 0.5, pc), K('drive', 'Grit', 0, 1, 0, pc), K('shake', 'Shake', 0, 1, 0, pc, 'From side to side, like an old electric piano.'), K('shakeHz', 'Shake speed', 0.5, 10, 5, (n) => `${n.toFixed(1)} Hz`), K('touch', 'Feels the touch', 0, 1, 0.7, pc), K('level', 'Volume', -24, 12, 0, db)] }];
const SAMPLER = [{ name: 'Sound', knobs: [K('tune', 'Tuning', -24, 24, 0, half), K('touch', 'Feels the touch', 0, 1, 0.5, pc), { ...K('mono', 'Voices at once', 0, 1, 0, (n) => (n > 0.5 ? 'One' : 'Many')), names: ['Many', 'One'] }, K('level', 'Volume', -24, 12, 0, db)] }];
export const knobsOf = (k: Kind): { name: string; knobs: PartKnob[] }[] => (k === 'keys' ? KEYS : k === 'bass' ? BASS : k === 'sampler' || k === 'drums' ? SAMPLER : SYNTH);
export const knobOf = (ins: Ins, k: PartKnob): number => ins.knobs[k.key] ?? k.rest;

// ---- Ready instruments ----
export interface ReadyIns { id: string; name: string; note: string; group: string; words?: string; own?: boolean; ins: Ins }
const made = (kind: Kind, group: string, list: [string, string, string, Record<string, number>][]): ReadyIns[] => list.map(([id, name, note, knobs]) => ({ id: `${kind}-${id}`, name, note, group, ins: { kind, preset: `${kind}-${id}`, name, knobs } }));
export const INSTRUMENTS: ReadyIns[] = [
  ...made('synth', 'Leads', [
    ['saw', 'Lemon lead', 'Bright and singing, for hooks', { waveA: 2, waveB: 3, levelB: 0.4, tuneB: 0, many: 3, spread: 14, cut: 5200, res: 0.15, cutEnv: 1, attack: 4, sustain: 0.8, release: 160, lfoPitch: 0.12, lfoIn: 400, lfo: 5.5, mono: 1, glide: 50 }], ['whistle', 'Night whistle', 'Nearly a sine, slides', { waveA: 0, waveB: 1, levelB: 0.15, tuneB: 12, cut: 9000, mono: 1, glide: 90, sustain: 1, attack: 12, release: 120, noise: 0.02, lfoPitch: 0.2, lfoIn: 300 }], ['square', 'Toy lead', 'Square, like an old game', { waveA: 3, cut: 9000, mono: 1, sustain: 0.8, decay: 200, release: 60, pulse: 0.25 }], ['super', 'Seven saws', 'Huge, for a drop', { waveA: 2, waveB: 2, levelB: 0.6, tuneB: 12, many: 7, spread: 26, wide: 0.9, cut: 11000, sustain: 0.9, release: 250, level: -2 }], ['acid', 'Lime acid', 'Squelches when it opens', { waveA: 2, cut: 380, res: 0.78, cutEnv: 3.6, fDecay: 190, fSustain: 0, mono: 1, glide: 45, drive: 0.35, sustain: 0.6, decay: 260, release: 60 }] ]),
  ...made('synth', 'Plucks', [
    ['pluck', 'Glass pluck', 'Short and clean', { waveA: 2, many: 3, spread: 10, cut: 900, cutEnv: 3.4, fDecay: 180, fSustain: 0, decay: 420, sustain: 0, release: 260 }], ['kalimba', 'Thumb metal', 'Like a thumb piano', { waveA: 0, waveB: 0, tuneB: 19, fm: 0.28, levelB: 0.06, decay: 700, sustain: 0, release: 500, cut: 9000 }], ['afro', 'Lagos pluck', 'Round, under Afrobeats', { waveA: 1, waveB: 3, levelB: 0.25, tuneB: 12, cut: 1500, cutEnv: 2.2, fDecay: 140, fSustain: 0.05, decay: 320, sustain: 0.05, release: 160, many: 2, spread: 8 }], ['stab', 'House stab', 'A chord in one hit', { waveA: 2, waveB: 2, levelB: 0.7, tuneB: 7, many: 5, spread: 16, cut: 1400, cutEnv: 2.4, fDecay: 240, fSustain: 0.1, decay: 380, sustain: 0.1, release: 200 }] ]),
  ...made('synth', 'Pads', [
    ['warm', 'Warm blanket', 'Slow and soft', { waveA: 2, waveB: 1, levelB: 0.6, many: 5, spread: 15, wide: 0.9, cut: 1300, res: 0.05, attack: 700, release: 1400, sustain: 0.9, lfo: 0.2, lfoCut: 0.5, lfoIn: 1 }], ['air', 'High air', 'Breath and light', { waveA: 1, waveB: 2, levelB: 0.35, tuneB: 12, noise: 0.08, many: 5, spread: 20, wide: 1, cut: 4200, attack: 900, release: 1800, sustain: 0.85 }], ['dark', 'Under water', 'Deep, hardly moves', { waveA: 2, sub: 0.4, many: 4, spread: 18, cut: 480, res: 0.2, attack: 500, release: 1500, sustain: 1, lfo: 0.13, lfoCut: 0.9, lfoIn: 1 }], ['choir', 'Glass choir', 'Nearly voices', { waveA: 3, pulse: 0.3, waveB: 1, levelB: 0.5, many: 6, spread: 17, cut: 1900, res: 0.3, attack: 350, release: 900, sustain: 0.9, lfoPitch: 0.08, lfoIn: 600, filter: 0 }], ['strings', 'Evening strings', 'A small orchestra', { waveA: 2, many: 6, spread: 19, wide: 0.85, cut: 3600, attack: 190, release: 480, sustain: 0.9, lfoPitch: 0.07, lfo: 5.2, lfoIn: 500 }] ]),
  ...made('synth', 'Brass', [['horns', 'Highlife horns', 'Open with every note', { waveA: 2, many: 3, spread: 11, cut: 800, cutEnv: 2.6, fAttack: 45, fDecay: 420, fSustain: 0.5, attack: 18, sustain: 0.85, release: 130, lfoPitch: 0.06, lfoIn: 500 }], ['braam', 'Big horn', 'For an intro that scares', { waveA: 2, waveB: 2, levelB: 0.9, tuneB: -12, many: 7, spread: 24, cut: 500, cutEnv: 3.2, fAttack: 350, fDecay: 1600, fSustain: 0.3, drive: 0.45, attack: 60, sustain: 1, release: 900, level: -2 }]]),
  ...made('bass', '808', [
    ['808', 'Long 808', 'Deep, with a hit in front', { waveA: 0, drop: 18, dropMs: 45, cut: 9000, decay: 1900, sustain: 0, release: 220, mono: 1, glide: 0, drive: 0.12, touch: 0.3, level: 3, attack: 1 }], ['808hard', 'Torn 808', 'Loud on small speakers too', { waveA: 0, drop: 24, dropMs: 38, drive: 0.62, cut: 3800, decay: 1500, sustain: 0, release: 160, mono: 1, touch: 0.2, level: 0, attack: 1 }], ['808glide', 'Sliding 808', 'Drill: keys that touch slide', { waveA: 0, drop: 14, dropMs: 40, cut: 7000, decay: 2400, sustain: 0.25, release: 180, mono: 1, glide: 130, drive: 0.25, touch: 0.3, level: 2, attack: 1 }], ['short808', 'Short 808', 'Leaves room for the kick', { waveA: 0, drop: 20, dropMs: 30, decay: 420, sustain: 0, release: 90, mono: 1, drive: 0.15, touch: 0.3, level: 3, attack: 1, cut: 9000 }] ]),
  ...made('bass', 'Bass', [
    ['log', 'Log bass', 'The knock of amapiano', { waveA: 0, waveB: 0, tuneB: 12, fm: 0.14, levelB: 0.22, drop: 9, dropMs: 24, decay: 520, sustain: 0, release: 110, mono: 1, drive: 0.3, cut: 2600, cutEnv: 1.5, fDecay: 80, fSustain: 0, level: 2, attack: 1 }], ['finger', 'Finger bass', 'Round, like four strings', { waveA: 1, waveB: 2, levelB: 0.35, cut: 620, cutEnv: 1.9, fDecay: 160, fSustain: 0.1, decay: 900, sustain: 0.35, release: 90, mono: 1, sub: 0.25, level: 1 }], ['round', 'Round sub', 'Only felt', { waveA: 0, sustain: 1, attack: 6, release: 90, mono: 1, glide: 30, cut: 900, level: 3, touch: 0.2 }], ['reese', 'Dark reese', 'Two saws that fight', { waveA: 2, waveB: 2, levelB: 0.9, many: 2, spread: 32, cut: 720, res: 0.15, sustain: 1, release: 140, mono: 1, glide: 60, lfo: 0.3, lfoCut: 0.5, lfoIn: 1, sub: 0.4 }], ['house', 'House organ bass', 'Hollow and short', { waveA: 3, waveB: 0, levelB: 0.5, tuneB: 12, cut: 1300, decay: 280, sustain: 0.2, release: 70, mono: 1, level: 1 }], ['growl', 'Growl', 'Metal under a drop', { waveA: 2, waveB: 3, fm: 0.4, tuneB: 7, cut: 1100, res: 0.35, lfo: 6, lfoCut: 1.4, lfoIn: 1, sustain: 1, release: 100, mono: 1, drive: 0.5, level: -2 }] ]),
  ...made('keys', 'Piano', [['grand', 'Milli grand', 'Warm and close', { model: 0, bright: 0.5 }], ['bright', 'Stage grand', 'Cuts through a mix', { model: 0, bright: 0.85, knock: 0.6 }], ['felt', 'Felt piano', 'Soft, with the hammers', { model: 0, bright: 0.12, knock: 0.9, release: 260, wide: 0.7 }], ['electric', 'Milli electric', 'Sunday afternoon', { model: 1, bright: 0.5, shake: 0.35, shakeHz: 4.6 }], ['dirty', 'Dirty electric', 'Soul, a little broken', { model: 1, bright: 0.7, drive: 0.45, shake: 0.2 }]]),
  ...made('keys', 'Organ', [['church', 'Praise organ', 'For Sunday', { model: 2, bright: 0.75, shake: 0.18, shakeHz: 6.2, release: 90 }], ['soft', 'Quiet organ', 'Only the low pipes', { model: 2, bright: 0.15, shake: 0.1, shakeHz: 1.2, release: 160 }]]),
  ...made('keys', 'Plucked', [['clav', 'Milli clav', 'Short and funky', { model: 3, bright: 0.7, length: 0.35, release: 60 }], ['harp', 'Nylon', 'A guitar without a player', { model: 6, bright: 0.45, release: 350 }], ['marimba', 'Marimba', 'Warm wood', { model: 5, bright: 0.45, release: 400 }]]),
  ...made('keys', 'Bells', [['bells', 'Silver bells', 'Cold and long', { model: 4, bright: 0.55, length: 0.6, release: 900 }], ['box', 'Music box', 'Small and sad', { model: 7, bright: 0.5, release: 700 }]]),
];
export const readyIns = (id: string): Ins => JSON.parse(JSON.stringify((INSTRUMENTS.find((x) => x.id === id) ?? INSTRUMENTS[0]).ins)) as Ins;
export const ZONE: Omit<ZoneSpec, 'name'> = { low: 0, high: 127, root: 60, gainDb: 0, pan: 0, tune: 0, start: 0, end: 1, loop: false, reverse: false, attack: 1, hold: 0, release: 60, tone: 0, choke: 0 };
export const samplerOf = (asset: string, name: string, root: number): Ins => ({ kind: 'sampler', preset: '', name, knobs: {}, zones: [{ ...ZONE, name, asset, root }] });

// ---- Drums ----
/** All our drums, by what they are. */
export const DRUMS: { name: string; drums: [id: string, name: string][] }[] = [
  { name: 'Kicks', drums: [['kick', 'Kick'], ['kick-deep', 'Deep kick'], ['kick-hard', 'Hard kick'], ['kick-soft', 'Soft kick'], ['kick-house', 'House kick'], ['808', '808']] },
  { name: 'Snares and claps', drums: [['snare', 'Snare'], ['snare-fat', 'Fat snare'], ['snare-tight', 'Tight snare'], ['snare-trap', 'Trap snare'], ['clap', 'Clap'], ['clap-tight', 'Tight clap'], ['snap', 'Snap'], ['rim', 'Rim'], ['brush', 'Brush']] },
  { name: 'Hats and cymbals', drums: [['hat', 'Hat'], ['hat-tight', 'Tight hat'], ['hat-open', 'Open hat'], ['hat-pedal', 'Pedal hat'], ['ride', 'Ride'], ['crash', 'Crash']] },
  { name: 'Percussion', drums: [['shaker', 'Shaker'], ['shekere', 'Shekere'], ['tambourine', 'Tambourine'], ['conga-high', 'High conga'], ['conga-low', 'Low conga'], ['conga-slap', 'Conga slap'], ['talking', 'Talking drum'], ['bata', 'Bata'], ['udu', 'Udu'], ['log', 'Log drum'], ['agogo-high', 'High agogo'], ['agogo-low', 'Low agogo'], ['cowbell', 'Cowbell'], ['wood', 'Wood'], ['clave', 'Clave'], ['tom-high', 'High tom'], ['tom-low', 'Low tom']] },
  { name: 'Odd ones', drums: [['blip', 'Blip'], ['zap', 'Zap'], ['vinyl', 'Vinyl']] },
];
export const drumName = (id: string): string => DRUMS.flatMap((g) => g.drums).find((d) => d[0] === id)?.[1] ?? id;
export const PAD0 = 36, PADS = 16;
const hat = (id: string) => (id.startsWith('hat') ? 1 : 0);
export const padZone = (i: number, drum: string, x: Partial<ZoneSpec> = {}): ZoneSpec => ({ ...ZONE, name: drumName(drum), low: PAD0 + i, high: PAD0 + i, root: PAD0 + i, choke: hat(drum), drum, ...x });
const kit = (id: string, name: string, note: string, drums: string, tweak: Record<number, Partial<ZoneSpec>> = {}): ReadyIns => ({ id: `kit-${id}`, name, note, group: 'Kits', ins: { kind: 'drums', preset: `kit-${id}`, name, knobs: { touch: 0.8, kit: 1 }, zones: drums.split(' ').map((d, i) => padZone(i, d, tweak[i])) } });
/** Every kit has its kick, snare, hats and the rest at the same pads, so a beat can change its kit. */
export const KITS: ReadyIns[] = [
  kit('afro', 'Lagos kit', 'Rim, shekere, congas and a soft kick', 'kick-soft rim snap hat-tight hat-open clap shekere shaker conga-high conga-low talking log agogo-high agogo-low crash kick-deep'), kit('ama', 'Piano kit', 'Amapiano: log drum, shakers and air', 'kick-soft rim clap hat-tight hat-open snare-tight shaker shekere conga-high conga-low log log wood clave ride kick-deep', { 11: { name: 'Log drum, high', tune: 7 } }),
  kit('trap', 'Trap kit', '808, hard snare and quick hats', 'kick-hard snare-trap clap hat-tight hat-open rim 808 snap tom-high tom-low zap blip cowbell wood crash kick-deep'), kit('drill', 'Drill kit', 'Dry, cold and late', 'kick-hard snare-tight clap-tight hat-tight hat-open rim 808 snap conga-high tom-low wood clave blip shaker crash kick'),
  kit('boom', 'Dusty kit', 'Old records and boom bap', 'kick snare-fat rim hat hat-open clap hat-pedal shaker conga-high conga-low tom-low vinyl cowbell wood ride kick-deep', { 0: { tone: -0.12 }, 1: { tone: -0.1 }, 3: { tone: -0.18 } }), kit('house', 'House kit', 'Four on the floor', 'kick-house clap snare hat hat-open rim tambourine shaker conga-high conga-low tom-high cowbell clave wood crash ride'),
  kit('dance', 'Dancehall kit', 'Kick and rim that talk', 'kick-deep snare-tight rim hat-tight hat-open clap shaker tambourine conga-high conga-low conga-slap zap cowbell wood crash kick'), kit('live', 'Live kit', 'Like a band in church', 'kick snare rim hat hat-open clap hat-pedal tambourine tom-high tom-low brush shaker cowbell wood crash ride'),
];
/** A row of a ready beat: pad, and sixteen signs for a bar. x is a hit, o a soft one, X a loud one, 2 to 4 a quick roll. */
export interface ReadyBeat { id: string; name: string; note: string; group: string; words?: string; own?: boolean; kit: string; swing: number; rows: [number, string][]; part?: Part }
const beat = (id: string, name: string, note: string, group: string, kitId: string, swing: number, rows: [number, string][]): ReadyBeat => ({ id, name, note, group, kit: `kit-${kitId}`, swing, rows });
export const BEATS: ReadyBeat[] = [
  beat('afro1', 'Lagos bounce', 'Kick and rim in threes', 'Afrobeats', 'afro', 0.12, [[0, 'x..x..x.x..x..x.'], [1, '...x..x....x..x.'], [6, 'x.ox.ox.x.ox.ox.'], [3, 'o.x.o.x.o.x.o.x.'], [8, '..x....x..x.....'], [9, '.......x......x.']]),
  beat('afro2', 'Slow wine', 'Room for a voice', 'Afrobeats', 'afro', 0.15, [[0, 'x.....x.x.......|x.....x.x...x...'], [2, '....x.......x...'], [1, '......x....x..x.'], [7, 'xoxoxoxoxoxoxoxo'], [10, '..............x.|..........x...x.']]),
  beat('afro3', 'Shekere walk', 'Highlife in the percussion', 'Afrobeats', 'afro', 0.1, [[0, 'x...x...x...x...'], [6, 'x.xxx.xxx.xxx.xx'], [12, 'x..x..x...x.x...'], [13, '......x.....x...'], [8, '..x..x....x..x..'], [5, '....x.......x...']]),
  beat('ama1', 'Yano', 'Log drum and shakers', 'Amapiano', 'ama', 0.14, [[0, 'x...x...x...x...'], [6, 'o.xoo.xoo.xoo.xo'], [3, '..x...x...x...x.'], [10, 'x..x..x.....x.x.|x..x..x...x...xx'], [11, '..........x.....|......x.........'], [1, '....x..x....x...']]),
  beat('ama2', 'Late set', 'Hardly any kick', 'Amapiano', 'ama', 0.18, [[0, 'x.......x.......'], [7, 'x.oxx.oxx.oxx.ox'], [10, '...x..x....x..x.|...x..x.x.x...x.'], [2, '............x...'], [12, 'x..x..x.x..x..x.']]),
  beat('trap1', 'Midnight', 'Rolling hats, snare on three', 'Trap', 'trap', 0, [[0, 'x.....x...x.....|x.....x.....x.x.'], [6, 'x.....x...x.....|x.....x.........'], [1, '........X.......'], [3, 'x.x.x.x2x.x.x3x.|x.x.x2x.x.x.4.x.'], [4, '..............x.|................']]),
  beat('trap2', 'Half awake', 'Slow and heavy', 'Trap', 'trap', 0, [[0, 'x.........x.....|x..x............'], [6, 'x.........x.....|x..x............'], [1, '........X.......'], [2, '........x.......'], [3, 'xoxoxoxoxoxo2oxo'], [13, '......o.......o.']]),
  beat('drill1', 'Cold walk', 'The late snare of drill', 'Drill', 'drill', 0, [[0, 'x.....x....x....|x..x......x.....'], [6, 'x.....x....x....|x..x......x.....'], [1, '......X.......X.|......X........X'], [3, 'x..x..x.x..x..x.|x..x..x3x..x..2.'], [7, '..........x.....']]),
  beat('boom1', 'Corner store', 'Swings, dusty', 'Hip hop', 'boom', 0.42, [[0, 'x......x..x.....|x.x....x..x.....'], [1, '....X..o.o..X...'], [3, 'x.x.x.x.x.x.x.x.'], [4, '..............x.|................']]), beat('boom2', 'Lazy tape', 'Behind the beat', 'Hip hop', 'boom', 0.55, [[0, 'x.........x..x..|x..x......x.....'], [1, '....X.......X..o'], [3, 'x.x.x.x.x.x.xox.'], [7, '..o...o...o...o.'], [11, 'x...............']]),
  beat('house1', 'Four floor', 'House, straight on', 'House', 'house', 0.08, [[0, 'X...X...X...X...'], [1, '....x.......x...'], [4, '..x...x...x...x.'], [3, 'x.oxx.oxx.oxx.ox'], [8, '...x......x.....']]), beat('house2', 'Deep yard', 'Soft and rolling', 'House', 'house', 0.2, [[0, 'x...x...x...x...'], [5, '...x..x....x..x.'], [7, 'xoxoxoxoxoxoxoxo'], [4, '..x...x...x...x.'], [9, '.......x......x.']]),
  beat('dance1', 'Yard', 'Dancehall, three and three and two', 'Dancehall', 'dance', 0.06, [[0, 'x.....x.x.....x.'], [1, '...x..x....x..x.'], [3, 'x.x.x.x.x.x.x.x.'], [6, '..o...o...o...o.']]), beat('reggaeton', 'Hot sand', 'The dembow', 'Dancehall', 'dance', 0, [[0, 'x...x...x...x...'], [1, '...x..x....x..x.'], [3, 'x.x.x.x.x.x.x.x.'], [10, '......x.......x.']]),
  beat('gospel1', 'Praise break', 'Fast, with claps', 'Gospel', 'live', 0.1, [[0, 'x.x...x.x.x...x.'], [1, '....X.......X...'], [5, '....x.......x...'], [7, 'x.xxx.xxx.xxx.xx'], [4, '..............x.']]), beat('pop1', 'Plain pop', 'Nothing in the way', 'Pop', 'live', 0, [[0, 'x.......x.x.....'], [1, '....X.......X...'], [3, 'x.x.x.x.x.x.x.x.'], [14, 'x...............|................']]), beat('ballad', 'Slow dance', 'Six to a bar would cry too', 'Pop', 'live', 0.1, [[0, 'x.........x.....'], [2, '....x.......x...'], [3, 'x...x...x...x...'], [15, '........o.......']]),
];
export const BEAT_GROUPS = ['Afrobeats', 'Amapiano', 'Trap', 'Drill', 'Hip hop', 'House', 'Dancehall', 'Gospel', 'Pop'] as const;
const VEL: Record<string, number> = { x: 0.8, o: 0.45, X: 1, 2: 0.7, 3: 0.65, 4: 0.6 };
/** The notes of a ready beat, over so many bars. Each bar of a row may be another one, behind a |. */
export function beatNotes(x: ReadyBeat, bars: number, beats: number): PNote[] {
  const out: PNote[] = [];
  for (const [pad, text] of x.rows) { const turns = text.split('|'); for (let b = 0; b < bars; b++) { const row = turns[b % turns.length]; for (let s = 0; s < beats * 4; s++) { const c = row[s % 16], v = VEL[c]; if (!v) continue; const n = Number(c) || 1; for (let k = 0; k < n; k++) out.push({ at: b * beats + s / 4 + k / (4 * n), beats: 0.25 / n, note: PAD0 + pad, vel: Math.round(v * (k ? 0.85 : 1) * 100) / 100 }); } } }
  return inOrder(out);
}
export const inOrder = (notes: PNote[]): PNote[] => [...notes].sort((a, b) => a.at - b.at || a.note - b.note);
// ---- Steps of the drum machine: notes that lie on sixteenths ----
export const stepOf = (n: PNote): number => Math.floor(n.at * 4 + 0.02);
export const stepNotes = (p: Part, note: number, step: number): PNote[] => p.notes.filter((n) => n.note === note && stepOf(n) === step);
export function setStep(p: Part, note: number, step: number, vel: number, times = 1): Part { const rest = p.notes.filter((n) => n.note !== note || stepOf(n) !== step); return { ...p, notes: inOrder(vel <= 0 ? rest : [...rest, ...Array.from({ length: times }, (_, k): PNote => ({ at: step / 4 + k / (4 * times), beats: 0.25 / times, note, vel: Math.round(vel * (k ? 0.88 : 1) * 100) / 100 }))]) }; }
export const setBars = (p: Part, bars: number): Part => { const n = Math.max(1, Math.min(MOST_PART_BARS, bars)), old = p.bars * p.beats, end = n * p.beats, out = p.notes.filter((x) => x.at < end); if (old > 0) for (let from = old; from < end; from += old) for (const x of p.notes) if (x.at + from < end) out.push({ ...x, at: x.at + from }); return { ...p, bars: n, notes: inOrder(out) }; };

// ---- What helps the fingers ----
export const ARPS = ['Off', 'Up', 'Down', 'There and back', 'Random', 'As played', 'Together'] as const;
export const ARP_RATES = [{ name: '1/4', beats: 1 }, { name: '1/8', beats: 0.5 }, { name: '1/8 T', beats: 1 / 3 }, { name: '1/16', beats: 0.25 }, { name: '1/16 T', beats: 1 / 6 }, { name: '1/32', beats: 0.125 }] as const;
/** More notes for one key. `steps` of the scale, or `half` tones where there is no scale. */
export const STACKS = [{ id: '', name: 'Off', steps: [], half: [] }, { id: 'oct', name: 'Octave', steps: [7], half: [12] }, { id: 'fifth', name: 'Fifth', steps: [4], half: [7] }, { id: 'third', name: 'Third', steps: [2], half: [4] }, { id: 'triad', name: 'Chord', steps: [2, 4], half: [4, 7] }, { id: 'seven', name: 'Seventh', steps: [2, 4, 6], half: [4, 7, 11] }, { id: 'nine', name: 'Ninth', steps: [2, 4, 6, 8], half: [4, 7, 11, 14] }, { id: 'open', name: 'Open', steps: [4, 9], half: [7, 16] }] as const;
export const helps = (f: Fingers | undefined): boolean => !!f && (f.scale || !!f.chord || f.arp > 0);
export function helpText(f: Fingers | undefined, key: SongKey | undefined, bpm: number): string {
  if (!f || !helps(f)) return '';
  const own = notesOf(key), seven = own.length === 7, mask = (list: number[]) => list.reduce((m, n) => m | (1 << n), 0), scale = f.scale || (f.chord && seven) ? mask(own) : 4095, x = STACKS.find((s) => s.id === f.chord), list = x ? (seven ? x.steps : x.half) : [];
  return `${scale},${key?.root ?? 0},${seven ? 0 : 1},${f.arp},${Math.round((ARP_RATES[f.rate] ?? ARP_RATES[3]).beats * ((SAMPLE_RATE * 60) / bpm))},${f.octaves},${f.gate},${f.swing}:${list.join(',')}`;
}

// ---- For the engine ----
const n4 = (n: number) => String(Math.round(n * 1e4) / 1e4);
/** The instrument as the engine reads it, see instrument.h. `uri` says where a sound of the song lies. */
export function patchText(ins: Ins, uri: (asset: string) => string | undefined): string {
  const kind = ins.kind === 'keys' ? 1 : ins.kind === 'sampler' || ins.kind === 'drums' ? 2 : 0, knobs = `kind=${kind};${Object.entries(ins.knobs).filter(([k, v]) => k !== 'kind' && Number.isFinite(v)).map(([k, v]) => `${k}=${n4(v)};`).join('')}`;
  const rows = (ins.zones ?? []).flatMap((z) => { const from = z.drum ? `drum:${z.drum}` : z.asset ? uri(z.asset) : undefined; return from ? [`${z.low},${z.high},${z.root},${n4(z.gainDb <= -59.5 ? 0 : 10 ** (z.gainDb / 20))},${n4(z.pan)},${n4(z.tune)},${n4(z.start)},${n4(z.end)},${z.loop ? 1 : 0},${z.reverse ? 1 : 0},${n4(z.attack)},${n4(z.hold)},${n4(z.release)},${n4(z.tone)},${z.choke},${from}`] : []; });
  return kind === 2 ? [knobs, ...rows].join('\n') : knobs;
}
const dice = (n: number): number => { let h = Math.imul(n + 11, 668265263) >>> 0; h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };
/** So long the clip is, in frames, without what rings on behind it. */
export const partFrames = (p: Part, bpm = p.bpm): number => Math.round(p.bars * p.over * p.beats * ((SAMPLE_RATE * 60) / bpm));
/** The notes as rows: in time, with swing and with a human hand. Always the same for the same part. */
export function noteText(p: Part): string {
  const one = (SAMPLE_RATE * 60) / p.bpm, round = p.bars * p.beats, out: string[] = [];
  for (let r = 0; r < p.over; r++) p.notes.forEach((n, i) => {
    if (n.at >= round) return;
    const s = n.at * 4, late = Math.abs(s - Math.round(s)) < 0.02 && Math.round(s) % 2 === 1 ? p.swing * 0.125 : Math.floor(s) % 2 === 1 ? p.swing * 0.125 * (1 - (s - Math.floor(s))) : 0, a = dice(i * 3 + r * 7919), b = dice(i * 3 + 1 + r * 7919), off = (a - 0.5) * p.human * 0.03 * SAMPLE_RATE;
    out.push(`${Math.max(0, Math.round((r * round + n.at + late) * one + off))},${Math.max(240, Math.round(Math.min(n.beats, round * (p.over - r) - n.at) * one))},${n.note},${n4(Math.max(0.05, Math.min(1, n.vel * (1 + (b - 0.5) * p.human * 0.5))))};`);
  });
  return out.join('');
}
export const assetsIn = (ins: Ins): string[] => (ins.zones ?? []).flatMap((z) => (z.asset ? [z.asset] : []));
export const soundPart = (x: unknown): x is Part => { const p = x as Part, ok = (...n: unknown[]) => n.every((y) => typeof y === 'number' && Number.isFinite(y)); return !!p && !!p.ins && typeof p.ins.kind === 'string' && typeof p.ins.name === 'string' && !!p.ins.knobs && Object.values(p.ins.knobs).every((v) => ok(v)) && (p.ins.zones === undefined || (Array.isArray(p.ins.zones) && p.ins.zones.length <= 64 && p.ins.zones.every((z) => z && ok(z.low, z.high, z.root, z.gainDb, z.pan, z.tune, z.start, z.end, z.attack, z.hold, z.release, z.tone, z.choke)))) && Array.isArray(p.notes) && p.notes.length <= MOST_NOTES && p.notes.every((n) => n && ok(n.at, n.beats, n.note, n.vel) && n.at >= 0 && n.beats > 0 && n.note >= 0 && n.note < 128) && ok(p.bars, p.over, p.swing, p.human, p.bpm, p.beats) && p.bars >= 1 && p.bars <= 64 && p.over >= 1 && p.over <= 64 && p.bpm > 0 && p.beats >= 1; };
export const newPart = (p: Project, ins: Ins, notes: PNote[] = [], bars = 2): Part => ({ ins, notes, bars, over: 1, swing: 0, human: 0, bpm: tempoOf(p), beats: beatsPerBar(p), ...(p.key ? { key: p.key } : {}) });
// ---- What was played live ----
/** Keys that went down and up, in frames of the song, as notes from a bar on. `late`: how much later than heard they arrive. */
export function fromPlayed(rows: { on: boolean; note: number; vel: number; frame: number }[], from: number, one: number, late: number): PNote[] {
  const open = new Map<number, { frame: number; vel: number }>(), out: PNote[] = [];
  for (const r of rows) { const f = r.frame - late - from; if (r.on) { if (open.has(r.note)) end(r.note, f); open.set(r.note, { frame: f, vel: r.vel }); } else end(r.note, f); }
  function end(note: number, f: number) { const o = open.get(note); if (!o) return; open.delete(note); const at = Math.max(0, o.frame / one); out.push({ at: Math.round(at * 960) / 960, beats: Math.max(0.0625, Math.round(((f - o.frame) / one) * 960) / 960), note, vel: Math.round(o.vel * 100) / 100 }); }
  const last = rows[rows.length - 1]; if (last) for (const note of [...open.keys()]) end(note, last.frame - late - from + one / 2);
  return inOrder(out);
}
/** Onto the lines, `strength` of the way. A note that is played twice at one place is one. */
export function quantise(notes: PNote[], step: number, strength: number): PNote[] { const seen = new Set<string>(); return inOrder(notes.map((n) => ({ ...n, at: Math.max(0, Math.round((n.at + (Math.round(n.at / step) * step - n.at) * strength) * 960) / 960) }))).filter((n) => { const k = `${n.note}/${n.at}`; if (seen.has(k)) return false; seen.add(k); return true; }); }
