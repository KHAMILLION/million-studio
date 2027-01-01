// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { resizeStretch, stretches } from '../arrange';
import { framesPerBar } from '../edit';
import { engine } from '../engine';
import { studio, useStudio } from '../studio';
import { Num } from '../ui/Num';
import { AskName, Bare, Button, Dialog, Tap, Txt, u } from '../ui/parts';
import { C } from '../ui/theme';

// How long a part of the song is, asked in bars.

/** How many empty bars, and where. */
export const AskBars = ({ at, onClose }: { at: number | null; onClose: () => void }) => <AskName title="How many empty bars?" numeric action="Add" value={at === null ? null : '4'} onClose={onClose} onDone={(x) => { const n = parseInt(x, 10); if (at !== null && n > 0) studio().addBars(at, n); else studio().say('Please type a number.'); }} />;
/** A part with fewer bars, or with more: silence, or its last bars once more. */
export function Length({ at, onClose }: { at: number; onClose: () => void }) {
  const v = useStudio(), st = studio(), p = v.project, bar = framesPerBar(p), x = stretches(p)[at], own = Math.max(1, Math.round((x.to - x.from) / bar)), [n, setN] = useState(own), [again, setAgain] = useState(true), turn = Math.min(4, own), set = (k: number) => { engine.feel(); setN(Math.max(1, Math.min(128, k))); };
  return <Dialog low title={x.name || 'This part'} onClose={onClose}>
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 }}><Bare icon="minus" label="One bar less" disabled={n < 2} onPress={() => set(n - 1)} /><Num name="Bars" show={`${n} ${n === 1 ? 'bar' : 'bars'}`} text={String(n)} onSet={set} style={{ fontSize: 22, fontWeight: '800', minWidth: 90, textAlign: 'center' }} /><Bare icon="plus" label="One bar more" onPress={() => set(n + 1)} /></View>
    <Txt style={{ textAlign: 'center', fontSize: 13.5, color: C.soft }}>{n < own ? `The last ${own - n === 1 ? 'bar goes' : `${own - n} bars go`}` : n > own ? `${n - own} more, filled with` : 'As it is now'}</Txt>
    {n > own && <View style={s.pair}>{([[`Its last ${turn === 1 ? 'bar' : `${turn} bars`}`, true], ['Silence', false]] as const).map(([name, k]) => <Tap key={name} label={name} on={again === k} onPress={() => { engine.feel(); setAgain(k); }} style={[s.half, again === k && { backgroundColor: C.white }]}><Txt style={{ fontSize: 13.5, fontWeight: '600', color: again === k ? C.black : C.white }}>{name}</Txt></Tap>)}</View>}
    <View style={u.pair}><Button label="Cancel" onPress={onClose} style={u.grow} /><Button kind="main" label="Set" disabled={n === own} style={u.grow} onPress={() => { onClose(); st.arrange(resizeStretch(st.view.project, at, n * bar, again ? turn * bar : 0), n < own ? 'Made a part shorter' : 'Made a part longer'); }} /></View>
  </Dialog>;
}


const s = StyleSheet.create({
  pair: { height: 40, borderRadius: 20, flexDirection: 'row', backgroundColor: C.chip, padding: 3 }, half: { flex: 1, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
});
