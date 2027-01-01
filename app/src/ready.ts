// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

// Ready settings for the tools that are not effects: moves for Automation,
// colours for Mastering, fades, phrases for Play on Keys, and how tight Vocal
// Align works. Plain data and pure functions. Those of the effects stand in
// readyfx.ts, those of Time FX in timefx.ts.

import type { Shares } from './align.ts';
import { framesPerBar, framesPerBeat, linesIn, regions, songLength } from './edit.ts';
import { addEffect, MOST_UNITS, paramsFor, UNITS, unitById, type UnitId } from './effects.ts';
import type { AutomationPoint, Curve, Effect, FadeShape, Project, SongPart, Track } from './format.ts';
import { asKind, chordsOf, closeChords, type KeysPlan, type Kind, type Pattern } from './keys.ts';
import { holderOf, pointsOf, setPoints, targetOf, WHOLE } from './lanes.ts';
import { partEnd, partsOf } from './sections.ts';
import { changeTune } from './tune.ts';

/** One of the user's own. What is in `data` only its tool knows. */
export interface Own { id: string; name: string; data: unknown }

// ---- Where somebody sings ----

export interface Span { from: number; to: number }
/** The lines of a voice and the words in them, in frames of the song. */
export interface Voice { lines: { from: number; to: number; words: Span[] }[] }
const WORD = 2880; // 60 ms of quiet part two words
/** Cuts a line where the voice lets go for a moment. `shape`: how loud, one for every `step` frames. */
export function wordsIn(shape: number[], step: number, from: number, to: number): Span[] {
  const a = Math.floor(from / step), b = Math.min(shape.length, Math.ceil(to / step)), top = Math.max(1, ...shape.slice(a, b)), rest = Math.max(1, Math.round(WORD / step)), out: Span[] = [];
  let begin = -1, last = -1;
  const close = () => { if (begin >= 0 && (last + 1 - begin) * step >= 3840) out.push({ from: begin * step, to: (last + 1) * step }); begin = -1; };
  for (let i = a; i < b; i++) { if (shape[i] >= top * 0.22) { if (begin < 0) begin = i; last = i; } else if (begin >= 0 && i - last >= rest) close(); }
  close();
  return out.length ? out : [{ from, to }];
}
/** Everything that is sung on a track, from the shapes of its sounds. */
export function voiceOf(p: Project, t: Track, shapes: Map<string, number[]>, step: number): Voice {
  const lines = regions(p, t).flatMap((r) => r.clips.flatMap((c) => {
    const shape = shapes.get(c.asset), by = c.startFrame - c.sourceStartFrame, a = c.sourceStartFrame, b = a + c.lengthFrames;
    return !shape ? [] : linesIn(shape, step).filter((l) => l.to > a && l.from < b).map((l) => { const from = Math.max(a, l.from), to = Math.min(b, l.to); return { from: from + by, to: to + by, words: wordsIn(shape, step, from, to).map((w) => ({ from: w.from + by, to: w.to + by })) }; });
  }));
  return { lines: lines.sort((x, y) => x.from - y.from) };
}
/** The last word of a line. A long held one is taken from its last second and a half on. */
export const lastWord = (l: Voice['lines'][number]): Span => { const w = l.words[l.words.length - 1] ?? l; return { from: Math.max(w.from, w.to - 72000), to: w.to }; };

// ---- Moves for Automation ----

export interface MoveAt { p: Project; t: Track; at: number; voice: Voice }
export interface Move { id: string; name: string; note: string; group: string; words: string; data?: OwnMove; make: (x: MoveAt) => Project | string }
export const MOVE_GROUPS = ['Echo', 'Reverb', 'Filter', 'Volume', 'Left and right', 'Tuning'] as const;

