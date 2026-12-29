// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, PanResponder, ScrollView, StyleSheet, useWindowDimensions, View, type GestureResponderEvent, type ScrollViewInstance } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

import { engine } from '../engine';
import type { Asset, AudioClip, Project, SongKey, Track, Tune } from '../format';
import { Finger } from '../scroll';
import { studio, useStudio } from '../studio';
import { editsText, FIRST_LEVEL, HARMONIES, hasLayers, isAdvanced, levelWord, midiName, MOST_VOICES, nearestNote, NEW_TUNE, NOTES, notesOf, ROOTS, SCALES, stepNote, styleOf, STYLES, toggleNote, toggleVoice, tuned, tuneText, type SungLines, type SungNote } from '../tune';
import { Icon } from '../ui/icons';
import { Bare, Button, Slider, Tap, Toggle, Txt, u } from '../ui/parts';
import { C } from '../ui/theme';
import { RATE } from '../ui/time';
import { PanelTop } from './Panels';
import { useSongMotion } from './Timeline';

// Pitch correction. In front: the key, one knob and a style, which is all most
// songs need. Behind "Advanced tuning": every other setting, and every sung
// note as something a finger can move.

// ---- The key of the song. The same two rows here and in the studio settings. ----

/** A row of choices to swipe through. The chosen one is always in sight. */
function Choices({ items, value, faint, onPick, inset }: { items: { id: string; name: string; label: string }[]; value: string; faint?: boolean; onPick: (id: string) => void; inset: number }) {
  const row = useRef<ScrollViewInstance>(null), places = useRef(new Map<string, [number, number]>()), wide = useRef(0), shown = useRef('');
  const show = (animated: boolean) => { const at = places.current.get(value); if (!at || !wide.current || shown.current === value) return; shown.current = value; row.current?.scrollTo({ x: Math.max(0, at[0] + at[1] / 2 - wide.current / 2), animated }); };
  useEffect(() => show(true), [value]);
  return (
    <ScrollView ref={row} horizontal showsHorizontalScrollIndicator={false} onLayout={(e) => { wide.current = e.nativeEvent.layout.width; show(false); }} contentContainerStyle={{ paddingHorizontal: inset, gap: 4 }}>
      {items.map((x) => { const on = x.id === value; return <View key={x.id} onLayout={(e) => { const { x: left, width } = e.nativeEvent.layout; places.current.set(x.id, [left, width]); if (on) show(false); }}><Tap label={x.label} on={on} onPress={() => { engine.feel(); onPick(x.id); }} style={[s.choice, on && { backgroundColor: C.brand }]}><Txt lines={1} style={[s.choiceText, faint && { color: C.faint }, on && { color: C.ink }]}>{x.name}</Txt></Tap></View>; })}
    </ScrollView>
  );
}
/** All keys on top, all scales below. */
export function KeyRows({ inset = 12 }: { inset?: number }) {
  const v = useStudio(), st = studio(), key: SongKey = v.project.key ?? { root: 0, scale: 'chromatic' }, all = key.scale === 'chromatic';
  const set = (change: Partial<SongKey>) => { const { notes: _notes, ...rest } = key; st.setKey({ ...rest, ...change }); };
  return (
    <View style={{ gap: 4 }}>
      <Choices inset={inset} faint={all} value={all ? '' : String(key.root)} items={ROOTS.map((name, i) => ({ id: String(i), name, label: `Key of ${NOTES[i]}` }))} onPick={(root) => set({ root: Number(root), ...(all || key.scale === 'own' ? { scale: 'major' } : {}) })} />
      <Choices inset={inset} value={key.scale} items={[...Object.entries(SCALES).map(([id, x]) => ({ id, name: x.name, label: x.name })), ...(key.scale === 'own' ? [{ id: 'own', name: 'Own notes', label: 'Own notes' }] : [])]} onPick={(scale) => { if (scale !== 'own') set({ scale }); }} />
    </View>
  );
}
export function FindKey() {
  return <Tap label="Find key" onPress={() => void studio().findKey()} style={s.small}><Icon name="wand" size={14} /><Txt style={{ fontSize: 13, fontWeight: '600' }}>Find key</Txt></Tap>;
}

