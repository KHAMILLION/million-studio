// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

// Sounds that are worked out from a plan: slices, warped clips, notes. Each can
// be heard by itself first. In the song it is a clip like any other, and it
// remembers its plan, so it can be opened and changed again.

import * as DocumentPicker from 'expo-document-picker';

import { barsFor, chordsIn, notesIn, putChords, withChords } from './chords';
import * as E from './edit';
import { suggest, suiteOf, targetOf, type ToneWish } from './master';
import { engine, type HitAt, type WarpKind } from './engine';
import { beatsPerBar, newId, tempoOf, type Asset, type Project, type SongChord } from './format';
import { closeChords, middleNote } from './keys';
import { layPart } from './partclip';
import { drumName, helpText, noteText, PAD0, padZone, partFrames, patchText, readyIns, type Part } from './parts';
import { padRow, rowsOf, rowText, type SlicePlan, type SlicesMade, type Step } from './slicer';
import { putSound as placeSound, SOUNDS } from './sounds';
import * as S from './storage';
import { studio, type View } from './studio';
import * as W from './warp';

const song = (): Project => studio().view.project;
export const uriOf = (a: Asset): string => S.assetUri(song())(a);
let count = 1000;
export const roughUri = (): string => S.roughFile(song(), ++count);
export interface Piece { asset: Asset; from: number; length: number; semitones: number; voice: boolean; name: string; /** Where it begins in the song. */ start: number }

/** Plays something that is made first. The same button stops it again. */
export async function hear(id: string, make: (uri: string) => Promise<{ uri?: string; frames: number } | 'played' | null>, quiet = false): Promise<void> {
  const st = studio();
  if (st.view.heard === id && !quiet) { st.hushSound(); return; }
  await st.run('', async () => { const uri = roughUri(), r = await make(uri); if (!r) return; if (r !== 'played') await st.hearFile(r.uri ?? uri, r.frames); st.set({ heard: id }); });
}
const showSong = { label: 'Show', run: () => studio().set({ tab: 'tracks', page: '', panel: '' }) };
/** Lays a made sound at the line, or into the place of the clip it was made for. */
export async function putMade(x: { name: string; busy: string; what: string; into?: string; at?: number; track?: string }, make: (f: { id: string; file: string; uri: string }) => Promise<Asset | null>): Promise<string> {
  const st = studio(); let clip = '';
  await st.run(x.busy, async () => {
    const p = song(), into = x.into && E.findRegion(p, x.into) ? x.into : '';
    if (st.view.mode === 'recording' || (!into && !p.tracks.some((t) => t.name === x.name) && st.full())) return;
    st.hushSound();
    const a = await make(S.newAudioFile(p));
    if (!a) return;
    engine.feel('press');
    const old = into ? E.findRegion(song(), into) : null;
    if (old) { st.edit(E.swapSound(song(), into, a), x.what); st.set({ trackId: old.track.id, regionId: into }); st.say('Changed in the song', showSong, true); clip = into; return; }
    const laid = placeSound(song(), a, x.name, Math.round(x.at ?? st.clock.position));
    st.edit(laid.project, x.what);
    const t = laid.project.tracks.find((y) => y.id === laid.track), r = t && E.regions(laid.project, t).find((y) => y.clips.some((c) => c.type === 'audio' && c.asset === a.id));
    clip = r?.id ?? '';
    st.set({ trackId: laid.track, regionId: clip });
    st.say(`${x.name} is at the line`, showSong);
  });
  return clip;
}
/** The loudness of a piece in slices of 5 ms, 0 to 1. */
export async function shapeOf(a: Asset, from: number, length: number): Promise<number[]> {
  const t = await S.soundShape(song(), a), out: number[] = [], one = S.FRAMES_PER_PEAK;
  for (let i = Math.floor(from / one); i < Math.ceil((from + length) / one); i++) out.push((parseInt(t.slice(i * 2, i * 2 + 2), 16) || 0) / 255);
  return out;
}
const hits = new Map<string, Promise<HitAt[]>>();
export function hitsIn(a: Asset, from: number, length: number): Promise<HitAt[]> {
  const key = `${a.id}/${Math.round(from)}/${Math.round(length)}`, known = hits.get(key) ?? engine.hits(uriOf(a), from, length);
  hits.set(key, known); known.catch(() => hits.delete(key));
  return known;
}

