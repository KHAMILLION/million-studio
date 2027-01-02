// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { requireNativeModule } from 'expo';

import type { EngineEffect, EngineSong } from './format';
import type { EngineLane } from './lanes';

// Typed access to the C++ engine. The screen never talks to it directly.
const native = requireNativeModule('MillionEngine');

export interface Reply { ok: boolean; error: string }
export interface Take extends Reply { path: string; frames: number; startFrame: number; delayMs: number; lostFrames: number }
export interface Shared { uri: string; name: string; type: string }
export interface Imported extends Reply { frames: number; channels: number; decoder: 'mp3' | 'wav' | 'android' }
export interface Encoded extends Reply { frames: number; bytes: number; encoder: string }
export interface Alignment extends Reply { match: number; lagFrames: number; framesA: number; framesB: number }
export interface Exported extends Reply { frames: number; clippedSamples: number; peak: number }
export interface DelayResult extends Reply { ms: number; spreadMs: number; found: number }
export interface TempoFound extends Reply { bpm: number; clarity: number; firstSound: number }
/** `reduction`: how far it turned down, in dB. Two hex digits for each value: 48 tones from -90 to 0 dB, and 96 pairs of left and right. */
export interface Seen { fresh: boolean; reduction: number; peak: number; /** The highest before and after it. */ in: number; out: number; bands: string; sides: string }
/** How a mix is made up: four ranges against the whole in dB, the sides against the middle, and how far its peaks stand out. */
export interface ToneFound extends Reply { lufs: number; low: number; body: number; clear: number; air: number; sides: number; punch: number }
export interface HitAt { at: number; strength: number }
/** `root` -1: no chord is heard there. */
export interface ChordHeard { beat: number; beats: number; root: number; kind: string; sure: number }
export const WARP_KINDS = ['voice', 'beats', 'song', 'tape'] as const;
export type WarpKind = typeof WARP_KINDS[number];
/** What a finished mix is written as. `to` 0 is the end of the song. */
export interface Form { rate: 44100 | 48000; channels: 1 | 2; bits: 16 | 24 | 32; from: number; to: number; normalise: boolean }
export interface Finished extends Reply { frames: number; gainDb: number }
export type InputKind = 'phone' | 'earphones' | 'usb';
export interface Input { id: number; kind: InputKind; name: string }
/** `trueDb`: the highest point of the wave, also between the samples. */
export interface Loudness extends Reply { lufs: number; peakDb: number; trueDb: number }
export interface WavInfo extends Reply { frames: number; channels: number; sampleRate: number; bits: number }
export interface Status {
  state: 'stopped' | 'playing' | 'recording' | 'measuring' | 'ended' | 'deviceLost';
  position: number; outputPeak: number; inputPeak: number;
  missedFrames: number; xruns: number; load95: number; loadMax: number; delayMs: number;
  recordingFailed: boolean; interrupted: boolean;
  api: string; burst: number; buffer: number; lowLatency: boolean; exclusive: boolean; inputDevice: number;
}
export interface DeviceInfo {
  maker: string; model: string; android: string; api: number; cores: number;
  memoryMb: number; freeMemoryMb: number; lowMemoryDevice: boolean; freeStorageMb: number;
  lowLatencyFeature: boolean; nativeBurst: string; nativeRate: string;
  headphones: 'none' | 'wired' | 'bluetooth';
}

export type Level = 'basic' | 'standard' | 'fast';
export const LEVELS: Record<Level, { tracks: number; bursts: number; prefetchMs: number; bits: number; about: string }> = {
  basic: { tracks: 12, bursts: 6, prefetchMs: 2000, bits: 16, about: 'Largest buffer and 12 tracks. For phones with 2 to 3 GB of memory' },
  standard: { tracks: 24, bursts: 3, prefetchMs: 1000, bits: 24, about: 'Medium buffer and 24 tracks. Right for most phones' },
  fast: { tracks: 32, bursts: 2, prefetchMs: 500, bits: 24, about: 'Smallest buffer and 32 tracks. For strong phones' },
};
export function suggestedLevel(d: DeviceInfo): Level {
  if (d.lowMemoryDevice || d.memoryMb < 3300) return 'basic';
  return d.memoryMb < 6500 ? 'standard' : 'fast';
}

