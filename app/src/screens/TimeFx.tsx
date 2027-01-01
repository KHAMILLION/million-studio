// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useMemo, useRef, useState } from 'react';
import { PanResponder, ScrollView, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { crossed, framesPerBeat, regions, snapLine, songLength } from '../edit';
import { engine } from '../engine';
import type { TimeFx } from '../format';
import { soundTracks } from '../routes';
import { Finger } from '../scroll';
import { studio, useStudio } from '../studio';
import { isHook, type Own } from '../ready';
import { kindOf, layReady, moveTimes, PLACES, placeTime, READY_TIMES, removeTimes, repeatTimes, setKind, setTime, splitTime, STEPS, stepName, TIME_GROUPS, TIME_KINDS, timeEnd, timesOf, type Placing } from '../timefx';
import { placeName } from '../trail';
import { HelpMark } from '../ui/HelpMark';
import { Icon } from '../ui/icons';
import { Num } from '../ui/Num';
import { KeptScroll, useKept } from '../ui/keep';
import { anchorAt, Bare, Dots, Menu, MenuButton, Slider, Tap, Txt, u, type MenuItem } from '../ui/parts';
import { Ready } from '../ui/Ready';
import { Sideways } from '../ui/swipe';
import * as sc from '../ui/scene';
import { Pinch, Playhead } from '../ui/song';
import { SongCanvas } from '../ui/SongCanvas';
import { C, colorOfTrack, tint } from '../ui/theme';
import { RATE } from '../ui/time';
import { LaneTools, TrackLane } from './Timeline';
import { fingerX, useScreen } from '../ui/screen';

// Time FX: tape stops, stutters and half speed. They have a row of their own
// above the sound they play with, and lie on the song like clips: a tap chooses
// one, a chosen one is dragged and pulled at its ends, and holding opens what
// can be done with it. The sound below can be moved as well.

const LANE = 58, END = 22;
/** What each of them does to a sound, drawn small. */
const SIGN: Record<string, string> = {
  stop: 'M2 5C22 6 34 12 52 22', start: 'M2 22C20 12 32 6 52 5', stutter: 'M4 5V21M16 5V21M28 5V21M40 5V21', build: 'M4 5V21M20 5V21M31 5V21M39 5V21M45 5V21M50 5V21',
  half: 'M2 13C9 0 19 0 27 13S45 26 52 13', reverse: 'M50 5 6 21M6 21V11M6 21h10', gate: 'M2 21H9V5H18V21H27V5H36V21H45V5H52', scratch: 'M2 13C8 -2 14 -2 20 13S32 28 38 13 48 2 52 13',
};
type Held = { id: string; start: number; end: number };
type Mode = '' | 'left' | 'right' | 'move' | 'scrub' | 'pinch';
function TimeLane({ track, held, onHeld, many, onMany, onMenu }: { track: string; held: Held | null; onHeld: (x: Held | null) => void; /** Several are being chosen. */ many: string[] | null; onMany: (ids: string[]) => void; onMenu: (id: string) => void }) {
  const v = useStudio(), st = studio(), { width } = useScreen(), scale = v.zoom / RATE, middle = width / 2, p = v.project, shown = soundTracks(p).find((t) => t.id === track), color = shown ? colorOfTrack(shown) : C.white;
  const mine = timesOf(p).filter((x) => !track || !x.track || x.track === track), act = useRef({ p, scale, middle, mine, track, chosen: v.time, many, onMany, onMenu }); act.current = { p, scale, middle, mine, track, chosen: v.time, many, onMany, onMenu };
  const hands = useMemo(() => {
    let mode: Mode = '', x: TimeFx | null = null, want: Mode = '', from = 0, begin = 0, now = { start: 0, end: 0 }, gliding = false, x0 = 0, y0 = 0, far = false, timer: ReturnType<typeof setTimeout> | null = null;
    const finger = new Finger(), pinch = new Pinch(), cancel = () => { if (timer) clearTimeout(timer); timer = null; }, line = (f: number) => { const a = act.current; return st.view.snap ? snapLine(a.p, f, a.scale) : Math.max(0, f); };
    const lift = (to: Mode) => { cancel(); mode = to; engine.feel('lift'); now = { start: x!.startFrame, end: timeEnd(x!) }; if (!act.current.many) st.set({ time: x!.id }); onHeld({ id: x!.id, ...now }); };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true, onPanResponderTerminationRequest: () => false, onShouldBlockNativeResponder: () => false,
      onPanResponderGrant: (e) => {
        const a = act.current; mode = ''; want = ''; finger.reset(); gliding = st.grab(); from = st.clock.position; begin = 0; x0 = e.nativeEvent.pageX; y0 = e.nativeEvent.pageY; far = false;
        const at = from + (fingerX(e) - a.middle) / a.scale, near = END / a.scale, one = a.many ? undefined : a.mine.find((q) => q.id === a.chosen), inner = one ? Math.min(near, one.lengthFrames / 3.5) : 0;
        x = one && at > one.startFrame - near && at < timeEnd(one) + near ? one : a.mine.find((q) => at >= q.startFrame && at < timeEnd(q)) ?? null;
        if (x && x === one) want = at < one.startFrame + inner ? 'left' : at > timeEnd(one) - inner ? 'right' : 'move';
        if (x && a.many?.includes(x.id)) want = 'move';
        if (x && !gliding) timer = setTimeout(() => { if (mode === '') lift('move'); }, 320);
      },
      onPanResponderMove: (e, g) => {
        const a = act.current, by = g.dx / a.scale, gap = Pinch.gap(e);
        if (gap && (mode === '' || mode === 'scrub')) { cancel(); mode = 'pinch'; pinch.start(gap); return; }
        if (mode === 'pinch') { pinch.move(gap); return; }
        if (mode === '' && Math.abs(g.dx) > 5) { if (x && want) lift(want); else { cancel(); mode = 'scrub'; begin = g.dx; } }
        if (mode === 'scrub') { finger.add(g.dx); st.drag(from - (g.dx - begin) / a.scale, finger.speed()); return; }
        if (!x || !mode) return;
        if (!far && Math.hypot(g.dx, g.dy) < 6) return;
        far = true;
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
        if (mode === 'move' && x && !far) { anchorAt(x0, y0); act.current.onMenu(x.id); return; }
        if (mode === 'move' && x && act.current.many?.includes(x.id)) { st.times(moveTimes(st.view.project, act.current.many, now.start - x.startFrame), 'Moved time effects'); return; }
        if (mode && x) { if (now.start !== x.startFrame || now.end !== timeEnd(x)) st.times(setTime(st.view.project, x.id, { startFrame: now.start, lengthFrames: now.end - now.start }), 'Moved a time effect'); return; }
        if (gliding) return;
        engine.feel();
        const list = act.current.many;
        if (list) { if (x) act.current.onMany(list.includes(x.id) ? list.filter((q) => q !== x!.id) : [...list, x.id]); return; }
        st.set({ time: x && x.id !== act.current.chosen ? x.id : '' });
      },
      onPanResponderTerminate: () => { cancel(); if (mode === 'pinch') pinch.end(); onHeld(null); st.letGo(); },
    }).panHandlers;
  }, []);
  const first = held && mine.find((q) => q.id === held.id), group = !!held && !!many?.includes(held.id), list = held && first ? timesOf(group ? moveTimes(p, many!, held.start - first.startFrame) : setTime(p, held.id, { startFrame: held.start, lengthFrames: held.end - held.start })).filter((x) => !track || !x.track || x.track === track) : mine;
  const look = sc.scene(sc.grid(p, 0, LANE), list.map((x) => { const on = many ? many.includes(x.id) : x.id === v.time, own = !track || !!x.track, full = own ? color : '#9AA09A', back = on ? full : tint(full, 0.6); return sc.piece({ from: x.startFrame, to: timeEnd(x), y: 7, h: LANE - 14, round: 8, color: back, name: kindOf(x.kind)?.name ?? x.kind, ink: sc.inkOn(back), pad: on ? 12 : 8, room: on ? 50 : 24, line: on ? C.white : undefined, thick: 2, ends: on && !many ? sc.inkOn(back) : undefined }); }), sc.glow(C.brand));
  return (
    <View style={{ height: LANE, overflow: 'hidden' }} {...hands} accessible accessibilityLabel={`Time effects: ${mine.map((x) => kindOf(x.kind)?.name).join(', ') || 'none'}`}>
      <SongCanvas style={StyleSheet.absoluteFill} scene={look} />
    </View>
  );
}
type OwnTime = Pick<TimeFx, 'kind' | 'step' | 'smooth' | 'mix'> & { beats: number };
/** The small sign of a kind. */
const Sign = ({ kind, color, width = 46 }: { kind: string; color: string; width?: number }) => <Svg width={width} height={width * 0.48} viewBox="0 0 54 26"><Path d={SIGN[kind]} stroke={color} strokeWidth={2.6} fill="none" strokeLinecap="round" strokeLinejoin="round" /></Svg>;
export function TimePage() {
  const v = useStudio(), st = studio(), { width } = useScreen(), p = v.project, sounds = soundTracks(p), [track, setTrack] = useKept('time/track', sounds.some((t) => t.id === v.trackId) ? v.trackId : ''), on = sounds.some((t) => t.id === track) ? track : '', [held, setHeld] = useState<Held | null>(null), [menu, setMenu] = useState<'' | 'all' | 'change' | 'place'>(''), [picked, setMany] = useState<string[] | null>(null), many = picked && picked.filter((id) => timesOf(p).some((q) => q.id === id)), [live, setLive] = useState<{ smooth?: number; mix?: number }>({}), made = useRef('');
  const x = many ? undefined : timesOf(p).find((q) => q.id === v.time), kind = x && kindOf(x.kind), shown = sounds.find((t) => t.id === (x ? x.track : on)), color = shown ? colorOfTrack(shown) : C.brand, wide = Math.floor((Math.min(width, 560) - 28 - 24) / 4), under = on ? sounds.filter((t) => t.id === on) : sounds, each = under.length > 1 ? 50 : 76;
  const ids = many ?? (x ? [x.id] : []), several = ids.length > 1, copied = st.timesCopied;
  const change = (c: Partial<TimeFx>) => { if (x) st.times(setTime(st.view.project, x.id, c), 'Changed a time effect'); };
  const chosen = (list: string[]) => { if (many) setMany(list); else st.set({ time: list[0] ?? '' }); };
  const copy = () => { engine.feel('press'); st.copyTimes(ids); st.say(several ? `Copied ${ids.length} effects` : 'Copied'); };
  const paste = () => { const list = st.pasteTimes(); if (!list.length) return; if (list.length > 1) { setMany(list); st.set({ time: '' }); } else { setMany(null); st.set({ time: list[0] }); } };
  const repeat = () => { const r = repeatTimes(p, ids); engine.feel('press'); st.times(r.project, 'Duplicated a time effect'); chosen(r.ids); };
  const remove = () => { engine.feel('press'); st.times(removeTimes(p, ids), several ? 'Deleted time effects' : 'Deleted a time effect'); setMany(null); };
  const split = () => { const r = x && splitTime(p, x.id, st.clock.position); if (r) { engine.feel('press'); st.times(r.project, 'Split a time effect'); st.set({ time: r.right }); } else st.say('Put the line on the effect first'); };
  const place = async (where: Placing) => {
    if (!x) return;
    const at = sounds.filter((t) => !x.track || t.id === x.track), sung = at.filter((t) => t.role === 'voice'), lines = (await Promise.all((sung.length ? sung : at).map((t) => st.voice(t.id)))).flatMap((q) => q.lines.map((l) => l.to)).sort((a, b) => a - b), starts = at.flatMap((t) => regions(p, t).slice(0, 1).map((q) => q.start));
    const r = placeTime(st.view.project, x.id, where, { first: starts.length ? Math.min(...starts) : 0, end: songLength(p), lines, hooks: (p.parts ?? []).filter(isHook).map((q) => q.startFrame) });
    if (typeof r === 'string') { st.say(r); return; }
    engine.feel('press'); st.times(r.project, 'Placed a time effect');
    if (r.ids.length > 1) { setMany(r.ids); st.set({ time: '' }); st.say(`In ${r.ids.length} places. They move together`); }
    const first = timesOf(st.view.project).find((q) => q.id === r.ids[0]); if (first && st.view.mode === 'stopped') st.seek(Math.max(0, first.startFrame));
  };
  const first: MenuItem[] = [
    ...(many ? [] : [{ label: 'Change into', icon: 'wand' as const, more: true, onPress: () => setMenu('change') }, { label: 'Put it at', icon: 'spot' as const, more: true, onPress: () => setMenu('place') }, { label: 'Split at the line', icon: 'split' as const, onPress: split }]),
    { label: 'Copy', icon: 'copy', line: !many, onPress: copy }, ...(copied ? [{ label: 'Paste at the line', icon: 'put' as const, onPress: paste }] : []), { label: 'Duplicate', icon: 'dup', onPress: repeat },
    ...(many ? [] : [{ label: 'Choose several', icon: 'check' as const, onPress: () => { setMany(x ? [x.id] : []); st.set({ time: '' }); } }]),
    { label: several ? `Delete ${ids.length}` : 'Delete', icon: 'trash', danger: true, line: true, onPress: remove },
  ];
  const menuItems: MenuItem[] | null = menu === 'all' ? first : menu === 'change' && x ? TIME_KINDS.map((k) => ({ label: k.name, on: k.id === x.kind, onPress: () => st.times(setKind(p, x.id, k.id), 'Changed a time effect') })) : menu === 'place' && x ? PLACES.map((q) => ({ label: q.name, onPress: () => void place(q.id) })) : null;
  const share = (name: string, key: 'smooth' | 'mix') => x && <View style={s.line}><Txt style={{ width: 66, fontWeight: '600' }}>{name}</Txt><View style={u.grow}><Slider calm label={name} color={color} value={x[key]} rest={key === 'mix' ? 1 : kind?.smooth} onChange={(n) => setLive({ [key]: n })} onDone={(n) => { setLive({}); change({ [key]: Math.round(n * 100) / 100 }); }} /></View><Num plain name={name} show={`${Math.round((live[key] ?? x[key]) * 100)}%`} text={String(Math.round(x[key] * 100))} note="In percent, from 0 to 100" onSet={(n) => change({ [key]: Math.max(0, Math.min(1, n / 100)) })} style={s.number} /></View>;
  const beats = x ? x.lengthFrames / framesPerBeat(p) : 0, longText = Math.abs(beats - Math.round(beats * 4) / 4) < 0.01 ? (beats >= 4 && Number.isInteger(beats / 4) ? `${beats / 4} ${beats === 4 ? 'bar' : 'bars'}` : `${Math.round(beats * 100) / 100} ${Math.round(beats * 100) === 100 ? 'beat' : 'beats'}`) : `${(x ? x.lengthFrames / RATE : 0).toFixed(2)} s`;
  const longer = (by: number) => { engine.feel(); change({ lengthFrames: Math.round(Math.max(0.25, by > 0 ? beats * 2 : beats / 2) * framesPerBeat(p)) }); };
  return (
    <View style={u.grow}>
      <View style={s.top}><Bare icon="back" label="Back" onPress={st.back} /><Txt style={[u.grow, { fontSize: 19, fontWeight: '700' }]}>Time FX</Txt><HelpMark id="timefx" />
        <Ready kind="time" title={`Time FX for ${shown?.name ?? 'the whole song'}`} color={color} items={READY_TIMES} groups={TIME_GROUPS} what="Chose a time effect" disabled={v.mode === 'recording'}
          put={(q, r) => { const grid = framesPerBeat(q), at = st.clock.position, n = layReady(q, r, v.snap ? Math.round(at / grid) * grid : at, on, x?.id); made.current = n.id; return n.project; }} after={() => { setMany(null); st.set({ time: made.current }); }}
          own={(o: Own) => ({ id: o.id, name: o.name, note: '', group: 'Mine' as never, words: '', own: true, ...(o.data as OwnTime) })} mine={() => (x ? { kind: x.kind, beats, step: x.step, smooth: x.smooth, mix: x.mix } : null)}
          face={(q, lit) => <Sign kind={q.kind} color={lit ? C.ink : color} width={34} />} /></View>
      <Sideways><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 7, paddingHorizontal: 14, paddingBottom: 12 }}>
        {[{ id: '', name: 'Whole song', color: C.white }, ...sounds.map((t) => ({ id: t.id, name: t.name, color: colorOfTrack(t) }))].map((t) => <Tap key={t.id} label={`Time effects of ${t.name}`} on={t.id === on} onPress={() => { engine.feel(); setTrack(t.id); setMany(null); st.set({ time: '', ...(t.id ? { trackId: t.id } : {}) }); }} style={[s.pill, t.id === on && { backgroundColor: t.color }]}><Txt lines={1} style={{ fontSize: 14, fontWeight: '600', color: t.id === on ? C.ink : C.white }}>{t.name}</Txt></Tap>)}
      </ScrollView></Sideways>
      <View>
        <TimeLane track={on} held={held} onHeld={setHeld} many={many} onMany={setMany} onMenu={(id) => { if (!many?.includes(id)) { if (many) setMany([...many, id]); else st.set({ time: id }); } setMenu('all'); }} />
        {under.length > 0 && <ScrollView scrollEnabled={under.length * each > 196} showsVerticalScrollIndicator={false} style={{ maxHeight: 196, marginTop: 2 }}>{under.map((t) => <TrackLane key={t.id} track={t} height={each} paged={under.length * each > 196} />)}</ScrollView>}
        <Playhead needed={!!held} />
      </View>
      {(ids.length > 0 || many || (copied && !v.regionId)) ? <View style={s.tools}>
        {many && <><Bare icon="x" label="Stop choosing several" onPress={() => setMany(null)} /><Txt style={{ fontWeight: '700', marginRight: 4 }}>{ids.length ? `${ids.length} chosen` : 'Tap the effects'}</Txt></>}
        {x && <MenuButton label="Put it at" onPress={() => setMenu('place')} style={s.place}><Icon name="spot" size={16} /><Txt style={{ fontSize: 13, fontWeight: '600' }}>Put it at</Txt></MenuButton>}
        {ids.length > 0 && <><Bare icon="copy" label="Copy" onPress={copy} /><Bare icon="dup" label="Duplicate this effect" onPress={repeat} /><Bare icon="trash" label="Delete this effect" onPress={remove} /><Dots label="Options for this effect" onPress={() => setMenu('all')} /></>}
        {!ids.length && !many && <Tap label="Paste at the line" onPress={paste} style={s.place}><Icon name="put" size={16} color={C.brand} /><Txt style={{ fontSize: 13, fontWeight: '600' }}>Paste at the line</Txt></Tap>}
      </View> : null}
      <Menu key={menu} pop title={menu === 'change' ? 'Change into' : menu === 'place' ? 'Put it at' : undefined} color={color} onClose={() => setMenu('')} items={menuItems} />
      {!!v.regionId && !ids.length && <View style={{ paddingTop: 8 }}><LaneTools /></View>}
      <KeptScroll id={placeName(v)} style={u.grow} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 14, paddingTop: 14, paddingBottom: 24, gap: 14 }}>
        {x && <View style={s.card}>
          <View style={s.line}><Txt style={[u.grow, { fontWeight: '600' }]}>Length</Txt><Bare icon="minus" size={16} label="Half as long" onPress={() => longer(-1)} /><Txt style={{ minWidth: 72, textAlign: 'center', fontWeight: '700', fontVariant: ['tabular-nums'] }}>{longText}</Txt><Bare icon="plus" size={16} label="Twice as long" onPress={() => longer(1)} /></View>
          {kind?.step !== undefined && <View style={{ gap: 9 }}><View style={{ flexDirection: 'row' }}><Txt style={[u.grow, { fontWeight: '600' }]}>Each piece</Txt><Txt style={{ color: C.soft }}>{stepName(x.step)}</Txt></View><View style={s.steps}>{STEPS.map((q) => { const lit = Math.abs(q.beats - x.step) < 0.001; return <Tap key={q.name} label={`Pieces of ${q.name}`} on={lit} onPress={() => { engine.feel(); change({ step: q.beats }); }} style={[s.step, { width: Math.floor((Math.min(width, 560) - 28 - 32 - 21) / 4) }, lit && { backgroundColor: color }]}><Txt style={{ fontSize: 13, fontWeight: '600', color: lit ? C.ink : C.white }}>{q.name}</Txt></Tap>; })}</View></View>}
          {share(kind?.id === 'stop' || kind?.id === 'start' ? 'Curve' : 'Smooth', 'smooth')}{share('Strength', 'mix')}
        </View>}
        <View style={s.grid}>{TIME_KINDS.map((k) => <Tap key={k.id} label={`${k.name}. Put it at the line`} onPress={() => { setMany(null); st.addTime(k.id, on); }} style={[s.tile, { width: wide }]}><Sign kind={k.id} color={color} /><Txt lines={1} style={{ fontSize: 12, fontWeight: '600' }}>{k.name}</Txt></Tap>)}</View>
      </KeptScroll>
    </View>
  );
}

const s = StyleSheet.create({
  top: { height: 48, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center' }, pill: { height: 34, maxWidth: 160, borderRadius: 17, paddingHorizontal: 14, justifyContent: 'center', backgroundColor: C.glass },
  tools: { flexDirection: 'row', alignItems: 'center', alignSelf: 'center', height: 44, borderRadius: 22, paddingHorizontal: 5, marginTop: 8, backgroundColor: C.glass }, place: { flexDirection: 'row', alignItems: 'center', gap: 7, height: 34, borderRadius: 17, paddingHorizontal: 12, backgroundColor: C.chip },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 }, tile: { height: 68, borderRadius: 15, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center', gap: 6 },
  card: { borderRadius: 20, backgroundColor: C.card, padding: 16, gap: 14 }, steps: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 }, step: { height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: C.chip }, line: { flexDirection: 'row', alignItems: 'center', gap: 10 }, number: { width: 44, textAlign: 'right', color: C.soft, fontVariant: ['tabular-nums'] },
});
