// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import * as DocumentPicker from 'expo-document-picker';
import { useSyncExternalStore } from 'react';
import { Alert, AppState, PermissionsAndroid } from 'react-native';

import * as E from './edit';
import { engine, suggestedLevel, type DeviceInfo, type Level } from './engine';
import { createProject, dbToGain, toEngineSong, type Project, type Track } from './format';
import * as S from './storage';

// Everything the studio does, apart from how it looks. The screens show what
// is here and call these functions. Sound is made only by the C++ engine: this
// file sends it commands and asks, about twelve times a second, where it is.

export type Tab = 'tracks' | 'lyrics' | 'settings';
export type Panel = '' | 'voice' | 'effects' | 'pitch' | 'takes';
export type Mode = 'stopped' | 'playing' | 'recording';

export interface View {
  project: Project;
  mode: Mode;
  counting: number; // beats left in the count-in, 0 when none
  busy: string;
  message: string;
  tab: Tab;
  panel: Panel;
  mixer: boolean;
  trackId: string;
  regionId: string;
  snap: boolean;
  zoom: number; // points per second
  click: boolean;
  canUndo: boolean;
  canRedo: boolean;
  lastTake: string; // region of the take that was just recorded
  settings: S.PhoneSettings;
}
/** What moves while sound runs. Kept apart, so only the timeline follows it. */
export interface Clock { position: number; output: number; input: number; mode: Mode; at: number }

const LIVE = 80; // ms between two looks at the engine
const LONG_ENOUGH = 200; // MB that must be free before recording

export class Studio {
  readonly phone: DeviceInfo = engine.deviceInfo();
  view: View = {
    project: createProject('New song'), mode: 'stopped', counting: 0, busy: '', message: '', tab: 'tracks', panel: '', mixer: false, trackId: '', regionId: '', snap: true, zoom: 48,
    click: false, canUndo: false, canRedo: false, lastTake: '', settings: {},
  };
  clock: Clock = { position: 0, output: 0, input: 0, mode: 'stopped', at: 0 };
  /** Loudness of the running take, one value per look, for drawing it live. */
  livePeaks: { frame: number; peak: number }[] = [];

  private watchers = new Set<() => void>();
  private ticks = new Set<(c: Clock) => void>();
  private past: Project[] = [];
  private future: Project[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;
  private take: { id: string; file: string; trackId: string; from: number } | null = null;
  private open = false;
  private changed = '';
  private messageTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    // Android can close an app that is not on the screen without a word. So
    // the moment it leaves the screen, everything is written down.
    AppState.addEventListener('change', (s) => { if (s === 'background') void this.leaveScreen(); });
  }

  // ---- Watching ----
  subscribe = (f: () => void) => { this.watchers.add(f); return () => { this.watchers.delete(f); }; };
  onTick = (f: (c: Clock) => void) => { this.ticks.add(f); f(this.clock); return () => { this.ticks.delete(f); }; };
  set(change: Partial<View>): void {
    this.view = { ...this.view, ...change };
    this.watchers.forEach((f) => f());
    if (this.open && ('tab' in change || 'panel' in change || 'trackId' in change || 'zoom' in change)) this.noteSession();
  }
  private tick(change: Partial<Clock>): void { this.clock = { ...this.clock, ...change, at: Date.now() }; this.ticks.forEach((f) => f(this.clock)); }
  say = (message: string): void => {
    if (this.messageTimer) clearTimeout(this.messageTimer);
    this.set({ message });
    this.messageTimer = setTimeout(() => this.set({ message: '' }), Math.max(3500, message.length * 65));
  };
  /** Runs one piece of work at a time and turns any problem into words. */
  run = async (busy: string, work: () => Promise<unknown>): Promise<boolean> => {
    if (this.working) return false;
    this.working = true;
    this.set({ busy });
    try { await work(); return true; }
    catch (e) { const m = e instanceof Error ? e.message : String(e); this.set({ busy: '' }); Alert.alert('That did not work', m); return false; }
    finally { this.working = false; this.set({ busy: '' }); }
  };
  private working = false;

