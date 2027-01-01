// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, ScrollView, StyleSheet, View } from 'react-native';

import { CURVES, curveKey, setCurve, spread, TIMES } from '../curves';
import { snapLine } from '../edit';
import { engine } from '../engine';
import type { AutomationPoint, Track } from '../format';
import { addPoint, drawnOn, lineFor, movePoint, pointsOf, targetOf, targetsOf, thin, type Target } from '../lanes';
import { Finger } from '../scroll';
import { keepMoves, MOVE_GROUPS, MOVES, putMoves, type OwnMove, type Voice } from '../ready';
import { studio, useStudio } from '../studio';
import { HelpMark } from '../ui/HelpMark';
import { Ready } from '../ui/Ready';
import { Sideways } from '../ui/swipe';
import { Icon, type IconName } from '../ui/icons';
import { AskName, Bare, Menu, MenuButton, Tap, Txt, u, type MenuItem } from '../ui/parts';
import * as sc from '../ui/scene';
import { Playhead } from '../ui/song';
import { SongCanvas } from '../ui/SongCanvas';
import { C, colorOfTrack, tint } from '../ui/theme';
import { RATE } from '../ui/time';
import { placeName } from '../trail';
import { KeptScroll } from '../ui/keep';
import { fingerX, useScreen } from '../ui/screen';

// Automation: a line under a track that moves one of its knobs. A tap puts a
// point, a finger moves it, a tap on a point opens its tools, and two taps take
// it away. Anywhere else a finger moves through the song, as everywhere.

export const LANE = 72;
const PAD = 12, REACH = 24;

/** The value of a knob where the song is. */
function ValueNow({ points, g }: { points: AutomationPoint[]; g: Target }) {
  const [at, setAt] = useState(studio().clock.position);
  useEffect(() => (points.length ? studio().onTick((c) => setAt(c.position)) : undefined), [points.length]);
  return <Txt lines={1} style={{ fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums'] }}>{g.show(points.length ? drawnOn(points, at, g) : g.now)}</Txt>;
}

export const LaneView = memo(function LaneView({ track, target, scale, top = 0, onBusy }: { track: Track; target: string; scale: number; top?: number; /** A finger holds a point, so the list has to stand still. */ onBusy: (on: boolean) => void }) {
  const v = useStudio(), st = studio(), { width } = useScreen(), middle = width / 2, [live, setLive] = useState<{ points: AutomationPoint[]; at: number } | null>(null), g = targetOf(v.project, track, target);
  const points = live?.points ?? pointsOf(track, target), chosen = v.dot && v.dot.trackId === track.id && v.dot.target === target && !live ? v.dot.at : -1, act = useRef({ track, target, g, points, scale, middle, v }); act.current = { track, target, g, points: pointsOf(track, target), scale, middle, v };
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
        gliding = st.grab(); finger.reset(); last = 0; mode = ''; x0 = fingerX(e); y0 = e.nativeEvent.locationY; from = st.clock.position; now = act.current.points; picked = -1;
        let near = REACH;
        if (act.current.v.mode !== 'recording' && !gliding) now.forEach((q, i) => { const d = Math.hypot(xOf(q.frame) - x0, (yOf(q) - y0) * 0.8); if (d < near) { near = d; picked = i; } });
        if (picked >= 0) onBusy(true);
        if (st.view.trackId !== act.current.track.id) st.set({ trackId: act.current.track.id, regionId: '', dot: null });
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
          if (twice) { engine.feel('press'); st.set({ dot: null }); put(now.filter((_x, i) => i !== picked), 'Removed a point'); tapped = 0; }
          // A tap on a point opens its tools under the line, and one more closes them.
          else if (picked >= 0) { tappedAt = picked; engine.feel(); const d = a.v.dot, same = d?.trackId === a.track.id && d.target === a.target && d.at === picked; st.set({ dot: same ? null : { trackId: a.track.id, target: a.target, at: picked }, regionId: '', many: [] }); }
          else {
            const at = from + (x0 - a.middle) / a.scale;
            if (at >= -8 / a.scale) { const n = addPoint(now, a.v.snap ? snapLine(a.v.project, at, a.scale) : at, a.g.value(1 - (y0 - PAD) / high), a.g.step); engine.feel('press'); st.set({ dot: null }); put(n.points, 'Added a point'); tappedAt = n.at; }
          }
        }
        moved = null; over();
      },
      onPanResponderTerminate: () => { st.letGo(); moved = null; over(); },
    }).panHandlers;
  }, []);
  if (!g) return null;
  const color = colorOfTrack(track), high = LANE - 2 * PAD, y = (value: number) => PAD + (1 - g.place(value)) * high, still = tint(color, 0.5);
  const look = sc.scene(
    sc.piece({ from: 0, to: 48000 * 3600 * 6, y: 0, h: LANE - 1, round: 0, color: tint(color, 0.09) }),
    points.length ? sc.line(spread(points, g).map((q) => [q.frame, y(q.value), q.curve === 'hold' ? 1 : 0]), color, 2) : sc.line([[0, y(g.now), 0]], still, 1.6),
    points.map((q, i) => sc.dot(q.frame, y(q.value), (live && live.at === i) || chosen === i ? 8 : 5, chosen === i ? C.white : color, color, chosen === i ? 2.5 : 0)),
    live && sc.tag(points[live.at].frame, y(points[live.at].value) > 34 ? y(points[live.at].value) - 32 : y(points[live.at].value) + 12, 72, 22, g.show(points[live.at].value)),
  );
  return (
    <View {...hands} accessible accessibilityLabel={`Line of ${g.name}, ${track.name}. ${points.length} points`} style={[s.lane, { top }]}>
      <SongCanvas style={StyleSheet.absoluteFill} scene={look} />
    </View>
  );
});

