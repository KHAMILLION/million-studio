// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View, type ScrollViewInstance } from 'react-native';

import { findRegion } from '../edit';
import { engine } from '../engine';
import { beatsPerBar } from '../format';
import { chordName, chordsOf, LENGTHS, MOST_BARS, NEW_KEYS, PATTERNS, STEPS, toggleKey, type KeysPlan } from '../keys';
import { PHRASES, phrase } from '../ready';
import { SOUNDS } from '../sounds';
import { studio, useStudio } from '../studio';
import { midiName, NOTES } from '../tune';
import { placeName } from '../trail';
import { HelpMark } from '../ui/HelpMark';
import { Ready } from '../ui/Ready';
import { Icon } from '../ui/icons';
import { KeptScroll, useKept } from '../ui/keep';
import { Num } from '../ui/Num';
import { Bare, Button, Tap, Txt, u } from '../ui/parts';
import { C, colorOfTrack, tint } from '../ui/theme';
import { useScreen } from '../ui/screen';

// Play on Keys: one sound becomes an instrument. Choose the sound, a chord for
// every bar, and a pattern. Listen plays it alone, Put in the song lays one new
// clip at the line.

const LOW = 48, HIGH = 84, BLACK = [1, 3, 6, 8, 10], WHITE = 38;
const isBlack = (n: number) => BLACK.includes(n % 12);

