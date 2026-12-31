// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { explain, signOf, sync, Wait, type Drive, type Memory, type Remote } from './cloud';
import { engine } from './engine';
import { FILE_PICTURE } from './generated/filePicture';
import * as S from './storage';
import { studio } from './studio';

// Being signed in, and keeping the songs in Drive up to date. It works by
// itself: when a song is left, when the app opens, and every few minutes. It
// never begins while something plays, and lets go when the microphone is on.

export interface CloudView { account: string; state: 'out' | 'idle' | 'working' | 'offline' | 'wifi' | 'problem'; text: string; share: number; at: string; mobile: boolean; /** The picture of the account, once it is on the phone. */ face: string }
// Drive shows its own sign for files it does not know. With our picture and our own type a song can be told apart, and only Million Studio offers to open it.
const SONG_TYPE = 'application/vnd.million-studio';
const FIELDS = 'nextPageToken,files(id,name,size,md5Checksum,appProperties)', FOLDER = 'application/vnd.google-apps.folder';
const drive = (account: string): Drive => ({
  list: async () => {
    const out: Remote[] = [], q = encodeURIComponent("trashed = false and appProperties has { key='app' and value='million-studio' }");
    for (let page = ''; ;) {
      const r = JSON.parse(await engine.cloudCall(account, 'GET', `/drive/v3/files?q=${q}&pageSize=1000&spaces=drive&fields=${encodeURIComponent(FIELDS)}${page ? `&pageToken=${encodeURIComponent(page)}` : ''}`)) as { nextPageToken?: string; files?: { id: string; name: string; size?: string; md5Checksum?: string; appProperties?: Record<string, string> }[] };
      for (const f of r.files ?? []) out.push({ id: f.id, name: f.name, size: Number(f.size ?? 0), md5: f.md5Checksum ?? '', mark: f.appProperties ?? {} });
      if (!r.nextPageToken) return out;
      page = r.nextPageToken;
    }
  },
  folder: async (name, parent, mark) => (JSON.parse(await engine.cloudCall(account, 'POST', '/drive/v3/files?fields=id', JSON.stringify({ name, mimeType: FOLDER, ...(parent ? { parents: [parent] } : {}), appProperties: { app: 'million-studio', ...mark } }))) as { id: string }).id,
  rename: async (id, name) => { await engine.cloudCall(account, 'PATCH', `/drive/v3/files/${id}?fields=id`, JSON.stringify({ name })); },
  send: async (uri, id, name, parent, mark) => { await engine.cloudSend(account, uri, name.endsWith('.million') ? SONG_TYPE : name.endsWith('.json') ? 'application/json' : name.endsWith('.jpg') ? 'image/jpeg' : 'audio/wav', id, JSON.stringify({ name, ...(id ? {} : { parents: [parent] }), ...(name.endsWith('.million') ? { mimeType: SONG_TYPE, contentHints: { thumbnail: FILE_PICTURE } } : {}), appProperties: { app: 'million-studio', ...mark } })); },
  get: (id, uri, md5) => engine.cloudGet(account, id, uri, md5),
  trash: async (id) => { await engine.cloudCall(account, 'PATCH', `/drive/v3/files/${id}?fields=id`, JSON.stringify({ trashed: true })); },
});