/** What the line under a track moves, and its value. Stands at the left and stays there. */
export function LaneChip({ track, target, top = 0 }: { track: Track; target: string; top?: number }) {
  const v = useStudio(), [open, setOpen] = useState(false), g = targetOf(v.project, track, target);
  if (!g) return null;
  return <View style={[s.chip, { top: top + 5 }]}><MenuButton label={`${g.group ? `${g.group}, ` : ''}${g.name}. Choose another knob`} onPress={() => setOpen(true)} style={s.chipIn}><View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}><Txt lines={1} style={{ fontSize: 11, fontWeight: '600', color: C.soft, maxWidth: 74 }}>{g.short}</Txt><Icon name="chev" size={10} color={C.soft} /></View><ValueNow points={pointsOf(track, target)} g={g} /></MenuButton>
    <TargetMenu open={open} track={track} target={target} onClose={() => setOpen(false)} onHide={() => studio().hideLine(track.id, target)} /></View>;
}
/** Every knob of a track that can have a line. The ones that have one carry a dot. */
export function TargetMenu({ open, track, target, onClose, onHide, onPick }: { open: boolean; track: Track; target: string; onClose: () => void; onHide?: () => void; onPick?: (id: string) => void }) {
  const v = useStudio(), st = studio(), [group, setGroup] = useState(''), color = colorOfTrack(track), all = open || group ? targetsOf(v.project, track) : [], has = (g: Target) => pointsOf(track, g.id).length > 0, pick = onPick ?? ((id: string) => st.showLine(track.id, id, target));
  const item = (g: Target): MenuItem => ({ label: g.name, on: g.id === target, ...(has(g) ? { dotAfter: color } : {}), onPress: () => { setGroup(''); pick(g.id); } });
  const names = [...new Set(all.map((g) => g.group).filter(Boolean))], lines = pointsOf(track, target).length > 0;
  const first: MenuItem[] = [...all.filter((g) => !g.group).map(item), ...names.map((n, i): MenuItem => ({ label: n, more: true, line: i === 0, ...(all.some((g) => g.group === n && has(g)) ? { dotAfter: color } : {}), onPress: () => setGroup(n) })),
    ...(onHide && st.lineCopied ? [{ label: 'Paste the line', icon: 'put' as const, line: true, onPress: () => pasteLine(track, target) }] : []),
    ...(onHide ? [{ label: 'Clear this line', icon: 'trash' as const, danger: true, line: true, disabled: !lines, onPress: () => st.line(track.id, target, [], 'Cleared a line') }, { label: 'Hide', icon: 'up' as const, onPress: onHide }] : [])];
  return <><Menu pop title={track.name} onClose={onClose} items={open ? first : null} /><Menu key={group} pop title={group} onClose={() => setGroup('')} items={group ? all.filter((g) => g.group === group).map(item) : null} /></>;
}

// ---- What can be done with one point ----

