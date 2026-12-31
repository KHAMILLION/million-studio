// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useMemo, useRef, useState } from 'react';
import { Animated, PanResponder, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { crossed, framesPerBar, framesPerBeat, gridLine, snapLine } from '../edit';
import { engine } from '../engine';
import type { TimeFx } from '../format';
import { soundTracks } from '../routes';
import { Finger } from '../scroll';
import { studio, useStudio } from '../studio';
import { copyTime, kindOf, removeTime, setKind, setTime, STEPS, stepName, TIME_KINDS, timeEnd, timesOf } from '../timefx';
import { placeName } from '../trail';
import { Num } from '../ui/Num';
import { KeptScroll, useKept } from '../ui/keep';
import { Bare, Slider, Tap, Txt, u } from '../ui/parts';
import { Sideways } from '../ui/swipe';
import { Pinch, Playhead, useSongMotion } from '../ui/song';
import { C, colorOfTrack, tint } from '../ui/theme';
import { RATE } from '../ui/time';
import { SongLane } from './Timeline';

// Time FX: tape stops, stutters and half speed. They lie on the song like
// clips: a tap chooses one, a chosen one is dragged and pulled at its ends.

const LANE = 92, END = 22;
/** What each of them does to a sound, drawn small. */
const SIGN: Record<string, string> = {
  stop: 'M2 5C22 6 34 12 52 22', start: 'M2 22C20 12 32 6 52 5', stutter: 'M4 5V21M16 5V21M28 5V21M40 5V21', build: 'M4 5V21M20 5V21M31 5V21M39 5V21M45 5V21M50 5V21',
  half: 'M2 13C9 0 19 0 27 13S45 26 52 13', reverse: 'M50 5 6 21M6 21V11M6 21h10', gate: 'M2 21H9V5H18V21H27V5H36V21H45V5H52', scratch: 'M2 13C8 -2 14 -2 20 13S32 28 38 13 48 2 52 13',
};
type Mode = '' | 'left' | 'right' | 'move' | 'scrub' | 'pinch';
function TimeLane({ track, held, onHeld }: { track: string; held: { id: string; start: number; end: number } | null; onHeld: (x: { id: string; start: number; end: number } | null) => void }) {
  const v = useStudio(), st = studio(), { width } = useWindowDimensions(), scale = v.zoom / RATE, m = useSongMotion(scale, width), middle = width / 2, p = v.project, sounds = soundTracks(p), shown = sounds.find((t) => t.id === track), color = shown ? colorOfTrack(shown) : C.white;
  const mine = timesOf(p).filter((x) => !track || !x.track || x.track === track), act = useRef({ p, scale, middle, mine, track, chosen: v.time }); act.current = { p, scale, middle, mine, track, chosen: v.time };
  const hands = useMemo(() => {
    let mode: Mode = '', x: TimeFx | null = null, want: Mode = '', from = 0, begin = 0, now = { start: 0, end: 0 }, gliding = false, timer: ReturnType<typeof setTimeout> | null = null;
    const finger = new Finger(), pinch = new Pinch(), cancel = () => { if (timer) clearTimeout(timer); timer = null; }, line = (f: number) => { const a = act.current; return st.view.snap ? snapLine(a.p, f, a.scale) : Math.max(0, f); };
    const lift = (to: Mode) => { cancel(); mode = to; engine.feel('lift'); now = { start: x!.startFrame, end: timeEnd(x!) }; st.set({ time: x!.id }); onHeld({ id: x!.id, ...now }); };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true, onPanResponderTerminationRequest: () => false, onShouldBlockNativeResponder: () => false,
      onPanResponderGrant: (e) => {
        const a = act.current; mode = ''; want = ''; finger.reset(); gliding = st.grab(); from = st.clock.position; begin = 0;
        const at = from + (e.nativeEvent.pageX - a.middle) / a.scale, near = END / a.scale, one = a.mine.find((q) => q.id === a.chosen), inner = one ? Math.min(near, one.lengthFrames / 3.5) : 0;
        x = one && at > one.startFrame - near && at < timeEnd(one) + near ? one : a.mine.find((q) => at >= q.startFrame && at < timeEnd(q)) ?? null;
        if (x && x === one) want = at < one.startFrame + inner ? 'left' : at > timeEnd(one) - inner ? 'right' : 'move';
        if (x && !gliding) timer = setTimeout(() => { if (mode === '') lift('move'); }, 320);
      },
      onPanResponderMove: (e, g) => {
        const a = act.current, by = g.dx / a.scale, gap = Pinch.gap(e);
        if (gap && (mode === '' || mode === 'scrub')) { cancel(); mode = 'pinch'; pinch.start(gap); return; }
        if (mode === 'pinch') { pinch.move(gap); return; }
        if (mode === '' && Math.abs(g.dx) > 5) { if (x && want) lift(want); else { cancel(); mode = 'scrub'; begin = g.dx; } }
        if (mode === 'scrub') { finger.add(g.dx); st.drag(from - (g.dx - begin) / a.scale, finger.speed()); return; }
        if (!x || !mode) return;
        const old = { start: x.startFrame, end: timeEnd(x) }, least = framesPerBeat(a.p) / 4, start = line(old.start + by);
        const next = mode === 'left' ? crossed(old.end, start, least) : mode === 'right' ? crossed(old.start, line(old.end + by), least) : { start, end: start + old.end - old.start };
        if (next.start === now.start && next.end === now.end) return;
        if (st.view.snap) engine.feel();
        now = next; onHeld({ id: x.id, ...next });
      },
      onPanResponderRelease: () => {
        cancel(); onHeld(null);
        if (mode === 'scrub') { st.fling(finger.speed()); return; }
        if (mode === 'pinch') { pinch.end(); st.letGo(); return; }
        st.letGo();
        if (mode && x) { if (now.start !== x.startFrame || now.end !== timeEnd(x)) st.times(setTime(st.view.project, x.id, { startFrame: now.start, lengthFrames: now.end - now.start }), 'Moved a time effect'); return; }
        if (!gliding) { engine.feel(); st.set({ time: x && x.id !== act.current.chosen ? x.id : '' }); }
      },
      onPanResponderTerminate: () => { cancel(); if (mode === 'pinch') pinch.end(); onHeld(null); st.letGo(); },
    }).panHandlers;
  }, []);
  const list = held ? timesOf(setTime(p, held.id, { startFrame: held.start, lengthFrames: held.end - held.start })).filter((x) => !track || !x.track || x.track === track) : mine, bar = framesPerBar(p) * scale, lines = gridLine(p, scale) * scale, first = Math.max(0, Math.ceil(m.from / lines));
  return (
    <View style={{ height: LANE, overflow: 'hidden', backgroundColor: '#0B0D0B' }} {...hands} accessible accessibilityLabel={`Time effects: ${mine.map((x) => kindOf(x.kind)?.name).join(', ') || 'none'}`}>
      <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0 }}>{(shown ? [shown] : sounds.slice(0, 4)).map((t, _i, all) => <SongLane key={t.id} track={t} height={LANE / all.length} touch={false} dim />)}</View>
      <Animated.View pointerEvents="none" style={{ position: 'absolute', left: middle, top: 0, transform: [{ translateX: m.x }] }}>
        {Array.from({ length: Math.min(90, Math.max(0, Math.floor((m.to - first * lines) / lines) + 1)) }, (_, i) => (first + i) * lines).map((x) => <View key={x} style={{ position: 'absolute', left: x, top: 0, width: 1, height: LANE, backgroundColor: Math.abs(x / bar - Math.round(x / bar)) < 1e-4 ? 'rgba(255,255,255,0.2)' : 'rgba(255,255,255,0.08)' }} />)}
        {list.map((x) => { const left = Math.max(m.from, x.startFrame * scale), right = Math.min(m.to, timeEnd(x) * scale) - 1, wide = right - left, on = x.id === v.time, own = !track || !!x.track; if (wide <= 0) return null;
          return <View key={x.id} style={[s.block, { left, width: Math.max(4, wide), backgroundColor: own ? tint(color, on ? 0.75 : 0.5) : 'rgba(255,255,255,0.35)' }, on && { borderWidth: 2, borderColor: C.white }]}>
            {wide > (on ? 58 : 24) && <Txt lines={1} style={{ fontSize: 12, fontWeight: '800', color: C.white, paddingHorizontal: on ? 12 : 7 }}>{kindOf(x.kind)?.name ?? x.kind}</Txt>}
            {on && wide > 26 && <><View style={[s.end, { left: 3 }]} /><View style={[s.end, { right: 3 }]} /></>}
          </View>; })}
      </Animated.View>
      <Playhead left={middle} needed={!!held} />
    </View>
  );
}
export function TimePage() {
  const v = useStudio(), st = studio(), { width } = useWindowDimensions(), p = v.project, sounds = soundTracks(p), [track, setTrack] = useKept('time/track', sounds.some((t) => t.id === v.trackId) ? v.trackId : ''), on = sounds.some((t) => t.id === track) ? track : '', [held, setHeld] = useState<{ id: string; start: number; end: number } | null>(null), [live, setLive] = useState<{ smooth?: number; mix?: number }>({});
  const x = timesOf(p).find((q) => q.id === v.time), kind = x && kindOf(x.kind), shown = sounds.find((t) => t.id === (x ? x.track : on)), color = shown ? colorOfTrack(shown) : C.brand, wide = Math.floor((Math.min(width, 560) - 28 - 24) / 4);
  const change = (c: Partial<TimeFx>) => { if (x) st.times(setTime(st.view.project, x.id, c), 'Changed a time effect'); };
  const share = (name: string, key: 'smooth' | 'mix') => x && <View style={s.line}><Txt style={{ width: 66, fontWeight: '600' }}>{name}</Txt><View style={u.grow}><Slider calm label={name} color={color} value={x[key]} rest={key === 'mix' ? 1 : kind?.smooth} onChange={(n) => setLive({ [key]: n })} onDone={(n) => { setLive({}); change({ [key]: Math.round(n * 100) / 100 }); }} /></View><Num plain name={name} show={`${Math.round((live[key] ?? x[key]) * 100)}%`} text={String(Math.round(x[key] * 100))} note="In percent, from 0 to 100" onSet={(n) => change({ [key]: Math.max(0, Math.min(1, n / 100)) })} style={s.number} /></View>;
  return (
    <View style={u.grow}>
      <View style={s.top}><Bare icon="back" label="Back" onPress={st.back} /><Txt style={[u.grow, { fontSize: 19, fontWeight: '700' }]}>Time FX</Txt>{x && <><Bare icon="dup" label="Duplicate this effect" onPress={() => { const r = copyTime(p, x.id); if (r) { engine.feel('press'); st.times(r.project, 'Duplicated a time effect'); st.set({ time: r.id }); } }} /><Bare icon="trash" label="Delete this effect" onPress={() => { engine.feel('press'); st.times(removeTime(p, x.id), 'Deleted a time effect'); }} /></>}</View>
      <Sideways><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 7, paddingHorizontal: 14, paddingBottom: 12 }}>
        {[{ id: '', name: 'Whole song', color: C.white }, ...sounds.map((t) => ({ id: t.id, name: t.name, color: colorOfTrack(t) }))].map((t) => <Tap key={t.id} label={`Time effects of ${t.name}`} on={t.id === on} onPress={() => { engine.feel(); setTrack(t.id); st.set({ time: '', ...(t.id ? { trackId: t.id } : {}) }); }} style={[s.pill, t.id === on && { backgroundColor: t.color }]}><Txt lines={1} style={{ fontSize: 14, fontWeight: '600', color: t.id === on ? C.ink : C.white }}>{t.name}</Txt></Tap>)}
      </ScrollView></Sideways>
      <TimeLane track={on} held={held} onHeld={setHeld} />
      <KeptScroll id={placeName(v)} style={u.grow} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 14, paddingTop: 14, paddingBottom: 24, gap: 14 }}>
        <View style={s.grid}>{TIME_KINDS.map((k) => { const lit = x?.kind === k.id; return <Tap key={k.id} label={x ? k.name : `${k.name}. Put it at the line`} on={lit} onPress={() => { if (x) { engine.feel(); if (!lit) st.times(setKind(p, x.id, k.id), 'Changed a time effect'); } else st.addTime(k.id, on); }} style={[s.tile, { width: wide }, lit && { backgroundColor: color }]}>
          <Svg width={46} height={22} viewBox="0 0 54 26"><Path d={SIGN[k.id]} stroke={lit ? C.ink : color} strokeWidth={2.6} fill="none" strokeLinecap="round" strokeLinejoin="round" /></Svg><Txt lines={1} style={{ fontSize: 12, fontWeight: '600', color: lit ? C.ink : C.white }}>{k.name}</Txt></Tap>; })}</View>
        {x && <View style={s.card}>
          {kind?.step !== undefined && <View style={{ gap: 9 }}><View style={{ flexDirection: 'row' }}><Txt style={[u.grow, { fontWeight: '600' }]}>Each piece</Txt><Txt style={{ color: C.soft }}>{stepName(x.step)}</Txt></View><View style={s.steps}>{STEPS.map((q) => { const lit = Math.abs(q.beats - x.step) < 0.001; return <Tap key={q.name} label={`Pieces of ${q.name}`} on={lit} onPress={() => { engine.feel(); change({ step: q.beats }); }} style={[s.step, { width: Math.floor((Math.min(width, 560) - 28 - 32 - 21) / 4) }, lit && { backgroundColor: color }]}><Txt style={{ fontSize: 13, fontWeight: '600', color: lit ? C.ink : C.white }}>{q.name}</Txt></Tap>; })}</View></View>}
          {share(kind?.id === 'stop' || kind?.id === 'start' ? 'Curve' : 'Smooth', 'smooth')}{share('Mix', 'mix')}
        </View>}
      </KeptScroll>
    </View>
  );
}

const s = StyleSheet.create({
  top: { height: 48, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center' }, pill: { height: 34, maxWidth: 160, borderRadius: 17, paddingHorizontal: 14, justifyContent: 'center', backgroundColor: C.glass },
  block: { position: 'absolute', top: 20, height: LANE - 40, borderRadius: 9, overflow: 'hidden', justifyContent: 'center' }, end: { position: 'absolute', top: 8, bottom: 8, width: 3, borderRadius: 2, backgroundColor: C.white },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 }, tile: { height: 68, borderRadius: 15, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center', gap: 6 },
  card: { borderRadius: 20, backgroundColor: C.card, padding: 16, gap: 14 }, steps: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 }, step: { height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: C.chip }, line: { flexDirection: 'row', alignItems: 'center', gap: 10 }, number: { width: 44, textAlign: 'right', color: C.soft, fontVariant: ['tabular-nums'] },
});