  // ---- Songs ----
  loadSettings = async (): Promise<void> => this.set({ settings: await S.loadSettings() });
  changeSettings = async (change: Partial<S.PhoneSettings>): Promise<void> => { const settings = { ...this.view.settings, ...change }; this.set({ settings }); if ('clickVolume' in change) this.applyClick(); await S.saveSettings(settings); };
  level = (): Level => this.view.settings.level ?? suggestedLevel(this.phone);

  private enter(project: Project, at: Partial<View> = {}, position = 0): void {
    this.past = []; this.future = []; this.livePeaks = []; this.changed = '';
    const track = project.tracks.find((t) => t.id === at.trackId) ?? project.tracks.find((t) => t.role === 'voice') ?? project.tracks[0];
    this.set({ tab: 'tracks', panel: '', mixer: false, regionId: '', lastTake: '', canUndo: false, canRedo: false, ...at, project, trackId: track?.id ?? '' });
    this.tick({ position, output: 0, input: 0, mode: 'stopped' });
  }
  openSong = (id: string) => this.run('Opening', async () => {
    const { project, warnings } = await S.openProject(id);
    this.enter(project);
    if (warnings[0]) this.say(warnings[0]);
  });
  newSong = async (title: string): Promise<void> => {
    const project = createProject(title);
    await S.saveProject(project); // it has a name, so it belongs in the list from now on
    this.enter(project);
  };
  /** A name nobody has used yet, to start from. */
  freeName = async (): Promise<string> => {
    const used = new Set((await S.listProjects()).map((x) => x.title));
    let n = 1;
    while (used.has(`Song ${n}`)) n++;
    return `Song ${n}`;
  };
  /** Goes back to where the user was when Android closed the app. */
  resume = async (s: S.Session): Promise<boolean> => {
    try {
      const { project, warnings } = await S.openProject(s.projectId), tabs: Tab[] = ['tracks', 'lyrics', 'settings'], panels: Panel[] = ['', 'voice', 'effects', 'pitch', 'takes'];
      this.enter(project, { tab: tabs.find((t) => t === s.tab) ?? 'tracks', panel: panels.find((p) => p === s.panel && p !== 'takes') ?? '', trackId: s.trackId, zoom: Number.isFinite(s.zoom) ? Math.max(6, Math.min(400, s.zoom)) : 48 }, Math.max(0, s.position || 0));
      this.say(warnings[0] ?? 'You are back where you stopped.');
      return true;
    } catch { return false; }
  };
  /** The studio is on the screen. From now on its state survives anything. */
  arrive = (): void => { this.open = true; this.noteSession(); };
  /** Leaves the studio. Everything is already saved; this also keeps a version. */
  leave = async (): Promise<void> => {
    await this.stop();
    if (this.changed) { await this.save(); await S.keepVersion(this.view.project, this.changed); this.changed = ''; }
    this.open = false;
    S.clearSession();
  };
  replaceWithVersion = (id: string, name: string) => this.run('Opening', async () => {
    const now = (await S.openProject(id)).project;
    await S.keepVersion(now, 'Before going back');
    const p = { ...(await S.readVersion(id, name)), id, title: now.title };
    // Recordings made since then stay in the song's folder and in its list.
    const known = new Set(p.assets.map((a) => a.id));
    await S.saveProject({ ...p, assets: [...p.assets, ...now.assets.filter((a) => !known.has(a.id))] });
  });

  // ---- Saving. Every change is saved at once; the newest version wins. ----
  private saving: Promise<void> | null = null;
  private waiting = false;
  save = (): Promise<void> => {
    if (this.saving) { this.waiting = true; return this.saving; }
    this.saving = (async () => {
      try { do { this.waiting = false; await S.saveProject(this.view.project); } while (this.waiting); }
      catch (e) { this.say(`Your song could not be saved: ${e instanceof Error ? e.message : e}`); }
      finally { this.saving = null; }
    })();
    return this.saving;
  };
  private noted = 0;
  private noteTimer: ReturnType<typeof setTimeout> | null = null;
  /** Writes down where the user is, at most once a second. */
  noteSession = (): void => {
    if (!this.open || this.noteTimer) return;
    this.noteTimer = setTimeout(() => { this.noteTimer = null; void this.writeSession(); }, Math.max(0, 1000 - (Date.now() - this.noted)));
  };
  private writeSession = async (): Promise<void> => {
    if (!this.open) return;
    this.noted = Date.now();
    const v = this.view;
    await S.saveSession({ projectId: v.project.id, position: Math.max(0, Math.round(this.take ? this.take.from : this.clock.position)), tab: v.tab, panel: v.panel, trackId: v.trackId, zoom: v.zoom }).catch(() => {});
  };
  private leaveScreen = async (): Promise<void> => {
    if (!this.open) return;
    // Android silences the microphone of an app that is not on the screen, so
    // a take is finished and kept instead of filling up with silence.
    if (this.view.mode === 'recording') await this.stop('Recording stopped because the app was left. Your take is saved.');
    else if (this.view.mode === 'playing') await this.stop();
    await Promise.all([this.save(), this.writeSession()]);
  };