// ---- Slicer ----
export const MOST_PIECE = 48000 * 40;
/** What is cut: the chosen clip, or the piece a sliced clip was made of. */
export function pieceOfClip(id: string): Piece | null {
  const p = song(), f = E.findRegion(p, id), x = E.pieceOf(p, id, MOST_PIECE);
  return f && x ? { ...x, voice: f.track.role === 'voice', name: f.track.name, start: f.region.start } : null;
}
/** Some bars of a long clip, from the line when that is on it, else from its start. */
export function barsOfClip(id: string, bars: number, fromLine: boolean): Piece | null {
  const p = song(), f = E.findRegion(p, id), all = f && E.pieceOf(p, id, Infinity), x = pieceOfClip(id);
  if (!f || !all || !x) return null;
  const rate = all.length / Math.max(1, f.region.end - f.region.start), at = studio().clock.position, one = beat(), want = fromLine && at >= f.region.start && at < f.region.end - one ? Math.round(at / one) * one - f.region.start : 0, skip = Math.max(0, want) * rate;
  return { ...x, from: Math.round(x.from + skip), length: Math.max(4800, Math.min(all.length - skip, Math.round(bars * beatsPerBar(p) * one * rate), MOST_PIECE)), start: f.region.start + Math.max(0, want) };
}
export const assetOfClip = (p: Project, id: string): Asset | undefined => { const c = E.findRegion(p, id)?.region.clips.find((x) => x.type === 'audio'); return c && p.assets.find((a) => a.id === c.asset); };
export function pieceMade(m: SlicesMade | undefined): Piece | null { const a = m && song().assets.find((x) => x.id === m.piece.asset); return a ? { ...m.piece, asset: a, start: 0 } : null; }
const made = new Map<string, { uri: string; frames: number }>();
let pads = 0, emptied = 0;
/** One pad. What was made once is heard at once the next time. */
export const hearPad = (plan: SlicePlan, i: number, x: Piece, step?: Step): Promise<void> => hear(`pad${i}`, async () => {
  const { rows, frames } = padRow(plan, i, x, step), text = rowText(rows), key = `${song().id}|${x.asset.id}|${text}`;
  if (emptied !== S.emptied) { emptied = S.emptied; made.clear(); }
  const known = made.get(key);
  if (known) return known;
  const uri = S.padFile(song(), pads++), r = await engine.playSlices(uriOf(x.asset), uri, frames, x.voice, text), one = { uri, frames: r.frames };
  for (const [k, y] of made) if (y.uri === uri) made.delete(k); // its place was taken
  made.set(key, one); return one;
}, true);
const beat = () => E.framesPerBeat(song());
export const hearSlices = (plan: SlicePlan, x: Piece): Promise<void> => hear('slices', async (uri) => {
  const { rows, frames } = rowsOf({ ...plan, over: 1 }, { ...x, framesPerBeat: beat() });
  if (!rows.length) { studio().say('Put some pads on the steps first'); return null; }
  return engine.playSlices(uriOf(x.asset), uri, frames, x.voice, rowText(rows));
});
export const putSlices = (plan: SlicePlan, x: Piece, into = ''): Promise<string> => putMade({ name: `${x.name.replace(/ cut$/, '')} cut`, busy: 'Laying the pieces', what: into ? 'Changed a sliced clip' : 'Cut a sound into a new order', into }, async (f) => {
  const { rows, frames } = rowsOf(plan, { ...x, framesPerBeat: beat() });
  if (!rows.length) { studio().say('Put some pads on the steps first'); return null; }
  const r = await engine.playSlices(uriOf(x.asset), f.uri, frames, x.voice, rowText(rows)), { asset, start: _s, ...piece } = x;
  return { id: f.id, file: f.file, kind: 'import', name: `${x.name} cut`, channels: 2, frames: r.frames, sampleRate: 48000, slices: { plan, piece: { ...piece, asset: asset.id }, bpm: tempoOf(song()) } };
});
/** A piece of a sound for Play on Keys, with the note it has. */
export interface Given { asset: string; from: number; length: number; semitones: number; voice: boolean; name: string; root: number }
export const given: { piece: Given | null } = { piece: null };
export async function padToKeys(plan: SlicePlan, i: number, x: Piece): Promise<void> {
  const st = studio(), q = plan.pads[i], long = (plan.pads[i + 1]?.at ?? x.length) - q.at, from = Math.round(x.from + q.at), t = song().tracks.find((y) => y.id === st.view.trackId) ?? song().tracks[0];
  st.hushSound();
  await st.run('Finding its note', async () => {
    const n = t ? await st.notesIn(song(), t, x.asset).catch(() => null) : null, note = n ? middleNote(n.notes.filter((y) => y.to > from && y.from < from + long)) : 0;
    given.piece = { asset: x.asset.id, from, length: long, semitones: x.semitones + q.semitones, voice: x.voice, name: `${x.name} ${i + 1}`, root: note ? Math.max(24, Math.min(96, Math.round(note + x.semitones + q.semitones))) : 60 };
  });
  if (given.piece) st.set({ tab: 'advanced', page: 'keys' });
}