const PARTS = 'Give your song parts first: Verse, Chorus', SUNG = 'Nothing is sung on this track yet', EMPTY = 'Record or import something first';
export const isHook = (x: SongPart): boolean => /chorus|hook|drop/i.test(x.name) && !/pre/i.test(x.name);
const isVerse = (x: SongPart) => /verse/i.test(x.name);
const point = (frame: number, value: number, curve: Curve = 'linear', amount?: number): AutomationPoint => ({ frame: Math.max(0, Math.round(frame)), value, curve, ...(amount === undefined ? {} : { amount }) });
/** In order, and only one at a place: the last that was put there. */
const inOrder = (list: AutomationPoint[]): AutomationPoint[] => { const all = new Map<number, AutomationPoint>(); for (const q of list) all.set(q.frame, q); return [...all.values()].sort((a, b) => a.frame - b.frame); };
/** `low` everywhere, and `high` in the spans. `soft`: how long it takes to get there, in frames. */
function spans(list: Span[], low: number, high: number | ((i: number) => number), soft = 0): AutomationPoint[] {
  const all = [...list].sort((a, b) => a.from - b.from), out: AutomationPoint[] = [point(0, low, soft ? 'linear' : 'hold')];
  all.forEach((x, i) => {
    const v = typeof high === 'number' ? high : high(i), before = i ? all[i - 1].to + soft : 0, next = all[i + 1]?.from ?? Infinity;
    if (!soft) { out.push(point(x.from, v, 'hold')); if (x.to < next) out.push(point(x.to, low, 'hold')); return; }
    if (x.from > 0) out.push(point(Math.max(before, x.from - soft), low)); out.push(point(x.from, v), point(x.to, v)); if (x.to + soft <= next) out.push(point(x.to + soft, low));
  });
  return inOrder(out);
}
/** Puts a few points into a line and leaves the rest of it as it was. `rest`: what the knob has where there is no line. */
function into(old: AutomationPoint[], piece: AutomationPoint[], rest: number): AutomationPoint[] {
  const from = piece[0].frame, to = piece[piece.length - 1].frame, was = (f: number) => { const q = [...old].reverse().find((x) => x.frame <= f); return q?.value ?? old[0]?.value ?? rest; };
  return inOrder([...old.filter((q) => q.frame < from), ...(from > 0 && !old.some((q) => q.frame < from) ? [point(0, was(0), 'hold')] : []), ...(from > 1 ? [point(from - 1, was(from - 1), 'hold')] : []), ...piece, ...old.filter((q) => q.frame > to)]);
}
/** An effect of this track, added when it is not there yet. */
function need(p: Project, t: Track, ids: UnitId[], setting: string): { p: Project; e: Effect } | string {
  const types = ids.map((id) => unitById(id)!.type), e = t.effects.find((x) => types.includes(x.type));
  // What rests or is off has to be heard for this.
  if (e) { const next = { ...p, tracks: p.tracks.map((x) => { if (x.id !== t.id) return x; const { effectsOff: _o, ...y } = x; return { ...y, effects: x.effects.map((q) => (q.id === e.id ? { ...q, enabled: true } : q)) }; }) }; return { p: next, e: { ...e, enabled: true } }; }
  const u = unitById(ids[0])!, r = addEffect(p, t.id, u);
  if (!r) return `${MOST_UNITS} effects are the most for one track`;
  const params = paramsFor(u.settings.find((x) => x.name === setting)!, p.tempoMap[0].bpm), next = { ...r.project, tracks: r.project.tracks.map((x) => (x.id === t.id ? { ...x, effects: x.effects.map((q) => (q.id === r.id ? { ...q, params: { ...q.params, ...params } } : q)) } : x)) };
  return { p: next, e: next.tracks.find((x) => x.id === t.id)!.effects.find((q) => q.id === r.id)! };
}
const ECHOES: UnitId[] = ['echo', 'pingpong', 'tape', 'taps', 'drift', 'twin', 'slap'];
/** An echo that only hears these words. What is inside rings out behind them. */
function thrown(x: MoveAt, words: Span[], setting = 'Throw'): Project | string {
  if (!words.length) return SUNG;
  const r = need(x.p, x.t, ECHOES, setting);
  return typeof r === 'string' ? r : setPoints(r.p, x.t.id, `effects/${r.e.id}/send`, spans(words.map((w) => ({ from: w.from - 480, to: w.to + 480 })), 0, 1));
}
const inside = (x: MoveAt, part: Span) => x.voice.lines.filter((l) => l.from < part.to - 2400 && l.to > part.from + 2400 && (l.from + l.to) / 2 >= part.from && (l.from + l.to) / 2 < part.to);
const spanOf = (q: SongPart): Span => ({ from: q.startFrame, to: partEnd(q) });
/** The last line of every part of a kind, or of every eight bars where there are no parts. */
function lastLines(x: MoveAt, which: (q: SongPart) => boolean): Voice['lines'] {
  const parts = partsOf(x.p), chosen = parts.filter(which), eight = framesPerBar(x.p) * 8, end = songLength(x.p), blocks = (chosen.length ? chosen : parts).map(spanOf);
  return (blocks.length ? blocks : Array.from({ length: Math.ceil(end / eight) }, (_, i) => ({ from: i * eight, to: (i + 1) * eight }))).flatMap((b) => inside(x, b).slice(-1));
}
/** One knob that has one value in the parts of a kind and another everywhere else. */
function byPart(x: MoveAt, which: (q: SongPart) => boolean, target: string, low: number, high: number, p = x.p): Project | string {
  const list = partsOf(x.p).filter(which).map(spanOf);
  return list.length ? setPoints(p, x.t.id, target, spans(list, low, high, 2400)) : PARTS;
}
const room = (x: MoveAt) => need(x.p, x.t, ['space'], 'Vocal plate');
const filter = (x: MoveAt, piece: AutomationPoint[], whole = false): Project | string => {
  const r = need(x.p, x.t, ['muffle'], 'Open');
  if (typeof r === 'string') return r;
  const target = `effects/${r.e.id}/sweep`, old = pointsOf(x.t, target);
  return setPoints(r.p, x.t.id, target, whole || !old.length ? inOrder([...(piece[0].frame > 0 ? [point(0, whole ? piece[0].value : 0, 'hold')] : []), ...piece]) : into(old, piece, 0));
};
/** The line that is sung where the line of the song stands, or the next one. */
const lineAt = (x: MoveAt) => x.voice.lines.find((l) => l.to > x.at);
const wordAt = (x: MoveAt) => x.voice.lines.flatMap((l) => l.words).find((w) => w.to > x.at);
/** Where the sound of a track begins and where the song ends. */
const first = (x: MoveAt) => (x.t.id === WHOLE ? Math.min(...x.p.tracks.flatMap((t) => regions(x.p, t).slice(0, 1).map((r) => r.start)), songLength(x.p) ? Infinity : -1) : regions(x.p, x.t)[0]?.start ?? -1);
/** Bars are counted from where the line is, on the nearest bar. */
const barAt = (x: MoveAt) => { const bar = framesPerBar(x.p); return Math.round(x.at / bar) * bar; };
const tuned = (x: MoveAt): { p: Project; t: Track } => { const p = x.t.tune?.on ? x.p : changeTune(x.p, x.t.id, { on: true }); return { p, t: p.tracks.find((t) => t.id === x.t.id)! }; };