const BLACK = [1, 3, 6, 8, 10];
/** One octave of a piano. Green notes may be sung; a tap allows a note or leaves it out. */
function Piano({ value, onChange }: { value: SongKey; onChange: (k: SongKey) => void }) {
  const on = notesOf(value), [wide, setWide] = useState(0), white = wide / 7;
  const key = (n: number, left: number, width: number, dark: boolean) => (
    <Tap key={n} label={`${NOTES[n]}, ${on.includes(n) ? 'allowed' : 'left out'}`} on={on.includes(n)} onPress={() => { engine.feel(); onChange(toggleNote(value, n)); }} style={[s.key, { left, width, height: dark ? 66 : 108, backgroundColor: on.includes(n) ? C.brand : dark ? '#050605' : '#4A4F4A' }, dark && { zIndex: 2, borderWidth: 2, borderColor: C.pop }]}>
      <Txt style={{ fontSize: 11, fontWeight: '700', color: on.includes(n) ? C.ink : C.soft }}>{NOTES[n]}</Txt>
      {n === value.root && <View style={[s.root, { backgroundColor: on.includes(n) ? C.ink : C.brand }]} />}
    </Tap>
  );
  let w = -1;
  return <View style={{ height: 108 }} onLayout={(e) => setWide(e.nativeEvent.layout.width)}>{wide > 0 && Array.from({ length: 12 }, (_, n) => { const dark = BLACK.includes(n); if (!dark) w++; return dark ? key(n, (w + 1) * white - white * 0.33, white * 0.66, true) : key(n, w * white + 1.5, white - 3, false); })}</View>;
}
/** The tuning of the song against A = 440 Hz. A beat that was found sets it by itself. */
function TuningRow() {
  const st = studio(), key: SongKey = useStudio().project.key ?? { root: 0, scale: 'chromatic' }, hz = 440 * Math.pow(2, (key.cents ?? 0) / 1200);
  const tune = (by: number) => { const to = Math.max(430, Math.min(450, Math.round(hz) + by)), { cents: _cents, ...rest } = key, cents = Math.round(1200 * Math.log2(to / 440) * 10) / 10; engine.feel(); st.setKey(cents ? { ...rest, cents } : rest); };
  return <View style={[s.line, { marginTop: 14 }]}><View style={u.grow}><Txt style={{ fontWeight: '600' }}>Tuning</Txt><Txt style={u.note}>{hz === 440 ? 'Standard' : 'Follows the beat'}</Txt></View><Bare icon="chev" label="Lower tuning" onPress={() => tune(-1)} /><Txt style={{ width: 86, textAlign: 'center', fontWeight: '600', fontVariant: ['tabular-nums'] }}>A = {Math.round(hz)} Hz</Txt><Bare icon="up" label="Higher tuning" onPress={() => tune(1)} /></View>;
}

// ---- What was sung, as notes ----

const known = new Map<string, SungLines>();
/** The notes of every recording on a track, looked for once and worked out again when a setting changes. */
function useSung(p: Project, track: Track | undefined): Map<string, SungLines> {
  const [, seen] = useState(0), last = useRef(new Map<string, SungLines>());
  const wanted = useMemo(() => {
    if (!track) return [];
    const ids = new Set(track.clips.filter((c): c is AudioClip => c.type === 'audio').map((c) => c.asset)), t = { ...track, tune: { ...(track.tune ?? NEW_TUNE), on: true } };
    return p.assets.filter((a) => ids.has(a.id)).map((asset) => ({ asset, key: `${asset.id}|${tuneText(p, t)}|${editsText(t, asset)}` }));
  }, [p, track]);
  useEffect(() => {
    let here = true;
    void (async () => { for (const { asset, key } of wanted) if (!known.has(key)) try { const lines = await studio().notesIn(p, track!, asset); known.set(key, lines); while (known.size > 30) known.delete(known.keys().next().value!); if (here) seen((n) => n + 1); } catch { /* shown without notes */ } })();
    return () => { here = false; };
  }, [wanted, p, track]);
  // Until the new ones are there, the old ones stay in sight.
  const out = new Map<string, SungLines>();
  for (const { asset, key } of wanted) { const x = known.get(key) ?? last.current.get(asset.id); if (x) out.set(asset.id, x); }
  // The same map as before when nothing in it changed, so nothing is drawn again.
  if (out.size !== last.current.size || [...out].some(([k, x]) => last.current.get(k) !== x)) last.current = out;
  return last.current;
}
/** A note where it lies in the song. */
interface Placed extends SungNote { id: string; asset: Asset; start: number; end: number; clip: AudioClip }
function usePlaced(p: Project, track: Track | undefined, sung: Map<string, SungLines>): Placed[] {
  return useMemo(() => (track?.clips ?? []).flatMap((c) => {
    if (c.type !== 'audio') return [];
    const asset = p.assets.find((a) => a.id === c.asset)!, by = c.startFrame - c.sourceStartFrame;
    return (sung.get(c.asset)?.notes ?? []).filter((n) => n.to > c.sourceStartFrame + 480 && n.from < c.sourceStartFrame + c.lengthFrames - 480)
      .map((n): Placed => ({ ...n, id: `${c.id}/${n.from}`, asset, clip: c, start: Math.max(c.startFrame, n.from + by), end: Math.min(c.startFrame + c.lengthFrames, n.to + by) }));
  }), [p.assets, track?.clips, sung]);
}