// ---- Time Warp ----
const warpFile = (q: W.WarpPiece, marks: W.Mark[], kind: WarpKind, uri: string, own?: number) => { const w = { beat: own }, x = W.pinsOf(marks, q.length, W.slower(w, tempoOf(song()))); return engine.warp(uriOf(q.asset), uri, q.from, q.length, kind, x.text); };
export const hearWarp = (q: W.WarpPiece, marks: W.Mark[], kind: WarpKind, own?: number): Promise<void> => hear('warp', (uri) => warpFile(q, marks, kind, uri, own));
export const hearUnwarped = (q: W.WarpPiece): Promise<void> => hear('unwarped', (uri) => engine.warp(uriOf(q.asset), uri, q.from, q.length, 'beats', `0,0;${q.length},${q.length};`));
async function warped(q: W.WarpPiece, marks: W.Mark[], kind: WarpKind, own?: number): Promise<Asset> {
  const f = S.newAudioFile(song()), r = await warpFile(q, marks, kind, f.uri, own), a = q.asset;
  return { id: f.id, file: f.file, kind: a.kind, name: a.name, channels: a.channels, frames: r.frames, sampleRate: 48000, ...(own ? { bpm: tempoOf(song()) } : {}), warp: { asset: a.id, from: q.from, length: q.length, marks: marks.map((m) => ({ at: Math.round(m.at), to: Math.round(m.to) })), kind, bpm: tempoOf(song()), ...(own ? { beat: own } : {}) } };
}
export const putWarp = (q: W.WarpPiece, marks: W.Mark[], kind: WarpKind, own?: number): Promise<boolean> => studio().run('Warping', async () => {
  const st = studio();
  if (st.view.mode === 'recording' || !E.findRegion(song(), q.region)) return;
  st.hushSound();
  const a = await warped(q, marks, kind, own);
  engine.feel('press');
  st.edit(W.layWarp(song(), q.region, a), 'Warped a clip');
  st.say('Warped in the song', showSong);
});
export function dropWarp(region: string): void { const st = studio(); engine.feel('press'); st.edit(W.unwarp(song(), region), 'Took the warp off'); st.say('As it was before'); }
/** A clip that follows the song gets its new tempo, and keeps its bar. */
let wait: ReturnType<typeof setTimeout> | null = null;
export function followTempo(was: number): void {
  const before = was;
  if (wait) clearTimeout(wait);
  wait = setTimeout(async () => {
    wait = null;
    const st = studio();
    const parts = () => song().tracks.flatMap((t) => E.regions(song(), t).flatMap((r) => { const a = assetOfClip(song(), r.id); return a?.part && Math.abs(a.part.bpm - tempoOf(song())) > 0.005 ? [{ region: r.id, part: a.part, start: r.start }] : []; }));
    if (!W.behindTempo(song()).length && !parts().length) return;
    if (st.view.mode === 'recording' || st.busyNow()) { followTempo(before); return; }
    await st.run('Following the tempo', async () => {
      let p = song(); const bpm = tempoOf(p);
      for (const x of W.behindTempo(p)) {
        const q = W.pieceFor(p, x.region);
        if (!q) continue;
        const a = await warped(q, x.w.marks, x.w.kind, x.w.beat);
        p = W.layWarp(p, x.region, a);
        p = E.moveRegion(p, x.region, Math.round((x.start * x.w.bpm) / bpm));
      }
      // Notes are played again in the new tempo, and stay in their bar.
      for (const x of parts()) { const a = await partFile(x.part, S.newAudioFile(p)); if (a) { p = layPart(p, x.region, a); p = E.moveRegion(p, x.region, Math.round((x.start * x.part.bpm) / bpm)); } }
      if (tempoOf(song()) === bpm) st.edit(p, '', { undo: false });
    });
  }, 500);
}
export const bar = (): number => E.framesPerBeat(song()) * beatsPerBar(song());

