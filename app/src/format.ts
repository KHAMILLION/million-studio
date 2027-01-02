// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

// The Million Studio project format. This file is the reference
// implementation of docs/PROJECT_FORMAT.md. It knows nothing about React
// Native, Android or the audio engine.

import { blended } from './effects.ts';
import { engineLanes, tuneMoves, wholeOf, type EngineLane } from './lanes.ts';
import type { KeysMade } from './keys.ts';
import { chordText } from './chords.ts';
import { assetsIn, soundPart, type Part as PlayedPart } from './parts.ts';
import { soundPlan, type SlicesMade } from './slicer.ts';
import type { Warped } from './warp.ts';
import { masterChain } from './master.ts';
import { editsText, keyOf, sungUri, tuneText } from './tune.ts';
import { engineTimes } from './timefx.ts';

export const FORMAT = 'million-studio-project';
export const FORMAT_VERSION = '0.17.0';
export const SAMPLE_RATE = 48000;
export const TICKS_PER_BEAT = 960;

export interface Effect {
  id: string;
  type: string; // "million.eq", ...
  version: number; // so an old song keeps its sound when an effect improves
  enabled: boolean;
  params: Record<string, number>; // real units: dB, Hz, ms
  key?: string; // the track a compressor or a gate listens to. Left out: its own
}
/** How a line goes on from a point to the next one, see curves.ts. */
export type Curve = 'linear' | 'hold' | 'bend' | 'smooth' | 'stairs' | 'pulse' | 'wave';
export interface AutomationPoint { frame: number; value: number; curve: Curve; amount?: number } // `amount`: how strong a bend is, -1 to 1, or how many stairs, pulses or waves
export interface AutomationLane { target: string; points: AutomationPoint[] } // "gainDb", "pan", "effects/<id>/<param>", "effects/<id>/on", "tune/<knob>", "sends/<track id>"
/** A movement that follows the tempo: one round takes `beats`, and goes `depth` of the whole way of the knob. See blocks.ts. */
export interface Movement { wave: 'sine' | 'triangle' | 'square' | 'ramp' | 'fall' | 'pump' | 'steps' | 'random'; beats: number; depth: number; /** To both sides of where the knob stands, or only below or above it. */ from: 'around' | 'below' | 'above'; /** -1 begins low or left, 1 high or right. */ first: number; smooth: number; seed?: number; /** Heights of eight steps, 0 to 1. */ steps?: number[]; /** -1 dies away, 1 grows. */ grow?: number }
/** Automation that lies on a clip. `start` counts from the beginning of the clip, and the points from `start`. Without a `length` it is as long as the clip. */
export interface AutoBlock { id: string; target: string; clip: string; start: number; length?: number; points: AutomationPoint[]; /** Left out: the points count. */ move?: Movement; /** So many frames, and then the points again. */ round?: number; /** How far inside a round it begins. */ turn?: number; off?: boolean; /** Blocks with the same one change together. */ link?: string; name?: string }
/** How a fade runs. Soft is loud early, as two sounds that cross over need it. Slow stays quiet for long. Smooth has no corner at either end. */
export const FADE_SHAPES = ['straight', 'soft', 'slow', 'smooth'] as const;
export type FadeShape = (typeof FADE_SHAPES)[number];
export const shapeNumber = (x: FadeShape | undefined): number => Math.max(0, FADE_SHAPES.indexOf(x ?? 'straight'));
/** How loud a fade is after a share `x` of its way from silence. The same as in the engine. */
export const fadeAt = (x: number, shape: number): number => (shape === 1 ? Math.sin((x * Math.PI) / 2) : shape === 2 ? x * x : shape === 3 ? x * x * (3 - 2 * x) : x);
export interface AudioClip {
  id: string;
  type: 'audio';
  asset: string;
  startFrame: number; // position in the song
  sourceStartFrame: number; // position inside the recording
  lengthFrames: number;
  gainDb: number;
  fadeInFrames: number;
  fadeOutFrames: number;
  fadeInShape?: FadeShape; fadeOutShape?: FadeShape; // left out: straight
  group?: string; // the take group this clip was made from
}
/** One recording of a part. `atFrame` is where the first sample of its file lies in the song; it can be negative. */
export interface Take { id: string; name: string; asset: string; atFrame: number }
/** From `startFrame` on, this take is heard, until the next part begins. An empty `take` is silence. */
export interface Part { startFrame: number; take: string }
/**
 * Several takes of the same part, one under the other. Only the chosen ones
 * are heard. The track's clips with this group's id are made from it, so a
 * program that knows nothing about takes still plays the right sound.
 */
