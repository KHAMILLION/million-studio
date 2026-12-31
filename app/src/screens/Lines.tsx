// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, PanResponder, StyleSheet, useWindowDimensions, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

import { snapLine } from '../edit';
import { engine } from '../engine';
import type { AutomationPoint, Track } from '../format';
import { addPoint, drawnOn, movePoint, pointsOf, setPoints, targetOf, targetsOf, type Target } from '../lanes';
import { Finger } from '../scroll';
import { studio, useStudio } from '../studio';
import { Icon } from '../ui/icons';
import { Bare, Menu, MenuButton, Tap, Txt, u, type MenuItem } from '../ui/parts';
import { Playhead, useSongMotion } from '../ui/song';
import { C, colorOfTrack, tint } from '../ui/theme';
import { RATE } from '../ui/time';
import { placeName } from '../trail';
import { KeptScroll } from '../ui/keep';

// Automation: a line under a track that moves one of its knobs. A tap puts a
// point, a finger moves it, two taps take it away. Anywhere else a finger moves
// through the song, as everywhere.

export const LANE = 72;
const PAD = 12, REACH = 24;

/** The value of a knob where the song is. */
function ValueNow({ points, g }: { points: AutomationPoint[]; g: Target }) {
  const [at, setAt] = useState(studio().clock.position);
  useEffect(() => (points.length ? studio().onTick((c) => setAt(c.position)) : undefined), [points.length]);
  return <Txt lines={1} style={{ fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums'] }}>{g.show(points.length ? drawnOn(points, at, g) : g.now)}</Txt>;
}

type Motion = ReturnType<typeof useSongMotion>;
export const LaneView = memo(function LaneView({ track, target, m, scale, top = 0, onBusy }: { track: Track; target: string; m: Motion; scale: number; top?: number; /** A finger holds a point, so the list has to stand still. */ onBusy: (on: boolean) => void }) {
  const v = useStudio(), st = studio(), { width } = useWindowDimensions(), middle = width / 2, [live, setLive] = useState<{ points: AutomationPoint[]; at: number } | null>(null), g = targetOf(v.project, track, target);
  const points = live?.points ?? pointsOf(track, target), act = useRef({ track, target, g, points, scale, middle, v }); act.current = { track, target, g, points: pointsOf(track, target), scale, middle, v };
  const hands = useMemo(() => {
    let mode: '' | 'point' | 'scrub' | 'done' = '', picked = -1, x0 = 0, y0 = 0, from = 0, begin = 0, gliding = false, tapped = 0, tappedAt = -1, last = 0, now: AutomationPoint[] = [], moved: AutomationPoint[] | null = null, sent = 0;
    const finger = new Finger(), high = LANE - 2 * PAD;
    const snap = (f: number) => { const { v: n, scale: k } = act.current, to = n.snap ? snapLine(n.project, f, k) : Math.max(0, f); if (n.snap && to !== last) { if (last) engine.feel(); last = to; } return to; };
    const xOf = (f: number) => (f - from) * act.current.scale + act.current.middle, yOf = (q: AutomationPoint) => PAD + (1 - act.current.g!.place(q.value)) * high;
    const put = (list: AutomationPoint[], what: string) => st.line(act.current.track.id, act.current.target, list, what);
    const over = () => { onBusy(false); setLive(null); mode = 'done'; };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => !!act.current.g, onShouldBlockNativeResponder: () => false, onPanResponderTerminationRequest: () => mode === '' && picked < 0,
      onPanResponderGrant: (e) => {
        gliding = st.grab(); finger.reset(); last = 0; mode = ''; x0 = e.nativeEvent.pageX; y0 = e.nativeEvent.locationY; from = st.clock.position; now = act.current.points; picked = -1;
        let near = REACH;
        if (act.current.v.mode !== 'recording' && !gliding) now.forEach((q, i) => { const d = Math.hypot(xOf(q.frame) - x0, (yOf(q) - y0) * 0.8); if (d < near) { near = d; picked = i; } });
        if (picked >= 0) onBusy(true);
        if (st.view.trackId !== act.current.track.id) st.set({ trackId: act.current.track.id, regionId: '' });
      },
      onPanResponderMove: (_, e) => {
        const a = act.current;
        if (mode === '' && picked >= 0 && Math.hypot(e.dx, e.dy) > 4) { mode = 'point'; engine.feel('lift'); }
        else if (mode === '' && picked < 0 && Math.abs(e.dx) > 5 && Math.abs(e.dx) > Math.abs(e.dy)) { mode = 'scrub'; begin = e.dx; onBusy(true); }
        if (mode === 'scrub') { finger.add(e.dx); st.drag(from - (e.dx - begin) / a.scale, finger.speed()); return; }
        if (mode !== 'point' || !a.g) return;
        const q = now[picked], place = a.g.place(q.value) - e.dy / high, next = movePoint(now, picked, Math.abs(e.dx) < 6 ? q.frame : snap(q.frame + e.dx / a.scale), a.g.step ? (y0 + e.dy < LANE / 2 ? 1 : 0) : a.g.value(place));
        setLive({ points: next, at: picked });
        if (Date.now() - sent > 50) { sent = Date.now(); st.line(a.track.id, a.target, next, '', true); }
        moved = next;
      },
      onPanResponderRelease: (_, e) => {
        const a = act.current, was = mode, time = Date.now();
        if (was === 'scrub') { over(); st.fling(finger.speed()); return; }
        st.letGo();
        if (was === 'point' && moved) put(moved, 'Moved a point');
        else if (was === '' && !gliding && a.g && a.v.mode !== 'recording' && Math.hypot(e.dx, e.dy) < 10) {
          const twice = picked >= 0 && time - tapped < 380 && tappedAt === picked;
          tapped = time;
          if (twice) { engine.feel('press'); put(now.filter((_x, i) => i !== picked), 'Removed a point'); tapped = 0; }
          else if (picked >= 0) tappedAt = picked;
          else {
            const at = from + (x0 - a.middle) / a.scale;
            if (at >= -8 / a.scale) { const n = addPoint(now, a.v.snap ? snapLine(a.v.project, at, a.scale) : at, a.g.value(1 - (y0 - PAD) / high), a.g.step); engine.feel('press'); put(n.points, 'Added a point'); tappedAt = n.at; }
          }
        }
        moved = null; over();
      },
      onPanResponderTerminate: () => { st.letGo(); moved = null; over(); },
    }).panHandlers;
  }, []);
  if (!g) return null;
  const color = colorOfTrack(track), high = LANE - 2 * PAD, y = (value: number) => PAD + (1 - g.place(value)) * high, left = Math.max(0, m.from), wide = Math.max(0, m.to - left), X = (f: number) => f * scale - left;
  // Only the part in sight is drawn, with one point more on both sides.
  const first = Math.max(0, points.findIndex((q) => q.frame * scale > left) - 1), behind = points.findIndex((q) => q.frame * scale > m.to), some = points.slice(first, behind < 0 ? undefined : behind + 1);
  let d = '';
  if (points.length) {
    d = `M${Math.min(0, X(some[0]?.frame ?? 0)).toFixed(1)} ${y(some[0]?.value ?? points[points.length - 1].value).toFixed(1)}`;
    some.forEach((q, i) => { const b = some[i - 1]; d += b?.curve === 'hold' ? `H${X(q.frame).toFixed(1)}V${y(q.value).toFixed(1)}` : `L${X(q.frame).toFixed(1)} ${y(q.value).toFixed(1)}`; });
    d += `H${Math.max(wide, X(some[some.length - 1]?.frame ?? 0)).toFixed(1)}`;
  }
  return (
    <View {...hands} accessible accessibilityLabel={`Line of ${g.name}, ${track.name}. ${points.length} points`} style={[s.lane, { top }]}>
      <Animated.View pointerEvents="none" style={{ position: 'absolute', left: middle, top: 0, bottom: 0, transform: [{ translateX: m.x }] }}>
        {wide > 0 && <View style={{ position: 'absolute', left, top: 0, width: wide, height: LANE - 1, backgroundColor: tint(color, 0.09) }}>
          <Svg width={wide} height={LANE - 1}>
            {!points.length && <Path d={`M0 ${y(g.now)}H${wide}`} stroke={color} strokeOpacity={0.45} strokeWidth={1.6} strokeDasharray={[5, 5]} />}
            {d !== '' && <Path d={d} stroke={color} strokeWidth={2} fill="none" strokeLinejoin="round" />}
            {some.map((q, i) => <Circle key={i} cx={X(q.frame)} cy={y(q.value)} r={live && live.at === first + i ? 8 : 5} fill={color} />)}
          </Svg>
          {live && <View style={[s.bubble, { left: X(points[live.at].frame) - 36, top: y(points[live.at].value) > 34 ? y(points[live.at].value) - 32 : y(points[live.at].value) + 12 }]}><Txt lines={1} style={{ fontSize: 12, fontWeight: '800', color: C.black }}>{g.show(points[live.at].value)}</Txt></View>}
        </View>}
      </Animated.View>
    </View>
  );
});