// ---- Chord Track ----
/** Listens to a track, clip by clip, and writes the chords it hears. */
export const findChords = (track: string): Promise<boolean> => studio().run('Listening for the chords', async () => {
  const st = studio(), p = song(), t = p.tracks.find((x) => x.id === track), one = beat(), found: { at: number; beats: number; root: number; kind: string }[] = [];
  if (!t) return;
  st.hushSound();
  for (const r of E.regions(p, t)) for (const c of r.clips) {
    const a = c.type === 'audio' ? p.assets.find((x) => x.id === c.asset) : undefined;
    if (c.type !== 'audio' || !a || c.lengthFrames < one * 2) continue;
    const first = Math.ceil(c.startFrame / one - 0.25), beats = Math.floor((c.startFrame + c.lengthFrames) / one - first + 0.25);
    for (const x of await engine.chords(uriOf(a), Math.round(first * one - c.startFrame + c.sourceStartFrame), one, beats, beatsPerBar(p))) if (x.root >= 0) found.push({ at: first + x.beat, beats: x.beats, root: x.root, kind: x.kind });
  }
  if (!found.length) { st.say('No chords were heard on this track'); return; }
  const list = found.filter((x) => x.at + x.beats > 0).map((x) => (x.at < 0 ? { ...x, beats: x.beats + x.at, at: 0 } : x));
  st.edit(putChords(withChords(song(), { list: [] }), 0, list).project, 'Found the chords');
  st.say(`${list.length} ${list.length === 1 ? 'chord' : 'chords'} found. Tap one to hear it and to change it`);
});
/** Chords played by themselves, soft and held. */
export const hearChords = (id: string, list: Pick<SongChord, 'at' | 'beats' | 'root' | 'kind'>[]): Promise<void> => hear(id, async (uri) => {
  if (!list.length) return null;
  const one = beat(), from = list[0].at, chords = closeChords(list.map(notesIn)), last = list[list.length - 1], text = (at: number, long: number, note: number, vel: number) => `${Math.round(at)},${Math.round(long)},${note},${vel};`;
  const notes = chords.flatMap((c, i) => [...c.map((n) => text((list[i].at - from) * one, list[i].beats * one * 0.96, n, 0.6)), text((list[i].at - from) * one, list[i].beats * one * 0.96, notesIn(list[i])[0] - 12, 0.7)]).join('');
  return engine.renderNotes(uri, patchText(readyIns('keys-electric'), uriOfId), '', notes, (last.at + last.beats - from) * one);
}, id === 'chord');
/** Phrases on the keys that took the chords of the song are played again with the new ones. */
let later: ReturnType<typeof setTimeout> | null = null;
export function followChords(): void {
  if (later) clearTimeout(later);
  later = setTimeout(async () => {
    later = null;
    const st = studio();
    if (!song().chords?.keys) return;
    for (const t of song().tracks) for (const r of E.regions(song(), t)) {
      const k = assetOfClip(song(), r.id)?.keys;
      if (!k || k.plan.song === undefined) continue;
      const chords = barsFor(song(), k.plan.song, k.plan.chords.length);
      if (!chords.some((c) => c.length) || JSON.stringify(chords) === JSON.stringify(k.plan.chords)) continue;
      if (st.view.mode === 'recording' || st.busyNow()) { followChords(); return; }
      await st.playKeys({ ...k.plan, chords }, { sound: SOUNDS.find((x) => x.id === k.sound), piece: k.piece, root: k.root }, true, r.id);
    }
  }, 900);
}
export const hasChords = (): boolean => chordsIn(song()).length > 0;