  // ---- Editing ----
  /** Puts a new version of the song in place. `sound` false: nothing to reload. */
  edit = (next: Project | null | undefined, what: string, o: { sound?: boolean; undo?: boolean } = {}): void => {
    const before = this.view.project;
    if (!next || next === before) return;
    if (this.view.mode === 'recording' && o.sound !== false) { this.say('Stop recording first.'); return; }
    if (o.undo !== false) { this.past = [...this.past.slice(-59), before]; this.future = []; }
    this.changed = what;
    this.put(next, o.sound !== false);
  };
  private put(project: Project, sound: boolean): void {
    const { trackId, regionId } = this.view;
    this.set({
      project, canUndo: this.past.length > 0, canRedo: this.future.length > 0, regionId: regionId && E.findRegion(project, regionId) ? regionId : '',
      trackId: project.tracks.some((t) => t.id === trackId) ? trackId : project.tracks[0]?.id ?? '',
    });
    void this.save();
    if (sound && this.view.mode === 'playing') void this.reload();
  }
  undo = (): void => { const p = this.view.mode === 'recording' ? undefined : this.past.pop(); if (!p) return; this.future.push(this.view.project); this.changed = 'Undo'; this.put(this.keepSounds(p), true); };
  redo = (): void => { const p = this.view.mode === 'recording' ? undefined : this.future.pop(); if (!p) return; this.past.push(this.view.project); this.changed = 'Redo'; this.put(this.keepSounds(p), true); };
  /** Undo never forgets a recording: its file stays listed, even when unused. */
  private keepSounds(p: Project): Project {
    const known = new Set(p.assets.map((a) => a.id));
    return { ...p, assets: [...p.assets, ...this.view.project.assets.filter((a) => !known.has(a.id))] };
  }
  track = (): Track | undefined => this.view.project.tracks.find((t) => t.id === this.view.trackId);
  private index = (id: string) => this.view.project.tracks.findIndex((t) => t.id === id);

  // Mixer moves are heard at once; the song is saved when the finger lifts.
  liveGain = (id: string, db: number): void => { engine.setTrackGain(this.index(id), dbToGain(db)); };
  livePan = (id: string, pan: number): void => { engine.setTrackPan(this.index(id), pan); };
  mix = (id: string, change: Partial<Pick<Track, 'gainDb' | 'pan' | 'mute' | 'solo'>>): void => {
    const i = this.index(id);
    if (change.gainDb !== undefined) engine.setTrackGain(i, dbToGain(change.gainDb));
    if (change.pan !== undefined) engine.setTrackPan(i, change.pan);
    if (change.mute !== undefined && this.take?.trackId !== id) engine.setTrackMute(i, change.mute);
    if (change.solo !== undefined) engine.setTrackSolo(i, change.solo);
    this.edit(E.setTrack(this.view.project, id, change), 'Changed the mix', { sound: false });
  };
  liveMaster = (db: number): void => { engine.setMasterGain(dbToGain(db)); };
  master = (gainDb: number): void => { this.liveMaster(gainDb); this.edit({ ...this.view.project, master: { ...this.view.project.master, gainDb } }, 'Changed the mix', { sound: false }); };