const Line = memo(function Line({ lines, which, clip, scale, from, to, high, row, color, width, height }: { height: number; lines: SungLines; which: 'sung' | 'result'; clip: AudioClip; scale: number; from: number; to: number; high: number; row: number; color: string; width: number }) {
  const d = useMemo(() => {
    const v = lines[which], by = clip.startFrame - clip.sourceStartFrame, step = Math.max(1, Math.floor(1.6 / (480 * scale))), a = Math.max(clip.startFrame, from / scale), b = Math.min(clip.startFrame + clip.lengthFrames, to / scale);
    let out = '', pen = false;
    for (let i = Math.max(0, Math.floor((a - by) / 480)); i < v.length && i * 480 + by < b; i += step) {
      if (!v[i]) { pen = false; continue; }
      out += `${pen ? 'L' : 'M'}${((i * 480 + 240 + by) * scale - from).toFixed(1)} ${((high + 0.5 - v[i] / 100) * row).toFixed(1)}`; pen = true;
    }
    return out;
  }, [lines, which, clip, scale, from, to, high, row]);
  return <Svg width={to - from} height={height} style={{ position: 'absolute', left: from, top: 0 }} pointerEvents="none"><Path d={d} stroke={color} strokeWidth={width} strokeLinejoin="round" strokeLinecap="round" fill="none" /></Svg>;
});