// ---- Mastering Suite ----
const toneIn = (r: { low: number; body: number; clear: number; air: number; sides: number; punch: number }): ToneWish => ({ low: r.low, body: r.body, clear: r.clear, air: r.air, sides: r.sides, punch: r.punch });
/** Listens to the mix and sets the steps towards what songs of this kind are made of. It gives back what it heard and why. */
export async function advise(wish: ToneWish): Promise<{ tone: ToneWish; why: string[] } | null> {
  const st = studio(); let out: { tone: ToneWish; why: string[] } | null = null;
  await st.run('Listening to your mix', async () => {
    const p = song(); await S.findNotes(p);
    const tone = toneIn(await engine.measureTone(st.plain({ ...p, tracks: p.tracks.map((t) => ({ ...t, solo: false })) }))), f = song().master.finish, r = suggest(tone, wish, f?.suite ?? suiteOf(f?.color ?? 'clean'));
    st.mastering({ on: true, suite: r.suite }); out = { tone, why: r.why };
  });
  return out;
}
/** A song that is out already, to hear beside one's own. */
export const pickReleased = (): Promise<boolean> => studio().run('', async () => {
  const st = studio(), picked = await DocumentPicker.getDocumentAsync({ type: ['audio/*', 'video/*'], copyToCacheDirectory: false });
  if (picked.canceled) return;
  st.set({ busy: 'Listening to that song' });
  const uri = S.releasedFile(), got = await engine.importAudio(picked.assets[0].uri, uri), loud = await engine.loudness(uri), one = { masterGain: 1, bpm: 120, beatsPerBar: 4, click: 0, master: [], masterLanes: [], tracks: [{ gain: 1, pan: 0, mute: false, solo: false, tune: '', effects: [], kind: 'audio' as const, out: -1, sends: [], lanes: [], safe: false, times: '', clips: [{ uri, start: 0, sourceStart: 0, length: got.frames, gain: 1, fadeIn: 0, fadeOut: 0, inShape: 0, outShape: 0, sung: '', edits: '' }] }] };
  const tone = toneIn(await engine.measureTone(one)), file = uri.split('/').pop()!;
  S.forgetReleased(file);
  await st.changeSettings({ released: { name: picked.assets[0].name.replace(/\.[^.]+$/, '').slice(0, 60), file, frames: got.frames, lufs: loud.lufs, tone } });
});
export const dropReleased = async (): Promise<void> => { studio().hushSound(); await studio().changeSettings({ released: undefined }); S.forgetReleased(); };
/** Both are heard at the same loudness, the louder one turned down, so that only the sound decides. */
export const hearReleased = (): Promise<void> => hear('released', async () => {
  const x = studio().view.settings.released, f = song().master.finish;
  if (!x) return null;
  const mine = f?.on && f.lufs > -60 ? targetOf(f.amount) : f?.lufs ?? -18, from = Math.round(x.frames * 0.3);
  await studio().hearFile(S.releasedFile(x.file), x.frames, Math.min(1.4, 10 ** ((mine - x.lufs) / 20)), from);
  return 'played';
});