export interface TakeGroup {
  id: string;
  startFrame: number;
  lengthFrames: number;
  gainDb: number;
  fadeInFrames: number;
  fadeOutFrames: number;
  fadeInShape?: FadeShape; fadeOutShape?: FadeShape;
  takes: Take[];
  parts: Part[];
}
export interface LyricSection { id: string; kind: string; name: string; text: string }
export interface Note { tick: number; lengthTicks: number; pitch: number; velocity: number } // pitch 0-127, velocity 1-127
export interface MidiClip {
  id: string;
  type: 'midi';
  startTick: number;
  lengthTicks: number;
  notes: Note[];
  controls: { tick: number; controller: number; value: number }[];
}
/** One note placed by hand: MIDI, or null to leave it as it was sung. Frames and pitch are those of the first recording. */
export interface TuneEdit { asset: string; from: number; to: number; note: number | null }
/** Pitch correction of a voice. The recording itself is never changed. */
export interface Tune {
  on: boolean;
  style: string; // "classic", "hard", "deep"... see STYLES in tune.ts
  level: number; // 0 to 1, the one knob: from hardly touched to the hardest tuning
  // Everything from here on is advanced tuning.
  amount: number; // 0 to 1, how far each note goes to its place
  humanize: number; // 0 to 1, long notes are held less strictly
  vibrato: number; // cents
  tone: number; // semitones, a deeper or brighter voice at the same pitch
  voices: string[]; // more harmonies beside those of the style: "up3", "down8", "double"...
  voicesDb: number; // all harmonies, against how the style has them
  only?: string; // this track is one voice of the style ("lead", "layer0"...) or one harmony, and leaves the others out
  edits: TuneEdit[];
}
/** Mastering. `lufs` is how loud the mix was without it, and `mix` the sign of that mix, see mixSign. */
export interface Finish { on: boolean; color: string; amount: number; lufs: number; mix: string; /** Every step set by itself. Without it the colour says what happens. */ suite?: Suite }
export interface SuiteStep { id: 'tone' | 'glue' | 'heat' | 'width' | 'loud'; on: boolean; params: Record<string, number> }
/** `lift`: how much louder the steps before the last one make this mix, measured, in dB. */
export interface Suite { steps: SuiteStep[]; lift: number }
/** The key of the song, or of one track. `scale` "own" takes the notes from the list, 0 is C. */
export interface SongKey { root: number; scale: string; notes?: number[]; cents?: number }
/** A part of a track that goes to a shared effect, after its own volume. */
export interface Send { to: string; gainDb: number; before?: boolean; off?: boolean } // `before`: it ignores the volume of the track
/** A part of the song on the ruler. Parts never lie on each other, and there may be room between them. */
export interface SongPart { id: string; name: string; startFrame: number; lengthFrames: number }
/** A play with time on the song, see timefx.ts. `track` is empty for the whole song, `step` counts in beats. */
export interface TimeFx { id: string; track: string; kind: string; startFrame: number; lengthFrames: number; step: number; smooth: number; mix: number }
/** The mixer as it stood at a moment, see snapshots.ts. */
/** Another order of the same song. The one that is open has nothing in `held`, because it is the song itself. */
export interface SongOrder { id: string; name: string; held?: { tracks: { id: string; clips: (AudioClip | MidiClip)[]; takeGroups: TakeGroup[]; automation: AutomationLane[]; blocks?: AutoBlock[] }[]; parts?: SongPart[]; timeFx?: TimeFx[]; lines: AutomationLane[] } }
export interface SnapshotTrack { mods?: Mod[]; /** Since 0.16: what it is, so a group or a shared effect that was deleted can come back, where it goes, and its lines. */ type?: Track['type']; name?: string; color?: string; out?: string; outOff?: boolean; sends?: Send[]; automation?: AutomationLane[]; /** Since 0.17. `sound`: what its clip began with, so that it finds its place again. */ blocks?: (AutoBlock & { sound?: [string, number] })[]; id: string; gainDb: number; pan: number; mute: boolean; solo: boolean; effects: Effect[]; effectsOff?: boolean; blend?: number; preset?: { id: string; edited?: boolean }; tune?: Tune }
export interface Snapshot { id: string; name: string; note?: string; at: string; master: { gainDb: number; finish?: Finish; automation?: AutomationLane[]; mods?: Mod[] }; tracks: SnapshotTrack[] }
/** What was set by hand for Vocal Align: a word of this track that belongs to a word of the lead, and places that stay as they were sung. Both are places in the recordings, so they go along with their clips. */
export interface AlignMarks { pins: { guide: Spot; voice: Spot }[]; leave: { asset: string; from: number; to: number }[] }
/** A moment in a recording. */
export interface Spot { asset: string; at: number }
export interface Track {
  id: string;
  type: 'audio' | 'midi' | 'group' | 'shared'; // the last two have no clips: others play into a group, or give a part to a shared effect
  role: 'voice' | 'beat' | 'other'; // tells an instrumental from an acapella
  name: string;
  color?: string; // "#4DA3FF". Left out: our green
  input?: string; // the microphone this track is sung into: "phone", "earphones", "usb". Left out: the one from the settings
  gainDb: number;
  pan: number;
  mute: boolean;
  solo: boolean;
  safe?: boolean; // still heard while other tracks play alone
  instrument?: { type: string; params: Record<string, number> };
  effects: Effect[];
  key?: SongKey; // the key this track is tuned to. Left out: the key of the song
  tune?: Tune;
  effectsOff?: boolean;
  preset?: { id: string; edited?: boolean }; // where the effects came from, and whether they were changed since
  blend?: number; // 0 to 1, how much of all effects together is heard. Left out: all of it
  automation: AutomationLane[];
  mods?: Mod[]; // what moves its knobs by itself
  blocks?: AutoBlock[]; // automation that lies on its clips
  out?: string; // the group it plays into. Left out: the whole song
  outOff?: boolean; // it goes nowhere but into its shared effects
  align?: AlignMarks;
  sends?: Send[];
  clips: (AudioClip | MidiClip)[];
  takeGroups: TakeGroup[];
}
/**
 * How a sound was made from another one: `length` frames from `from`, with the
 * pitch, speed, direction and noise changed. The first recording is kept, so a
 * change can always be changed again without losing quality.
 */
export interface Origin { asset: string; from: number; length: number; semitones: number; speed: number; reverse: boolean; denoise: number }
/** A voice that was put onto another one. `from` is the frame of the first recording its sound begins with, `guide` the track it follows. */
export interface Aligning { asset: string; from: number; guide: string; timing: number; pitch: number; loudness: number }
/** The chords of the song. Places in beats. See chords.ts. */
export interface SongChord { id: string; at: number; beats: number; /** 0 is C. */ root: number; /** '' is major, 'm' minor, then '7', 'm7' and so on. */ kind: string }
export interface SongChords { list: SongChord[]; /** The voice is tuned to notes that fit the chord. */ tune: boolean; /** Harmonies sing the notes of the chord. */ voices: boolean; /** Phrases from Play on Keys take the chords of the song. */ keys: boolean }
/** Something that moves knobs by itself. See mods.ts. */
export interface Mod { id: string; name?: string; kind: 'wave' | 'steps' | 'random' | 'follow' | 'macro'; on: boolean; /** A place in RATES. */ rate: number; wave: 'sine' | 'tri' | 'saw' | 'fall' | 'square' | 'duck'; phase: number; steps: number[]; smooth: number; seed: number; /** The track it listens to, '' is its own. */ from: string; sense: number; attack: number; release: number; /** Of a macro. */ value: number; knobs: { target: string; /** -1 to 1, of the whole way of the knob. */ depth: number }[] }
export interface Asset {
  id: string;
  file: string; // inside the project folder, always with "/"
  kind: 'import' | 'recording';
  name: string;
  channels: number;
  frames: number;
  sampleRate: number;
  bpm?: number; // its own tempo, when one was found
  origin?: Origin;
  keys?: KeysMade; // it was played on keys, and can be opened there again
  slices?: SlicesMade; // it was cut into pads, and can be opened there again
  part?: PlayedPart; // notes on an instrument, and can be opened again
  warp?: Warped; // its hits were moved. It leads back to the first sound
  aligned?: Aligning; // it counts as a recording of its own, and can lead back to the first one
}
export interface Project {
  format: typeof FORMAT;
  formatVersion: string;
  id: string;
  title: string;
  cover?: string; // a square JPEG inside the project folder
  createdAt: string;
  modifiedAt: string;
  sampleRate: number;
  ticksPerBeat: number;
  tempoMap: { tick: number; bpm: number }[];
  timeSignatures: { tick: number; numerator: number; denominator: number }[];
  key?: SongKey;
  chords?: SongChords;
  master: { gainDb: number; effects: Effect[]; automation: AutomationLane[]; finish?: Finish; mods?: Mod[] };
  assets: Asset[];
  tracks: Track[];
  lyrics: LyricSection[];
  parts?: SongPart[];
  orders?: SongOrder[]; // try-outs: the same song in other orders, see arrange.ts
  timeFx?: TimeFx[];
  snapshots?: Snapshot[];
  settings: Record<string, unknown>;
}