const NAMES = 34;
/** The voice as notes over time. In the panel a small picture to look at, in the editor something to touch. */
function NoteLane({ height, chosen, onChoose, onOpen }: { height: number; chosen?: string; onChoose?: (n: Placed | null) => void; onOpen?: () => void }) {
  const v = useStudio(), p = v.project, { width } = useWindowDimensions(), scale = v.zoom / RATE, m = useSongMotion(scale, width), middle = width / 2, track = p.tracks.find((t) => t.id === v.trackId), edit = !!onChoose;
  const sung = useSung(p, track), notes = usePlaced(p, track, sung), allowed = notesOf(p.key), [held, setHeld] = useState<{ id: string; note: number } | null>(null), off = (p.key?.cents ?? 0) / 100;
  // Everything that was sung fits in, with room to move a note up and down.
  const [low, high] = useMemo(() => {
    if (!notes.length) return [55, 67];
    const all = notes.flatMap((n) => [n.note, n.sung]), pad = edit ? 3 : 1.5; let a = Math.floor(Math.min(...all) - pad), b = Math.ceil(Math.max(...all) + pad);
    const least = edit ? 14 : 8; if (b - a < least) { const more = least - (b - a); a -= Math.floor(more / 2); b += Math.ceil(more / 2); }
    return [a, b];
  }, [notes, edit]);
  // The rows stay as they are while a note is held.
  const kept = useRef([low, high]); if (!held) kept.current = [low, high];
  const [lo, hi] = kept.current, row = height / (hi - lo + 1), y = (midi: number) => (hi - midi) * row;
  const act = useRef({ v, notes, scale, middle, row, hi, allowed, onChoose, onOpen, chosen }); act.current = { v, notes, scale, middle, row, hi, allowed, onChoose, onOpen, chosen };
  const hands = useMemo(() => {
    const finger = new Finger(); let mode: '' | 'scrub' | 'note' | 'pinch' = '', from = 0, begin = 0, spread = 0, zoom0 = 0, zoomed = 0, gliding = false, on: Placed | null = null, note = 0;
    const gap = (e: GestureResponderEvent) => { const t = e.nativeEvent.touches; return t.length > 1 ? Math.hypot(t[0].pageX - t[1].pageX, t[0].pageY - t[1].pageY) : 0; };
    return PanResponder.create({
      // The small picture stands in a page that scrolls, so it lets go of a finger that moves up or down.
      onStartShouldSetPanResponder: () => true, onPanResponderTerminationRequest: () => !act.current.onChoose && mode === '', onShouldBlockNativeResponder: () => !!act.current.onChoose,
      onPanResponderGrant: (e) => {
        const now = act.current, { locationX: x, locationY: at } = e.nativeEvent;
        gliding = studio().grab(); finger.reset(); mode = ''; from = studio().clock.position; on = null;
        if (gliding || !now.onChoose) return;
        const frame = from + (x - now.middle) / now.scale, near = 8 / now.scale, midi = now.hi + 0.5 - at / now.row, reach = Math.max(1, 22 / now.row);
        on = now.notes.filter((n) => frame > n.start - near && frame < n.end + near && Math.abs(midi - n.note) < reach).sort((a, b) => Math.abs(midi - a.note) - Math.abs(midi - b.note))[0] ?? null;
      },
      onPanResponderMove: (e, g) => {
        const now = act.current, two = gap(e);
        if (two && mode !== 'note') { if (mode !== 'pinch') { mode = 'pinch'; studio().letGo(); spread = two; zoom0 = now.v.zoom; } else if (Date.now() - zoomed > 28) { zoomed = Date.now(); studio().set({ zoom: Math.max(6, Math.min(400, (zoom0 * two) / spread)) }); } return; }
        if (mode === '' && Math.hypot(g.dx, g.dy) > 6) {
          if (on && Math.abs(g.dy) > Math.abs(g.dx)) { mode = 'note'; note = on.note; engine.feel('lift'); now.onChoose?.(on); setHeld({ id: on.id, note }); } else if (now.onChoose || Math.abs(g.dx) > Math.abs(g.dy)) { mode = 'scrub'; begin = g.dx; }
        }
        if (mode === 'scrub') { finger.add(g.dx); studio().drag(from - (g.dx - begin) / now.scale, finger.speed()); }
        if (mode === 'note' && on) {
          // With snap on a note goes from one note of the key to the next, without it to any.
          const raw = on.note - g.dy / now.row, to = Math.max(12, Math.min(115, now.v.snap ? nearestNote(now.allowed, raw) : Math.round(raw)));
          if (to !== note) { note = to; engine.feel(); setHeld({ id: on.id, note }); }
        }
      },
      onPanResponderRelease: () => {
        const st = studio();
        if (mode === 'scrub') { st.fling(finger.speed()); return; }
        st.letGo();
        if (mode === 'note' && on) { const n = on; if (Math.abs(note - n.note) > 0.01) moveNote(n, note); setHeld(null); return; }
        if (mode === '' && !gliding) act.current.onOpen?.();
        if (mode === '' && !gliding) act.current.onChoose?.(on && on.id !== act.current.chosen ? on : null);
      },
      onPanResponderTerminate: () => { studio().letGo(); setHeld(null); },
    }).panHandlers;
  }, []);
  const rows = []; for (let n = lo; n <= hi; n++) { const at = ((n % 12) + 12) % 12, inKey = allowed.includes(at); rows.push(<View key={n} style={{ position: 'absolute', left: 0, right: 0, top: y(n), height: Math.max(1, row - 1), backgroundColor: inKey ? '#101410' : '#060706' }} />); }
  const live = track ? tuned(track) : false;
  return (
    <View style={{ height, overflow: 'hidden', backgroundColor: C.black }} {...hands} accessible={!edit} accessibilityLabel="What was sung, and what it becomes">
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>{rows}</View>
      <Animated.View pointerEvents="none" style={{ position: 'absolute', left: middle, top: 0, bottom: 0, transform: [{ translateX: m.x }] }}>
        {notes.map((n) => {
          const left = n.start * scale, wide = Math.max(3, (n.end - n.start) * scale - 1.5), mine = held?.id === n.id, note = mine ? held.note : n.note;
          if (left > m.to || left + wide < m.from) return null;
          return <View key={n.id} style={[s.note, { left, width: wide, top: y(note) + 1, height: Math.max(4, row - 3), backgroundColor: n.kept ? '#3A3F3A' : n.edited || mine ? C.brand : live ? '#245C0E' : '#2B2F2B' }, chosen === n.id && s.noteOn]} />;
        })}
        {held && notes.filter((n) => n.id === held.id).map((n) => <View key="held" style={[s.heldName, { left: ((n.start + n.end) / 2) * scale - 24, top: Math.max(2, y(held.note) - 40) }]}><Txt style={{ fontSize: 14, fontWeight: '800', color: C.black }}>{midiName(held.note)}</Txt></View>)}
        {(track?.clips ?? []).map((c) => { const lines = c.type === 'audio' ? sung.get(c.asset) : undefined; if (!lines || c.type !== 'audio' || c.startFrame * scale > m.to || (c.startFrame + c.lengthFrames) * scale < m.from) return null; const all = { lines, clip: c, scale, from: m.from, to: m.to, high: hi + off, row, height }; return <View key={c.id} style={{ position: 'absolute', left: 0, top: 0, bottom: 0 }}><Line {...all} which="sung" color="rgba(255,255,255,0.55)" width={1.3} />{live && <Line {...all} which="result" color={C.white} width={2.2} />}</View>; })}
      </Animated.View>
      {edit && <View pointerEvents="none" style={s.names}>{Array.from({ length: hi - lo + 1 }, (_, i) => hi - i).filter((n) => row > 11 || n % 12 === (p.key?.root ?? 0)).map((n) => { const at = ((n % 12) + 12) % 12, inKey = allowed.includes(at); return <Txt key={n} style={[s.name, { top: y(n), height: row, lineHeight: row }, inKey && { color: C.white }, p.key?.root === at && { color: C.brand, fontWeight: '800' }]}>{midiName(n)}</Txt>; })}</View>}
      <View pointerEvents="none" style={[s.playhead, { left: middle - 1 }]} />
    </View>
  );
}
/** A note goes somewhere else, or back to how it was sung. The change is heard at once. */
function moveNote(n: Placed, note: number | null, what = 'Moved a note'): void {
  studio().placeNotes(n.asset.id, n.from, n.to, [{ from: n.from, to: n.to, note }], what, { from: n.start - 7200, to: n.end + 4800 });
}

// ---- The one knob ----

