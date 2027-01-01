// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { engine } from '../engine';
import { bringSounds, broughtOf, dropBrought, hearBrought, hearDrum, opened, pickBrought, picking, putBrought, putDrum, renameBrought, type Brought } from '../making';
import { DRUMS, KITS, newPart } from '../parts';
import { SOUND_GROUPS, soundLine, SOUNDS } from '../sounds';
import { ask } from '../ask';
import { studio, useStudio } from '../studio';
import { keep, placeName } from '../trail';
import { KeptScroll, useKept } from '../ui/keep';
import { AskName, Bare, Button, Dots, Menu, Tap, Txt, u } from '../ui/parts';
import { Icon, type IconName } from '../ui/icons';
import { SearchField } from '../ui/SearchField';
import { Chips, side, ToolTop } from '../ui/tool';
import { useScreen } from '../ui/screen';
import { C } from '../ui/theme';

// The sound library: our sounds, our drums, and everything somebody brought
// along. A tap plays one, + lays it in the song or takes it for a pad.

interface Item { id: string; name: string; note: string; group: string; icon: IconName; heard: string; hear: () => void; put: () => void; own?: Brought }
export function LibraryPage() {
  const v = useStudio(), st = studio(), { wide } = useScreen(), [tab, setTab] = useKept<'mine' | 'drums' | 'sounds' | 'kits'>('library/tab', 'sounds'), [find, setFind] = useState(''), [menu, setMenu] = useState<Brought | null>(null), [naming, setNaming] = useState<Brought | null>(null), take = picking.take, mine = broughtOf(), busy = v.mode === 'recording' || !!v.busy;
  useEffect(() => () => { studio().hushSound(); picking.take = null; }, []);
  useEffect(() => { if (take && tab === 'kits') setTab('drums'); }, []);
  const drum = (id: string, name: string) => () => { if (!picking.take) { void putDrum(id); return; } const f = picking.take; picking.take = null; f({ name, drum: id }); st.back(); };
  const all: Record<typeof tab, Item[]> = {
    mine: mine.map((x) => ({ id: x.id, name: x.name, note: `${(x.frames / 48000).toFixed(1)} s${x.bpm ? `, ${x.bpm} BPM` : ''}`, group: '', icon: 'cWave', heard: x.id, hear: () => void hearBrought(x), put: () => void (picking.take ? pickBrought(x) : putBrought(x)), own: x })),
    drums: DRUMS.flatMap((g) => g.drums.map(([id, name]): Item => ({ id, name, note: '', group: g.name, icon: 'pads', heard: `drum/${id}`, hear: () => void hearDrum(id), put: drum(id, name) }))),
    sounds: take ? [] : SOUND_GROUPS.flatMap((g) => SOUNDS.filter((x) => x.group === g).map((x): Item => ({ id: x.id, name: x.name, note: soundLine(x, v.project), group: g, icon: x.icon, heard: x.id, hear: () => void st.hearSound(x), put: () => void st.putSound(x) }))),
    kits: KITS.map((k) => ({ id: k.id, name: k.name, note: k.note, group: '', icon: 'pads', heard: '', hear: () => { keep('drums/now', { clip: '', part: newPart(v.project, k.ins) }); keep('drums/view', 'pads'); opened.id = ''; st.set({ page: 'drums' }); }, put: () => { keep('drums/now', { clip: '', part: newPart(v.project, k.ins) }); st.set({ page: 'drums' }); } })),
  };
  const words = find.trim().toLowerCase(), list = words ? [...all.mine, ...all.drums, ...all.sounds].filter((x) => `${x.name} ${x.group}`.toLowerCase().includes(words)) : all[tab], tabs = [{ id: 'sounds' as const, name: 'Sounds' }, { id: 'drums' as const, name: 'Drums' }, { id: 'kits' as const, name: 'Kits' }, { id: 'mine' as const, name: 'Mine' }].filter((x) => !take || (x.id !== 'sounds' && x.id !== 'kits'));
  const bring = <Button kind="main" icon="plus" label={wide ? 'Bring my own' : 'Bring my own sounds'} disabled={busy} style={wide ? { minHeight: 36, height: 36, borderRadius: 18, paddingHorizontal: 14, marginRight: 8 } : undefined} onPress={() => { setTab('mine'); void bringSounds(); }} />;
  return (
    <View style={u.grow}>
      <ToolTop title={take ? picking.title : 'Sound library'} help="library" foot={bring} />
      <View style={[side, { gap: 8, paddingBottom: 8 }]}><SearchField value={find} onChange={setFind} hint="Find a sound" />{!words && <Chips name="Show" items={tabs} value={take && (tab === 'sounds' || tab === 'kits') ? 'drums' : tab} onPick={setTab} />}</View>
      <KeptScroll id={`${placeName(v)}${tab}`} key={tab} style={u.grow} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 14, paddingBottom: 14 }}>
        {!list.length && <View style={{ alignItems: 'center', gap: 12, paddingTop: 46, paddingHorizontal: 26 }}><Icon name="folder" size={32} color={C.faint} /><Txt style={{ color: C.soft, textAlign: 'center', lineHeight: 21 }}>{words ? 'Nothing with that name' : 'Loops, hits and recordings from your phone. They stay here for every song'}</Txt></View>}
        {list.map((x, i) => { const on = !!x.heard && v.heard === x.heard; return <View key={x.id}>{!!x.group && !words && x.group !== list[i - 1]?.group && <Txt style={{ fontSize: 12.5, fontWeight: '700', color: C.soft, marginTop: i ? 12 : 2, marginBottom: 2 }}>{x.group}</Txt>}
          <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 54 }}><Tap label={on ? `Stop ${x.name}` : `Hear ${x.name}`} on={on} onPress={x.hear} onLongPress={x.own ? () => setMenu(x.own!) : undefined} style={{ flex: 1, minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: 12 }}><View style={{ width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? C.brand : C.chip }}><Icon name={on ? 'stop' : x.icon} size={17} color={on ? C.ink : C.white} /></View><View style={u.grow}><Txt lines={1} style={{ fontSize: 14.5, fontWeight: '700' }}>{x.name}</Txt>{!!x.note && <Txt lines={1} style={{ fontSize: 12, color: C.soft }}>{x.note}</Txt>}</View></Tap>{x.own && !take && <Dots label={`Options for ${x.name}`} size={17} color={C.soft} onPress={() => setMenu(x.own!)} />}<Bare icon={take ? 'check' : 'plus'} label={take ? `Take ${x.name}` : `Add ${x.name} at the line`} disabled={busy} onPress={() => { engine.feel(); x.put(); }} /></View></View>; })}
      </KeptScroll>
      {!wide && <View style={{ paddingHorizontal: 14, paddingVertical: 8 }}>{bring}</View>}
      <Menu title={menu?.name} onClose={() => setMenu(null)} items={menu ? [{ label: 'Hear it', icon: 'play', onPress: () => void hearBrought(menu) }, { label: 'Put it at the line', icon: 'put', onPress: () => void putBrought(menu) }, { label: 'Rename', icon: 'note', line: true, onPress: () => setNaming(menu) }, { label: 'Delete from the library', note: 'Songs that use it keep it', icon: 'trash', danger: true, line: true, onPress: () => void ask({ title: `Delete ${menu.name}?`, text: 'It is taken out of the library. Songs that use it keep it.', yes: 'Delete', danger: true }).then((yes) => { if (yes) void dropBrought(menu.id); }) }] : null} />
      {naming && <AskName title="Name of the sound" value={naming.name} action="Save" onDone={(name) => { void renameBrought(naming.id, name); setNaming(null); }} onClose={() => setNaming(null)} />}
    </View>
  );
}