export class FormatError extends Error {}

let counter = 0;
export function newId(prefix: string): string {
  counter = (counter + 1) % 1296;
  return `${prefix}_${Date.now().toString(36)}${counter.toString(36).padStart(2, '0')}${Math.floor(Math.random() * 46656).toString(36).padStart(3, '0')}`;
}

export function createProject(title: string, now = new Date()): Project {
  return {
    format: FORMAT, formatVersion: FORMAT_VERSION, id: newId('p'), title,
    createdAt: now.toISOString(), modifiedAt: now.toISOString(),
    sampleRate: SAMPLE_RATE, ticksPerBeat: TICKS_PER_BEAT,
    tempoMap: [{ tick: 0, bpm: 120 }], timeSignatures: [{ tick: 0, numerator: 4, denominator: 4 }],
    master: { gainDb: 0, effects: [], automation: [] },
    assets: [], tracks: [], lyrics: [], settings: {},
  };
}

export function newTrack(name: string, type: Track['type'] = 'audio', role: Track['role'] = 'other'): Track {
  return { id: newId('t'), type, role, name, gainDb: 0, pan: 0, mute: false, solo: false, effects: [], automation: [], clips: [], takeGroups: [] };
}

// ---- Reading ----

type Json = Record<string, any>;

/** Each step turns one older version into the next. Never edit a released step. */
const MIGRATIONS: { from: string; to: string; run: (p: Json) => void }[] = [
  {
    from: '0.1.0', to: '0.2.0',
    run(p) {
      // 0.1 was a published draft: tempo list called "tempo", clip positions
      // in ticks, volume called "volumeDb", no ids on clips or effects.
      p.tempoMap = p.tempo ?? [{ tick: 0, bpm: 120 }];
      delete p.tempo;
      p.ticksPerBeat ??= 960;
      p.id ??= newId('p');
      p.createdAt ??= new Date(0).toISOString();
      p.modifiedAt ??= p.createdAt;
      p.timeSignatures ??= [{ tick: 0, numerator: 4, denominator: 4 }];
      p.master ??= { gainDb: 0, effects: [], automation: [] };
      p.settings ??= {};
      for (const a of p.assets ?? []) {
        a.kind ??= 'import'; a.name ??= a.file; a.sampleRate ??= p.sampleRate; a.frames ??= 0;
      }
      for (const t of p.tracks ?? []) {
        t.gainDb = t.volumeDb ?? 0; delete t.volumeDb;
        t.mute ??= false; t.solo ??= false; t.automation ??= []; t.effects ??= [];
        for (const e of t.effects) { e.id ??= newId('fx'); e.enabled ??= true; }
        for (const c of t.clips ?? []) {
          c.id ??= newId('c'); c.type ??= 'audio';
          c.startFrame = tickToFrame(c.startTick ?? 0, p.tempoMap, p.ticksPerBeat, p.sampleRate); delete c.startTick;
          c.sourceStartFrame = c.sourceStartSample ?? 0; delete c.sourceStartSample;
          c.lengthFrames = c.lengthSamples ?? 0; delete c.lengthSamples;
          c.fadeInFrames = Math.round(((c.fadeInMs ?? 0) * p.sampleRate) / 1000); delete c.fadeInMs;
          c.fadeOutFrames = Math.round(((c.fadeOutMs ?? 0) * p.sampleRate) / 1000); delete c.fadeOutMs;
          c.gainDb ??= 0;
        }
      }
    },
  },
  {
    from: '0.2.0', to: '0.3.0',
    run(p) {
      // 0.3 adds lyrics, take groups and what a track is for.
      p.lyrics ??= [];
      const kinds = new Map((p.assets ?? []).map((a: Json) => [a.id, a.kind]));
      for (const t of p.tracks ?? []) {
        t.takeGroups ??= [];
        const used = (t.clips ?? []).map((c: Json) => kinds.get(c.asset));
        t.role ??= used.includes('recording') ? 'voice' : used.includes('import') ? 'beat' : 'other';
      }
    },
  },
  // 0.4 adds covers, the tempo of a sound and how a changed sound was made. All of them may be left out.
  { from: '0.3.0', to: '0.4.0', run() {} },
  // 0.5 adds one switch for all effects of a track, which may be left out.
  { from: '0.4.0', to: '0.5.0', run() {} },
  // 0.6 adds the key of the song and pitch correction, both of which may be left out.
  { from: '0.5.0', to: '0.6.0', run() {} },
  // 0.7 has one knob and a style by name, where 0.6 had a speed and loose settings.
  {
    from: '0.6.0', to: '0.7.0',
    run(p) {
      for (const t of p.tracks ?? []) {
        const x = t.tune;
        if (!x || typeof x !== 'object') continue;
        const { speed = 35, voicesDb = -8, ...rest } = x, has = (...v: string[]) => String(x.voices ?? []) === String(v), take = (style: string, level: number, more: Json = {}) => { t.tune = { ...rest, style, level, humanize: 0, vibrato: 0, tone: 0, voices: [], voicesDb: 0, ...more }; };
        if (has('up3', 'up5', 'down4', 'down8')) take('choir', 0.88);
        else if (has('double', 'down8') && speed === 0) take('robot', 1);
        else if (has('down8') && x.tone < 0) take('deep', 0.88);
        else if (has('up8') && x.tone > 0) take('high', 0.88);
        else if (has('up3')) take('duet', 0.88);
        else take('classic', speed === 0 ? 1 : speed === 35 && x.amount === 1 ? 0.88 : Math.round(100 * (1 - Math.pow(Math.min(300, speed) / 300, 1 / 2.6))) / 100, { humanize: speed === 35 ? 0 : x.humanize, vibrato: x.vibrato, tone: x.tone, voices: x.voices ?? [], voicesDb: Math.min(12, voicesDb + 8) });
      }
    },
  },
  // 0.8 adds mastering and the amount of an effect preset, both of which may be left out.
  { from: '0.7.0', to: '0.8.0', run() {} },
  // 0.9 lets a track have any effects in any order, with one blend over all of them. Before, every voice
  // carried four that were switched off, and the amount of a preset was already worked into its settings.
  {
    from: '0.8.0', to: '0.9.0',
    run(p) {
      for (const t of p.tracks ?? []) {
        if (t.preset) t.preset = { id: t.preset.id, edited: true };
        if (!t.effectsOff && Array.isArray(t.effects) && !t.effects.some((e: Json) => e.enabled)) { t.effects = []; delete t.preset; }
      }
    },
  },
  // 0.10 adds a colour and a microphone for each track, and lyrics without a label. All of them may be left out.
  { from: '0.9.0', to: '0.10.0', run() {} },
  // 0.11 adds groups, shared effects, listening to another track, and the parts of a song. All of them may be left out.
  { from: '0.10.0', to: '0.11.0', run() {} },
  // 0.12 lets a clip go on in silence behind its sound.
  { from: '0.11.0', to: '0.12.0', run() {} },
  // 0.13 gives a track a key of its own, which may be left out, and every part of the song an end. Before, a part went on until the next one.
  {
    from: '0.12.0', to: '0.13.0',
    run(p) {
      if (!Array.isArray(p.parts)) return;
      const all = p.parts.filter((x: Json) => Number.isSafeInteger(x?.startFrame)).sort((a: Json, b: Json) => a.startFrame - b.startFrame), meter = p.timeSignatures?.[0], bar = (48000 * 60 * (meter?.numerator ?? 4)) / (p.tempoMap?.[0]?.bpm ?? 120);
      const end = Math.max(0, ...(p.tracks ?? []).flatMap((t: Json) => (t.clips ?? []).map((c: Json) => (c.startFrame ?? 0) + (c.lengthFrames ?? 0))));
      all.forEach((x: Json, i: number) => { x.lengthFrames ??= Math.max(1, Math.round((all[i + 1]?.startFrame ?? Math.max(end, x.startFrame + 4 * bar)) - x.startFrame)); });
      p.parts = all;
    },
  },
  // 0.14 adds plays with time, snapshots of the mix, voices that follow another one, tracks that are safe from solo, and more shapes for lines. All of them may be left out.
  { from: '0.13.0', to: '0.14.0', run() {} },
  { from: '0.14.0', to: '0.15.0', run() {} },
  // 0.16 adds lines of the whole song, shares that ignore the volume or rest, marks for Vocal Align, the plan of a played clip,
  // ways and lines in mix snapshots, and other orders of the song. All of them may be left out.
  { from: '0.15.0', to: '0.16.0', run() {} },
  // 0.17 adds automation that lies on a clip. What older songs have stays as it is.
  { from: '0.16.0', to: '0.17.0', run() {} },
];

