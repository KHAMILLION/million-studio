// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { unitOf } from '../effects';
import { engine } from '../engine';
import type { Track } from '../format';
import { dbText, fromSlider, pointsOf, toSlider } from '../lanes';
import { feeding, groupsOf, isShared, MOST_GROUPS, MOST_SENDS, sendOf, setOut, SHARES, sharedOf, soundTracks } from '../routes';
import { studio, useStudio } from '../studio';
import { HelpMark } from '../ui/HelpMark';
import { Icon } from '../ui/icons';
import { Num } from '../ui/Num';
import { useLined } from '../ui/lined';
import { Bare, Dots, Menu, MenuButton, Slider, Tap, Txt, u } from '../ui/parts';
import { C, colorOfTrack, tint } from '../ui/theme';
import { TrackMenu } from './TrackMenu';
import { placeName } from '../trail';
import { KeptScroll } from '../ui/keep';
import { useScreen } from '../ui/screen';

// Routing: a map of where every sound goes. What is chosen on it can be led
// somewhere else below.

const HIGH = 40, STEP = 50;
export function RoutingPage() {
  const v = useStudio(), st = studio(), p = v.project, { width } = useScreen(), W = width - 28, chosen = p.tracks.find((t) => t.id === v.trackId), [menu, setMenu] = useState('');
  const sounds = soundTracks(p), groups = groupsOf(p), shared = sharedOf(p), wide = Math.floor(W * 0.29), two = Math.floor(W * 0.36), three = W - wide, right = groups.length + shared.length, rows = Math.max(sounds.length, right, 1), high = rows * STEP;
  // The middle column stands beside the middle of the tracks.
  const lift = Math.max(0, (Math.max(sounds.length, 1) - right) / 2) * STEP, place = new Map<string, { x: number; y: number }>();
  sounds.forEach((t, i) => place.set(t.id, { x: 0, y: i * STEP + Math.max(0, (right - sounds.length) / 2) * STEP })); [...groups, ...shared].forEach((t, i) => place.set(t.id, { x: two, y: lift + i * STEP }));
  const whole = { x: three, y: high / 2 - STEP / 2 }, wire = (a: { x: number; y: number }, b: { x: number; y: number }) => { const x1 = a.x + wide, y1 = a.y + HIGH / 2, x2 = b.x, y2 = b.y + HIGH / 2, m = (x1 + x2) / 2; return `M${x1} ${y1}C${m} ${y1} ${m} ${y2} ${x2} ${y2}`; };
  // From a group to a shared effect below it: round on the left side of their column.
  const round = (a: { x: number; y: number }, b: { x: number; y: number }) => `M${a.x + 14} ${a.y + HIGH}C${a.x + 14} ${(a.y + b.y) / 2 + HIGH / 2} ${b.x + 14} ${(a.y + b.y) / 2 + HIGH / 2} ${b.x + 14} ${b.y}`;
  const wires: { d: string; color: string; share: boolean; on: boolean }[] = [];
  for (const t of p.tracks) {
    const from = place.get(t.id)!, to = t.out ? place.get(t.out) : undefined, lit = (other = '') => !chosen || chosen.id === t.id || chosen.id === other;
    wires.push({ d: wire(from, to ?? whole), color: colorOfTrack(t), share: false, on: lit(t.out) });
    for (const s of t.sends ?? []) { const b = place.get(s.to); if (b && s.gainDb > -59.5) wires.push({ d: from.x === b.x ? round(from, b) : wire(from, b), color: colorOfTrack(p.tracks.find((x) => x.id === s.to)), share: true, on: lit(s.to) }); }
  }
  const node = (t: Track) => { const at = place.get(t.id)!, on = t.id === chosen?.id; return <Tap key={t.id} label={t.name} on={on} onPress={() => { engine.feel(); st.set({ trackId: t.id }); }} style={[s.node, { left: at.x, top: at.y, width: wide, backgroundColor: on ? colorOfTrack(t) : C.card }]}><View style={{ width: 3, alignSelf: 'stretch', borderRadius: 2, marginVertical: 9, backgroundColor: on ? C.ink : colorOfTrack(t) }} /><Txt lines={1} style={{ flex: 1, fontSize: 12, fontWeight: '600', color: on ? C.ink : t.mute ? C.faint : C.white }}>{t.name}</Txt></Tap>; };
  return (
    <View style={u.grow}>
      <View style={s.top}><Bare icon="back" label="Back" onPress={st.back} /><Txt style={[u.grow, { fontSize: 19, fontWeight: '700' }]}>Routing</Txt><HelpMark id="routing" /><AddWay /></View>
      <KeptScroll id={placeName(v)} showsVerticalScrollIndicator={false} style={u.grow} contentContainerStyle={{ paddingHorizontal: 14, paddingBottom: 16 }}>
        <View style={{ height: high, width: W }}>
          <Svg width={W} height={high} style={StyleSheet.absoluteFill}>{wires.sort((a, b) => Number(a.on) - Number(b.on)).map((w, i) => <Path key={i} d={w.d} stroke={w.color} strokeOpacity={w.on ? 1 : 0.22} strokeWidth={w.on ? 2.2 : 1.6} strokeDasharray={w.share ? [4, 5] : undefined} fill="none" />)}</Svg>
          {p.tracks.map(node)}
          <View style={[s.node, { left: whole.x, top: whole.y, width: wide, backgroundColor: C.white, justifyContent: 'center' }]}><Txt lines={1} style={{ fontSize: 12, fontWeight: '700', color: C.black }}>Whole song</Txt></View>
        </View>
      </KeptScroll>
      {chosen && <View style={s.card}><View style={{ flexDirection: 'row', alignItems: 'center', height: 40 }}><View style={{ width: 9, height: 9, borderRadius: 5, marginRight: 9, backgroundColor: colorOfTrack(chosen) }} /><Txt lines={1} style={[u.grow, { fontSize: 16, fontWeight: '700' }]}>{chosen.name}</Txt><View style={{ marginRight: -10 }}><Dots label={`Options for ${chosen.name}`} size={18} onPress={() => setMenu(chosen.id)} /></View></View>
        <ScrollView style={{ maxHeight: 190 }} showsVerticalScrollIndicator={false}><Ways track={chosen} /></ScrollView></View>}
      <TrackMenu trackId={menu} onClose={() => setMenu('')} />
    </View>
  );
}
/** A new group or a new shared effect. The chosen track goes there at once. */
function AddWay() {
  const v = useStudio(), st = studio(), [open, setOpen] = useState(false), p = v.project, id = v.trackId, sound = soundTracks(p).some((t) => t.id === id), any = sound || groupsOf(p).some((t) => t.id === id);
  return <><MenuButton label="Add a group or a shared effect" disabled={v.mode === 'recording'} onPress={() => setOpen(true)} style={u.bare}><Icon name="plus" /></MenuButton>
    <Menu pop onClose={() => setOpen(false)} items={open ? [{ label: 'Group', note: 'Many tracks, one volume and effects', icon: 'layers', disabled: groupsOf(p).length >= MOST_GROUPS, onPress: () => st.newGroup(sound ? id : '') }, ...SHARES.map((x, i) => ({ label: `Shared ${x.name.toLowerCase()}`, note: i ? undefined : 'One effect for many tracks', icon: 'sine' as const, line: !i, disabled: sharedOf(p).length >= MOST_SENDS, onPress: () => st.newShared(x.unit, any ? id : '') }))] : null} /></>;
}
/** Where one track goes: its group, and how much of it into every shared effect. */
export function Ways({ track: t }: { track: Track }) {
  const v = useStudio(), st = studio(), p = v.project, groups = groupsOf(p), shared = sharedOf(p), into = isShared(t) || t.type === 'group' ? feeding(p, t.id) : [], heard = t.effects.filter((e) => e.key);
  return <View style={{ gap: 4, paddingBottom: 4 }}>
    {t.type !== 'group' && t.type !== 'shared' && groups.length > 0 && <View style={s.pills}>{[{ id: '', name: 'Whole song', color: C.white }, ...groups.map((g) => ({ id: g.id, name: g.name, color: colorOfTrack(g) }))].map((g) => { const on = (t.out ?? '') === g.id; return <Tap key={g.id} label={`Into ${g.name}`} on={on} onPress={() => { engine.feel(); st.route(setOut(p, t.id, g.id), t.id); }} style={[s.pill, on && { backgroundColor: g.color }]}><Txt lines={1} style={{ fontSize: 13, fontWeight: '600', color: on ? C.ink : C.white }}>{g.name}</Txt></Tap>; })}</View>}
    {!isShared(t) && shared.map((x) => <Share key={x.id} from={t} to={x} />)}
    {(t.type === 'group' || isShared(t)) && <Txt style={{ fontSize: 13, color: C.soft, marginBottom: 4 }}>{into.length ? `From ${into.map((x) => x.name).join(', ')}` : 'Nothing goes in yet'}</Txt>}
    {heard.map((e) => <Txt key={e.id} style={{ fontSize: 13, color: C.soft }}>{`${unitOf(e.type)?.name ?? 'An effect'} listens to ${p.tracks.find((x) => x.id === e.key)?.name}`}</Txt>)}
    {!groups.length && !shared.length && t.type !== 'group' && <Txt style={{ fontSize: 13, color: C.faint, marginBottom: 6 }}>Goes straight into the whole song</Txt>}
  </View>;
}
function Share({ from, to }: { from: Track; to: Track }) {
  const st = studio(), [live, setLive] = useState<number | null>(null), own = useLined(from, `sends/${to.id}`, sendOf(from, to.id) ?? -60), db = live ?? own, color = colorOfTrack(to);
  return <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}><Txt lines={1} style={{ width: 84, fontSize: 13, fontWeight: '600' }}>{to.name}</Txt><View style={u.grow}><Slider calm label={`${from.name} into ${to.name}`} value={toSlider(own)} text={`${dbText(db)} dB`} color={color} track={tint(color, 0.35)} onChange={(x) => { const n = fromSlider(x); setLive(n); st.liveSend(from.id, to.id, n); }} onDone={(x) => { setLive(null); const n = fromSlider(x); st.send(from.id, to.id, n <= -59.5 && !pointsOf(from, `sends/${to.id}`).length ? null : n); }} /></View><Num plain name={`${from.name} into ${to.name}`} show={dbText(db)} text={String(Math.round(db * 10) / 10)} note="In dB, from -60 to 12" onSet={(n) => st.send(from.id, to.id, Math.max(-60, Math.min(12, n)))} style={{ width: 36, fontSize: 12, textAlign: 'right', color: C.soft }} /></View>;
}

const s = StyleSheet.create({
  top: { height: 48, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center', marginBottom: 6 }, node: { position: 'absolute', height: HIGH, borderRadius: 11, flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 7 },
  card: { marginHorizontal: 10, marginBottom: 8, borderRadius: 18, backgroundColor: C.card, paddingHorizontal: 14, paddingBottom: 8 }, pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginBottom: 6 }, pill: { height: 34, maxWidth: 150, borderRadius: 17, paddingHorizontal: 13, justifyContent: 'center', backgroundColor: C.chip },
});
