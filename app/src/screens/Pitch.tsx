// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, PanResponder, ScrollView, StyleSheet, useWindowDimensions, View, type GestureResponderEvent } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { engine } from '../engine';
import type { Asset, AudioClip, Project, SongKey, Track, Tune } from '../format';
import { Finger } from '../scroll';
import { studio, useStudio } from '../studio';
import { editsText, HARMONIES, keyName, midiName, MOST_VOICES, nearestNote, NEW_TUNE, NOTES, notesOf, SCALES, stepNote, styleOf, STYLES, toggleNote, toggleVoice, tuned, tuneText, type SungLines, type SungNote } from '../tune';
import { Icon } from '../ui/icons';
import { Bare, Button, Sheet, Slider, Tap, Toggle, Txt, u } from '../ui/parts';
import { C } from '../ui/theme';
import { RATE } from '../ui/time';
import { PanelTop } from './Panels';
import { useSongMotion } from './Timeline';

// Pitch correction: a style with one tap, knobs for the rest, the key of the
// song, and every sung note as something a finger can move.

// ---- The key of the song. The same sheet here and in the studio settings. ----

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
export function KeySheet({ onClose }: { onClose: () => void }) {
  const v = useStudio(), st = studio(), key: SongKey = v.project.key ?? { root: 0, scale: 'chromatic' }, tracks = v.project.tracks.filter(tuned).length, hz = 440 * Math.pow(2, (key.cents ?? 0) / 1200);
  const set = (change: Partial<SongKey>) => { engine.feel(); const { notes: _notes, ...rest } = key; st.setKey({ ...rest, ...change }); };
  const tune = (by: number) => { const to = Math.max(430, Math.min(450, Math.round(hz) + by)), { cents: _cents, ...rest } = key, cents = Math.round(1200 * Math.log2(to / 440) * 10) / 10; engine.feel(); st.setKey(cents ? { ...rest, cents } : rest); };
  return (
    <Sheet title={v.project.key ? keyName(v.project.key) : 'Key'} onClose={onClose}>
      <View style={{ paddingHorizontal: 20, paddingBottom: 10, gap: 16 }}>
        <View style={s.line}><Txt style={[u.note, u.grow, { marginTop: 0 }]}>{!tracks ? 'For the whole song' : tracks === 1 ? '1 tuned track follows' : `${tracks} tuned tracks follow`}</Txt><Tap label="Find key" onPress={() => { onClose(); void st.findKey(); }} style={s.small}><Icon name="wand" size={14} /><Txt style={{ fontSize: 13, fontWeight: '600' }}>Find key</Txt></Tap></View>
        <View style={[s.wrap, { columnGap: '2.9%' }]}>{NOTES.map((n, i) => <Tap key={n} label={`Key of ${n}`} on={key.root === i} onPress={() => set({ root: i, ...(key.scale === 'own' || !v.project.key ? { scale: 'major' } : {}) })} style={[s.rootChip, key.root === i && !!v.project.key && { backgroundColor: C.brand }]}><Txt style={[s.chipText, key.root === i && !!v.project.key && { color: C.ink }]}>{n}</Txt></Tap>)}</View>
        <View style={s.wrap}>{Object.entries(SCALES).map(([id, x]) => <Tap key={id} label={x.name} on={key.scale === id} onPress={() => set({ scale: id })} style={[s.chip, key.scale === id && { backgroundColor: C.brand }]}><Txt style={[s.chipText, key.scale === id && { color: C.ink }]}>{x.name}</Txt></Tap>)}</View>
        <Piano value={key} onChange={st.setKey} />
        <View style={s.line}><View style={u.grow}><Txt style={u.rowTitle}>Tuning</Txt><Txt style={u.note}>{hz === 440 ? 'Standard' : 'Follows the beat'}</Txt></View><Bare icon="chev" label="Lower tuning" onPress={() => tune(-1)} /><Txt style={{ width: 86, textAlign: 'center', fontWeight: '600', fontVariant: ['tabular-nums'] }}>A = {Math.round(hz)} Hz</Txt><Bare icon="up" label="Higher tuning" onPress={() => tune(1)} /></View>
      </View>
    </Sheet>
  );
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

// ---- The panel ----

const signed = (x: number, digits = 0) => `${x > 0 ? '+' : x < 0 ? '-' : ''}${Math.abs(x).toFixed(digits)}`;
interface Knob { key: 'speed' | 'amount' | 'humanize' | 'vibrato' | 'tone' | 'voicesDb'; name: string; note: string; to: (v: number) => number; back: (x: number) => number; show: (v: number) => string; rest?: number; from?: number }
const pc = (v: number) => `${Math.round(v * 100)}%`, KNOBS: Record<string, Knob> = {
  speed: { key: 'speed', name: 'Retune speed', note: 'Fast is robotic, slow is natural', to: (v) => Math.sqrt(v / 400), back: (x) => Math.round(400 * x * x), show: (v) => (v < 1 ? '0 ms, hard' : `${Math.round(v)} ms`) },
  amount: { key: 'amount', name: 'Strength', note: 'How far each note goes to its place', to: (v) => v, back: (x) => Math.round(x * 100) / 100, show: pc },
  humanize: { key: 'humanize', name: 'Humanize', note: 'Leaves long notes alive', to: (v) => v, back: (x) => Math.round(x * 100) / 100, show: pc },
  vibrato: { key: 'vibrato', name: 'Vibrato', note: 'Added on long notes', to: (v) => v / 100, back: (x) => Math.round(x * 100), show: (v) => (v ? `${Math.round(v)} cents` : 'Off') },
  tone: { key: 'tone', name: 'Voice tone', note: 'Deeper or brighter, on the same note', to: (v) => (v + 6) / 12, back: (x) => Math.round((x * 12 - 6) * 10) / 10, show: (v) => (Math.abs(v) < 0.05 ? 'Yours' : signed(v, 1)), rest: 0.5, from: 0.5 },
  voicesDb: { key: 'voicesDb', name: 'Harmony volume', note: 'Against your voice', to: (v) => (v + 24) / 24, back: (x) => Math.round((x * 24 - 24) * 10) / 10, show: (v) => `${signed(v, 1)} dB` },
};
function KnobRow({ k, tune }: { k: Knob; tune: Tune }) {
  const [live, setLive] = useState<number | null>(null), st = studio(), value = live ?? tune[k.key];
  return (
    <View style={{ marginTop: 14 }}><View style={s.knobTop}><View style={u.grow}><Txt style={{ fontWeight: '600' }}>{k.name}</Txt><Txt style={u.note}>{k.note}</Txt></View><View style={s.value}><Txt style={{ fontSize: 14, fontVariant: ['tabular-nums'] }}>{k.show(value)}</Txt></View></View>
      <Slider calm label={k.name} value={k.to(tune[k.key])} text={k.show(value)} color={C.brand} rest={k.rest} from={k.from} onChange={(x) => { const n = k.back(x); setLive(n); st.tune({ [k.key]: n }, true); }} onDone={(x) => { setLive(null); st.tune({ [k.key]: k.back(x) }); }} /></View>
  );
}

export function PitchPanel() {
  const v = useStudio(), st = studio(), { height } = useWindowDimensions(), track = v.project.tracks.find((t) => t.id === v.trackId), [notes, setNotes] = useState(false), [keyOpen, setKeyOpen] = useState(false), [more, setMore] = useState(false);
  if (!track || track.role === 'beat' || track.type !== 'audio') {
    const voices = v.project.tracks.filter((t) => t.role !== 'beat' && t.type === 'audio');
    return <View style={u.grow}><PanelTop title="Pitch" /><View style={{ padding: 20, gap: 10 }}><Txt style={{ fontSize: 19, fontWeight: '700', marginBottom: 6 }}>{voices.length ? 'Choose a voice' : 'Add a voice first'}</Txt>{voices.map((t) => <Button key={t.id} label={t.name} icon="mic" onPress={() => st.set({ trackId: t.id })} />)}</View></View>;
  }
  const tune = track.tune ?? NEW_TUNE, on = tuned(track), style = on ? styleOf(track.tune) : -1, has = track.clips.length > 0;
  if (notes && has) return <NoteEditor track={track} onClose={() => setNotes(false)} />;
  const wave = (i: number) => { let d = 'M6 24'; for (let x = 0; x <= 44; x += 2) { const t = x / 44, want = 24 - 9 * Math.sin(t * 6.3), step = 24 - 9 * Math.sin((Math.floor(t * 4) / 4 + 0.1) * 6.3), hard = [0.35, 0.65, 1, 0.65, 0.65, 0.65, 0.9, 0.5, 1][i]; d += `L${(6 + x).toFixed(0)} ${(want + (step - want) * hard + (i === 7 ? Math.sin(x) * 1.6 : 0)).toFixed(1)}`; } return d; };
  return (
    <View style={u.grow}>
      <PanelTop title={track.name} right={<Toggle label="Pitch correction" value={on} onChange={(x) => { if (track.tune) st.tune({ on: x }); else void st.tuneStyle(1); }} />} />
      <ScrollView contentContainerStyle={{ paddingBottom: 18 }}>
        {has && <NoteLane height={Math.round(Math.max(96, Math.min(150, height * 0.17)))} onOpen={() => setNotes(true)} />}
        <View style={s.bar}>
          <Tap label={v.project.key ? `Key of the song: ${keyName(v.project.key)}` : "Set key"} onPress={() => setKeyOpen(true)} style={[s.keyPill, v.project.key && { backgroundColor: C.brandDark }]}><Icon name="note" size={16} color={v.project.key ? C.brand : C.white} /><Txt style={{ fontSize: 14, fontWeight: '700', color: v.project.key ? C.brand : C.white }}>{v.project.key ? keyName(v.project.key) : 'Set key'}</Txt><Icon name="chev" size={14} color={v.project.key ? C.brand : C.white} /></Tap>
          {!v.project.key && <Tap label="Find key" onPress={st.findKey} style={[s.keyPill, { paddingHorizontal: 12 }]}><Icon name="wand" size={17} /></Tap>}
          <View style={u.grow} />
          {has && <Tap label="Edit notes" onPress={() => setNotes(true)} style={s.keyPill}><Icon name="pen" size={16} /><Txt style={s.chipText}>Notes</Txt></Tap>}
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingHorizontal: 16 }}>
          {STYLES.map((x, i) => { const active = i === style; return <Tap key={x.name} label={x.name} on={active} onPress={() => { engine.feel(); void st.tuneStyle(i); }} style={{ width: 84 }}><View style={[s.tile, active && { backgroundColor: C.brand }]}><Svg width={56} height={48}><Path d={wave(i)} stroke={active ? C.ink : C.white} strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" fill="none" /></Svg>{x.set.voices.length > 0 && <View style={s.count}><Txt style={{ fontSize: 10, fontWeight: '800', color: active ? C.ink : C.white }}>+{x.set.voices.length}</Txt></View>}</View><Txt lines={1} style={[s.tileName, active && { color: C.white }]}>{x.name}</Txt></Tap>; })}
        </ScrollView>
        <Txt style={s.about}>{!on ? 'Off. You hear the voice as it was sung' : style >= 0 ? STYLES[style].about : 'Your own setting'}</Txt>
        <View style={[{ paddingHorizontal: 20 }, !on && u.off]} pointerEvents={on ? 'auto' : 'none'}>
          <KnobRow k={KNOBS.speed} tune={tune} /><KnobRow k={KNOBS.amount} tune={tune} />
          {tune.only ? <Txt style={{ fontWeight: '600', marginTop: 18 }}>{`This track sings the ${HARMONIES[tune.only]?.name.toLowerCase() ?? 'harmony'}`}</Txt> : <>
            <View style={[s.knobTop, { marginTop: 18 }]}><Txt style={[u.grow, { fontWeight: '600' }]}>Harmonies</Txt>{tune.voices.length > 0 && <Tap label="Put each harmony on its own track" onPress={st.splitVoices} style={s.small}><Icon name="split" size={14} /><Txt style={{ fontSize: 12, fontWeight: '600' }}>To tracks</Txt></Tap>}</View>
            <View style={[s.wrap, { marginTop: 10 }]}>{Object.entries(HARMONIES).map(([id, h]) => { const active = tune.voices.includes(id), full = !active && tune.voices.length >= MOST_VOICES; return <Tap key={id} label={h.name} on={active} disabled={full} onPress={() => { engine.feel(); st.tune({ voices: toggleVoice(tune, id) }); }} style={[s.chip, active && { backgroundColor: C.brand }]}><Txt style={[s.chipText, active && { color: C.ink }]}>{h.name}</Txt></Tap>; })}</View>
            {tune.voices.length > 0 && <KnobRow k={KNOBS.voicesDb} tune={tune} />}</>}
          {more ? <><KnobRow k={KNOBS.humanize} tune={tune} /><KnobRow k={KNOBS.vibrato} tune={tune} /><KnobRow k={KNOBS.tone} tune={tune} /></> : <Tap label="More controls" onPress={() => setMore(true)} style={s.more}><Txt style={s.chipText}>Humanize, vibrato, voice tone</Txt><Icon name="chev" size={16} /></Tap>}
        </View>
      </ScrollView>
      {keyOpen && <KeySheet onClose={() => setKeyOpen(false)} />}
    </View>
  );
}

// ---- The note editor ----

function NoteEditor({ track, onClose }: { track: Track; onClose: () => void }) {
  const v = useStudio(), st = studio(), [tall, setTall] = useState(0), [chosen, setChosen] = useState<Placed | null>(null), [keyOpen, setKeyOpen] = useState(false), allowed = notesOf(v.project.key), any = !!track.tune?.edits.length;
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
      <View style={s.editTop}><Bare icon="back" label="Back to pitch correction" onPress={onClose} /><Txt lines={1} style={[u.grow, { fontSize: 16, fontWeight: '700' }]}>{track.name}</Txt>
        {any && <Tap label="Reset all notes" onPress={() => { setChosen(null); st.clearNotes(); }} style={s.small}><Txt style={{ fontSize: 13, fontWeight: '600' }}>Reset all</Txt></Tap>}
        <Tap label={`Key of the song: ${keyName(v.project.key)}`} onPress={() => setKeyOpen(true)} style={[s.small, { backgroundColor: C.brandDark }]}><Txt style={{ fontSize: 13, fontWeight: '700', color: C.brand }}>{v.project.key ? keyName(v.project.key) : 'Set key'}</Txt></Tap></View>
      <View style={u.grow} onLayout={(e) => setTall(Math.round(e.nativeEvent.layout.height))}>{tall > 0 && <NoteLane height={tall} chosen={now?.id} onChoose={setChosen} />}</View>
      <View style={s.tools}>
        {now ? <>
          <View style={u.grow}><Txt style={{ fontSize: 17, fontWeight: '800' }}>{now.kept ? 'As sung' : midiName(now.note)}</Txt><Txt style={u.note}>{`Sung ${midiName(now.sung)}${off ? `, ${signed(off)}` : ''}`}</Txt></View>
          <Bare icon="chev" label="One note down" onPress={() => move(-1)} /><Bare icon="up" label="One note up" onPress={() => move(1)} /><Bare icon="split" label="Split the note at the line" onPress={split} />
          <Bare icon="mic" label="Leave it as it was sung" on={now.kept} onPress={() => { engine.feel(); if (now.kept) st.placeNotes(now.asset.id, now.from, now.to, [], 'Reset a note'); else moveNote(now, null, 'Left a note as sung'); }} />
          <Bare icon="undo" label="Reset this note" disabled={!now.edited} onPress={() => { engine.feel(); st.placeNotes(now.asset.id, now.from, now.to, [], 'Reset a note', { from: now.start - 7200, to: now.end + 4800 }); }} />
        </> : <Txt style={{ color: C.soft, flex: 1, textAlign: 'center' }}>{notes.length ? `${notes.length} notes` : v.busy ? '' : 'No notes were heard'}</Txt>}
      </View>
      {keyOpen && <KeySheet onClose={() => setKeyOpen(false)} />}
    </View>
  );
}

const s = StyleSheet.create({
  key: { position: 'absolute', top: 0, borderRadius: 8, alignItems: 'center', justifyContent: 'flex-end', paddingBottom: 8 }, root: { width: 5, height: 5, borderRadius: 3, marginTop: 3 }, wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  rootChip: { width: '14.2%', height: 40, borderRadius: 14, backgroundColor: C.chip, alignItems: 'center', justifyContent: 'center' }, chip: { height: 36, borderRadius: 18, paddingHorizontal: 14, backgroundColor: C.chip, justifyContent: 'center' }, chipText: { fontSize: 13, fontWeight: '600' }, line: { flexDirection: 'row', alignItems: 'center' },
  note: { position: 'absolute', borderRadius: 5, paddingHorizontal: 5, justifyContent: 'center', overflow: 'hidden' }, noteOn: { borderWidth: 2, borderColor: C.white }, heldName: { position: 'absolute', width: 48, height: 32, borderRadius: 11, backgroundColor: C.white, alignItems: 'center', justifyContent: 'center', zIndex: 4 }, names: { position: 'absolute', left: 0, top: 0, bottom: 0, width: NAMES, backgroundColor: 'rgba(0,0,0,0.72)' }, name: { position: 'absolute', left: 6, fontSize: 10, fontWeight: '600', color: C.faint }, playhead: { position: 'absolute', top: 0, bottom: 0, width: 2, backgroundColor: C.white },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, marginVertical: 14 }, keyPill: { height: 38, borderRadius: 19, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: C.glass }, tile: { height: 64, borderRadius: 16, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center' }, tileName: { fontSize: 12, fontWeight: '600', color: C.soft, marginTop: 6, textAlign: 'center' }, count: { position: 'absolute', right: 8, top: 6 },
  about: { color: C.soft, fontSize: 13, paddingHorizontal: 20, marginTop: 12 }, knobTop: { flexDirection: 'row', alignItems: 'center' }, value: { borderRadius: 10, paddingHorizontal: 11, paddingVertical: 5, backgroundColor: C.card }, small: { height: 32, borderRadius: 16, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: C.chip }, more: { height: 44, marginTop: 18, borderRadius: 16, backgroundColor: C.card, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  editTop: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 50, paddingLeft: 4, paddingRight: 12 }, tools: { height: 60, flexDirection: 'row', alignItems: 'center', paddingLeft: 18, paddingRight: 6, backgroundColor: C.card },
});