export function tickToFrame(tick: number, tempo: { tick: number; bpm: number }[], ticksPerBeat = TICKS_PER_BEAT, rate = SAMPLE_RATE): number {
  let seconds = 0;
  for (let i = 0; i < tempo.length; i++) {
    const from = tempo[i].tick;
    if (tick <= from && i > 0) break;
    const to = i + 1 < tempo.length ? Math.min(tick, tempo[i + 1].tick) : tick;
    seconds += ((to - from) / ticksPerBeat) * (60 / tempo[i].bpm);
  }
  return Math.round(seconds * rate);
}

const parts = (v: string) => v.split('.').map(Number);

/**
 * Opens a project file. Anything this version does not understand is kept
 * exactly as it was, so saving never destroys a newer app's work.
 */
export function parseProject(text: string): { project: Project; warnings: string[] } {
  let p: Json;
  try { p = JSON.parse(text); } catch { throw new FormatError('The project file is damaged and cannot be read'); }
  if (!p || typeof p !== 'object' || p.format !== FORMAT) throw new FormatError('This is not a Million Studio project');
  if (typeof p.formatVersion !== 'string' || !/^\d+\.\d+\.\d+$/.test(p.formatVersion)) throw new FormatError('The project has no valid version');
  const warnings: string[] = [];
  for (const m of MIGRATIONS) if (p.formatVersion === m.from) { m.run(p); p.formatVersion = m.to; }
  const [major, minor] = parts(p.formatVersion), [ourMajor, ourMinor] = parts(FORMAT_VERSION);
  if (major > ourMajor) throw new FormatError('This project was made by a newer Million Studio. Please update the app');
  if (major < ourMajor || minor < ourMinor) throw new FormatError(`Version ${p.formatVersion} projects cannot be opened`);
  if (minor > ourMinor) warnings.push('This project was made by a newer version. Some parts may not play here, but they are kept.');
  validate(p);
  return { project: p as Project, warnings };
}

