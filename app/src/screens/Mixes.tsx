// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { engine } from '../engine';
import type { Snapshot } from '../format';
import { toSlider } from '../lanes';
import { ALL_KEPT, isMix, KEPT, MIX_GROUPS, noteMix, READY_MIXES, removeMix, renameMix, snapshotsOf, updateMix, type Kept } from '../snapshots';
import { studio, useStudio } from '../studio';
import { placeName } from '../trail';
import { HelpMark } from '../ui/HelpMark';
import { Ready } from '../ui/Ready';
import { Icon } from '../ui/icons';
import { KeptScroll, useKept } from '../ui/keep';
import { AskName, Bare, Button, Dots, Menu, MenuButton, Tap, Toggle, Txt, u } from '../ui/parts';
import { C, colorOfTrack } from '../ui/theme';
import { useScreen } from '../ui/screen';

// Mix Snapshots: whole mixes to compare. A tap brings one back, also while the
// song plays. What is there now can always be had again with Undo.

function Faders({ x, w }: { x: Snapshot; w: number }) {
  const p = useStudio().project, list = x.tracks.slice(0, 9), gap = (w - 12) / Math.max(1, list.length - 1 || 1);
  return <Svg width={w} height={64}>{list.map((t, i) => { const at = list.length === 1 ? w / 2 : 6 + i * gap, y = 58 - toSlider(t.gainDb) * 50, color = colorOfTrack(p.tracks.find((q) => q.id === t.id)); return <Path key={t.id} d={`M${at} 5V60M${at - 5.5} ${y}h11`} stroke={t.mute ? '#4A504A' : color} strokeWidth={3} strokeLinecap="round" />; })}</Svg>;
}
export function MixesPage() {
  const v = useStudio(), st = studio(), p = v.project, { width, wide: flat } = useScreen(), list = snapshotsOf(p), [what, setWhat] = useKept<Kept[]>('mixes/what2', ALL_KEPT), [menu, setMenu] = useState(''), [name, setName] = useState<{ id: string; text: string; note?: boolean } | null>(null), [single, setSingle] = useState(''), from = list.find((x) => x.id === single), wide = Math.floor((Math.min(width, 560) - 28 - 10) / 2), chosen = list.find((x) => x.id === menu);
  useEffect(() => () => studio().endCompare(false), []);
  const foot = <View style={[s.foot, flat && s.footUp]}>{list.length > 0 && <Button icon="sort" label="Compare" style={flat ? s.low : u.grow} disabled={v.mode === 'recording'} onPress={() => { const now = list.find((x) => isMix(p, x.id)), other = [...list].reverse().find((x) => x.id !== now?.id) ?? list[0]; void st.compareMixes('', other.id, true); }} />}<Button kind="main" icon="plus" label="Keep this mix" style={flat ? s.low : { flex: 1.4 }} disabled={v.mode === 'recording'} onPress={st.keepMix} /></View>;
  if (v.compare) return <Against />;
  return (
    <View style={u.grow}>
      <View style={s.top}><Bare icon="back" label="Back" onPress={st.back} /><Txt style={[u.grow, { fontSize: 19, fontWeight: '700' }]}>Mix Snapshots</Txt>{flat && foot}<HelpMark id="snapshots" /><Ready kind="mixes" title="Ready mixes" items={READY_MIXES} groups={MIX_GROUPS} what="Chose a ready mix" disabled={v.mode === 'recording'} put={(q, x) => x.make(q)} /></View>
      <KeptScroll id={placeName(v)} style={u.grow} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 14, paddingTop: 6, paddingBottom: 20, gap: 14 }}>
        {list.length ? <View style={s.grid}>{list.map((x) => { const on = isMix(p, x.id); return <Tap key={x.id} label={on ? `${x.name}, heard now` : `Bring back ${x.name}`} on={on} onPress={() => { if (on) engine.feel(); else st.recallMix(x.id, what); }} style={[s.tile, { width: wide }, on && { backgroundColor: '#1E3A0E' }]}>
          <Faders x={x} w={wide - 32} /><View style={{ flexDirection: 'row', alignItems: 'center', height: 36, marginRight: -12 }}><Txt lines={1} style={[u.grow, { fontSize: 15, fontWeight: '700', color: on ? C.brand : C.white }]}>{x.name}</Txt><Dots label={`Options for ${x.name}`} size={17} color={C.soft} onPress={() => setMenu(x.id)} /></View>{x.note ? <Txt lines={2} style={{ fontSize: 12.5, color: C.soft, marginTop: -8, marginBottom: 6 }}>{x.note}</Txt> : null}</Tap>; })}</View>
          : <View style={s.empty}><Icon name="layers" size={34} color={C.faint} /><Txt style={{ color: C.soft }}>No mixes yet</Txt></View>}
        {list.length > 0 && <View style={s.card}><Txt style={{ fontWeight: '600' }}>What a tap brings back</Txt><View style={{ flexDirection: 'row', gap: 7 }}>{KEPT.map((k) => { const on = what.includes(k.id); return <Tap key={k.id} label={k.name} on={on} onPress={() => { engine.feel(); const next = on ? what.filter((x) => x !== k.id) : [...what, k.id]; if (next.length) setWhat(next); }} style={[s.chip, on && { backgroundColor: C.brand }]}><Txt style={{ fontSize: 14, fontWeight: '600', color: on ? C.ink : C.white }}>{k.name}</Txt></Tap>; })}</View></View>}
      </KeptScroll>
      {!flat && foot}
      <Menu pop title={chosen?.name} onClose={() => setMenu('')} items={chosen ? [
        { label: 'Rename', icon: 'pen', onPress: () => setName({ id: chosen.id, text: chosen.name }) },
        { label: 'Note', icon: 'book', onPress: () => setName({ id: chosen.id, text: chosen.note ?? '', note: true }) },
        { label: 'Only one track of it', icon: 'tracks', more: true, line: true, disabled: v.mode === 'recording', onPress: () => setSingle(chosen.id) },
        { label: 'Compare with the mix now', icon: 'sort', disabled: v.mode === 'recording', onPress: () => void st.compareMixes('', chosen.id, true) },
        { label: 'Replace with the mix now', icon: 'put', onPress: () => st.quietly(updateMix(p, chosen.id), 'Replaced a mix') },
        { label: 'Delete', icon: 'trash', danger: true, line: true, onPress: () => st.quietly(removeMix(p, chosen.id), 'Deleted a mix') },
      ] : null} />
      <Menu pop title={from ? `Which track of ${from.name}?` : ''} onClose={() => setSingle('')} items={from ? p.tracks.filter((t) => from.tracks.some((k) => k.id === t.id)).map((t) => ({ label: t.name, dot: colorOfTrack(t), onPress: () => st.recallMix(from.id, what, t.id) })) : null} />
      <AskName empty={!!name?.note} title={name?.note ? 'Note' : 'Name of the mix'} action="Save" value={name?.text ?? null} onClose={() => setName(null)} onDone={(x) => { if (name) st.quietly(name.note ? noteMix(st.view.project, name.id, x) : renameMix(st.view.project, name.id, x), name.note ? 'Changed a note' : 'Renamed a mix'); }} />
    </View>
  );
}