function Keyboard({ notes, root, onKey, color, look }: { /** Changes when the chord is another one, not when one key of it is. */ look: number; notes: number[]; root: number; color: string; onKey: (n: number) => void }) {
  const list = useRef<ScrollViewInstance>(null), all = Array.from({ length: HIGH - LOW + 1 }, (_, i) => LOW + i), whites = all.filter((n) => !isBlack(n)), place = (n: number) => whites.filter((w) => w < n).length * WHITE, { width } = useScreen();
  // The chord stands in the middle of what can be seen.
  const first = useRef(true);
  useEffect(() => { const from = notes.length ? place(notes[0]) : place(60), to = notes.length ? place(notes[notes.length - 1]) + WHITE : from + 8 * WHITE, x = Math.max(0, 14 + (from + to) / 2 - width / 2), t = setTimeout(() => list.current?.scrollTo({ x, animated: !first.current }), 0); first.current = false; return () => clearTimeout(t); }, [look]);
  return (
    <ScrollView ref={list} horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ width: whites.length * WHITE + 28, paddingHorizontal: 14 }}>
      <View style={{ width: whites.length * WHITE, height: 138 }}>
        {[...whites, ...all.filter(isBlack)].map((n) => { const black = isBlack(n), on = notes.includes(n), own = Math.round(root) === n; return (
          <Tap key={n} label={midiName(n)} on={on} onPress={() => { engine.feel(); onKey(n); }} style={[s.key, black ? { left: place(n) - 13, width: 26, height: 84, backgroundColor: on ? color : '#121412' } : { left: place(n) + 1, width: WHITE - 2, height: 138, backgroundColor: on ? color : '#E9ECE7' }]}>
            {own && <View style={{ width: 7, height: 7, borderRadius: 4, marginBottom: 6, backgroundColor: on ? C.ink : black ? C.white : C.black }} />}{!black && n % 12 === 0 && <Txt style={{ fontSize: 11, fontWeight: '700', color: C.black }}>{midiName(n)}</Txt>}
          </Tap>); })}
      </View>
    </ScrollView>
  );
}
function Choice<T extends string | number>({ name, items, value, onPick }: { name: string; items: readonly { id: T; name: string }[]; value: T; onPick: (x: T) => void }) {
  return <View style={{ gap: 8 }}><Txt style={s.head}>{name}</Txt><View style={{ flexDirection: 'row', gap: 6 }}>{items.map((x) => { const on = x.id === value; return <Tap key={String(x.id)} label={`${name}: ${x.name}`} on={on} onPress={() => { engine.feel(); onPick(x.id); }} style={[s.chip, { flexGrow: 1, flexBasis: 0, minWidth: x.name.length > 7 ? 86 : 0 }, on && { backgroundColor: C.white }]}><Txt lines={1} style={{ fontSize: 13, fontWeight: '600', color: on ? C.black : C.white }}>{x.name}</Txt></Tap>; })}</View></View>;
}
export function KeysPage() {
  const v = useStudio(), st = studio(), p = v.project, f = findRegion(p, v.regionId), clip = f?.region.id ?? '', playable = SOUNDS.filter((x) => x.midi);
  const [plan, setPlan] = useKept<KeysPlan>('keys/plan', { ...NEW_KEYS, chords: [chordsOf(p.key)[0].notes] }), [at, setAt] = useKept<number>('keys/at', 0), [source, setSource] = useKept<string>('keys/source', clip ? 'clip' : 'flute'), [roots, setRoots] = useKept<Record<string, number>>('keys/roots', {}), [seeking, setSeeking] = useState(false), old = useRef<KeysPlan | null>(null);
  const sound = source === 'clip' && clip ? undefined : playable.find((x) => x.id === source) ?? playable.find((x) => x.id === 'flute')!, root = sound ? 0 : roots[clip] || 60, now = Math.min(at, plan.chords.length - 1), chord = plan.chords[now] ?? [], color = sound ? C.brand : colorOfTrack(f!.track), [look, setLook] = useState(0), change = (x: Partial<KeysPlan>) => setPlan({ ...plan, ...x }), setChord = (notes: number[]) => change({ chords: plan.chords.map((c, i) => (i === now ? notes : c)) });
  // The note of a clip is looked for once, when it is first used here.
  useEffect(() => { if (sound || !clip || roots[clip] !== undefined || seeking) return; setSeeking(true); void st.noteOf(clip).then((n) => { setRoots({ ...roots, [clip]: n ? Math.max(24, Math.min(96, Math.round(n))) : 0 }); setSeeking(false); }); }, [clip, sound?.id]);
  useEffect(() => () => studio().hushSound(), []);
  const from = { sound, region: clip, root }, busy = v.mode === 'recording' || !!v.busy, chords = chordsOf(p.key);
  return (
    <View style={u.grow}>
      <View style={s.top}><Bare icon="back" label="Back" onPress={st.back} /><Txt style={[u.grow, { fontSize: 19, fontWeight: '700' }]}>Play on Keys</Txt><HelpMark id="keys" /><Ready kind="keys" play={{ on: v.heard === 'keys', toggle: () => (v.heard === 'keys' ? st.hushSound() : void st.playKeys(plan, from, false)) }} title="Play on Keys" color={color} items={PHRASES} groups={['Chords', 'Runs', 'Bass']} disabled={busy}
            begin={() => { old.current = plan; }} run={(x) => { setPlan(x.plan ?? phrase(x, p.key, plan.dice)); setAt(0); setLook(look + 1); }} drop={() => { if (old.current) setPlan(old.current); }}
            own={(o) => ({ ...PHRASES[0], id: o.id, name: o.name, note: '', group: 'Mine', own: true, plan: o.data as KeysPlan })} mine={() => plan} />{plan.pattern === 'random' && <Bare icon="loop" label="Throw the dice again" onPress={() => { engine.feel(); change({ dice: plan.dice + 1 }); }} />}</View>
      <KeptScroll id={placeName(v)} style={u.grow} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingTop: 4, paddingBottom: 18, gap: 18 }}>
        <View style={{ gap: 8 }}><Txt style={[s.head, s.side]}>Sound</Txt>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 14, gap: 6 }}>
            {f && <Tap label={`The chosen clip, ${f.track.name}`} on={!sound} onPress={() => { engine.feel(); setSource('clip'); }} style={[s.chip, s.wide, !sound && { backgroundColor: colorOfTrack(f.track) }]}><Icon name="cWave" size={16} color={!sound ? C.ink : C.white} /><Txt lines={1} style={{ fontSize: 13, fontWeight: '600', color: !sound ? C.ink : C.white, maxWidth: 130 }}>{f.track.name}</Txt></Tap>}
            {playable.map((x) => { const on = x.id === sound?.id; return <Tap key={x.id} label={x.name} on={on} onPress={() => { engine.feel(); setSource(x.id); }} style={[s.chip, s.wide, on && { backgroundColor: C.brand }]}><Txt style={{ fontSize: 13, fontWeight: '600', color: on ? C.ink : C.white }}>{x.name}</Txt></Tap>; })}
          </ScrollView>
          {!f && <Txt style={[s.side, s.hint]}>Choose a clip in the song to play that one</Txt>}
          {!sound && <View style={[s.side, { flexDirection: 'row', alignItems: 'center', gap: 4 }]}><Txt style={{ color: C.soft, flex: 1, fontSize: 13 }}>{seeking ? 'Finding its note' : roots[clip] ? 'Its own note' : 'No clear note. It counts as'}</Txt><Bare icon="minus" size={16} label="Half a tone lower" onPress={() => setRoots({ ...roots, [clip]: Math.max(24, root - 1) })} /><Txt style={{ width: 44, textAlign: 'center', fontWeight: '700' }}>{midiName(root)}</Txt><Bare icon="plus" size={16} label="Half a tone higher" onPress={() => setRoots({ ...roots, [clip]: Math.min(96, root + 1) })} /></View>}
        </View>
        <View style={{ gap: 8 }}><View style={[s.side, { flexDirection: 'row', alignItems: 'center', height: 28 }]}><Txt style={[s.head, u.grow]}>A chord for every bar</Txt>{plan.chords.length > 1 && <Bare icon="trash" size={17} color={C.soft} label="Take this bar out" onPress={() => { engine.feel(); change({ chords: plan.chords.filter((_, i) => i !== now) }); setAt(Math.max(0, now - 1)); }} />}</View>
          <View style={[s.side, { flexDirection: 'row', flexWrap: 'wrap', gap: 6 }]}>{plan.chords.map((c, i) => { const on = i === now; return <Tap key={i} label={`Bar ${i + 1}, ${chordName(c)}`} on={on} onPress={() => { engine.feel(); setAt(i); }} style={[s.bar, { backgroundColor: on ? color : tint(color, 0.22) }]}><Txt lines={1} style={{ fontSize: 14, fontWeight: '800', color: on ? C.ink : C.white }}>{chordName(c)}</Txt></Tap>; })}
            {plan.chords.length < MOST_BARS && <Tap label="One more bar" onPress={() => { engine.feel(); const next = [...plan.chords]; next.splice(now + 1, 0, chord); change({ chords: next }); setAt(now + 1); }} style={[s.bar, { backgroundColor: C.chip }]}><Icon name="plus" size={17} /></Tap>}</View>
        </View>
        <Keyboard look={look * 100 + now} notes={chord} root={root} color={color} onKey={(n) => setChord(toggleKey(chord, n))} />
        <View style={{ gap: 8 }}><Txt style={[s.head, s.side]}>{p.key ? 'Chords of the key' : `Chords of ${NOTES[0]} major`}</Txt><View style={[s.side, { flexDirection: 'row', gap: 6 }]}>{chords.map((c) => { const on = String(c.notes) === String(chord); return <Tap key={c.name} label={`Chord ${c.name}`} on={on} onPress={() => { engine.feel(); setChord(c.notes); setLook(look + 1); }} style={[s.chip, { flex: 1, paddingHorizontal: 0 }, on && { backgroundColor: C.white }]}><Txt lines={1} style={{ fontSize: 12.5, fontWeight: '700', color: on ? C.black : C.white }}>{c.name}</Txt></Tap>; })}</View></View>
        <View style={[s.side, { gap: 16 }]}>
          <Choice name="Pattern" value={plan.pattern} items={PATTERNS.slice(0, 3)} onPick={(pattern) => change({ pattern })} /><View style={{ marginTop: -10 }}><View style={{ flexDirection: 'row', gap: 6 }}>{PATTERNS.slice(3).map((x) => { const on = x.id === plan.pattern; return <Tap key={x.id} label={`Pattern: ${x.name}`} on={on} onPress={() => { engine.feel(); change({ pattern: x.id }); }} style={[s.chip, { flex: 1 }, on && { backgroundColor: C.white }]}><Txt style={{ fontSize: 13, fontWeight: '600', color: on ? C.black : C.white }}>{x.name}</Txt></Tap>; })}</View></View>
          <Choice name="How often" value={plan.step} items={STEPS.map((x, id) => ({ id, name: x.name })).filter((x) => STEPS[x.id].beats <= beatsPerBar(p))} onPick={(step) => change({ step })} />
          <Choice name="How long each note" value={plan.length} items={LENGTHS.map((x, id) => ({ id, name: x.name }))} onPick={(length) => change({ length })} />
          <View style={{ flexDirection: 'row', alignItems: 'center' }}><Txt style={[s.head, u.grow]}>Times over</Txt><Bare icon="minus" size={16} label="Fewer times" disabled={plan.times < 2} onPress={() => change({ times: plan.times - 1 })} /><Num name="Times over" show={String(plan.times)} text={String(plan.times)} onSet={(x) => change({ times: Math.max(1, Math.min(8, Math.round(x))) })} style={{ width: 40, alignItems: 'center' }} /><Bare icon="plus" size={16} label="More times" disabled={plan.times > 7} onPress={() => change({ times: plan.times + 1 })} /></View>
        </View>
      </KeptScroll>
      <View style={s.foot}><Button icon={v.heard === 'keys' ? 'stop' : 'phones'} label={v.heard === 'keys' ? 'Stop' : 'Listen'} disabled={busy} style={u.grow} onPress={() => (v.heard === 'keys' ? st.hushSound() : void st.playKeys(plan, from, false))} /><Button kind="main" icon="put" label="Put in the song" disabled={busy} style={{ flex: 1.5 }} onPress={() => void st.playKeys(plan, from, true)} /></View>
    </View>
  );
}
const s = StyleSheet.create({
  top: { height: 48, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center' }, side: { marginHorizontal: 14 }, head: { fontSize: 13, fontWeight: '700', color: C.soft }, hint: { fontSize: 12.5, color: C.faint },
  chip: { height: 36, borderRadius: 18, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: C.chip }, wide: { flexDirection: 'row', gap: 6, paddingHorizontal: 13 }, bar: { minWidth: 62, height: 42, borderRadius: 13, paddingHorizontal: 10, alignItems: 'center', justifyContent: 'center' },
  key: { position: 'absolute', top: 0, borderBottomLeftRadius: 7, borderBottomRightRadius: 7, alignItems: 'center', justifyContent: 'flex-end', paddingBottom: 7 }, foot: { flexDirection: 'row', gap: 10, paddingHorizontal: 14, paddingVertical: 8 },
});