function validate(p: Json): void {
  const bad = (what: string): never => { throw new FormatError(`The project file is damaged: ${what}`); };
  const num = (v: unknown, what: string, min = -Infinity, max = Infinity) => {
    if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) bad(what);
  };
  const int = (v: unknown, what: string, min = 0) => { num(v, what, min, Number.MAX_SAFE_INTEGER); if (!Number.isInteger(v)) bad(what); };
  const fades = (x: Json) => { for (const v of [x.fadeInShape, x.fadeOutShape]) if (v !== undefined && !FADE_SHAPES.includes(v)) bad('the shape of a fade'); };
  const list = (v: unknown, what: string): Json[] => (Array.isArray(v) ? v : bad(what));
  const unique = (seen: Set<string>, v: unknown, what: string) => {
    if (typeof v !== 'string' || !v || seen.has(v)) bad(what);
    seen.add(v as string);
  };
  if (typeof p.title !== 'string') bad('title');
  if (p.sampleRate !== SAMPLE_RATE) bad('sampleRate');
  int(p.ticksPerBeat, 'ticksPerBeat', 1);
  const tempo = list(p.tempoMap, 'tempoMap');
  if (!tempo.length || tempo[0].tick !== 0) bad('tempoMap');
  tempo.forEach((t, i) => { int(t.tick, 'tempo tick', i ? tempo[i - 1].tick + 1 : 0); num(t.bpm, 'bpm', 1, 1000); });
  list(p.timeSignatures, 'timeSignatures');
  const inKey = (k: Json) => {
    int(k?.root, 'key'); if (k.root > 11 || typeof k.scale !== 'string') bad('key');
    if (k.notes !== undefined) for (const n of list(k.notes, 'key notes')) { int(n, 'key note'); if ((n as unknown as number) > 11) bad('key note'); }
    if (k.cents !== undefined) num(k.cents, 'tuning', -100, 100);
  };
  if (p.key !== undefined) inKey(p.key);
  const effects = (v: unknown, where: string) => {
    const ids = new Set<string>();
    for (const e of list(v, `${where} effects`)) {
      unique(ids, e.id, 'effect id');
      if (typeof e.type !== 'string' || typeof e.enabled !== 'boolean') bad(`${where} effect`);
      if (e.key !== undefined && typeof e.key !== 'string') bad(`${where} effect`);
      for (const [k, x] of Object.entries(e.params ?? bad('effect params'))) num(x, `effect setting ${k}`);
    }
  };
  const lanes = (v: unknown, where: string) => {
    for (const l of list(v, `${where} automation`)) {
      if (typeof l.target !== 'string') bad('automation target');
      let last = -1;
      for (const pt of list(l.points, 'automation points')) { int(pt.frame, 'automation frame', last + 1); num(pt.value, 'automation value'); if (pt.amount !== undefined) num(pt.amount, 'automation curve', -64, 64); last = pt.frame; }
    }
  };
  const blocks = (v: unknown, where: string) => {
    if (v === undefined) return;
    const ids = new Set<string>();
    for (const b of list(v, `${where} automation blocks`)) {
      unique(ids, b.id, 'automation block');
      if (typeof b.target !== 'string' || typeof b.clip !== 'string' || (b.link !== undefined && typeof b.link !== 'string') || (b.name !== undefined && typeof b.name !== 'string') || (b.off !== undefined && typeof b.off !== 'boolean')) bad('automation block');
      num(b.start, 'automation block', -1e12, 1e12); if (b.length !== undefined) int(b.length, 'automation block', 1); if (b.round !== undefined) int(b.round, 'automation block', 1); if (b.turn !== undefined) int(b.turn, 'automation block');
      let last = -Infinity;
      for (const q of list(b.points, 'automation points')) { num(q.frame, 'automation frame', -1e12, 1e12); num(q.value, 'automation value'); if (q.amount !== undefined) num(q.amount, 'automation curve', -64, 64); if (q.frame <= last) bad('automation frame'); last = q.frame; }
      if (b.move !== undefined) { const m = b.move ?? bad('movement'); if (!['sine', 'triangle', 'square', 'ramp', 'fall', 'pump', 'steps', 'random'].includes(m.wave) || !['around', 'below', 'above'].includes(m.from)) bad('movement'); num(m.beats, 'movement', 0.05, 256); num(m.depth, 'movement', 0, 1); num(m.first, 'movement', -1, 1); num(m.smooth, 'movement', 0, 1); if (m.seed !== undefined) num(m.seed, 'movement'); if (m.steps !== undefined) { for (const x of list(m.steps, 'movement steps')) num(x, 'movement step', 0, 1); if (m.steps.length !== 8) bad('movement steps'); } if (m.grow !== undefined) num(m.grow, 'movement', -1, 1); }
    }
  };
  if (!p.master) bad('master');
  num(p.master.gainDb, 'master volume', -200, 24);
  effects(p.master.effects, 'master');
  const mods = (v: unknown, where: string): void => {
    if (v === undefined) return;
    const ids = new Set<string>();
    for (const m of list(v, `${where} movements`)) {
      unique(ids, m.id, 'movement');
      if (!['wave', 'steps', 'random', 'follow', 'macro'].includes(m.kind) || typeof m.on !== 'boolean' || typeof m.wave !== 'string' || typeof m.from !== 'string') bad('movement');
      int(m.rate, 'movement'); num(m.phase, 'movement', 0, 1); num(m.smooth, 'movement', 0, 1); num(m.seed, 'movement'); num(m.sense, 'movement', 0, 1); num(m.attack, 'movement', 0, 10000); num(m.release, 'movement', 0, 10000); num(m.value, 'movement', 0, 1);
      if (list(m.steps, 'movement steps').some((x) => typeof x !== 'number' || !Number.isFinite(x)) || m.steps.length > 32) bad('movement steps');
      for (const k of list(m.knobs, 'movement knobs')) { if (typeof k.target !== 'string') bad('movement knob'); num(k.depth, 'movement knob', -1, 1); }
    }
  };
  if (p.chords !== undefined) { const ids = new Set<string>(); let end = 0; for (const c of list(p.chords?.list, 'chords')) { unique(ids, c.id, 'chord'); num(c.at, 'chord', 0, 1e6); num(c.beats, 'chord', 0.01, 1e5); int(c.root, 'chord'); if (c.root > 11 || typeof c.kind !== 'string' || c.at < end - 1e-6) bad('chord'); end = c.at + c.beats; } for (const k of ['tune', 'voices', 'keys'] as const) if (typeof p.chords[k] !== 'boolean') bad('chords'); }
  lanes(p.master.automation, 'master'); mods(p.master.mods, 'master');
  if (p.master.finish !== undefined) { const f = p.master.finish ?? bad('mastering'); if (typeof f.on !== 'boolean' || typeof f.color !== 'string' || typeof f.mix !== 'string') bad('mastering'); num(f.amount, 'mastering amount', 0, 1); num(f.lufs, 'mix loudness', -200, 30); if (f.suite !== undefined) { num(f.suite?.lift, 'mastering', -60, 60); const ids = new Set<string>(); for (const x of list(f.suite.steps, 'mastering steps')) { unique(ids, x.id, 'mastering step'); if (!['tone', 'glue', 'heat', 'width', 'loud'].includes(x.id) || typeof x.on !== 'boolean' || !x.params || Object.values(x.params).some((n) => typeof n !== 'number' || !Number.isFinite(n))) bad('mastering step'); } if (f.suite.steps.length !== 5 || f.suite.steps[4].id !== 'loud') bad('mastering steps'); } }
  // A shared project must never reach outside its own folder.
  const inside = (v: unknown, what: string) => { if (typeof v !== 'string' || !v || /^[/\\]|^[a-z]+:|\\|(^|\/)\.\.?(\/|$)|\0/i.test(v)) bad(what); };
  if (p.cover !== undefined) inside(p.cover, 'cover');
  const assets = new Map<string, Json>(), assetIds = new Set<string>();
  for (const a of list(p.assets, 'assets')) {
    unique(assetIds, a.id, 'asset id');
    inside(a.file, 'asset file');
    if (a.bpm !== undefined) num(a.bpm, 'asset tempo', 1, 1000);
    int(a.frames, 'asset length'); int(a.channels, 'asset channels', 1);
    assets.set(a.id, a);
  }
  for (const a of assets.values()) if (a.origin !== undefined) {
    const o = a.origin ?? bad('asset origin');
    if (!assets.has(o.asset) || assets.get(o.asset)!.origin || typeof o.reverse !== 'boolean') bad('asset origin');
    int(o.from, 'origin start'); int(o.length, 'origin length', 1); num(o.semitones, 'transpose', -24, 24); num(o.speed, 'speed', 0.25, 4); num(o.denoise, 'denoise', 0, 1);
  }
  for (const a of assets.values()) if (a.keys !== undefined) {
    const k = a.keys ?? bad('played sound');
    num(k.root, 'played sound', 0, 127); num(k.bpm, 'played sound', 1, 1000);
    if (k.piece && (typeof k.piece.asset !== 'string' || typeof k.piece.name !== 'string')) bad('played sound');
    if (!k.plan || typeof k.plan.pattern !== 'string' || list(k.plan.chords, 'played sound').some((c) => !Array.isArray(c) || c.some((n) => typeof n !== 'number')) || ![k.plan.step, k.plan.length, k.plan.times, k.plan.dice].every((n) => Number.isFinite(n))) bad('played sound');
  }
  for (const a of assets.values()) if (a.slices !== undefined) {
    const k = a.slices ?? bad('sliced sound');
    if (!k.piece || typeof k.piece.asset !== 'string' || typeof k.piece.name !== 'string' || !soundPlan(k.plan)) bad('sliced sound');
    num(k.bpm, 'sliced sound', 1, 1000); num(k.piece.from, 'sliced sound', 0, 1e12); num(k.piece.length, 'sliced sound', 1, 1e12);
  }
  for (const a of assets.values()) if (a.part !== undefined) { if (!soundPart(a.part) || assetsIn(a.part.ins).some((x) => !assets.has(x) || x === a.id)) bad('part'); }
  for (const a of assets.values()) if (a.warp !== undefined) {
    const w = a.warp ?? bad('warped sound');
    if (!assets.has(w.asset) || w.asset === a.id || assets.get(w.asset)!.warp || !['voice', 'beats', 'song', 'tape'].includes(w.kind)) bad('warped sound');
    int(w.from, 'warped sound'); int(w.length, 'warped sound', 1); num(w.bpm, 'warped sound', 1, 1000); if (w.beat !== undefined) num(w.beat, 'warped sound', 1, 1000);
    let at = -1, to = -1;
    for (const m of list(w.marks, 'warped sound')) { int(m.at, 'warped sound'); int(m.to, 'warped sound'); if (m.at <= at || m.to <= to) bad('warped sound'); at = m.at; to = m.to; }
  }
  for (const a of assets.values()) if (a.aligned !== undefined) {
    const o = a.aligned ?? bad('aligned voice');
    if (!assets.has(o.asset) || o.asset === a.id || assets.get(o.asset)!.aligned || typeof o.guide !== 'string') bad('aligned voice');
    int(o.from, 'aligned voice'); num(o.timing, 'aligned voice', 0, 1); num(o.pitch, 'aligned voice', 0, 1); num(o.loudness, 'aligned voice', 0, 1);
  }
  if (p.timeFx !== undefined) { const ids = new Set<string>(); for (const x of list(p.timeFx, 'time effects')) { unique(ids, x.id, 'time effect'); if (typeof x.track !== 'string' || typeof x.kind !== 'string') bad('time effect'); int(x.startFrame, 'time effect'); int(x.lengthFrames, 'time effect', 1); num(x.step, 'time effect', 0.01, 64); num(x.smooth, 'time effect', 0, 1); num(x.mix, 'time effect', 0, 1); } }
  if (p.snapshots !== undefined) { const ids = new Set<string>(); for (const x of list(p.snapshots, 'snapshots')) { unique(ids, x.id, 'snapshot'); if (typeof x.name !== 'string' || typeof x.at !== 'string' || !x.master || (x.note !== undefined && typeof x.note !== 'string')) bad('snapshot'); if (x.master.automation !== undefined) lanes(x.master.automation, 'snapshot'); num(x.master.gainDb, 'snapshot', -200, 24); for (const t of list(x.tracks, 'snapshot')) { if (typeof t.id !== 'string' || typeof t.mute !== 'boolean' || typeof t.solo !== 'boolean') bad('snapshot'); num(t.gainDb, 'snapshot', -200, 24); num(t.pan, 'snapshot', -1, 1); effects(t.effects, 'snapshot'); if (t.automation !== undefined) lanes(t.automation, 'snapshot'); if (t.sends !== undefined) for (const s of list(t.sends, 'snapshot')) { if (typeof s.to !== 'string') bad('snapshot'); num(s.gainDb, 'snapshot', -200, 24); } if (t.type !== undefined && !['audio', 'midi', 'group', 'shared'].includes(t.type)) bad('snapshot'); } } }
  for (const l of list(p.lyrics, 'lyrics')) if (typeof l.id !== 'string' || typeof l.kind !== 'string' || typeof l.name !== 'string' || typeof l.text !== 'string') bad('lyrics');
  if (p.parts !== undefined) { const ids = new Set<string>(); let last = -1; for (const x of list(p.parts, 'song parts')) { unique(ids, x.id, 'song part'); if (typeof x.name !== 'string') bad('song part'); int(x.startFrame, 'song part', last + 1); int(x.lengthFrames, 'song part', 1); last = x.startFrame + x.lengthFrames - 1; } }
  if (p.orders !== undefined) {
    const ids = new Set<string>();
    if (list(p.orders, 'song orders').filter((x) => !x.held).length !== 1) bad('song order');
    for (const x of p.orders!) {
      unique(ids, x.id, 'song order');
      if (typeof x.name !== 'string') bad('song order');
      // What waits is checked as if it were open.
      if (x.held) { const { orders: _o, parts: _p, timeFx: _t, ...rest } = p, held = x.held, kept = list(held.tracks, 'song order'); validate({ ...rest, tracks: p.tracks.flatMap((t: Json) => { const k = kept.find((q: Json) => q.id === t.id); return k ? [{ ...t, clips: k.clips, takeGroups: k.takeGroups, automation: k.automation, blocks: k.blocks }] : []; }), ...(held.parts ? { parts: held.parts } : {}), ...(held.timeFx ? { timeFx: held.timeFx } : {}), master: { ...p.master, automation: held.lines } } as Project); }
    }
  }
  const trackIds = new Set<string>(), clipIds = new Set<string>();
  for (const t of list(p.tracks, 'tracks')) {
    unique(trackIds, t.id, 'track id');
    if (!['voice', 'beat', 'other'].includes(t.role)) bad('track role');
    if (typeof t.name !== 'string' || typeof t.mute !== 'boolean' || typeof t.solo !== 'boolean') bad('track');
    if (t.safe !== undefined && typeof t.safe !== 'boolean') bad('track');
    if (t.color !== undefined && (typeof t.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(t.color))) bad('track colour');
    if (t.key !== undefined) inKey(t.key);
    if (t.input !== undefined && typeof t.input !== 'string') bad('track microphone');
    if (t.effectsOff !== undefined && typeof t.effectsOff !== 'boolean') bad('track effects switch');
    if (t.preset !== undefined) { if (typeof t.preset?.id !== 'string' || (t.preset.edited !== undefined && typeof t.preset.edited !== 'boolean')) bad('effect preset'); }
    if (t.blend !== undefined) num(t.blend, 'effect blend', 0, 1);
    if (t.tune !== undefined) {
      const x = t.tune ?? bad('pitch correction');
      if (typeof x.on !== 'boolean' || typeof x.style !== 'string' || (x.only !== undefined && typeof x.only !== 'string')) bad('pitch correction');
      num(x.level, 'tuning level', 0, 1); num(x.amount, 'retune strength', 0, 1); num(x.humanize, 'humanize', 0, 1); num(x.vibrato, 'vibrato', 0, 200); num(x.tone, 'voice tone', -12, 12); num(x.voicesDb, 'harmony volume', -60, 12);
      for (const v of list(x.voices, 'harmonies')) if (typeof v !== 'string') bad('harmony');
      for (const e of list(x.edits, 'placed notes')) { if (typeof e.asset !== 'string') bad('placed note'); int(e.from, 'placed note', Number.MIN_SAFE_INTEGER); int(e.to, 'placed note', e.from + 1); if (e.note !== null) num(e.note, 'placed note', -24, 151); }
    }
    num(t.gainDb, 'track volume', -200, 24); num(t.pan, 'pan', -1, 1);
    if ((t.out !== undefined && typeof t.out !== 'string') || (t.outOff !== undefined && typeof t.outOff !== 'boolean')) bad('track group');
    if (t.align !== undefined) { for (const x of list(t.align?.pins, 'align marks')) for (const q of [x.guide, x.voice]) { if (typeof q?.asset !== 'string') bad('align mark'); int(q.at, 'align mark'); } for (const x of list(t.align.leave, 'align marks')) { if (typeof x.asset !== 'string') bad('align mark'); int(x.from, 'align mark'); int(x.to, 'align mark', x.from + 1); } }
    if (t.sends !== undefined) for (const s of list(t.sends, 'track shares')) { if (typeof s.to !== 'string' || (s.before !== undefined && typeof s.before !== 'boolean') || (s.off !== undefined && typeof s.off !== 'boolean')) bad('track share'); num(s.gainDb, 'track share', -200, 24); }
    effects(t.effects, 'track'); lanes(t.automation, 'track'); mods(t.mods, 'track'); blocks(t.blocks, 'track');
    for (const g of list(t.takeGroups, 'take groups')) {
      unique(clipIds, g.id, 'take group id');
      int(g.startFrame, 'take group start'); int(g.lengthFrames, 'take group length'); num(g.gainDb, 'take group volume', -200, 24); int(g.fadeInFrames, 'fade in'); int(g.fadeOutFrames, 'fade out'); fades(g);
      const takes = new Set<string>();
      for (const k of list(g.takes, 'takes')) { unique(takes, k.id, 'take id'); if (typeof k.name !== 'string' || !assets.has(k.asset)) bad('take refers to missing audio'); int(k.atFrame, 'take position', Number.MIN_SAFE_INTEGER); }
      let last = -1;
      for (const q of list(g.parts, 'take parts')) { int(q.startFrame, 'take part', last + 1); if (q.take !== '' && !takes.has(q.take)) bad('take part'); last = q.startFrame; }
    }
    for (const c of list(t.clips, 'clips')) {
      unique(clipIds, c.id, 'clip id');
      if (c.type === 'audio') {
        if (!assets.has(c.asset)) bad('clip refers to missing audio');
        int(c.startFrame, 'clip start'); int(c.sourceStartFrame, 'clip source'); int(c.lengthFrames, 'clip length');
        num(c.gainDb, 'clip volume', -200, 24); int(c.fadeInFrames, 'fade in'); int(c.fadeOutFrames, 'fade out'); fades(c);
      } else if (c.type === 'midi') {
        int(c.startTick, 'clip start'); int(c.lengthTicks, 'clip length');
        for (const n of list(c.notes, 'notes')) { int(n.tick, 'note'); int(n.lengthTicks, 'note length'); num(n.pitch, 'pitch', 0, 127); num(n.velocity, 'velocity', 1, 127); }
      }
    }
  }
}

