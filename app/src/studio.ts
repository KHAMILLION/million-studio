// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import * as DocumentPicker from 'expo-document-picker';
import { useSyncExternalStore } from 'react';
import { AppState, PermissionsAndroid } from 'react-native';

import { ask, tell } from './ask';
import * as E from './edit';
import * as F from './effects';
import { engine, LEVELS, suggestedLevel, type DeviceInfo, type Level } from './engine';
import type { LaterId } from './later';
import { forget, placeName, placeOf, ROOT, step, type Place } from './trail';
import * as T from './tune';
import { createProject, dbToGain, engineEffects, toEngineSong, type Finish, type Project, type Asset, type SongKey, type TakeGroup, type Track, type Tune } from './format';
import { masterChain, mixSign, setFinish } from './master';
import { player } from './player';
import { glideCurve, HARD, landing, magnet, restingLine, type Glide } from './scroll';
import * as S from './storage';

// Everything the studio does, apart from how it looks. The screens show what
// is here and call these functions. Sound is made only by the C++ engine: this
// file sends it commands and asks, about twelve times a second, where it is.

export type Tab = 'tracks' | 'lyrics' | 'advanced' | 'settings';
export type Page = '' | 'recording' | 'engine' | LaterId; // what is open in a tab
/** In the effects: the chain, the list to add from, or nothing but the presets. */
export type Rack = '' | 'chain' | 'add';
export type Inner = '' | 'advanced' | 'notes'; // how deep in pitch correction
export type Panel = '' | 'voice' | 'effects' | 'pitch' | 'takes' | 'master' | 'tuner';
export type Mode = 'stopped' | 'playing' | 'recording';
/** What can be turned on one clip. While one is open, its sliders stand where the record button was. */
export type ToolKind = 'gain' | 'transpose' | 'stretch' | 'shift' | 'fade' | 'denoise';
export interface Tool { kind: ToolKind; regionId: string; value: number; second: number; working: number } // `second`: fade out. `working`: 0 to 1, or -1 when nothing is being made
export interface Action { label: string; run: () => unknown }

export interface View {
  project: Project;
  mode: Mode;
  counting: number; // beats left in the count-in, 0 when none
  busy: string;
  message: string;
  good: boolean; // the message is good news, shown in our green
  copied: { id: string; group: TakeGroup } | null; // the clip that waits to be pasted
  spot: boolean; // an empty place on the chosen track was tapped
  metered: string; // track the level meter shows, '' is the whole song
  action: Action | null; // a button beside the message, most often Undo
  tool: Tool | null;
  version: string; // an earlier version is open and still unchanged
  tab: Tab;
  page: Page;
  panel: Panel;
  inner: Inner;
  rack: Rack;
  unit: string; // the effect that is open in the chain
  mixer: boolean;
  strip: boolean; // the mixer strip of the chosen track, beside or under what is open
  round: number; // which take is being sung while a part comes round, 0 when none does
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
export interface Clock { position: number; output: number; input: number; mode: Mode; at: number; glide: Glide | null; hand: boolean; mark: number; touched: number } // `mark`: where the button beside Record goes back to

const LIVE = 80; // ms between two looks at the engine
const LONG_ENOUGH = 200; // MB that must be free before recording

export class Studio {
  readonly phone: DeviceInfo = engine.deviceInfo();
  view: View = {
    project: createProject('New song'), mode: 'stopped', counting: 0, busy: '', message: '', good: false, copied: null, spot: false, metered: '', action: null, tool: null, version: '', tab: 'tracks', page: '', panel: '', inner: '', rack: '', unit: '', mixer: false, strip: false, round: 0, trackId: '', regionId: '', snap: true, zoom: 48,
    click: false, canUndo: false, canRedo: false, lastTake: '', settings: {},
  };
  clock: Clock = { position: 0, output: 0, input: 0, mode: 'stopped', at: 0, glide: null, hand: false, mark: 0, touched: 0 };
  /** Loudness of the running take, one value per look, for drawing it live. */
  livePeaks: { frame: number; peak: number }[] = [];

  private watchers = new Set<() => void>();
  private ticks = new Set<(c: Clock) => void>();
  private past: Project[] = [];
  private future: Project[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;
  private take: { id: string; file: string; trackId: string; from: number; round: number } | null = null;
  private open = false;
  private changes: string[] = []; // what was done since the last kept version
  private newest: Project | null = null; // the real song, while an earlier version is open and unchanged
  private toolBase: Project | null = null;
  private messageTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    // Android can close an app that is not on the screen without a word. So
    // the moment it leaves the screen, everything is written down.
    AppState.addEventListener('change', (s) => { if (s === 'background') void this.leaveScreen(); });
  }

  // ---- Watching ----
  private pulses = new Set<(levels: number[]) => void>();
  /** How loud every track is right now, 0 to 1. Only while the song runs. */
  onPulse = (f: (levels: number[]) => void) => { this.pulses.add(f); return () => { this.pulses.delete(f); }; };
  private pulse(): void { if (!this.pulses.size) return; const t = this.view.mode === 'stopped' ? '' : engine.trackPeaks(), levels: number[] = []; for (let i = 0; i + 1 < t.length; i += 2) levels.push(parseInt(t.slice(i, i + 2), 16) / 255); this.pulses.forEach((f) => f(levels)); }
  subscribe = (f: () => void) => { this.watchers.add(f); return () => { this.watchers.delete(f); }; };
  onTick = (f: (c: Clock) => void) => { this.ticks.add(f); f(this.clock); return () => { this.ticks.delete(f); }; };
  set(change: Partial<View>): void {
    // A tapped empty place is forgotten as soon as anything else is chosen.
    if ('tab' in change && !('page' in change)) change = { ...change, page: '' };
    if (('tab' in change || 'panel' in change || ('trackId' in change && change.trackId !== this.view.trackId)) && !('rack' in change)) change = { ...change, rack: '', unit: '' };
    if (('tab' in change || 'panel' in change || ('trackId' in change && change.trackId !== this.view.trackId)) && !('inner' in change)) change = { ...change, inner: '' };
    const from = placeOf(this.view);
    if (this.view.strip && !('strip' in change)) { const n = { ...this.view, ...change }; if (n.mixer || (n.tab === 'tracks' && !['voice', 'effects', 'pitch'].includes(n.panel))) change = { ...change, strip: false }; }
    if (change.rack !== undefined && change.rack !== 'add') this.fresh = false;
    this.view = { ...this.view, ...('regionId' in change || 'panel' in change || 'mixer' in change ? { spot: false } : {}), ...change };
    if (!this.returning) { const way = step(this.trail, from, placeOf(this.view)); this.trail = way.trail; if (way.fresh) forget(placeName(this.view)); }
    this.watchers.forEach((f) => f());
    if (this.open && ('tab' in change || 'panel' in change || 'trackId' in change || 'zoom' in change)) this.noteSession();
  }
  private trail: Place[] = []; // the places Back goes to, the last one first
  private returning = false;
  private return(to: Place): void { this.returning = true; this.set({ ...to, regionId: '' }); this.returning = false; }
  /** Where Back would go inside the studio, or nothing when it would leave it. */
  behind = (): Place | null => {
    for (let i = this.trail.length - 1; i >= 0; i--) if (this.trail[i].rack !== 'chain' || this.track()?.effects.length) return this.trail[i];
    return placeName(placeOf(this.view)) === placeName(ROOT) ? null : ROOT;
  };
  /** Back to the place that was open before this one. */
  back = (): boolean => {
    const to = this.behind();
    if (!to) return false;
    this.trail = this.trail.slice(0, Math.max(0, this.trail.indexOf(to)));
    const list = this.track()?.effects ?? [];
    this.return(to.rack === 'chain' && !list.some((e) => e.id === to.unit) ? { ...to, unit: list[0]?.id ?? '' } : to);
    return true;
  };
  /** Looks again at what the clock shows, after something else changed. */
  nudge = (): void => this.tick({});
  private tick(change: Partial<Clock>): void { this.clock = { ...this.clock, ...change, at: Date.now() }; this.ticks.forEach((f) => f(this.clock)); }
  say = (message: string, action: Action | null = null, good = false): void => {
    if (this.messageTimer) clearTimeout(this.messageTimer);
    this.set({ message, action, good });
    this.messageTimer = setTimeout(this.hush, action ? 3500 : Math.max(1600, Math.min(4200, message.length * 45)));
  };
  hush = (): void => { if (this.messageTimer) clearTimeout(this.messageTimer); this.messageTimer = null; if (this.view.message) this.set({ message: '', action: null }); };
  /** Runs one piece of work at a time and turns any problem into words. */
  run = async (busy: string, work: () => Promise<unknown>): Promise<boolean> => {
    if (this.working) return false;
    this.working = true;
    this.set({ busy });
    try { await work(); return true; }
    catch (e) { const m = e instanceof Error ? e.message : String(e); this.set({ busy: '' }); void tell('That did not work', m); return false; }
    finally { this.working = false; this.set({ busy: '' }); }
  };
  private working = false;