const move = (group: (typeof MOVE_GROUPS)[number], name: string, note: string, words: string, make: Move['make']): Move => ({ id: name, name, note, group, words, make });
export const MOVES: Move[] = [
  move('Echo', 'Last word of every line', 'The echo only hears the end', 'throw delay repeat', (x) => thrown(x, x.voice.lines.map(lastWord))),
  move('Echo', 'Last word of every other line', 'One line with, one without', 'throw delay repeat second', (x) => thrown(x, x.voice.lines.filter((_, i) => i % 2 === 1).map(lastWord))),
  move('Echo', 'Last word of the verse', 'Leads into what comes next', 'throw delay part end', (x) => thrown(x, lastLines(x, isVerse).map(lastWord))),
  move('Echo', 'This word only', 'The word at the line', 'throw delay one single', (x) => { const w = wordAt(x); return w ? thrown(x, [w]) : SUNG; }),
  move('Echo', 'The whole line here', 'The line of words where you are', 'throw delay one phrase', (x) => { const l = lineAt(x); return l ? thrown(x, [l]) : SUNG; }),
  move('Echo', 'Only in the chorus', 'Dry verse, echo in the hook', 'throw delay part hook', (x) => { const r = need(x.p, x.t, ECHOES, 'Waits for the voice'); return typeof r === 'string' ? r : byPart(x, isHook, `effects/${r.e.id}/send`, 0, 1, r.p); }),
  move('Echo', 'Goes on at the end', 'The last word of the song stays', 'throw delay long trail outro', (x) => thrown(x, x.voice.lines.slice(-1).map(lastWord), 'Long trail')),

  move('Reverb', 'Bigger in the chorus', 'Twice the room in the hook', 'hall space part hook', (x) => { const r = room(x); return typeof r === 'string' ? r : byPart(x, isHook, `effects/${r.e.id}/mix`, r.e.params.mix, Math.min(0.7, r.e.params.mix * 2), r.p); }),
  move('Reverb', 'Dry verse, wide hook', 'Close, then far', 'hall space part', (x) => { const r = room(x); return typeof r === 'string' ? r : byPart(x, isHook, `effects/${r.e.id}/mix`, 0.04, 0.32, r.p); }),
  move('Reverb', 'Wash at the end', 'The last two bars swim away', 'hall space outro drown', (x) => { const r = room(x), end = songLength(x.p), from = Math.max(0, end - 2 * framesPerBar(x.p)); return typeof r === 'string' ? r : !end ? EMPTY : setPoints(r.p, x.t.id, `effects/${r.e.id}/mix`, inOrder([point(0, r.e.params.mix, 'hold'), point(from, r.e.params.mix, 'bend', 0.4), point(end, 0.85)])); }),
  move('Reverb', 'Last words in a hall', 'The end of every line opens up', 'hall space throw', (x) => { const r = room(x); return typeof r === 'string' ? r : !x.voice.lines.length ? SUNG : setPoints(r.p, x.t.id, `effects/${r.e.id}/mix`, spans(x.voice.lines.map(lastWord), r.e.params.mix, 0.6, 1440)); }),

  move('Filter', 'Muffled intro that opens', 'From the next room to right here', 'low pass sweep build', (x) => { const from = first(x); if (from < 0) return EMPTY; const intro = partsOf(x.p).find((q) => /intro/i.test(q.name)), to = intro && partEnd(intro) > from ? partEnd(intro) : from + 8 * framesPerBar(x.p); return filter(x, [point(from, -0.8, 'bend', 0.35), point(to, 0)], true); }),
  move('Filter', 'Under water before the drop', 'Two bars down, then all of it', 'low pass sweep build chorus hook', (x) => { const hooks = partsOf(x.p).filter(isHook), two = 2 * framesPerBar(x.p); return hooks.length ? filter(x, inOrder([point(0, 0, 'hold'), ...hooks.flatMap((q) => (q.startFrame >= two ? [point(q.startFrame - two, 0, 'bend', -0.4), point(q.startFrame - 1, -0.85, 'hold'), point(q.startFrame, 0, 'hold')] : []))]), true) : PARTS; }),
  move('Filter', 'Phone voice for one line', 'The line of words where you are', 'telephone thin speaker', (x) => { const l = lineAt(x); return l ? filter(x, [point(l.from, 0.65, 'hold'), point(l.to, 0, 'hold')]) : SUNG; }),
  move('Filter', 'Opens over four bars', 'From the line on', 'low pass sweep build rise', (x) => { const at = barAt(x); return filter(x, [point(at, -0.8, 'bend', 0.35), point(at + 4 * framesPerBar(x.p), 0, 'hold')]); }),
  move('Filter', 'Closes over two bars', 'From the line on, then open again', 'low pass sweep down', (x) => { const at = barAt(x), two = 2 * framesPerBar(x.p); return filter(x, [point(at, 0, 'bend', -0.35), point(at + two - 1, -0.85, 'hold'), point(at + two, 0, 'hold')]); }),

  move('Volume', 'Fade in', 'Two bars, from where it begins', 'gain loud start intro', (x) => { const from = first(x), two = 2 * framesPerBar(x.p); return from < 0 ? EMPTY : setPoints(x.p, x.t.id, 'gainDb', into(pointsOf(x.t, 'gainDb'), [point(from, -60), point(from + two, x.t.gainDb, 'hold')], x.t.gainDb)); }),
  move('Volume', 'Fade out', 'The last four bars', 'gain quiet end outro', (x) => { const end = songLength(x.p); return !end ? EMPTY : setPoints(x.p, x.t.id, 'gainDb', into(pointsOf(x.t, 'gainDb'), [point(Math.max(0, end - 4 * framesPerBar(x.p)), x.t.gainDb), point(end, -60)], x.t.gainDb)); }),
  move('Volume', 'Out for one bar', 'The bar at the line goes silent', 'gain mute drop beat stop gap', (x) => { const at = Math.floor(x.at / framesPerBar(x.p) + 1e-6) * framesPerBar(x.p); return setPoints(x.p, x.t.id, 'gainDb', into(pointsOf(x.t, 'gainDb'), [point(at, -60, 'hold'), point(at + framesPerBar(x.p), x.t.gainDb, 'hold')], x.t.gainDb)); }),
  move('Volume', 'Chorus a little louder', 'One and a half dB more', 'gain part hook', (x) => byPart(x, isHook, 'gainDb', x.t.gainDb, Math.min(12, x.t.gainDb + 1.5))),
  move('Volume', 'Verse a little softer', 'One and a half dB less', 'gain part', (x) => byPart(x, isVerse, 'gainDb', x.t.gainDb, Math.max(-60, x.t.gainDb - 1.5))),
  move('Volume', 'Swells into the chorus', 'Two bars up to every hook', 'gain rise build', (x) => { const hooks = partsOf(x.p).filter(isHook), two = 2 * framesPerBar(x.p), low = Math.max(-60, x.t.gainDb - 9); return hooks.length ? setPoints(x.p, x.t.id, 'gainDb', inOrder([point(0, x.t.gainDb, 'hold'), ...hooks.flatMap((q) => (q.startFrame >= two ? [point(q.startFrame - two, low, 'smooth'), point(q.startFrame, x.t.gainDb, 'hold')] : []))])) : PARTS; }),

  move('Left and right', 'Slow drift', 'To and fro over eight bars', 'pan auto move', (x) => { const end = songLength(x.p), eight = 8 * framesPerBar(x.p), n = Math.max(1, Math.round(end / eight)); return !end ? EMPTY : setPoints(x.p, x.t.id, 'pan', Array.from({ length: n * 2 + 1 }, (_, i) => point((i * eight) / 2, i % 2 ? 0.5 : -0.5, 'smooth'))); }),
  move('Left and right', 'Side to side on the beat', 'One beat left, one beat right', 'pan auto jump', (x) => { const end = songLength(x.p), beat = framesPerBeat(x.p); return !end ? EMPTY : setPoints(x.p, x.t.id, 'pan', Array.from({ length: Math.min(4000, Math.ceil(end / beat)) }, (_, i) => point(i * beat, i % 2 ? 0.7 : -0.7, 'hold'))); }),
  move('Left and right', 'Ad-libs switch sides', 'Every line comes from the other side', 'pan auto adlib answer', (x) => (x.voice.lines.length ? setPoints(x.p, x.t.id, 'pan', inOrder([point(0, -0.6, 'hold'), ...x.voice.lines.map((l, i) => point(Math.max(0, l.from - 2400), i % 2 ? 0.6 : -0.6, 'hold'))])) : SUNG)),
  move('Left and right', 'From left to right', 'Four bars from the line on', 'pan auto sweep pass', (x) => { const at = barAt(x); return setPoints(x.p, x.t.id, 'pan', into(pointsOf(x.t, 'pan'), [point(at, -1), point(at + 4 * framesPerBar(x.p), 1, 'linear'), point(at + 4 * framesPerBar(x.p) + 4800, x.t.pan, 'hold')], x.t.pan)); }),

  move('Tuning', 'Hard tune in the hook only', 'Natural everywhere else', 'autotune pitch part chorus', (x) => { const r = tuned(x); return byPart(x, isHook, 'tune/level', Math.min(0.35, r.t.tune!.level), 1, r.p); }),
  move('Tuning', 'Natural verse', 'Hardly touched in the verse', 'autotune pitch part', (x) => { const r = tuned(x); return byPart(x, isVerse, 'tune/level', Math.max(0.5, r.t.tune!.level), 0.2, r.p); }),
  move('Tuning', 'Hard on the last words', 'The end of every line snaps', 'autotune pitch throw', (x) => { const r = tuned(x); return x.voice.lines.length ? setPoints(r.p, x.t.id, 'tune/level', spans(x.voice.lines.map(lastWord), Math.min(0.4, r.t.tune!.level), 1)) : SUNG; }),
];
/** One of the user's own: the lines of a track, kept by what they move and not by the names of this song. */
export interface OwnMove { lanes: { unit?: string; key: string; points: AutomationPoint[]; params?: Record<string, number> }[]; bpm: number }
export function keepMoves(p: Project, t: Track): OwnMove | null {
  const lanes = t.automation.filter((l) => l.points.length && !l.target.startsWith('sends/')).flatMap((l) => { const [what, id, key] = l.target.split('/'), e = what === 'effects' ? t.effects.find((q) => q.id === id) : undefined; return what === 'effects' ? (e ? [{ unit: e.type, key, points: l.points, params: e.params }] : []) : [{ key: l.target, points: l.points }]; });
  return lanes.length ? { lanes, bpm: p.tempoMap[0].bpm } : null;
}
/** Lays them on a track, in the tempo of this song. An effect that is missing comes with them. */
export function putMoves(p: Project, trackId: string, x: OwnMove): Project | string {
  let next = p;
  const by = x.bpm / p.tempoMap[0].bpm;
  for (const l of x.lanes) {
    const t = holderOf(next, trackId)!;
    let target = l.key;
    if (l.unit) {
      if (trackId === WHOLE) continue; // its effects are the mastering
      const u = UNITS.find((q) => q.type === l.unit);
      let id = t.effects.find((q) => q.type === l.unit)?.id ?? '';
      if (!id) { const r = u && addEffect(next, trackId, u); if (!r) return `${MOST_UNITS} effects are the most for one track`; id = r.id; next = { ...r.project, tracks: r.project.tracks.map((q) => (q.id === trackId ? { ...q, effects: q.effects.map((e) => (e.id === id ? { ...e, params: { ...e.params, ...l.params } } : e)) } : q)) }; }
      target = `effects/${id}/${l.key}`;
    } else if (target.startsWith('tune/') && !t.tune?.on) next = changeTune(next, trackId, { on: true });
    if (targetOf(next, next.tracks.find((q) => q.id === trackId), target)) next = setPoints(next, trackId, target, inOrder(l.points.map((q) => ({ ...q, frame: Math.round(q.frame * by) }))));
  }
  return next;
}