// ---- Writing ----

/** `now` null: the song did not change, only its name or cover, so it keeps its place among the others. */
export function serialiseProject(p: Project, now: Date | null = new Date()): string {
  const out = now ? { ...p, modifiedAt: now.toISOString() } : p;
  const text = JSON.stringify(out, null, 2) + '\n';
  parseProject(text); // never save something that could not be opened again
  return text;
}

// ---- Handing a project to the engine ----

export const dbToGain = (db: number) => (db <= -100 ? 0 : Math.pow(10, db / 20));
const ENGINE_EFFECTS = new Set(['eq', 'compressor', 'delay', 'reverb', 'limiter', 'deesser', 'gate', 'heat', 'drive', 'motion', 'wide', 'voice', 'muffle', 'smash', 'shimmer', 'stack', 'rattle', 'chop', 'backwards', 'lofi', 'pingpong', 'tape', 'slap', 'twin', 'taps', 'drift', 'room', 'plate', 'hall', 'spring', 'crush', 'rotary', 'ring', 'punch', 'bands'].map((x) => `million.${x}`));
/** The effects of a track as they are heard, with its blend in them. */
export const engineEffects = (t: Track, p?: Project): EngineEffect[] => t.effects.map((e) => ({ type: e.type, enabled: e.enabled && !t.effectsOff, params: blended(e, t.blend ?? 1), ...(e.key && p ? { key: p.tracks.findIndex((x) => x.id === e.key) } : {}) }));
/** `key`: the place of the track it listens to, -1 or left out is its own. */
export interface EngineEffect { type: string; enabled: boolean; params: Record<string, number>; key?: number }
/** Where a track goes, by places in the list of tracks. -1 is the whole song. */
export const engineRoute = (p: Project, t: Track): { out: number; sends: { to: number; gain: number; before?: boolean }[] } => ({ out: t.outOff ? -2 : t.out ? p.tracks.findIndex((x) => x.id === t.out) : -1, sends: (t.sends ?? []).map((s) => ({ to: p.tracks.findIndex((x) => x.id === s.to), gain: s.off ? 0 : dbToGain(s.gainDb <= -59.95 ? -200 : s.gainDb), ...(s.before ? { before: true } : {}) })) });
/** What was placed by hand in a clip, and how the autotune knobs move over it. */
/** For the tuner: notes placed by hand | knobs that move | chords that change. */
export const clipEdits = (p: Project, t: Track, c: AudioClip, a: Asset): string => { if (!t.tune) return ''; const moves = tuneMoves(t, c, p), chords = chordText(p, keyOf(p, t), c); return editsText(t, a) + (moves || (chords ? '|' : '')) + (chords ? `|${chords}` : ''); };

