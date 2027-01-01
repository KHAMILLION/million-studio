// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, StyleSheet, View } from 'react-native';

import { stretches } from '../arrange';
import { crossed, framesPerBeat, snapLine } from '../edit';
import { engine } from '../engine';
import type { Project, SongPart } from '../format';
import { Finger } from '../scroll';
import { kindOfPart, mergeParts, movePart, nextPart, PART_NAMES, partEnd, partName, partsOf, pastePart, removePart, renamePart, setPart, splitPart } from '../sections';
import { studio, useStudio } from '../studio';
import { anchorAt, AskName, Menu, type MenuItem } from '../ui/parts';
import { glow, piece, scene } from '../ui/scene';
import { SongCanvas } from '../ui/SongCanvas';
import { C, shade } from '../ui/theme';
import { clockText, RATE } from '../ui/time';
import { fingerX, useScreen } from '../ui/screen';
import { AskBars, Length } from './Bars';

// The parts of the song under the ruler: Intro, Verse, Chorus. They are handled
// like clips: a tap chooses one, a chosen one goes with the finger and has ends
// to pull. Holding one lifts it: moved, it goes with the finger, and held still
// it opens its menu. Without parts there is nothing.

export const PARTS = 22;
type Mode = '' | 'left' | 'right' | 'move' | 'scrub' | 'done';
const LIFT = 300, OPEN = 560; // ms until a held part is lifted, and until its menu opens
const END = 20; // how close to an end of the chosen part a finger pulls it