  addVoice = (): string => { const t = E.voiceTrack(this.view.project); if (this.full()) return ''; this.edit(E.addTrack(this.view.project, t), 'Added a track'); this.set({ trackId: t.id, regionId: '' }); return t.id; };
  private full(): boolean {
    const most = this.level() === 'fast' ? 16 : 8;
    if (this.view.project.tracks.length < most) return false;
    this.say(`This phone is set to ${most} tracks. Settings, Audio performance, Low latency allows 16.`);
    return true;
  }
  importFile = async (role: Track['role'] = 'beat'): Promise<void> => {
    if (this.view.mode !== 'stopped') await this.stop();
    if (this.full()) return;
    await Promise.all([this.save(), this.writeSession()]); // the file list can push us out of memory
    const picked = await DocumentPicker.getDocumentAsync({ type: ['audio/*', 'video/*'], copyToCacheDirectory: false });
    if (picked.canceled) return;
    await this.run('Importing', async () => {
      const p = this.view.project, target = S.newAudioFile(p), name = picked.assets[0].name;
      const r = await engine.importAudio(picked.assets[0].uri, target.uri);
      let next = E.addImport(p, { id: target.id, file: target.file, kind: 'import', name, channels: r.channels, frames: r.frames, sampleRate: 48000 }, role);
      const track = next.tracks[next.tracks.length - 1], first = !p.tracks.some((t) => t.clips.length);
      // The first sound of a song sets its tempo. Later ones only say theirs.
      this.set({ busy: 'Finding the tempo' });
      const found = await engine.tempo(target.uri).catch(() => null), bpm = E.tempoInName(name) ?? found?.bpm ?? 0;
      if (first && bpm) {
        next = E.setTempo(next, bpm);
        if (found && found.firstSound > 240 && found.firstSound < 48000 * 3) next = E.skipSilence(next, E.regions(next, track)[0].id, found.firstSound);
      }
      this.edit(next, 'Added a beat');
      this.set({ trackId: track.id });
      this.say(!bpm ? (first ? `No steady beat was found in "${name}", so the tempo stays at ${p.tempoMap[0].bpm} BPM.` : `"${name}" is in your song.`)
        : first ? `Tempo set to ${next.tempoMap[0].bpm} BPM from "${name}".` : Math.abs(bpm - p.tempoMap[0].bpm) < 0.5 ? `"${name}" is in your song, at the same tempo.` : `"${name}" is ${bpm} BPM. Your song stays at ${p.tempoMap[0].bpm}.`);
    });
  };

  // ---- Sound ----
  private song(p: Project, recordOn = '') {
    const { song, skipped } = toEngineSong(p, S.assetUri(p));
    song.click = this.clickVolume();
    // While a new take of a part is sung, the earlier ones on that track are quiet.
    p.tracks.forEach((t, i) => { if (t.id === recordOn) song.tracks[i].mute = true; });
    if (skipped.length) this.say(`Not heard yet in this version: ${skipped.join(', ')}. It stays in your song.`);
    return song;
  }
  private clickVolume = () => (this.view.click ? 0.05 + (this.view.settings.clickVolume ?? 0.5) * 0.7 : 0);
  private applyClick(): void { engine.setClick(this.clickVolume()); }
  toggleClick = (): void => { this.set({ click: !this.view.click }); this.applyClick(); this.say(this.view.click ? 'Metronome on' : 'Metronome off'); };

  private async load(recordOn = ''): Promise<void> {
    await engine.setLevel(this.level());
    await engine.setSong(this.song(this.view.project, recordOn));
  }
  private reloading = false;
  /** After an edit during playback: carry on from the same place. */
  private async reload(): Promise<void> {
    if (this.reloading) { this.again = true; return; }
    this.reloading = true;
    try {
      do {
        this.again = false;
        const at = engine.status().position;
        await engine.stop();
        await this.load();
        if (at < E.songLength(this.view.project)) await engine.play(at); else { this.quiet(); return; }
      } while (this.again && this.view.mode === 'playing');
    } catch (e) { this.quiet(); this.say(e instanceof Error ? e.message : String(e)); }
    finally { this.reloading = false; }
  }
  private again = false;