/** What the line under a track moves, and its value. Stands at the left and stays there. */
export function LaneChip({ track, target, top = 0, onHide }: { track: Track; target: string; top?: number; onHide?: () => void }) {
  const v = useStudio(), [open, setOpen] = useState(false), g = targetOf(v.project, track, target);
  if (!g) return null;
  return <View style={[s.chip, { top: top + 5 }]}><MenuButton label={`${g.group ? `${g.group}, ` : ''}${g.name}. Choose another knob`} onPress={() => setOpen(true)} style={s.chipIn}><View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}><Txt lines={1} style={{ fontSize: 11, fontWeight: '600', color: C.soft, maxWidth: 74 }}>{g.short}</Txt><Icon name="chev" size={10} color={C.soft} /></View><ValueNow points={pointsOf(track, target)} g={g} /></MenuButton>
    <TargetMenu open={open} track={track} target={target} onClose={() => setOpen(false)} onHide={onHide ?? (() => studio().showLine(track.id, ''))} /></View>;
}
/** Every knob of a track that can have a line. The ones that have one carry a dot. */
export function TargetMenu({ open, track, target, onClose, onHide, onPick }: { open: boolean; track: Track; target: string; onClose: () => void; onHide?: () => void; onPick?: (id: string) => void }) {
  const v = useStudio(), st = studio(), [group, setGroup] = useState(''), color = colorOfTrack(track), all = open || group ? targetsOf(v.project, track) : [], has = (g: Target) => pointsOf(track, g.id).length > 0, pick = onPick ?? ((id: string) => st.showLine(track.id, id));
  const item = (g: Target): MenuItem => ({ label: g.name, on: g.id === target, ...(has(g) ? { dotAfter: color } : {}), onPress: () => { setGroup(''); pick(g.id); } });
  const names = [...new Set(all.map((g) => g.group).filter(Boolean))], lines = pointsOf(track, target).length > 0;
  const first: MenuItem[] = [...all.filter((g) => !g.group).map(item), ...names.map((n, i): MenuItem => ({ label: n, more: true, line: i === 0, ...(all.some((g) => g.group === n && has(g)) ? { dotAfter: color } : {}), onPress: () => setGroup(n) })),
    ...(onHide ? [{ label: 'Clear this line', icon: 'trash' as const, danger: true, line: true, disabled: !lines, onPress: () => st.line(track.id, target, [], 'Cleared a line') }, { label: 'Hide', icon: 'up' as const, onPress: onHide }] : [])];
  return <><Menu pop title={track.name} onClose={onClose} items={open ? first : null} /><Menu key={group} pop title={group} onClose={() => setGroup('')} items={group ? all.filter((g) => g.group === group).map(item) : null} /></>;
}

