// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { StyleSheet, View } from 'react-native';

import { engine } from '../engine';
import { SOUND_GROUPS, soundLine, SOUNDS } from '../sounds';
import { studio, useStudio } from '../studio';
import { placeName } from '../trail';
import { Icon } from '../ui/icons';
import { KeptScroll, useKept } from '../ui/keep';
import { Bare, Tap, Txt, u } from '../ui/parts';
import { C } from '../ui/theme';
import { PanelTop } from './Panels';

// Milli Sounds: sounds of our own, worked out by the engine for this song.
// A tap on one plays it, + lays it at the line.

export function SoundsPanel() {
  const v = useStudio(), st = studio(), [group, setGroup] = useKept<string>('sounds/group', 'All'), list = SOUNDS.filter((x) => group === 'All' || x.group === group);
  return (
    <View style={u.grow}>
      <PanelTop icon="folder" title="Milli Sounds" right={<Bare icon="keys" label="Play on Keys" onPress={() => { st.hushSound(); st.set({ tab: 'advanced', page: 'keys', panel: '' }); }} />} />
      <View style={s.groups}>{['All', ...SOUND_GROUPS].map((x) => <Tap key={x} label={x} on={x === group} onPress={() => { engine.feel(); setGroup(x); }} style={[s.group, x === group && { backgroundColor: C.white }]}><Txt lines={1} style={{ fontSize: 12.5, fontWeight: '600', color: x === group ? C.black : C.white }}>{x}</Txt></Tap>)}</View>
      <KeptScroll id={placeName(v)} style={u.grow} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 14, paddingBottom: 14 }}>
        {list.map((x) => { const on = v.heard === x.id; return (
          <View key={x.id} style={s.row}>
            <Tap label={on ? `Stop ${x.name}` : `Hear ${x.name}`} on={on} onPress={() => void st.hearSound(x)} style={s.main}><View style={[s.sign, on && { backgroundColor: C.brand }]}><Icon name={on ? 'stop' : x.icon} size={19} color={on ? C.ink : C.white} /></View>
              <View style={u.grow}><Txt lines={1} style={{ fontSize: 15, fontWeight: '700' }}>{x.name}</Txt><Txt lines={1} style={{ fontSize: 12.5, color: C.soft, marginTop: 1 }}>{soundLine(x, v.project)}</Txt></View></Tap>
            <Bare icon="plus" label={`Add ${x.name} at the line`} onPress={() => void st.putSound(x)} />
          </View>); })}
      </KeptScroll>
    </View>
  );
}
const s = StyleSheet.create({
  groups: { flexDirection: 'row', gap: 6, paddingHorizontal: 14, paddingBottom: 8 }, group: { flexGrow: 1, height: 32, borderRadius: 16, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: C.chip },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 60 }, main: { flex: 1, minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: 13 }, sign: { width: 42, height: 42, borderRadius: 14, backgroundColor: C.chip, alignItems: 'center', justifyContent: 'center' },
});
