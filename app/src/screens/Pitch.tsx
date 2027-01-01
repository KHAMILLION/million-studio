// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, ScrollView, StyleSheet, type LayoutChangeEvent, View, type ScrollViewInstance } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { engine } from '../engine';
import type { Asset, AudioClip, Project, SongKey, Track, Tune } from '../format';
import { Finger } from '../scroll';
import { studio, useStudio, type Inner } from '../studio';
import { editsText, FIRST_LEVEL, HARMONIES, hasLayers, isAdvanced, keyOf, levelWord, midiName, MOST_VOICES, nearestNote, NEW_TUNE, NOTES, notesOf, ROOTS, SCALES, moveSteps, stepsBetween, styleOf, STYLES, toggleVoice, tuned, tuneText, type SungLines, type SungNote } from '../tune';
import { HelpMark } from '../ui/HelpMark';
import { Icon } from '../ui/icons';
import { BigKnob } from '../ui/Knob';
import { KnobDots } from '../ui/KnobDots';
import { Num } from '../ui/Num';
import { useLined } from '../ui/lined';
import { Bare, Button, Dots, Menu, Slider, Tap, Toggle, Txt, u } from '../ui/parts';
import { C, colorOfTrack, tint } from '../ui/theme';
import { RATE } from '../ui/time';
import { Beside, stands } from './Mixer';
import { PanelTop } from './Panels';
import { Pinch, Playhead } from '../ui/song';
import * as sc from '../ui/scene';
import { SongCanvas } from '../ui/SongCanvas';
import { placeName } from '../trail';
import { KeptScroll } from '../ui/keep';
import { fingerX, useScreen } from '../ui/screen';

// Pitch correction. In front: the key, one knob and a style, which is all most
// songs need. Behind "Advanced tuning": every other setting, and every sung
// note as something a finger can move.

// ---- The key of the song. The same two rows here and in the studio settings. ----