const TURN = 270, MARKS = 45;
/** From hardly touched to the hardest tuning. The finger goes up or to the right for more. */
function BigKnob({ size, value, on, onChange, onDone }: { size: number; value: number; on: boolean; onChange: (v: number) => void; onDone: (v: number) => void }) {
  const [live, setLive] = useState<number | null>(null), act = useRef({ value, onChange, onDone }), hold = useRef({ from: 0, last: 0, tapped: 0 }), at = live ?? value;
  act.current = { value, onChange, onDone };
  const hands = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true, onMoveShouldSetPanResponder: () => true, onPanResponderTerminationRequest: () => false, onShouldBlockNativeResponder: () => true,
    onPanResponderGrant: () => { hold.current.from = hold.current.last = act.current.value; setLive(act.current.value); },
    onPanResponderMove: (_, g) => {
      const v = Math.round(100 * Math.max(0, Math.min(1, hold.current.from + (g.dx - g.dy) / 260))) / 100;
      if (v === hold.current.last) return;
      if (v === 0 || v === 1 || Math.floor(v * 10) !== Math.floor(hold.current.last * 10)) engine.feel();
      hold.current.last = v; setLive(v); act.current.onChange(v);
    },
    onPanResponderRelease: (_, g) => {
      setLive(null);
      if (Math.hypot(g.dx, g.dy) > 3) { act.current.onDone(hold.current.last); return; }
      const now = Date.now(), twice = now - hold.current.tapped < 350; hold.current.tapped = twice ? 0 : now;
      if (twice) { engine.feel(); act.current.onDone(FIRST_LEVEL); }
    },
    onPanResponderTerminate: () => { setLive(null); act.current.onDone(hold.current.last); },
  }).panHandlers, []);
  const mid = size / 2, spot = (turn: number, r: number) => { const a = ((turn - 90) * Math.PI) / 180; return `${(mid + r * Math.cos(a)).toFixed(1)} ${(mid + r * Math.sin(a)).toFixed(1)}`; };
  const marks = (lit: boolean) => Array.from({ length: MARKS }, (_, i) => i).filter((i) => (i / (MARKS - 1) <= at + 1e-6 && at > 0) === lit).map((i) => { const turn = -TURN / 2 + (TURN * i) / (MARKS - 1); return `M${spot(turn, mid - 10 - (4 * i) / MARKS)}L${spot(turn, mid - 2)}`; }).join('');
  const turn = -TURN / 2 + TURN * at;
  return (
    <View style={{ alignItems: 'center' }}>
      <View {...hands} accessible accessibilityRole="adjustable" accessibilityLabel="Tuning" accessibilityValue={{ text: `${Math.round(at * 100)}%, ${levelWord(at)}` }} accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]} onAccessibilityAction={(e) => onDone(Math.max(0, Math.min(1, Math.round(100 * (at + (e.nativeEvent.actionName === 'increment' ? 0.05 : -0.05))) / 100)))} style={{ width: size, height: size }}>
        <Svg width={size} height={size} pointerEvents="none">
          <Path d={marks(false)} stroke="#262A26" strokeWidth={3} fill="none" /><Path d={marks(true)} stroke={on ? C.brand : C.faint} strokeWidth={3} fill="none" />
          <Circle cx={mid} cy={mid} r={mid - 24} fill={C.clip} /><Path d={`M${spot(turn, mid - 48)}L${spot(turn, mid - 32)}`} stroke={C.white} strokeWidth={4} strokeLinecap="round" fill="none" />
        </Svg>
      </View>
      <View style={s.level}><Txt style={{ fontSize: 17, fontWeight: '800', fontVariant: ['tabular-nums'] }}>{on ? `${Math.round(at * 100)}%` : 'Off'}</Txt>{on && <Txt style={{ fontSize: 14, color: C.soft }}>{levelWord(at)}</Txt>}</View>
    </View>
  );
}

// ---- The panel ----

// A small drawing of what each style does.
const wave = (f: (x: number) => number, step = 1) => { let d = ''; for (let x = 0; x <= 32; x += step) d += `${d ? 'L' : 'M'}${x + 2} ${f(x / 32).toFixed(1)}`; return d; };
const stairs = (list: number[], w = 32 / list.length) => list.map((y, i) => `${i ? 'V' : 'M2 '}${y}H${(2 + (i + 1) * w).toFixed(1)}`).join('');
const up = (x: number) => 18 - 7 * Math.sin(x * 6.3), PICTURES: Record<string, string> = {
  classic: wave(up), hard: stairs([24, 24, 12, 12, 28, 28, 18, 8]), deep: wave((x) => 12 - 4 * Math.sin(x * 6.3)) + wave((x) => 27 - 5 * Math.sin(x * 6.3)), duet: wave((x) => up(x) - 5) + wave((x) => up(x) + 5), choir: [-11, -4, 4, 11].map((o) => wave((x) => up(x) * 0.5 + 9 + o)).join(''), robot: stairs([10, 26, 10, 26, 10, 26, 10, 26]), high: wave((x) => 16 - 8 * Math.sin(x * 25)),
};
const signed = (x: number, digits = 0) => `${x > 0 ? '+' : x < 0 ? '-' : ''}${Math.abs(x).toFixed(digits)}`;

