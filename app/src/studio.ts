// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import * as DocumentPicker from 'expo-document-picker';
import { useSyncExternalStore } from 'react';
import { AppState, PermissionsAndroid } from 'react-native';

import { ask, choose, tell } from './ask';
import * as E from './edit';
import * as F from './effects';
import { engine, LEVELS, suggestedLevel, type DeviceInfo, type Level } from './engine';
import { fromTemplate, type Template } from './templates';
import type { LaterId } from './later';
import { forget, placeName, placeOf, ROOT, step, type Place } from './trail';
import * as A from './align';
import * as G from './arrange';
import * as B from './blocks';
import * as L from './lanes';
import * as V from './moves';
import * as M from './snapshots';
import * as W from './timefx';
import * as R from './routes';
import * as P from './sections';
import * as T from './tune';
import { createProject, newId, dbToGain, engineEffects, engineRoute, toEngineSong, type AutoBlock, type AutomationPoint, type Finish, type Project, type Asset, type SongKey, type FadeShape, type TimeFx, type Track, type Tune, beatsPerBar, tempoOf } from './format';
import { hitsOf, hitText, middleNote, shapeOf, type KeysMade, type KeysPlan } from './keys';
import { phraseNote, putSound as placeSound, recipe, songNote, type Sound } from './sounds';
import { masterChain, mixSign, placeChain, setFinish } from './master';
import { player } from './player';
import { glideCurve, HARD, landing, magnet, restingLine, type Glide } from './scroll';
import { voiceOf, type Own, type Voice } from './ready';
import * as S from './storage';
import { C, TRACK_COLORS } from './ui/theme';
import { plainly } from './words';

// Everything the studio does, apart from how it looks. The screens show what
// is here and call these functions. Sound is made only by the C++ engine: this
// file sends it commands and asks, about twelve times a second, where it is.

export type Tab = 'tracks' | 'lyrics' | 'advanced' | 'settings';
export type Page = '' | 'recording' | 'engine' | LaterId; // what is open in a tab
/** In the effects: the chain, the list to add from, or nothing but the presets. */
export type Rack = '' | 'chain' | 'add';
/** One line of a voice that is sung again: only what lies between the two places is recorded. */
export interface Fix { trackId: string; start: number; end: number; /** Two places set by hand, not a line that was found. */ punch?: boolean }
/** The end of a recording that goes on until it is stopped. */
const OPEN_END = 1e12;
export type Inner = '' | 'advanced' | 'notes' | 'pick'; // how deep in pitch correction
export type Panel = '' | 'sounds' | 'voice' | 'effects' | 'pitch' | 'takes' | 'master' | 'tuner';
export type Mode = 'stopped' | 'playing' | 'recording';
/** What can be turned on one clip. While one is open, its sliders stand where the record button was. */
export type ToolKind = 'gain' | 'transpose' | 'stretch' | 'shift' | 'fade' | 'denoise';
export interface Tool { kind: ToolKind; regionId: string; value: number; second: number; working: number; shapes?: [FadeShape, FadeShape] } // `second`: fade out. `working`: 0 to 1, or -1 when nothing is being made
export interface Action { label: string; run: () => unknown }

/** The sounds of the metronome, in the order of the engine. All of them are made there. */
export const CLICKS: { id: string; name: string; n: number }[] = [{ id: 'beep', name: 'Beep', n: 0 }, { id: 'tick', name: 'Tick', n: 1 }, { id: 'hat', name: 'Hi-hat', n: 2 }, { id: 'cowbell', name: 'Cowbell', n: 3 }];
/** Every line that has points stands under its track. */
const linesIn = (p: Project): Record<string, string[]> => Object.fromEntries([...p.tracks, L.wholeOf(p)].map((t) => [t.id, L.movedKnobs(t)] as const).filter(([, x]) => x.length));

export interface View {
  project: Project;
  mode: Mode;
  counting: number; // beats left in the count-in, 0 when none
  busy: string;
  heard: string; // the sound that is being tried
  message: string;
  good: boolean; // the message is good news, shown in our green
  copied: E.Copied | null; // the clips that wait to be pasted
  many: string[]; // several clips are chosen at once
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
  /** Heard alone for as long as its effect is open: one band, or what an effect takes away. Never saved. */
  alone: { unit: string; n: number } | null;
  unit: string; // the effect that is open in the chain
  mixer: boolean;
  strip: boolean; // the mixer strip of the chosen track, beside or under what is open
  lines: Record<string, string[]>; // the lines of automation that stand under a track, from the top
  time: string; // the play with time that is chosen
  dot: { trackId: string; target: string; at: number } | null; // the point of a line that is chosen
  block: string; // the chosen block of automation
  turning: string; // the block whose movement is being turned
  moving: string; // the track that ready movements are looked for
  pen: '' | 'draw' | 'choose'; // what a finger does on a line: sets points, draws it, or chooses a piece of it
  span: (L.Span & { trackId: string; target: string }) | null; // the chosen piece of a line
  compare: { a: string; b: string; on: 'a' | 'b'; even: boolean; loud: [number, number] | null } | null; // two mixes against each other
  asSung: boolean; // the voices are heard as they were sung, to compare
  place: string; // how the song sounds elsewhere, see PLACES
  stepAlone: string; // one step of the mastering by itself
  way: R.Way | null; // one way on the map is heard alone. `to` '' is the one into the whole song or a group
  shape: { trackId: string; target: string } | null; // the sliders for the height and the strength of a line are open
  writing: boolean; // knobs that move while the song plays write their line
  fix: Fix | null;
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

const FAR = 48000 * 3600 * 5; // the song can be moved this far, five hours
const OLDER = 'The newest, before you worked on an older one';
const LIVE = 80; // ms between two looks at the engine
const LONG_ENOUGH = 200; // MB that must be free before recording

/** One step for Undo: the song as it was, and what was done to it then. */
interface Step { p: Project; what: string }

/** What is played on the keys: one of our sounds, a clip of the song, or the piece a phrase was made of. */
export interface KeysFrom { sound?: Sound; region?: string; piece?: KeysMade['piece']; root: number }
export class Studio {
  readonly phone: DeviceInfo = engine.deviceInfo();
  view: View = {
    block: '', turning: '', moving: '', project: createProject('New song'), mode: 'stopped', counting: 0, busy: '', heard: '', message: '', good: false, copied: null, many: [], spot: false, alone: null, metered: '', action: null, tool: null, version: '', tab: 'tracks', page: '', panel: '', inner: '', rack: '', unit: '', mixer: false, strip: false, lines: {}, time: '', dot: null, span: null, shape: null, way: null, asSung: false, place: '', stepAlone: '', compare: null, pen: '', writing: false, fix: null, round: 0, trackId: '', regionId: '', snap: true, zoom: 48,
    click: false, canUndo: false, canRedo: false, lastTake: '', settings: {},
  };
  clock: Clock = { position: 0, output: 0, input: 0, mode: 'stopped', at: 0, glide: null, hand: false, mark: 0, touched: 0 };
  /** Loudness of the running take, one value per look, for drawing it live. */
  livePeaks: { frame: number; peak: number }[] = [];

  private forgetPeaks(): void { this.livePeaks = []; engine.songSung(0, -1); }