// ---- Mastering ----

export interface ReadyMaster { id: string; name: string; note: string; group: string; color: string; amount: number }
export const MASTERS: ReadyMaster[] = ([
  ['Release', 'Streaming', 'For Spotify, Apple Music and YouTube', 'clean', 0.35], ['Release', 'Streaming, warm', 'Fuller, and not louder', 'warm', 0.35], ['Release', 'Loud and clear', 'For radio and short videos', 'bright', 0.6], ['Release', 'Club', 'Hits hard on big speakers', 'punch', 0.75], ['Release', 'As loud as it gets', 'Nothing moves any more', 'punch', 1],
  ['Kind of song', 'Afrobeats', 'Drums in front, clear words', 'punch', 0.55], ['Kind of song', 'Amapiano', 'Deep log drum, air above', 'warm', 0.6], ['Kind of song', 'Trap and drill', 'A heavy 808', 'punch', 0.7], ['Kind of song', 'R&B', 'Round and smooth', 'warm', 0.45], ['Kind of song', 'Pop', 'Bright and close', 'bright', 0.55], ['Kind of song', 'Gospel', 'Room to get louder', 'clean', 0.3], ['Kind of song', 'Acoustic', 'Almost as you mixed it', 'clean', 0.15], ['Kind of song', 'Podcast', 'Even and easy to follow', 'clean', 0.25],
  ['Just listening', 'Demo for a friend', 'Loud enough for a phone', 'bright', 0.45], ['Just listening', 'For the mixing engineer', 'Soft, with room left', 'clean', 0],
] as const).map(([group, name, note, color, amount]) => ({ id: name, name, note, group, color, amount }));