export function PitchPanel() {
  const v = useStudio(), st = studio(), track = v.project.tracks.find((t) => t.id === v.trackId), [page, setPage] = useState<'' | 'advanced' | 'notes'>(''), [tall, setTall] = useState(0);
  if (!track || track.role === 'beat' || track.type !== 'audio') {
    const voices = v.project.tracks.filter((t) => t.role !== 'beat' && t.type === 'audio');
    return <View style={u.grow}><PanelTop title="Pitch" /><View style={{ padding: 20, gap: 10 }}><Txt style={{ fontSize: 19, fontWeight: '700', marginBottom: 6 }}>{voices.length ? 'Choose a voice' : 'Add a voice first'}</Txt>{voices.map((t) => <Button key={t.id} label={t.name} icon="mic" onPress={() => st.set({ trackId: t.id })} />)}</View></View>;
  }
  const tune = track.tune ?? NEW_TUNE, on = tuned(track), style = styleOf(track.tune);
  if (page === 'notes' && track.clips.length > 0) return <NoteEditor track={track} onClose={() => setPage('advanced')} />;
  if (page) return <Advanced track={track} onClose={() => setPage('')} onNotes={() => setPage('notes')} />;
  const start = (change: Partial<Tune>) => { if (track.tune) st.tune(change); else void st.tuneStyle('classic', change); };
  return (
    <View style={u.grow}>
      <PanelTop title={track.name} right={<Toggle label="Pitch correction" value={on} onChange={(x) => start({ on: x })} />} />
      {/* The knob takes the room the rest leaves, so nothing has to be scrolled to. */}
      <ScrollView onLayout={(e) => setTall(Math.round(e.nativeEvent.layout.height))} contentContainerStyle={{ flexGrow: 1, paddingBottom: 10 }}>
        <View style={s.keys}><KeyRows /></View>
        <View style={{ flexGrow: 1, justifyContent: 'space-evenly', gap: 10, paddingTop: 10 }}>
          <View>{tall > 0 && <BigKnob size={Math.max(130, Math.min(216, tall - 298))} value={tune.level} on={on} onChange={(level) => { if (track.tune) st.tune({ level }, true); }} onDone={(level) => start({ level })} />}<View style={s.find}><FindKey /></View></View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ paddingHorizontal: 10 }}>
            {STYLES.map((x) => { const active = on && x.id === style.id; return <Tap key={x.id} label={x.name} on={active} onPress={() => { engine.feel(); void st.tuneStyle(x.id); }} style={{ width: 74, alignItems: 'center' }}><View style={[s.disc, active && { backgroundColor: C.brand }]}><Svg width={36} height={36}><Path d={PICTURES[x.id]} stroke={active ? C.ink : C.white} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" fill="none" /></Svg></View><Txt lines={1} style={[s.discName, active && { color: C.white }]}>{x.name}</Txt></Tap>; })}
          </ScrollView>
          <Tap label="Advanced tuning" onPress={() => setPage('advanced')} style={s.more}><Icon name="mixer" size={17} /><Txt style={{ fontSize: 14, fontWeight: '600' }}>Advanced tuning</Txt>{isAdvanced(track.tune) && <View style={s.changed} />}</Tap>
        </View>
      </ScrollView>
    </View>
  );
}

// ---- Advanced tuning ----

interface Knob { key: 'amount' | 'humanize' | 'vibrato' | 'tone' | 'voicesDb'; name: string; note: string; to: (v: number) => number; back: (x: number) => number; show: (v: number) => string; rest?: number; from?: number }
const pc = (v: number) => `${Math.round(v * 100)}%`, KNOBS: Record<Knob['key'], Knob> = {
  amount: { key: 'amount', name: 'Strength', note: 'How far each note goes to its place', to: (v) => v, back: (x) => Math.round(x * 100) / 100, show: pc },
  humanize: { key: 'humanize', name: 'Humanize', note: 'Leaves long notes alive', to: (v) => v, back: (x) => Math.round(x * 100) / 100, show: pc },
  vibrato: { key: 'vibrato', name: 'Vibrato', note: 'Added on long notes', to: (v) => v / 100, back: (x) => Math.round(x * 100), show: (v) => (v ? `${Math.round(v)} cents` : 'Off') },
  tone: { key: 'tone', name: 'Voice tone', note: 'Deeper or brighter, on the same note', to: (v) => (v + 6) / 12, back: (x) => Math.round((x * 12 - 6) * 10) / 10, show: (v) => (Math.abs(v) < 0.05 ? 'Yours' : signed(v, 1)), rest: 0.5, from: 0.5 },
  voicesDb: { key: 'voicesDb', name: 'Harmony volume', note: 'Against your voice', to: (v) => (v + 24) / 36, back: (x) => Math.round((x * 36 - 24) * 10) / 10, show: (v) => `${signed(v, 1)} dB`, rest: 24 / 36, from: 24 / 36 },
};
function KnobRow({ k, tune }: { k: Knob; tune: Tune }) {
  const [live, setLive] = useState<number | null>(null), st = studio(), value = live ?? tune[k.key];
  return (
    <View style={{ marginTop: 14 }}><View style={s.knobTop}><View style={u.grow}><Txt style={{ fontWeight: '600' }}>{k.name}</Txt><Txt style={u.note}>{k.note}</Txt></View><View style={s.value}><Txt style={{ fontSize: 14, fontVariant: ['tabular-nums'] }}>{k.show(value)}</Txt></View></View>
      <Slider calm label={k.name} value={k.to(tune[k.key])} text={k.show(value)} color={C.brand} rest={k.rest} from={k.from} onChange={(x) => { const n = k.back(x); setLive(n); st.tune({ [k.key]: n }, true); }} onDone={(x) => { setLive(null); st.tune({ [k.key]: k.back(x) }); }} /></View>
  );
}
function Advanced({ track, onClose, onNotes }: { track: Track; onClose: () => void; onNotes: () => void }) {
  const v = useStudio(), st = studio(), { height } = useWindowDimensions(), tune = track.tune ?? NEW_TUNE, on = tuned(track), has = track.clips.length > 0, { amount, humanize, vibrato, tone, voicesDb } = NEW_TUNE;
  return (
    <View style={u.grow}>
      <View style={s.editTop}><Bare icon="back" label="Back to pitch correction" onPress={onClose} /><Txt lines={1} style={[u.grow, { fontSize: 16, fontWeight: '700' }]}>Advanced tuning</Txt>
        {isAdvanced(track.tune) && <Tap label="Reset advanced tuning" onPress={() => { engine.feel(); st.tune({ amount, humanize, vibrato, tone, voicesDb, voices: [] }); }} style={s.small}><Txt style={{ fontSize: 13, fontWeight: '600' }}>Reset</Txt></Tap>}
        {has && <Tap label="Edit notes" onPress={onNotes} style={s.small}><Icon name="pen" size={14} /><Txt style={{ fontSize: 13, fontWeight: '600' }}>Notes</Txt></Tap>}</View>
      <ScrollView contentContainerStyle={{ paddingBottom: 24 }}>
        {has && <NoteLane height={Math.round(Math.max(96, Math.min(150, height * 0.17)))} onOpen={onNotes} />}
        <View style={[{ paddingHorizontal: 20 }, !on && u.off]} pointerEvents={on ? 'auto' : 'none'}>
          <KnobRow k={KNOBS.amount} tune={tune} /><KnobRow k={KNOBS.humanize} tune={tune} /><KnobRow k={KNOBS.vibrato} tune={tune} /><KnobRow k={KNOBS.tone} tune={tune} />
          {!tune.only && <>
            <View style={[s.knobTop, { marginTop: 18, minHeight: 32 }]}><Txt style={[u.grow, { fontWeight: '600' }]}>Harmonies</Txt>{hasLayers(tune) && <Tap label="Put each voice on its own track" onPress={st.splitVoices} style={s.small}><Icon name="split" size={14} /><Txt style={{ fontSize: 12, fontWeight: '600' }}>To tracks</Txt></Tap>}</View>
            <View style={[s.wrap, { marginTop: 10 }]}>{Object.entries(HARMONIES).map(([id, h]) => { const active = tune.voices.includes(id), full = !active && tune.voices.length >= MOST_VOICES; return <Tap key={id} label={h.name} on={active} disabled={full} onPress={() => { engine.feel(); st.tune({ voices: toggleVoice(tune, id) }); }} style={[s.chip, active && { backgroundColor: C.brand }]}><Txt style={[s.chipText, active && { color: C.ink }]}>{h.name}</Txt></Tap>; })}</View>
            {hasLayers(tune) && <KnobRow k={KNOBS.voicesDb} tune={tune} />}</>}
          <Txt style={{ fontWeight: '600', marginTop: 22, marginBottom: 12 }}>Notes that may be sung</Txt>
          <Piano value={v.project.key ?? { root: 0, scale: 'chromatic' }} onChange={st.setKey} />
          <TuningRow />
        </View>
      </ScrollView>
    </View>
  );
}

// ---- The note editor ----

function NoteEditor({ track, onClose }: { track: Track; onClose: () => void }) {
  const v = useStudio(), st = studio(), [tall, setTall] = useState(0), [chosen, setChosen] = useState<Placed | null>(null), allowed = notesOf(v.project.key), any = !!track.tune?.edits.length;
  const sung = useSung(v.project, track), notes = usePlaced(v.project, track, sung), now = chosen ? notes.find((n) => n.id === chosen.id) ?? notes.find((n) => n.clip.id === chosen.clip.id && Math.abs(n.from - chosen.from) < 2400) ?? null : null;
  const move = (way: number) => { if (!now) return; const to = v.snap ? stepNote(allowed, now.kept ? now.sung : now.note, way) : Math.round(now.note) + way; engine.feel(); moveNote(now, Math.max(12, Math.min(115, to))); };
  const split = () => {
    if (!now) return;
    const at = Math.round(st.clock.position - now.clip.startFrame + now.clip.sourceStartFrame), note = now.kept ? null : Math.round(now.note);
    if (at < now.from + 1920 || at > now.to - 1920) { st.say('Put the line on the note first'); return; }
    engine.feel('press'); st.placeNotes(now.asset.id, now.from, now.to, [{ from: now.from, to: at, note }, { from: at, to: now.to, note }], 'Split a note');
  };
  const off = now ? Math.round((now.sung - Math.round(now.sung)) * 100) : 0;
  return (
    <View style={u.grow}>
      <View style={s.editTop}><Bare icon="back" label="Back to advanced tuning" onPress={onClose} /><Txt lines={1} style={[u.grow, { fontSize: 16, fontWeight: '700' }]}>{track.name}</Txt>
        {any && <Tap label="Reset all notes" onPress={() => { setChosen(null); st.clearNotes(); }} style={s.small}><Txt style={{ fontSize: 13, fontWeight: '600' }}>Reset all</Txt></Tap>}
        </View>
      <View style={u.grow} onLayout={(e) => setTall(Math.round(e.nativeEvent.layout.height))}>{tall > 0 && <NoteLane height={tall} chosen={now?.id} onChoose={setChosen} />}</View>
      <View style={s.tools}>
        {now ? <>
          <View style={u.grow}><Txt style={{ fontSize: 17, fontWeight: '800' }}>{now.kept ? 'As sung' : midiName(now.note)}</Txt><Txt style={u.note}>{`Sung ${midiName(now.sung)}${off ? `, ${signed(off)}` : ''}`}</Txt></View>
          <Bare icon="chev" label="One note down" onPress={() => move(-1)} /><Bare icon="up" label="One note up" onPress={() => move(1)} /><Bare icon="split" label="Split the note at the line" onPress={split} />
          <Bare icon="mic" label="Leave it as it was sung" on={now.kept} onPress={() => { engine.feel(); if (now.kept) st.placeNotes(now.asset.id, now.from, now.to, [], 'Reset a note'); else moveNote(now, null, 'Left a note as sung'); }} />
          <Bare icon="undo" label="Reset this note" disabled={!now.edited} onPress={() => { engine.feel(); st.placeNotes(now.asset.id, now.from, now.to, [], 'Reset a note', { from: now.start - 7200, to: now.end + 4800 }); }} />
        </> : <Txt style={{ color: C.soft, flex: 1, textAlign: 'center' }}>{notes.length ? `${notes.length} notes` : v.busy ? '' : 'No notes were heard'}</Txt>}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  key: { position: 'absolute', top: 0, borderRadius: 8, alignItems: 'center', justifyContent: 'flex-end', paddingBottom: 8 }, root: { width: 5, height: 5, borderRadius: 3, marginTop: 3 }, wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  choice: { height: 40, minWidth: 44, borderRadius: 12, paddingHorizontal: 13, alignItems: 'center', justifyContent: 'center' }, choiceText: { fontSize: 14, fontWeight: '600', color: C.soft }, keys: { marginHorizontal: 12, paddingVertical: 8, borderRadius: 16, backgroundColor: C.card, overflow: 'hidden' }, find: { position: 'absolute', right: 14, top: 0 }, level: { flexDirection: 'row', alignItems: 'baseline', gap: 8, height: 24, marginTop: 2 }, disc: { width: 58, height: 58, borderRadius: 29, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center' }, discName: { fontSize: 12, fontWeight: '600', color: C.soft, marginTop: 6, textAlign: 'center' }, changed: { width: 7, height: 7, borderRadius: 4, backgroundColor: C.brand },
  chip: { height: 36, borderRadius: 18, paddingHorizontal: 14, backgroundColor: C.chip, justifyContent: 'center' }, chipText: { fontSize: 13, fontWeight: '600' }, line: { flexDirection: 'row', alignItems: 'center' },
  note: { position: 'absolute', borderRadius: 5, paddingHorizontal: 5, justifyContent: 'center', overflow: 'hidden' }, noteOn: { borderWidth: 2, borderColor: C.white }, heldName: { position: 'absolute', width: 48, height: 32, borderRadius: 11, backgroundColor: C.white, alignItems: 'center', justifyContent: 'center', zIndex: 4 }, names: { position: 'absolute', left: 0, top: 0, bottom: 0, width: NAMES, backgroundColor: 'rgba(0,0,0,0.72)' }, name: { position: 'absolute', left: 6, fontSize: 10, fontWeight: '600', color: C.faint }, playhead: { position: 'absolute', top: 0, bottom: 0, width: 2, backgroundColor: C.white },
  knobTop: { flexDirection: 'row', alignItems: 'center' }, value: { borderRadius: 10, paddingHorizontal: 11, paddingVertical: 5, backgroundColor: C.card }, small: { height: 32, borderRadius: 16, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: C.chip }, more: { height: 44, marginHorizontal: 16, borderRadius: 22, backgroundColor: C.card, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  editTop: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 50, paddingLeft: 4, paddingRight: 12 }, tools: { height: 60, flexDirection: 'row', alignItems: 'center', paddingLeft: 18, paddingRight: 6, backgroundColor: C.card },
});