export interface EngineSong {
  masterGain: number;
  bpm: number;
  beatsPerBar: number;
  click: number; // metronome volume, 0 is off
  tracks: {
    gain: number; pan: number; mute: boolean; solo: boolean;
    tune: string; // see parseTune in million/pitch.h, empty is off
    clips: { uri: string; start: number; sourceStart: number; length: number; gain: number; fadeIn: number; fadeOut: number; inShape: number; outShape: number; sung: string; edits: string }[];
    effects: EngineEffect[];
    kind: 'audio' | 'group' | 'shared';
    out: number; sends: { to: number; gain: number; before?: boolean }[];
    lanes: EngineLane[];
    safe: boolean;
    times: string; // see parseTimeFx in million/timefx.h
  }[];
  master: { type: string; enabled: boolean; params: Record<string, number> }[]; // on the whole song
  masterLanes: EngineLane[];
}

export const tempoOf = (p: Project) => p.tempoMap[0].bpm;
export const beatsPerBar = (p: Project) => p.timeSignatures[0]?.numerator ?? 4;

/** `skipped` names what is in the project but cannot be heard yet. */
export function toEngineSong(p: Project, assetUri: (a: Asset) => string): { song: EngineSong; skipped: string[] } {
  const skipped = new Set<string>();
  const assets = new Map(p.assets.map((a) => [a.id, a]));
  if (p.master.effects.some((e) => e.enabled)) skipped.add('effects on the whole song');
  const tracks = p.tracks.map((t) => {
    if (t.clips.some((c) => c.type !== 'audio')) skipped.add('MIDI');
    for (const e of t.effects) if (!ENGINE_EFFECTS.has(e.type)) skipped.add(`the effect "${e.type}"`);
    return {
      gain: dbToGain(t.gainDb), pan: t.pan, mute: t.mute, solo: t.solo, tune: tuneText(p, t),
      clips: t.clips.filter((c): c is AudioClip => c.type === 'audio').map((c) => ({
        uri: assetUri(assets.get(c.asset)!), sung: t.tune ? sungUri(assets.get(c.asset)!, assetUri(assets.get(c.asset)!)) : '', edits: clipEdits(p, t, c, assets.get(c.asset)!), start: c.startFrame, sourceStart: c.sourceStartFrame, length: c.lengthFrames,
        gain: dbToGain(c.gainDb), fadeIn: c.fadeInFrames, fadeOut: c.fadeOutFrames, inShape: shapeNumber(c.fadeInShape), outShape: shapeNumber(c.fadeOutShape),
      })),
      effects: engineEffects(t, p), kind: t.type === 'group' || t.type === 'shared' ? t.type : 'audio' as const, ...engineRoute(p, t), lanes: engineLanes(p, t), safe: !!t.safe, times: engineTimes(p, t),
    };
  });
  return { song: { masterGain: dbToGain(p.master.gainDb), bpm: tempoOf(p), beatsPerBar: beatsPerBar(p), click: 0, tracks, master: masterChain(p.master.finish), masterLanes: engineLanes(p, wholeOf(p)) }, skipped: [...skipped] };
}