  play = () => this.run('', async () => {
    const length = E.songLength(this.view.project);
    if (!length) { this.say('There is nothing to play yet. Import a beat or record.'); return; }
    const loop = E.loopOf(this.view.project);
    let from = this.clock.position >= length - 2400 ? 0 : this.clock.position;
    if (loop.on && (from < loop.start || from >= loop.end)) from = loop.start;
    this.sendLoop();
    await this.load();
    await engine.play(from);
    this.begin('playing');
    this.tick({ position: from });
  });
  private sendLoop(): void { const l = E.loopOf(this.view.project); engine.setLoop(l.on ? l.start : 0, l.on ? l.end : 0); }
  /** Changes the part that repeats. Heard at once, also while playing. */
  loop = (l: E.Loop): void => {
    const was = E.loopOf(this.view.project), next = E.setLoop(this.view.project, l), now = E.loopOf(next), bar = E.framesPerBar(next);
    this.edit(next, 'Changed the loop', { sound: false, undo: false });
    if (now.on !== was.on) this.say(now.on ? `Loop on: bars ${Math.floor(now.start / bar + 0.01) + 1} to ${Math.max(Math.floor(now.start / bar + 0.01) + 1, Math.ceil(now.end / bar - 0.01))}` : 'Loop off');
    if (this.view.mode !== 'playing') return;
    this.sendLoop();
    const at = engine.status().position;
    void engine.play(now.on && (at < now.start || at >= now.end) ? now.start : at).catch(() => void this.stop());
  };
  toggle = (): Promise<unknown> => (this.view.mode === 'stopped' ? this.play() : this.stop());