// ---- Instruments ----
export const uriOfId = (id: string): string | undefined => { const a = song().assets.find((x) => x.id === id); return a && uriOf(a); };
async function partFile(part: Part, f: { id: string; file: string; uri: string }): Promise<Asset | null> {
  const p = song(), now: Part = { ...part, bpm: tempoOf(p), beats: part.beats || beatsPerBar(p), ...(p.key ? { key: p.key } : {}) };
  if (!now.notes.some((n) => n.at < now.bars * now.beats)) { studio().say('There are no notes yet'); return null; }
  const r = await engine.renderNotes(f.uri, patchText(now.ins, uriOfId), helpText(now.fingers, now.key, now.bpm), noteText(now), partFrames(now));
  return { id: f.id, file: f.file, kind: 'import', name: now.ins.name, channels: 2, frames: r.frames, sampleRate: 48000, part: now };
}
/** Plays the notes into a clip: at the start of the bar where the line is, or into the place of one that was opened. */
export async function putPart(part: Part, into = '', at?: number): Promise<string> {
  const st = studio(); let clip = '';
  await st.run('Playing it into the song', async () => {
    const p = song(), old = into ? E.findRegion(p, into) : null, name = part.ins.name;
    if (st.view.mode === 'recording' || (!old && !p.tracks.some((t) => t.name === name) && st.full())) return;
    const a = await partFile(part, S.newAudioFile(p));
    if (!a) return;
    engine.feel('press');
    if (old) { st.edit(layPart(song(), into, a), `Changed ${name}`); st.set({ trackId: old.track.id, regionId: into }); st.say('Changed in the song', showSong, true); clip = into; return; }
    const long = bar(), where = Math.round(at ?? Math.floor(st.clock.position / long + 0.02) * long), laid = placeSound(song(), a, name, where), t = laid.project.tracks.find((y) => y.id === laid.track), r = t && E.regions(laid.project, t).find((y) => y.clips.some((c) => c.type === 'audio' && c.asset === a.id));
    clip = r?.id ?? '';
    st.edit(r ? E.trimRegion(laid.project, r.id, r.start, r.start + partFrames(a.part!)) : laid.project, `Played ${name}`);
    st.set({ trackId: laid.track, regionId: clip });
    st.say(`${name} is in bar ${Math.round(where / long) + 1}`, showSong);
  });
  return clip;
}
/** Opens a part that is in the song where it was made. */
export function openPart(id: string, page: View['page'] = ''): void { const p = assetOfClip(song(), id)?.part, st = studio(); if (!p) return; opened.id = id; st.hushSound(); st.set({ tab: 'tracks', panel: '', mixer: false, regionId: id, page: page || (p.ins.kind === 'drums' ? 'drums' : 'roll') }); }
/** Which clip a page should open, once. */
export const opened: { id: string } = { id: '' };

