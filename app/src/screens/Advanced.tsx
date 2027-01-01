// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { engine } from '../engine';
import { comingOf, PRO, type Coming } from '../later';
import { soundTracks } from '../routes';
import { studio, useStudio } from '../studio';
import { keyName } from '../tune';
import { Icon } from '../ui/icons';
import { KeptScroll } from '../ui/keep';
import { Later, Tap, Txt } from '../ui/parts';
import { C } from '../ui/theme';
import { TONE, Works } from '../ui/Works';
import { AlignPage } from './Align';
import { ArrangerPage } from './Arranger';
import { ChordsPage } from './Chords';
import { LaterPage } from './Later';
import { KeysPage } from './Keys';
import { AutomationPage } from './Lines';
import { MixesPage } from './Mixes';
import { ModsPage } from './Mods';
import { RoutingPage } from './Routing';
import { SlicerPage } from './Slicer';
import { SuitePage } from './Suite';
import { TimePage } from './TimeFx';
import { WarpPage } from './Warp';
import { useScreen } from '../ui/screen';

// Advanced: only the tools of people who do this for a living. Everything that
// ordinary work needs is somewhere else: in the track, the mixer, the panels.

const PAGES: Record<string, () => ReactNode> = { automation: AutomationPage, routing: RoutingPage, align: AlignPage, timefx: TimePage, snapshots: MixesPage, arranger: ArrangerPage, keys: KeysPage, slicer: SlicerPage, warp: WarpPage, modulators: ModsPage, chords: ChordsPage, suite: SuitePage };
/** One line about the song and the engine, like the display of a big desk. */
function Desk() {
  const v = useStudio(), p = v.project, [load, setLoad] = useState(0);
  useEffect(() => { const look = () => setLoad(engine.status().load95 || 0); look(); const t = setInterval(look, 1000); return () => clearInterval(t); }, []);
  const cell = (name: string, value: string, color: string = C.white) => <View key={name} style={{ flex: 1, alignItems: 'center' }}><Txt lines={1} style={{ fontSize: 15, fontWeight: '700', color, fontVariant: ['tabular-nums'] }}>{value}</Txt><Txt lines={1} style={{ fontSize: 10, fontWeight: '700', color: C.soft, marginTop: 1 }}>{name}</Txt></View>;
  return <View accessible accessibilityLabel="The song and the engine" style={s.desk}>{cell('TEMPO', String(p.tempoMap[0].bpm), C.brand)}{cell('KEY', p.key ? keyName(p.key).replace(' major', '').replace(' minor', 'm') : 'None', C.brand)}{cell('TRACKS', String(soundTracks(p).length))}{cell('ENGINE', '48 kHz')}{cell('LOAD', `${Math.round(load * 100)}%`, load >= 0.5 ? C.warn : C.white)}</View>;
}
/** A tool on its own screen: what it does is drawn, and its name stands under it. */
function Tool({ x, wide }: { x: Coming; wide: number }) {
  const tone = TONE[x.id] ?? C.brand;
  return (
    <Tap label={x.name} onPress={() => { engine.feel(); studio().set({ page: x.id }); }} style={[s.tool, { width: wide }]}>
      <View style={s.screen}><Works id={x.id} width={wide - 16} height={((wide - 16) * 96) / 320} /></View>
      <View style={s.under}><View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: x.ready ? tone : '#3A403A' }} /><View style={{ flex: 1 }}><Txt lines={1} style={{ fontSize: 16, fontWeight: '800' }}>{x.name}</Txt><Txt lines={1} style={{ fontSize: 12, color: C.soft, marginTop: 1 }}>{x.note}</Txt></View>{!x.ready && <Later />}<Icon name="right" size={17} color={C.soft} /></View>
    </Tap>
  );
}
export function Advanced() {
  const v = useStudio(), st = studio(), { width, wide: flat } = useScreen(), open = comingOf(v.page);
  const Page = PAGES[v.page];
  if (Page) return <Page />;
  if (open) return <LaterPage id={open.id} onBack={st.back} />;
  return (
    <KeptScroll id={'studio/advanced//////'} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 14, paddingTop: 4, paddingBottom: 24, gap: 10 }}>
      <Desk />
      {flat ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>{PRO.map((x) => <Tool key={x.id} x={x} wide={Math.floor((width - 28 - 20) / 3)} />)}</View> : PRO.map((x) => <Tool key={x.id} x={x} wide={Math.min(width - 28, 560)} />)}
    </KeptScroll>
  );
}
const s = StyleSheet.create({
  desk: { height: 54, borderRadius: 18, backgroundColor: C.card, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 4 },
  tool: { borderRadius: 22, padding: 8, overflow: 'hidden', backgroundColor: C.card }, screen: { borderRadius: 15, overflow: 'hidden', backgroundColor: '#050605' }, under: { height: 50, flexDirection: 'row', alignItems: 'center', gap: 11, paddingHorizontal: 9, marginBottom: -4 },
});
