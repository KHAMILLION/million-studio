// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { songLength } from './edit';
import { engine, suggestedLevel } from './engine';
import { toEngineSong, type LyricSection, type Project } from './format';
import * as S from './storage';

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
}
const CLOSED: Playing = { id: '', version: '', title: '', about: '', cover: '', seed: '', lyrics: [], length: 0, state: 'paused', full: false, repeat: false, before: false, after: false, message: '' };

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

  constructor() { AppState.addEventListener('change', (s) => { if (s === 'background') void this.pause(); }); }

  subscribe = (f: () => void) => { this.watchers.add(f); return () => { this.watchers.delete(f); }; };
  onTick = (f: (frame: number) => void) => { this.ticks.add(f); f(this.position); return () => { this.ticks.delete(f); }; };
  private set(change: Partial<Playing>): void { this.view = { ...this.view, ...change }; this.watchers.forEach((f) => f()); }
  private at(frame: number): void { this.position = Math.max(0, Math.min(this.view.length, frame)); this.ticks.forEach((f) => f(this.position)); }
  /** One order after the other, so quick taps cannot cross each other. */
  private queue<T>(work: () => Promise<T>): Promise<T | void> { const next = this.line.then(work); this.line = next.catch(() => {}); return next.catch((e) => { this.quiet(); this.set({ state: 'paused', message: e instanceof Error ? e.message : String(e) }); }); }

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
      this.set({ id, version, title: p.title, seed: id, cover: S.coverUri(p), lyrics: p.lyrics.filter((l) => l.text.trim()), length, about: `${version ? 'Earlier version, ' : ''}${p.tempoMap[0].bpm} BPM`, state: 'loading', message: '', before: n > 0, after: n >= 0 && n < this.songs.length - 1 });
      this.at(0);
      await this.begin(mine);
    });
  };
  private async begin(mine: number): Promise<void> {
    const p = this.project;
    if (!p || mine !== this.ticket) return;
    const level = (await S.loadSettings()).level ?? suggestedLevel(engine.deviceInfo());
    await engine.setLevel(level);
    engine.setLoop(0, 0);
    await engine.setSong(toEngineSong(p, S.assetUri(p)).song);
    if (this.position >= this.view.length - 2400) this.at(0);
    await engine.play(this.position);
    if (this.timer) clearInterval(this.timer);
    this.timer = setInterval(this.look, 120);
    this.set({ state: 'playing', message: '' });
  }
  private look = (): void => {
    const s = engine.status();
    if (!this.held) this.at(s.position);
    if (s.state === 'ended') { if (this.view.repeat) void this.seek(0); else if (this.view.after) void this.step(1); else void this.pause(true); }
    else if (s.state === 'deviceLost' || s.interrupted) void this.pause();
  };
  private quiet(): void { if (this.timer) clearInterval(this.timer); this.timer = null; }
  private async halt(): Promise<void> { if (!this.timer) return; this.quiet(); await engine.stop(); }

  pause = (toStart = false): Promise<unknown> => (this.view.id && this.view.state !== 'paused' ? this.queue(async () => { await this.halt(); this.set({ state: 'paused' }); if (toStart) this.at(0); }) : Promise.resolve());
  resume = (): Promise<unknown> => { const mine = ++this.ticket; return this.queue(() => this.begin(mine)); };
  seek = (frame: number): Promise<unknown> => { this.held = false; this.at(Math.round(frame)); return this.queue(async () => { if (this.timer) await engine.play(this.position); }); };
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
  refresh = (id: string, change: { title?: string; cover?: string }): void => { if (this.view.id === id) this.set(change); };
  /** Stops and gives the engine back. */
  close = (): Promise<unknown> => { if (!this.view.id) return this.line; this.ticket++; const { repeat } = this.view; return this.queue(async () => { await this.halt(); this.project = null; this.view = { ...CLOSED, repeat }; this.watchers.forEach((f) => f()); }); };
}

let one: Player | null = null;
export const player = (): Player => (one ??= new Player());
export const usePlayer = (): Playing => useSyncExternalStore(player().subscribe, () => player().view);