// ---- Fades ----

export interface ReadyFade { id: string; name: string; note: string; group: string; /** In beats, or in seconds when it says so. Left out: this end stays as it is. */ into?: number; out?: number; seconds?: boolean; inShape?: FadeShape; outShape?: FadeShape }
export const FADES: ReadyFade[] = [
  { id: 'No click', name: 'No click', note: 'A hair on both ends', group: 'Both ends', into: 0.005, out: 0.01, seconds: true }, { id: 'Breath', name: 'Breath', note: 'Short and soft, for words', group: 'Both ends', into: 0.03, out: 0.08, seconds: true, inShape: 'soft', outShape: 'smooth' }, { id: 'One beat each', name: 'One beat each', note: 'In time with the song', group: 'Both ends', into: 1, out: 1, inShape: 'smooth', outShape: 'smooth' }, { id: 'No fades', name: 'No fades', note: 'Hard at both ends', group: 'Both ends', into: 0, out: 0 },
  { id: 'In over a beat', name: 'In over a beat', note: '', group: 'Beginning', into: 1, inShape: 'soft' }, { id: 'In over a bar', name: 'In over a bar', note: '', group: 'Beginning', into: 4, inShape: 'smooth' }, { id: 'Slow rise', name: 'Slow rise', note: 'Two bars, quiet for long', group: 'Beginning', into: 8, inShape: 'slow' },
  { id: 'Out over a beat', name: 'Out over a beat', note: '', group: 'End', out: 1, outShape: 'soft' }, { id: 'Out over a bar', name: 'Out over a bar', note: '', group: 'End', out: 4, outShape: 'smooth' }, { id: 'Long goodbye', name: 'Long goodbye', note: 'Four bars, like a record', group: 'End', out: 16, outShape: 'slow' }, { id: 'Cut the tail', name: 'Cut the tail', note: 'Gone in a tenth of a second', group: 'End', out: 0.1, seconds: true, outShape: 'slow' },
  { id: 'Cross over', name: 'Cross over', note: 'For two clips that overlap', group: 'Both ends', into: 0.5, out: 0.5, inShape: 'soft', outShape: 'soft' },
];
/** How long its two fades are on a clip of `long` frames, never more than there is. */
export function fadeFrames(x: ReadyFade, long: number, bpm: number, now: { into: number; out: number }): { into: number; out: number } {
  const one = x.seconds ? 48000 : (48000 * 60) / bpm, a = x.into === undefined ? now.into : Math.round(x.into * one), b = x.out === undefined ? now.out : Math.round(x.out * one), k = Math.min(1, long / Math.max(1, a + b));
  return { into: Math.floor(a * k), out: Math.floor(b * k) };
}