class Cloud {
  view: CloudView = { account: '', state: 'out', text: '', share: 0, at: '', mobile: false, face: '' };
  private watchers = new Set<() => void>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running: Promise<void> | null = null;
  private again = false;
  private seen = 0; // what was written when it looked the last time
  constructor() {
    AppState.addEventListener('change', (s) => { if (s === 'active') this.soon(1500); });
    setInterval(() => { if (this.view.account && AppState.currentState === 'active' && (['offline', 'wifi', 'problem'].includes(this.view.state) || S.writes() !== this.seen)) this.soon(0); }, 180000);
    // The microphone always comes first.
    studio().subscribe(() => { if (this.running && studio().view.mode === 'recording') engine.cloudStop(); });
  }
  subscribe = (f: () => void) => { this.watchers.add(f); return () => { this.watchers.delete(f); }; };
  private set(change: Partial<CloudView>): void { this.view = { ...this.view, ...change }; this.watchers.forEach((f) => f()); }
  private memory = () => studio().view.settings.cloud;
  private keep = async (change: Partial<NonNullable<S.PhoneSettings['cloud']>>): Promise<void> => { const now = this.memory(); if (now) await studio().changeSettings({ cloud: { ...now, ...change } }); };
  /** Once the settings are read: is somebody signed in? */
  begin = (): void => { const c = this.memory(); if (c?.account) { this.set({ account: c.account, state: 'idle', text: '', at: c.at ?? '', mobile: !!c.mobile, face: c.face ?? '' }); this.soon(5000); } };
  signIn = async (): Promise<void> => {
    this.set({ text: '' });
    try {
      const account = await engine.cloudSignIn();
      if (!account) return;
      const old = this.memory();
      await studio().changeSettings({ cloud: old?.account === account ? old : { account, base: {}, gone: [] } });
      this.set({ account, state: 'idle', mobile: !!this.memory()?.mobile, at: this.memory()?.at ?? '', face: this.memory()?.face ?? '' });
      studio().say('Signed in', null, true);
      this.looked = false; void this.face(); this.soon(0);
    } catch (e) { this.set({ text: explain(e instanceof Error ? e.message : String(e)), state: this.view.account ? 'problem' : 'out' }); }
  };
  private looked = false;
  /** The picture of the account, fetched once each time the app is used, as it may be another one by now. Without it the first letter stands there. */
  private face = async (): Promise<void> => {
    const c = this.memory();
    if (!c?.account || this.looked) return;
    this.looked = true;
    const to = S.newFace();
    try {
      if (!await engine.cloudFace(c.account, to.uri) || this.memory()?.account !== c.account) { S.deleteFile(to.uri); return; }
      await this.keep({ face: to.name }); this.set({ face: to.name }); S.tidyFaces(to.name);
    } catch { this.looked = false; S.deleteFile(to.uri); }
  };
  /** The songs stay where they are, here and in Drive. */
  signOut = async (): Promise<void> => { engine.cloudStop(); await this.running?.catch(() => {}); await studio().changeSettings({ cloud: undefined }); S.tidyFaces(); this.set({ account: '', face: '', state: 'out', text: '', at: '', share: 0 }); };
  setMobile = async (mobile: boolean): Promise<void> => { await this.keep({ mobile }); this.set({ mobile }); if (mobile) this.soon(0); else if (engine.network() === 'mobile') engine.cloudStop(); };
  /** The user erased a song for good, so Drive puts it in its bin too. */
  erased = (id: string): void => { const c = this.memory(); if (c) void this.keep({ gone: [...c.gone.filter((x) => x !== id), id] }).then(() => this.soon(1000)); };
  soon = (ms = 3000): void => { if (!this.memory()?.account) return; if (this.running) { this.again = true; return; } if (this.timer) clearTimeout(this.timer); this.timer = setTimeout(() => { this.timer = null; void this.now(); }, ms); };
  private allowed = (): 'yes' | 'offline' | 'wifi' => { const n = engine.network(); return n === 'none' ? 'offline' : n === 'mobile' && !this.view.mobile ? 'wifi' : 'yes'; };
  now = (): Promise<void> => { this.running ??= this.run().finally(() => { this.running = null; if (this.again) { this.again = false; this.soon(8000); } }); return this.running; };
  private async run(): Promise<void> {
    const c = this.memory(), st = studio();
    if (!c?.account || st.view.mode !== 'stopped') return;
    const memory: Memory = { base: c.base, gone: c.gone }, d = drive(c.account), inStudio = () => (st.isOpen() ? st.view.project.id : '');
    let part = { done: 0, all: 1 };
    const seen = S.writes();
    const timer = setInterval(() => { if (this.view.state === 'working') this.set({ share: Math.min(1, (part.done + engine.cloudShare()) / Math.max(1, part.all)) }); }, 400);
    try {
      this.set({ state: 'working', text: '', share: 0 });
      const r = await sync(d, S.cloudPhone((id) => id === inStudio() || S.isUnsaved(id), () => { if (st.view.mode === 'recording') throw new Error('Stopped'); return this.allowed(); }), memory, (m) => this.keep(m), (p) => { if (p) { part = p; this.set({ text: `${p.way === 'up' ? 'Saving' : 'Bringing back'} ${p.title}` }); } });
      await this.presets(d);
      void this.face();
      const at = new Date().toISOString();
      await this.keep({ at });
      this.seen = seen;
      this.set({ state: 'idle', at, text: r.skipped.length ? `${r.skipped.join(', ')} needs a newer app` : '' });
      if (r.fetched) { st.say(`${r.fetched} ${r.fetched === 1 ? 'song' : 'songs'} from your Google Drive`, null, true); this.songsChanged(); }
      if (r.copies.length) st.say(`${r.copies.join(', ')} was changed on two phones. Both are kept`);
    } catch (e) {
      const words = e instanceof Error ? e.message : String(e);
      if (e instanceof Wait) this.set({ state: e.why, text: '' });
      else if (/Stopped/.test(words)) { const a = this.allowed(); this.set({ state: a === 'yes' ? 'idle' : a, text: '' }); }
      else this.set({ state: this.allowed() === 'offline' ? 'offline' : 'problem', text: explain(words) });
    } finally { clearInterval(timer); this.set({ share: 0 }); }
  }
  /** One's own effect presets and favourites travel with the songs. */
  private async presets(d: Drive): Promise<void> {
    const st = studio(), all = await d.list(), there = all.find((f) => f.mark.kind === 'presets'), root = all.find((f) => f.mark.kind === 'root')?.id ?? '', make = () => JSON.stringify({ chains: st.chains(), loved: st.view.settings.loved ?? [] }), c = this.memory();
    if (there && there.mark.sign !== signOf(make()) && c?.base.presets !== there.mark.sign) {
      const f = S.cloudNote('presets.in.json');
      await d.get(there.id, f.uri, there.md5);
      const got = JSON.parse(await f.text()) as { chains?: ReturnType<typeof st.chains>; loved?: string[] }, mine = st.chains(), loved = st.view.settings.loved ?? [];
      await st.changeSettings({ chains: [...mine, ...(got.chains ?? []).filter((x) => !mine.some((m) => m.id === x.id))], loved: [...loved, ...(got.loved ?? []).filter((x) => !loved.includes(x))] });
    }
    const text = make(), sign = signOf(text);
    if (root && (there ? there.mark.sign !== sign : st.chains().length + (st.view.settings.loved?.length ?? 0) > 0)) { const f = S.cloudNote('presets.json'); await engine.writeTextSafely(f.uri, text); await d.send(f.uri, there?.id ?? '', 'presets.json', root, { kind: 'presets', sign }); }
    if (this.memory()) await this.keep({ base: { ...this.memory()!.base, presets: sign } });
  }
  private lists = new Set<() => void>();
  /** Lists of songs draw themselves again when something came in. */
  onSongs = (f: () => void) => { this.lists.add(f); return () => { this.lists.delete(f); }; };
  private songsChanged(): void { this.lists.forEach((f) => f()); }
}
let one: Cloud | null = null;
export const cloud = (): Cloud => (one ??= new Cloud());
export const useCloud = (): CloudView => useSyncExternalStore(cloud().subscribe, () => cloud().view);