// ---- All lines of the song, in Advanced ----

export function AutomationPage() {
  const v = useStudio(), st = studio(), { width } = useWindowDimensions(), scale = v.zoom / RATE, m = useSongMotion(scale, width), [busy, setBusy] = useState(false), [adding, setAdding] = useState(false), [on, setOn] = useState(''), [knobs, setKnobs] = useState(false), p = v.project;
  const rows = p.tracks.flatMap((t) => { const ids = new Set(t.automation.filter((l) => l.points.length).map((l) => l.target)); if (v.lines[t.id]) ids.add(v.lines[t.id]); return targetsOf(p, t).filter((g) => ids.has(g.id)).map((g) => ({ t, g })); }), chosen = p.tracks.find((t) => t.id === on);
  return (
    <View style={u.grow}>
      <View style={s.top}><Bare icon="back" label="Back" onPress={st.back} /><Txt style={[u.grow, { fontSize: 19, fontWeight: '700' }]}>Automation</Txt><MenuButton label="Add a line" onPress={() => setAdding(true)} style={u.bare}><Icon name="plus" /></MenuButton></View>
      <View style={u.grow}>
        <KeptScroll id={placeName(v)} scrollEnabled={!busy} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 20 }}>
          {rows.map(({ t, g }) => <View key={`${t.id}/${g.id}`} style={{ marginBottom: 10 }}>
            <View style={s.head}><View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colorOfTrack(t) }} /><Txt lines={1} style={{ fontSize: 13, fontWeight: '600' }}>{t.name}</Txt><Txt lines={1} style={{ fontSize: 13, color: C.soft, flexShrink: 1 }}>{g.group}</Txt></View>
            <View style={{ height: LANE }}><LaneView track={t} target={g.id} m={m} scale={scale} onBusy={setBusy} /><PageChip track={t} g={g} /></View>
          </View>)}
          {!rows.length && <Txt style={s.none}>No lines yet</Txt>}
        </KeptScroll>
        {rows.length > 0 && <Playhead left={width / 2} needed={false} />}
      </View>
      <Tap label={v.writing ? 'Stop writing my moves' : 'Record my moves'} on={v.writing} disabled={v.mode === 'recording'} onPress={st.toggleWriting} style={[s.write, v.writing && { backgroundColor: C.brand }]}><View style={{ width: 12, height: 12, borderRadius: v.writing ? 3 : 6, backgroundColor: v.writing ? C.ink : C.brand }} /><Txt style={{ fontWeight: '700', color: v.writing ? C.ink : C.white }}>{v.writing ? 'Recording my moves' : 'Record my moves'}</Txt></Tap>
      <Menu pop title="Which track?" onClose={() => setAdding(false)} items={adding ? p.tracks.map((t) => ({ label: t.name, more: true, dot: colorOfTrack(t), onPress: () => { setOn(t.id); setKnobs(true); } })) : null} />
      {chosen && <TargetMenu key={chosen.id} open={knobs} track={chosen} target="" onClose={() => setKnobs(false)} onPick={(id) => st.showLine(chosen.id, id)} />}
    </View>
  );
}
function PageChip({ track, g }: { track: Track; g: Target }) {
  const st = studio(), v = useStudio(), [open, setOpen] = useState(false), points = pointsOf(track, g.id);
  return <View style={[s.chip, { top: 5 }]}><MenuButton label={`Options for ${g.name}`} onPress={() => setOpen(true)} style={s.chipIn}><View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}><Txt lines={1} style={{ fontSize: 11, fontWeight: '600', color: C.soft, maxWidth: 74 }}>{g.short}</Txt><Icon name="chev" size={10} color={C.soft} /></View><ValueNow points={points} g={g} /></MenuButton>
    <Menu pop title={g.name} onClose={() => setOpen(false)} items={open ? [{ label: 'Show under the track', icon: 'tracks', onPress: () => st.openLine(track.id, g.id) }, { label: 'Clear this line', icon: 'trash', danger: true, line: true, onPress: () => { if (points.length) st.edit(setPoints(v.project, track.id, g.id, []), 'Cleared a line'); if (v.lines[track.id] === g.id) st.showLine(track.id, ''); } }] : null} /></View>;
}

const s = StyleSheet.create({
  lane: { position: 'absolute', left: 0, right: 0, height: LANE - 1, overflow: 'hidden' }, chip: { position: 'absolute', left: 4 }, chipIn: { minWidth: 60, height: 38, borderRadius: 10, paddingHorizontal: 8, justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.78)' },
  bubble: { position: 'absolute', width: 72, height: 22, borderRadius: 11, backgroundColor: C.white, alignItems: 'center', justifyContent: 'center' },
  top: { height: 48, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center' }, head: { height: 26, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 8 }, none: { color: C.faint, textAlign: 'center', marginTop: 60 },
  write: { height: 44, borderRadius: 22, marginHorizontal: 14, marginTop: 6, marginBottom: 8, flexDirection: 'row', gap: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: C.glass },
});
