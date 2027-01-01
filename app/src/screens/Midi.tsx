// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useState } from 'react';
import { ScrollView, View } from 'react-native';

import { engine } from '../engine';
import { readyIns, type Ins } from '../parts';
import { studio } from '../studio';
import { midiName } from '../tune';
import { useHands, useMidi } from '../ui/hands';
import { useKept } from '../ui/keep';
import { Bare, Button, Txt, u } from '../ui/parts';
import { Icon } from '../ui/icons';
import { side, t as q, ToolTop } from '../ui/tool';
import { C } from '../ui/theme';

// Real keys over USB: is one plugged in, does it arrive, and in which octave.

export function MidiPage() {
  const st = studio(), [now, setNow] = useState<{ note: number; vel: number } | null>(null), [shift, setShift] = useKept<number>('midi/shift', 0), [kept] = useKept<{ part: { ins: Ins } } | null>('part/now', null), ins = kept?.part.ins && kept.part.ins.kind !== 'drums' ? kept.part.ins : readyIns('keys-grand');
  const names = useMidi((note, vel) => { if (vel > 0) setNow({ note, vel }); });
  useHands(ins, undefined, undefined, '');
  const turn = (n: number) => { setShift(n); engine.liftAll(); engine.midiShift(n * 12); };
  return (
    <View style={u.grow}>
      <ToolTop title="MIDI keyboard" help="keyboard" />
      <ScrollView contentContainerStyle={{ gap: 14, paddingVertical: 8 }}>
        <View style={[side, q.card, { alignItems: 'center', paddingVertical: 26, gap: 10 }]}><View style={{ width: 62, height: 62, borderRadius: 31, alignItems: 'center', justifyContent: 'center', backgroundColor: names.length ? C.brand : C.chip }}><Icon name="keys" size={28} color={names.length ? C.ink : C.soft} /></View>
          <Txt style={{ fontSize: 17, fontWeight: '800', textAlign: 'center' }}>{names.length ? names.join(', ') : 'No keyboard yet'}</Txt><Txt style={{ color: C.soft, textAlign: 'center', lineHeight: 20, paddingHorizontal: 10 }}>{names.length ? (now ? `${midiName(now.note)}, ${Math.round(now.vel * 100)}% hard` : 'Press a key') : 'Plug it into the phone with a USB cable. Most phones need a small OTG adapter between the two'}</Txt></View>
        <View style={[side, q.card]}><View style={{ flexDirection: 'row', alignItems: 'center' }}><Txt style={[u.grow, { fontSize: 14, fontWeight: '700' }]}>Octave</Txt><Bare icon="minus" size={16} label="An octave lower" disabled={shift <= -3} onPress={() => turn(shift - 1)} /><Txt style={{ width: 36, textAlign: 'center', fontWeight: '700' }}>{shift > 0 ? `+${shift}` : shift}</Txt><Bare icon="plus" size={16} label="An octave higher" disabled={shift >= 3} onPress={() => turn(shift + 1)} /></View><Txt style={{ fontSize: 12.5, color: C.soft, lineHeight: 18 }}>{`You hear ${ins.name}. It plays every instrument, the pads of the drum machine and the piano roll. The sustain pedal works too`}</Txt></View>
        <View style={side}><Button icon="keys" label="Open an instrument" onPress={() => st.set({ tab: 'tracks', page: 'instrument', panel: '', mixer: false })} /></View>
      </ScrollView>
    </View>
  );
}