/** A row of choices to swipe through. The chosen one is always in sight. */
function Choices({ items, value, faint, onPick, inset, color }: { color: string; items: { id: string; name: string; label: string }[]; value: string; faint?: boolean; onPick: (id: string) => void; inset: number }) {
  const row = useRef<ScrollViewInstance>(null), places = useRef(new Map<string, [number, number]>()), wide = useRef(0), shown = useRef('');
  const show = (animated: boolean) => { const at = places.current.get(value); if (!at || !wide.current || shown.current === value) return; shown.current = value; row.current?.scrollTo({ x: Math.max(0, at[0] + at[1] / 2 - wide.current / 2), animated }); };
  useEffect(() => show(true), [value]);
  return (
    <ScrollView ref={row} horizontal showsHorizontalScrollIndicator={false} onLayout={(e) => { wide.current = e.nativeEvent.layout.width; show(false); }} contentContainerStyle={{ paddingHorizontal: inset, gap: 4 }}>
      {items.map((x) => { const on = x.id === value; return <View key={x.id} onLayout={(e) => { const { x: left, width } = e.nativeEvent.layout; places.current.set(x.id, [left, width]); if (on) show(false); }}><Tap label={x.label} on={on} onPress={() => { engine.feel(); onPick(x.id); }} style={[s.choice, on && { backgroundColor: color }]}><Txt lines={1} style={[s.choiceText, faint && { color: C.faint }, on && { color: C.ink }]}>{x.name}</Txt></Tap></View>; })}
    </ScrollView>
  );
}
/** All keys on top, all scales below. They tune this one track; the key of the whole song is in Settings. */
export function KeyRows({ inset = 12, track }: { inset?: number; track: Track }) {
  const v = useStudio(), st = studio(), color = colorOfTrack(track), key: SongKey = keyOf(v.project, track) ?? { root: 0, scale: 'chromatic' }, all = key.scale === 'chromatic';
  const set = (change: Partial<SongKey>) => { const { notes: _notes, ...rest } = key; st.setKey({ ...rest, ...change }, track.id); };
  return (
    <View style={{ gap: 4 }}>
      <Choices color={color} inset={inset} faint={all} value={all ? '' : String(key.root)} items={ROOTS.map((name, i) => ({ id: String(i), name, label: `Key of ${NOTES[i]}` }))} onPick={(root) => set({ root: Number(root), ...(all || key.scale === 'own' ? { scale: 'major' } : {}) })} />
      <Choices color={color} inset={inset} value={key.scale} items={[...Object.entries(SCALES).map(([id, x]) => ({ id, name: x.name, label: x.name })), ...(key.scale === 'own' ? [{ id: 'own', name: 'Own notes', label: 'Own notes' }] : [])]} onPick={(scale) => { if (scale !== 'own') set({ scale }); }} />
    </View>
  );
}
export function FindKey({ track }: { track?: string }) {
  return <Tap label="Find key" onPress={() => void studio().findKey(track)} style={s.small}><Icon name="wand" size={14} /><Txt style={{ fontSize: 13, fontWeight: '600' }}>Find key</Txt></Tap>;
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

const NAMES = 34;
const NONE: string[] = [];
/** The voice as notes over time. In the panel a small picture to look at, in the editor something to touch. */
function NoteLane({ height, chosen = NONE, several, onChoose, onOpen }: { height: number; chosen?: string[]; /** A tap adds a note or lets it go. */ several?: boolean; onChoose?: (ids: string[]) => void; onOpen?: () => void }) {
  const v = useStudio(), p = v.project, { width } = useScreen(), scale = v.zoom / RATE, middle = width / 2, track = p.tracks.find((t) => t.id === v.trackId), edit = !!onChoose;
  const sung = useSung(p, track), notes = usePlaced(p, track, sung), key = keyOf(p, track), color = colorOfTrack(track), allowed = notesOf(key), [held, setHeld] = useState<{ id: string; notes: Map<string, number> } | null>(null), [box, setBox] = useState<{ from: number; to: number; top: number; bottom: number } | null>(null), off = (key?.cents ?? 0) / 100;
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
  const act = useRef({ v, notes, scale, middle, row, hi, allowed, several, onChoose, onOpen, chosen }); act.current = { v, notes, scale, middle, row, hi, allowed, several, onChoose, onOpen, chosen };
  const hands = useMemo(() => {
    const finger = new Finger(), pinch = new Pinch(); let mode: '' | 'scrub' | 'note' | 'pinch' | 'box' | 'done' = '', from = 0, begin = 0, gliding = false, on: Placed | null = null, steps = 0, x0 = 0, y0 = 0, timer: ReturnType<typeof setTimeout> | null = null, caught: string[] = [];
    const cancel = () => { if (timer) clearTimeout(timer); timer = null; };
    /** The notes that go together: all the chosen ones, or only the one under the finger. */
    const group = (): Placed[] => { const now = act.current; return on && now.chosen.length > 1 && now.chosen.includes(on.id) ? now.notes.filter((n) => now.chosen.includes(n.id)) : on ? [on] : []; };
    const pull = (dx: number, dy: number) => { const now = act.current, a = from + (x0 - now.middle) / now.scale, b = a + dx / now.scale, [l, r] = [Math.min(a, b), Math.max(a, b)], [t, d] = [Math.min(y0, y0 + dy), Math.max(y0, y0 + dy)]; setBox({ from: l, to: r, top: t, bottom: d }); caught = now.notes.filter((n) => { const top = (now.hi - n.note) * now.row; return n.end > l && n.start < r && top + now.row > t && top < d; }).map((n) => n.id); };
    const gap = Pinch.gap;
    return PanResponder.create({
      // The small picture stands in a page that scrolls, so it lets go of a finger that moves up or down.
      onStartShouldSetPanResponder: () => true, onPanResponderTerminationRequest: () => !act.current.onChoose && mode === '', onShouldBlockNativeResponder: () => !!act.current.onChoose,
      onPanResponderGrant: (e) => {
        const now = act.current, x = fingerX(e), at = e.nativeEvent.locationY;
        gliding = studio().grab(); finger.reset(); mode = ''; from = studio().clock.position; on = null; x0 = x; y0 = at; cancel();
        if (gliding || !now.onChoose) return;
        const frame = from + (x - now.middle) / now.scale, near = 8 / now.scale, midi = now.hi + 0.5 - at / now.row, reach = Math.max(1, 22 / now.row);
        on = now.notes.filter((n) => frame > n.start - near && frame < n.end + near && Math.abs(midi - n.note) < reach).sort((a, b) => Math.abs(midi - a.note) - Math.abs(midi - b.note))[0] ?? null;
        // Holding an empty place pulls a frame over the notes, as with clips. Holding a note adds it to the chosen ones.
        timer = setTimeout(() => { if (mode !== '') return; engine.feel('lift'); if (on) { mode = 'done'; const c = act.current.chosen; act.current.onChoose?.(c.includes(on.id) ? c.filter((i) => i !== on!.id) : [...c, on.id]); } else { mode = 'box'; caught = []; pull(1, 1); } }, 380);
      },
      onPanResponderMove: (e, g) => {
        const now = act.current, two = gap(e);
        if (Math.hypot(g.dx, g.dy) > 6 || two) cancel();
        if (mode === 'box') { pull(g.dx, g.dy); return; }
        if (mode === 'done') return;
        if (two && mode !== 'note') { if (mode !== 'pinch') { mode = 'pinch'; pinch.start(two); } else pinch.move(two); return; }
        if (mode === '' && Math.hypot(g.dx, g.dy) > 6) {
          if (on && Math.abs(g.dy) > Math.abs(g.dx)) { mode = 'note'; steps = 0; engine.feel('lift'); if (!now.chosen.includes(on.id)) now.onChoose?.([on.id]); setHeld({ id: on.id, notes: new Map(group().map((n) => [n.id, n.note])) }); } else if (now.onChoose || Math.abs(g.dx) > Math.abs(g.dy)) { mode = 'scrub'; begin = g.dx; }
        }
        if (mode === 'scrub') { finger.add(g.dx); studio().drag(from - (g.dx - begin) / now.scale, finger.speed()); }
        if (mode === 'note' && on) {
          // With snap on a note goes from one note of the key to the next, without it to any.
          const raw = on.note - g.dy / now.row, to = Math.max(12, Math.min(115, now.v.snap ? nearestNote(now.allowed, raw) : Math.round(raw)));
          const by = now.v.snap ? stepsBetween(now.allowed, on.note, to) : to - Math.round(on.note);
          if (by !== steps) { steps = by; engine.feel(); setHeld({ id: on.id, notes: new Map(group().map((n) => [n.id, moveSteps(now.allowed, n.note, by, now.v.snap)])) }); }
        }
      },
      onPanResponderRelease: () => {
        const st = studio();
        cancel();
        if (mode === 'scrub') { st.fling(finger.speed()); return; }
        if (mode === 'pinch') pinch.end();
        st.letGo();
        if (mode === 'box') { setBox(null); act.current.onChoose?.(caught); return; }
        if (mode === 'note' && on) { if (steps) shiftNotes(group(), act.current.allowed, steps, act.current.v.snap); setHeld(null); return; }
        if (mode === '' && !gliding) act.current.onOpen?.();
        if (mode !== '' || gliding) return;
        const { chosen: c, several: more } = act.current;
        act.current.onChoose?.(more ? (!on ? c : c.includes(on.id) ? c.filter((i) => i !== on!.id) : [...c, on.id]) : on && !(c.length === 1 && c[0] === on.id) ? [on.id] : []);
      },
      onPanResponderTerminate: () => { cancel(); if (mode === 'pinch') pinch.end(); studio().letGo(); setHeld(null); setBox(null); },
    }).panHandlers;
  }, []);
  const rows = []; for (let n = lo; n <= hi; n++) { const at = ((n % 12) + 12) % 12, inKey = allowed.includes(at); rows.push(<View key={n} style={{ position: 'absolute', left: 0, right: 0, top: y(n), height: Math.max(1, row - 1), backgroundColor: inKey ? '#101410' : '#060706' }} />); }
  const live = track ? tuned(track) : false, clips = (track?.clips ?? []).filter((c): c is AudioClip => c.type === 'audio' && sung.has(c.asset));
  // What was sung, once for each sound, and never again while a note is moved.
  const curves = useMemo(() => [...sung].flatMap(([id, x]) => [`${id}/sung\t${x.sung.map(Math.round).join()}`, `${id}/result\t${x.result.map(Math.round).join()}`]).join('\n'), [sung]);
  const look = sc.scene(
    notes.map((n) => { const mine = !!held?.notes.has(n.id), note = held?.notes.get(n.id) ?? n.note; return sc.piece({ from: n.start, to: n.end, y: y(note) + 1, h: Math.max(4, row - 3), round: 4, color: n.kept ? '#3A3F3A' : n.edited || mine ? color : live ? tint(color, 0.36) : '#2B2F2B', line: chosen.includes(n.id) ? C.white : undefined, thick: 2 }); }),
    clips.flatMap((c) => { const by = c.startFrame - c.sourceStartFrame, end = c.startFrame + c.lengthFrames; return [sc.tune(`${c.asset}/sung`, by, c.startFrame, end, hi + off, row, '#FFFFFF8C', 1.3), live && sc.tune(`${c.asset}/result`, by, c.startFrame, end, hi + off, row, C.white, 2.2)]; }),
    held && notes.filter((n) => n.id === held.id).map((n) => { const note = held.notes.get(n.id) ?? n.note; return sc.tag((n.start + n.end) / 2, Math.max(2, y(note) - 40), 48, 28, midiName(note)); }),
    box && sc.piece({ from: box.from, to: box.to, y: box.top, h: box.bottom - box.top, color: sc.clear(C.brand, 0.14), line: C.brand }),
    sc.glow(C.brand),
  );
  return (
    <View style={{ height, overflow: 'hidden', backgroundColor: C.black }} {...hands} accessible={!edit} accessibilityLabel="What was sung, and what it becomes">
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>{rows}</View>
      <SongCanvas style={StyleSheet.absoluteFill} scene={look} curves={curves} />
      {edit && <View pointerEvents="none" style={s.names}>{Array.from({ length: hi - lo + 1 }, (_, i) => hi - i).filter((n) => row > 11 || n % 12 === (key?.root ?? 0)).map((n) => { const at = ((n % 12) + 12) % 12, inKey = allowed.includes(at); return <Txt key={n} style={[s.name, { top: y(n), height: row, lineHeight: row }, inKey && { color: C.white }, key?.root === at && { color, fontWeight: '800' }]}>{midiName(n)}</Txt>; })}</View>}
      <Playhead needed={false} top={false} />
    </View>
  );
}
/** Moves several notes by the same number of steps, as one change. */
function shiftNotes(list: Placed[], allowed: number[], steps: number, snap: boolean): void {
  if (!list.length) return;
  studio().placeMany(list.map((n) => ({ asset: n.asset.id, from: n.from, to: n.to, note: moveSteps(allowed, n.kept ? n.sung : n.note, steps, snap) })), list.length > 1 ? `Moved ${list.length} notes` : 'Moved a note', { from: Math.min(...list.map((n) => n.start)) - 7200, to: Math.max(...list.map((n) => n.end)) + 4800 });
}

// ---- The panel ----

// A small drawing of what each style does.
export const wave = (f: (x: number) => number, step = 1) => { let d = ''; for (let x = 0; x <= 32; x += step) d += `${d ? 'L' : 'M'}${x + 2} ${f(x / 32).toFixed(1)}`; return d; };
const stairs = (list: number[], w = 32 / list.length) => list.map((y, i) => `${i ? 'V' : 'M2 '}${y}H${(2 + (i + 1) * w).toFixed(1)}`).join('');
const up = (x: number) => 18 - 7 * Math.sin(x * 6.3), PICTURES: Record<string, string> = {
  classic: wave(up), hard: stairs([24, 24, 12, 12, 28, 28, 18, 8]), deep: wave((x) => 12 - 4 * Math.sin(x * 6.3)) + wave((x) => 27 - 5 * Math.sin(x * 6.3)), duet: wave((x) => up(x) - 5) + wave((x) => up(x) + 5), choir: [-11, -4, 4, 11].map((o) => wave((x) => up(x) * 0.5 + 9 + o)).join(''), robot: stairs([10, 26, 10, 26, 10, 26, 10, 26]), high: wave((x) => 16 - 8 * Math.sin(x * 25)),
};
const signed = (x: number, digits = 0) => `${x > 0 ? '+' : x < 0 ? '-' : ''}${Math.abs(x).toFixed(digits)}`;

export function PitchPanel() {
  const v = useStudio(), st = studio(), track = v.project.tracks.find((t) => t.id === v.trackId), page = v.inner, beside = stands(v), { wide: flat } = useScreen(), setPage = (inner: Inner) => st.set({ inner }), [tall, setTall] = useState(0), level = useLined(track, 'tune/level', track?.tune?.level ?? NEW_TUNE.level);
  if (!track || track.role === 'beat' || track.type !== 'audio') {
    const voices = v.project.tracks.filter((t) => t.role !== 'beat' && t.type === 'audio');
    return <View style={u.grow}><PanelTop title="Pitch" /><View style={{ padding: 20, gap: 10 }}><Txt style={{ fontSize: 19, fontWeight: '700', marginBottom: 6 }}>{voices.length ? 'Choose a voice' : 'Add a voice first'}</Txt>{voices.map((t) => <Button key={t.id} label={t.name} icon="mic" onPress={() => st.set({ trackId: t.id })} />)}</View></View>;
  }
  const on = tuned(track), style = styleOf(track.tune);
  if (page === 'notes' && track.clips.length > 0) return <NoteEditor track={track} onClose={st.back} />;
  if (page) return <Advanced track={track} onClose={st.back} onNotes={() => setPage('notes')} />;
  const start = (change: Partial<Tune>) => { if (track.tune) st.tune(change); else void st.tuneStyle('classic', change); };
  return (
    <View style={u.grow}>
      <PanelTop title={track.name} right={<>{on && <View style={{ marginRight: 4 }}><KnobDots name="Tuning" track={track.id} target="tune/level" note="In percent, from 0 to 100" text={String(Math.round(level * 100))} read={(n) => Math.max(0, Math.min(1, n / 100))} onSet={(n) => st.tune({ level: n })} noReset /></View>}<Toggle color={colorOfTrack(track)} label="Pitch correction" value={on} onChange={(x) => start({ on: x })} /></>} />
      {/* The knob takes the room the rest leaves, so nothing has to be scrolled to. */}
      <Beside>
      {(() => {
        const keys = <View style={s.keys}><KeyRows track={track} /></View>;
        const knob = <View style={beside && !flat && { paddingTop: 38 }}>{tall > 0 && <BigKnob color={colorOfTrack(track)} label="Tuning" word={levelWord} rest={FIRST_LEVEL} size={flat ? Math.max(96, Math.min(188, tall - 76)) : Math.max(96, Math.min(188, tall - 306 - (beside ? 34 : 0)))} value={level} on={on} onChange={(level) => { if (track.tune) st.tune({ level }, true); }} onDone={(level) => start({ level })} />}{!flat && <View style={s.find}><FindKey track={track.id} /></View>}</View>;
        const styles = <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ paddingHorizontal: 10 }}>
            {STYLES.map((x) => { const active = on && x.id === style.id; return <Tap key={x.id} label={x.name} on={active} onPress={() => { engine.feel(); if (active) st.tune({ on: false }); else void st.tuneStyle(x.id); }} style={{ width: 80, alignItems: 'center' }}><View style={[s.disc, active && { backgroundColor: colorOfTrack(track) }]}><Svg width={32} height={32} viewBox="0 0 36 36"><Path d={PICTURES[x.id]} stroke={active ? C.ink : C.white} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" fill="none" /></Svg></View><Txt lines={1} style={[s.discName, active && { color: C.white }]}>{x.name}</Txt></Tap>; })}
          </ScrollView>;
        const more = <Tap label="Advanced tuning" onPress={() => setPage('advanced')} style={[s.more, flat && { flex: 1, height: 38, marginHorizontal: 0 }]}><Icon name="mixer" size={17} /><Txt style={{ fontSize: 14, fontWeight: '600' }}>Advanced tuning</Txt>{isAdvanced(track.tune) && <View style={s.changed} />}</Tap>;
        const size = (e: LayoutChangeEvent) => setTall(Math.round(e.nativeEvent.layout.height));
        return flat ? <View onLayout={size} style={{ flex: 1, flexDirection: 'row', alignItems: 'center' }}><View style={{ width: 226 }}>{knob}</View><ScrollView style={u.grow} contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', gap: 10, paddingBottom: 6 }}>{keys}{styles}<View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12 }}>{more}<FindKey track={track.id} /></View></ScrollView></View>
          : <ScrollView onLayout={size} contentContainerStyle={{ flexGrow: 1, paddingBottom: 10 }}>{keys}<View style={{ flexGrow: 1, justifyContent: 'space-evenly', gap: 14, paddingTop: 12 }}>{knob}{styles}{more}</View></ScrollView>;
      })()}
      </Beside>
    </View>
  );
}

// ---- Advanced tuning ----

interface Knob { key: 'amount' | 'humanize' | 'vibrato' | 'tone' | 'voicesDb'; name: string; note: string; to: (v: number) => number; back: (x: number) => number; show: (v: number) => string; rest?: number; from?: number; /** From what is typed, and what it asks for. */ typed: number; ask: string }
const pc = (v: number) => `${Math.round(v * 100)}%`, KNOBS: Record<Knob['key'], Knob> = {
  amount: { key: 'amount', name: 'Strength', note: 'How far each note goes to its place', to: (v) => v, back: (x) => Math.round(x * 100) / 100, show: pc, typed: 100, ask: 'In percent, from 0 to 100' },
  humanize: { key: 'humanize', name: 'Humanize', note: 'Leaves long notes alive', to: (v) => v, back: (x) => Math.round(x * 100) / 100, show: pc, typed: 100, ask: 'In percent, from 0 to 100' },
  vibrato: { key: 'vibrato', name: 'Vibrato', note: 'Added on long notes', to: (v) => v / 100, back: (x) => Math.round(x * 100), show: (v) => (v ? `${Math.round(v)} cents` : 'Off'), typed: 1, ask: 'In cents, from 0 to 100' },
  tone: { key: 'tone', name: 'Voice tone', note: 'Deeper or brighter, on the same note', to: (v) => (v + 6) / 12, back: (x) => Math.round((x * 12 - 6) * 10) / 10, show: (v) => (Math.abs(v) < 0.05 ? 'Yours' : signed(v, 1)), rest: 0.5, from: 0.5, typed: 1, ask: 'From -6 (deeper) to 6 (brighter)' },
  voicesDb: { key: 'voicesDb', name: 'Harmony volume', note: 'Against your voice', to: (v) => (v + 24) / 36, back: (x) => Math.round((x * 36 - 24) * 10) / 10, show: (v) => `${signed(v, 1)} dB`, rest: 24 / 36, from: 24 / 36, typed: 1, ask: 'In dB, from -24 to 12' },
};
function KnobRow({ k, track }: { k: Knob; track: Track }) {
  const own = useLined(track, `tune/${k.key}`, (track.tune ?? NEW_TUNE)[k.key]), [live, setLive] = useState<number | null>(null), st = studio(), value = live ?? own;
  return (
    <View style={{ marginTop: 14 }}><View style={s.knobTop}><View style={u.grow}><Txt style={{ fontWeight: '600' }}>{k.name}</Txt><Txt style={u.note}>{k.note}</Txt></View><Num name={k.name} show={k.show(value)} text={String(Math.round(own * k.typed * 10) / 10)} note={k.ask} onSet={(n) => st.tune({ [k.key]: k.back(Math.max(0, Math.min(1, k.to(n / k.typed)))) })} /><View style={{ marginRight: -14, marginVertical: -8 }}><KnobDots name={k.name} track={track.tune?.on ? track.id : undefined} target={`tune/${k.key}`} note={k.ask} text={String(Math.round(own * k.typed * 10) / 10)} read={(n) => k.back(Math.max(0, Math.min(1, k.to(n / k.typed))))} onSet={(n) => st.tune({ [k.key]: n })} onReset={own === NEW_TUNE[k.key] ? undefined : () => st.tune({ [k.key]: NEW_TUNE[k.key] })} /></View></View>
      <Slider calm label={k.name} value={k.to(own)} text={k.show(value)} color={colorOfTrack(track)} rest={k.rest ?? k.to(NEW_TUNE[k.key])} from={k.from} onChange={(x) => { const n = k.back(x); setLive(n); st.tune({ [k.key]: n }, true); }} onDone={(x) => { setLive(null); st.tune({ [k.key]: k.back(x) }); }} /></View>
  );
}
function Advanced({ track, onClose, onNotes }: { track: Track; onClose: () => void; onNotes: () => void }) {
  const st = studio(), { height } = useScreen(), tune = track.tune ?? NEW_TUNE, on = tuned(track), has = track.clips.length > 0, { amount, humanize, vibrato, tone, voicesDb } = NEW_TUNE;
  return (
    <View style={u.grow}>
      <View style={s.editTop}><Bare icon="back" label="Back to pitch correction" onPress={onClose} /><Txt lines={1} style={[u.grow, { fontSize: 16, fontWeight: '700' }]}>Advanced tuning</Txt><HelpMark id="tuning" />
        {isAdvanced(track.tune) && <Tap label="Reset advanced tuning" onPress={() => { engine.feel(); st.tune({ amount, humanize, vibrato, tone, voicesDb, voices: [] }); }} style={s.small}><Txt style={{ fontSize: 13, fontWeight: '600' }}>Reset</Txt></Tap>}
        {has && <Tap label="Edit notes" onPress={onNotes} style={s.small}><Icon name="pen" size={14} /><Txt style={{ fontSize: 13, fontWeight: '600' }}>Notes</Txt></Tap>}</View>
      <KeptScroll id={`${placeName(st.view)}${track.id}/`} contentContainerStyle={{ paddingBottom: 24 }}>
        {has && <NoteLane height={Math.round(Math.max(96, Math.min(150, height * 0.17)))} onOpen={onNotes} />}
        <View style={[{ paddingHorizontal: 20 }, !on && u.off]} pointerEvents={on ? 'auto' : 'none'}>
          <KnobRow k={KNOBS.amount} track={track} /><KnobRow k={KNOBS.humanize} track={track} /><KnobRow k={KNOBS.vibrato} track={track} /><KnobRow k={KNOBS.tone} track={track} />
          {!tune.only && <>
            <View style={[s.knobTop, { marginTop: 18, minHeight: 32 }]}><Txt style={[u.grow, { fontWeight: '600' }]}>Harmonies</Txt>{hasLayers(tune) && <Tap label="Put each voice on its own track" onPress={st.splitVoices} style={s.small}><Icon name="split" size={14} /><Txt style={{ fontSize: 12, fontWeight: '600' }}>To tracks</Txt></Tap>}</View>
            <View style={[s.wrap, { marginTop: 10 }]}>{Object.entries(HARMONIES).map(([id, h]) => { const active = tune.voices.includes(id), full = !active && tune.voices.length >= MOST_VOICES; return <Tap key={id} label={h.name} on={active} disabled={full} onPress={() => { engine.feel(); st.tune({ voices: toggleVoice(tune, id) }); }} style={[s.chip, active && { backgroundColor: colorOfTrack(track) }]}><Txt style={[s.chipText, active && { color: C.ink }]}>{h.name}</Txt></Tap>; })}</View>
            {hasLayers(tune) && <KnobRow k={KNOBS.voicesDb} track={track} />}</>}
        </View>
      </KeptScroll>
    </View>
  );
}

// ---- The note editor ----

function NoteEditor({ track, onClose }: { track: Track; onClose: () => void }) {
  const v = useStudio(), st = studio(), [tall, setTall] = useState(0), [chosen, setChosen] = useState<string[]>([]), [several, setSeveral] = useState(false), [menu, setMenu] = useState(false), allowed = notesOf(keyOf(v.project, track)), any = !!track.tune?.edits.length;
  const sung = useSung(v.project, track), notes = usePlaced(v.project, track, sung), all = notes.filter((n) => chosen.includes(n.id)), now = all.length === 1 ? all[0] : null;
  // A split changes where notes begin, so the one that lies there now takes the place of the one that is gone.
  useEffect(() => { if (chosen.length && notes.length && !all.length) { const [clip, at] = [chosen[0].slice(0, chosen[0].lastIndexOf('/')), Number(chosen[0].slice(chosen[0].lastIndexOf('/') + 1))], near = notes.find((n) => n.clip.id === clip && Math.abs(n.from - at) < 2400); setChosen(near ? [near.id] : []); } }, [notes]);
  const move = (way: number) => { if (!all.length) return; engine.feel(); shiftNotes(all, allowed, way, v.snap); };
  const leave = () => { engine.feel(); const kept = all.every((n) => n.kept); st.placeMany(all.map((n) => ({ asset: n.asset.id, from: n.from, to: n.to, note: null, reset: kept })), kept ? 'Reset notes' : all.length > 1 ? 'Left notes as sung' : 'Left a note as sung', hearing(all)); };
  const reset = () => { engine.feel(); st.placeMany(all.map((n) => ({ asset: n.asset.id, from: n.from, to: n.to, note: null, reset: true })), all.length > 1 ? 'Reset notes' : 'Reset a note', hearing(all)); };
  const hearing = (list: Placed[]) => ({ from: Math.min(...list.map((n) => n.start)) - 7200, to: Math.max(...list.map((n) => n.end)) + 4800 });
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
        <HelpMark id="notes" /><Dots label="Options for the notes" onPress={() => setMenu(true)} />
        <Menu pop onClose={() => setMenu(false)} items={menu ? [{ label: 'Reset all notes', icon: 'undo', disabled: !any, onPress: () => { setChosen([]); st.clearNotes(); } }, { label: 'Choose several notes', note: 'Or hold an empty place and pull a frame', icon: 'transpose', on: several, line: true, onPress: () => setSeveral(!several) }, { label: 'Choose all notes', icon: 'check', disabled: !notes.length, onPress: () => setChosen(notes.map((n) => n.id)) }] : null} /></View>
      <View style={u.grow} onLayout={(e) => setTall(Math.round(e.nativeEvent.layout.height))}>{tall > 0 && <NoteLane height={tall} chosen={chosen} several={several} onChoose={setChosen} />}</View>
      <View style={s.tools}>
        {all.length ? <>
          <View style={u.grow}>{now ? <><Txt style={{ fontSize: 17, fontWeight: '800' }}>{now.kept ? 'As sung' : midiName(now.note)}</Txt><Txt style={u.note}>{`Sung ${midiName(now.sung)}${off ? `, ${signed(off)}` : ''}`}</Txt></> : <><Txt style={{ fontSize: 17, fontWeight: '800' }}>{`${all.length} notes`}</Txt><Txt lines={1} style={u.note}>They move together</Txt></>}</View>
          <Bare icon="chev" label={now ? 'One note down' : 'All one note down'} onPress={() => move(-1)} /><Bare icon="up" label={now ? 'One note up' : 'All one note up'} onPress={() => move(1)} />{now && <Bare icon="split" label="Split the note at the line" onPress={split} />}
          <Bare icon="mic" label={now ? 'Leave it as it was sung' : 'Leave them as they were sung'} on={all.every((n) => n.kept)} onPress={leave} />
          <Bare icon="undo" label={now ? 'Reset this note' : 'Reset these notes'} disabled={!all.some((n) => n.edited)} onPress={reset} />
          {(several || !now) && <Bare icon="x" label="Choose none" onPress={() => { setChosen([]); setSeveral(false); }} />}
        </> : <Txt style={{ color: C.soft, flex: 1, textAlign: 'center' }}>{notes.length ? `${notes.length} notes` : v.busy ? '' : 'No notes were heard'}</Txt>}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  choice: { height: 40, minWidth: 44, borderRadius: 12, paddingHorizontal: 13, alignItems: 'center', justifyContent: 'center' }, choiceText: { fontSize: 14, fontWeight: '600', color: C.soft }, keys: { marginHorizontal: 12, paddingVertical: 8, borderRadius: 16, backgroundColor: C.card, overflow: 'hidden' }, find: { position: 'absolute', right: 14, top: 0 }, disc: { width: 52, height: 52, borderRadius: 26, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center' }, discName: { fontSize: 12, fontWeight: '600', color: C.soft, marginTop: 6, textAlign: 'center' }, changed: { width: 7, height: 7, borderRadius: 4, backgroundColor: C.brand },
  chip: { height: 36, borderRadius: 18, paddingHorizontal: 14, backgroundColor: C.chip, justifyContent: 'center' }, chipText: { fontSize: 13, fontWeight: '600' }, line: { flexDirection: 'row', alignItems: 'center' },
  note: { position: 'absolute', borderRadius: 5, paddingHorizontal: 5, justifyContent: 'center', overflow: 'hidden' }, noteOn: { borderWidth: 2, borderColor: C.white }, heldName: { position: 'absolute', width: 48, height: 32, borderRadius: 11, backgroundColor: C.white, alignItems: 'center', justifyContent: 'center', zIndex: 4 }, names: { position: 'absolute', left: 0, top: 0, bottom: 0, width: NAMES, backgroundColor: 'rgba(0,0,0,0.72)' }, name: { position: 'absolute', left: 6, fontSize: 10, fontWeight: '600', color: C.faint }, playhead: { position: 'absolute', top: 0, bottom: 0, width: 2, backgroundColor: C.white },
  knobTop: { flexDirection: 'row', alignItems: 'center' }, value: { borderRadius: 10, paddingHorizontal: 11, paddingVertical: 5, backgroundColor: C.card }, small: { height: 32, borderRadius: 16, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: C.chip }, more: { height: 44, marginHorizontal: 16, borderRadius: 22, backgroundColor: C.card, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  editTop: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 50, paddingLeft: 4, paddingRight: 12 }, tools: { height: 60, flexDirection: 'row', alignItems: 'center', paddingLeft: 18, paddingRight: 6, backgroundColor: C.card },
});