const CURVE_ICON: Record<string, IconName> = { linear: 'cLinear', slow: 'cSlow', fast: 'cFast', smooth: 'cSmooth', hold: 'cHold', stairs: 'cStairs', pulse: 'cPulse', wave: 'cWave' };
function pasteLine(track: Track, target: string): void {
  const st = studio(), c = st.lineCopied, g = targetOf(st.view.project, st.view.project.tracks.find((t) => t.id === track.id), target);
  if (c && g) { engine.feel('press'); st.line(track.id, target, lineFor(c.points, c.from, g), 'Pasted a line'); }
}
/** The tools of the chosen point, small and beside it, like those of a clip: how the line goes on from it, its value, and the rest behind one more button. */
export function DotTools({ top }: { top: (trackId: string, target: string) => number | null }) {
  const v = useStudio(), st = studio(), [curves, setCurves] = useState(false), [more, setMore] = useState(false), [typing, setTyping] = useState(false), dot = v.dot;
  const track = v.project.tracks.find((t) => t.id === dot?.trackId), g = dot ? targetOf(v.project, track, dot.target) : undefined, points = dot ? pointsOf(track, dot.target) : [], q = dot ? points[dot.at] : undefined, y = dot ? top(dot.trackId, dot.target) : null;
  if (!dot || !track || !g || !q || y === null) return null;
  const color = colorOfTrack(track), put = (list: AutomationPoint[], what: string) => st.line(track.id, dot.target, list, what), key = curveKey(q), kind = CURVES.find((c) => c.key === key), last = dot.at === points.length - 1, before = points[dot.at - 1];
  const set = (value: number, what = 'Moved a point') => put(movePoint(points, dot.at, q.frame, value), what);
  const amount = q.amount ?? kind?.amount ?? 0, turn = (way: number) => {
    engine.feel();
    if (kind?.ask === 'times') { const i = TIMES.findIndex((n) => n >= amount), n = TIMES[Math.max(0, Math.min(TIMES.length - 1, (i < 0 ? TIMES.length - 1 : i) + way))]; put(setCurve(points, dot.at, q.curve, n), 'Changed a curve'); }
    // Past the straight line a bend turns over to the other side.
    else { const next = Math.round(Math.max(-1, Math.min(1, amount + way * 0.2)) * 10) / 10; put(setCurve(points, dot.at, 'bend', next === 0 ? way * 0.2 : next), 'Changed a curve'); }
  };
  const step = kind?.ask && !last;
  return <>
    <View style={[s.tools, { top: y }]}>
      {!g.step && !last && <MenuButton label={`Curve: ${kind?.name ?? 'Straight'}`} onPress={() => setCurves(true)} style={u.bare}><Icon name={CURVE_ICON[key] ?? 'cLinear'} color={color} /></MenuButton>}
      {step && <><Bare icon="minus" label={kind.ask === 'bend' ? 'Bend the other way' : 'Fewer times'} size={16} onPress={() => turn(-1)} /><Txt style={{ minWidth: 26, textAlign: 'center', fontSize: 13, fontWeight: '700' }}>{kind.ask === 'bend' ? `${Math.round(Math.abs(amount) * 100)}` : `${amount}x`}</Txt><Bare icon="plus" label={kind.ask === 'bend' ? 'Bend more' : 'More times'} size={16} onPress={() => turn(1)} /></>}
      <Tap label={`Value: ${g.show(q.value)}. Type another`} onPress={() => { if (g.step) set((Math.round(q.value) + 1) % (g.steps ?? 2)); else setTyping(true); }} style={s.value}><Txt lines={1} style={{ fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'] }}>{g.show(q.value)}</Txt></Tap>
      <Bare icon="trash" label="Delete this point" onPress={() => { engine.feel('press'); st.set({ dot: null }); put(points.filter((_x, i) => i !== dot.at), 'Removed a point'); }} />
      <MenuButton label="More for this point" onPress={() => setMore(true)} style={[u.bare, { backgroundColor: C.chip, width: 38, height: 38, marginHorizontal: 2 }]}><Icon name="chev" /></MenuButton>
    </View>
    <Menu pop color={color} title="From here to the next point" onClose={() => setCurves(false)} items={curves ? CURVES.map((c) => ({ label: c.name, icon: CURVE_ICON[c.key], on: c.key === key, onPress: () => {
      engine.feel(); put(setCurve(points, dot.at, c.id, c.amount), 'Changed a curve');
      // Between two points of the same height every curve is a flat line.
      if (!['linear', 'hold'].includes(c.id) && Math.abs(g.place(points[dot.at + 1].value) - g.place(q.value)) < 0.02) st.say('Now move the next point up or down');
    } })) : null} />
    <Menu pop color={color} title={g.name} onClose={() => setMore(false)} items={more ? [
      { label: 'Copy the value', icon: 'copy', onPress: () => { st.heightCopied = g.place(q.value); st.say('Copied'); } },
      ...(st.heightCopied !== null ? [{ label: 'Paste the value', icon: 'put' as const, onPress: () => set(g.value(st.heightCopied!), 'Pasted a value') }] : []),
      ...(before ? [{ label: 'Level with the one before', icon: 'cHold' as const, onPress: () => set(before.value) }] : []),
      { label: 'Back to the knob', icon: 'reverse', onPress: () => set(g.now) },
      { label: 'Go to this point', icon: 'spot', onPress: () => st.seek(q.frame) },
      { label: 'Copy the line', icon: 'layers', line: true, onPress: () => { st.lineCopied = { points, from: g }; st.say('Copied. Paste it from the name of any line'); } },
      { label: 'Fewer points', icon: 'curve', disabled: points.length < 3, onPress: () => { const less = thin(points, g, 0.02); st.set({ dot: null }); if (less.length < points.length) { put(less, 'Thinned a line'); st.say(`${points.length - less.length} points fewer`); } else st.say('Every point is needed'); } },
      { label: 'Clear this line', icon: 'trash', danger: true, line: true, onPress: () => { st.set({ dot: null }); put([], 'Cleared a line'); } },
    ] : null} />
    <AskName title={g.name} numeric action="Set" value={typing ? g.text(q.value) : null} onClose={() => setTyping(false)} onDone={(x) => { const n = parseFloat(x.replace(',', '.').replace('\u2212', '-')); if (Number.isFinite(n)) set(g.read(n)); else st.say('Please type a number.'); }} />
  </>;
}

// ---- All lines of the song, in Advanced ----

const HEAD = 26, GAP = 10;
export function AutomationPage() {
  const v = useStudio(), st = studio(), scale = v.zoom / RATE, [busy, setBusy] = useState(false), [adding, setAdding] = useState(false), [on, setOn] = useState(''), [knobs, setKnobs] = useState(false), [scroll, setScroll] = useState(0), [tall, setTall] = useState(400), p = v.project, [forId, setFor] = useState(v.trackId), forTrack = p.tracks.find((t) => t.id === forId) ?? p.tracks[0], sung = useRef(new Map<string, Voice>());
  // Where somebody sings is looked for before a move asks for it.
  useEffect(() => { if (forTrack) void st.voice(forTrack.id).then((x) => sung.current.set(forTrack.id, x)); }, [forTrack?.id, forTrack?.clips]);
  const rows = p.tracks.flatMap((t) => { const ids = new Set([...t.automation.filter((l) => l.points.length).map((l) => l.target), ...(v.lines[t.id] ?? [])]); return targetsOf(p, t).filter((g) => ids.has(g.id)).map((g) => ({ t, g })); }), chosen = p.tracks.find((t) => t.id === on);
  const under = (id: string, target: string) => { const i = rows.findIndex((r) => r.t.id === id && r.g.id === target); if (i < 0) return null; const y = i * (HEAD + LANE + GAP) + HEAD - scroll; return y + LANE + 48 < tall ? y + LANE + 3 : y - 47; };
  return (
    <View style={u.grow}>
      <View style={s.top}><Bare icon="back" label="Back" onPress={st.back} /><Txt style={[u.grow, { fontSize: 19, fontWeight: '700' }]}>Automation</Txt><HelpMark id="automation" />
        {forTrack && <Ready kind="moves" title={`Moves for ${forTrack.name}`} color={colorOfTrack(forTrack)} items={MOVES} groups={MOVE_GROUPS} what="Chose a move" disabled={v.mode === 'recording'}
          above={<Sideways><ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 7, paddingHorizontal: 12, paddingBottom: 10 }}>{p.tracks.map((t) => { const lit = t.id === forTrack.id; return <Tap key={t.id} label={`Moves for ${t.name}`} on={lit} onPress={() => { engine.feel(); setFor(t.id); }} style={[s.pill, lit && { backgroundColor: colorOfTrack(t) }]}><Txt lines={1} style={{ fontSize: 13, fontWeight: '600', color: lit ? C.ink : C.white }}>{t.name}</Txt></Tap>; })}</ScrollView></Sideways>}
          put={(q, x) => { const t = q.tracks.find((o) => o.id === forTrack.id); if (!t) return q; if (x.data) return putMoves(q, t.id, x.data); return x.make({ p: q, t, at: st.clock.position, voice: sung.current.get(t.id) ?? { lines: [] } }); }}
          own={(o) => ({ ...MOVES[0], id: o.id, name: o.name, note: '', group: 'Mine', own: true, data: o.data as OwnMove })} mine={() => keepMoves(st.view.project, st.view.project.tracks.find((t) => t.id === forTrack.id)!)} />}
        <MenuButton label="Add a line" onPress={() => setAdding(true)} style={u.bare}><Icon name="plus" /></MenuButton></View>
      <View style={u.grow} onLayout={(e) => setTall(e.nativeEvent.layout.height)}>
        <KeptScroll id={placeName(v)} scrollEnabled={!busy} onScroll={(e) => setScroll(e.nativeEvent.contentOffset.y)} scrollEventThrottle={32} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 60 }}>
          {rows.map(({ t, g }) => <View key={`${t.id}/${g.id}`} style={{ marginBottom: GAP }}>
            <View style={s.head}><View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colorOfTrack(t) }} /><Txt lines={1} style={{ fontSize: 13, fontWeight: '600' }}>{t.name}</Txt><Txt lines={1} style={{ fontSize: 13, color: C.soft, flexShrink: 1 }}>{g.group}</Txt></View>
            <View style={{ height: LANE }}><LaneView track={t} target={g.id} scale={scale} onBusy={setBusy} /><LaneChip track={t} target={g.id} /></View>
          </View>)}
          {!rows.length && <Txt style={s.none}>No lines yet</Txt>}
        </KeptScroll>
        {rows.length > 0 && <Playhead needed={false} />}
        <DotTools top={under} />
      </View>
      <Tap label={v.writing ? 'Stop writing my moves' : 'Record my moves'} on={v.writing} disabled={v.mode === 'recording'} onPress={st.toggleWriting} style={[s.write, v.writing && { backgroundColor: C.brand }]}><View style={{ width: 12, height: 12, borderRadius: v.writing ? 3 : 6, backgroundColor: v.writing ? C.ink : C.brand }} /><Txt style={{ fontWeight: '700', color: v.writing ? C.ink : C.white }}>{v.writing ? 'Recording my moves' : 'Record my moves'}</Txt></Tap>
      <Menu pop title="Which track?" onClose={() => setAdding(false)} items={adding ? p.tracks.map((t) => ({ label: t.name, more: true, dot: colorOfTrack(t), onPress: () => { setOn(t.id); setKnobs(true); } })) : null} />
      {chosen && <TargetMenu key={chosen.id} open={knobs} track={chosen} target="" onClose={() => setKnobs(false)} onPick={(id) => st.showLine(chosen.id, id)} />}
    </View>
  );
}

const s = StyleSheet.create({
  pill: { height: 32, maxWidth: 150, borderRadius: 16, paddingHorizontal: 13, justifyContent: 'center', backgroundColor: C.chip }, lane: { position: 'absolute', left: 0, right: 0, height: LANE - 1, overflow: 'hidden' }, chip: { position: 'absolute', left: 4 }, chipIn: { minWidth: 60, height: 38, borderRadius: 10, paddingHorizontal: 8, justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.78)' },
  top: { height: 48, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center' }, head: { height: HEAD, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 8 }, none: { color: C.faint, textAlign: 'center', marginTop: 60 },
  tools: { position: 'absolute', right: 10, flexDirection: 'row', borderRadius: 22, backgroundColor: C.glass, paddingHorizontal: 4, height: 44, alignItems: 'center' }, value: { height: 32, minWidth: 54, borderRadius: 16, paddingHorizontal: 11, marginHorizontal: 3, alignItems: 'center', justifyContent: 'center', backgroundColor: C.chip },
  write: { height: 44, borderRadius: 22, marginHorizontal: 14, marginTop: 6, marginBottom: 8, flexDirection: 'row', gap: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: C.glass },
});