export function PartStrip() {
  const v = useStudio(), st = studio(), { width } = useScreen(), scale = v.zoom / RATE, middle = width / 2, p = v.project, [menu, setMenu] = useState(''), [chosen, setChosen] = useState(''), [held, setHeld] = useState<{ id: string; start: number; end: number } | null>(null);
  const shown = held ? setPart(p, held.id, held.start, held.end) : p, act = useRef({ p, scale, middle, chosen }); act.current = { p, scale, middle, chosen };
  // A clip that is chosen takes over.
  useEffect(() => { if (v.regionId || v.many.length) setChosen(''); }, [v.regionId, v.many.length]);
  const hands = useMemo(() => {
    let mode: Mode = '', part: SongPart | null = null, from = 0, begin = 0, now = { start: 0, end: 0 }, gliding = false, timer: ReturnType<typeof setTimeout> | null = null, want: Mode = '', waits = false;
    const finger = new Finger(), cancel = () => { if (timer) clearTimeout(timer); timer = null; }, still = () => st.view.mode === 'recording';
    const line = (f: number) => { const a = act.current; return st.view.snap ? snapLine(a.p, f, a.scale) : Math.max(0, f); };
    /** Held still: its menu. */
    const open = () => { cancel(); waits = false; mode = 'done'; setHeld(null); st.letGo(); engine.feel('press'); setMenu(part!.id); };
    const lift = (to: Mode) => { cancel(); mode = to; engine.feel('lift'); setChosen(part!.id); st.set({ regionId: '', many: [] }); now = { start: part!.startFrame, end: partEnd(part!) }; setHeld({ id: part!.id, ...now }); };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true, onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        const a = act.current, { pageX, pageY } = e.nativeEvent, all = partsOf(a.p); mode = ''; want = ''; finger.reset(); gliding = st.grab(); from = st.clock.position;
        const at = from + (fingerX(e) - a.middle) / a.scale, near = END / a.scale, mine = all.find((x) => x.id === a.chosen), inner = mine ? Math.min(near, mine.lengthFrames / 3.5) : 0;
        part = mine && at > mine.startFrame - near && at < partEnd(mine) + near ? mine : all.find((x) => at >= x.startFrame && at < partEnd(x)) ?? null;
        if (part && part === mine) want = at < mine.startFrame + inner ? 'left' : at > partEnd(mine) - inner ? 'right' : 'move';
        waits = false;
        if (part && !gliding && !still()) timer = setTimeout(() => { if (mode !== '') return; lift('move'); waits = true; timer = setTimeout(open, OPEN - LIFT); }, LIFT);
        begin = 0; anchorAt(pageX, pageY);
      },
      onPanResponderMove: (_, g) => {
        const a = act.current, by = g.dx / a.scale;
        if (mode === '' && Math.abs(g.dx) > 5) { if (part && want && !still()) lift(want); else { cancel(); mode = 'scrub'; begin = g.dx; } }
        if (waits) { if (Math.abs(g.dx) < 7) return; waits = false; cancel(); }
        if (mode === 'scrub') { finger.add(g.dx); st.drag(from - (g.dx - begin) / a.scale, finger.speed()); return; }
        if (!part || mode === '' || mode === 'done') return;
        const old = { start: part.startFrame, end: partEnd(part) }, least = framesPerBeat(a.p);
        const next = mode === 'left' ? crossed(old.end, line(old.start + by), least) : mode === 'right' ? crossed(old.start, line(old.end + by), least) : { start: line(old.start + by), end: line(old.start + by) + old.end - old.start };
        if (next.start === now.start && next.end === now.end) return;
        if (st.view.snap) engine.feel();
        now = next; setHeld({ id: part.id, ...next });
      },
      onPanResponderRelease: () => {
        cancel(); setHeld(null);
        if (mode === 'scrub') { st.fling(finger.speed()); return; }
        if (mode === 'done') return;
        st.letGo();
        if (waits) { open(); return; }
        if (mode !== '' && part) { if (now.start !== part.startFrame || now.end !== partEnd(part)) st.parts(setPart(act.current.p, part.id, now.start, now.end), mode === 'move' ? 'Moved a part' : 'Changed a part'); return; }
        if (gliding) return;
        if (!part) { setChosen(''); return; }
        engine.feel(); setChosen(part.id === act.current.chosen ? '' : part.id); st.set({ regionId: '', many: [] });
      },
      onPanResponderTerminate: () => { cancel(); setHeld(null); st.letGo(); },
    }).panHandlers;
  }, []);
  const look = scene([...partsOf(shown)].sort((a, b) => Number(a.id === held?.id) - Number(b.id === held?.id)).map((x) => { const { bg, ink } = shade(kindOfPart(x.name)), on = x.id === chosen;
    return piece({ from: x.startFrame, to: partEnd(x), y: 0, h: PARTS - 2, color: bg, name: x.name, ink, pad: on ? 11 : 6, room: 18, line: on ? C.white : undefined, ends: on ? ink : undefined }); }), glow(C.brand));
  return (
    <View style={s.strip} {...hands} accessible accessibilityLabel={`Song parts: ${partsOf(p).map((x) => x.name).join(', ')}`}>
      <SongCanvas style={StyleSheet.absoluteFill} scene={look} />
      <PartMenu id={menu} onClose={() => setMenu('')} />
    </View>
  );
}
const kinds = (pick: (name: string) => void, own: () => void, now = ''): MenuItem[] => [...PART_NAMES.map((name) => ({ label: name, dot: shade(name).bg, on: name === now, onPress: () => pick(name) })), { label: 'Other name', icon: 'pen' as const, line: true, onPress: own }];
const placeOf = (p: Project, id: string): number => stretches(p).findIndex((q) => q.key === id);
/** What can be done with one part. */
function PartMenu({ id, onClose }: { id: string; onClose: () => void }) {
  const v = useStudio(), st = studio(), p = v.project, [last, setLast] = useState(''), [page, setPage] = useState(false), [music, setMusic] = useState(false), [size, setSize] = useState(-1), [bars, setBars] = useState<number | null>(null), [own, setOwn] = useState<string | null>(null), x = partsOf(p).find((q) => q.id === (id || last));
  if (!x) return null;
  const busy = v.mode === 'recording', at = () => (v.snap ? snapLine(p, st.clock.position, v.zoom / RATE) : st.clock.position);
  const rename = (name: string) => st.parts(renamePart(st.view.project, x.id, name), 'Renamed a part');
  return <>
    <Menu pop title={x.name} onClose={onClose} items={id ? [
      { label: 'Split at the line', icon: 'split', disabled: busy, onPress: () => { const r = splitPart(p, x.id, st.clock.position); if (r) st.parts(r.project, 'Split a part'); else st.say('The line is not on this part'); } },
      { label: 'Copy', icon: 'copy', onPress: () => { st.partCopied = { name: x.name, lengthFrames: x.lengthFrames }; engine.feel('press'); st.say(`${x.name} copied`, null, true); } },
      ...(st.partCopied ? [{ label: 'Paste at the line', icon: 'put' as const, disabled: busy, onPress: () => st.parts(pastePart(p, st.partCopied!, at()).project, 'Pasted a part') }] : []),
      { label: 'Duplicate', icon: 'dup', disabled: busy, onPress: () => st.parts(pastePart(p, x, partEnd(x)).project, 'Duplicated a part') },
      ...(nextPart(p, x.id) ? [{ label: 'Merge with the next part', icon: 'merge' as const, disabled: busy, onPress: () => st.parts(mergeParts(p, x.id), 'Merged two parts') }] : []),
      { label: 'With the music', icon: 'blocks', more: true, onPress: () => { setLast(x.id); setMusic(true); } },
      { label: 'Name', icon: 'pen', more: true, line: true, onPress: () => { setLast(x.id); setPage(true); } },
      { label: 'Loop this part', icon: 'loop', onPress: () => st.loopPart(x.id) },
      { label: 'Go to its beginning', icon: 'spot', onPress: () => st.seek(x.startFrame) },
      { label: 'Begin at the line', icon: 'shift', disabled: busy, onPress: () => st.parts(movePart(p, x.id, at()), 'Moved a part') },
      { label: 'Delete', icon: 'trash', danger: true, line: true, onPress: () => st.parts(removePart(p, x.id), 'Deleted a part') },
    ] : null} />
    <Menu pop title={x.name} onClose={() => setPage(false)} items={page ? kinds((n) => rename(partName(removePart(p, x.id), n)), () => setOwn(x.name), kindOfPart(x.name)) : null} />
    <Menu pop title={`${x.name}, music and all`} onClose={() => setMusic(false)} items={music ? [
      { label: 'Repeat behind it', icon: 'dup', disabled: busy, onPress: () => st.repeatPart(x.id) },
      { label: 'Copy', icon: 'copy', onPress: () => st.copyMusic([placeOf(p, x.id)]) },
      ...(st.musicCopied ? [{ label: 'Paste at the line', note: 'What lies behind makes room', icon: 'put' as const, disabled: busy, onPress: () => st.pasteMusic({ at: at() }) }] : []),
      { label: 'Shorter or longer', icon: 'stretch', disabled: busy, onPress: () => setSize(placeOf(p, x.id)) },
      { label: 'Empty bars at the line', icon: 'plus', disabled: busy, onPress: () => setBars(at()) },
      { label: 'Take it out of the song', icon: 'trash', danger: true, line: true, disabled: busy, onPress: () => st.removeStretch(placeOf(p, x.id)) },
    ] : null} />
    {size >= 0 && <Length at={size} onClose={() => setSize(-1)} />}<AskBars at={bars} onClose={() => setBars(null)} />
    <AskName title="Name of the part" action="Save" value={own} onClose={() => setOwn(null)} onDone={rename} />
  </>;
}
/** The parts to go to, and a new one, which begins at the line. `fresh`: straight to the new one. */
export function PartsMenu({ open, fresh, behind, onClose }: { open: boolean; fresh?: boolean; behind?: boolean; onClose: () => void }) {
  const v = useStudio(), st = studio(), p = v.project, all = partsOf(p), [adding, setAdding] = useState(false), [own, setOwn] = useState<string | null>(null);
  const add = kinds((n) => st.addPart(n, behind), () => setOwn('')), here = 'New part';
  return <>
    <Menu pop title={all.length && !fresh ? 'Song parts' : here} onClose={onClose} items={open ? (all.length && !fresh ? [...all.map((x) => ({ label: x.name, dot: shade(kindOfPart(x.name)).bg, value: clockText(x.startFrame).replace(/\.\d$/, ''), onPress: () => st.seek(x.startFrame) })), { label: here, icon: 'plus' as const, line: true, more: true, onPress: () => setAdding(true) }] : add) : null} />
    <Menu key="add" pop title={here} onClose={() => setAdding(false)} items={adding ? add : null} />
    <AskName title="Name of the part" action="Add" value={own} onClose={() => setOwn(null)} onDone={(n) => st.addPart(n, behind)} />
  </>;
}

const s = StyleSheet.create({ strip: { height: PARTS, overflow: 'hidden', backgroundColor: C.black } });
