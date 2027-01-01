// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { engine } from '../engine';
import type { Snapshot } from '../format';
import { toSlider } from '../lanes';
import { isMix, KEPT, removeMix, renameMix, snapshotsOf, updateMix, type Kept } from '../snapshots';
import { studio, useStudio } from '../studio';
import { placeName } from '../trail';
import { HelpMark } from '../ui/HelpMark';
import { Icon } from '../ui/icons';
import { KeptScroll, useKept } from '../ui/keep';
import { AskName, Bare, Button, Dots, Menu, Tap, Txt, u } from '../ui/parts';
import { C, colorOfTrack } from '../ui/theme';
import { useScreen } from '../ui/screen';

// Mix Snapshots: whole mixes to compare. A tap brings one back, also while the
// song plays. What is there now can always be had again with Undo.

function Faders({ x, w }: { x: Snapshot; w: number }) {
  const p = useStudio().project, list = x.tracks.slice(0, 9), gap = (w - 12) / Math.max(1, list.length - 1 || 1);
  return <Svg width={w} height={64}>{list.map((t, i) => { const at = list.length === 1 ? w / 2 : 6 + i * gap, y = 58 - toSlider(t.gainDb) * 50, color = colorOfTrack(p.tracks.find((q) => q.id === t.id)); return <Path key={t.id} d={`M${at} 5V60M${at - 5.5} ${y}h11`} stroke={t.mute ? '#4A504A' : color} strokeWidth={3} strokeLinecap="round" />; })}</Svg>;
}
export function MixesPage() {
  const v = useStudio(), st = studio(), p = v.project, { width } = useScreen(), list = snapshotsOf(p), [what, setWhat] = useKept<Kept[]>('mixes/what', ['volume', 'effects', 'tune']), [menu, setMenu] = useState(''), [name, setName] = useState<{ id: string; text: string } | null>(null), wide = Math.floor((Math.min(width, 560) - 28 - 10) / 2), chosen = list.find((x) => x.id === menu);
  return (
    <View style={u.grow}>
      <View style={s.top}><Bare icon="back" label="Back" onPress={st.back} /><Txt style={[u.grow, { fontSize: 19, fontWeight: '700' }]}>Mix Snapshots</Txt><HelpMark id="snapshots" /></View>
      <KeptScroll id={placeName(v)} style={u.grow} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 14, paddingTop: 6, paddingBottom: 20, gap: 14 }}>
        {list.length ? <View style={s.grid}>{list.map((x) => { const on = isMix(p, x.id); return <Tap key={x.id} label={on ? `${x.name}, heard now` : `Bring back ${x.name}`} on={on} onPress={() => { if (on) engine.feel(); else st.recallMix(x.id, what); }} style={[s.tile, { width: wide }, on && { backgroundColor: '#1E3A0E' }]}>
          <Faders x={x} w={wide - 32} /><View style={{ flexDirection: 'row', alignItems: 'center', height: 36, marginRight: -12 }}><Txt lines={1} style={[u.grow, { fontSize: 15, fontWeight: '700', color: on ? C.brand : C.white }]}>{x.name}</Txt><Dots label={`Options for ${x.name}`} size={17} color={C.soft} onPress={() => setMenu(x.id)} /></View></Tap>; })}</View>
          : <View style={s.empty}><Icon name="layers" size={34} color={C.faint} /><Txt style={{ color: C.soft }}>No mixes yet</Txt></View>}
        {list.length > 0 && <View style={s.card}><Txt style={{ fontWeight: '600' }}>What a tap brings back</Txt><View style={{ flexDirection: 'row', gap: 7 }}>{KEPT.map((k) => { const on = what.includes(k.id); return <Tap key={k.id} label={k.name} on={on} onPress={() => { engine.feel(); const next = on ? what.filter((x) => x !== k.id) : [...what, k.id]; if (next.length) setWhat(next); }} style={[s.chip, on && { backgroundColor: C.brand }]}><Txt style={{ fontSize: 14, fontWeight: '600', color: on ? C.ink : C.white }}>{k.name}</Txt></Tap>; })}</View></View>}
      </KeptScroll>
      <View style={{ paddingHorizontal: 14, paddingVertical: 8 }}><Button kind="main" icon="plus" label="Keep this mix" disabled={v.mode === 'recording'} onPress={st.keepMix} /></View>
      <Menu pop title={chosen?.name} onClose={() => setMenu('')} items={chosen ? [
        { label: 'Rename', icon: 'pen', onPress: () => setName({ id: chosen.id, text: chosen.name }) },
        { label: 'Replace with the mix now', icon: 'put', onPress: () => st.quietly(updateMix(p, chosen.id), 'Replaced a mix') },
        { label: 'Delete', icon: 'trash', danger: true, line: true, onPress: () => st.quietly(removeMix(p, chosen.id), 'Deleted a mix') },
      ] : null} />
      <AskName title="Name of the mix" action="Save" value={name?.text ?? null} onClose={() => setName(null)} onDone={(x) => { if (name) st.quietly(renameMix(st.view.project, name.id, x), 'Renamed a mix'); }} />
    </View>
  );
}

const s = StyleSheet.create({
  top: { height: 48, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center' }, grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 }, tile: { borderRadius: 20, backgroundColor: C.card, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 6, gap: 8 },
  card: { borderRadius: 20, backgroundColor: C.card, padding: 16, gap: 12 }, chip: { flex: 1, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: C.chip }, empty: { alignItems: 'center', gap: 12, paddingVertical: 70 },
});
