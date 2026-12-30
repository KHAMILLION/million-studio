// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useMemo, useRef, useState } from 'react';
import { Animated, PanResponder, StyleSheet, useWindowDimensions, View } from 'react-native';

import { framesPerBar, snapFrame } from '../edit';
import { engine } from '../engine';
import type { SongPart } from '../format';
import { Finger } from '../scroll';
import { kindOfPart, movePart, PART_NAMES, partEnd, partName, partsOf, removePart, renamePart } from '../sections';
import { studio, useStudio } from '../studio';
import { anchorAt, AskName, Menu, Txt, type MenuItem } from '../ui/parts';
import { useSongMotion } from '../ui/song';
import { C, shade } from '../ui/theme';
import { clockText, RATE } from '../ui/time';

// The parts of the song under the ruler: Intro, Verse, Chorus. A tap goes
// there, holding one opens what can be done with it, and its beginning can be
// pulled to another bar. Without parts there is nothing to see.

export const PARTS = 22;

export function PartStrip() {
  const v = useStudio(), st = studio(), { width } = useWindowDimensions(), scale = v.zoom / RATE, m = useSongMotion(scale, width), middle = width / 2, p = v.project, [menu, setMenu] = useState(''), [held, setHeld] = useState<{ id: string; at: number } | null>(null);
  const shown = held ? movePart(p, held.id, held.at) : p, act = useRef({ p, scale, middle }); act.current = { p, scale, middle };
  const hands = useMemo(() => {
    let mode: '' | 'edge' | 'scrub' | 'done' = '', part: SongPart | null = null, edge = false, from = 0, at = 0, begin = 0, to = 0, gliding = false, timer: ReturnType<typeof setTimeout> | null = null;
    const finger = new Finger(), cancel = () => { if (timer) clearTimeout(timer); timer = null; };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true, onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        const a = act.current, { pageX, pageY } = e.nativeEvent; mode = ''; finger.reset(); gliding = st.grab(); from = st.clock.position; at = from + (e.nativeEvent.locationX - a.middle) / a.scale;
        const all = partsOf(a.p), near = all.find((x) => Math.abs(x.startFrame - at) * a.scale < 16 && x.startFrame > 0);
        part = near ?? [...all].reverse().find((x) => x.startFrame <= at) ?? null; edge = !!near;
        if (part && !gliding) { const id = part.id; timer = setTimeout(() => { if (mode === '') { mode = 'done'; engine.feel('lift'); st.letGo(); anchorAt(pageX, pageY); setMenu(id); } }, 380); }
      },
      onPanResponderMove: (_, g) => {
        const a = act.current;
        if (mode === '' && Math.abs(g.dx) > 5) { cancel(); mode = edge && st.view.mode !== 'recording' ? 'edge' : 'scrub'; begin = g.dx; if (mode === 'edge') engine.feel('lift'); }
        if (mode === 'scrub') { finger.add(g.dx); st.drag(from - (g.dx - begin) / a.scale, finger.speed()); }
        if (mode === 'edge' && part) { const f = Math.max(0, part.startFrame + g.dx / a.scale), next = st.view.snap ? Math.round(Math.round(f / framesPerBar(a.p)) * framesPerBar(a.p)) : f; if (next !== to) { if (st.view.snap) engine.feel(); to = next; setHeld({ id: part.id, at: next }); } }
      },
      onPanResponderRelease: () => {
        cancel(); setHeld(null);
        if (mode === 'scrub') { st.fling(finger.speed()); return; }
        st.letGo();
        if (mode === 'edge' && part) st.parts(movePart(act.current.p, part.id, to), 'Moved a part');
        else if (mode === '' && part && !gliding) { engine.feel(); st.seek(part.startFrame); }
      },
      onPanResponderTerminate: () => { cancel(); setHeld(null); st.letGo(); },
    }).panHandlers;
  }, []);
  return (
    <View style={s.strip} {...hands} accessible accessibilityLabel={`Song parts: ${partsOf(p).map((x) => x.name).join(', ')}`}>
      <Animated.View pointerEvents="none" style={{ position: 'absolute', left: middle, top: 0, transform: [{ translateX: m.x }] }}>
        {partsOf(shown).map((x) => { const left = x.startFrame * scale, wide = (partEnd(shown, x) - x.startFrame) * scale - 2, look = shade(kindOfPart(x.name)); if (left > m.to || left + wide < m.from) return null;
          // The name stays in sight for as long as any of the part is.
          return <View key={x.id} style={{ position: 'absolute', left, width: Math.max(3, wide), height: PARTS - 4, borderRadius: 5, overflow: 'hidden', backgroundColor: look.bg, justifyContent: 'center' }}>{wide > 18 && <Txt lines={1} style={{ fontSize: 11, fontWeight: '700', color: look.ink, paddingHorizontal: 6 }}>{x.name}</Txt>}</View>; })}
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
      { label: 'Begin at the line', icon: 'shift', disabled: v.mode === 'recording', onPress: () => st.parts(movePart(p, x.id, v.snap ? snapFrame(p, st.clock.position) : st.clock.position), 'Moved a part') },
      { label: 'Remove', icon: 'trash', danger: true, line: true, onPress: () => st.parts(removePart(p, x.id), 'Removed a part') },
    ] : null} />
    <Menu pop title={x.name} onClose={() => setPage(false)} items={page ? kinds((n) => rename(partName(removePart(p, x.id), n)), () => setOwn(x.name), kindOfPart(x.name)) : null} />
    <AskName title="Name of the part" action="Save" value={own} onClose={() => setOwn(null)} onDone={rename} />
  </>;
}
/** The parts to go to, and a new one. `at` is where it would begin: the line, or a place that was held on the ruler. */
export function PartsMenu({ open, at, onClose }: { open: boolean; at?: number; onClose: () => void }) {
  const v = useStudio(), st = studio(), p = v.project, all = partsOf(p), [adding, setAdding] = useState(false), [own, setOwn] = useState<string | null>(null), place = useRef(0);
  if (open) place.current = at ?? st.clock.position;
  const add = kinds((n) => st.addPart(n, place.current), () => setOwn('')), here = at === undefined ? 'Mark a part at the line' : 'Mark a part here';
  return <>
    <Menu pop title={all.length && at === undefined ? 'Song parts' : here} onClose={onClose} items={open ? (all.length && at === undefined ? [...all.map((x) => ({ label: x.name, dot: shade(kindOfPart(x.name)).bg, value: clockText(x.startFrame).replace(/\.\d$/, ''), onPress: () => st.seek(x.startFrame) })), { label: here, icon: 'plus' as const, line: true, more: true, onPress: () => setAdding(true) }] : add) : null} />
    <Menu key="add" pop title={here} onClose={() => setAdding(false)} items={adding ? add : null} />
    <AskName title="Name of the part" action="Add" value={own} onClose={() => setOwn(null)} onDone={(n) => st.addPart(n, place.current)} />
  </>;
}

const s = StyleSheet.create({ strip: { height: PARTS, overflow: 'hidden', backgroundColor: C.black } });
