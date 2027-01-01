// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useState, type ReactNode } from 'react';
import { View } from 'react-native';

import type { Unit } from '../effects';
import { HELP, WHEN, type HelpId } from '../help';
import { MenuButton, Pop, Txt, u } from './parts';
import { C } from './theme';

// The small question mark beside the name of a tool.

const Head = ({ children }: { children: string }) => <Txt style={{ fontSize: 12, fontWeight: '700', color: C.brand, marginBottom: 3 }}>{children}</Txt>;
const Words = ({ children }: { children: string }) => <Txt style={{ color: C.soft, fontSize: 14, lineHeight: 20 }}>{children}</Txt>;
const Steps = ({ all }: { all: readonly string[] }) => <View style={{ gap: 8, marginTop: 3 }}>{all.map((x, i) => <View key={x} style={{ flexDirection: 'row', gap: 10 }}><View style={{ width: 20, height: 20, borderRadius: 10, backgroundColor: C.chip, alignItems: 'center', justifyContent: 'center' }}><Txt style={{ fontSize: 11, fontWeight: '800' }}>{i + 1}</Txt></View><View style={u.grow}><Words>{x}</Words></View></View>)}</View>;
function Mark({ name, children }: { name: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return <><MenuButton label={`What is ${name}?`} onPress={() => setOpen(true)} style={u.bare}><View style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: C.chip, alignItems: 'center', justifyContent: 'center' }}><Txt style={{ fontSize: 13, lineHeight: 17, fontWeight: '800' }}>?</Txt></View></MenuButton>
    {open && <Pop wide={328} onClose={() => setOpen(false)}><View style={{ padding: 18, gap: 14 }}><Txt style={{ fontSize: 18, fontWeight: '800' }}>{name}</Txt>{children}</View></Pop>}</>;
}
export function HelpMark({ id }: { id: HelpId }) {
  const x = HELP[id];
  return <Mark name={x.name}><Words>{x.what}</Words><View><Head>When</Head><Words>{x.when}</Words></View><View><Head>How</Head><Steps all={x.how} /></View></Mark>;
}
/** The same for an effect, with all of its knobs. */
export function UnitHelp({ unit }: { unit: Unit }) {
  const mix = unit.knobs.find((k) => k.key === 'mix'), first = unit.knobs[0];
  return <Mark name={unit.name}><Words>{`${unit.kind}. ${unit.about}.`}</Words>{WHEN[unit.id] && <View><Head>When</Head><Words>{WHEN[unit.id]}</Words></View>}
    <View><Head>How</Head><Steps all={['Play the song, so you hear every change.', 'Choose a ready setting with the arrows under the picture.', mix ? `Then turn ${first.name}, and ${mix.name} for how much of it you hear.` : `Then turn ${first.name} until it fits.`]} /></View>
    {unit.ways && <View><Head>{unit.ways.names.join(', ')}</Head><Words>{unit.ways.help}</Words></View>}
    {unit.alone && <View><Head>Headphones</Head><Words>{unit.alone.help}</Words></View>}
    {unit.knobs.map((n) => <View key={n.key}><Txt style={{ fontWeight: '700', fontSize: 14 }}>{n.name}</Txt><Words>{n.help}</Words></View>)}</Mark>;
}
