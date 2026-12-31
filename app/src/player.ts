// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useSyncExternalStore } from 'react';

import { songLength } from './edit';
import { engine, suggestedLevel } from './engine';
import { toEngineSong, type LyricSection, type Project } from './format';
import * as S from './storage';
import { momentText } from './ui/time';
import { plainly } from './words';

// The player for listening to finished songs, outside the studio. It has its
// own copy of the song, so listening never changes anything. There is one
// engine in the app: when the studio needs it, the player closes.

export interface Playing {
  id: string; // of the song, '' when the player is closed
  version: string; // file name of an earlier version, '' for the current one
  title: string; about: string; cover: string; seed: string;
  lyrics: LyricSection[];
  length: number; // frames
  state: 'loading' | 'playing' | 'paused';
  full: boolean;
  repeat: boolean;
  before: boolean; after: boolean; // is there another song on that side
  message: string;
  details: { label: string; value: string }[]; // what there is to know about this version
}
const CLOSED: Playing = { id: '', version: '', title: '', about: '', cover: '', seed: '', lyrics: [], length: 0, state: 'paused', full: false, repeat: true, before: false, after: false, message: '', details: [] };

export class Player {
  view: Playing = CLOSED;
  position = 0;
  private watchers = new Set<() => void>();
  private ticks = new Set<(frame: number) => void>();
  private project: Project | null = null;
  private songs: string[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;
  private line: Promise<unknown> = Promise.resolve();
  private held = false; // a finger is on the position bar
  private ticket = 0;
  private turning = false;

  constructor() {
    // The app's own clock stands still while it is away, so the end of a song and the buttons of the card come from Android.
    engine.onPlayer((what, at) => {
      if (!this.view.id) return;
      if (what === 'play') void this.resume(); else if (what === 'pause' || what === 'lost') void this.pause(); else if (what === 'closed') void this.close();
      else if (what === 'next') void this.step(1); else if (what === 'prev') void this.step(-1); else if (what === 'seek') void this.seek(at * 48); else if (what === 'ended') this.ended();
    });
  }
  /** Keeps the card outside the app the same as the player. */
  private card(): void {
    const v = this.view;
    if (!v.id || v.state === 'loading') return;
    engine.showPlayer({ title: v.title, artist: this.artist, cover: v.cover, seed: v.seed, length: Math.round(v.length / 48), position: Math.round(this.position / 48), playing: v.state === 'playing', before: v.before, after: v.after });
  }
  private artist = '';

  subscribe = (f: () => void) => { this.watchers.add(f); return () => { this.watchers.delete(f); }; };
  onTick = (f: (frame: number) => void) => { this.ticks.add(f); f(this.position); return () => { this.ticks.delete(f); }; };
  private set(change: Partial<Playing>): void { this.view = { ...this.view, ...change }; this.watchers.forEach((f) => f()); }
  private at(frame: number): void { this.position = Math.max(0, Math.min(this.view.length, frame)); this.ticks.forEach((f) => f(this.position)); }
  /** One order after the other, so quick taps cannot cross each other. */
  private queue<T>(work: () => Promise<T>): Promise<T | void> { const next = this.line.then(work); this.line = next.catch(() => {}); return next.catch((e) => { this.quiet(); this.set({ state: 'paused', message: plainly(e) }); }); }

  is = (id: string, version = ''): boolean => this.view.id === id && this.view.version === version;
  /** Play button of a song: starts it, or pauses it when it is the one playing. */
  toggle = (id = this.view.id, version = this.view.id === id ? this.view.version : ''): Promise<unknown> => (this.is(id, version) ? (this.view.state === 'playing' ? this.pause() : this.resume()) : this.open(id, version));

  open = (id: string, version = ''): Promise<unknown> => {
    const mine = ++this.ticket;
    return this.queue(async () => {
      if (mine !== this.ticket) return;
      await this.halt();
      const { project: now } = await S.openProject(id), old = version ? await S.readVersion(id, version) : null;
      const known = new Set((old ?? now).assets.map((a) => a.id)), p: Project = old ? { ...old, id, title: now.title, cover: now.cover, assets: [...old.assets, ...now.assets.filter((a) => !known.has(a.id))] } : now;
      this.songs = (await S.listProjects()).filter((x) => x.frames > 0).map((x) => x.id);
      const n = this.songs.indexOf(id), length = songLength(p);
      if (!length) throw new Error('There is nothing to hear in this song yet.');
      this.project = p;
      this.set({ id, version, title: p.title, seed: id, cover: S.coverUri(p), lyrics: p.lyrics.filter((l) => l.text.trim()), length, about: `${version ? 'Earlier version, ' : ''}${p.tempoMap[0].bpm} BPM`, state: 'loading', message: '', details: await this.about(p, id, version), before: n > 0, after: n >= 0 && n < this.songs.length - 1 });
      this.at(0);
      await this.begin(mine);
    });
  };
  private async about(p: Project, id: string, version: string): Promise<{ label: string; value: string }[]> {
    const all = await S.listVersions(id), v = version ? all.find((x) => x.name === version) : undefined, parts = p.tracks.filter((t) => t.clips.length);
    return [
      ...(v ? [{ label: 'Version', value: v.title ?? 'Earlier version' }, { label: 'What changed', value: v.note }] : [{ label: 'Version', value: 'Current' }, { label: 'What changed', value: all[0]?.note ?? '' }]),
      { label: 'Saved', value: momentText(v?.at ?? p.modifiedAt) },
      { label: 'Tempo', value: `${p.tempoMap[0].bpm} BPM, ${p.timeSignatures[0]?.numerator ?? 4}/${p.timeSignatures[0]?.denominator ?? 4}` },
      { label: parts.length === 1 ? 'Track' : 'Tracks', value: parts.map((t) => t.name).join(', ') },
    ].filter((x) => x.value);
  }
  private async begin(mine: number): Promise<void> {
    const p = this.project;
    if (!p || mine !== this.ticket) return;
    const settings = await S.loadSettings(), level = settings.level ?? suggestedLevel(engine.deviceInfo());
    this.artist = settings.me?.name || 'Million Studio';
    await engine.setLevel(level);
    engine.setLoop(0, 0);
    await S.findNotes(p).catch(() => {});
    await engine.setSong(toEngineSong(p, S.assetUri(p)).song);
    if (this.position >= this.view.length - 2400) this.at(0);
    await engine.play(this.position);
    if (this.timer) clearInterval(this.timer);
    this.timer = setInterval(this.look, 120);
    // Only the studio keeps the screen awake. A song plays on in the dark.
    engine.keepScreenOn(false);
    this.set({ state: 'playing', message: '' });
    this.card();
  }
  private ended(): void { if (this.turning || !this.timer) return; this.turning = true; void (this.view.repeat ? this.seek(0) : this.pause(true)).finally(() => { this.turning = false; }); }
  private look = (): void => {
    const s = engine.status();
    if (!this.held) this.at(s.position);
    // A song starts again, or stops when Repeat is off. It never moves on to another one by itself.
    if (s.state === 'ended') this.ended();
    else if (s.state === 'deviceLost' || s.interrupted) void this.pause();
  };
  private quiet(): void { if (this.timer) clearInterval(this.timer); this.timer = null; }
  private async halt(): Promise<void> { if (!this.timer) return; this.quiet(); await engine.stop(); }

  pause = (toStart = false): Promise<unknown> => (this.view.id && this.view.state !== 'paused' ? this.queue(async () => { const at = this.timer ? engine.status().position : this.position; await this.halt(); this.at(toStart ? 0 : at); this.set({ state: 'paused' }); this.card(); }) : Promise.resolve());
  resume = (): Promise<unknown> => { const mine = ++this.ticket; return this.queue(() => this.begin(mine)); };
  seek = (frame: number): Promise<unknown> => { this.held = false; this.at(Math.round(frame)); return this.queue(async () => { if (this.timer) { await engine.play(this.position); engine.keepScreenOn(false); } this.card(); }); };
  hold = (frame: number): void => { this.held = true; this.at(frame); };
  /** The song after or before this one. Going back first goes to the start, as music players do. */
  step = (by: 1 | -1): Promise<unknown> => {
    if (by < 0 && (this.position > 48000 * 3 || !this.view.before)) return this.seek(0);
    const next = this.songs[this.songs.indexOf(this.view.id) + by];
    return next ? this.open(next) : Promise.resolve();
  };
  setFull = (full: boolean): void => { if (this.view.id) this.set({ full }); };
  setRepeat = (repeat: boolean): void => this.set({ repeat });
  /** Shows a new name or cover at once. */
  refresh = (id: string, change: { title?: string; cover?: string }): void => { if (this.view.id === id) { this.set(change); this.card(); } };
  /** Stops and gives the engine back. */
  close = (): Promise<unknown> => { if (!this.view.id) return this.line; this.ticket++; const { repeat } = this.view; return this.queue(async () => { await this.halt(); engine.hidePlayer(); this.project = null; this.view = { ...CLOSED, repeat }; this.watchers.forEach((f) => f()); }); };
}

let one: Player | null = null;
export const player = (): Player => (one ??= new Player());
export const usePlayer = (): Playing => useSyncExternalStore(player().subscribe, () => player().view);