// ---- Sound library ----
/** A sound somebody brought along, kept on this phone for every song. */
export interface Brought { id: string; name: string; file: string; frames: number; channels: number; bpm?: number; group?: string }
export const broughtOf = (): Brought[] => studio().view.settings.brought ?? [];
const keepBrought = (list: Brought[]): Promise<void> => studio().changeSettings({ brought: list });
export const bringSounds = (): Promise<boolean> => studio().run('', async () => {
  const st = studio(), picked = await DocumentPicker.getDocumentAsync({ type: ['audio/*', 'video/*'], copyToCacheDirectory: false, multiple: true });
  if (picked.canceled) return;
  const made: Brought[] = []; let bad = 0;
  for (const [i, f] of picked.assets.entries()) {
    st.set({ busy: picked.assets.length > 1 ? `Bringing ${i + 1} of ${picked.assets.length}` : 'Bringing it in' });
    const id = newId('b'), file = `${id}.wav`, uri = S.libraryFile(file);
    try { const r = await engine.importAudio(f.uri, uri), t = r.frames > 48000 * 2 ? await engine.tempo(uri).catch(() => null) : null; made.push({ id, name: f.name.replace(/\.[^.]+$/, '').slice(0, 60), file, frames: r.frames, channels: r.channels, ...(t && t.bpm > 0 && t.clarity > 0.3 ? { bpm: Math.round(t.bpm * 10) / 10 } : {}) }); } catch { bad++; }
  }
  await keepBrought([...made, ...broughtOf()]);
  st.say(bad ? `${made.length} brought in, ${bad} could not be read` : made.length === 1 ? `${made[0].name} is in your library` : `${made.length} sounds are in your library`);
});
export const renameBrought = (id: string, name: string): Promise<void> => keepBrought(broughtOf().map((x) => (x.id === id ? { ...x, name: name.trim().slice(0, 60) || x.name } : x)));
export async function dropBrought(id: string): Promise<void> { const x = broughtOf().find((y) => y.id === id); studio().hushSound(); await keepBrought(broughtOf().filter((y) => y.id !== id)); if (x) S.forgetLibrary(x.file); }
export const hearBrought = (x: Brought): Promise<void> => hear(x.id, async () => ({ uri: S.libraryFile(x.file), frames: x.frames }));
export const hearDrum = (id: string): Promise<void> => hear(`drum/${id}`, (uri) => engine.renderNotes(uri, patchText({ kind: 'drums', preset: '', name: '', knobs: { kit: 1, touch: 0 }, zones: [padZone(0, id)] }, uriOfId), '', `0,100,${PAD0},1;`, 24000));
/** A sound of the library becomes one of this song: its file is copied, so the song stays whole without the library. */
async function intoSong(x: Brought): Promise<Asset> {
  const old = song().assets.find((a) => a.name === x.name && a.frames === x.frames && a.kind === 'import' && !a.part);
  if (old) return old;
  const f = S.newAudioFile(song()); await S.copyFile(S.libraryFile(x.file), f.uri);
  return { id: f.id, file: f.file, kind: 'import', name: x.name, channels: x.channels, frames: x.frames, sampleRate: 48000, ...(x.bpm ? { bpm: x.bpm } : {}) };
}
export const putBrought = (x: Brought): Promise<string> => putMade({ name: x.name, busy: '', what: `Added ${x.name}` }, () => intoSong(x));
export const putDrum = (id: string): Promise<string> => putMade({ name: drumName(id), busy: '', what: `Added ${drumName(id)}` }, async (f) => { const r = await engine.renderNotes(f.uri, patchText({ kind: 'drums', preset: '', name: '', knobs: { kit: 1, touch: 0 }, zones: [padZone(0, id)] }, uriOfId), '', `0,100,${PAD0},1;`, 24000); return { id: f.id, file: f.file, kind: 'import', name: drumName(id), channels: 2, frames: r.frames, sampleRate: 48000 }; });
/** What somebody took out of the library for a pad or for the sampler. */
export interface Picked { name: string; drum?: string; asset?: string }
export const picking: { title: string; take: ((x: Picked) => void) | null } = { title: '', take: null };
export function pickSound(title: string, take: (x: Picked) => void): void { picking.title = title; picking.take = take; studio().set({ tab: 'tracks', page: 'library', inner: 'pick' }); } // a place of its own, so Back leads to the page that asks
export async function pickBrought(x: Brought): Promise<void> {
  const st = studio(), take = picking.take; if (!take) return;
  await st.run('', async () => { const a = await intoSong(x); if (!song().assets.some((y) => y.id === a.id)) st.edit({ ...song(), assets: [...song().assets, a] }, '', { sound: false, undo: false }); picking.take = null; st.hushSound();
    // It is put where it belongs first. The page that asked reads it when it comes back.
    take({ name: x.name, asset: a.id }); st.back(); });
}
/** The chosen clip as a sound of an instrument: its file as it is, and where in it the clip begins and ends. */
export function soundOfClip(id: string): { asset: Asset; start: number; end: number; name: string } | null { const f = E.findRegion(song(), id), c = f?.region.clips.find((x) => x.type === 'audio'), a = assetOfClip(song(), id); return f && a && c?.type === 'audio' ? { asset: a, start: c.sourceStartFrame / a.frames, end: Math.min(1, (c.sourceStartFrame + c.lengthFrames) / a.frames), name: f.track.name } : null; }
