// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, PanResponder, StyleSheet, useWindowDimensions, View } from 'react-native';

import { framesPerBeat, snapLine } from '../edit';
import { engine } from '../engine';
import type { SongPart } from '../format';
import { Finger } from '../scroll';
import { kindOfPart, movePart, PART_NAMES, partEnd, partName, partsOf, removePart, renamePart, setPart } from '../sections';
import { studio, useStudio } from '../studio';
import { anchorAt, AskName, Menu, Txt, type MenuItem } from '../ui/parts';
import { useSongMotion } from '../ui/song';
import { C, shade } from '../ui/theme';
import { clockText, RATE } from '../ui/time';

// The parts of the song under the ruler: Intro, Verse, Chorus. They are handled
// like clips: a tap chooses one, a chosen one goes with the finger and has ends
// to pull, holding lifts any of them. Two quick taps go to its beginning, and a
// chosen one opens its menu with another tap. Without parts there is nothing.

export const PARTS = 22;
type Mode = '' | 'left' | 'right' | 'move' | 'scrub' | 'done';
const END = 20; // how close to an end of the chosen part a finger pulls it

export function PartStrip() {
  const v = useStudio(), st = studio(), { width } = useWindowDimensions(), scale = v.zoom / RATE, m = useSongMotion(scale, width), middle = width / 2, p = v.project, [menu, setMenu] = useState(''), [chosen, setChosen] = useState(''), [held, setHeld] = useState<{ id: string; start: number; end: number } | null>(null);
  const shown = held ? setPart(p, held.id, held.start, held.end) : p, act = useRef({ p, scale, middle, chosen }); act.current = { p, scale, middle, chosen };
  // A clip that is chosen takes over.
  useEffect(() => { if (v.regionId || v.many.length) setChosen(''); }, [v.regionId, v.many.length]);
  const hands = useMemo(() => {
    let mode: Mode = '', part: SongPart | null = null, from = 0, begin = 0, now = { start: 0, end: 0 }, gliding = false, timer: ReturnType<typeof setTimeout> | null = null, later: ReturnType<typeof setTimeout> | null = null, tapped = { id: '', at: 0 }, want: Mode = '';
    const finger = new Finger(), cancel = () => { if (timer) clearTimeout(timer); timer = null; }, still = () => st.view.mode === 'recording';
    const line = (f: number) => { const a = act.current; return st.view.snap ? snapLine(a.p, f, a.scale) : Math.max(0, f); };
    const lift = (to: Mode) => { cancel(); mode = to; engine.feel('lift'); setChosen(part!.id); st.set({ regionId: '', many: [] }); now = { start: part!.startFrame, end: partEnd(part!) }; setHeld({ id: part!.id, ...now }); };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true, onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        const a = act.current, { pageX, pageY } = e.nativeEvent, all = partsOf(a.p); mode = ''; want = ''; finger.reset(); gliding = st.grab(); from = st.clock.position;
        const at = from + (pageX - a.middle) / a.scale, near = END / a.scale, mine = all.find((x) => x.id === a.chosen), inner = mine ? Math.min(near, mine.lengthFrames / 3.5) : 0;
        part = mine && at > mine.startFrame - near && at < partEnd(mine) + near ? mine : all.find((x) => at >= x.startFrame && at < partEnd(x)) ?? null;
        if (part && part === mine) want = at < mine.startFrame + inner ? 'left' : at > partEnd(mine) - inner ? 'right' : 'move';
        if (part && !gliding && !still()) timer = setTimeout(() => { if (mode === '') lift('move'); }, 320);
        begin = 0; anchorAt(pageX, pageY);
      },
      onPanResponderMove: (_, g) => {
        const a = act.current, by = g.dx / a.scale;
        if (mode === '' && Math.abs(g.dx) > 5) { if (part && want && !still()) lift(want); else { cancel(); mode = 'scrub'; begin = g.dx; } }
        if (mode === 'scrub') { finger.add(g.dx); st.drag(from - (g.dx - begin) / a.scale, finger.speed()); return; }
        if (!part || mode === '' || mode === 'done') return;
        const old = { start: part.startFrame, end: partEnd(part) }, least = framesPerBeat(a.p);
        const next = mode === 'left' ? { start: Math.min(old.end - least, line(old.start + by)), end: old.end } : mode === 'right' ? { start: old.start, end: Math.max(old.start + least, line(old.end + by)) } : { start: line(old.start + by), end: line(old.start + by) + old.end - old.start };
        if (next.start === now.start && next.end === now.end) return;
        if (st.view.snap) engine.feel();
        now = next; setHeld({ id: part.id, ...next });
      },
      onPanResponderRelease: () => {
        cancel(); setHeld(null);
        if (mode === 'scrub') { st.fling(finger.speed()); return; }
        st.letGo();
        if (mode !== '' && part) { if (now.start !== part.startFrame || now.end !== partEnd(part)) st.parts(setPart(act.current.p, part.id, now.start, now.end), mode === 'move' ? 'Moved a part' : 'Changed a part'); return; }
        if (gliding) return;
        if (!part) { setChosen(''); return; }
        const id = part.id, twice = tapped.id === id && Date.now() - tapped.at < 320, was = act.current.chosen === id;
        engine.feel(); if (later) clearTimeout(later); later = null;
        tapped = twice ? { id: '', at: 0 } : { id, at: Date.now() };
        if (twice) { st.seek(part.startFrame); return; }
        setChosen(id); st.set({ regionId: '', many: [] });
        // It waits a moment, in case a second tap follows.
        if (was && !still()) later = setTimeout(() => setMenu(id), 330);
      },
      onPanResponderTerminate: () => { cancel(); setHeld(null); st.letGo(); },
    }).panHandlers;
  }, []);
  return (
    <View style={s.strip} {...hands} accessible accessibilityLabel={`Song parts: ${partsOf(p).map((x) => x.name).join(', ')}`}>
      <Animated.View pointerEvents="none" style={{ position: 'absolute', left: middle, top: 0, transform: [{ translateX: m.x }] }}>
        {[...partsOf(shown)].sort((a, b) => Number(a.id === held?.id) - Number(b.id === held?.id)).map((x) => { const left = Math.max(m.from, x.startFrame * scale), right = Math.min(m.to, partEnd(x) * scale) - 1, wide = right - left, look = shade(kindOfPart(x.name)), on = x.id === chosen; if (wide <= 0) return null;
          return <View key={x.id} style={{ position: 'absolute', left, width: Math.max(3, wide), height: PARTS - 2, borderRadius: 5, overflow: 'hidden', backgroundColor: look.bg, justifyContent: 'center', ...(on ? { borderWidth: 1.5, borderColor: C.white } : {}) }}>
            {wide > 18 && <Txt lines={1} style={{ fontSize: 11, fontWeight: '700', color: look.ink, paddingHorizontal: on && wide > 40 ? 11 : 6 }}>{x.name}</Txt>}
            {on && wide > 26 && <><View style={[s.end, { left: 3, backgroundColor: look.ink }]} /><View style={[s.end, { right: 3, backgroundColor: look.ink }]} /></>}
          </View>; })}
      </Animated.View>
      <PartMenu id={menu} onClose={() => setMenu('')} />
    </View>
  );
}
const kinds = (pick: (name: string) => void, own: () => void, now = ''): MenuItem[] => [...PART_NAMES.map((name) => ({ label: name, dot: shade(name).bg, on: name === now, onPress: () => pick(name) })), { label: 'Other name', icon: 'pen' as const, line: true, onPress: own }];
/** What can be done with one part. */
function PartMenu({ id, onClose }: { id: string; onClose: () => void }) {
  const v = useStudio(), st = studio(), p = v.project, [last, setLast] = useState(''), [page, setPage] = useState(false), [own, setOwn] = useState<string | null>(null), x = partsOf(p).find((q) => q.id === (id || last));
  if (!x) return null;
  const rename = (name: string) => st.parts(renamePart(st.view.project, x.id, name), 'Renamed a part');
  return <>
    <Menu pop title={x.name} onClose={onClose} items={id ? [
      { label: 'Name', icon: 'pen', more: true, onPress: () => { setLast(x.id); setPage(true); } },
      { label: 'Loop this part', icon: 'loop', onPress: () => st.loopPart(x.id) },
      { label: 'Begin at the line', icon: 'shift', disabled: v.mode === 'recording', onPress: () => st.parts(movePart(p, x.id, v.snap ? snapLine(p, st.clock.position, v.zoom / RATE) : st.clock.position), 'Moved a part') },
      { label: 'Remove', icon: 'trash', danger: true, line: true, onPress: () => st.parts(removePart(p, x.id), 'Removed a part') },
    ] : null} />
    <Menu pop title={x.name} onClose={() => setPage(false)} items={page ? kinds((n) => rename(partName(removePart(p, x.id), n)), () => setOwn(x.name), kindOfPart(x.name)) : null} />
    <AskName title="Name of the part" action="Save" value={own} onClose={() => setOwn(null)} onDone={rename} />
  </>;
}
/** The parts to go to, and a new one, which stands beside the last. `at` is where the first one begins: the line, or a place that was held on the ruler. */
export function PartsMenu({ open, at, onClose }: { open: boolean; at?: number; onClose: () => void }) {
  const v = useStudio(), st = studio(), p = v.project, all = partsOf(p), [adding, setAdding] = useState(false), [own, setOwn] = useState<string | null>(null), place = useRef(0);
  if (open) place.current = at ?? st.clock.position;
  const add = kinds((n) => st.addPart(n, place.current), () => setOwn('')), here = 'New part';
  return <>
    <Menu pop title={all.length && at === undefined ? 'Song parts' : here} onClose={onClose} items={open ? (all.length && at === undefined ? [...all.map((x) => ({ label: x.name, dot: shade(kindOfPart(x.name)).bg, value: clockText(x.startFrame).replace(/\.\d$/, ''), onPress: () => st.seek(x.startFrame) })), { label: here, icon: 'plus' as const, line: true, more: true, onPress: () => setAdding(true) }] : add) : null} />
    <Menu key="add" pop title={here} onClose={() => setAdding(false)} items={adding ? add : null} />
    <AskName title="Name of the part" action="Add" value={own} onClose={() => setOwn(null)} onDone={(n) => st.addPart(n, place.current)} />
  </>;
}

const s = StyleSheet.create({ strip: { height: PARTS, overflow: 'hidden', backgroundColor: C.black }, end: { position: 'absolute', top: 4, bottom: 4, width: 2.5, borderRadius: 2, opacity: 0.6 } });
