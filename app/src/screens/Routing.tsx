// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, ScrollView, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { unitOf } from '../effects';
import { engine } from '../engine';
import type { Track } from '../format';
import { dbText, fromSlider, pointsOf, toSlider } from '../lanes';
import { feeding, FIRST_SEND, groupsOf, isGroup, isShared, isSound, MOST_GROUPS, MOST_SENDS, sendOf, setBefore, setOut, SETUP_GROUPS, SETUPS, SHARES, sharedOf, soundTracks, switchWay, type Way } from '../routes';
import { studio, useStudio } from '../studio';
import { HelpMark } from '../ui/HelpMark';
import { Icon } from '../ui/icons';
import { Num } from '../ui/Num';
import { useLined } from '../ui/lined';
import { anchorAt, Bare, Dots, Items, Menu, MenuButton, Pop, Slider, Tap, Txt, u } from '../ui/parts';
import { Ready } from '../ui/Ready';
import { C, colorOfTrack, tint } from '../ui/theme';
import { TrackMenu } from './TrackMenu';
import { placeName } from '../trail';
import { KeptScroll } from '../ui/keep';
import { useScreen } from '../ui/screen';

// Routing: a map of where every sound goes. What is chosen on it can be led
// somewhere else below.

const HIGH = 40, STEP = 50;
export function RoutingPage() {
  const v = useStudio(), st = studio(), p = v.project, { width, wide: flat } = useScreen(), W = (flat ? Math.round(width * 0.56) : width) - 28, chosen = p.tracks.find((t) => t.id === v.trackId), [menu, setMenu] = useState('');
  const sounds = soundTracks(p), groups = groupsOf(p), shared = sharedOf(p), wide = Math.floor(W * 0.29), two = Math.floor(W * 0.36), three = W - wide, right = groups.length + shared.length, rows = Math.max(sounds.length, right, 1), high = rows * STEP;
  // The middle column stands beside the middle of the tracks.
  const lift = Math.max(0, (Math.max(sounds.length, 1) - right) / 2) * STEP, place = new Map<string, { x: number; y: number }>();
  sounds.forEach((t, i) => place.set(t.id, { x: 0, y: i * STEP + Math.max(0, (right - sounds.length) / 2) * STEP })); [...groups, ...shared].forEach((t, i) => place.set(t.id, { x: two, y: lift + i * STEP }));
  const whole = { x: three, y: high / 2 - STEP / 2 }, wire = (a: { x: number; y: number }, b: { x: number; y: number }) => { const x1 = a.x + wide, y1 = a.y + HIGH / 2, x2 = b.x, y2 = b.y + HIGH / 2, m = (x1 + x2) / 2; return `M${x1} ${y1}C${m} ${y1} ${m} ${y2} ${x2} ${y2}`; };
  // From a group to a shared effect below it: round on the left side of their column.
  const round = (a: { x: number; y: number }, b: { x: number; y: number }) => `M${a.x + 14} ${a.y + HIGH}C${a.x + 14} ${(a.y + b.y) / 2 + HIGH / 2} ${b.x + 14} ${(a.y + b.y) / 2 + HIGH / 2} ${b.x + 14} ${b.y}`;
  const wires: { d: string; color: string; share: boolean; on: boolean; off: boolean; before: boolean; from: string; to: string; curve: number[] }[] = [];
  for (const t of p.tracks) {
    const from = place.get(t.id)!, to = t.out ? place.get(t.out) : undefined, lit = (other = '') => !chosen || chosen.id === t.id || chosen.id === other;
    const way = (d: string) => ({ d, curve: d.match(/-?[\d.]+/g)!.map(Number), from: t.id });
    wires.push({ ...way(wire(from, to ?? whole)), to: '', color: colorOfTrack(t), share: false, on: lit(t.out), off: !!t.outOff, before: false });
    for (const s of t.sends ?? []) { const b = place.get(s.to); if (b) wires.push({ ...way(from.x === b.x ? round(from, b) : wire(from, b)), to: s.to, off: !!s.off || s.gainDb <= -59.5, before: !!s.before, color: colorOfTrack(p.tracks.find((x) => x.id === s.to)), share: true, on: lit(s.to) }); }
  }
  const [live, setLive] = useState<{ from: string; x: number; y: number; over: string } | null>(null), [wireMenu, setWireMenu] = useState<Way | null>(null);
  const act = useRef({ p, place, whole, wide, wires }); act.current = { p, place, whole, wide, wires };
  const hands = useMemo(() => {
    let from = '', way: Way | null = null, x0 = 0, y0 = 0, lifted = false, over = '', timer: ReturnType<typeof setTimeout> | null = null;
    const cancel = () => { if (timer) clearTimeout(timer); timer = null; }, end = () => { cancel(); lifted = false; over = ''; setLive(null); };
    const nodeAt = (x: number, y: number, more = 0): string => { const a = act.current, hit = (at: { x: number; y: number }) => x > at.x - more && x < at.x + a.wide + more && y > at.y - more && y < at.y + HIGH + more; for (const [id, at] of a.place) if (hit(at)) return id; return hit(a.whole) ? WHOLE : ''; };
    /** Where a track may be let go: a sound into a group, and everything but a shared effect into a shared one. */
    const fits = (id: string): boolean => { const a = act.current, t = a.p.tracks.find((q) => q.id === from), to = a.p.tracks.find((q) => q.id === id); return !!t && id !== from && (id === WHOLE ? !!t.out || !!t.outOff : !!to && ((isGroup(to) && isSound(t)) || (isShared(to) && !isShared(t)))); };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true, onShouldBlockNativeResponder: () => false, onPanResponderTerminationRequest: () => !lifted,
      onPanResponderGrant: (e) => {
        x0 = e.nativeEvent.locationX; y0 = e.nativeEvent.locationY; lifted = false; over = ''; way = null; from = nodeAt(x0, y0);
        if (from === WHOLE) from = '';
        if (!from) { let near = 20; for (const w of act.current.wires) { const d = farFrom(w.curve, x0, y0); if (d < near) { near = d; way = { from: w.from, to: w.to }; } } }
        const { pageX, pageY } = e.nativeEvent;
        timer = setTimeout(() => { if (way) { engine.feel('lift'); anchorAt(pageX, pageY); setWireMenu(way); way = null; from = ''; } else if (from && !isShared(act.current.p.tracks.find((t) => t.id === from)!)) { lifted = true; engine.feel('lift'); setLive({ from, x: x0, y: y0, over: '' }); } }, 300);
      },
      onPanResponderMove: (_, g) => {
        if (!lifted && Math.hypot(g.dx, g.dy) > 9) { cancel(); way = null; if (from && Math.abs(g.dx) > Math.abs(g.dy) && studio().view.mode !== 'recording' && !isShared(act.current.p.tracks.find((t) => t.id === from)!)) { lifted = true; engine.feel('lift'); } else if (Math.hypot(g.dx, g.dy) > 9) from = lifted ? from : ''; }
        if (!lifted) return;
        const x = x0 + g.dx, y = y0 + g.dy, id = nodeAt(x, y, 7), next = id && fits(id) ? id : '';
        if (next !== over) { over = next; if (next) engine.feel(); }
        setLive({ from, x, y, over });
      },
      onPanResponderRelease: () => {
        const id = from, to = over, was = lifted, one = way; end();
        if (was && to) lead(id, to);
        else if (!was && id) { engine.feel(); studio().set({ trackId: id }); }
        // A tap on a wire shows whose it is.
        else if (!was && one) { engine.feel(); studio().set({ trackId: one.from }); }
      },
      onPanResponderTerminate: end,
    }).panHandlers;
  }, []);
  useEffect(() => () => studio().endWay(), []);
  const node = (t: Track) => { const at = place.get(t.id)!, on = t.id === chosen?.id; const over = live?.over === t.id; return <View key={t.id} pointerEvents="none" accessible accessibilityRole="button" accessibilityLabel={t.name} accessibilityState={{ selected: on }} style={[s.node, { left: at.x, top: at.y, width: wide, backgroundColor: on || over ? colorOfTrack(t) : C.card, transform: [{ scale: over ? 1.06 : 1 }] }]}><View style={{ width: 3, alignSelf: 'stretch', borderRadius: 2, marginVertical: 9, backgroundColor: on || over ? C.ink : colorOfTrack(t) }} /><Txt lines={1} style={{ flex: 1, fontSize: 12, fontWeight: '600', color: on || over ? C.ink : t.mute ? C.faint : C.white }}>{t.name}</Txt></View>; };
  return (
    <View style={u.grow}>
      <View style={s.top}><Bare icon="back" label="Back" onPress={st.back} /><Txt style={[u.grow, { fontSize: 19, fontWeight: '700' }]}>Routing</Txt><HelpMark id="routing" /><Ready kind="ways" title="Routing" items={SETUPS} groups={SETUP_GROUPS} what="Chose a set-up" disabled={v.mode === 'recording'} put={(q, x) => x.make(q)} /><AddWay /></View>
      <View style={[u.grow, flat && { flexDirection: 'row' }]}>
      <KeptScroll id={placeName(v)} scrollEnabled={!live} showsVerticalScrollIndicator={false} style={u.grow} contentContainerStyle={{ paddingHorizontal: 14, paddingBottom: 16 }}>
        <View style={{ height: high, width: W }}>
          <Svg width={W} height={high} style={StyleSheet.absoluteFill}>{wires.sort((a, b) => Number(a.on) - Number(b.on)).map((w, i) => <Path key={i} d={w.d} stroke={w.off ? '#5A605A' : w.color} strokeOpacity={w.off ? (w.on ? 0.8 : 0.35) : v.way ? (v.way.from === w.from && v.way.to === w.to ? 1 : 0.14) : w.on ? 1 : 0.22} strokeWidth={v.way && v.way.from === w.from && v.way.to === w.to ? 3.4 : w.on ? 2.2 : 1.6} strokeDasharray={w.off ? [1, 7] : w.share ? (w.before ? [9, 5] : [4, 5]) : undefined} strokeLinecap={w.off ? 'round' : 'butt'} fill="none" />)}{live && <Path d={wire(place.get(live.from)!, live.over ? (live.over === WHOLE ? whole : place.get(live.over)!) : { x: live.x, y: live.y - HIGH / 2 })} stroke={colorOfTrack(p.tracks.find((t) => t.id === live.from))} strokeWidth={3} strokeLinecap="round" fill="none" />}</Svg>
          {p.tracks.map(node)}
          <View style={[s.node, { left: whole.x, top: whole.y, width: wide, backgroundColor: live?.over === WHOLE ? C.brand : C.white, justifyContent: 'center' }]}><Txt lines={1} style={{ fontSize: 12, fontWeight: '700', color: C.black }}>Whole song</Txt></View>
          <View {...hands} collapsable={false} style={StyleSheet.absoluteFill} />
        </View>
      </KeptScroll>
      {chosen && <View style={[s.card, flat && { width: Math.round(width * 0.44) - 14, marginLeft: 0, alignSelf: 'flex-start', maxHeight: '97%' }]}><View style={{ flexDirection: 'row', alignItems: 'center', height: 40 }}><View style={{ width: 9, height: 9, borderRadius: 5, marginRight: 9, backgroundColor: colorOfTrack(chosen) }} /><Txt lines={1} style={[u.grow, { fontSize: 16, fontWeight: '700' }]}>{chosen.name}</Txt><View style={{ marginRight: -10 }}><Dots label={`Options for ${chosen.name}`} size={18} onPress={() => setMenu(chosen.id)} /></View></View>
        <ScrollView style={flat ? { flexShrink: 1 } : { maxHeight: 190 }} showsVerticalScrollIndicator={false}><Ways track={chosen} /></ScrollView></View>}
      </View>
      <TrackMenu trackId={menu} onClose={() => setMenu('')} />
      {wireMenu && <WireMenu way={wireMenu} onClose={() => setWireMenu(null)} />}
    </View>
  );
}
const WHOLE = '*';
/** How far a place is from a wire. */
function farFrom(c: number[], x: number, y: number): number {
  let best = 1e9;
  for (let i = 0; i <= 24; i++) { const t = i / 24, r = 1 - t, a = r * r * r, b = 3 * r * r * t, d = 3 * r * t * t, e = t * t * t; best = Math.min(best, Math.hypot(a * c[0] + b * c[2] + d * c[4] + e * c[6] - x, a * c[1] + b * c[3] + d * c[5] + e * c[7] - y)); }
  return best;
}
/** A track was let go on a group, a shared effect or the whole song. */
function lead(from: string, to: string): void {
  const st = studio(), p = st.view.project, a = p.tracks.find((t) => t.id === from), b = p.tracks.find((t) => t.id === to);
  if (!a) return;
  engine.feel('press');
  st.set({ trackId: from });
  if (b && isShared(b)) { if (sendOf(a, to) === null) st.send(from, to, FIRST_SEND); else st.say(`${a.name} goes into ${b.name} already`); } else st.route(setOut(p, from, b ? to : ''), from);
}
/** Everything about one wire: how much goes through it, hearing it alone, turning it off. */
function WireMenu({ way, onClose }: { way: Way; onClose: () => void }) {
  const v = useStudio(), st = studio(), p = v.project, t = p.tracks.find((x) => x.id === way.from), to = p.tracks.find((x) => x.id === (way.to || t?.out)), share = t?.sends?.find((s) => s.to === way.to), target = way.to ? `sends/${way.to}` : 'gainDb', own = useLined(t, target, way.to ? share?.gainDb ?? -60 : t?.gainDb ?? 0), [live, setLive] = useState<number | null>(null);
  if (!t || (way.to && !share)) return null;
  const color = colorOfTrack(way.to ? to : t), off = way.to ? !!share?.off : !!t.outOff, db = live ?? own, alone = v.way?.from === way.from && v.way.to === way.to;
  return <Pop onClose={onClose}><View style={{ paddingVertical: 8 }}><Txt style={u.popTitle} lines={1}>{`${t.name} into ${to?.name ?? 'the whole song'}`}</Txt>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, height: 40 }}><View style={u.grow}><Slider calm label={`Volume of ${t.name} into ${to?.name ?? 'the whole song'}`} disabled={v.mode === 'recording'} value={toSlider(own)} rest={way.to ? undefined : toSlider(0)} text={`${dbText(db)} dB`} color={color} track={tint(color, 0.35)} onChange={(x) => { const n = fromSlider(x); setLive(n); if (way.to) st.liveSend(t.id, way.to, n); else st.liveGain(t.id, n); }} onDone={(x) => { const n = fromSlider(x); setLive(null); if (way.to) st.send(t.id, way.to, n); else st.mix(t.id, { gainDb: n }); }} /></View><Num plain name={`Volume of ${t.name}`} show={dbText(db)} text={String(Math.round(db * 10) / 10)} note="In dB, from -60 to 12" onSet={(n) => { const x = Math.max(-60, Math.min(12, n)); if (way.to) st.send(t.id, way.to, x); else st.mix(t.id, { gainDb: x }); }} style={{ width: 36, fontSize: 12, textAlign: 'right', color: C.soft }} /></View>
    <Items color={color} tight onClose={onClose} items={[
      { label: 'Listen alone', icon: 'phones', on: alone, stay: true, disabled: v.mode === 'recording', onPress: () => st.hearWay(way.from, way.to) },
      ...(way.to ? [{ label: 'Ignore the volume of the track', note: share?.before ? 'Heard even when the track is turned down' : 'Now it gets softer with the track', icon: 'fork' as const, on: !!share?.before, stay: true, onPress: () => { engine.feel(); st.route(setBefore(p, t.id, way.to, !share?.before), t.id); } }] : []),
      { label: off ? 'Turn on' : 'Turn off', note: !way.to && !off && t.sends?.length ? 'Only its shared effects stay' : undefined, icon: 'gain', stay: true, onPress: () => { engine.feel(); st.route(switchWay(p, t.id, way.to, !off), t.id, off ? 'Turned a way on' : 'Turned a way off'); } },
      { label: 'Automation', icon: 'curve', more: true, onPress: () => st.openLine(t.id, target) },
      ...(way.to ? [{ label: 'Remove', icon: 'trash' as const, danger: true, line: true, onPress: () => st.send(t.id, way.to, null) }] : to ? [{ label: 'Take it out of the group', icon: 'x' as const, line: true, onPress: () => st.route(setOut(p, t.id, ''), t.id) }] : []),
    ]} /></View></Pop>;
}
/** A new group or a new shared effect. The chosen track goes there at once. */
function AddWay() {
  const v = useStudio(), st = studio(), [open, setOpen] = useState(false), p = v.project, id = v.trackId, sound = soundTracks(p).some((t) => t.id === id), any = sound || groupsOf(p).some((t) => t.id === id);
  return <><MenuButton label="Add a group or a shared effect" disabled={v.mode === 'recording'} onPress={() => setOpen(true)} style={u.bare}><Icon name="plus" /></MenuButton>
    <Menu pop onClose={() => setOpen(false)} items={open ? [{ label: 'Group', note: 'Many tracks, one volume and effects', icon: 'layers', disabled: groupsOf(p).length >= MOST_GROUPS, onPress: () => st.newGroup(sound ? id : '') }, ...SHARES.map((x, i) => ({ label: `Shared ${x.name.toLowerCase()}`, note: i ? undefined : 'One effect for many tracks', icon: 'sine' as const, line: !i, disabled: sharedOf(p).length >= MOST_SENDS, onPress: () => st.newShared(x.unit, any ? id : '') }))] : null} /></>;
}
/** Where one track goes: its group, and how much of it into every shared effect. */
export function Ways({ track: t }: { track: Track }) {
  const v = useStudio(), st = studio(), p = v.project, groups = groupsOf(p), shared = sharedOf(p), into = isShared(t) || t.type === 'group' ? feeding(p, t.id) : [], heard = t.effects.filter((e) => e.key), [menu, setMenu] = useState(false), out = p.tracks.find((x) => x.id === t.out);
  return <View style={{ gap: 4, paddingBottom: 4 }}>
    <View style={{ flexDirection: 'row', alignItems: 'center', height: 32 }}><Txt lines={1} style={[u.grow, { fontSize: 13, color: C.soft }]}>{t.outOff ? 'Only into its shared effects' : `Goes into ${out?.name ?? 'the whole song'}`}</Txt><View><Dots label={`Options for the way into ${out?.name ?? 'the whole song'}`} size={16} color={C.soft} onPress={() => setMenu(true)} /></View>{menu && <WireMenu way={{ from: t.id, to: '' }} onClose={() => setMenu(false)} />}</View>
    {t.type !== 'group' && t.type !== 'shared' && groups.length > 0 && <View style={s.pills}>{[{ id: '', name: 'Whole song', color: C.white }, ...groups.map((g) => ({ id: g.id, name: g.name, color: colorOfTrack(g) }))].map((g) => { const on = (t.out ?? '') === g.id; return <Tap key={g.id} label={`Into ${g.name}`} on={on} onPress={() => { engine.feel(); st.route(setOut(p, t.id, g.id), t.id); }} style={[s.pill, on && { backgroundColor: g.color }]}><Txt lines={1} style={{ fontSize: 13, fontWeight: '600', color: on ? C.ink : C.white }}>{g.name}</Txt></Tap>; })}</View>}
    {!isShared(t) && shared.map((x) => <Share key={x.id} from={t} to={x} />)}
    {(t.type === 'group' || isShared(t)) && <Txt style={{ fontSize: 13, color: C.soft, marginBottom: 4 }}>{into.length ? `From ${into.map((x) => x.name).join(', ')}` : 'Nothing goes in yet'}</Txt>}
    {heard.map((e) => <Txt key={e.id} style={{ fontSize: 13, color: C.soft }}>{`${unitOf(e.type)?.name ?? 'An effect'} listens to ${p.tracks.find((x) => x.id === e.key)?.name}`}</Txt>)}
  </View>;
}
function Share({ from, to }: { from: Track; to: Track }) {
  const st = studio(), [menu, setMenu] = useState(false), [live, setLive] = useState<number | null>(null), own = useLined(from, `sends/${to.id}`, sendOf(from, to.id) ?? -60), db = live ?? own, color = colorOfTrack(to);
  return <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}><Txt lines={1} style={{ width: 84, fontSize: 13, fontWeight: '600' }}>{to.name}</Txt><View style={u.grow}><Slider calm label={`${from.name} into ${to.name}`} value={toSlider(own)} text={`${dbText(db)} dB`} color={color} track={tint(color, 0.35)} onChange={(x) => { const n = fromSlider(x); setLive(n); st.liveSend(from.id, to.id, n); }} onDone={(x) => { setLive(null); const n = fromSlider(x); st.send(from.id, to.id, n <= -59.5 && !pointsOf(from, `sends/${to.id}`).length ? null : n); }} /></View><Num plain name={`${from.name} into ${to.name}`} show={dbText(db)} text={String(Math.round(db * 10) / 10)} note="In dB, from -60 to 12" onSet={(n) => st.send(from.id, to.id, Math.max(-60, Math.min(12, n)))} style={{ width: 36, fontSize: 12, textAlign: 'right', color: C.soft }} />{sendOf(from, to.id) !== null && <><View style={{ marginLeft: -6 }}><Dots label={`Options for the way into ${to.name}`} size={16} color={C.soft} onPress={() => setMenu(true)} /></View>{menu && <WireMenu way={{ from: from.id, to: to.id }} onClose={() => setMenu(false)} />}</>}</View>;
}

const s = StyleSheet.create({
  top: { height: 48, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center', marginBottom: 6 }, node: { position: 'absolute', height: HIGH, borderRadius: 11, flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 7 },
  card: { marginHorizontal: 10, marginBottom: 8, borderRadius: 18, backgroundColor: C.card, paddingHorizontal: 14, paddingBottom: 8 }, pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginBottom: 6 }, pill: { height: 34, maxWidth: 150, borderRadius: 17, paddingHorizontal: 13, justifyContent: 'center', backgroundColor: C.chip },
});