const read = async <T extends Reply>(reply: Promise<string>): Promise<T> => {
  const r = JSON.parse(await reply) as T;
  if (!r.ok) throw new Error(r.error || 'The audio engine reported a problem');
  return r;
};

const laneText = (lanes: EngineLane[]): string => lanes.map((l) => `${l.target} ${l.points}\n`).join('');

/** A key that went down or up, in frames of the song. */
export interface PlayedKey { on: boolean; note: number; vel: number; frame: number }
const craft = <T extends Reply>(kind: string, source: string, target: string, numbers: number[], list = '', step = 0) => read<T>(native.craft(kind, source, target, JSON.stringify({ numbers: numbers.map(Math.round), step, list })));

// Orders that open, load, start or end the sound wait for each other here. Android
// would run them side by side, and a start could overtake the end before it.
let orders: Promise<unknown> = Promise.resolve();
const inTurn = <T>(order: () => Promise<T>): Promise<T> => { const mine = orders.then(order); orders = mine.catch(() => {}); return mine; };

let writes: Promise<unknown> = Promise.resolve();
/** Runs something when everything that was being written is written. */
export function afterWrites<T>(work: () => T | Promise<T>): Promise<T> { const mine = writes.then(work); writes = mine.catch(() => {}); return mine; }

export const engine = {
  deviceInfo: (): DeviceInfo => JSON.parse(native.deviceInfo()),
  status: (): Status => JSON.parse(native.status()),
  setLevel: (l: Level) => inTurn(() => read<Reply>(native.setPerformance(LEVELS[l].tracks, LEVELS[l].bursts, LEVELS[l].prefetchMs, LEVELS[l].bits))),
  setSong: (s: EngineSong) => inTurn(() => read<Reply>(native.setSong(JSON.stringify(s)))),
  play: (from = 0) => inTurn(() => read<Reply>(native.play(from))),
  /** Counts in first, then the song and the recording start together at `from`. With `rounds` the part of setLoop comes round again and again meanwhile. */
  record: (uri: string, from = 0, countInBars = 0, rounds = false) => inTurn(() => read<Reply>(native.record(uri, from, countInBars, rounds))),
  // A take can be partly damaged and still worth keeping, so no exception here.
  stop: (): Promise<Take> => inTurn(async () => JSON.parse(await native.stop()) as Take),
  setEffectEnabled: (track: number, effect: number, on: boolean): boolean => native.setEffectEnabled(track, effect, on),
  /** A turned knob, heard at once while playing. Track -1 is the whole song. */
  setEffectParams: (track: number, effect: number, params: Record<string, number>): boolean => native.setEffectParams(track, effect, Object.entries(params).map(([k, v]) => `${k}=${v.toFixed(5)};`).join('')),
  /** Another chain of effects for a track, heard without a gap while playing. */
  setEffects: (track: number, chain: EngineEffect[], lanes: EngineLane[]): Promise<boolean> => native.setEffects(track, chain.map((e) => `${e.type} ${e.enabled ? 1 : 0}${e.key ?? -1} ${Object.entries(e.params).map(([k, v]) => `${k}=${v.toFixed(5)};`).join('')}\n`).join(''), laneText(lanes)),
  /** Other lines on the knobs of a track, heard at once while playing. */
  setLanes: (track: number, lanes: EngineLane[]): boolean => native.setLanes(track, laneText(lanes)),
  /** While a finger is on a knob, its line rests. '' lets go. */
  holdKnob: (track: number, target: string): boolean => native.holdKnob(track, target),
  /** The group a track plays into (-1 is the whole song) and its shares of shared effects. */
  setRoute: (track: number, out: number, sends: { to: number; gain: number; before?: boolean }[]): boolean => native.setRoute(track, out, sends.map((s) => `${s.to},${s.gain.toFixed(5)}${s.before ? ',1' : ''};`).join('')),
  /** The track a compressor or a gate listens to, -1 is its own. */
  setKey: (track: number, effect: number, other: number): boolean => native.setKey(track, effect, other),
  /** Looks at one effect while it plays. Track -2 is nothing. */
  watchEffect: (track: number, effect: number): void => native.watchEffect(track, effect),
  seen: (): Seen => JSON.parse(native.seen()),
  /** How much of one processor core an effect needs on this phone, 0 to 1. */
  effectCost: (type: string): Promise<number> => native.effectCost(type),
  /** The tuner: opens the microphone until stop() or play(). */
  /** Who sings hears the microphone through the effects of a track. 0 is off. */
  setMouth: (gain: number, track: number): void => native.setMouth(gain, track),
  /** Only the microphone is heard, until stop(). */
  rehearse: () => inTurn(() => read<Reply>(native.rehearse())),
  listenStart: () => inTurn(() => read<Reply>(native.listenStart())),
  /** The note right now, 0 is none. */
  listen: (): { hz: number; level: number; peak: number } => JSON.parse(native.listen()),
  /** How loud the mix is without mastering. */
  measureMix: (s: EngineSong, /** With the effects on the whole song. */ whole = false) => read<Loudness>(native.measureMix(JSON.stringify(s), whole)),
  setTrackGain: (track: number, gain: number): boolean => native.setTrackGain(track, gain),
  setTrackMute: (track: number, on: boolean): boolean => native.setTrackMute(track, on),
  setTrackPan: (track: number, pan: number): boolean => native.setTrackPan(track, pan),
  setTrackSolo: (track: number, on: boolean): boolean => native.setTrackSolo(track, on),
  /** Still heard while other tracks play alone. */
  setTrackSafe: (track: number, on: boolean): boolean => native.setTrackSafe(track, on),
  /** Plays with time on a track, heard at once while playing. See engineTimes. */
  setTimes: (track: number, times: string): boolean => native.setTimes(track, times),
  /** The sound of the metronome, by its number in CLICKS. */
  setClickSound: (sound: number): void => native.setClickSound(sound),
  /** One bar of the metronome while nothing plays. stop() ends it. */
  hearClick: (volume: number, bpm: number, beatsPerBar: number) => inTurn(() => read<Reply>(native.hearClick(volume, bpm, beatsPerBar))),
  /** Loudness and highest sample of every second of the song, in dB. Shares its progress with an export. */
  measureLevels: async (s: EngineSong): Promise<Loudness & { seconds: { lufs: number; peakDb: number }[] }> => {
    const r = await read<Loudness & { loud: string; peak: string }>(native.measureLevels(JSON.stringify(s))), list = (t: string) => t.split(',').filter(Boolean).map((x) => Number(x) / 10), peaks = list(r.peak);
    return { ...r, seconds: list(r.loud).map((lufs, i) => ({ lufs, peakDb: peaks[i] ?? -100 })) };
  },
  /** Puts one voice onto another, word for word, into a new file. Shares its progress and its end with treat(). */
  alignVoice: (job: { guide: { uri: string; start: number; source: number; length: number; gain: number }[]; voice: string; start: number; source: number; length: number; timing: number; pitch: number; loudness: number; pins?: string; leave?: string }, target: string) => read<Reply & { frames: number; before: number; found: boolean; moved: number; most: number }>(native.alignVoice(JSON.stringify(job), target)),
  setMasterGain: (gain: number): boolean => native.setMasterGain(gain),
  /** Metronome volume, 0 is off. It is made inside the engine, on the beat. */
  setClick: (volume: number): boolean => native.setClick(volume),
  /** Repeats this part while playing, from the next play() on. 0, 0 is off. */
  setLoop: (from: number, to: number): void => native.setLoop(Math.round(from), Math.round(to)),
  /** While playing: from here on the song follows `scrubTo`. It keeps its pitch, forwards and in reverse. play() ends it. */
  scrubStart: (from: number) => inTurn(() => read<Reply>(native.scrubStart(Math.round(from)))),
  /** A finger lies on the playing song and may move it: everything is made ready beside the sound, so it follows at once. */
  scrubReady: (from: number): Promise<void> => native.scrubReady(Math.round(from)),
  /** Where the pictures of the song stand. `runs`: the song goes on from there by itself. `busy`: a finger is at it. */
  songAt: (frame: number, runs: boolean, busy: boolean): void => native.songAt(frame, runs, busy),
  songGlide: (from: number, to: number, ms: number, curve: number): void => native.songGlide(from, to, ms, curve),
  songZoom: (pointsASecond: number): void => native.songZoom(pointsASecond),
  /** One more moment of the running take, as a height from 0 to 1. Less than 0 forgets all. */
  songSung: (frame: number, height: number): void => native.songSung(frame, height),
  /** For the app's own test: pictures drawn, the slowest one in ms, and the longest wait between two while the song moved. */
  songStats: (): { drawn: number; slowest: number; longest: number } => JSON.parse(native.songStats()),
  scrubTo: (frame: number): void => native.scrubTo(Math.max(0, Math.round(frame))),
  /** Which track the meter listens to, -1 is the whole song. */
  setMeter: (track: number): void => native.setMeter(track),
  /** The highest levels since the last call, 0 to 1 and above, and the loudness of the last 400 ms in LUFS. */
  levels: (): { left: number; right: number; loudness: number; over: boolean } => JSON.parse(native.levels()),
  clearOver: (): void => native.clearOver(),
  /** The highest level of every track since the last call, two hex digits each, from -60 to 0 dB. */
  trackPeaks: (): string => native.trackPeaks(),
  /** The microphones that can be used right now. */
  inputs: (): Input[] => JSON.parse(native.inputs()),
  /** 0 lets Android choose. */
  setInputDevice: (id: number): void => native.setInputDevice(id),
  /** How fast a sound is, in beats per minute. `bpm` is 0 when it has no steady beat. */
  tempo: (wav: string) => read<TempoFound>(native.tempo(wav)),
  /** Finds the notes of a recording and keeps them in `target`. Takes a moment, once for each recording. */
  findPitch: (wav: string, target: string) => read<Reply>(native.findPitch(wav, target)),
  pitchProgress: (): number => native.pitchProgress(),
  /** What was sung and what it becomes, for drawing. */
  notes: (sung: string, tune: string, edits: string) => read<Reply & { notes: string; sung: string; result: string }>(native.notes(sung, tune, edits)),
  /** Another tuning for a track, heard at once while playing. One text of placed notes for each clip. */
  setTune: (track: number, tune: string, edits: string[]): Promise<boolean> => native.setTune(track, tune, edits.map((e) => `${e}\n`).join('')),
  /** The key of a song. `clarity` is 0 when there is nothing to go by, and `cents` its distance from A = 440 Hz. */
  findKey: (wav: string) => read<Reply & { root: number; minor: boolean; clarity: number; cents: number }>(native.findKey(wav)),
  /** From a voice alone, out of its found notes. `clarity` 0: it does not say, as with rap. */
  findSungKey: (notes: string) => read<Reply & { root: number; minor: boolean; clarity: number; cents: number }>(native.findSungKey(notes)),
  measureDelay: (): Promise<DelayResult> => inTurn(async () => JSON.parse(await native.measureDelay()) as DelayResult),
  importAudio: (source: string, destination: string) => read<Imported>(native.importAudio(source, destination)),
  inspectWav: (uri: string) => read<WavInfo>(native.inspectWav(uri)),
  exportWav: (s: EngineSong, uri: string, bits: 16 | 24 | 32) => read<Exported>(native.exportWav(JSON.stringify(s), uri, bits)),
  encodeM4a: (wav: string, uri: string, bitrate = 192000) => read<Encoded>(native.encodeM4a(wav, uri, bitrate)),
  encodeMp3: (wav: string, uri: string, kbps: number, title: string, cover = '') => read<Encoded>(native.encodeMp3(wav, uri, kbps, title, cover)),
  /** The last step of an export: rate, channels, bits, and a part of the song. */
  finishWav: (wav: string, uri: string, form: Form) => read<Finished>(native.finishWav(wav, uri, JSON.stringify(form))),
  /** Puts songs into one file, and takes them out again into an empty folder. */
  packFolders: (folders: string[], note: string, uri: string): Promise<void> => native.packFolders(folders, note, uri),
  unpackFolders: (source: string, folder: string): Promise<string> => native.unpackFolders(source, folder),
  saveToDownloads: (uri: string, name: string): Promise<string> => native.saveToDownloads(uri, name),
  encodeAiff: (wav: string, uri: string, bits: 16 | 24) => read<Reply>(native.encodeAiff(wav, uri, bits)),
  /** The highest sample in a part of a file: 1 is full scale. */
  peakBetween: (wav: string, from: number, length: number): Promise<number> => native.peakBetween(wav, from, length),
  /** Makes a new sound from a part of another. A newer call stops the one before it. */
  treat: (source: string, target: string, t: { from: number; length: number; semitones: number; speed: number; reverse: boolean; denoise: number; voice: boolean }) => read<Reply & { frames: number }>(native.treat(source, target, JSON.stringify(t))),
  /** A part of a recording played on other notes, laid into one new file. */
  playPhrase: (source: string, target: string, q: { from: number; length: number; voice: boolean; frames: number; hits: string }) => read<Reply & { frames: number }>(native.playPhrase(source, target, JSON.stringify(q))),
  /** Every moment where something new begins in a part of a file: a drum, a word, a chord. */
  hits: async (source: string, from: number, length: number): Promise<HitAt[]> => (await craft<Reply & { list: string }>('hits', source, '', [from, length])).list.split(';').filter(Boolean).map((x) => { const [at, strength] = x.split(',').map(Number) as [number, number]; return { at, strength }; }),
  /** Pieces of a sound in a new order, laid into one new file. A row for each: see parseSlices. */
  playSlices: (source: string, target: string, frames: number, voice: boolean, rows: string) => craft<Reply & { frames: number }>('slices', source, target, [frames, voice ? 1 : 0], rows),
  /** Places of a sound pulled to other moments. `pins`: `place,heard at;` in order, with both ends. */
  warp: (source: string, target: string, from: number, length: number, kind: WarpKind, pins: string) => craft<Reply & { frames: number }>('warp', source, target, [from, length, WARP_KINDS.indexOf(kind)], pins),
  /** The chords of a beat. `from` is where beat one lies in the file. */
  chords: async (source: string, from: number, framesPerBeat: number, beats: number, beatsPerBar: number): Promise<ChordHeard[]> => (await craft<Reply & { list: string }>('chords', source, '', [from, beats, beatsPerBar], '', framesPerBeat)).list.split(';').filter(Boolean).map((x) => { const [beat, long, root, kind, sure] = x.split(',') as [string, string, string, string, string]; return { beat: Number(beat), beats: Number(long), root: Number(root), kind, sure: Number(sure) }; }),
  // ---- Instruments ----
  /** An instrument under the fingers, see patchText, through the effects of a track, -1 without any. */
  holdInstrument: (patch: string, help: string, track: number) => inTurn(() => read<Reply>(native.holdInstrument(patch, help, track))),
  dropInstrument: (): Promise<void> => inTurn(() => native.dropInstrument()),
  /** Down with a velocity from 0 to 1, up with 0. It goes straight into the audio callback. */
  press: (note: number, velocity: number): void => native.press(Math.round(note), velocity),
  liftAll: (): void => native.liftAll(),
  handGain: (gain: number): void => native.handGain(gain),
  /** Notes that go round inside the engine, `origin` is where the round begins in the song. New ones come in at once. */
  loopNotes: (rows: string, frames: number, origin: number): boolean => native.loopNotes(rows, Math.round(frames), Math.round(origin)),
  loopStop: (): void => native.loopStop(),
  loopAt: (): number => native.loopAt(),
  /** Counts in, and goes on behind the end of the song. */
  playOn: (from: number, bars: number) => inTurn(() => read<Reply>(native.playOn(Math.round(from), bars))),
  /** Writes down what is played from now on, with the place in the song. */
  writeDown: (on: boolean): void => native.writeDown(on),
  playedNotes: (): PlayedKey[] => String(native.playedNotes()).split(';').filter(Boolean).map((x) => { const [on, note, vel, frame] = x.split(',').map(Number) as [number, number, number, number]; return { on: on > 0, note, vel, frame }; }),
  /** Notes on an instrument, worked out into one new file. */
  renderNotes: (target: string, patch: string, help: string, notes: string, frames: number) => craft<Reply & { frames: number }>('notes', '', target, [frames], `${patch}\n\u0001${help}\u0001${notes}`),
  midiStart: (): void => native.midiStart(),
  midiStop: (): void => native.midiStop(),
  midiShift: (by: number): void => native.midiShift(by),
  onMidi: (f: (note: number, velocity: number) => void): (() => void) => { const x = native.addListener('onMidi', (e: { note: number; velocity: number }) => f(e.note, e.velocity)); return () => x.remove(); },
  onMidiKeys: (f: (names: string[]) => void): (() => void) => { const x = native.addListener('onMidiKeys', (e: { names: string }) => f(e.names.split('\n').filter(Boolean))); return () => x.remove(); },
  measureTone: (s: EngineSong, whole = false) => read<ToneFound>(native.measureTone(JSON.stringify(s), whole)),
  /** One of our own sounds, worked out for the tempo and the note of the song. */
  makeSound: (name: string, target: string, bpm: number, beatsPerBar: number, note: number) => read<Reply & { frames: number }>(native.makeSound(name, target, bpm, beatsPerBar, note)),
  treatProgress: (): number => native.treatProgress(),
  treatCancel: (): void => native.treatCancel(),
  /** Any picture becomes a square JPEG. */
  makeCover: (picture: string, uri: string, size = 1024): Promise<void> => native.makeCover(picture, uri, size),
  /** Hides Android's own bars at the top and bottom. */
  setFullScreen: (on: boolean): void => native.setFullScreen(on),
  /** A small tick under the finger. */
  feel: (kind: 'tick' | 'press' | 'lift' = 'tick'): void => native.feel(kind),
  loudness: (wav: string) => read<Loudness>(native.loudness(wav)),
  /** Two hex digits for each slice: how loud it gets, 00 to ff. */
  peaks: async (wav: string, framesPerPeak: number): Promise<string> => (await read<Reply & { peaks: string }>(native.peaks(wav, framesPerPeak))).peaks,
  alignAudio: (a: string, b: string) => read<Alignment>(native.alignAudio(a, b)),
  exportProgress: (): number => native.exportProgress(),
  /** Before each step of an export, so progress starts at nothing again. */
  exportBegin: (): void => native.exportBegin(),
  exportCancel: (): void => native.exportCancel(),
  /** One file at a time and in the order they were asked for. Two at once could spoil each other, or leave the older text behind. */
  writeTextSafely: (uri: string, text: string): Promise<void> => afterWrites(() => native.writeTextSafely(uri, text)),
  // The user's own Google Drive. The rules of what goes where are in cloud.ts.
  /** Android's own account list and Google's question. '' when the user changed their mind. */
  cloudSignIn: (): Promise<string> => native.cloudSignIn(),
  cloudCall: (account: string, method: 'GET' | 'POST' | 'PATCH', path: string, body = ''): Promise<string> => native.cloudCall(account, method, path, body),
  /** Sends a file and carries on after an interruption. An empty `id` makes a new one. */
  cloudSend: (account: string, uri: string, type: string, id: string, meta: string): Promise<string> => native.cloudSend(account, uri, type, id, meta),
  cloudGet: (account: string, id: string, uri: string, md5: string): Promise<void> => native.cloudGet(account, id, uri, md5),
  /** The picture of the account. False when it has none. */
  cloudFace: (account: string, uri: string): Promise<boolean> => native.cloudFace(account, uri),
  cloudShare: (): number => native.cloudShare(),
  cloudStop: (): void => native.cloudStop(),
  /** The card outside the app while a finished song plays. Times in milliseconds. */
  showPlayer: (card: { title: string; artist: string; cover: string; seed: string; length: number; position: number; playing: boolean; before: boolean; after: boolean }): void => native.showPlayer(JSON.stringify(card)),
  hidePlayer: (): void => native.hidePlayer(),
  /** What was pressed on that card, or what happened while the app was away. */
  /** What another app has handed over, from the share menu or by tapping a file. `shared` is what the app was opened with. */
  shared: (): Shared[] => JSON.parse(native.shared() || '[]'),
  onShared: (f: (list: Shared[]) => void): (() => void) => { const x = native.addListener('onShared', (e: { files: string }) => f(JSON.parse(e.files))); return () => x.remove(); },
  onPlayer: (f: (what: string, at: number) => void): void => { native.addListener('onPlayer', (e: { what: string; at: number }) => f(e.what, e.at)); },
  keepScreenOn: (on: boolean): void => native.keepScreenOn(on),
  network: (): 'none' | 'wifi' | 'mobile' => native.network(),
  /** Every file in a folder with its size, without what the app can work out again. */
  filesIn: async (uri: string): Promise<Record<string, number>> => JSON.parse(await native.filesIn(uri)),
  saveToMusic: (uri: string, name: string): Promise<string> => native.saveToMusic(uri, name),
};