/** Two mixes, and one tap from one to the other while the song plays. */
function Against() {
  const v = useStudio(), st = studio(), p = v.project, c = v.compare!, list = snapshotsOf(p), [pick, setPick] = useState<'a' | 'b' | ''>(''), { width, wide } = useScreen(), W = (Math.min(width, 620) - 38) / 2, name = (id: string) => (id ? list.find((x) => x.id === id)?.name ?? '' : 'The mix now');
  const off = c.loud && c.loud.every((x) => x > -60) ? Math.abs(c.loud[0] - c.loud[1]) : 0;
  return <View style={u.grow}>
    <View style={s.top}><Bare icon="x" label="Put it back" onPress={() => st.endCompare(false)} /><Txt style={[u.grow, { fontSize: 19, fontWeight: '700' }]}>Compare</Txt><Bare icon={v.mode === 'playing' ? 'stop' : 'play'} label={v.mode === 'playing' ? 'Stop' : 'Play'} onPress={st.toggle} /></View>
    <View style={{ flex: 1, paddingHorizontal: 14, gap: 14, alignItems: 'center', justifyContent: wide ? 'flex-start' : 'center' }}>
      <View style={{ flexDirection: 'row', gap: 10 }}>{(['a', 'b'] as const).map((k) => { const on = c.on === k, x = list.find((q) => q.id === c[k]); return <View key={k} style={{ width: W, gap: 8 }}>
        <Tap label={`Hear ${name(c[k])}`} on={on} onPress={() => { engine.feel('press'); st.hearMix(k); }} style={[s.side, { height: wide ? 110 : 190 }, on && { backgroundColor: C.brand }]}><Txt style={{ fontSize: wide ? 34 : 54, fontWeight: '900', color: on ? C.ink : C.white }}>{k.toUpperCase()}</Txt>{x?.note ? <Txt lines={2} style={{ fontSize: 12.5, textAlign: 'center', color: on ? 'rgba(4,16,2,0.75)' : C.soft }}>{x.note}</Txt> : null}</Tap>
        <MenuButton label={`${k.toUpperCase()} is ${name(c[k])}. Choose another`} onPress={() => setPick(k)} style={s.which}><Txt lines={1} style={{ flexShrink: 1, fontWeight: '600' }}>{name(c[k])}</Txt><Icon name="chev" size={12} color={C.soft} /></MenuButton></View>; })}</View>
      <View style={[s.card, { width: W * 2 + 10, flexDirection: 'row', alignItems: 'center' }]}><View style={u.grow}><Txt style={{ fontWeight: '600' }}>Equally loud</Txt><Txt style={{ fontSize: 13, color: C.soft, marginTop: 2 }}>{v.busy ? 'Listening to both' : !c.even ? 'Louder often seems better' : off >= 0.1 ? `${name(c.loud![0] > c.loud![1] ? c.a : c.b)} is turned down by ${off.toFixed(1)} dB` : 'Both have the same loudness'}</Txt></View>{v.busy ? <ActivityIndicator color={C.brand} /> : <Toggle label="Equally loud" value={c.even} onChange={(x) => void st.compareMixes(c.a, c.b, x)} />}</View>
    </View>
    <View style={[{ paddingHorizontal: 14, paddingVertical: 8 }, wide && { position: 'absolute', top: -2, right: 60, paddingHorizontal: 0 }]}><Button kind="main" icon="check" style={wide && s.low} label={c[c.on] ? `Keep ${name(c[c.on])}` : 'Keep it as it is now'} onPress={() => { engine.feel('press'); st.endCompare(true); }} /></View>
    <Menu pop title={pick.toUpperCase()} onClose={() => setPick('')} items={pick ? [{ id: '', name: 'The mix now' }, ...list].map((x) => ({ label: x.name, on: c[pick] === x.id, onPress: () => void st.compareMixes(pick === 'a' ? x.id : c.a, pick === 'b' ? x.id : c.b, c.even) })) : null} />
  </View>;
}

const s = StyleSheet.create({
  foot: { flexDirection: 'row', gap: 10, paddingHorizontal: 14, paddingVertical: 8 }, footUp: { paddingHorizontal: 0, paddingVertical: 0, marginRight: 8, gap: 8 }, low: { minHeight: 36, height: 36, borderRadius: 18, paddingHorizontal: 14 }, side: { borderRadius: 26, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center', gap: 4, paddingHorizontal: 12 }, which: { height: 38, borderRadius: 19, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, backgroundColor: C.chip },
  top: { height: 48, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center' }, grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 }, tile: { borderRadius: 20, backgroundColor: C.card, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 6, gap: 8 },
  card: { borderRadius: 20, backgroundColor: C.card, padding: 16, gap: 12 }, chip: { flex: 1, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: C.chip }, empty: { alignItems: 'center', gap: 12, paddingVertical: 70 },
});
