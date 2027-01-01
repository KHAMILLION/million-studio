// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useEffect, useRef, useState } from 'react';
import { View, type GestureResponderEvent, type NativeTouchEvent, type ViewInstance } from 'react-native';

import { framesPerBeat } from '../edit';
import { engine } from '../engine';
import { tempoOf, type SongKey } from '../format';
import { uriOfId } from '../making';
import { helpText, noteText, patchText, type Fingers, type Ins, type Part } from '../parts';
import { studio, useStudio } from '../studio';
import { NOTES, notesOf } from '../tune';
import { Txt } from './parts';
import { useScreen } from './screen';
import { C, tint } from './theme';

// Instruments under the fingers. A touch goes straight into the engine; what is
// drawn here only follows. A keyboard over USB plays the same instrument.

/** Real keys that are plugged in, for everybody who wants to know. */
let keyboards: string[] = [];
const askers = new Set<() => void>(), lit = new Set<(note: number, velocity: number) => void>(); let wired = false;
export function useMidi(onNote?: (note: number, velocity: number) => void): string[] {
  const [, again] = useState(0), act = useRef(onNote); act.current = onNote;
  useEffect(() => {
    const draw = () => again((n) => n + 1), hear = (n: number, v: number) => act.current?.(n, v);
    askers.add(draw); lit.add(hear);
    if (!wired) { wired = true; engine.onMidiKeys((names) => { keyboards = names; askers.forEach((f) => f()); }); engine.onMidi((n, v) => lit.forEach((f) => f(n, v))); }
    engine.midiStart();
    return () => { askers.delete(draw); lit.delete(hear); };
  }, []);
  return keyboards;
}
/** Holds an instrument ready while a page is open: at once, and again whenever the song has stopped. */
export function useHands(ins: Ins | null, fingers: Fingers | undefined, key: SongKey | undefined, track: string): void {
  const v = useStudio(), p = v.project, bpm = tempoOf(p), at = track ? p.tracks.findIndex((t) => t.id === track) : -1, patch = ins ? patchText(ins, uriOfId) : '', help = helpText(fingers, key, bpm), still = v.mode === 'stopped' && !v.heard, mode = v.mode === 'recording';
  useEffect(() => {
    if (!patch || mode || v.heard) return;
    const t = setTimeout(() => void engine.holdInstrument(patch, help, at).catch((e: Error) => studio().say(e.message)), 40);
    return () => clearTimeout(t);
  }, [patch, help, at, still, mode]);
  useEffect(() => () => { engine.loopStop(); void engine.dropInstrument().then(() => { if (studio().view.mode === 'stopped' && !studio().busyNow()) void engine.stop().catch(() => {}); }); }, []);
}
/** A part goes round inside the engine while `on`, and every change is heard at once. Gives back where it is, in beats, or -1. */
export function useRound(part: Part | null, on: boolean, start = 0): number {
  const v = useStudio(), bpm = tempoOf(v.project), one = framesPerBeat(v.project), rows = part && on ? noteText({ ...part, bpm, over: 1 }) : '', long = part ? part.bars * part.beats * one : 0, [at, setAt] = useState(-1), playing = on && !!part && v.mode !== 'recording' && !v.heard;
  useEffect(() => { if (!playing) { engine.loopStop(); return; } const t = setTimeout(() => engine.loopNotes(rows, long, start), 30); return () => clearTimeout(t); }, [playing, rows, long, start]);
  // The way to the speaker was closed when the song stopped: then it has to be told again.
  useEffect(() => { if (!playing || v.mode !== 'stopped') return; const t = setTimeout(() => engine.loopNotes(rows, long, start), 260); return () => clearTimeout(t); }, [v.mode]);
  useEffect(() => { if (!playing) { setAt(-1); return; } const t = setInterval(() => { const f = engine.loopAt(); setAt(f < 0 ? -1 : Math.floor((f / one) * 16) / 16); }, 40); return () => clearInterval(t); }, [playing, one]);
  return at;
}