  private watchers = new Set<() => void>();
  private ticks = new Set<(c: Clock) => void>();
  private past: Step[] = [];
  private future: Step[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;
  private take: { id: string; file: string; trackId: string; from: number; round: number; part: { start: number; end: number } | null } | null = null;
  private open = false;
  private changes: string[] = []; // what was done since the last kept version
  private newest: Project | null = null; // the real song, while an earlier version is open and unchanged
  private base: Project; // the song as the user saved it last
  private born = false; // made just now, and never saved
  private kept = false; // is `base` written down beside the song?
  private older = false; // `base` was put aside for an earlier version
  private toolBase: Project | null = null;
  private messageTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    this.base = this.view.project;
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
  private hadClip = ''; // the clip that was chosen when the song was left for another tab
  private lastClip = ''; // and the last one that was chosen at all
  /** The clip a tool opens with: the one that was chosen, or else the one at the line. */
  private clipFor(page: string): string {
    const p = this.view.project, there = (id: string) => (id && E.findRegion(p, id) ? id : '');
    if (page === 'align' || page === 'keys') return there(this.hadClip);
    const own = this.track(), at = this.clock.position, all = [...(own ? [own] : []), ...p.tracks].map((t) => E.regions(p, t));
    return there(this.hadClip) || there(this.lastClip) || (all.flatMap((r) => r.filter((x) => at >= x.start && at < x.end))[0] ?? all.flat()[0])?.id || '';
  }
  set(change: Partial<View>): void {
    if (change.regionId) this.lastClip = change.regionId;
    if (this.view.tab === 'tracks' && 'tab' in change && change.tab !== 'tracks') this.hadClip = this.view.regionId;
    // A tapped empty place is forgotten as soon as anything else is chosen.
    if ('tab' in change && !('page' in change)) change = { ...change, page: '' };
    if (change.page && change.page !== this.view.page && ['slicer', 'warp', 'align', 'keys'].includes(change.page) && !('regionId' in change ? change.regionId : this.view.regionId)) change = { ...change, regionId: this.clipFor(change.page) };
    if (('tab' in change || 'panel' in change || ('trackId' in change && change.trackId !== this.view.trackId)) && !('rack' in change)) change = { ...change, rack: '', unit: '' };
    if (('tab' in change || 'page' in change || 'panel' in change || ('trackId' in change && change.trackId !== this.view.trackId)) && !('inner' in change)) change = { ...change, inner: '' };
    if (change.rack && !this.view.rack) { const t = this.view.project.tracks.find((x) => x.id === (change.trackId ?? this.view.trackId)); this.entry = t ? { id: t.id, track: t } : null; }
    const from = placeOf(this.view);
    if (this.view.strip && !('strip' in change)) { const n = { ...this.view, ...change }; if (n.mixer || (n.tab === 'tracks' && !['voice', 'effects', 'pitch'].includes(n.panel))) change = { ...change, strip: false }; }
    // Several clips are chosen only for as long as nothing else is.
    if (this.view.many.length && !('many' in change) && (change.regionId || 'tab' in change || change.panel || change.mixer || change.tool || change.mode === 'recording')) change = { ...change, many: [] };
    // The pen is put away with the page it was taken on.
    if (this.view.pen && !('pen' in change) && ('tab' in change || 'panel' in change || 'page' in change || change.mixer || change.mode === 'recording')) change = { ...change, pen: '', span: null, shape: null };
    // So is a chosen point of a line.
    if (this.view.dot && !('dot' in change) && (change.regionId || change.many?.length || 'tab' in change || 'page' in change || 'panel' in change || change.mixer || change.tool || change.mode === 'recording')) change = { ...change, dot: null };
    // And a chosen block. What it is chosen for closes with it.
    if (this.view.block && !('block' in change) && (change.regionId || change.many?.length || 'tab' in change || 'page' in change || change.panel || change.mixer || change.tool || change.mode === 'recording')) change = { ...change, block: '' };
    if (change.block) change = { regionId: '', many: [], ...change };
    if (this.view.turning && !('turning' in change) && 'block' in change && change.block !== this.view.turning) change = { ...change, turning: '' };
    if (change.rack !== undefined && change.rack !== 'add') this.fresh = false;
    if (change.zoom) engine.songZoom(change.zoom);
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
  private tick(change: Partial<Clock>): void { this.clock = { ...this.clock, ...change, at: Date.now() }; this.show(change); this.ticks.forEach((f) => f(this.clock)); }
  /** The pictures of the song are told where it is. In between they go on by themselves. */
  private show(change: Partial<Clock>): void {
    const c = this.clock;
    if (change.glide) engine.songGlide(c.position, c.glide!.to, c.glide!.ms, c.glide!.k);
    else if (!c.glide) engine.songAt(c.position, c.mode !== 'stopped' && !this.grabbed && !c.hand, c.hand || 'touched' in change || 'hand' in change);
  }
  /** Two fingers zoom. Only the pictures follow, until the fingers let go: then the rest of the app gets to know. */
  private zooming = 0;
  zoomTo = (zoom: number): void => { this.zooming = zoom; engine.songZoom(zoom); };
  zoomed = (): void => { if (this.zooming) { const zoom = this.zooming; this.zooming = 0; this.set({ zoom }); } };
  say = (message: string, action: Action | null = null, good = false): void => {
    if (this.messageTimer) clearTimeout(this.messageTimer);
    this.set({ message, action, good });
    this.messageTimer = setTimeout(this.hush, action ? 3500 : Math.max(1600, Math.min(4200, message.length * 45)));
  };
  hush = (): void => { if (this.messageTimer) clearTimeout(this.messageTimer); this.messageTimer = null; if (this.view.message) this.set({ message: '', action: null }); };
  /** Runs one piece of work at a time and turns any problem into words. */
  run = async (busy: string, work: () => Promise<unknown>, /** It starts the song: when it fails, nothing may sound on. */ sounds = false): Promise<boolean> => {
    if (this.working) return false;
    // The way to the earphones may just be opening. A tap on Record waits that moment and is not lost.
    if (this.opening) { this.working = true; await this.opening; this.working = false; }
    this.working = true;
    this.set({ busy });
    try { await work(); return true; }
    catch (e) { const m = plainly(e); if (sounds && this.view.mode === 'stopped') await engine.stop().catch(() => {}); this.set({ busy: '' }); void tell('That did not work', m); return false; }
    finally { this.working = false; this.set({ busy: '' }); }
  };
  private working = false;
  busyNow = (): boolean => this.working;

  // ---- Songs ----
  loadSettings = async (): Promise<void> => this.set({ settings: await S.loadSettings() });
  changeSettings = async (change: Partial<S.PhoneSettings>): Promise<void> => { const settings = { ...this.view.settings, ...change }; this.set({ settings }); if ('clickVolume' in change || 'clickSound' in change) this.applyClick(); await S.saveSettings(settings); };
  level = (): Level => this.view.settings.level ?? suggestedLevel(this.phone);

  private enter(project: Project, at: Partial<View> = {}, position = 0, before: S.Before | null = null): void {
    this.base = before?.project ?? project; this.born = !!before?.born; this.kept = !!before; this.older = false;
    this.past = []; this.future = []; this.forgetPeaks(); this.changes = []; this.newest = null; this.toolBase = null; this.settle(); this.scrubbing = false; this.saved = project;
    const track = project.tracks.find((t) => t.id === at.trackId) ?? project.tracks.find((t) => t.role === 'voice') ?? project.tracks[0];
    this.trail = []; this.left = false;
    this.set({ tab: 'tracks', panel: '', mixer: false, regionId: '', lastTake: '', strip: false, lines: linesIn(project), time: '', dot: null, block: '', turning: '', moving: '', span: null, shape: null, way: null, asSung: false, place: '', stepAlone: '', compare: null, pen: '', writing: false, fix: null, round: 0, canUndo: false, canRedo: false, tool: null, version: '', message: '', action: null, copied: null, many: [], spot: false, alone: null, metered: '', ...at, project, trackId: track?.id ?? '' });
    this.trail = [];
    this.applyMeter();
    this.tick({ position, mark: position, output: 0, input: 0, mode: 'stopped' });
  }
  openSong = (id: string) => this.run('Opening', async () => {
    const { project, warnings } = await S.openProject(id);
    await S.sweepDiscarded(project);
    this.enter(project, {}, 0, await S.readBefore(id));
    if (warnings[0]) this.say(warnings[0]);
  });
  /** Opens an earlier version to listen, export or work on. The song itself changes only with the first edit, and is kept then. */
  openVersion = (id: string, name: string) => this.run('Opening', async () => {
    const now = (await S.openProject(id)).project, about = (await S.listVersions(id)).find((v) => v.name === name);
    const old = await S.readVersion(id, name), known = new Set(old.assets.map((a) => a.id));
    this.enter({ ...old, id, title: now.title, cover: now.cover, assets: [...old.assets, ...now.assets.filter((a) => !known.has(a.id))] }, { version: name });
    this.newest = now;
    const before = await S.readBefore(id);
    this.base = before?.project ?? now; this.kept = !!before;
    this.say(`${about?.title ? `"${about.title}"` : 'Earlier version'}. A change makes it the current one.`);
  });
  /** The first change to an earlier version: from now on it is the song. */
  private promote(): void {
    if (!this.newest) return;
    const kept = this.newest;
    this.newest = null;
    if (this.open) this.older = true; else this.keeping = S.keepVersion(kept, OLDER).catch(() => {});
    if (this.view.version) this.set({ version: '' });
  }
  private keeping: Promise<void> = Promise.resolve();
  newSong = async (title: string): Promise<void> => {
    const project = createProject(title);
    await S.saveProject(project); // it has a name, so it belongs in the list from now on
    this.enter(project);
    this.born = true;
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
      this.enter(project, { tab: tabs.find((t) => t === s.tab) ?? 'tracks', panel: panels.find((p) => p === s.panel && p !== 'takes') ?? '', trackId: s.trackId, zoom: Number.isFinite(s.zoom) ? Math.max(6, Math.min(1600, s.zoom)) : 48 }, Math.max(0, s.position || 0), await S.readBefore(s.projectId));
      if (warnings[0]) this.say(warnings[0]);
      return true;
    } catch { return false; }
  };
  /** The studio is on the screen. From now on its state survives anything. */
  arrive = (): void => { this.open = true; this.noteSession(); if (this.left) { this.left = false; void this.reopen(); } };
  private left = false;
  /** Is a song open in the studio right now? */
  isOpen = (): boolean => this.open;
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
  /** Is the song another one than the user saved last? Where the loop stands does not count, nor what was taken back again. */
  unsaved = (): boolean => { const sign = (p: Project) => JSON.stringify({ ...p, modifiedAt: '', assets: 0, settings: { ...p.settings, loop: 0 } }); return !this.newest && this.view.project !== this.base && sign(this.view.project) !== sign(this.base); };
  /** The way out of the studio. Asks when something is not saved. '' means the user stays, and 'thrown' that there is no song any more. `bring` opens the studio again when a discard is taken back. */
  leaving = async (bring: () => void): Promise<'' | 'left' | 'thrown'> => {
    await this.stop();
    this.settle(); this.closeTool();
    if (!this.unsaved()) { await this.leave(); return 'left'; }
    const way = await choose('Save changes?', 'You are leaving the studio.', [{ label: 'Save' }, { label: 'Discard', danger: true }, { label: 'Back to studio' }]);
    if (way === 0) { await this.leave(); this.say('Changes saved', null, true); return 'left'; }
    if (way === 1) { const thrown = this.born; await this.discard(bring); return thrown ? 'thrown' : 'left'; }
    return '';
  };
  /** Puts the song back as it was saved last. The message has a way back for a moment. */
  /** A song that never came to be, because its first sound could not be read. */
  abandon = async (): Promise<void> => { const { id } = this.view.project; if (this.saving) await this.saving; this.open = false; S.clearSession(); await S.dropBefore(id); S.deleteProject(id); };
  private async discard(bring: () => void): Promise<void> {
    const now = this.view.project, base = this.base, born = this.born, place = placeOf(this.view), { trackId, zoom } = this.view, position = this.clock.position, known = new Set(base.assets.map((a) => a.id));
    if (this.saving) await this.saving;
    this.open = false;
    S.clearSession();
    if (born) { await S.dropBefore(now.id); await S.trashProject(now.id); }
    else { await S.saveProject(base, true); await S.dropBefore(now.id); await S.noteDiscarded(now.id, now.assets.filter((a) => !known.has(a.id)).map((a) => a.file)); }
    this.enter(base);
    this.left = !born;
    this.say('No changes saved', { label: 'Undo', run: async () => {
      if (this.open) return;
      S.restoreProject(now.id); S.forgetDiscarded(now.id);
      await S.keepBefore({ project: base, born }); await S.saveProject(now);
      this.enter(now, { ...place, trackId, zoom }, position, { project: base, born });
      bring();
    } });
  }
  /** Closes the studio and keeps the song as it is, with a version of it. */
  leave = async (): Promise<void> => {
    await this.stop();
    this.settle(); this.closeTool();
    if (this.unsaved()) {
      await this.save();
      if (this.older) await S.keepVersion(this.base, OLDER);
      await S.keepVersion(this.view.project, summary(this.changes));
    } else if (!this.newest) await this.save();
    this.changes = []; this.older = false; this.born = false;
    this.open = false; this.left = true;
    if (!this.newest) this.base = this.view.project;
    if (this.kept) { this.kept = false; await S.dropBefore(this.view.project.id); }
    S.clearSession();
    // Sounds made for changes that were taken back are not needed any more.
    if (!this.newest) { try { const p = await S.tidySounds(this.view.project); if (p !== this.view.project) { this.base = p; this.set({ project: p }); } } catch { /* they only take space */ } }
  };
  /** Keeps the song as it is now, under a name. Named versions are never thrown away. */
  saveVersion = async (name: string, id = this.view.project.id): Promise<void> => {
    if (id === this.view.project.id && this.open) { await this.save(); if (this.older) await S.keepVersion(this.base, OLDER); await S.keepVersion(this.view.project, summary(this.changes), name); this.changes = []; await this.isSaved(); }
    else await S.keepVersion((await S.openProject(id)).project, '', name);
    this.say(`Saved "${name}"`, null, true);
  };
  /** What is here now is what the user saved. */
  private async isSaved(): Promise<void> { this.base = this.view.project; this.born = false; this.older = false; if (this.kept) { this.kept = false; await S.dropBefore(this.view.project.id); } }
  replaceWithVersion = (id: string, name: string) => this.run('Opening', async () => {
    const now = (await S.openProject(id)).project;
    await S.keepVersion(now, 'Before going back');
    const p = { ...(await S.readVersion(id, name)), id, title: now.title };
    // Recordings made since then stay in the song's folder and in its list.
    const known = new Set(p.assets.map((a) => a.id));
    await S.saveProject({ ...p, assets: [...p.assets, ...now.assets.filter((a) => !known.has(a.id))] });
  });

  // ---- Writing. Every change is written down at once, so nothing is lost when
  // the app dies. Saving is up to the user: until then, the state from before
  // lies beside the song. ----
  private saving: Promise<void> | null = null;
  private waiting = false;
  private saved: Project | null = null; // what is in the file already
  private guard = async (): Promise<void> => { if (!this.open || this.kept) return; this.kept = true; await S.keepBefore({ project: this.base, born: this.born }); };
  save = (): Promise<void> => {
    if (this.newest) return Promise.resolve(); // an earlier version that was only looked at
    if (this.saved === this.view.project && !this.saving) return Promise.resolve();
    if (this.saving) { this.waiting = true; return this.saving; }
    this.saving = (async () => {
      try { await this.keeping; await this.guard(); do { this.waiting = false; const now = this.view.project; await S.saveProject(now); this.saved = now; } while (this.waiting); }
      catch (e) { this.say(`Your song could not be saved: ${plainly(e)}`); }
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
  private leaveScreen = async (): Promise<void> => { this.hearSung(false); this.endCompare(false);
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
    next = G.tidyOrders(W.tidyTimes(R.settleRoutes(B.settleBlocks(before, next))));
    if (this.view.mode === 'recording' && o.sound !== false) { this.say('Stop recording first.'); return; }
    if (o.undo !== false) this.step(before, what);
    if (what && !this.changes.includes(what)) this.changes.push(what);
    this.put(next, o.sound !== false);
    if (tempoOf(next) !== tempoOf(before)) this.tempoMoved?.(tempoOf(before));
    // A movement goes around the place where its knob stands.
    if (o.sound === false && this.view.mode !== 'stopped' && !this.onTrial) for (const t of next.tracks) if (t.blocks && !before.tracks.includes(t)) this.hearLines(next, t.id);
    if (next.chords !== before.chords) { this.chordsMoved?.(); if (this.view.mode === 'playing' && o.sound === false) this.heardTune(next, next.tracks.filter((t) => t.tune?.on).map((t) => t.id)); }
  };
  /** Set by making.ts: clips that follow the song get their new tempo. */
  tempoMoved: ((was: number) => void) | null = null;
  /** And phrases that took the chords of the song are played again. */
  chordsMoved: (() => void) | null = null;
  private step(p: Project, what: string): void { this.past = [...this.past.slice(-59), { p, what }]; this.future = []; }
  private put(project: Project, sound: boolean): void {
    const { trackId, regionId, many } = this.view, still = many.filter((id) => E.findRegion(project, id));
    this.promote();
    this.set({
      project, canUndo: this.past.length > 0, canRedo: this.future.length > 0, regionId: regionId && E.findRegion(project, regionId) ? regionId : '', many: still.length > 1 ? still : [],
      trackId: project.tracks.some((t) => t.id === trackId) ? trackId : project.tracks[0]?.id ?? '',
    });
    if (this.view.fix && !project.tracks.some((t) => t.id === this.view.fix!.trackId)) this.set({ fix: null });
    const dot = this.view.dot;
    if (this.view.block && !B.findBlock(project, this.view.block)) this.set({ block: '', dot: null });
    if (dot && !this.pointsIn(L.holderOf(project, dot.trackId), dot.target)[dot.at]) this.set({ dot: null });
    const span = this.view.span;
    if (span && !L.targetOf(project, L.holderOf(project, span.trackId), span.target)) this.set({ span: null, shape: null });
    if (this.view.time && !W.timesOf(project).some((x) => x.id === this.view.time)) this.set({ time: '' });
    this.applyMeter();
    if (this.view.rack === 'chain' && this.view.unit && !this.track()?.effects.some((e) => e.id === this.view.unit)) this.set({ unit: this.track()?.effects[0]?.id ?? '', ...(this.track()?.effects.length ? {} : { rack: '' as const }) });
    void this.save();
    if (sound && this.view.mode === 'playing') void this.reload();
  }
  undo = (): void => { const s = this.view.mode === 'recording' ? undefined : this.past.pop(); if (!s) return; this.future.push({ p: this.view.project, what: s.what }); this.put(this.keepSounds(s.p), true); this.say(`Undid ${deed(s.what)}`); };
  redo = (): void => { const s = this.view.mode === 'recording' ? undefined : this.future.pop(); if (!s) return; this.past.push({ p: this.view.project, what: s.what }); this.put(this.keepSounds(s.p), true); this.say(`Redid ${deed(s.what)}`); };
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
  liveGain = (id: string, db: number): void => { if (this.move(id, 'gainDb', db, true)) return; engine.setTrackGain(this.index(id), dbToGain(db)); };
  livePan = (id: string, pan: number): void => { if (this.move(id, 'pan', pan, true)) return; engine.setTrackPan(this.index(id), pan); };
  mix = (id: string, change: Partial<Pick<Track, 'gainDb' | 'pan' | 'mute' | 'solo' | 'safe'>>): void => {
    const i = this.index(id);
    if (change.gainDb !== undefined && this.move(id, 'gainDb', change.gainDb, false)) return;
    if (change.pan !== undefined && this.move(id, 'pan', change.pan, false)) return;
    if (change.gainDb !== undefined) engine.setTrackGain(i, dbToGain(change.gainDb));
    if (change.pan !== undefined) engine.setTrackPan(i, change.pan);
    if (change.mute !== undefined && this.take?.trackId !== id) engine.setTrackMute(i, change.mute);
    if (change.solo !== undefined) engine.setTrackSolo(i, change.solo);
    if (change.safe !== undefined) engine.setTrackSafe(i, change.safe);
    this.edit(E.setTrack(this.view.project, id, change), 'Changed the mix', { sound: false });
  };
  liveMaster = (db: number): void => { if (this.move(L.WHOLE, 'gainDb', db, true)) return; engine.setMasterGain(dbToGain(db)); };
  master = (gainDb: number): void => { if (this.move(L.WHOLE, 'gainDb', gainDb, false)) return; this.liveMaster(gainDb); this.edit({ ...this.view.project, master: { ...this.view.project.master, gainDb } }, 'Changed the mix', { sound: false }); };

  // ---- Automation ----
  private grab1: { key: string; base: Project; points: ReturnType<typeof L.pointsOf>; from: number } | null = null; // a line that goes with its knob
  private moves: { key: string; id: string; g: L.Target; base: Project; old: ReturnType<typeof L.pointsOf>; list: { frame: number; value: number }[]; what: string } | null = null;
  /** Where the song is right now, between two looks at the engine. */
  now = (): number => { const c = this.clock; return Math.round(c.position + (c.mode === 'stopped' ? 0 : Math.min(160, Date.now() - c.at) * 48)); };
  /**
   * A knob is turned. Without a line, or while nothing is written, this is not
   * for here and the answer is false. While writing, the line takes every
   * movement. Otherwise a knob with a line takes the whole line along.
   */
  private move(id: string, target: string, value: number, live: boolean): boolean {
    const key = `${id}/${target}`, p = this.view.project, t = L.holderOf(p, id), g = L.targetOf(p, t, target);
    if (!t || !g) return false;
    this.touched.set(id, target);
    if (this.moves?.key === key || (this.view.writing && this.view.mode === 'playing')) { this.write(id, t, g, value, live); return true; }
    const points = L.pointsOf(t, target), laid = !points.length && !!t.blocks?.some((b) => b.target === target) && !g.step;
    if (!points.length && !laid) return false;
    if (this.grab1?.key !== key) { const line = L.heardLine(p, t, g); this.grab1 = { key, base: p, points, from: L.drawnOn(line, this.now(), g, line) }; }
    const from = this.grab1.from, next = laid ? V.liftBlocks(this.grab1.base, id, g, from, value) : L.setPoints(p, id, target, L.shiftLine(this.grab1.points, g, from, value));
    this.hearLines(next, id, target);
    if (live) return true;
    this.grab1 = null;
    this.edit(next, 'Changed a line', { sound: false });
    return true;
  }
  private write(id: string, t: Track, g: L.Target, value: number, live: boolean): void {
    const key = `${id}/${g.id}`, i = this.index(id), at = this.now();
    // What lies there as blocks becomes one line while it is written, and blocks again when the song stops.
    if (this.moves?.key !== key && id !== L.WHOLE && !L.pointsOf(t, g.id).length && B.clipsOf(t).length) { this.played.add(key); if (t.blocks?.some((b) => b.target === g.id)) { const p = V.toTrackLine(this.view.project, id, g.id); this.step(this.view.project, `Automated ${g.name.toLowerCase()}`); this.joined = true; this.put(p, false); t = p.tracks.find((x) => x.id === id)!; } }
    if (this.moves && this.moves.key !== key) this.closeMoves();
    if (!this.moves) {
      if (!live) { this.moves = { key, id, g, base: this.view.project, old: L.pointsOf(t, g.id), list: [{ frame: at, value }], what: g.name }; this.closeMoves(); return; }
      this.moves = { key, id, g, base: this.view.project, old: L.pointsOf(t, g.id), list: [], what: g.name };
      engine.holdKnob(i, this.engineKnob(t, g.id));
    }
    const m = this.moves, last = m.list[m.list.length - 1];
    // The song went back to the start of its loop: what was written so far stays, and a new movement begins.
    if (last && at < last.frame - 2400) { this.moves = null; const done = L.setPoints(this.view.project, id, g.id, L.writeMoves(m.old, m.list, g)); this.put(done, false); this.moves = { ...m, old: L.pointsOf(L.holderOf(done, id), g.id), list: [] }; }
    this.moves!.list.push({ frame: at, value });
    if (id === L.WHOLE) { if (g.id === 'gainDb') engine.setMasterGain(dbToGain(value)); else this.turnMaster(setFinish(this.view.project, { [g.id.slice(7)]: g.step ? value >= 0.5 : value })); }
    else if (g.id === 'gainDb') engine.setTrackGain(i, dbToGain(value)); else if (g.id === 'pan') engine.setTrackPan(i, value);
    else if (g.id.startsWith('sends/')) this.sendRoute(R.setSend(this.view.project, id, g.id.slice(6), value), id);
    // Autotune has no knob inside the engine, so it is worked out anew without its line.
    else if (g.id.startsWith('tune/')) this.heardTune(T.changeTune(L.setPoints(this.view.project, id, g.id, []), id, { [g.id.slice(5)]: value }), [id]);
    if (!live) this.closeMoves();
  }
  /** The finger let go: the movement becomes part of the line, as one step for Undo. */
  private closeMoves(): void {
    const m = this.moves;
    this.moves = null;
    if (!m || !m.list.length) return;
    const t = L.holderOf(this.view.project, m.id);
    if (!t) return;
    // Left where the finger let go, the knob stays there until the song stops. Then the old line comes back behind that place.
    const stay = !!this.view.settings.latch && this.view.writing && this.view.mode === 'playing', key = m.key, was = this.latched.get(key);
    const next = L.setPoints(this.view.project, m.id, m.g.id, L.writeMoves(m.old, m.list, m.g, stay ? Infinity : -1));
    if (stay) this.latched.set(key, { id: m.id, g: m.g, old: was?.old ?? m.old, last: m.list[m.list.length - 1].frame, value: m.list[m.list.length - 1].value });
    if (!this.joined) this.step(m.base, `Automated ${m.what.toLowerCase()}`);
    this.joined = false;
    this.edit(next, `Automated ${m.what.toLowerCase()}`, { sound: false, undo: false });
    this.showLine(m.id, m.g.id);
    this.hearLines(next, m.id, m.g.id);
    engine.holdKnob(this.index(m.id), '');
  }
  private joined = false; // the step for Undo is there already
  private latched = new Map<string, { id: string; g: L.Target; old: AutomationPoint[]; last: number; value: number }>();
  /** The song stops, or nothing is written any more: knobs that stayed where they were left give their line back from here on. */
  private unlatch(at: number): void {
    if (!this.latched.size) return;
    let p = this.view.project;
    const l = E.loopOf(p);
    for (const x of this.latched.values()) {
      // Round a loop the knob was held up to its end.
      const until = at > x.last ? at : l.on ? Math.max(l.end, x.last) : x.last, now = L.pointsOf(L.holderOf(p, x.id), x.g.id).filter((q) => q.frame <= x.last);
      if (now.length && x.old.length) p = L.setPoints(p, x.id, x.g.id, L.giveBack(now, x.old, until, x.g));
    }
    const ids = [...this.latched.values()];
    this.latched.clear();
    if (p === this.view.project) return;
    this.edit(p, '', { sound: false, undo: false });
    for (const x of ids) this.hearLines(p, x.id, x.g.id);
  }
  private engineKnob(t: Track, target: string): string {
    const [what, id, key] = target.split('/');
    return what === 'gainDb' ? 'gain' : what === 'finish' ? (id === 'amount' ? `fx:${masterChain(this.view.project.master.finish).findIndex((e) => e.type === 'million.limiter')}:gainDb` : '') : what === 'pan' ? 'pan' : what === 'sends' ? `send:${(t.sends ?? []).findIndex((s) => s.to === id)}` : what === 'effects' ? `fx:${t.effects.findIndex((e) => e.id === id)}:${key}` : '';
  }
  /** Gives the playing song the lines of a track. */
  private hearLines(p: Project, id: string, target = ''): void {
    if (this.view.mode === 'stopped') return;
    const t = L.holderOf(p, id);
    if (!t) return;
    if (target.startsWith('tune/')) this.heardTune(p, [id]); else engine.setLanes(this.index(id), L.engineLanes(p, t));
  }
  /** What moves the knobs of a track by itself. `live` while a finger moves: heard, but not saved yet. */
  mods = (id: string, next: Project, what: string, live = false): void => {
    if (!live) this.edit(next, what, { sound: false });
    void S.hearMods(next).then(() => { if (live || this.view.project.tracks.some((t) => t.id === id) || id === L.WHOLE) this.hearLines(live ? next : this.view.project, id); }).catch(() => {});
  };
  /** Puts points on a line. `live` while the finger moves: heard, but not saved yet. */
  line = (id: string, target: string, points: ReturnType<typeof L.pointsOf>, what: string, live = false): void => {
    const next = this.into(id, target, points);
    if (!live || !target.startsWith('tune/')) this.hearLines(next, id, target);
    if (live) return;
    const made = this.fresh1?.trackId === id && this.fresh1.target === target ? next.tracks.find((t) => t.id === id)?.blocks?.at(-1)?.id : '';
    this.edit(next, what, { sound: false });
    if (made) { this.fresh1 = null; this.set({ block: made }); }
  };
  // ---- Blocks: automation that lies on a clip ----
  /** A block that begins with the next point on this clip. */
  private fresh1: { trackId: string; target: string; clip: string } | null = null;
  /** The chosen block of this line, when its points are what one works on. */
  blockIn = (t: Track | undefined, target: string): AutoBlock | undefined => t?.blocks?.find((b) => b.id === this.view.block && b.target === target && !b.move);
  /** The points one works on: those of the chosen block, or the line of the track. */
  pointsIn = (t: Track | undefined, target: string): AutomationPoint[] => { const b = this.blockIn(t, target); if (!b || !t) return L.pointsOf(t, target); const from = B.editFrom(t, b); return b.points.map((q) => ({ ...q, frame: q.frame + from })); };
  private into(id: string, target: string, points: AutomationPoint[]): Project {
    const p = this.view.project, t = L.holderOf(p, id), b = this.blockIn(t, target), f = this.fresh1;
    if (b) return B.putInBlock(p, b.id, points);
    if (f && f.trackId === id && f.target === target) { const r = B.addBlock(p, id, { target, clip: f.clip, start: 0, points: [] }); return B.putInBlock(r.project, r.id, points); }
    return L.setPoints(p, id, target, points);
  }
  /** A finger comes down on a line: works on the block there, on the line of the track, or on a new block where neither is. */
  aim = (id: string, target: string, frame: number): 'block' | 'new' | 'line' | '' => {
    const t = L.holderOf(this.view.project, id), b = t && B.blockAt(t, target, frame);
    this.fresh1 = null;
    if (!t) return '';
    if (b) return 'block';
    if (L.pointsOf(t, target).length || !B.clipsOf(t).length) return 'line';
    const c = B.clipAt(t, frame);
    if (!c) return '';
    this.fresh1 = { trackId: id, target, clip: c.id };
    return 'new';
  };
  /** Another version of the blocks. `live` while the finger moves: heard, but not saved yet. */
  blocks = (next: Project | null, what: string, live = false): void => {
    const now = this.view.project;
    if (!next || next === now) return;
    for (const t of next.tracks) { const o = now.tracks.find((x) => x.id === t.id); if (o === t) continue; const tuned = (x?: Track) => JSON.stringify((x?.blocks ?? []).filter((b) => b.target.startsWith('tune/'))); if (live || this.view.mode !== 'stopped') this.hearLines(next, t.id); if (!live && tuned(t) !== tuned(o)) this.heardTune(next, [t.id]); }
    if (!live) this.edit(next, what, { sound: false });
  };
  /** Ready movements for a track, over the song. */
  openMoves = (id: string): void => this.set({ tab: 'tracks', panel: '', mixer: false, trackId: id, moving: id });
  asBlocks = (id: string, target: string): void => { const next = V.toBlocks(this.view.project, id, target); this.blocks(next, 'Turned a line into blocks'); this.say('Now it goes with its clips', null, true); };
  asLine = (id: string, target: string): void => { this.set({ block: '', turning: '' }); this.blocks(V.toTrackLine(this.view.project, id, target), 'Turned blocks into a line'); };
  blockCopied: { block: AutoBlock; long: number; from: L.Target } | null = null;
  copyBlock = (): void => { const p = this.view.project, f = B.findBlock(p, this.view.block), s = f && B.blockSpan(f.track, f.block), g = f && L.targetOf(p, f.track, f.block.target); if (!f || !s || !g) return; engine.feel('press'); this.blockCopied = { block: f.block, long: s.to - s.from, from: g }; this.say('Copied. Move the song over a clip and press Paste'); };
  /** At the line of the song, on the clip that is there. It fits any knob. */
  pasteBlock = (id: string, target: string): void => {
    const c = this.blockCopied, p = this.view.project, t = p.tracks.find((x) => x.id === id), g = L.targetOf(p, t, target), at = this.onBeat(), clip = t && (B.clipAt(t, at) ?? B.clipAt(t, this.clock.position));
    if (!c || !t || !g) return;
    if (!clip) { this.say('Move the song over a clip first'); return; }
    const { id: _i, link: _l, length: _n, ...rest } = c.block, start = Math.max(0, at - clip.from), long = Math.min(c.long, clip.to - clip.from - start), r = B.addBlock(p, id, { ...rest, target, clip: clip.id, start, points: c.block.move ? [] : L.lineFor(c.block.points, c.from, g), ...(start === 0 && long >= clip.to - clip.from - 1 ? {} : { length: Math.round(long) }) });
    engine.feel('press'); this.blocks(r.project, 'Pasted automation'); this.set({ block: r.id });
  };
  againBlock = (linked = false): void => { const r = B.againBlock(this.view.project, this.view.block, linked); if (!r) { this.say('There is no clip behind this one'); return; } engine.feel('press'); this.blocks(r.project, linked ? 'Made a linked copy' : 'Duplicated automation'); this.set({ block: r.id }); };
  splitBlock = (): void => { const r = B.splitBlock(this.view.project, this.view.block, Math.round(this.clock.position)); if (!r) { this.say('The line is not on this block'); return; } engine.feel('press'); this.blocks(r.project, 'Split automation'); this.set({ block: r.right }); };
  deleteBlock = (): void => { const id = this.view.block; engine.feel('press'); this.set({ block: '', turning: '', dot: null }); this.blocks(B.dropBlock(this.view.project, id), 'Deleted automation'); };
  /** Lines that were played by hand where no line was before become blocks when the song stops. */
  private played = new Set<string>();
  private layPlayed(): void {
    if (!this.played.size) return;
    let p = this.view.project;
    for (const key of this.played) { const at = key.indexOf('/'); p = V.toBlocks(p, key.slice(0, at), key.slice(at + 1)); }
    this.played.clear();
    if (p !== this.view.project) this.edit(p, '', { sound: false, undo: false });
  }
  /** Opens a line under its track, in the song. */
  openLine = (id: string, target: string): void => {
    const from = placeOf(this.view), way = this.trail;
    // The lines of the whole song have a place of their own.
    if (id === L.WHOLE) { this.showLine(id, target); this.set({ tab: 'advanced', page: 'automation' }); return; }
    this.set({ tab: 'tracks', panel: '', mixer: false, regionId: '', trackId: id });
    this.showLine(id, target);
    // Back goes to the knob the line was opened from.
    if (placeName(from) !== placeName(ROOT)) this.trail = [...way, from];
  };
  /** The line under a track without leaving where one is. With `instead` it takes the place of another one. */
  showLine = (id: string, target: string, instead = ''): void => {
    const now = this.view.lines[id] ?? [], at = now.indexOf(instead);
    // A line with points stays where it is, and the other knob gets a line of its own.
    const swap = at >= 0 && !L.pointsOf(L.holderOf(this.view.project, id), instead).length, list = now.includes(target) ? (swap && instead !== target ? now.filter((x) => x !== instead) : now) : swap ? now.map((x) => (x === instead ? target : x)) : [...now, target];
    this.set({ lines: { ...this.view.lines, [id]: list }, dot: null });
  };
  hideLine = (id: string, target: string): void => { const list = (this.view.lines[id] ?? []).filter((x) => x !== target), { [id]: _old, ...rest } = this.view.lines; this.set({ lines: list.length ? { ...rest, [id]: list } : rest, dot: null }); };
  /** A line that was copied, or the height of one point, for pasting. */
  lineCopied: { points: AutomationPoint[]; from: L.Target } | null = null;
  heightCopied: number | null = null; // 0 to 1, so it can go from one knob to another
  toggleWriting = (): void => { engine.feel('press'); if (this.view.writing) { this.closeMoves(); this.unlatch(this.now()); this.layPlayed(); } this.set({ writing: !this.view.writing }); };
  // ---- A piece of a line ----
  setPen = (pen: View['pen']): void => { engine.feel(); this.set({ pen: this.view.pen === pen ? '' : pen, dot: null, span: null }); };
  /** The knob of each track that was turned last. It stands first where a line is chosen. */
  touched = new Map<string, string>();
  /** What is chosen: the line, and the piece of it. */
  spanned = (): { track: Track; g: L.Target; points: AutomationPoint[]; s: L.Span } | null => {
    const s = this.view.span, p = this.view.project, track = s ? L.holderOf(p, s.trackId) : undefined, g = s ? L.targetOf(p, track, s.target) : undefined;
    return s && track && g ? { track, g, points: this.pointsIn(track, s.target), s: { from: s.from, to: s.to } } : null;
  };
  pieceCopied: L.Piece | null = null;
  copySpan = (): void => { const x = this.spanned(); if (!x) return; engine.feel('press'); this.pieceCopied = L.takeSpan(x.points, x.s, x.g); this.say('Copied. Move the song and press Paste'); };
  /** At the line of the song. Without a chosen piece it needs a knob to go to. */
  pasteSpan = (id = this.view.span?.trackId ?? '', target = this.view.span?.target ?? ''): void => {
    const c = this.pieceCopied, p = this.view.project, track = L.holderOf(p, id), g = L.targetOf(p, track, target), at = this.onBeat();
    if (!c || !g) return;
    engine.feel('press');
    this.line(id, target, L.laySpan(this.pointsIn(track, target), c, at, g), 'Pasted a piece of a line');
    this.set({ span: { trackId: id, target, from: at, to: at + c.long } });
  };
  repeatSpan = (): void => {
    const x = this.spanned(), b = x && this.blockIn(x.track, x.g.id), end = (b && B.blockSpan(x!.track, b)?.to) ?? E.songLength(this.view.project);
    if (!x) return;
    if (x.s.to >= end - 480) { this.say(b ? 'The clip ends here already' : 'The song ends here already'); return; }
    engine.feel('press');
    this.line(x.track.id, x.g.id, L.repeatSpan(x.points, x.s, end, x.g), 'Repeated a piece of a line');
    this.say(b ? 'Repeated up to the end' : 'Repeated up to the end of the song', null, true);
  };
  clearSpan = (): void => { const x = this.spanned(); if (!x) return; engine.feel('press'); this.line(x.track.id, x.g.id, L.clearSpan(x.points, x.s), 'Removed points'); this.set({ span: null }); };

  // ---- Routing ----
  private sendRoute(p: Project, id: string): void { const t = p.tracks.find((x) => x.id === id), i = p.tracks.findIndex((x) => x.id === id); if (this.view.mode === 'stopped' || !t || i < 0) return; const r = engineRoute(p, t); engine.setRoute(i, r.out, r.sends); }
  /** Another way for a track, heard at once. */
  route = (next: Project, id: string, what = 'Changed the routing'): void => { const same = next.tracks.length === this.view.project.tracks.length; if (same) this.sendRoute(next, id); this.edit(next, what, { sound: !same }); if (same) this.hearLines(this.view.project, id); };
  liveSend = (id: string, to: string, db: number): void => { if (!this.move(id, `sends/${to}`, db, true)) this.sendRoute(R.setSend(this.view.project, id, to, db), id); };
  send = (id: string, to: string, db: number | null): void => { if (db !== null && this.move(id, `sends/${to}`, db, false)) return; this.route(R.setSend(this.view.project, id, to, db), id); };
  // One way heard alone for a moment. Nothing of it is saved, and the song stands as before when it is over.
  hearWay = (from: string, to: string): void => {
    const now = this.view.way;
    engine.feel();
    if (now && now.from === from && now.to === to) { this.endWay(); return; }
    this.set({ way: { from, to } });
    if (this.view.mode === 'stopped') void this.play(); else this.applyWay();
  };
  private applyWay(): void {
    const w = this.view.way, p = this.view.project;
    if (!w || this.view.mode === 'stopped') return;
    // A share is heard by playing its shared effect alone, and letting nobody else into it.
    R.aloneWay(p, w.from, w.to).forEach((x, i) => { engine.setTrackSolo(i, x.solo); engine.setRoute(i, x.out, x.sends); });
  }
  endWay = (): void => {
    if (!this.view.way) return;
    this.set({ way: null });
    const p = this.view.project;
    if (this.view.mode !== 'stopped') p.tracks.forEach((t, i) => { engine.setTrackSolo(i, t.solo); this.sendRoute(p, t.id); });
  };
  /** A colour no track has yet, so the ways on the map can be told apart. */
  private freeColor = (): string | undefined => { const used = new Set(this.view.project.tracks.map((t) => (t.color ?? C.brand).toLowerCase())); return [...TRACK_COLORS].reverse().find(([, hex]) => !used.has(hex.toLowerCase()))?.[1]; };
  newGroup = (id = ''): void => { const r = R.addGroup(this.view.project, id || undefined, this.freeColor()); if (!r) { this.say(`${R.MOST_GROUPS} groups are the most`); return; } engine.feel('press'); this.edit(r.project, 'Added a group'); };
  newShared = (unit: F.UnitId, id = ''): void => { const r = R.addShared(this.view.project, unit, id || undefined, this.freeColor()); if (!r) { this.say(`${R.MOST_SENDS} shared effects are the most`); return; } engine.feel('press'); this.edit(r.project, 'Added a shared effect'); };
  /** A compressor or a gate listens to another track. */
  listenTo = (id: string, effect: string, to: string): void => {
    const next = R.setListen(this.view.project, id, effect, to), t = next.tracks.find((x) => x.id === id);
    if (this.view.mode !== 'stopped' && t) engine.setKey(this.index(id), t.effects.findIndex((e) => e.id === effect), to ? this.index(to) : -1);
    this.edit(next, 'Changed the routing', { sound: false });
  };

  // ---- Song parts ----
  /** A new part begins exactly at the line and is one bar long. In the Arranger, where no line is seen, it goes `behind` the last one. */
  addPart = (name: string, behind = false): void => {
    const p = this.view.project, last = P.partsOf(p).at(-1), frame = behind && last ? P.partEnd(last) : P.freeFrom(p, Math.max(0, Math.round(this.clock.position)));
    engine.feel('press');
    this.edit(P.addPart(p, frame, P.partName(p, name)).project, 'Added a part', { sound: false });
  };
  /** A part that waits to be pasted: its name and how long it is. */
  partCopied: { name: string; lengthFrames: number } | null = null;
  /** Repeats a part together with its music, right behind itself. */
  repeatPart = (id: string): void => { const at = G.stretches(this.view.project).findIndex((x) => x.key === id); if (at >= 0) this.repeatStretch(at); };
  parts = (next: Project, what: string): void => this.edit(next, what, { sound: false });
  loopPart = (id: string): void => { const x = P.partsOf(this.view.project).find((q) => q.id === id); if (x) { this.loop({ on: true, start: x.startFrame, end: P.partEnd(x) }); if (this.view.mode === 'stopped') this.seek(x.startFrame); } };

  // ---- Time FX ----
  /** Gives the playing song its plays with time. */
  private hearTimes(p: Project): void { if (this.view.mode !== 'stopped') p.tracks.forEach((t, i) => { if (t.type === 'audio' && W.engineTimes(p, t) !== W.engineTimes(this.heardTimes ?? this.view.project, t)) engine.setTimes(i, W.engineTimes(p, t)); }); this.heardTimes = p; }
  private heardTimes: Project | null = null;
  /** `live` while the finger moves: seen, but not heard or saved yet. */
  times = (next: Project, what: string): void => { this.hearTimes(next); this.edit(next, what, { sound: false }); this.heardTimes = null; };
  /** Time effects that wait to be pasted, counted from the first of them. */
  timesCopied: TimeFx[] | null = null;
  copyTimes = (ids: string[]): void => { this.timesCopied = W.takeTimes(this.view.project, ids); };
  pasteTimes = (): string[] => { if (!this.timesCopied) return []; engine.feel('press'); const r = W.pasteTimes(this.view.project, this.timesCopied, this.onBeat()); this.times(r.project, 'Pasted a time effect'); return r.ids; };
  private onBeat = (): number => { const grid = E.framesPerBeat(this.view.project), at = this.clock.position; return this.view.snap ? Math.round(at / grid) * grid : at; };
  addTime = (kind: string, track: string): void => { engine.feel('press'); const p = this.view.project, grid = E.framesPerBeat(p), at = this.clock.position, r = W.addTime(p, this.view.snap ? Math.round(Math.round(at / grid) * grid) : at, track, kind); this.times(r.project, 'Added a time effect'); this.set({ time: r.id }); };

  // ---- Vocal Align ----
  private aligning = 0;
  /** How far it is, 0 to 1, or -1. */
  alignShare = (): number => (this.aligning ? this.alignDone + engine.treatProgress() * this.alignPart : -1);
  private alignDone = 0;
  private alignPart = 1;
  align = async (guide: string, followers: string[], shares: A.Shares, only = ''): Promise<boolean> => {
    this.sungAs = null; this.set({ asSung: false });
    if (this.view.mode !== 'stopped') await this.stop();
    let good = false;
    await this.run('', async () => {
      const p = this.view.project, r = A.alignTracks(p, guide, followers, shares, (id) => `audio/${id}.wav`, only), uri = S.assetUri(r.project), mine = ++this.making, lost: string[] = [];
      if (!r.jobs.length) throw new Error('There is nothing beside the lead to align.');
      const need = r.jobs.reduce((n, j) => n + j.asset.frames * j.asset.channels * 3, 0) / 1e6 + LONG_ENOUGH;
      if (engine.deviceInfo().freeStorageMb < need) throw new Error(`This needs about ${Math.round(need)} MB of free storage. Please make room first.`);
      this.aligning = mine; this.alignDone = 0; this.alignPart = 1 / r.jobs.length;
      const sounds = new Map(r.project.assets.map((a) => [a.id, a])), made: string[] = [];
      try {
        for (const j of r.jobs) {
          const done = await engine.alignVoice({ guide: j.guide.map((g) => ({ ...g, uri: uri(sounds.get(g.asset)!) })), voice: uri(j.source), start: j.start, source: j.from, length: j.length, timing: shares.timing, pitch: shares.pitch, loudness: shares.loudness, pins: j.pins, leave: j.leave }, uri(j.asset));
          made.push(j.asset.id);
          if (!done.found) lost.push(j.asset.name);
          this.alignDone += this.alignPart;
        }
      } catch (e) { for (const id of made) S.deleteFile(uri(sounds.get(id)!)); if (this.aligning !== mine) return; throw e; }
      finally { if (this.aligning === mine) this.aligning = 0; }
      this.edit(r.project, 'Aligned the voices'); good = true;
      const n = new Set(followers).size;
      this.say(lost.length === r.jobs.length ? 'They have too little in common. Nothing was moved' : only ? 'Aligned this clip' : n === 1 ? 'Aligned. Undo brings the old timing back' : `Aligned ${n} tracks`, null, lost.length < r.jobs.length);
    });
    return good;
  };
  alignCancel = (): void => { this.aligning = 0; this.making++; engine.treatCancel(); };
  unalign = (id: string, only = ''): void => { this.sungAs = null; this.set({ asSung: false }); this.edit(A.unalign(this.view.project, id, only), 'Back to how it was sung'); };
  /** What is heard for a moment as it was sung, to compare. The aligned song waits here. */
  private sungAs: { after: Project; before: Project } | null = null;
  hearSung = (on: boolean): void => {
    const now = this.sungAs;
    if (on === this.view.asSung) return;
    engine.feel();
    if (!on) { this.set({ asSung: false }); this.sungAs = null; if (now && this.view.project.tracks === now.before.tracks) this.swap({ ...now.after, assets: this.view.project.assets, modifiedAt: this.view.project.modifiedAt }); return; }
    const p = this.view.project, before = p.tracks.reduce((q, t) => (A.alignedTo(q, t) ? A.unalign(q, t.id) : q), p);
    if (before === p) { this.say('Nothing is aligned yet'); return; }
    this.swap(before);
    this.sungAs = { after: p, before: this.view.project };
    this.set({ asSung: true });
  };

  // ---- Mix snapshots ----
  keepMix = (): void => { engine.feel('press'); const r = M.keepMix(this.view.project); this.edit(r.project, 'Kept a mix', { sound: false }); };
  /** Brings a mix back. While the song plays it changes over without a gap, as far as that is possible. */
  recallMix = (id: string, what: M.Kept[] = M.ALL_KEPT, only = ''): void => {
    const before = this.view.project, next = M.recallMix(before, id, what, only);
    engine.feel('press');
    this.step(before, 'Brought back a mix');
    this.swap(next);
    this.set({ canUndo: true, canRedo: false });
    if (next.master.finish?.on) void this.matchMaster();
  };
  // ---- Two mixes against each other ----
  private evenBy = 0; // dB, so that both are equally loud. Louder always seems better
  private loudOf = new Map<string, number>();
  /** `''` is the mix as it is now. */
  compareMixes = async (a: string, b: string, even: boolean): Promise<void> => {
    if (this.view.compare) { const on = this.view.compare.on; this.onTrial && this.swap(this.onTrial.before); this.set({ compare: { a, b, on, even, loud: null } }); }
    else { engine.feel('press'); this.beginTry('Chose a mix'); this.set({ compare: { a, b, on: 'a', even, loud: null } }); }
    await this.weigh();
    this.hearMix(this.view.compare?.on ?? 'a');
  };
  private compared = (id: string): Project => { const before = this.onTrial?.before ?? this.view.project; return id ? M.recallMix(before, id) : before; };
  /** Listens to both once, to know how loud they are. */
  private async weigh(): Promise<void> {
    const c = this.view.compare;
    if (!c?.even || !E.songLength(this.view.project)) return;
    const loud: number[] = [];
    for (const id of [c.a, c.b]) {
      const song = this.plain(this.compared(id)), sign = mixSign(song) + JSON.stringify([song.masterGain, song.master, song.masterLanes]);
      if (!this.loudOf.has(sign)) { this.set({ busy: 'Listening to both mixes' }); try { await S.findNotes(this.view.project); this.loudOf.set(sign, (await engine.measureLevels(song)).lufs); } catch { this.loudOf.set(sign, -70); } finally { this.set({ busy: '' }); } }
      loud.push(this.loudOf.get(sign)!);
    }
    const now = this.view.compare;
    if (now && now.a === c.a && now.b === c.b) this.set({ compare: { ...now, loud: [loud[0], loud[1]] } });
  }
  /** One tap from one to the other. The louder one is turned down, never the other one up. */
  hearMix = (on: 'a' | 'b'): void => {
    const c = this.view.compare;
    if (!c || !this.onTrial) return;
    this.set({ compare: { ...c, on } });
    const both = c.even && c.loud && c.loud.every((x) => x > -60) ? c.loud : null, i = on === 'a' ? 0 : 1;
    this.evenBy = both ? Math.min(...both) - both[i] : 0;
    this.swap(this.compared(c[on]));
    this.sayEven();
  };
  private sayEven(): void { if (this.evenBy || this.view.compare) engine.setMasterGain(dbToGain(this.view.project.master.gainDb + this.evenBy)); }
  /** `keep`: the one that is heard stays in the song. */
  endCompare = (keep: boolean): void => {
    if (!this.view.compare) return;
    this.evenBy = 0;
    this.sayEven();
    this.set({ compare: null });
    this.endTry(keep);
  };
  /** Changes a list of the song that nobody hears: names, tiles. */
  quietly = (next: Project, what: string): void => this.edit(next, what, { sound: false });

  // ---- Arranger ----
  arrange = (next: Project, what: string): void => { engine.feel('press'); this.edit(next, what); if (this.view.mode === 'stopped') this.tick({ position: Math.min(this.clock.position, E.songLength(next)) }); };
  moveStretch = (from: number, to: number): void => this.arrange(G.moveStretch(this.view.project, from, to), 'Moved a part of the song');
  repeatStretch = (at: number): void => this.arrange(G.repeatStretch(this.view.project, at), 'Repeated a part of the song');
  /** Parts that were copied with everything in them, by the name of their stretch. */
  musicCopied: { keys: string[]; name: string } | null = null;
  copyMusic = (ids: number[]): void => { const all = G.stretches(this.view.project), list = ids.map((i) => all[i]).filter(Boolean); if (!list.length) return; engine.feel('press'); this.musicCopied = { keys: list.map((x) => x.key), name: list.length === 1 ? list[0].name || 'The part' : `${list.length} parts` }; this.say(`${this.musicCopied.name} copied, music and all`, null, true); };
  /** `behind` a stretch of the Arranger, or right at a place of the song. */
  pasteMusic = (where: { behind: number } | { at: number }): void => {
    const p = this.view.project, all = G.stretches(p), ids = (this.musicCopied?.keys ?? []).map((k) => all.findIndex((x) => x.key === k)).filter((i) => i >= 0);
    if (!ids.length) { this.musicCopied = null; this.say('That part is not in this order any more'); return; }
    this.arrange('behind' in where ? G.pasteMany(p, ids, where.behind) : G.pasteAt(p, ids, where.at), 'Pasted a part with its music');
  };
  addBars = (frame: number, bars: number): void => { const n = Math.max(1, Math.min(64, Math.round(bars))); this.arrange(G.insertSilence(this.view.project, frame, n * E.framesPerBar(this.view.project)), 'Added empty bars'); this.say(`${n} empty ${n === 1 ? 'bar' : 'bars'}`, null, true); };
  newOrder = (): void => { const q = G.addOrder(this.view.project); if (!q) { this.say(`${G.MOST_ORDERS} orders are the most`); return; } this.arrange(q, 'Began another order'); this.say('A copy to try things on. The first one stays', null, true); };
  openOrder = (id: string): void => this.arrange(G.switchOrder(this.view.project, id), 'Opened another order');
  removeStretch = (at: number): void => this.arrange(G.removeStretch(this.view.project, at), 'Took out a part of the song');

  // ---- Our own sounds, and sounds played on keys ----
  private made = new Map<string, string>();
  /** One of our sounds as a sound of this song. The same one is made only once. */
  private soundFile = async (x: Sound): Promise<Asset> => {
    const p = this.view.project, name = `${p.id}|${recipe(x, p)}`, had = p.assets.find((a) => a.id === this.made.get(name));
    if (had) return had;
    const target = S.newAudioFile(p), r = await engine.makeSound(x.id, target.uri, tempoOf(p), beatsPerBar(p), songNote(p));
    this.made.set(name, target.id);
    return { id: target.id, file: target.file, kind: 'import', name: x.name, channels: 2, frames: r.frames, sampleRate: 48000 };
  };
  private rough = 0;
  /** Plays one file by itself, while the song rests. The song stops for it. */
  hearFile = async (uri: string, frames: number, gain = 1, from = 0): Promise<void> => {
    if (this.view.mode === 'recording') return;
    if (this.view.mode === 'playing') await this.stop();
    if (this.trying) { clearTimeout(this.trying); this.trying = null; await engine.stop().catch(() => {}); if (this.view.heard) this.set({ heard: '' }); }
    if (this.ears) await this.tuner(false);
    await player().close();
    engine.setLoop(0, 0);
    await engine.setSong({ masterGain: 1, bpm: 120, beatsPerBar: 4, click: 0, master: [], masterLanes: [], tracks: [{ gain, pan: 0, mute: false, solo: false, tune: '', effects: [], kind: 'audio', out: -1, sends: [], lanes: [], safe: false, times: '', clips: [{ uri, start: 0, sourceStart: 0, length: frames, gain: 1, fadeIn: 0, fadeOut: 0, inShape: 0, outShape: 0, sung: '', edits: '' }] }] });
    await engine.play(from);
    this.trying = setTimeout(() => { this.trying = null; this.set({ heard: '' }); if (this.view.mode === 'stopped' && !this.working) void engine.stop().catch(() => {}); }, (frames - from) / 48 + 350);
  };
  /** Stops the sound that is being tried. */
  hushSound = (): void => { if (this.trying) { clearTimeout(this.trying); this.trying = null; void engine.stop().catch(() => {}); } if (this.view.heard) this.set({ heard: '' }); };
  hearSound = (x: Sound): Promise<unknown> => this.run('', async () => {
    if (this.view.heard === x.id) { this.hushSound(); return; }
    const p = this.view.project, uri = S.roughFile(p, ++this.rough), r = await engine.makeSound(x.id, uri, tempoOf(p), beatsPerBar(p), songNote(p));
    await this.hearFile(uri, r.frames);
    this.set({ heard: x.id });
  });
  /** Lays one of our sounds at the line, or up to it when it leads into something. */
  putSound = (x: Sound): Promise<unknown> => this.run('', async () => {
    const p = this.view.project, there = p.tracks.some((t) => t.name === x.name);
    if (this.view.mode === 'recording' || (!there && this.full())) return;
    const a = await this.soundFile(x), at = Math.round(this.clock.position), r = placeSound(p, a, x.name, at, x.leads);
    if (r.project.tracks.length > p.tracks.length && this.full()) return;
    engine.feel('press');
    this.edit(r.project, `Added ${x.name}`);
    this.set({ trackId: r.track, regionId: '' });
    this.say(x.leads ? `${x.name} ends at the line` : `${x.name} is at the line`);
  });
  /** The note a clip has, found once. 0: it has none, like a drum. */
  noteOf = async (id: string): Promise<number> => {
    const f = E.findRegion(this.view.project, id), clip = f?.region.clips.find((c) => c.type === 'audio'), a = clip && this.view.project.assets.find((x) => x.id === clip.asset);
    if (!f || !a || !clip) return 0;
    let note = 0;
    await this.run('Finding its note', async () => { const n = await this.notesIn(this.view.project, f.track, a); note = middleNote(n.notes.filter((x) => x.to > clip.sourceStartFrame && x.from < clip.sourceStartFrame + clip.lengthFrames)); });
    return note;
  };
  /** Makes one clip of a sound played on keys. `put`: into the song at the line, else it is only heard. */
  /** `put`: into the song at the line. `into`: in the place of a phrase that is there. */
  playKeys = (plan: KeysPlan, from: KeysFrom, put: boolean, into = ''): Promise<unknown> => this.run(put ? 'Playing it into the song' : 'Playing', async () => {
    const p = this.view.project, region = E.findRegion(p, from.region ?? ''), name = `${from.sound?.name.replace(' note', '') ?? from.piece?.name ?? region?.track.name ?? 'Sound'} keys`;
    if (put && (this.view.mode === 'recording' || (!into && !p.tracks.some((t) => t.name === name) && this.full()))) return;
    this.hushSound();
    const own = S.roughFile(p, ++this.rough), note = from.sound ? phraseNote(from.sound, plan.chords.flat()) : 0, made = from.sound ? await engine.makeSound(from.sound.id, own, tempoOf(p), beatsPerBar(p), note) : null;
    const kept = !made && from.piece ? p.assets.find((a) => a.id === from.piece!.asset) : undefined, clip = made ? null : kept ? { ...from.piece!, asset: kept } : E.pieceOf(p, from.region ?? '', 480000), voice = !from.sound && (from.piece?.voice ?? region?.track.role === 'voice');
    const whole = made ? { uri: own, from: 0, length: made.frames, semitones: 0 } : clip && { ...clip, uri: S.assetUri(p)(clip.asset) };
    if (!whole) { this.say('Choose a sound first'); return; }
    // Only a part of the sound is played, when its start or its end was moved.
    const x = shapeOf(plan), cut = Math.round(Math.min(x.start, x.end - 0.02) * whole.length), piece = { ...whole, from: whole.from + cut, length: Math.max(480, Math.round(x.end * whole.length) - cut) };
    const { hits, frames } = hitsOf(plan, from.sound ? note + (from.sound.low ?? 0) : from.root - piece.semitones, piece.length, E.framesPerBeat(p), beatsPerBar(p)), target = put ? S.newAudioFile(p) : { id: '', file: '', uri: S.roughFile(p, ++this.rough) };
    if (!hits.length) { this.say('Choose some notes first'); return; }
    const r = await engine.playPhrase(piece.uri, target.uri, { from: piece.from, length: piece.length, voice, frames, hits: hitText(hits, x) });
    if (!put) { await this.hearFile(target.uri, r.frames); this.set({ heard: 'keys' }); return; }
    const keys: KeysMade = { plan, root: from.root, bpm: tempoOf(p), ...(from.sound ? { sound: from.sound.id } : clip ? { piece: { asset: clip.asset.id, from: clip.from, length: clip.length, semitones: clip.semitones, voice, name: from.piece?.name ?? region?.track.name ?? 'Sound' } } : {}) };
    const a: Asset = { id: target.id, file: target.file, kind: 'import', name, channels: 2, frames: r.frames, sampleRate: 48000, keys };
    engine.feel('press');
    const old = into ? E.findRegion(this.view.project, into) : null;
    if (old) { this.edit(E.swapSound(this.view.project, into, a), 'Changed what the keys play'); this.set({ trackId: old.track.id, regionId: into }); this.say('Changed in the song', { label: 'Show', run: () => this.set({ tab: 'tracks', page: '', panel: '' }) }, true); return; }
    const laid = placeSound(this.view.project, a, name, Math.round(this.clock.position));
    this.edit(laid.project, 'Played a sound on keys');
    this.set({ trackId: laid.track, regionId: '' });
    this.say(`${name} is at the line`, { label: 'Show', run: () => this.set({ tab: 'tracks', page: '', panel: '' }) });
  });
  /** A phrase in the song that is open on the keys. */
  keysOpen: string = '';
  /** Was this clip made on the keys? */
  playedOn = (region: string): boolean => { const c = E.findRegion(this.view.project, region)?.region.clips.find((x) => x.type === 'audio'); return !!c && !!this.view.project.assets.find((a) => a.id === c.asset)?.keys; };
  openKeys = (region: string): void => { this.keysOpen = region; this.set({ tab: 'advanced', page: 'keys' }); };

  /** The lines of a voice and the words in them, for ready moves. The sounds are looked at once. */
  private wordsOf = new Map<string, number[]>();
  voice = async (trackId: string): Promise<Voice> => {
    const p = this.view.project, t = p.tracks.find((x) => x.id === trackId), uri = S.assetUri(p), ids = new Set((t ? E.regions(p, t) : []).flatMap((r) => r.clips.map((c) => c.asset)));
    for (const a of p.assets) if (ids.has(a.id) && !this.wordsOf.has(a.id)) { const text = await engine.peaks(uri(a), 480).catch(() => ''); this.wordsOf.set(a.id, Array.from({ length: text.length >> 1 }, (_, i) => parseInt(text.slice(2 * i, 2 * i + 2), 16))); }
    return t ? voiceOf(p, t, this.wordsOf, 480) : { lines: [] };
  };

  // ---- One line sung again ----
  private linesOf = new Map<string, { from: number; to: number }[]>(); // the lines in a sound, once they were looked for
  private async linesAt(trackId: string): Promise<{ start: number; end: number }[]> {
    const p = this.view.project, t = p.tracks.find((x) => x.id === trackId), uri = S.assetUri(p), out: { start: number; end: number }[] = [];
    for (const r of t ? E.regions(p, t) : []) for (const c of r.clips) {
      const a = p.assets.find((x) => x.id === c.asset);
      if (!a) continue;
      let lines = this.linesOf.get(a.id);
      if (!lines) { const text = await engine.peaks(uri(a), 960).catch(() => ''), shape = Array.from({ length: text.length >> 1 }, (_, i) => parseInt(text.slice(2 * i, 2 * i + 2), 16)); lines = E.linesIn(shape, 960); this.linesOf.set(a.id, lines); }
      for (const l of lines) { const start = Math.max(c.startFrame, l.from - c.sourceStartFrame + c.startFrame), end = Math.min(c.startFrame + c.lengthFrames, l.to - c.sourceStartFrame + c.startFrame); if (end - start > 7200) out.push({ start: Math.round(start), end: Math.round(end) }); }
    }
    return out.sort((a, b) => a.start - b.start);
  }
  /** Marks the line that is sung at the playhead, ready to be sung again. */
  openFix = async (regionId = this.view.regionId): Promise<void> => {
    const f = E.findRegion(this.view.project, regionId), track = f?.track ?? this.track();
    if (!track || this.view.mode === 'recording') return;
    const lines = await this.linesAt(track.id), here = this.clock.position, inside = lines.filter((l) => !f || (l.end > f.region.start && l.start < f.region.end)), one = inside.find((l) => here >= l.start && here < l.end) ?? inside.find((l) => l.start >= here) ?? inside[inside.length - 1];
    const bar = E.framesPerBar(this.view.project), start = one?.start ?? Math.max(0, f ? Math.max(f.region.start, Math.min(here, f.region.end - bar)) : here), end = one?.end ?? start + bar;
    this.set({ fix: { trackId: track.id, start: Math.round(start), end: Math.round(end) }, trackId: track.id, regionId: '', tab: 'tracks', panel: '', mixer: false });
    if (this.view.mode === 'stopped') this.seek(start);
  };
  /** Recording starts and stops by itself at two places: the loop, or the bar at the playhead. */
  punch = async (): Promise<void> => {
    if (this.view.mode === 'recording') return;
    const p = this.view.project, l = E.loopOf(p), bar = E.framesPerBar(p), here = Math.floor(this.clock.position / bar + 0.001) * bar;
    let track = this.track();
    if (!track || track.role === 'beat' || track.type !== 'audio') track = p.tracks.find((t) => t.role !== 'beat' && t.type === 'audio');
    if (!track) { if (this.full()) return; track = E.voiceTrack(p); this.put(E.addTrack(p, track), false); }
    this.set({ fix: { trackId: track.id, start: Math.round(l.on ? l.start : here), end: Math.round(l.on ? l.end : here + bar), punch: true }, trackId: track.id, regionId: '', tab: 'tracks', panel: '', mixer: false });
  };
  /** Puts one of the two places where the song stands. */
  punchHere = (end: 0 | 1): void => { const f = this.view.fix, at = Math.round(this.clock.position), least = 9600; if (!f) return; engine.feel('press'); if (end) this.setFix(Math.min(f.start, Math.max(0, at - least)), at); else this.setFix(at, Math.max(f.end, at + least)); };
  setFix = (start: number, end: number): void => { const f = this.view.fix; if (f) this.set({ fix: { ...f, start: Math.max(0, Math.round(start)), end: Math.max(Math.round(start) + 4800, Math.round(end)) } }); };
  /** The line before or behind this one. */
  stepFix = async (way: number): Promise<void> => {
    const f = this.view.fix;
    if (!f) return;
    const lines = await this.linesAt(f.trackId), to = way > 0 ? lines.find((l) => l.start > f.start + 2400) : [...lines].reverse().find((l) => l.start < f.start - 2400);
    if (!to) return;
    engine.feel();
    this.set({ fix: { ...f, start: to.start, end: to.end } });
    if (this.view.mode === 'stopped') this.seek(to.start);
  };
  closeFix = (): void => this.set({ fix: null });
  /** Plays the line with a little before and after it. */
  hearFix = (): void => { const f = this.view.fix; if (!f) return; if (this.view.mode === 'playing') { void this.stop(); return; } void this.hearPart(Math.max(0, f.start - 48000), f.end + 36000, true); };

  // ---- Effects ----
  private fxTypes = new Map<string, string>(); // what the engine has on each track
  private fxWork: Promise<unknown> = Promise.resolve();
  /** Gives the playing song the effects of a track: turned when they are the same ones, exchanged without a gap when they are others. */
  private turnFx(p: Project, id: string): void {
    const i = this.index(id), t = p.tracks.find((x) => x.id === id);
    if (this.view.mode === 'stopped' || !t || i < 0) return;
    const chain = engineEffects(t, p), types = chain.map((e) => e.type).join(), lanes = L.engineLanes(L.tidyLanes(p), L.tidyLanes(p).tracks.find((x) => x.id === id) ?? t);
    if (this.fxTypes.get(id) === types) { chain.forEach((e, k) => { engine.setEffectParams(i, k, e.params); engine.setEffectEnabled(i, k, e.enabled); engine.setKey(i, k, e.key ?? -1); }); engine.setLanes(i, lanes); return; }
    this.fxTypes.set(id, types);
    // One after the other, or an older chain could arrive last.
    this.fxWork = this.fxWork.then(() => engine.setEffects(i, chain, lanes)).then((ok) => { if (!ok && this.view.mode === 'playing') void this.reload(); this.watchUnit(); }).catch(() => {});
  }
  /** Changes the effects of a track. `live` while the finger moves: heard, but not saved yet. */
  fx = (next: Project, what: string, live = false, id = this.view.trackId): void => {
    this.turnFx(next, id);
    if (!live) this.edit(next, what, { sound: false });
  };
  /** One knob of an effect. With a line on it, or while moves are written, the line takes it. */
  fxKnob = (id: string, effect: string, key: string, value: number, live: boolean): boolean => {
    const t = this.view.project.tracks.find((x) => x.id === id), i = this.index(id), at = t?.effects.findIndex((e) => e.id === effect) ?? -1;
    if (!this.move(id, `effects/${effect}/${key}`, value, live)) return false;
    if (this.moves && at >= 0) engine.setEffectParams(i, at, { [key]: value });
    return true;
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
  private entry: { id: string; track: Track } | null = null; // the effects as they were when their page was opened
  /** Set by the page of the effects, so the phone's Back asks the same as its arrow. */
  rackOut: (() => void) | null = null;
  /** On the way out of the effects. A preset that was changed asks what to do with that. 'name': it wants a name first. */
  leavingRack = async (): Promise<'go' | 'stay' | 'name'> => {
    const t = this.track(), e = this.entry, x = this.presetById(t?.preset?.id);
    if (!t || !x || !t.preset?.edited || e?.id !== t.id || JSON.stringify(e.track.effects) === JSON.stringify(t.effects)) return 'go';
    const ways = [...(x.own ? [{ label: `Save to ${x.name}` }] : []), { label: x.own ? 'Save as a new preset' : 'Save as my preset' }, { label: 'Keep it in this song only' }, { label: 'Discard changes', danger: true }];
    const way = await choose('Save changes to the preset?', `You changed ${x.name}.`, ways), i = x.own ? way : way < 0 ? way : way + 1;
    if (i < 0) return 'stay';
    if (i === 0) { this.changeChain(x.id, { effects: F.keepChain(t, x.name, x.cover).effects }); this.edit(this.withTrack(t.id, { preset: { id: x.id } }), '', { sound: false, undo: false }); this.say(`${x.name} is updated`, null, true); }
    if (i === 1) return 'name';
    if (i === 3) { this.fx(this.withTrack(t.id, { effects: e.track.effects, preset: e.track.preset, effectsOff: e.track.effectsOff, automation: e.track.automation, blocks: e.track.blocks }), 'Discarded changes'); this.say('No changes saved'); }
    return 'go';
  };
  private withTrack = (id: string, change: Partial<Track>): Project => ({ ...this.view.project, tracks: this.view.project.tracks.map((o) => (o.id === id ? { ...o, ...change } : o)) });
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
  // ---- Ready settings, the same way in every tool, see ui/Ready.tsx ----
  /** The user's own of one kind, the newest first. */
  ownOf = (kind: string): Own[] => this.view.settings.own?.[kind] ?? [];
  private setOwn = (kind: string, list: Own[]): void => void this.changeSettings({ own: { ...this.view.settings.own, [kind]: list } });
  saveOwn = (kind: string, name: string, data: unknown): string => { const x: Own = { id: newId('mine'), name, data }; this.setOwn(kind, [x, ...this.ownOf(kind)]); this.say('Saved under Mine', null, true); return x.id; };
  renameOwn = (kind: string, id: string, name: string): void => this.setOwn(kind, this.ownOf(kind).map((x) => (x.id === id ? { ...x, name } : x)));
  deleteOwn = (kind: string, id: string): void => { const before = this.ownOf(kind); this.setOwn(kind, before.filter((x) => x.id !== id)); this.say('Deleted a preset', { label: 'Undo', run: () => this.setOwn(kind, before) }); };
  private onTrial: { before: Project; what: string } | null = null;
  beginTry = (what: string): void => { this.onTrial = { before: this.view.project, what }; };
  /** Puts one on, made from the song as it was when the list was opened, and lets it be heard. */
  tryOut = (make: (before: Project) => Project | string): boolean => {
    const t = this.onTrial;
    if (!t) return false;
    const next = make(t.before);
    if (typeof next === 'string') { this.say(next); return false; }
    this.swap(next);
    return true;
  };
  endTry = (keep: boolean): void => {
    const t = this.onTrial;
    this.onTrial = null;
    if (!t || this.view.project === t.before) return;
    if (!keep) { this.swap(t.before); return; }
    this.step(t.before, t.what);
    if (!this.changes.includes(t.what)) this.changes.push(t.what);
    this.set({ canUndo: true, canRedo: false });
    if (this.view.project.master.finish?.on) void this.matchMaster();
  };
  /** Another version of the song, changed over without a gap as far as that is possible. */
  private swap(next: Project): void {
    const now = this.view.project, same = next.tracks.length === now.tracks.length && next.tracks.every((t, i) => t.id === now.tracks[i].id && t.clips === now.tracks[i].clips && t.tune === now.tracks[i].tune);
    const tuned = (t: Track) => JSON.stringify([t.automation, t.blocks ?? []].map((x) => x.filter((l) => l.target.startsWith('tune/'))));
    if (same && this.view.mode !== 'stopped') {
      next.tracks.forEach((t, i) => { const o = now.tracks[i]; if (t.effects !== o.effects || t.blend !== o.blend || t.effectsOff !== o.effectsOff || t.automation !== o.automation || t.blocks !== o.blocks) this.turnFx(next, t.id); if (tuned(t) !== tuned(o)) this.heardTune(next, [t.id]); });
      this.hearTimes(next); this.heardTimes = null;
      next.tracks.forEach((t, i) => {
        const o = now.tracks[i];
        if (t.gainDb !== o.gainDb) engine.setTrackGain(i, dbToGain(t.gainDb));
        if (t.pan !== o.pan) engine.setTrackPan(i, t.pan);
        if (t.mute !== o.mute && this.take?.trackId !== t.id) engine.setTrackMute(i, t.mute);
        if (t.solo !== o.solo) engine.setTrackSolo(i, t.solo);
        if (!!t.safe !== !!o.safe) engine.setTrackSafe(i, !!t.safe);
        if (t.out !== o.out || JSON.stringify(t.sends) !== JSON.stringify(o.sends)) this.sendRoute(next, t.id);
      });
      if (next.master.gainDb !== now.master.gainDb) engine.setMasterGain(dbToGain(next.master.gainDb));
      if (next.master.finish !== now.master.finish || next.master.automation !== now.master.automation) this.turnMaster(next);
    }
    this.edit(next, '', { sound: !same, undo: false });
  }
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
  watchUnit = (): void => {
    const t = this.track(), at = this.view.rack === 'chain' && t ? t.effects.findIndex((e) => e.id === this.view.unit) : -1, a = this.view.alone;
    engine.watchEffect(at < 0 ? -2 : this.index(t!.id), at);
    if (a && at >= 0 && a.unit === this.view.unit) { if (this.view.mode !== 'stopped') engine.setEffectParams(this.index(t!.id), at, { listen: a.n }); } else if (a) this.hearAlone(a.unit, 0);
  };
  /** Lets one band, or what an effect takes away, be heard alone. 0 brings everything back. */
  hearAlone = (unit: string, n: number): void => {
    const t = this.view.project.tracks.find((x) => x.effects.some((e) => e.id === unit));
    this.set({ alone: n ? { unit, n } : null });
    if (t && this.view.mode !== 'stopped') engine.setEffectParams(this.index(t.id), t.effects.findIndex((e) => e.id === unit), { listen: n });
  };

  // ---- Mastering ----
  /** What lies on the whole song while it plays: the mastering, one step of it alone, and the place it is heard in. */
  private heardChain = (p: Project) => [...masterChain(p.master.finish, this.view.stepAlone), ...placeChain(this.view.place)];
  private heardTypes = '';
  /** How it sounds elsewhere, and one step alone. Only for listening: neither is ever exported. */
  listenAs = (x: { place?: string; stepAlone?: string }): void => { this.set(x); this.turnMaster(this.view.project); };
  private turnMaster(p: Project): void {
    if (this.view.mode === 'stopped') return;
    const chain = this.heardChain(p); if (chain.map((e) => e.type).join() !== this.heardTypes) { this.heardTypes = chain.map((e) => e.type).join(); void this.reload(); return; }
    chain.forEach((e, i) => { engine.setEffectParams(-1, i, e.params); engine.setEffectEnabled(-1, i, e.enabled); });
    if (p.master.automation.length) engine.setLanes(-1, L.engineLanes(p, L.wholeOf(p)));
  }
  /** Turns the knob or takes another colour. The first time, the mix is listened to. */
  mastering = (change: Partial<Finish>, live = false): void => {
    if (change.amount !== undefined && Object.keys(change).length === 1 && this.view.project.master.finish?.on && this.move(L.WHOLE, 'finish/amount', change.amount, live)) return;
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
    const song = this.plain({ ...p, tracks: p.tracks.map((t) => ({ ...t, solo: false })) }), steps = f.suite ? JSON.stringify(f.suite.steps.slice(0, -1).filter((x) => x.on)) : '', mix = mixSign(song) + steps;
    if (mix === f.mix) return p;
    this.set({ busy: 'Listening to your mix' });
    try {
      await S.findNotes(p);
      const same = f.mix.startsWith(mixSign(song)), lufs = same ? f.lufs : (await engine.measureMix(song)).lufs;
      // What the steps before the last one do to the loudness is measured, so the end comes out as loud as it says.
      const lift = f.suite ? (await engine.measureMix({ ...song, master: masterChain({ ...f, on: true, lufs }).slice(0, -1) }, true)).lufs - lufs : 0, now = this.view.project;
      if (now.id !== p.id || !now.master.finish) return now;
      const next = setFinish(now, { on: now.master.finish.on, lufs, mix, ...(now.master.finish.suite ? { suite: { ...now.master.finish.suite, lift: Number.isFinite(lift) ? Math.round(lift * 100) / 100 : 0 } } : {}) });
      this.turnMaster(next);
      this.edit(next, '', { sound: false, undo: false });
      return next;
    } finally { this.set({ busy: '' }); }
  }
  plain = (p: Project) => toEngineSong(p, S.assetUri(p)).song;

  // ---- The tuner ----
  private ears = false;

  // ---- Hearing oneself ----
  private opening: Promise<void> | null = null;
  private rehearsing = false; // only the microphone is heard, nothing plays
  /** Through the speaker it would howl, and through the air it comes far too late. */
  private wire = (): boolean => engine.deviceInfo().headphones === 'wired';
  /** Opens or closes the way from the microphone to the earphones, for what starts next. */
  private async openMouth(recordOn: string): Promise<boolean> {
    const { hear, hearDb, input } = this.view.settings, track = this.view.project.tracks.find((t) => t.id === (recordOn || this.view.trackId)), wanted = !!hear && !!track && track.type === 'audio' && track.role !== 'beat' && (!!recordOn || this.view.panel === 'voice') && this.wire();
    const on = wanted && await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO);
    if (on && !recordOn) { const kind = track!.input ?? input ?? 'phone'; engine.setInputDevice(engine.inputs().find((x) => x.kind === kind)?.id ?? 0); }
    engine.setMouth(on ? Math.pow(10, (hearDb ?? 0) / 20) : 0, on ? this.index(track!.id) : -1);
    return on;
  }
  /** While the voice panel is open and nothing plays, the singer hears himself all the same. */
  rehearse = async (on: boolean): Promise<void> => {
    if (!on || !this.view.settings.hear || !this.wire()) { if (this.rehearsing) { this.rehearsing = false; await engine.stop().catch(() => {}); } if (this.view.mode !== 'recording') engine.setMouth(0, -1); return; }
    if (this.rehearsing || this.working || this.view.mode !== 'stopped' || this.view.panel !== 'voice') return;
    if (this.opening) return;
    this.opening = (async () => {
      await this.load();
      if (!await this.openMouth('') || this.view.panel !== 'voice') return;
      this.rehearsing = await engine.rehearse().then(() => true, () => false);
    })().catch(() => {});
    await this.opening;
    this.opening = null;
    if (this.rehearsing && this.view.panel !== 'voice') await this.rehearse(false);
  };
  toggleHear = async (): Promise<void> => {
    engine.feel();
    const on = !this.view.settings.hear;
    if (on) {
      const way = engine.deviceInfo().headphones;
      if (way !== 'wired') { this.say(way === 'bluetooth' ? 'Bluetooth is too late for this. Plug in earphones with a wire' : 'Plug in earphones first. Through the speaker it would howl'); return; }
      if ((await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO)) !== PermissionsAndroid.RESULTS.GRANTED) { this.say('This needs the microphone. Allow it in Android settings'); return; }
    }
    await this.changeSettings({ hear: on });
    if (on && this.view.panel !== 'voice') this.say('On. You hear yourself while you sing');
    if (!on) { engine.setMouth(0, -1); if (this.rehearsing) await this.rehearse(false); return; }
    // The microphone is opened together with the sound, so a playing song starts once more.
    if (this.view.mode === 'playing' && this.view.panel === 'voice') await this.reload(); else await this.rehearse(true);
  };
  /** How late the voice reaches the ear, in ms, as the phone itself tells it. -1 while nothing is open. */
  hearMs = (): number => (this.view.settings.hear && (this.rehearsing || this.view.mode !== 'stopped') ? engine.status().delayMs : -1);
  /** Listens to the microphone, or lets go of it. */
  tuner = (on: boolean): Promise<void> => this.listening(on, () => this.view.panel === 'tuner');
  /** The page that finds the right distance to the microphone. It is over when the page is gone. */
  private levelling = false;
  inputLevel = (on: boolean): Promise<void> => { this.levelling = on; return this.listening(on, () => this.levelling); };
  private listening = async (on: boolean, wanted: () => boolean): Promise<void> => {
    if (!on) { if (this.ears) { this.ears = false; await engine.stop(); } return; }
    if (this.view.mode !== 'stopped') await this.stop();
    await this.run('', async () => {
      if ((await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO)) !== PermissionsAndroid.RESULTS.GRANTED) throw new Error('This needs the microphone. Please allow it in Android settings.');
      if (!wanted()) return;
      await player().close();
      const chosen = this.view.settings.input ?? 'phone', input = engine.inputs().find((x) => x.kind === chosen);
      engine.setInputDevice(input ? input.id : 0);
      await engine.listenStart();
      this.ears = true;
      // Gone again before it was open.
      if (!wanted()) await this.listening(false, wanted);
    });
  };
  hear = (): { hz: number; level: number; peak: number; on: boolean } => (this.ears ? { ...engine.listen(), on: true } : { hz: 0, level: 0, peak: 0, on: false });
  /** How loud every second of the song is, as it would be exported. Null when it did not work. */
  levels = async (): Promise<Awaited<ReturnType<typeof engine.measureLevels>> | null> => {
    let r: Awaited<ReturnType<typeof engine.measureLevels>> | null = null;
    if (this.view.mode !== 'stopped') await this.stop();
    await this.run('', async () => { const p = await this.matchMaster(); await S.findNotes(p); engine.exportBegin(); r = await engine.measureLevels(this.plain({ ...p, tracks: p.tracks.map((t) => ({ ...t, solo: false })) })); });
    return r;
  };

  /** Points the level meter at a track, or at the whole song with ''. */
  meter = (metered: string): void => { this.set({ metered }); this.applyMeter(); };
  private measured = -2;
  /** Only when it changes, because the engine then also puts the red light out. */
  private applyMeter(): void { const at = this.view.metered ? this.index(this.view.metered) : -1; if (at !== this.measured) { this.measured = at; engine.setMeter(at); } }
  /** The same clip once more right behind it. The new one is chosen, so another tap goes on from there. */
  duplicateClip = (): void => {
    const ids = this.chosen(), d = ids.length ? E.duplicateRegions(this.view.project, ids) : null;
    if (!d) return;
    engine.feel('press');
    this.edit(d.project, ids.length > 1 ? 'Duplicated clips' : 'Duplicated a clip');
    this.choose(d.ids);
    // It stays in sight.
    const start = Math.min(...d.ids.map((id) => E.findRegion(d.project, id)!.region.start));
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
  /** The clip or the clips that are chosen. */
  chosen = (): string[] => (this.view.many.length ? this.view.many : this.view.regionId ? [this.view.regionId] : []);
  choose = (ids: string[]): void => this.set(ids.length > 1 ? { many: ids, regionId: '' } : { many: [], regionId: ids[0] ?? '' });
  copyClip = (): void => { const copied = E.copyRegions(this.view.project, this.chosen()); if (copied) { engine.feel('press'); this.set({ copied }); } };
  deleteClips = (): void => { const ids = this.chosen(); if (ids.length) this.edit(E.deleteRegions(this.view.project, ids), ids.length > 1 ? 'Deleted clips' : 'Deleted a clip'); };
  /** Several clips of a track become one. Their volume and fades go into it; the effects of the track stay on the track. */
  merge = async (ids = this.chosen()): Promise<void> => {
    const p = this.view.project, m = E.mergePlan(p, ids);
    if (!m) { this.say('Choose clips on the same track to merge them'); return; }
    if (this.view.mode !== 'stopped') await this.stop();
    if (m.joined) { this.edit(m.joined, 'Merged clips'); this.choose([m.ids[0]]); return; }
    await this.run('Merging', async () => {
      if (engine.deviceInfo().freeStorageMb < LONG_ENOUGH) throw new Error(`Less than ${LONG_ENOUGH} MB of storage is free. Please make room first.`);
      const raw = S.newAudioFile(p), file = S.newAudioFile(p);
      try {
        engine.exportBegin();
        await engine.exportWav(toEngineSong(m.song, S.assetUri(p)).song, raw.uri, 32);
        await engine.finishWav(raw.uri, file.uri, { rate: 48000, channels: m.mono ? 1 : 2, bits: 24, from: 0, to: m.end - m.start, normalise: false });
      } finally { S.deleteFile(raw.uri); }
      const wav = await engine.inspectWav(file.uri), voice = p.tracks.find((t) => t.id === m.trackId)?.role === 'voice';
      if (this.view.project !== p) { S.deleteFile(file.uri); return; }
      const r = E.finishMerge(p, m, { id: file.id, file: file.file, kind: voice ? 'recording' : 'import', name: 'Merged', channels: wav.channels, frames: wav.frames, sampleRate: 48000 });
      this.edit(T.mergeEdits(r.project, p, m, file.id), 'Merged clips');
      this.choose([r.id]);
      void S.findNotes(r.project).catch(() => {});
    });
  };
  /** Clips cut out of one recording become that recording again. */
  rejoin = (ids: string[]): void => { const r = E.rejoin(this.view.project, ids); if (!r) return; engine.feel('press'); this.edit(r.project, 'Rejoined clips'); this.choose([r.id]); this.say('The clip is whole again', null, true); };
  /** The clip that comes after this one on its track. */
  nextClip = (id: string): string => { const f = E.findRegion(this.view.project, id); return (f && E.regions(this.view.project, f.track).filter((r) => r.start >= f.region.end - 2).sort((a, b) => a.start - b.start)[0]?.id) ?? ''; };
  /** Puts the copied clips exactly at the line, on the chosen track. What lies there makes room. The line and the screen stay where they are. */
  paste = (): void => {
    const c = this.view.copied, r = c && E.pasteRegions(this.view.project, c, this.view.trackId, Math.round(this.clock.position));
    if (!c || !r) return;
    engine.feel('press');
    this.edit(r.project, r.ids.length > 1 ? 'Pasted clips' : 'Pasted a clip');
    this.choose(r.ids);
    this.set({ spot: false, copied: { ...c, ids: r.ids } });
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
    const id = this.view.trackId;
    for (const key of ['level', 'amount', 'humanize', 'vibrato', 'tone', 'voicesDb'] as const) if (change[key] !== undefined && this.move(id, `tune/${key}`, change[key]!, live)) return;
    const next = T.changeTune(this.view.project, id, change);
    if (!live) this.edit(next, 'Tuned the voice', { sound: false });
    if (!live || this.known.has(id)) this.heardTune(next, [id]);
  };
  /** A whole style. The first time, the key is looked for as well. */
  tuneStyle = (style: string, change: Partial<Tune> = {}): Promise<unknown> => this.run('', async () => {
    const id = this.view.trackId, before = this.view.project;
    let p = before, said = '';
    if (!T.keyOf(p, p.tracks.find((t) => t.id === id))) { const k = await this.hearKey(p); if (k) { p = T.setKey(p, k.key, 'free'); said = `${T.keyName(k.key)}, from ${k.from}`; } }
    p = T.changeTune(p, id, { ...change, style });
    await this.listen(p);
    this.edit(p, `Voice style: ${T.STYLES.find((x) => x.id === style)?.name ?? style}`, { sound: false });
    this.heardTune(p, p.key === before.key ? [id] : p.tracks.filter(T.tuned).map((t) => t.id));
    if (said) this.say(said, null, true);
  });
  /** The key of the song, which every track follows. With a track, only that one is tuned to it. */
  setKey = (key: SongKey, track = ''): void => {
    const p = T.setKey(this.view.project, key, track || 'all');
    this.edit(p, track ? 'Changed the key of a track' : 'Changed the key', { sound: false });
    this.heardTune(p, p.tracks.filter((t) => T.tuned(t) && (!track || t.id === track)).map((t) => t.id));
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
  findKey = (track = ''): Promise<unknown> => this.run('', async () => {
    const k = await this.hearKey(this.view.project);
    if (!k) { this.say(this.view.project.tracks.some((t) => t.clips.length) ? 'No clear key heard. Choose it by hand' : 'Import a beat or sing first'); return; }
    this.setKey(k.key, track);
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
    const p = T.setKey(this.view.project, key, 'free'), tuned = p.tracks.filter(T.tuned).map((t) => t.id);
    this.edit(p, '', { sound: false, undo: false });
    if (tuned.length) this.heardTune(p, tuned);
    this.say(`Key: ${T.keyName(key)}`, null, true);
  }
  /** Finds the notes of recordings that were not listened to yet. */
  private listen = async (p: Project, all?: Asset[]): Promise<void> => {
    const words = 'Listening to your voice', before = this.view.busy;
    try { await S.findNotes(p, () => { if (this.view.busy !== words) this.set({ busy: words }); }, all); }
    catch (e) { this.say(plainly(e)); }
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
  /** Several notes at once, as one step to undo. */
  placeMany = (list: { asset: string; from: number; to: number; note: number | null; reset?: boolean }[], what: string, hear?: { from: number; to: number }): void => {
    const id = this.view.trackId, p = list.reduce((q, n) => T.placeNotes(q, id, n.asset, n.from, n.to, n.reset ? [] : [{ from: n.from, to: n.to, note: n.note }]), this.view.project);
    this.edit(p, what, { sound: false });
    if (this.view.mode === 'playing') this.heardTune(p, [id]); else if (hear && this.view.mode === 'stopped') void this.hearPart(hear.from, hear.to);
  };
  clearNotes = (): void => { const id = this.view.trackId, p = T.clearNotes(this.view.project, id); this.edit(p, 'Reset the notes', { sound: false }); this.heardTune(p, [id]); };
  private partEnd = 0;
  private partBack = 0;
  /** Plays a short part once and puts the line back where it was. */
  private hearPart = async (from: number, to: number, alone = false): Promise<void> => {
    const back = this.clock.position;
    this.tick({ position: Math.max(0, from) });
    await this.play(alone);
    if (this.view.mode === 'playing') { this.partEnd = Math.min(to, E.songLength(this.view.project) - 7200); this.partBack = back; } else this.tick({ position: back });
  };
  /** Each harmony becomes a track of its own. */
  splitVoices = (): void => {
    const { project, count } = T.splitVoices(this.view.project, this.view.trackId), most = LEVELS[this.level()].tracks;
    if (!count) return;
    if (R.soundTracks(project).length > most) { this.say(`There is room for ${most} tracks`); return; }
    this.edit(project, 'Split the harmonies');
  };

  /** A new song with its tracks, effects and parts there already. The line to sing on is chosen. */
  startFrom = (x: Template): void => { const next = fromTemplate(this.view.project, x), voice = next.tracks.find((t) => t.role === 'voice'); this.edit(next, 'Set up the song', { undo: false }); this.set({ trackId: voice?.id ?? next.tracks[0].id, regionId: '' }); };
  addVoice = (): string => { const t = E.voiceTrack(this.view.project); if (this.full()) return ''; this.edit(E.addTrack(this.view.project, t), 'Added a track'); this.set({ trackId: t.id, regionId: '' }); return t.id; };
  /** Is there room for one more track? Says so when there is not. */
  room = (): boolean => !this.full();
  full(): boolean {
    const most = LEVELS[this.level()].tracks;
    if (R.soundTracks(this.view.project).length < most) return false;
    this.say(`This phone is set to ${most} tracks. Settings, Audio Engine, Balanced allows 24.`);
    return true;
  }
  importFile = async (role: Track['role'] = 'beat'): Promise<void> => {
    if (this.view.mode !== 'stopped') await this.stop();
    if (this.full()) return;
    await Promise.all([this.save(), this.writeSession()]); // the file list can push us out of memory
    const picked = await DocumentPicker.getDocumentAsync({ type: ['audio/*', 'video/*'], copyToCacheDirectory: false });
    if (!picked.canceled) await this.bring(picked.assets[0], role);
  };
  /** Puts the sound of an audio or video file on a track of its own. */
  bring = async (from: { uri: string; name: string }, role: Track['role'] = 'beat'): Promise<boolean> => {
    let done = false;
    await this.run('Importing', async () => {
      const p = this.view.project, target = S.newAudioFile(p), name = from.name;
      const r = await engine.importAudio(from.uri, target.uri);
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
      if (sung && !next.key) next = T.setKey(next, sung, 'free');
      this.edit(next, 'Added a beat');
      done = true;
      if (sung && p.key) void this.offerKey(next.id, asset.id, sung);
      this.set({ trackId: track.id });
      const key = next.key && !p.key ? `, ${T.keyName(next.key)}` : '';
      if (first) this.say(bpm ? `${next.tempoMap[0].bpm} BPM${key}` : `No steady beat found. The tempo stays at ${p.tempoMap[0].bpm} BPM${key}`);
      else if (bpm && Math.abs(bpm - p.tempoMap[0].bpm) >= 0.5) this.say(`This is ${bpm} BPM, your song is ${p.tempoMap[0].bpm}`, { label: 'Match', run: () => this.matchTempo(E.regions(this.view.project, this.view.project.tracks.find((t) => t.id === track.id)!)[0]?.id ?? '') });
    });
    return done;
  };

  // ---- Sound ----
  private song(all: Project, recordOn = '') {
    // A line that is sung again is silent only where it is sung.
    const f = recordOn ? this.part : null, p = f ? E.silentPart(all, f.trackId, f.start, f.end) : all, { song, skipped } = toEngineSong(p, S.assetUri(p));
    song.click = this.clickVolume();
    song.master = this.heardChain(p); this.heardTypes = song.master.map((e) => e.type).join();
    // While a new take of a part is sung, the earlier ones on that track are quiet.
    if (!f) p.tracks.forEach((t, i) => { if (t.id === recordOn) song.tracks[i].mute = true; });
    if (skipped.length) this.say(`Not heard yet in this version: ${skipped.join(', ')}. It stays in your song.`);
    return song;
  }
  private clickVolume = () => (this.view.click ? 0.05 + (this.view.settings.clickVolume ?? 0.5) * 0.7 : 0);
  private clickSound = () => CLICKS.find((x) => x.id === this.view.settings.clickSound)?.n ?? 0;
  private applyClick(): void { engine.setClickSound(this.clickSound()); engine.setClick(this.clickVolume()); }
  private part: Fix | null = null; // where the recording that begins now will lie
  private trying: ReturnType<typeof setTimeout> | null = null;
  /** Another sound for the metronome. It is heard at once, for one bar when nothing plays. */
  setClickSound = async (id: string): Promise<void> => {
    await this.changeSettings({ clickSound: id });
    if (this.view.mode !== 'stopped' || this.working || this.ears) return;
    if (this.trying) clearTimeout(this.trying);
    const p = this.open ? this.view.project : createProject(''), bpm = p.tempoMap[0].bpm, beats = p.timeSignatures[0]?.numerator ?? 4;
    await player().close();
    if (!await engine.hearClick(0.05 + (this.view.settings.clickVolume ?? 0.5) * 0.7, bpm, beats).then(() => true, () => false)) return;
    this.trying = setTimeout(() => { this.trying = null; if (this.view.mode === 'stopped' && !this.working) void engine.stop().catch(() => {}); }, (beats * 60000) / bpm + 250);
  };
  toggleClick = (): void => { this.set({ click: !this.view.click }); this.applyClick(); };

  private async load(recordOn = ''): Promise<void> {
    if (this.trying) { clearTimeout(this.trying); this.trying = null; await engine.stop().catch(() => {}); if (this.view.heard) this.set({ heard: '' }); }
    engine.setClickSound(this.clickSound());
    if (this.ears) await this.tuner(false);
    if (this.rehearsing) { this.rehearsing = false; await engine.stop().catch(() => {}); }
    if (this.view.panel === 'tuner') this.set({ panel: '' });
    await player().close();
    await this.listen(this.view.project);
    await engine.setLevel(this.level());
    await engine.setSong(this.song(this.view.project, recordOn));
    this.known = new Set(this.view.project.tracks.filter((t) => t.tune).map((t) => t.id));
    this.fxTypes = new Map(this.view.project.tracks.map((t) => [t.id, t.effects.map((e) => e.type).join()]));
    this.applyMeter();
    this.sayEven();
    await this.openMouth(recordOn);
  }
  private reloading: Promise<void> | null = null;
  private again = false;
  private goOn = -1; // where the song was moved to while it was being loaded again
  /** After an edit during playback: carry on from the same place. */
  private reload(): Promise<void> {
    if (this.reloading) { this.again = true; return this.reloading; }
    const here = () => this.view.mode === 'playing' && !this.stopping;
    this.reloading = (async () => {
      do {
        this.again = false;
        const at = engine.status().position;
        await engine.stop();
        if (!here()) return;
        await this.load();
        const length = E.songLength(this.view.project);
        this.sendLoop();
        // Stop may have been pressed meanwhile. Then nothing starts any more.
        if (!here()) return;
        if (!length) { this.quiet(); return; }
        const to = this.goOn >= 0 ? this.goOn : this.scrubbing ? this.clock.position : at; this.goOn = -1;
        await engine.play(to < length ? to : this.first());
        this.applyWay();
        // A finger that is still on the song keeps it.
        if (this.scrubbing && here()) { this.scrubbing = false; this.follow(this.clock.position); }
      } while (this.again && here());
    })().catch(async (e) => { this.quiet(); await engine.stop().catch(() => {}); this.say(plainly(e)); }).finally(() => { this.reloading = null; this.goOn = -1; });
    return this.reloading;
  }
  /** Goes on from another place. While the song is being loaded again it starts there by itself. */
  private playFrom(frame: number): void {
    if (this.reloading) { this.goOn = frame; return; }
    void this.ready.then(() => { if (this.reloading) this.goOn = frame; else if (this.view.mode === 'playing' && !this.stopping) return engine.play(frame); }).catch(() => void this.stop());
  }

  /** `straight`: past the loop, for a part that is heard once. */
  play = (straight = false) => this.run('', async () => {
    const length = E.songLength(this.view.project);
    if (!length) { this.say('Nothing to play yet'); return; }
    this.settle();
    const loop = straight ? { on: false, start: 0, end: 0 } : E.loopOf(this.view.project);
    let from = this.clock.position >= length - 2400 ? 0 : this.clock.position;
    if (loop.on && (from < loop.start || from >= loop.end)) from = loop.start;
    if (straight) engine.setLoop(0, 0); else this.sendLoop();
    await this.load();
    await engine.play(from);
    this.begin('playing');
    this.tick({ position: from, mark: from });
  }, true);
  /** For playing an instrument into the song: counts in from the start of a bar, and goes on behind the end. */
  playAlong = async (): Promise<number> => {
    let begun = -1;
    await this.run('', async () => {
      if (this.view.mode !== 'stopped') await this.stop();
      this.settle();
      const one = E.framesPerBar(this.view.project), from = Math.floor(this.clock.position / one + 0.02) * one;
      engine.setLoop(0, 0);
      await this.load();
      // With nothing to play along to, the metronome keeps the time.
      if (!E.songLength(this.view.project) && !this.view.click) engine.setClick(0.4);
      await engine.playOn(from, this.view.settings.countInBars ?? 1);
      this.begin('playing');
      this.tick({ position: from, mark: from });
      begun = from;
    }, true);
    return begun;
  };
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
    this.playFrom(now.on && (at < now.start || at >= now.end) ? now.start : at);
  };
  toggle = (): Promise<unknown> => (this.view.mode === 'stopped' ? this.play() : this.stop());

  record = () => this.run('', async () => {
    if (this.view.mode !== 'stopped') await this.stop();
    if ((await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO)) !== PermissionsAndroid.RESULTS.GRANTED) throw new Error('Recording needs the microphone. Please allow it in Android settings.');
    const now = engine.deviceInfo();
    if (now.headphones === 'bluetooth' && !this.warned) { if (!await ask({ title: 'Bluetooth earphones', text: 'The beat reaches them late, so your voice will not sit on it. Wired earphones do not have this problem.', yes: 'Record anyway', no: 'Cancel' })) return; this.warned = true; }
    if (now.freeStorageMb < LONG_ENOUGH) throw new Error(`Less than ${LONG_ENOUGH} MB of storage is free. Please make room first.`);
    this.settle(); this.closeTool(); this.promote(); await this.keeping;
    const fix = this.view.fix;
    let p = this.view.project, track = fix ? p.tracks.find((t) => t.id === fix.trackId) : this.track();
    if (!track || track.role === 'beat' || track.type !== 'audio') track = p.tracks.find((t) => t.role !== 'beat' && t.type === 'audio');
    if (!track) { if (this.full()) return; track = E.voiceTrack(p); p = E.addTrack(p, track); this.put(p, false); }
    this.set({ trackId: track.id, panel: fix ? '' : 'voice', tab: 'tracks', mixer: false, regionId: '', lastTake: '' });
    this.forgetPeaks();
    // With the loop on, the part comes round until Stop, and every round is a take.
    // For one line, the song begins a little earlier, so the singer can come in.
    const l = E.loopOf(p), round = l.on && !fix ? l.end - l.start : 0, lead = Math.max(96000, Math.round(E.framesPerBar(p))), at = Math.max(0, Math.round(this.clock.position)), ahead = round ? 0 : Math.round(E.framesPerBar(p) * (this.view.settings.leadBars ?? 0)), from = fix ? Math.max(0, fix.start - Math.max(lead, ahead)) : round ? l.start : Math.max(0, at - ahead), target = S.newAudioFile(p);
    // With a lead the recording runs from there on, but only what is sung from the chosen place is laid on the track. The rest can be pulled out later.
    this.part = fix ?? (ahead && from < at ? { trackId: track.id, start: at, end: OPEN_END } : null);
    const part = this.part;
    const chosen = track.input ?? this.view.settings.input ?? 'phone', input = engine.inputs().find((x) => x.kind === chosen);
    engine.setInputDevice(input ? input.id : 0);
    if (!input && (track.input ?? this.view.settings.input)) this.say(chosen === 'phone' ? 'The phone microphone was not found. Another one is used.' : 'That microphone is not plugged in. Another one is used.');
    await this.load(track.id);
    // From here on the take is safe: if the app dies, this note brings it back.
    await this.guard();
    await S.beginTake(p, { id: target.id, file: target.file, startFrame: from, trackId: track.id, delayMs: now.headphones === 'none' ? this.view.settings.speakerDelayMs : undefined, ...(round ? { round } : {}), ...(part ? { part: { start: part.start, end: part.end } } : {}) });
    await this.writeSession();
    if (round) engine.setLoop(l.start, l.end);
    try { await engine.record(target.uri, from, part && part.start - from >= 48000 ? 0 : this.view.settings.countInBars ?? 1, round > 0); } catch (e) { S.endTake(p); throw e; }
    this.take = { id: target.id, file: target.file, trackId: track.id, from, round, part: part ? { start: part.start, end: part.end } : null };
    this.set({ round: round ? 1 : 0 });
    this.tick({ position: from, mark: from });
    this.begin('recording');
  }, true);

  private warned = false; // about Bluetooth, once is enough
  private begin(mode: Mode): void {
    this.partEnd = 0;
    this.set({ mode });
    this.tick({ mode, output: 0, input: 0 });
    if (this.timer) clearInterval(this.timer);
    this.timer = setInterval(this.look, LIVE);
    if (mode === 'playing') this.applyWay();
  }
  private quiet(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.set({ mode: 'stopped', counting: 0, round: 0, way: null });
    this.tick({ mode: 'stopped', output: 0, input: 0 });
    this.pulse();
  }
  private look = (): void => {
    if (this.reloading || this.stopping) return;
    const s = engine.status(), recording = this.view.mode === 'recording';
    if (recording && this.take) {
      // Before a marked place the last bar is counted down as well.
      const early = this.take.part ? this.take.part.start - s.position : 0, left = early > 0 && early <= E.framesPerBar(this.view.project) + 480 ? early : this.take.from - s.position, counting = left > 0 ? Math.ceil(left / E.framesPerBeat(this.view.project) - 0.001) : 0;
      if (counting !== this.view.counting) this.set({ counting });
      const last = this.livePeaks[this.livePeaks.length - 1];
      if (last && s.position < last.frame - 480) { this.forgetPeaks(); this.set({ round: this.view.round + 1 }); }
      if (this.take.from <= s.position && (!this.take.part || (s.position >= this.take.part.start && s.position < this.take.part.end))) { this.livePeaks.push({ frame: s.position, peak: s.inputPeak }); engine.songSung(s.position, Math.pow(Math.min(1, s.inputPeak), 0.72)); }
      // Half a second more than the line, for the delay of the microphone.
      if (this.take.part && s.position >= this.take.part.end + 24000) { void this.stop(); return; }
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
    this.stopping = this.finish(reason).catch((e) => { this.quiet(); this.say(plainly(e)); }).finally(() => { this.stopping = null; });
    return this.stopping;
  };
  private async finish(reason: string): Promise<void> {
    const at = engine.status().position, take = this.take, result = await engine.stop();
    // A song that was just being loaded again must not start behind this.
    if (this.reloading) { await this.reloading.catch(() => {}); await engine.stop().catch(() => {}); }
    this.closeMoves(); this.unlatch(at); this.layPlayed();
    this.take = null;
    this.quiet();
    this.scrubbing = false;
    if (!take) { this.tick({ position: Math.max(0, at), ...(this.partEnd ? {} : { mark: Math.max(0, at) }) }); this.noteSession(); if (reason) this.say(reason); return; }
    const p = this.view.project;
    if (result.frames <= 0) { S.endTake(p); this.tick({ position: take.from }); this.say(reason || 'Nothing was recorded.'); return; }
    // The measured delay is the most reliable, but it was taken through the
    // speaker. With earphones the system's own estimate comes first.
    const own = this.view.settings.speakerDelayMs, wired = engine.deviceInfo().headphones !== 'none', reported = result.delayMs >= 0 ? result.delayMs : undefined;
    const delay = (wired ? reported ?? own : own ?? reported) ?? 0;
    const count = p.assets.filter((a) => a.kind === 'recording').length + 1;
    const next = take.part ? E.addFix(p, { id: take.id, file: take.file, kind: 'recording', name: `Take ${count}`, channels: 1, frames: result.frames, sampleRate: 48000 }, result.startFrame, take.part, delay, take.trackId) : take.round ? E.addRounds(p, { id: take.id, file: take.file, kind: 'recording', name: '', channels: 1, frames: result.frames, sampleRate: 48000 }, { start: result.startFrame, length: take.round }, delay, count, take.trackId) : E.addTake(p, { id: take.id, file: take.file, kind: 'recording', name: `Take ${count}`, channels: 1, frames: result.frames, sampleRate: 48000 }, result.startFrame, delay, take.trackId);
    this.edit(next, take.part && take.part.end < OPEN_END ? 'Sang a line again' : 'Recorded a take');
    await this.save();
    S.endTake(p);
    void S.findNotes(next).catch(() => {}); // a tuned track is ready before it is played
    const beat = p.tracks.some((t) => t.role !== 'voice' && t.clips.length);
    if (!beat && (!p.key || !p.tracks.some((t) => t.clips.length))) void this.newKey(next, next.assets.find((a) => a.id === take.id)!, true);
    const region = E.regions(next, next.tracks.find((t) => t.id === take.trackId)!).find((r) => r.group.takes.some((k) => k.asset === take.id));
    if (take.part && take.part.end < OPEN_END) { const again = result.startFrame + result.frames - (delay * 48) >= take.part.start + 4800; this.say(again ? (this.view.fix?.punch ? 'Recorded between the marks' : 'New line in place') : 'Stopped before it began', again ? { label: 'Undo', run: this.undo } : null, again); }
    else this.set({ lastTake: region?.id ?? '', regionId: region?.id ?? '' });
    // Ready to listen to what was just sung.
    const back = take.part && take.part.end >= OPEN_END ? take.part.start : result.startFrame;
    this.tick({ position: back, mark: back });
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
  private lines = () => { const p = this.view.project, beat = E.framesPerBeat(p); return { bar: E.framesPerBar(p), beat, grid: E.gridLine(p, this.view.zoom / 48000) }; };
  /** A finger lies on the song. True when it was still gliding, so this touch only stops it. */
  grab = (): boolean => { if (this.latched.size) this.unlatch(this.now()); const was = !!this.clock.glide; this.settle(); const position = this.now(); this.grabbed = this.view.mode !== 'recording'; this.tick({ touched: Date.now(), ...(this.view.mode === 'playing' ? { position } : {}) }); if (this.view.mode === 'playing' && !this.scrubbing) void engine.scrubReady(this.now()).catch(() => {}); if (this.view.mode === 'playing') this.resting = setTimeout(() => { if (this.grabbed) this.follow(this.clock.position); }, 90); return was; };
  /** A finger that rests on the song stops everything that plays, until it lets go. */
  private resting: ReturnType<typeof setTimeout> | null = null;
  /** What this finger does is meant to be heard, so the song goes on under it. */
  keepPlaying = (): void => { if (this.resting) clearTimeout(this.resting); this.resting = null; };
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
    this.keepPlaying();
    this.grabbed = false;
    const v = this.view, at = this.clock.position, scale = v.zoom / 48000;
    if (v.mode === 'recording') return;
    const glide = landing({ at, speed: -speed / scale, scale, snap: v.snap, end: FAR, ...this.lines() });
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
  settle = (): void => { this.keepPlaying(); this.grabbed = false; if (this.clock.hand) this.tick({ hand: false }); if (!this.clock.glide) return; cancelAnimationFrame(this.glideFrame); this.tick({ glide: null, position: Math.round(this.clock.position) }); };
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
    // In the voice panel the clip is seen there, bigger, so the tool stays with it.
    this.set({ panel: this.view.panel === 'voice' ? 'voice' : '', mixer: false, tab: 'tracks', tool: { kind, regionId: r.id, working: -1, second: g.fadeOutFrames, shapes: [g.fadeInShape ?? 'straight', g.fadeOutShape ?? 'straight'], value: { gain: g.gainDb, transpose: now.semitones, stretch: now.speed, shift: 0, fade: g.fadeInFrames, denoise: now.denoise }[kind] } });
  };
  private toolUsed = false;
  /** `live`: the finger is still on the slider. The clip is drawn, and heard once it lifts. */
  turn = (value: number, second = this.view.tool?.second ?? 0, live = false, shapes = this.view.tool?.shapes): void => {
    const t = this.view.tool, base = this.toolBase;
    if (!t || !base) return;
    this.set({ tool: { ...t, value, second, shapes } });
    if (t.kind === 'transpose' || t.kind === 'stretch' || t.kind === 'denoise') { if (!live) this.change({ [t.kind === 'transpose' ? 'semitones' : t.kind === 'stretch' ? 'speed' : 'denoise']: value }); return; }
    const next = t.kind === 'gain' ? E.setRegion(base, t.regionId, { gainDb: value }) : t.kind === 'fade' ? E.setRegion(base, t.regionId, { fadeInFrames: Math.round(value), fadeOutFrames: Math.round(second), fadeInShape: shapes?.[0], fadeOutShape: shapes?.[1] }) : E.nudgeRegion(base, t.regionId, Math.round(value * 48));
    if (live) this.set({ project: next }); else this.keepTool(next);
  };
  /** However often a slider moves, it is one step for Undo. */
  private keepTool(next: Project): void {
    const what = { gain: 'Changed the gain', transpose: 'Transposed a clip', stretch: 'Changed the speed of a clip', shift: 'Shifted a clip', fade: 'Changed the fades', denoise: 'Took noise away' }[this.view.tool!.kind];
    if (!this.toolUsed) { this.step(this.toolBase!, what); this.toolUsed = true; }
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
      if (mine === this.making) this.say(plainly(e));
      return null;
    } finally { clearInterval(timer); show(-1); }
  }
  /** Keeps what was turned. */
  closeTool = (): void => { if (!this.view.tool) return; if (this.view.tool.working >= 0) { this.making++; engine.treatCancel(); } this.toolBase = null; this.set({ tool: null }); };
  /** Puts the clip back as it was when the tool opened. */
  cancelTool = (): void => {
    const base = this.toolBase, used = this.toolUsed;
    this.closeTool();
    if (used) { this.undo(); this.hush(); this.future = []; this.set({ canRedo: false }); } else if (base && base !== this.view.project) this.set({ project: base });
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
    // Behind the end there is nothing to play, so it rests where the finger left it.
    if (this.view.mode === 'playing' && !quietly && position >= E.songLength(this.view.project)) { this.scrubbing = false; void this.ready.then(() => this.stop()).then(() => this.tick({ position, mark: position })); return; }
    if (this.view.mode === 'playing') { this.scrubbing = false; this.playFrom(position); }
  };
  toStart = (): void => this.seek(0, true);
  private marked = 0; // when it went to the spot last
  /** Goes back to the spot where the user last was. A tap on the spot itself goes to the beginning, and from there it goes nowhere until the song is moved or played. */
  toMark = (): void => {
    const { position, mark } = this.clock, playing = this.view.mode === 'playing';
    if (!playing && position <= 0) return;
    engine.feel();
    // A playing song has gone on a little since the first tap.
    const there = Math.abs(position - mark) < 240 || (playing && Date.now() - this.marked < 1200);
    this.marked = there ? 0 : Date.now();
    this.seek(there ? 0 : mark, true);
  };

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

const VERBS: Record<string, string> = {
  Added: 'add', Automated: 'automate', Cleared: 'clear', Deleted: 'delete', Duplicated: 'duplicate', Gave: 'give', Marked: 'mark', Mastered: 'master', Matched: 'match', Merged: 'merge', Moved: 'move', Normalized: 'normalize', Pasted: 'paste', Discarded: 'discard', Picked: 'pick', Removed: 'remove',
  Renamed: 'rename', Reset: 'reset', Reversed: 'reverse', Sang: 'sing', Shifted: 'shift', Tidied: 'tidy', Took: 'take', Transposed: 'transpose', Trimmed: 'trim', Tuned: 'tune', Wrote: 'write', Put: 'put', Turned: 'turn',
};
/** "Pasted a clip" becomes "paste clip", for "Undid paste clip". */
export function deed(what: string): string {
  const [first = '', ...rest] = what.replace(' of a clip', '').split(' '), thing = rest.filter((w) => !['a', 'an', 'the'].includes(w)).join(' ');
  if (!what) return 'change';
  if (first === 'Recorded') return 'recording';
  if (first === 'Changed') return `${thing} change`;
  return [VERBS[first] ?? first.toLowerCase(), thing].filter(Boolean).join(' ');
}
/** "Recorded a take, changed the mix": what a version is remembered by. */
export function summary(changes: string[]): string {
  const list = [...new Set(changes.filter((x) => x && x !== 'Discarded changes'))].slice(-3).reverse();
  return list.length ? list.map((x, i) => (i ? x[0].toLowerCase() + x.slice(1) : x)).join(', ') : 'Small changes';
}

let one: Studio | null = null;
export const studio = (): Studio => (one ??= new Studio());
/** The part of the studio a screen shows. It redraws only when that changes. */
export const useStudio = (): View => useSyncExternalStore(studio().subscribe, () => studio().view);
