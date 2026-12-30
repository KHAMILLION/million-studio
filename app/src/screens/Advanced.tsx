// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useWindowDimensions, View } from 'react-native';

import { engine } from '../engine';
import { comingOf, PRO } from '../later';
import { studio, useStudio } from '../studio';
import { Icon } from '../ui/icons';
import { KeptScroll } from '../ui/keep';
import { Later, Tap, Txt } from '../ui/parts';
import { C } from '../ui/theme';
import { LaterPage } from './Later';
import { AutomationPage } from './Lines';
import { RoutingPage } from './Routing';

// Advanced: only the tools of people who do this for a living. Everything that
// ordinary work needs is somewhere else: in the track, the mixer, the panels.

export function Advanced() {
  const v = useStudio(), st = studio(), { width } = useWindowDimensions(), wide = Math.floor((width - 28 - 9) / 2), open = comingOf(v.page);
  if (v.page === 'automation') return <AutomationPage />;
  if (v.page === 'routing') return <RoutingPage />;
  if (open) return <LaterPage id={open.id} onBack={st.back} />;
  return (
    <KeptScroll id={'studio/advanced//////'} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 14, paddingTop: 8, paddingBottom: 24, flexDirection: 'row', flexWrap: 'wrap', gap: 9 }}>
      {PRO.map((x) => <Tap key={x.id} label={x.name} onPress={() => { engine.feel(); st.set({ page: x.id }); }} style={{ width: wide, height: 124, borderRadius: 20, backgroundColor: C.card, padding: 14, justifyContent: 'space-between' }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}><Icon name={x.icon} size={25} color={C.brand} />{!x.ready && <Later />}</View>
        <View><Txt lines={1} style={{ fontSize: 16, fontWeight: '700' }}>{x.name}</Txt><Txt lines={2} style={{ fontSize: 12, lineHeight: 16, color: C.soft, marginTop: 2 }}>{x.note}</Txt></View>
      </Tap>)}
    </KeptScroll>
  );
}