  // ---- Songs ----
  loadSettings = async (): Promise<void> => this.set({ settings: await S.loadSettings() });
  changeSettings = async (change: Partial<S.PhoneSettings>): Promise<void> => { const settings = { ...this.view.settings, ...change }; this.set({ settings }); if ('clickVolume' in change) this.applyClick(); await S.saveSettings(settings); };
  level = (): Level => this.view.settings.level ?? suggestedLevel(this.phone);

  private enter(project: Project, at: Partial<View> = {}, position = 0): void {
    this.past = []; this.future = []; this.livePeaks = []; this.changes = []; this.newest = null; this.toolBase = null; this.settle(); this.scrubbing = false; this.saved = project;
    const track = project.tracks.find((t) => t.id === at.trackId) ?? project.tracks.find((t) => t.role === 'voice') ?? project.tracks[0];
    this.trail = []; this.left = false;
    this.set({ tab: 'tracks', panel: '', mixer: false, regionId: '', lastTake: '', strip: false, round: 0, canUndo: false, canRedo: false, tool: null, version: '', message: '', action: null, copied: null, spot: false, metered: '', ...at, project, trackId: track?.id ?? '' });
    this.trail = [];
    this.applyMeter();
    this.tick({ position, mark: position, output: 0, input: 0, mode: 'stopped' });
  }
  openSong = (id: string) => this.run('Opening', async () => {
    const { project, warnings } = await S.openProject(id);
    this.enter(project);
    if (warnings[0]) this.say(warnings[0]);
  });
  /** Opens an earlier version to listen, export or work on. The song itself changes only with the first edit, and is kept then. */
  openVersion = (id: string, name: string) => this.run('Opening', async () => {
    const now = (await S.openProject(id)).project, about = (await S.listVersions(id)).find((v) => v.name === name);
    const old = await S.readVersion(id, name), known = new Set(old.assets.map((a) => a.id));
    this.enter({ ...old, id, title: now.title, cover: now.cover, assets: [...old.assets, ...now.assets.filter((a) => !known.has(a.id))] }, { version: name });
    this.newest = now;
    this.say(`${about?.title ? `"${about.title}"` : 'Earlier version'}. A change makes it the current one.`);
  });
  /** The first change to an earlier version: from now on it is the song. */
  private promote(): void {
    if (!this.newest) return;
    const kept = this.newest;
    this.newest = null;
    this.keeping = S.keepVersion(kept, 'The newest, before you worked on an older one').catch(() => {});
    if (this.view.version) this.set({ version: '' });
  }
  private keeping: Promise<void> = Promise.resolve();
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
      if (s.version && (await S.listVersions(s.projectId)).some((v) => v.name === s.version) && await this.openVersion(s.projectId, s.version)) return true;
      const { project, warnings } = await S.openProject(s.projectId), tabs: Tab[] = ['tracks', 'lyrics', 'advanced', 'settings'], panels: Panel[] = ['', 'voice', 'effects', 'pitch', 'takes'];
      this.enter(project, { tab: tabs.find((t) => t === s.tab) ?? 'tracks', panel: panels.find((p) => p === s.panel && p !== 'takes') ?? '', trackId: s.trackId, zoom: Number.isFinite(s.zoom) ? Math.max(6, Math.min(400, s.zoom)) : 48 }, Math.max(0, s.position || 0));
      if (warnings[0]) this.say(warnings[0]);
      return true;
    } catch { return false; }
  };
  /** The studio is on the screen. From now on its state survives anything. */
  arrive = (): void => { this.open = true; this.noteSession(); if (this.left) { this.left = false; void this.reopen(); } };
  private left = false;
  /** Back from the page of the song, where it may have been renamed or changed. */
  private async reopen(): Promise<void> {
    const { project: p, version } = this.view, place = placeOf(this.view), way = this.trail;
    try {
      const { project } = await S.openProject(p.id);
      if (version || JSON.stringify(project) === JSON.stringify(p)) return;
      this.enter(project, { ...place, trackId: this.view.trackId, zoom: this.view.zoom }, this.clock.position);
      this.trail = way;
    } catch { /* it is gone: the studio still has all of it, and saves it with the next change */ }
  }
  /** Leaves the studio. Everything is already saved; this also keeps a version. */
  leave = async (): Promise<void> => {
    await this.stop();
    this.settle(); this.closeTool();
    if (this.changes.length) { await this.save(); await S.keepVersion(this.view.project, summary(this.changes)); this.changes = []; }
    this.open = false; this.left = true;
    S.clearSession();
    // Sounds made for changes that were taken back are not needed any more.
    if (!this.newest) { try { const p = await S.tidySounds(this.view.project); if (p !== this.view.project) this.set({ project: p }); } catch { /* they only take space */ } }
    this.say('Autosaved', null, true);
  };
  /** Keeps the song as it is now, under a name. Named versions are never thrown away. */
  saveVersion = async (name: string, id = this.view.project.id): Promise<void> => {
    if (id === this.view.project.id && this.open) { await this.save(); await S.keepVersion(this.view.project, summary(this.changes), name); this.changes = []; }
    else await S.keepVersion((await S.openProject(id)).project, '', name);
    this.say(`Saved "${name}"`, null, true);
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
  private saved: Project | null = null; // what is in the file already
  save = (): Promise<void> => {
    if (this.newest) return Promise.resolve(); // an earlier version that was only looked at
    if (this.saved === this.view.project && !this.saving) return Promise.resolve();
    if (this.saving) { this.waiting = true; return this.saving; }
    this.saving = (async () => {
      try { await this.keeping; do { this.waiting = false; const now = this.view.project; await S.saveProject(now); this.saved = now; } while (this.waiting); }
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
    await S.saveSession({ projectId: v.project.id, position: Math.max(0, Math.round(this.take ? this.take.from : this.clock.position)), tab: v.tab, panel: v.panel, trackId: v.trackId, zoom: v.zoom, ...(this.newest ? { version: v.version } : {}) }).catch(() => {});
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
    if (what && !this.changes.includes(what)) this.changes.push(what);
    this.put(next, o.sound !== false);
  };
  private put(project: Project, sound: boolean): void {
    const { trackId, regionId } = this.view;
    this.promote();
    this.set({
      project, canUndo: this.past.length > 0, canRedo: this.future.length > 0, regionId: regionId && E.findRegion(project, regionId) ? regionId : '',
      trackId: project.tracks.some((t) => t.id === trackId) ? trackId : project.tracks[0]?.id ?? '',
    });
    this.applyMeter();
    if (this.view.rack === 'chain' && this.view.unit && !this.track()?.effects.some((e) => e.id === this.view.unit)) this.set({ unit: this.track()?.effects[0]?.id ?? '', ...(this.track()?.effects.length ? {} : { rack: '' as const }) });
    void this.save();
    if (sound && this.view.mode === 'playing') void this.reload();
  }
  undo = (): void => { const p = this.view.mode === 'recording' ? undefined : this.past.pop(); if (!p) return; this.future.push(this.view.project); this.changes.push(''); this.hush(); this.put(this.keepSounds(p), true); };
  redo = (): void => { const p = this.view.mode === 'recording' ? undefined : this.future.pop(); if (!p) return; this.past.push(this.view.project); this.changes.push(''); this.hush(); this.put(this.keepSounds(p), true); };
  /** Undo never forgets a recording: its file stays listed, even when unused. */
  private keepSounds(p: Project): Project {
    const known = new Set(p.assets.map((a) => a.id));
    // The loop is not a step of its own, so it stays where it is, on the same bars.
    const now = this.view.project, by = E.framesPerBeat(p) / E.framesPerBeat(now), l = E.loopOf(now), q = now.settings.loop ? E.setLoop(p, { ...l, start: l.start * by, end: l.end * by }) : p;
    return { ...q, assets: [...p.assets, ...now.assets.filter((a) => !known.has(a.id))] };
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

  // ---- Effects ----
  private fxTypes = new Map<string, string>(); // what the engine has on each track
  private fxWork: Promise<unknown> = Promise.resolve();
  /** Gives the playing song the effects of a track: turned when they are the same ones, exchanged without a gap when they are others. */
  private turnFx(p: Project, id: string): void {
    const i = this.index(id), t = p.tracks.find((x) => x.id === id);
    if (this.view.mode === 'stopped' || !t || i < 0) return;
    const chain = engineEffects(t), types = chain.map((e) => e.type).join();
    if (this.fxTypes.get(id) === types) { chain.forEach((e, k) => { engine.setEffectParams(i, k, e.params); engine.setEffectEnabled(i, k, e.enabled); }); return; }
    this.fxTypes.set(id, types);
    // One after the other, or an older chain could arrive last.
    this.fxWork = this.fxWork.then(() => engine.setEffects(i, chain)).then((ok) => { if (!ok && this.view.mode === 'playing') void this.reload(); this.watchUnit(); }).catch(() => {});
  }
  /** Changes the effects of a track. `live` while the finger moves: heard, but not saved yet. */
  fx = (next: Project, what: string, live = false, id = this.view.trackId): void => {
    this.turnFx(next, id);
    if (!live) this.edit(next, what, { sound: false });
  };
  switchFx = (id: string, on: boolean): void => {
    const p = this.view.project, t = p.tracks[this.index(id)];
    if (t && F.fxOn(t) !== on) this.fx(F.switchEffects(p, id, on), on ? 'Effects on' : 'Effects off', false, id);
  };
  chains = (): F.Preset[] => this.view.settings.chains ?? [];
  presetById = (id: string | undefined): F.Preset | undefined => F.PRESETS.find((x) => x.id === id) ?? this.chains().find((x) => x.id === id);
  /** A tap on a preset takes it, and a tap on the one that is on switches it off and on again. A chain made by hand is kept before another one takes its place. */
  choosePreset = (x: F.Preset): void => {
    const p = this.view.project, t = this.track();
    if (!t) return;
    if (t.preset?.id === x.id && !t.preset.edited) { this.switchFx(t.id, !F.fxOn(t)); return; }
    this.keepMine(t);
    this.fx(F.applyPreset(p, t.id, x), `Effect: ${x.name}`);
  };
  private fresh = false; // the next effect that is added begins a new chain
  /** Starts a preset of one's own: the first effect is picked, and only then the old ones make room. */
  startOwn = (): void => { if (!this.track()) return; this.set({ rack: 'add', unit: '' }); this.fresh = true; };
  private keepMine(t: Track): void {
    const mine = t.effects.length > 0 && (!t.preset || t.preset.edited);
    if (mine && ![...F.PRESETS, ...this.chains()].some((c) => F.sameChain(c.effects, t.effects))) {
      const from = this.presetById(t.preset?.id), list = this.chains(), old = list.filter((c) => c.auto);
      void this.changeSettings({ chains: [F.keepChain(t, from ? `${from.name.replace(/ \d+$/, '')} ${1 + list.filter((c) => c.name.startsWith(from.name)).length}` : 'My chain', from?.cover ?? 'lead', true), ...(old.length > 7 ? list.filter((c) => c !== old[old.length - 1]) : list)] });
    }
  }
  /** Keeps the chain of the chosen track under a name of one's own. */
  saveChain = async (name: string): Promise<void> => {
    const t = this.track();
    if (!t?.effects.length) return;
    const x = F.keepChain(t, name, this.presetById(t.preset?.id)?.cover ?? 'lead');
    await this.changeSettings({ chains: [x, ...this.chains()] });
    this.edit({ ...this.view.project, tracks: this.view.project.tracks.map((o) => (o.id === t.id ? { ...o, preset: { id: x.id } } : o)) }, '', { sound: false, undo: false });
    this.say('Saved in My presets', null, true);
  };
  changeChain = (id: string, change: Partial<F.Preset>): void => void this.changeSettings({ chains: this.chains().map((x) => (x.id === id ? { ...x, ...change, auto: undefined } : x)) });
  deleteChain = (id: string): void => { const before = this.chains(); void this.changeSettings({ chains: before.filter((x) => x.id !== id) }); this.say('Deleted a preset', { label: 'Undo', run: () => this.changeSettings({ chains: before }) }); };
  love = (id: string): void => { const l = this.view.settings.loved ?? []; engine.feel(); void this.changeSettings({ loved: l.includes(id) ? l.filter((x) => x !== id) : [id, ...l] }); };
  loves = (id: string): boolean => !!this.view.settings.loved?.includes(id);
  private used(id: string): void { const l = this.view.settings.recent ?? []; if (l[0] !== id) void this.changeSettings({ recent: [id, ...l.filter((x) => x !== id)].slice(0, 8) }); }
  /** Opens a unit on the chosen track. One that is not there yet is added. */
  openUnit = (x: F.Unit, add = false): void => {
    let p = this.view.project;
    const track = this.track() ?? p.tracks.find((t) => t.role === 'voice') ?? p.tracks[0];
    if (!track) { this.say('Add a track first'); return; }
    this.used(x.id);
    if (add && this.fresh) { this.fresh = false; this.keepMine(track); p = F.clearEffects(p, track.id); }
    const there = add ? undefined : track.effects.find((e) => e.type === x.type);
    if (there) { this.set({ tab: 'tracks', trackId: track.id, mixer: false, panel: 'effects', rack: 'chain', unit: there.id }); return; }
    const r = F.addEffect(p, track.id, x, this.view.unit);
    if (!r) { this.say(`${F.MOST_UNITS} effects are the most for one track`); return; }
    engine.feel('press');
    this.fx(r.project, `Added ${x.name}`, false, track.id);
    this.set({ tab: 'tracks', trackId: track.id, mixer: false, panel: 'effects', rack: 'chain', unit: r.id });
  };
  openTune = (): void => { const voice = this.track()?.role === 'voice' ? this.track() : this.view.project.tracks.find((t) => t.role === 'voice'); if (!voice) { this.say('Add a voice first'); return; } this.set({ tab: 'tracks', trackId: voice.id, mixer: false, panel: 'pitch' }); };
  removeUnit = (id: string): void => {
    const p = this.view.project, t = this.track(), at = t?.effects.findIndex((e) => e.id === id) ?? -1;
    if (!t || at < 0) return;
    const next = F.removeEffect(p, t.id, id), left = next.tracks.find((o) => o.id === t.id)!.effects;
    this.fx(next, 'Removed an effect');
    this.set({ unit: left[Math.min(at, left.length - 1)]?.id ?? '', ...(left.length ? {} : { rack: '' }) });
    this.say(`Removed ${F.unitOf(t.effects[at].type)?.name ?? 'an effect'}`, { label: 'Undo', run: () => { this.undo(); this.set({ unit: id, rack: 'chain' }); } });
  };
  /** Points the engine's eye at the unit that is open, so its picture can move. */
  watchUnit = (): void => { const t = this.track(), at = this.view.rack === 'chain' && t ? t.effects.findIndex((e) => e.id === this.view.unit) : -1; engine.watchEffect(at < 0 ? -2 : this.index(t!.id), at); };

  // ---- Mastering ----
  private turnMaster(p: Project): void {
    if (this.view.mode === 'stopped') return;
    masterChain(p.master.finish).forEach((e, i) => { engine.setEffectParams(-1, i, e.params); engine.setEffectEnabled(-1, i, e.enabled); });
  }
  /** Turns the knob or takes another colour. The first time, the mix is listened to. */
  mastering = (change: Partial<Finish>, live = false): void => {
    const next = setFinish(this.view.project, change);
    this.turnMaster(next);
    if (live) return;
    this.edit(next, change.on === false ? 'Mastering off' : 'Mastered the song', { sound: false });
    if (next.master.finish!.on) void this.matchMaster();
  };
  private matching: Promise<Project> | null = null;
  /** Mastering has to know how loud the mix is. When the mix was changed since, it is listened to again. */
  matchMaster = (): Promise<Project> => { this.matching ??= this.match().finally(() => { this.matching = null; }); return this.matching; };
  private async match(): Promise<Project> {
    const p = this.view.project, f = p.master.finish;
    if (!f?.on || !E.songLength(p)) return p;
    // A track that is heard alone for a moment does not make it another mix.
    const song = this.plain({ ...p, tracks: p.tracks.map((t) => ({ ...t, solo: false })) }), mix = mixSign(song);
    if (mix === f.mix) return p;
    this.set({ busy: 'Listening to your mix' });
    try {
      await S.findNotes(p);
      const { lufs } = await engine.measureMix(song), now = this.view.project;
      if (now.id !== p.id || !now.master.finish) return now;
      const next = setFinish(now, { on: now.master.finish.on, lufs, mix });
      this.turnMaster(next);
      this.edit(next, '', { sound: false, undo: false });
      return next;
    } finally { this.set({ busy: '' }); }
  }
  private plain = (p: Project) => toEngineSong(p, S.assetUri(p)).song;

  // ---- The tuner ----
  private ears = false;
  /** Listens to the microphone, or lets go of it. */
  tuner = async (on: boolean): Promise<void> => {
    if (!on) { if (this.ears) { this.ears = false; await engine.stop(); } return; }
    if (this.view.mode !== 'stopped') await this.stop();
    await this.run('', async () => {
      if ((await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO)) !== PermissionsAndroid.RESULTS.GRANTED) throw new Error('The tuner needs the microphone. Please allow it in Android settings.');
      if (this.view.panel !== 'tuner') return;
      await player().close();
      const chosen = this.view.settings.input, input = chosen && engine.inputs().find((x) => x.kind === chosen);
      engine.setInputDevice(input ? input.id : 0);
      await engine.listenStart();
      this.ears = true;
      // Gone again before it was open.
      if ((this.view.panel as Panel) !== 'tuner') await this.tuner(false);
    });
  };
  hear = (): { hz: number; level: number } => (this.ears ? engine.listen() : { hz: 0, level: 0 });

  /** Points the level meter at a track, or at the whole song with ''. */
  meter = (metered: string): void => { this.set({ metered }); this.applyMeter(); };
  private measured = -2;
  /** Only when it changes, because the engine then also puts the red light out. */
  private applyMeter(): void { const at = this.view.metered ? this.index(this.view.metered) : -1; if (at !== this.measured) { this.measured = at; engine.setMeter(at); } }
  /** The same clip once more right behind it. The new one is chosen, so another tap goes on from there. */
  duplicateClip = (): void => {
    const r = this.region(), d = r && E.duplicateRegion(this.view.project, r.id);
    if (!r || !d) return;
    engine.feel('press');
    this.edit(d.project, 'Duplicated a clip');
    this.set({ regionId: d.id });
    // It stays in sight.
    const start = d.end - (r.end - r.start);
    if (this.view.mode === 'stopped' && ((start - this.clock.position) * this.view.zoom) / 48000 > 130) this.seek(start);
  };
  /** Effects belong to a track. So a clip that wants its own gets a track right below, with the same mix. */
  clipEffects = (): void => {
    const r = this.region(), c = r && E.clipToTrack(this.view.project, r.id);
    if (!c) return;
    const own = c.project !== this.view.project;
    if (own && this.full()) return;
    if (own) this.edit(c.project, 'Gave a clip its own track');
    this.set({ trackId: c.track, regionId: '', panel: 'effects', mixer: false });
    if (own) this.say('This clip has its own track now', { label: 'Undo', run: () => { this.undo(); this.set({ panel: '' }); } });
  };
  copyClip = (): void => { const r = this.region(); if (r) { engine.feel('press'); this.set({ copied: { id: r.id, group: r.group } }); } };
  /** Puts the copied clip at the line, on the chosen track. The line moves behind it, so pasting again repeats it. */
  paste = (): void => {
    const c = this.view.copied, r = c && E.pasteRegion(this.view.project, c.group, this.view.trackId, this.clock.position);
    if (!c || !r) return;
    engine.feel('press');
    this.edit(r.project, 'Pasted a clip');
    this.set({ regionId: r.id, spot: false, copied: { id: r.id, group: c.group } });
    if (this.view.mode === 'stopped') this.seek(r.end);
  };

  // ---- Pitch correction ----
  private known = new Set<string>(); // tracks whose notes the engine has, in the song it plays now
  private toTune = new Set<string>();
  private tuning = false;
  private tuneNow: Project | null = null;
  /** Hands a new tuning to the playing song. The newest one wins, and only one is on its way. */
  private async sendTune(): Promise<void> {
    if (this.tuning) return;
    this.tuning = true;
    try {
      while (this.toTune.size && this.tuneNow && this.view.mode !== 'stopped') {
        const p = this.tuneNow, ids = [...this.toTune], { song } = toEngineSong(p, S.assetUri(p));
        this.toTune.clear();
        for (const id of ids) { const i = p.tracks.findIndex((t) => t.id === id); if (song.tracks[i]) await engine.setTune(i, song.tracks[i].tune, song.tracks[i].clips.map((c) => c.edits)); }
      }
    } catch { /* heard with the next play */ } finally { this.tuning = false; }
  }
  private heardTune(p: Project, ids: string[]): void {
    if (this.view.mode === 'stopped') return;
    if (this.view.mode === 'playing' && ids.some((id) => !this.known.has(id))) { void this.reload(); return; }
    this.tuneNow = p;
    ids.forEach((id) => this.toTune.add(id));
    void this.sendTune();
  }
  /** Turns a knob of the chosen track. `live` while the finger moves: heard, but not saved yet. */
  tune = (change: Partial<Tune>, live = false): void => {
    const id = this.view.trackId, next = T.changeTune(this.view.project, id, change);
    if (!live) this.edit(next, 'Tuned the voice', { sound: false });
    if (!live || this.known.has(id)) this.heardTune(next, [id]);
  };
  /** A whole style. The first time, the key is looked for as well. */
  tuneStyle = (style: string, change: Partial<Tune> = {}): Promise<unknown> => this.run('', async () => {
    const id = this.view.trackId, before = this.view.project;
    let p = before, said = '';
    if (!p.key) { const k = await this.hearKey(p); if (k) { p = T.setKey(p, k.key); said = `${T.keyName(k.key)}, from ${k.from}`; } }
    p = T.changeTune(p, id, { ...change, style });
    await this.listen(p);
    this.edit(p, `Voice style: ${T.STYLES.find((x) => x.id === style)?.name ?? style}`, { sound: false });
    this.heardTune(p, p.key === before.key ? [id] : p.tracks.filter(T.tuned).map((t) => t.id));
    if (said) this.say(said, null, true);
  });
  /** The key of the song. Every tuned track follows at once. */
  setKey = (key: SongKey): void => {
    const p = T.setKey(this.view.project, key);
    this.edit(p, 'Changed the key', { sound: false });
    this.heardTune(p, p.tracks.filter(T.tuned).map((t) => t.id));
  };
  /** The key of one sound: a beat is heard as a whole, a voice by the notes it holds. Null when it does not say. */
  private async keyOf(p: Project, a: Asset, voice: boolean): Promise<SongKey | null> {
    if (voice) await S.findNotes(p, undefined, [a]);
    const uri = S.assetUri(p)(a), k = await (voice ? engine.findSungKey(T.sungUri(a, uri)) : engine.findKey(uri));
    return k.clarity > 0 ? { root: k.root, scale: k.minor ? 'minor' : 'major', ...(!voice && Math.abs(k.cents) >= 8 ? { cents: Math.round(k.cents) } : {}) } : null;
  }
  /** Listens for the key: to the beat if there is one, otherwise to the voice. */
  private async hearKey(p: Project): Promise<{ key: SongKey; from: string } | null> {
    const longest = (voice: boolean) => p.assets.filter((a) => p.tracks.some((t) => (t.role === 'voice') === voice && t.clips.some((c) => c.type === 'audio' && c.asset === a.id))).sort((a, b) => b.frames - a.frames)[0];
    for (const voice of [false, true]) {
      const a = longest(voice);
      if (!a) continue;
      this.set({ busy: 'Finding the key' });
      const key = await this.keyOf(p, a, voice).catch(() => null);
      this.set({ busy: '' });
      if (key) return { from: voice ? 'your voice' : 'the beat', key };
    }
    return null;
  }
  findKey = (): Promise<unknown> => this.run('', async () => {
    const k = await this.hearKey(this.view.project);
    if (!k) { this.say(this.view.project.tracks.some((t) => t.clips.length) ? 'No clear key heard. Choose it by hand' : 'Import a beat or sing first'); return; }
    this.setKey(k.key);
    this.say(`${T.keyName(k.key)}, from ${k.from}`, null, true);
  });
  /**
   * The first sound of a song, or the first after everything was deleted, says
   * its key without being asked. A song that has another key keeps it until
   * the singer decides.
   */
  private async newKey(from: Project, sound: Asset, voice: boolean): Promise<void> {
    const key = await this.keyOf(from, sound, voice).catch(() => null);
    if (key) await this.offerKey(from.id, sound.id, key);
  }
  private async offerKey(song: string, sound: string, key: SongKey): Promise<void> {
    // Nothing gets in the way of a take. What was deleted or left since does not count.
    if (this.view.mode === 'recording') await new Promise<void>((go) => { const stop = this.subscribe(() => { if (this.view.mode !== 'recording') { stop(); go(); } }); });
    const here = () => this.view.project.id === song && this.view.project.tracks.some((t) => t.clips.some((c) => c.type === 'audio' && c.asset === sound)), now = this.view.project.key;
    if (!here() || T.sameNotes(now, key) && now) return;
    if (now && !await ask({ title: 'New key detected', text: `This sounds like ${T.keyName(key)}. Your song is in ${T.keyName(now)}.`, no: `Keep ${T.keyName(now)}`, yes: `Use ${T.keyName(key)}` })) return;
    if (!here()) return;
    if (now) { this.setKey(key); return; }
    const p = T.setKey(this.view.project, key), tuned = p.tracks.filter(T.tuned).map((t) => t.id);
    this.edit(p, '', { sound: false, undo: false });
    if (tuned.length) this.heardTune(p, tuned);
    this.say(`Key: ${T.keyName(key)}`, null, true);
  }
  /** Finds the notes of recordings that were not listened to yet. */
  private listen = async (p: Project, all?: Asset[]): Promise<void> => {
    const words = 'Listening to your voice', before = this.view.busy;
    try { await S.findNotes(p, () => { if (this.view.busy !== words) this.set({ busy: words }); }, all); }
    catch (e) { this.say(e instanceof Error ? e.message : String(e)); }
    finally { if (this.view.busy === words) this.set({ busy: before === words ? '' : before }); }
  };
  /** The notes of one recording, sung and tuned, as they are with these settings. */
  notesIn = async (p: Project, track: Track, asset: Asset): Promise<T.SungLines> => {
    await this.listen(p, [asset]);
    return T.readNotes(await engine.notes(T.sungUri(asset, S.assetUri(p)(asset)), T.tuneText(p, { ...track, tune: { ...(track.tune ?? T.NEW_TUNE), on: true, style: 'classic', voices: [], only: undefined } }), T.editsText(track, asset)));
  };
  /** Puts notes where the finger left them, and plays them once when the song is not running. */
  placeNotes = (asset: string, from: number, to: number, notes: { from: number; to: number; note: number | null }[], what: string, hear?: { from: number; to: number }): void => {
    const id = this.view.trackId, p = T.placeNotes(this.view.project, id, asset, from, to, notes);
    this.edit(p, what, { sound: false });
    if (this.view.mode === 'playing') this.heardTune(p, [id]);
    else if (hear && this.view.mode === 'stopped') void this.hearPart(hear.from, hear.to);
  };
  clearNotes = (): void => { const id = this.view.trackId, p = T.clearNotes(this.view.project, id); this.edit(p, 'Reset the notes', { sound: false }); this.heardTune(p, [id]); };
  private partEnd = 0;
  private partBack = 0;
  /** Plays a short part once and puts the line back where it was. */
  private hearPart = async (from: number, to: number): Promise<void> => {
    const back = this.clock.position;
    this.tick({ position: Math.max(0, from) });
    await this.play();
    if (this.view.mode === 'playing') { this.partEnd = Math.min(to, E.songLength(this.view.project) - 7200); this.partBack = back; } else this.tick({ position: back });
  };
  /** Each harmony becomes a track of its own. */
  splitVoices = (): void => {
    const { project, count } = T.splitVoices(this.view.project, this.view.trackId), most = LEVELS[this.level()].tracks;
    if (!count) return;
    if (project.tracks.length > most) { this.say(`There is room for ${most} tracks`); return; }
    this.edit(project, 'Split the harmonies');
  };

  addVoice = (): string => { const t = E.voiceTrack(this.view.project); if (this.full()) return ''; this.edit(E.addTrack(this.view.project, t), 'Added a track'); this.set({ trackId: t.id, regionId: '' }); return t.id; };
  /** Is there room for one more track? Says so when there is not. */
  room = (): boolean => !this.full();
  private full(): boolean {
    const most = LEVELS[this.level()].tracks;
    if (this.view.project.tracks.length < most) return false;
    this.say(`This phone is set to ${most} tracks. Settings, Audio Engine, Balanced allows 24.`);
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
      const asset = { id: target.id, file: target.file, kind: 'import' as const, name, channels: r.channels, frames: r.frames, sampleRate: 48000 };
      let next = E.addImport(p, asset, role);
      const track = next.tracks[next.tracks.length - 1], first = !p.tracks.some((t) => t.clips.length);
      // The first sound of a song sets its tempo. Later ones only say theirs.
      this.set({ busy: 'Finding the tempo' });
      const found = await engine.tempo(target.uri).catch(() => null), bpm = E.tempoInName(name) ?? found?.bpm ?? 0;
      if (bpm) next = { ...next, assets: next.assets.map((a) => (a.id === asset.id ? { ...a, bpm } : a)) };
      if (first && bpm) {
        next = E.setTempo(next, bpm);
        if (found && found.firstSound > 240 && found.firstSound < 48000 * 3) next = E.skipSilence(next, E.regions(next, track)[0].id, found.firstSound);
      }
      // The first beat of a song sets its key as well, also over a key that came from a voice.
      const lone = role === 'voice' ? first : role === 'beat' && !p.tracks.some((t) => t.role !== 'voice' && t.clips.length), sung = lone || (!next.key && role !== 'other') ? await this.keyOf(next, asset, role === 'voice').catch(() => null) : null;
      if (sung && !next.key) next = T.setKey(next, sung);
      this.edit(next, 'Added a beat');
      if (sung && p.key) void this.offerKey(next.id, asset.id, sung);
      this.set({ trackId: track.id });
      const key = next.key && !p.key ? `, ${T.keyName(next.key)}` : '';
      if (first) this.say(bpm ? `${next.tempoMap[0].bpm} BPM${key}` : `No steady beat found. The tempo stays at ${p.tempoMap[0].bpm} BPM${key}`);
      else if (bpm && Math.abs(bpm - p.tempoMap[0].bpm) >= 0.5) this.say(`This is ${bpm} BPM, your song is ${p.tempoMap[0].bpm}`, { label: 'Match', run: () => this.matchTempo(E.regions(this.view.project, this.view.project.tracks.find((t) => t.id === track.id)!)[0]?.id ?? '') });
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
  toggleClick = (): void => { this.set({ click: !this.view.click }); this.applyClick(); };

  private async load(recordOn = ''): Promise<void> {
    if (this.ears) await this.tuner(false);
    if (this.view.panel === 'tuner') this.set({ panel: '' });
    await player().close();
    await this.listen(this.view.project);
    await engine.setLevel(this.level());
    await engine.setSong(this.song(this.view.project, recordOn));
    this.known = new Set(this.view.project.tracks.filter((t) => t.tune).map((t) => t.id));
    this.fxTypes = new Map(this.view.project.tracks.map((t) => [t.id, t.effects.map((e) => e.type).join()]));
    this.applyMeter();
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
        const length = E.songLength(this.view.project);
        this.sendLoop();
        if (length) await engine.play(at < length ? at : this.first()); else { this.quiet(); return; }
      } while (this.again && this.view.mode === 'playing');
    } catch (e) { this.quiet(); this.say(e instanceof Error ? e.message : String(e)); }
    finally { this.reloading = false; }
  }
  private again = false;

  play = () => this.run('', async () => {
    const length = E.songLength(this.view.project);
    if (!length) { this.say('Nothing to play yet'); return; }
    this.settle();
    const loop = E.loopOf(this.view.project);
    let from = this.clock.position >= length - 2400 ? 0 : this.clock.position;
    if (loop.on && (from < loop.start || from >= loop.end)) from = loop.start;
    this.sendLoop();
    await this.load();
    await engine.play(from);
    this.begin('playing');
    this.tick({ position: from, mark: from });
  });
  /** The marked part repeats, or without one the whole song. */
  private sendLoop(): void { const p = this.view.project, l = E.loopOf(p); engine.setLoop(l.on ? l.start : 0, l.on ? l.end : E.songLength(p)); }
  private first = (): number => { const l = E.loopOf(this.view.project); return l.on ? l.start : 0; };
  /** Changes the part that repeats. Heard at once, also while playing. */
  loop = (l: E.Loop): void => {
    const next = E.setLoop(this.view.project, l), now = E.loopOf(next);
    this.edit(next, 'Changed the loop', { sound: false, undo: false });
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
    if (now.headphones === 'bluetooth' && !this.warned) { if (!await ask({ title: 'Bluetooth earphones', text: 'The beat reaches them late, so your voice will not sit on it. Wired earphones do not have this problem.', yes: 'Record anyway', no: 'Cancel' })) return; this.warned = true; }
    if (now.freeStorageMb < LONG_ENOUGH) throw new Error(`Less than ${LONG_ENOUGH} MB of storage is free. Please make room first.`);
    this.settle(); this.closeTool(); this.promote(); await this.keeping;
    let p = this.view.project, track = this.track();
    if (!track || track.role === 'beat' || track.type !== 'audio') track = p.tracks.find((t) => t.role !== 'beat' && t.type === 'audio');
    if (!track) { if (this.full()) return; track = E.voiceTrack(p); p = E.addTrack(p, track); this.put(p, false); }
    this.set({ trackId: track.id, panel: 'voice', tab: 'tracks', mixer: false, regionId: '', lastTake: '' });
    this.livePeaks = [];
    // With the loop on, the part comes round until Stop, and every round is a take.
    const l = E.loopOf(p), round = l.on ? l.end - l.start : 0, from = round ? l.start : Math.max(0, Math.round(this.clock.position)), target = S.newAudioFile(p);
    const chosen = track.input ?? this.view.settings.input, input = chosen && engine.inputs().find((x) => x.kind === chosen);
    engine.setInputDevice(input ? input.id : 0);
    if (chosen && !input) this.say(chosen === 'phone' ? 'The phone microphone was not found. Another one is used.' : 'That microphone is not plugged in. Another one is used.');
    await this.load(track.id);
    // From here on the take is safe: if the app dies, this note brings it back.
    await S.beginTake(p, { id: target.id, file: target.file, startFrame: from, trackId: track.id, delayMs: now.headphones === 'none' ? this.view.settings.speakerDelayMs : undefined, ...(round ? { round } : {}) });
    await this.writeSession();
    if (round) engine.setLoop(l.start, l.end);
    try { await engine.record(target.uri, from, this.view.settings.countInBars ?? 1, round > 0); } catch (e) { S.endTake(p); throw e; }
    this.take = { id: target.id, file: target.file, trackId: track.id, from, round };
    this.set({ round: round ? 1 : 0 });
    this.tick({ position: from, mark: from });
    this.begin('recording');
  });

  private warned = false; // about Bluetooth, once is enough
  private begin(mode: Mode): void {
    this.partEnd = 0;
    this.set({ mode });
    this.tick({ mode, output: 0, input: 0 });
    if (this.timer) clearInterval(this.timer);
    this.timer = setInterval(this.look, LIVE);
  }
  private quiet(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.set({ mode: 'stopped', counting: 0, round: 0 });
    this.tick({ mode: 'stopped', output: 0, input: 0 });
    this.pulse();
  }
  private look = (): void => {
    if (this.reloading || this.stopping) return;
    const s = engine.status(), recording = this.view.mode === 'recording';
    if (recording && this.take) {
      const left = this.take.from - s.position, counting = left > 0 ? Math.ceil(left / E.framesPerBeat(this.view.project) - 0.001) : 0;
      if (counting !== this.view.counting) this.set({ counting });
      const last = this.livePeaks[this.livePeaks.length - 1];
      if (last && s.position < last.frame - 480) { this.livePeaks = []; this.set({ round: this.view.round + 1 }); }
      if (!left || left < 0) this.livePeaks.push({ frame: s.position, peak: s.inputPeak });
    }
    this.tick({ ...(this.grabbed || this.clock.glide ? {} : { position: s.position }), output: s.outputPeak, input: s.inputPeak });
    this.pulse();
    if (this.partEnd && s.position >= this.partEnd) { const back = this.partBack; this.partEnd = 0; void this.stop().then(() => this.seek(back)); return; }
    if (Date.now() - this.noted > 3000) void this.writeSession();
    const why = s.state === 'deviceLost' ? 'The earphones or sound device were disconnected.' : s.interrupted ? 'Another app or a call took over the sound.' : s.recordingFailed ? 'Storage is full.' : '';
    if (why) void this.stop(why);
    // Behind the end of the song, or behind the marked part, it goes on from the first place.
    else if (s.state === 'ended') { if (recording || this.partEnd) void this.stop(); else this.seek(this.first(), true); }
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
    this.scrubbing = false;
    if (!take) { this.tick({ position: Math.max(0, at) }); this.noteSession(); if (reason) this.say(reason); return; }
    const p = this.view.project;
    if (result.frames <= 0) { S.endTake(p); this.tick({ position: take.from }); this.say(reason || 'Nothing was recorded.'); return; }
    // The measured delay is the most reliable, but it was taken through the
    // speaker. With earphones the system's own estimate comes first.
    const own = this.view.settings.speakerDelayMs, wired = engine.deviceInfo().headphones !== 'none', reported = result.delayMs >= 0 ? result.delayMs : undefined;
    const delay = (wired ? reported ?? own : own ?? reported) ?? 0;
    const count = p.assets.filter((a) => a.kind === 'recording').length + 1;
    const next = take.round ? E.addRounds(p, { id: take.id, file: take.file, kind: 'recording', name: '', channels: 1, frames: result.frames, sampleRate: 48000 }, { start: result.startFrame, length: take.round }, delay, count, take.trackId) : E.addTake(p, { id: take.id, file: take.file, kind: 'recording', name: `Take ${count}`, channels: 1, frames: result.frames, sampleRate: 48000 }, result.startFrame, delay, take.trackId);
    this.edit(next, 'Recorded a take');
    await this.save();
    S.endTake(p);
    void S.findNotes(next).catch(() => {}); // a tuned track is ready before it is played
    const beat = p.tracks.some((t) => t.role !== 'voice' && t.clips.length);
    if (!beat && (!p.key || !p.tracks.some((t) => t.clips.length))) void this.newKey(next, next.assets.find((a) => a.id === take.id)!, true);
    const region = E.regions(next, next.tracks.find((t) => t.id === take.trackId)!).find((r) => r.group.takes.some((k) => k.asset === take.id));
    this.set({ lastTake: region?.id ?? '', regionId: region?.id ?? '' });
    // Ready to listen to what was just sung.
    this.tick({ position: result.startFrame, mark: result.startFrame });
    this.noteSession();
    const problem = [reason, result.ok ? '' : result.error, result.lostFrames ? 'Storage was too slow for a moment, so a little sound is missing.' : ''].filter(Boolean).join(' ');
    if (problem) this.say(problem);
  }

  // ---- Moving through the song by hand ----
  private grabbed = false;
  private glideFrame = 0;
  private scrubbing = false; // the sound follows the finger
  private ready: Promise<unknown> = Promise.resolve();
  private lineAt = 0;
  private lines = () => { const p = this.view.project, beat = E.framesPerBeat(p); return { bar: E.framesPerBar(p), beat, grid: beat / E.gridSteps(p, this.view.zoom / 48000) }; };
  /** A finger lies on the song. True when it was still gliding, so this touch only stops it. */
  grab = (): boolean => { const was = !!this.clock.glide; this.settle(); this.grabbed = this.view.mode !== 'recording'; this.tick({ touched: Date.now() }); return was; };
  /** `speed`: of the finger, in points per ms. A slow one feels the lines of the ruler while snap is on. */
  drag = (frame: number, speed = 9): void => {
    if (this.view.mode === 'recording') return;
    let position = Math.max(0, frame);
    if (this.view.snap && Math.abs(speed) < HARD) {
      const scale = this.view.zoom / 48000, step = restingLine(this.lines(), scale), line = Math.round(position / step);
      position = Math.max(0, magnet(position, step, scale));
      if (line !== this.lineAt && Math.abs(position / step - line) * step * scale < 3) { this.lineAt = line; engine.feel(); }
    }
    this.follow(position);
    this.tick({ position, hand: true });
  };
  /** While the song plays, it is heard wherever it is moved. */
  private follow(position: number): void {
    if (this.view.mode !== 'playing') return;
    if (!this.scrubbing) { this.scrubbing = true; this.ready = engine.scrubStart(this.clock.position).catch(() => {}); }
    engine.scrubTo(position);
  }
  /** The finger lifts with a speed in points per ms, and the song flows on. */
  fling = (speed: number): void => {
    this.grabbed = false;
    const v = this.view, p = v.project, at = this.clock.position, scale = v.zoom / 48000;
    if (v.mode === 'recording') return;
    const glide = landing({ at, speed: -speed / scale, scale, snap: v.snap, end: E.songLength(p) + E.framesPerBar(p) * 4, ...this.lines() });
    if (glide.ms < 8) { this.seek(glide.to); return; }
    const begun = Date.now();
    this.tick({ glide, hand: false });
    const step = () => {
      const x = (Date.now() - begun) / glide.ms;
      if (x >= 1) { this.seek(glide.to); return; }
      const position = at + (glide.to - at) * glideCurve(x, glide.k);
      this.follow(position);
      this.tick({ position });
      this.glideFrame = requestAnimationFrame(step);
    };
    this.glideFrame = requestAnimationFrame(step);
  };
  /** Stops a glide where it is. */
  settle = (): void => { this.grabbed = false; if (this.clock.hand) this.tick({ hand: false }); if (!this.clock.glide) return; cancelAnimationFrame(this.glideFrame); this.tick({ glide: null, position: Math.round(this.clock.position) }); };
  /** The finger lifts without a movement of its own. A playing song goes on from here. */
  letGo = (): void => { this.settle(); if (this.scrubbing) this.seek(this.clock.position); };

  // ---- Clip tools ----
  private region = (id = this.view.regionId) => E.findRegion(this.view.project, id)?.region;
  openTool = (kind: ToolKind): void => {
    const r = this.region();
    if (!r || this.view.mode === 'recording') return;
    this.closeTool();
    const now = E.treatmentOf(this.view.project, r.id), g = r.group;
    this.toolBase = this.view.project;
    this.toolUsed = false;
    this.set({ panel: '', mixer: false, tab: 'tracks', tool: { kind, regionId: r.id, working: -1, second: g.fadeOutFrames, value: { gain: g.gainDb, transpose: now.semitones, stretch: now.speed, shift: 0, fade: g.fadeInFrames, denoise: now.denoise }[kind] } });
  };
  private toolUsed = false;
  /** `live`: the finger is still on the slider. The clip is drawn, and heard once it lifts. */
  turn = (value: number, second = this.view.tool?.second ?? 0, live = false): void => {
    const t = this.view.tool, base = this.toolBase;
    if (!t || !base) return;
    this.set({ tool: { ...t, value, second } });
    if (t.kind === 'transpose' || t.kind === 'stretch' || t.kind === 'denoise') { if (!live) this.change({ [t.kind === 'transpose' ? 'semitones' : t.kind === 'stretch' ? 'speed' : 'denoise']: value }); return; }
    const next = t.kind === 'gain' ? E.setRegion(base, t.regionId, { gainDb: value }) : t.kind === 'fade' ? E.setRegion(base, t.regionId, { fadeInFrames: Math.round(value), fadeOutFrames: Math.round(second) }) : E.nudgeRegion(base, t.regionId, Math.round(value * 48));
    if (live) this.set({ project: next }); else this.keepTool(next);
  };
  /** However often a slider moves, it is one step for Undo. */
  private keepTool(next: Project): void {
    const what = { gain: 'Changed the gain', transpose: 'Transposed a clip', stretch: 'Changed the speed of a clip', shift: 'Shifted a clip', fade: 'Changed the fades', denoise: 'Took noise away' }[this.view.tool!.kind];
    if (!this.toolUsed) { this.past = [...this.past.slice(-59), this.toolBase!]; this.future = []; this.toolUsed = true; }
    const before = this.view.project, base = this.toolBase!;
    this.edit(next, what, { undo: false });
    // What the slider made on the way here is not needed any more.
    for (const a of before.assets) if (a.origin && !next.assets.some((x) => x.id === a.id) && !base.assets.some((x) => x.id === a.id)) S.deleteFile(S.assetUri(before)(a));
  }
  private change(want: Partial<E.Treatment>): void {
    const t = this.view.tool!, base = this.toolBase!;
    void this.make(base, t.regionId, { ...E.treatmentOf(base, t.regionId), ...want }).then((next) => { if (next && this.view.tool?.regionId === t.regionId && this.view.tool.kind === t.kind) this.keepTool(next); });
  }
  private making = 0;
  /** Lets the engine make the sounds a change needs. Nothing comes back when a newer change took over, or it failed. */
  private async make(p: Project, regionId: string, want: E.Treatment): Promise<Project | null> {
    const mine = ++this.making, r = E.treatRegion(p, regionId, want, (id) => `audio/${id}.wav`), made: string[] = [];
    engine.treatCancel();
    if (!r) return null;
    const show = (working: number) => { if (mine === this.making && this.view.tool) this.set({ tool: { ...this.view.tool, working } }); };
    const all = r.renders.length, timer = setInterval(() => show((made.length + engine.treatProgress()) / Math.max(1, all)), 150);
    try {
      if (all) {
        show(0);
        if (engine.deviceInfo().freeStorageMb < LONG_ENOUGH) throw new Error(`Less than ${LONG_ENOUGH} MB of storage is free. Please make room first.`);
      }
      const uri = S.assetUri(p), sizes = new Map<string, number>();
      for (const x of r.renders) {
        const done = await engine.treat(uri(x.source), uri(x.asset), { ...x.asset.origin!, voice: x.voice });
        if (mine !== this.making) return null;
        made.push(x.asset.id); sizes.set(x.asset.id, done.frames);
      }
      return { ...r.project, assets: r.project.assets.map((a) => (sizes.has(a.id) ? { ...a, frames: sizes.get(a.id)! } : a)) };
    } catch (e) {
      if (mine === this.making) this.say(e instanceof Error ? e.message : String(e));
      return null;
    } finally { clearInterval(timer); show(-1); }
  }
  /** Keeps what was turned. */
  closeTool = (): void => { if (!this.view.tool) return; if (this.view.tool.working >= 0) { this.making++; engine.treatCancel(); } this.toolBase = null; this.set({ tool: null }); };
  /** Puts the clip back as it was when the tool opened. */
  cancelTool = (): void => {
    const base = this.toolBase, used = this.toolUsed;
    this.closeTool();
    if (used) { this.undo(); this.future = []; this.set({ canRedo: false }); } else if (base && base !== this.view.project) this.set({ project: base });
  };
  private once = (id: string, change: Partial<E.Treatment>, what: string, busy: string, said: string) => this.run(busy, async () => {
    const p = this.view.project, next = await this.make(p, id, { ...E.treatmentOf(p, id), ...change });
    if (next && this.view.project === p) { this.edit(next, what); if (said) this.say(said); }
  });
  reverse = (): void => { const r = this.region(); if (r) void this.once(r.id, { reverse: !E.treatmentOf(this.view.project, r.id).reverse }, 'Reversed a clip', 'Reversing', ''); };
  /** Speeds a clip up or down, so that its beat fits the song. */
  matchTempo = (id = this.view.regionId): void => {
    const p = this.view.project, r = this.region(id), a = r && p.assets.find((x) => x.id === r.group.takes[0].asset);
    if (!r || !a) return;
    void (async () => {
      const source = p.assets.find((x) => x.id === a.origin?.asset) ?? a, bpm = source.bpm ?? (await engine.tempo(S.assetUri(p)(source)).catch(() => null))?.bpm;
      if (!bpm) { this.say('No steady beat was found in this clip.'); return; }
      // Half or double time counts as the same beat.
      let speed = p.tempoMap[0].bpm / bpm;
      while (speed > 1.45) speed /= 2;
      while (speed < 0.69) speed *= 2;
      speed = Math.round(speed * 10000) / 10000;
      if (this.view.tool?.kind === 'stretch' && this.view.tool.regionId === id) this.turn(speed); else await this.once(id, { speed }, 'Matched the tempo', 'Matching the tempo', `Now ${p.tempoMap[0].bpm} BPM`);
    })();
  };
  /** As loud as it can be without distortion. */
  normalize = (): Promise<unknown> => this.run('', async () => {
    const p = this.view.project, r = this.region();
    if (!r) return;
    const uri = S.assetUri(p), tops = await Promise.all(r.clips.map((c) => engine.peakBetween(uri(p.assets.find((a) => a.id === c.asset)!), c.sourceStartFrame, c.lengthFrames))), top = Math.max(...tops);
    if (!(top > 0.0005)) { this.say('This clip is silent.'); return; }
    const gainDb = Math.round(Math.max(-60, Math.min(24, -1 - 20 * Math.log10(top))) * 10) / 10, by = gainDb - r.group.gainDb;
    if (Math.abs(by) < 0.1) { this.say('This clip is already as loud as it can be.'); return; }
    this.edit(E.setRegion(p, r.id, { gainDb }), 'Normalized a clip');
    this.say(`${by > 0 ? '+' : ''}${by.toFixed(1)} dB`);
  });

  /** `quietly`: this is not a place the user chose, so the way back stays the same. */
  seek = (frame: number, quietly = false): void => {
    this.settle();
    const position = Math.max(0, Math.round(frame));
    if (this.view.mode === 'recording') return;
    this.tick({ position, ...(quietly ? {} : { mark: position }) });
    this.noteSession();
    if (this.view.mode === 'playing') { this.scrubbing = false; void this.ready.then(() => engine.play(position)).catch(() => void this.stop()); }
  };
  toStart = (): void => this.seek(0, true);
  private tapped = 0;
  /** One tap goes back to where the user last was, at once. Two quick taps go to the beginning. */
  toMark = (): void => { const now = Date.now(), twice = now - this.tapped < 380; this.tapped = twice ? 0 : now; engine.feel(); this.seek(twice ? 0 : this.clock.mark, true); };

  measureDelay = () => this.run('Listening', async () => {
    await this.stop();
    await player().close();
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

/** "Recorded a take, changed the mix": what a version is remembered by. */
export function summary(changes: string[]): string {
  const list = [...new Set(changes.filter(Boolean))].slice(-3).reverse();
  return list.length ? list.map((x, i) => (i ? x[0].toLowerCase() + x.slice(1) : x)).join(', ') : 'Small changes';
}

let one: Studio | null = null;
export const studio = (): Studio => (one ??= new Studio());
/** The part of the studio a screen shows. It redraws only when that changes. */
export const useStudio = (): View => useSyncExternalStore(studio().subscribe, () => studio().view);