  record = () => this.run('', async () => {
    if (this.view.mode !== 'stopped') await this.stop();
    if ((await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO)) !== PermissionsAndroid.RESULTS.GRANTED) throw new Error('Recording needs the microphone. Please allow it in Android settings.');
    const now = engine.deviceInfo();
    if (now.freeStorageMb < LONG_ENOUGH) throw new Error(`Less than ${LONG_ENOUGH} MB of storage is free. Please make room first.`);
    let p = this.view.project, track = this.track();
    if (!track || track.role === 'beat' || track.type !== 'audio') track = p.tracks.find((t) => t.role !== 'beat' && t.type === 'audio');
    if (!track) { if (this.full()) return; track = E.voiceTrack(p); p = E.addTrack(p, track); this.put(p, false); }
    this.set({ trackId: track.id, panel: 'voice', tab: 'tracks', mixer: false, regionId: '', lastTake: '' });
    this.livePeaks = [];
    const from = Math.max(0, Math.round(this.clock.position)), target = S.newAudioFile(p);
    const chosen = this.view.settings.input, input = chosen && engine.inputs().find((x) => x.kind === chosen);
    engine.setInputDevice(input ? input.id : 0);
    if (chosen && !input) this.say(chosen === 'phone' ? 'The phone microphone was not found. Another one is used.' : 'That microphone is not plugged in. Another one is used.');
    await this.load(track.id);
    // From here on the take is safe: if the app dies, this note brings it back.
    await S.beginTake(p, { id: target.id, file: target.file, startFrame: from, trackId: track.id, delayMs: now.headphones === 'none' ? this.view.settings.speakerDelayMs : undefined });
    await this.writeSession();
    try { await engine.record(target.uri, from, this.view.settings.countInBars ?? 1); } catch (e) { S.endTake(p); throw e; }
    this.take = { id: target.id, file: target.file, trackId: track.id, from };
    this.begin('recording');
    if (now.headphones === 'none' && p.tracks.some((t) => t.clips.length)) this.say('Use earphones, or the microphone will also record the beat.');
    else if (now.headphones === 'bluetooth') this.say('Bluetooth is late. Wired earphones keep you on the beat.');
  });

  private begin(mode: Mode): void {
    this.set({ mode });
    this.tick({ mode, output: 0, input: 0 });
    if (this.timer) clearInterval(this.timer);
    this.timer = setInterval(this.look, LIVE);
  }
  private quiet(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.set({ mode: 'stopped', counting: 0 });
    this.tick({ mode: 'stopped', output: 0, input: 0 });
  }
  private look = (): void => {
    if (this.reloading || this.stopping) return;
    const s = engine.status(), recording = this.view.mode === 'recording';
    if (recording && this.take) {
      const left = this.take.from - s.position, counting = left > 0 ? Math.ceil(left / E.framesPerBeat(this.view.project) - 0.001) : 0;
      if (counting !== this.view.counting) this.set({ counting });
      if (!left || left < 0) this.livePeaks.push({ frame: s.position, peak: s.inputPeak });
    }
    this.tick({ position: s.position, output: s.outputPeak, input: s.inputPeak });
    if (Date.now() - this.noted > 3000) void this.writeSession();
    const why = s.state === 'deviceLost' ? 'The earphones or sound device were disconnected.' : s.interrupted ? 'Another app or a call took over the sound.' : s.recordingFailed ? 'Storage is full.' : '';
    if (why) void this.stop(why); else if (s.state === 'ended') void this.stop();
  };

  private stopping: Promise<void> | null = null;
  stop = (reason = ''): Promise<void> => {
    if (this.stopping) return this.stopping;
    if (this.view.mode === 'stopped') return Promise.resolve();
    this.stopping = this.finish(reason).catch((e) => { this.quiet(); this.say(e instanceof Error ? e.message : String(e)); }).finally(() => { this.stopping = null; });
    return this.stopping;
  };
  private async finish(reason: string): Promise<void> {
    const at = engine.status().position, take = this.take, result = await engine.stop();
    this.take = null;
    this.quiet();
    if (!take) { this.tick({ position: Math.max(0, at) }); this.noteSession(); if (reason) this.say(reason); return; }
    const p = this.view.project;
    if (result.frames <= 0) { S.endTake(p); this.tick({ position: take.from }); this.say(reason || 'Nothing was recorded.'); return; }
    // The measured delay is the most reliable, but it was taken through the
    // speaker. With earphones the system's own estimate comes first.
    const own = this.view.settings.speakerDelayMs, wired = engine.deviceInfo().headphones !== 'none', reported = result.delayMs >= 0 ? result.delayMs : undefined;
    const delay = (wired ? reported ?? own : own ?? reported) ?? 0;
    const count = p.assets.filter((a) => a.kind === 'recording').length + 1;
    const next = E.addTake(p, { id: take.id, file: take.file, kind: 'recording', name: `Take ${count}`, channels: 1, frames: result.frames, sampleRate: 48000 }, result.startFrame, delay, take.trackId);
    this.edit(next, 'Recorded a take');
    await this.save();
    S.endTake(p);
    const region = E.regions(next, next.tracks.find((t) => t.id === take.trackId)!).find((r) => r.group.takes.some((k) => k.asset === take.id));
    this.set({ lastTake: region?.id ?? '', regionId: region?.id ?? '' });
    // Ready to listen to what was just sung.
    this.tick({ position: result.startFrame });
    this.noteSession();
    const problem = [reason, result.ok ? '' : result.error, result.lostFrames ? 'Storage was too slow for a moment, so a little sound is missing.' : ''].filter(Boolean).join(' ');
    if (problem) this.say(problem);
  }

  seek = (frame: number): void => {
    const position = Math.max(0, Math.round(frame));
    if (this.view.mode === 'recording') return;
    this.tick({ position });
    this.noteSession();
    if (this.view.mode === 'playing') void engine.play(position).catch(() => void this.stop());
  };
  toStart = (): void => this.seek(0);

  measureDelay = () => this.run('Listening', async () => {
    await this.stop();
    if ((await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO)) !== PermissionsAndroid.RESULTS.GRANTED) throw new Error('The delay test needs the microphone.');
    if (engine.deviceInfo().headphones !== 'none') throw new Error('Please unplug or disconnect earphones first. This test uses the speaker.');
    await engine.setLevel(this.level());
    engine.setInputDevice(0);
    const r = await engine.measureDelay();
    if (!r.ok) throw new Error(r.error);
    await this.changeSettings({ speakerDelayMs: r.ms });
    this.say(`Done. Your takes will be moved ${r.ms.toFixed(0)} ms earlier, so they land on the beat.`);
  });
}

let one: Studio | null = null;
export const studio = (): Studio => (one ??= new Studio());
/** The part of the studio a screen shows. It redraws only when that changes. */
export const useStudio = (): View => useSyncExternalStore(studio().subscribe, () => studio().view);