type Spot = { note: number; velocity: number } | null;
/** Many fingers on one surface: each presses what lies under it, and slides on to the next. */
function useTouches(spotAt: (x: number, y: number) => Spot, slide: boolean, onPress?: (note: number) => void): { down: Set<number>; hands: object; box: React.RefObject<ViewInstance | null>; light: (note: number, velocity: number) => void } {
  const box = useRef<ViewInstance>(null), origin = useRef({ x: 0, y: 0 }), fingers = useRef(new Map<string, number>()), [down, setDown] = useState<Set<number>>(new Set()), act = useRef({ spotAt, slide, onPress }); act.current = { spotAt, slide, onPress };
  const draw = () => setDown(new Set(fingers.current.values()));
  const sync = (touches: readonly NativeTouchEvent[]) => {
    const seen = new Set<string>(); let changed = false;
    for (const t of touches) {
      const id = String(t.identifier), had = fingers.current.get(id), s = act.current.spotAt(t.pageX - origin.current.x, t.pageY - origin.current.y); seen.add(id);
      if (had !== undefined && (!act.current.slide || !s || s.note === had)) continue;
      if (!s) continue;
      if (had !== undefined) { fingers.current.delete(id); if (![...fingers.current.values()].includes(had)) engine.press(had, 0); }
      engine.press(s.note, s.velocity); engine.feel(); fingers.current.set(id, s.note); act.current.onPress?.(s.note); changed = true;
    }
    for (const [id, note] of [...fingers.current]) if (!seen.has(id)) { fingers.current.delete(id); if (![...fingers.current.values()].includes(note)) engine.press(note, 0); changed = true; }
    if (changed) draw();
  };
  const on = (e: GestureResponderEvent) => sync(e.nativeEvent.touches?.length ? e.nativeEvent.touches : []), off = () => sync([]);
  useEffect(() => () => { if (fingers.current.size) engine.liftAll(); fingers.current.clear(); }, []);
  const where = () => box.current?.measureInWindow((x, y) => { origin.current = { x, y }; });
  // The first finger comes before anything was measured again, so the place is looked up with every layout.
  const begin = (e: GestureResponderEvent) => { const t = e.nativeEvent; if (t.locationX !== undefined) origin.current = { x: t.pageX - t.locationX, y: t.pageY - t.locationY }; on(e); };
  const light = (note: number, velocity: number) => { if (velocity > 0) fingers.current.set(`m${note}`, note); else fingers.current.delete(`m${note}`); draw(); };
  return { down, box, light, hands: { onLayout: () => setTimeout(where, 0), onStartShouldSetResponder: () => true, onMoveShouldSetResponder: () => true, onResponderTerminationRequest: () => false, onResponderGrant: begin, onResponderStart: on, onResponderMove: on, onResponderEnd: on, onResponderRelease: off, onResponderTerminate: off } };
}
const BLACK = [1, 3, 6, 8, 10], isBlack = (n: number) => BLACK.includes(((n % 12) + 12) % 12);
/** Piano keys over the whole width. Lower on a key is louder. Notes of the key of the song have a dot. */
export function Piano({ low, whites, color, height, songKey, onPress }: { low: number; whites: number; color: string; height: number; songKey?: SongKey; onPress?: (note: number) => void }) {
  const { width, pad } = useScreen(), [room, setRoom] = useState(width - 20 - 2 * (pad ?? 0)), w = room / whites, list: number[] = []; for (let n = low; list.filter((x) => !isBlack(x)).length < whites; n++) list.push(n);
  const white = list.filter((n) => !isBlack(n)), black = list.filter(isBlack), x = (n: number) => white.filter((q) => q < n).length * w, bw = w * 0.62, bh = height * 0.6, own = songKey ? new Set(notesOf(songKey)) : null;
  const spot = (a: number, b: number): Spot => { if (b < -30 || b > height + 24 || a < -4 || a > room + 4) return null; const y = Math.max(0, Math.min(height, b)); if (y < bh) for (const n of black) if (Math.abs(a - x(n)) < bw / 2 + 1) return { note: n, velocity: 0.45 + 0.55 * (y / bh) }; const n = white[Math.max(0, Math.min(whites - 1, Math.floor(a / w)))]; return { note: n, velocity: 0.45 + 0.55 * (y / height) }; };
  const t = useTouches(spot, true, onPress); useMidi(t.light);
  return <View ref={t.box} collapsable={false} accessible accessibilityLabel={`Keys from ${NOTES[low % 12]}${Math.floor(low / 12) - 1}`} {...t.hands} style={{ height, marginHorizontal: 10 }} ><View pointerEvents="none" onLayout={(e) => setRoom(e.nativeEvent.layout.width)} style={{ flex: 1 }}>
    {white.map((n) => { const on = t.down.has(n); return <View key={n} style={{ position: 'absolute', left: x(n) + 1, width: w - 2, height, borderBottomLeftRadius: 8, borderBottomRightRadius: 8, backgroundColor: on ? color : '#E9ECE7', alignItems: 'center', justifyContent: 'flex-end', paddingBottom: 6 }}>{own?.has(n % 12) && <View style={{ width: 5, height: 5, borderRadius: 3, marginBottom: 4, backgroundColor: on ? C.ink : n % 12 === songKey!.root ? '#2E7D00' : '#A9AFA6' }} />}{n % 12 === 0 && <Txt style={{ fontSize: 10, fontWeight: '700', color: '#3A3F38' }}>{`C${n / 12 - 1}`}</Txt>}</View>; })}
    {black.map((n) => <View key={n} style={{ position: 'absolute', left: x(n) - bw / 2, width: bw, height: bh, borderBottomLeftRadius: 6, borderBottomRightRadius: 6, backgroundColor: t.down.has(n) ? color : '#121412', alignItems: 'center', justifyContent: 'flex-end', paddingBottom: 5 }}>{own?.has(n % 12) && <View style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: n % 12 === songKey!.root ? C.brand : '#5A6157' }} />}</View>)}
  </View></View>;
}
/** Sixteen pads, the first one below on the left as on a real machine. */
export function Pads({ names, first, color, height, cols = 4, chosen, lights, onPress }: { names: (string | null)[]; first: number; color: string; height: number; cols?: number; chosen: number; /** Pads that sound right now. */ lights?: Set<number>; onPress: (pad: number) => void }) {
  const { width, pad } = useScreen(), [room, setRoom] = useState(width - 28 - 2 * (pad ?? 0)), rows = Math.ceil(names.length / cols), gap = 6, w = (room + gap) / cols, h = (height + gap) / rows, cell = (i: number) => ({ c: i % cols, r: rows - 1 - Math.floor(i / cols) });
  const spot = (a: number, b: number): Spot => { const c = Math.floor(a / w), r = rows - 1 - Math.floor(b / h), i = r * cols + c; return c < 0 || c >= cols || r < 0 || r >= rows || !names[i] ? null : { note: first + i, velocity: 0.92 }; };
  const t = useTouches(spot, false, (n) => onPress(n - first)); useMidi(t.light);
  return <View ref={t.box} collapsable={false} accessible accessibilityLabel="Pads" {...t.hands} style={{ height }}><View pointerEvents="none" onLayout={(e) => setRoom(e.nativeEvent.layout.width)} style={{ flex: 1 }}>{names.map((name, i) => { const { c, r } = cell(i), on = t.down.has(first + i) || !!lights?.has(i), sel = i === chosen; return <View key={i} accessibilityLabel={`Pad ${i + 1}, ${name ?? 'empty'}`} style={{ position: 'absolute', left: c * w, top: r * h, width: w - gap, height: h - gap, borderRadius: 13, padding: 7, justifyContent: 'flex-end', backgroundColor: on ? color : tint(color, sel ? 0.5 : name ? 0.2 : 0.07) }}>{sel && <View style={{ position: 'absolute', right: 8, top: 8, width: 7, height: 7, borderRadius: 4, backgroundColor: on ? C.ink : C.white }} />}<Txt lines={1} style={{ fontSize: 11.5, fontWeight: '700', color: on ? C.ink : C.white }}>{name ?? ''}</Txt></View>; })}</View></View>;
}