// ---- Vocal Align ----

export const ALIGNS: { id: string; name: string; note: string; group: string; shares: Shares }[] = ([
  ['Doubles', 'Tight double', 'Word on word, same notes', [1, 1, 0.5]], ['Doubles', 'Natural double', 'Close, and still two people', [0.8, 0.5, 0.2]], ['Doubles', 'Only the timing', 'Leaves the notes alone', [1, 0, 0]], ['Harmonies', 'Harmony', 'Same words, its own notes', [0.95, 0, 0.3]], ['Harmonies', 'Choir', 'Together, a little loose', [0.7, 0, 0]],
  ['Rap', 'Rap ad-libs', 'Lands with the lead', [0.9, 0, 0.3]], ['Rap', 'Gang', 'Loud together, rough edges', [0.6, 0, 0.6]],
] as const).map(([group, name, note, [timing, pitch, loudness]]) => ({ id: name, name, note, group, shares: { timing, pitch, loudness } }));

// ---- Play on Keys ----

export interface ReadyKeys { id: string; name: string; note: string; group: string; /** Chords by their place in the key, 1 to 7. */ chords: number[]; pattern: Pattern; step: number; length: number; times: number; swing?: number; /** Chords with their kinds, see spelled. */ spelled?: string; /** One of the user's own. */ plan?: KeysPlan }
export const PHRASES: ReadyKeys[] = ([
  ['Chords', 'Slow chords', 'One chord for a bar', [1, 5, 6, 4], 'chord', 0, 3, 1], ['Chords', 'Afro stabs', 'Short chords off and on', [1, 4, 6, 5], 'chord', 3, 0, 2], ['Chords', 'Amapiano keys', 'Two chords, round and round', [6, 4], 'chord', 2, 1, 4], ['Chords', 'Gospel walk', 'Climbs to the top', [1, 2, 3, 4], 'chord', 1, 2, 1], ['Chords', 'Ballad', 'Six, four, one, five', [6, 4, 1, 5], 'chord', 1, 3, 2],
  ['Runs', 'Trap bells', 'Up in small steps', [6, 4], 'up', 3, 0, 4], ['Runs', 'Flute run', 'Random sixteenths', [6, 6, 4, 5], 'random', 5, 0, 1], ['Runs', 'Waterfall', 'Down in triplets', [1, 5, 6, 4], 'down', 4, 1, 1], ['Runs', 'Music box', 'Up and down', [1, 3, 6, 4], 'round', 3, 3, 1], ['Runs', 'Highlife guitar', 'Up and down, quick', [1, 4, 5, 1], 'round', 5, 1, 1],
  ['Bass', 'Long 808', 'One note for a bar', [6, 4, 1, 5], 'up', 0, 2, 1], ['Bass', 'Log drum', 'Eighths that jump', [6, 4], 'random', 3, 1, 4],
] as const).map(([group, name, note, chords, pattern, step, length, times]) => ({ id: name, name, note, group, chords: [...chords], pattern, step, length, times }));
/** Chords by mood. The places count in the major key with the same notes, so they fit a minor song as well: 6 is then its own first chord. */
type Mood = [group: string, name: string, note: string, chords: string, pattern: Pattern, step: number, length: number, times: number, swing?: number];
export const MOODS: ReadyKeys[] = ([
  ['Afrobeats', 'Sunset drive', 'Warm and easy', '4maj7 5 3m7 6m7', 'threes', 3, 0, 2], ['Afrobeats', 'Lagos night', 'Turns around the minor', '2m7 5 1maj7 6m7', 'bassup', 3, 0, 2, 0.2], ['Afrobeats', 'Lagoon', 'Two chords, all night long', '4maj7 3m7', 'threes', 3, 1, 4], ['Afrobeats', 'Street hop', 'Minor and bouncing', '6m7 4maj7 1 5', 'offbeat', 2, 0, 2],
  ['Sad', 'Rain on glass', 'Falls and does not land', '6m 4 1 5', 'up', 3, 3, 1], ['Sad', 'Last letter', 'Goes down step by step', '1 5 6m 3m 4 1 4 5', 'chord', 0, 3, 1], ['Sad', 'Empty room', 'Two soft chords', '4maj7 6m9', 'strum', 1, 3, 2],
  ['Happy', 'First of May', 'Simple and bright', '1 4 5 4', 'strum', 2, 1, 2], ['Happy', 'Dance with me', 'The one everybody sings', '1 5 6m 4', 'bassup', 3, 0, 2], ['Happy', 'Morning', 'Light and open', '1maj7 4maj7 1maj7 5sus4', 'round', 3, 2, 1],
  ['Dark', 'Basement', 'Stays down', '6m 6m 4 3m', 'threes', 3, 0, 2], ['Dark', 'Cold street', 'Two chords that do not trust each other', '6m 2m', 'up', 5, 0, 2], ['Dark', 'After hours', 'Slow and deep', '6m9 2m7 4maj7 3m7', 'chord', 0, 3, 1],
  ['Gospel', 'Sunday morning', 'Sevenths that lift', '1maj7 6m7 2m9 5sus4', 'strum', 1, 2, 2], ['Gospel', 'Walk up', 'Climbs to the top', '4maj7 3m7 2m7 1maj7', 'strum', 1, 3, 2], ['Gospel', 'Altar', 'Holds and resolves', '4maj7 5sus4 5 1', 'chord', 1, 3, 1, 0.3],
  ['Trap', 'Night ride', 'Small steps in minor', '6m 4 6m 5', 'random', 3, 0, 2], ['Trap', 'Ice', 'High bells', '6m 4', 'round', 5, 0, 4], ['Trap', 'Cathedral', 'Long and heavy', '6m 2m 4 3m', 'chord', 0, 3, 1],
] as Mood[]).map(([group, name, note, chords, pattern, step, length, times, swing]) => ({ id: name, name, note, group, chords: [], spelled: chords, pattern, step, length, times, ...(swing ? { swing } : {}) }));
/** "3m7" in this key: the third chord of the major scale with the same notes. */
function spelled(text: string, key: Project['key']): number[][] {
  const own = chordsOf(key), minorish = own[0].notes[1] - own[0].notes[0] === 3, major = minorish ? own.map((_, i) => own[(i + 2) % 7]) : own;
  return closeChords(text.split(' ').map((x) => { const at = Number(x[0]) - 1, kind = x.slice(1).replace(/^m(?!aj)/, '') as Kind; let notes = major[at].notes; if (notes[0] >= 69) notes = notes.map((n) => n - 12); return asKind(notes, kind, key); }));
}
/** A phrase in the key of the song. For the bass only the lowest note of each chord is played. */
export function phrase(x: ReadyKeys, key: Project['key'], dice: number): KeysPlan {
  const all = chordsOf(key), chords = x.spelled ? spelled(x.spelled, key) : x.chords.map((n) => { const notes = all[n - 1].notes; return x.group === 'Bass' ? (x.pattern === 'random' ? [notes[0], notes[2]] : [notes[0]]) : notes; });
  return { chords, pattern: x.pattern, step: x.step, length: x.length, times: x.times, dice, ...(x.swing ? { swing: x.swing } : {}) };
}
