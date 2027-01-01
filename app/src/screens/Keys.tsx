// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View, type ScrollViewInstance } from 'react-native';

import { findRegion, framesPerBar } from '../edit';
import { engine } from '../engine';
import { barsFor, chordsIn } from '../chords';
import { given } from '../making';
import { beatsPerBar } from '../format';
import { asKind, chordName, chordsOf, closeChords, KINDS, kindOfChord, LENGTHS, MOST_BARS, mostTimes, NEW_KEYS, PATTERNS, PLAIN, shapeOf, STEPS, toggleKey, turnOver, type KeysPlan, type KeysShape } from '../keys';
import { MOODS, PHRASES, phrase } from '../ready';
import { SOUNDS } from '../sounds';
import { studio, useStudio } from '../studio';
import { midiName, NOTES } from '../tune';
import { placeName } from '../trail';
import { HelpMark } from '../ui/HelpMark';
import { Ready } from '../ui/Ready';
import { Icon } from '../ui/icons';
import { KeptScroll, useKept } from '../ui/keep';
import { Num } from '../ui/Num';
import { Bare, Button, Menu, MenuButton, Slider, Tap, Txt, u } from '../ui/parts';
import { C, colorOfTrack, tint } from '../ui/theme';
import { useScreen } from '../ui/screen';

// Play on Keys: one sound becomes an instrument. Choose the sound, a chord for
// every bar, and a pattern. Listen plays it alone, Put in the song lays one new
// clip at the line. Such a clip can be opened here again and changed.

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
const pc = (n: number) => `${Math.round(n * 100)}%`, ms = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)} s` : `${Math.round(n)} ms`);
/** Short times get most of the way. */
const toMs = (n: number, most: number) => Math.pow(Math.max(0, Math.min(1, n / most)), 1 / 3), fromMs = (x: number, most: number) => Math.round(Math.pow(x, 3) * most);
function Level({ name, note, value, show, text, read, rest, color, onDone }: { name: string; note?: string; value: number; show: string; text: string; read: (n: number) => number; rest: number; color: string; onDone: (x: number) => void }) {
  return <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 34 }}><View style={{ width: 84 }}><Txt lines={1} style={{ fontSize: 13.5, fontWeight: '600' }}>{name}</Txt></View><View style={u.grow}><Slider calm label={note ? `${name}. ${note}` : name} color={color} value={value} rest={rest} onChange={() => {}} onDone={(x) => onDone(Math.round(x * 1000) / 1000)} /></View><Num plain name={name} note={note} show={show} text={text} onSet={(n) => onDone(Math.max(0, Math.min(1, read(n))))} style={{ width: 52, fontSize: 13, textAlign: 'right', color: C.soft }} /></View>;
}
export function KeysPage() {
  const v = useStudio(), st = studio(), p = v.project, [openId, setOpenId] = useKept<string>('keys/open', ''), opened = findRegion(p, st.keysOpen || openId), made = opened && p.assets.find((a) => a.id === opened.region.clips.find((c) => c.type === 'audio')?.asset)?.keys, f = opened && made ? null : findRegion(p, v.regionId), clip = f?.region.id ?? '', playable = SOUNDS.filter((x) => x.midi);
  const [handed, setHanded] = useKept<typeof given.piece>('keys/given', null);
  const [plan, setPlan] = useKept<KeysPlan>('keys/plan', { ...NEW_KEYS, chords: [chordsOf(p.key)[0].notes] }), [at, setAt] = useKept<number>('keys/at', 0), [source, setSource] = useKept<string>('keys/source', clip ? 'clip' : 'flute'), [roots, setRoots] = useKept<Record<string, number>>('keys/roots', {}), [seeking, setSeeking] = useState(false), old = useRef<KeysPlan | null>(null);
  const sound = (source === 'clip' && clip) || (source === 'piece' && made?.piece) || (source === 'given' && handed) ? undefined : playable.find((x) => x.id === source) ?? playable.find((x) => x.id === 'flute')!, root = sound ? 0 : source === 'piece' && made ? made.root : source === 'given' && handed ? handed.root : roots[clip] || 60, now = Math.min(at, plan.chords.length - 1), chord = plan.chords[now] ?? [], color = made ? colorOfTrack(opened!.track) : sound || !f ? C.brand : colorOfTrack(f.track), [look, setLook] = useState(0), change = (x: Partial<KeysPlan>) => setPlan({ ...plan, ...x }), setChord = (notes: number[]) => change({ song: undefined, chords: plan.chords.map((c, i) => (i === now ? notes : c)) });
  // A phrase that is in the song already is opened as it was made.
  useEffect(() => { const id = st.keysOpen; if (!id) return; st.keysOpen = ''; if (!made) return; setOpenId(id); setPlan(made.plan); setAt(0); setLook(look + 1); setSource(made.sound ?? 'piece'); }, []);
  // A pad of the Slicer was sent here.
  useEffect(() => { const x = given.piece; if (!x) return; given.piece = null; setHanded(x); setOpenId(''); setSource('given'); }, []);
  const piece = made && source === 'piece' ? made.piece : source === 'given' && handed ? handed : undefined;
  // The note of a clip is looked for once, when it is first used here.
  useEffect(() => { if (sound || piece || !clip || roots[clip] !== undefined || seeking) return; setSeeking(true); void st.noteOf(clip).then((n) => { setRoots({ ...roots, [clip]: n ? Math.max(24, Math.min(96, Math.round(n))) : 0 }); setSeeking(false); }); }, [clip, sound?.id]);
  useEffect(() => () => studio().hushSound(), []);
  const [aside, setAside] = useState(false);
  const from = { sound, region: clip, piece, root }, bar = framesPerBar(p), most = mostTimes(plan, bar), shape = shapeOf(plan), setShape = (x: Partial<KeysShape>) => change({ shape: { ...shape, ...x } }), kind = chord.length ? kindOfChord(chord) : null, [more, setMore] = useKept<boolean>('keys/more', false), busy = v.mode === 'recording' || !!v.busy, chords = chordsOf(p.key);
  const { wide: flat, width } = useScreen(), foot = <View style={[s.foot, flat && s.footUp]}><Button icon={v.heard === 'keys' ? 'stop' : 'phones'} label={v.heard === 'keys' ? 'Stop' : 'Listen'} disabled={busy} style={flat ? s.low : u.grow} onPress={() => (v.heard === 'keys' ? st.hushSound() : void st.playKeys(plan, from, false))} /><Button kind="main" icon={made ? 'check' : 'put'} label={made ? 'Change it' : 'Put in the song'} disabled={busy} style={flat ? s.low : { flex: 1.5 }} onPress={() => void st.playKeys(plan, from, true, made ? opened!.region.id : '')} />{made && <MenuButton label="More" onPress={() => setAside(true)} style={[s.aside, flat && { width: 36, height: 36 }]}><Icon name="more" size={18} /></MenuButton>}</View>;
  return (
    <View style={u.grow}>
      <View style={s.top}><Bare icon="back" label="Back" onPress={st.back} /><Txt style={[u.grow, { fontSize: 19, fontWeight: '700' }]}>Play on Keys</Txt>{flat && foot}<HelpMark id="keys" /><Ready kind="keys" play={{ on: v.heard === 'keys', toggle: () => (v.heard === 'keys' ? st.hushSound() : void st.playKeys(plan, from, false)) }} title="Play on Keys" color={color} items={[...MOODS, ...PHRASES]} groups={['Afrobeats', 'Sad', 'Happy', 'Dark', 'Gospel', 'Trap', 'Chords', 'Runs', 'Bass']} disabled={busy}
            begin={() => { old.current = plan; }} run={(x) => { setPlan(x.plan ?? { ...phrase(x, p.key, plan.dice), ...(plan.shape ? { shape: plan.shape } : {}) }); setAt(0); setLook(look + 1); }} drop={() => { if (old.current) setPlan(old.current); }}
            own={(o) => ({ ...PHRASES[0], id: o.id, name: o.name, note: '', group: 'Mine', own: true, plan: o.data as KeysPlan })} mine={() => plan} />{plan.pattern === 'random' && <Bare icon="loop" label="Throw the dice again" onPress={() => { engine.feel(); change({ dice: plan.dice + 1 }); }} />}</View>
      <KeptScroll id={placeName(v)} style={u.grow} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingTop: 4, paddingBottom: 18, gap: 18 }}>
        <View style={{ gap: 8 }}><Txt style={[s.head, s.side]}>Sound</Txt>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 14, gap: 6 }}>
            {made?.piece && <Tap label={`What it was made of, ${made.piece.name}`} on={source === 'piece'} onPress={() => { engine.feel(); setSource('piece'); }} style={[s.chip, s.wide, source === 'piece' && { backgroundColor: color }]}><Icon name="cWave" size={16} color={source === 'piece' ? C.ink : C.white} /><Txt lines={1} style={{ fontSize: 13, fontWeight: '600', color: source === 'piece' ? C.ink : C.white, maxWidth: 130 }}>{made.piece.name}</Txt></Tap>}
            {handed && p.assets.some((a) => a.id === handed.asset) && <Tap label={`From the Slicer, ${handed.name}`} on={source === 'given'} onPress={() => { engine.feel(); setSource('given'); }} style={[s.chip, s.wide, source === 'given' && { backgroundColor: color }]}><Icon name="split" size={16} color={source === 'given' ? C.ink : C.white} /><Txt lines={1} style={{ fontSize: 13, fontWeight: '600', color: source === 'given' ? C.ink : C.white, maxWidth: 130 }}>{handed.name}</Txt></Tap>}
            {f && <Tap label={`The chosen clip, ${f.track.name}`} on={!sound && !piece} onPress={() => { engine.feel(); setSource('clip'); }} style={[s.chip, s.wide, !sound && !piece && { backgroundColor: colorOfTrack(f.track) }]}><Icon name="cWave" size={16} color={!sound && !piece ? C.ink : C.white} /><Txt lines={1} style={{ fontSize: 13, fontWeight: '600', color: !sound && !piece ? C.ink : C.white, maxWidth: 130 }}>{f.track.name}</Txt></Tap>}
            {playable.map((x) => { const on = x.id === sound?.id; return <Tap key={x.id} label={x.name} on={on} onPress={() => { engine.feel(); setSource(x.id); }} style={[s.chip, s.wide, on && { backgroundColor: C.brand }]}><Txt style={{ fontSize: 13, fontWeight: '600', color: on ? C.ink : C.white }}>{x.name}</Txt></Tap>; })}
          </ScrollView>
          {!f && !made && <Txt style={[s.side, s.hint]}>Choose a clip in the song to play that one</Txt>}
          {!sound && !piece && <View style={[s.side, { flexDirection: 'row', alignItems: 'center', gap: 4 }]}><Txt style={{ color: C.soft, flex: 1, fontSize: 13 }}>{seeking ? 'Finding its note' : roots[clip] ? 'Its own note' : 'No clear note. It counts as'}</Txt><Bare icon="minus" size={16} label="Half a tone lower" onPress={() => setRoots({ ...roots, [clip]: Math.max(24, root - 1) })} /><Txt style={{ width: 44, textAlign: 'center', fontWeight: '700' }}>{midiName(root)}</Txt><Bare icon="plus" size={16} label="Half a tone higher" onPress={() => setRoots({ ...roots, [clip]: Math.min(96, root + 1) })} /></View>}
        </View>
        <View style={{ gap: 8 }}><View style={[s.side, { flexDirection: 'row', alignItems: 'center', minHeight: 28, flexWrap: 'wrap', rowGap: 6 }]}><Txt lines={1} style={[s.head, chordsIn(p).length && plan.chords.length > 1 && !flat ? { width: '100%' } : u.grow]}>Chord by bar</Txt>{chordsIn(p).length > 0 && <Tap label={plan.song === undefined ? 'Take the chords of the song' : 'No longer follow the chords of the song'} on={plan.song !== undefined} onPress={() => { engine.feel(); if (plan.song !== undefined) { change({ song: undefined }); return; } const from = Math.floor(st.clock.position / bar + 0.01), all = Math.max(...chordsIn(p).map((c) => c.at + c.beats)) / beatsPerBar(p), n = Math.max(1, Math.min(16, Math.ceil(all) - from)), list = barsFor(p, from, n); if (!list.some((c) => c.length)) { st.say('There are no chords at the line'); return; } change({ chords: list, song: from, times: 1 }); setAt(0); setLook(look + 1); }} style={[s.small, plan.song !== undefined && { backgroundColor: C.white }]}><Icon name="note" size={14} color={plan.song !== undefined ? C.black : C.white} /><Txt style={{ fontSize: 12.5, fontWeight: '600', color: plan.song !== undefined ? C.black : C.white }}>{width < 345 ? 'Song' : 'Of the song'}</Txt></Tap>}{plan.chords.length * 2 <= MOST_BARS && <Tap label="Twice as long" onPress={() => { engine.feel(); const chords = [...plan.chords, ...plan.chords]; change({ chords, times: Math.min(plan.times, mostTimes({ ...plan, chords }, bar)) }); }} style={s.small}><Icon name="dup" size={14} /><Txt style={{ fontSize: 12.5, fontWeight: '600' }}>Twice</Txt></Tap>}{plan.chords.length > 1 && <Tap label="Lay the chords close together" onPress={() => { engine.feel(); change({ chords: closeChords(plan.chords) }); setLook(look + 1); }} style={s.small}><Icon name="cSmooth" size={14} /><Txt style={{ fontSize: 12.5, fontWeight: '600' }}>Smooth</Txt></Tap>}{plan.chords.length > 1 && <Bare icon="trash" size={17} color={C.soft} label="Take this bar out" onPress={() => { engine.feel(); change({ chords: plan.chords.filter((_, i) => i !== now) }); setAt(Math.max(0, now - 1)); }} />}</View>
          <View style={[s.side, { flexDirection: 'row', flexWrap: 'wrap', gap: 6 }]}>{plan.chords.map((c, i) => { const on = i === now; return <Tap key={i} label={`Bar ${i + 1}, ${chordName(c)}`} on={on} onPress={() => { engine.feel(); setAt(i); }} style={[s.bar, plan.chords.length > 8 && s.tiny, { backgroundColor: on ? color : tint(color, 0.22) }]}><Txt lines={1} style={{ fontSize: plan.chords.length > 8 ? 12 : 14, fontWeight: '800', color: on ? C.ink : C.white }}>{chordName(c)}</Txt></Tap>; })}
            {plan.chords.length < MOST_BARS && <Tap label="One more bar" onPress={() => { engine.feel(); const next = [...plan.chords]; next.splice(now + 1, 0, chord); change({ chords: next, times: Math.min(plan.times, mostTimes({ ...plan, chords: next }, bar)) }); setAt(now + 1); }} style={[s.bar, plan.chords.length > 8 && s.tiny, { backgroundColor: C.chip }]}><Icon name="plus" size={17} /></Tap>}</View>
        </View>
        <Keyboard look={look * 100 + now} notes={chord} root={root} color={color} onKey={(n) => setChord(toggleKey(chord, n))} />
        <View style={{ gap: 8 }}><Txt style={[s.head, s.side]}>{p.key ? 'Chords of the key' : `Chords of ${NOTES[0]} major`}</Txt><View style={[s.side, { flexDirection: 'row', gap: 6 }]}>{chords.map((c) => { const on = String(c.notes) === String(chord); return <Tap key={c.name} label={`Chord ${c.name}`} on={on} onPress={() => { engine.feel(); setChord(c.notes); setLook(look + 1); }} style={[s.chip, { flex: 1, paddingHorizontal: 0 }, on && { backgroundColor: C.white }]}><Txt lines={1} style={{ fontSize: 12.5, fontWeight: '700', color: on ? C.black : C.white }}>{c.name}</Txt></Tap>; })}</View></View>
        <View style={{ gap: 8 }}><View style={[s.side, { flexDirection: 'row', alignItems: 'center', height: 28 }]}><Txt style={[s.head, u.grow]}>Kind of chord</Txt><Bare icon="chev" size={17} label="Turn the chord down" disabled={chord.length < 2} onPress={() => { engine.feel(); setChord(turnOver(chord, false)); setLook(look + 1); }} /><Bare icon="up" size={17} label="Turn the chord up" disabled={chord.length < 2} onPress={() => { engine.feel(); setChord(turnOver(chord, true)); setLook(look + 1); }} /></View>
          <View style={[s.side, { flexDirection: 'row', gap: 6 }]}>{KINDS.map((k) => { const on = kind === k.id; return <Tap key={k.id} label={`Kind: ${k.name}`} on={on} disabled={!chord.length} onPress={() => { engine.feel(); setChord(asKind(chord, k.id, p.key)); setLook(look + 1); }} style={[s.chip, { flex: 1, paddingHorizontal: 0 }, on && { backgroundColor: C.white }]}><Txt lines={1} style={{ fontSize: 12.5, fontWeight: '700', color: on ? C.black : C.white }}>{k.name}</Txt></Tap>; })}</View></View>
        <View style={[s.side, { gap: 16 }]}>
          <View style={{ gap: 8 }}><Txt style={s.head}>Pattern</Txt><View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>{PATTERNS.map((x) => { const on = x.id === plan.pattern; return <Tap key={x.id} label={`Pattern: ${x.name}`} on={on} onPress={() => { engine.feel(); change({ pattern: x.id }); }} style={[s.chip, { flexGrow: 1, paddingHorizontal: 13 }, on && { backgroundColor: C.white }]}><Txt style={{ fontSize: 13, fontWeight: '600', color: on ? C.black : C.white }}>{x.name}</Txt></Tap>; })}</View></View>
          <Choice name="How often" value={plan.step} items={STEPS.map((x, id) => ({ id, name: x.name })).filter((x) => STEPS[x.id].beats <= beatsPerBar(p))} onPick={(step) => change({ step })} />
          <Choice name="How long each note" value={plan.length} items={LENGTHS.map((x, id) => ({ id, name: x.name }))} onPick={(length) => change({ length })} />
          <Level name="Swing" note="Every second note comes later" value={plan.swing ?? 0} show={pc(plan.swing ?? 0)} text={String(Math.round((plan.swing ?? 0) * 100))} read={(n) => n / 100} rest={0} color={color} onDone={(swing) => change({ swing })} />
          <View style={{ flexDirection: 'row', alignItems: 'center' }}><Txt style={[s.head, u.grow]}>Times over</Txt><Bare icon="minus" size={16} label="Fewer times" disabled={plan.times < 2} onPress={() => change({ times: plan.times - 1 })} /><Num name="Times over" show={String(plan.times)} text={String(plan.times)} onSet={(x) => change({ times: Math.max(1, Math.min(most, Math.round(x))) })} style={{ width: 40, alignItems: 'center' }} /><Bare icon="plus" size={16} label="More times" disabled={plan.times >= most} onPress={() => change({ times: plan.times + 1 })} /></View>
          <View style={s.card}><Tap label="Shape of the sound" on={more} onPress={() => { engine.feel(); setMore(!more); }} style={{ flexDirection: 'row', alignItems: 'center', height: 26 }}><Txt style={[u.grow, { fontWeight: '700' }]}>Shape of the sound</Txt>{plan.shape && !more && <View style={{ width: 7, height: 7, borderRadius: 4, marginRight: 8, backgroundColor: color }} />}<Icon name={more ? 'up' : 'chev'} size={14} color={C.soft} /></Tap>
            {more && <>
              <Level name="Starts at" value={shape.start} show={pc(shape.start)} text={String(Math.round(shape.start * 100))} read={(n) => n / 100} rest={0} color={color} onDone={(x) => setShape({ start: Math.min(x, shape.end - 0.05) })} />
              <Level name="Ends at" value={shape.end} show={pc(shape.end)} text={String(Math.round(shape.end * 100))} read={(n) => n / 100} rest={1} color={color} onDone={(x) => setShape({ end: Math.max(x, shape.start + 0.05) })} />
              <Level name="Comes in" value={toMs(shape.attack, 2000)} show={ms(shape.attack)} text={String(Math.round(shape.attack))} read={(n) => toMs(n, 2000)} rest={toMs(PLAIN.attack, 2000)} color={color} onDone={(x) => setShape({ attack: fromMs(x, 2000) })} />
              <Level name="Goes out" value={toMs(shape.release, 4000)} show={ms(shape.release)} text={String(Math.round(shape.release))} read={(n) => toMs(n, 4000)} rest={toMs(PLAIN.release, 4000)} color={color} onDone={(x) => setShape({ release: fromMs(x, 4000) })} />
              <Level name="Glide" note="From one note to the next" value={toMs(shape.glide, 1000)} show={shape.glide < 1 ? 'Off' : ms(shape.glide)} text={String(Math.round(shape.glide))} read={(n) => toMs(n, 1000)} rest={0} color={color} onDone={(x) => setShape({ glide: fromMs(x, 1000) })} />
              {plan.shape && <Button icon="undo" label="As it was recorded" onPress={() => { engine.feel(); const { shape: _s, ...rest } = plan; setPlan(rest); }} />}
            </>}
          </View>
        </View>
      </KeptScroll>
      {!flat && foot}
      <Menu pop onClose={() => setAside(false)} items={aside ? [{ label: 'Put it in as a new clip', icon: 'put', onPress: () => void st.playKeys(plan, from, true) }, { label: 'Begin a new one', icon: 'plus', onPress: () => { setOpenId(''); if (source === 'piece') setSource('flute'); } }] : null} />
    </View>
  );
}
const s = StyleSheet.create({
  footUp: { paddingHorizontal: 0, paddingVertical: 0, marginRight: 8, gap: 8 }, low: { minHeight: 36, height: 36, borderRadius: 18, paddingHorizontal: 14 }, small: { height: 28, borderRadius: 14, paddingHorizontal: 10, marginLeft: 6, flexDirection: 'row', gap: 5, alignItems: 'center', backgroundColor: C.chip }, tiny: { minWidth: 0, width: '22.9%', height: 34, borderRadius: 11, paddingHorizontal: 4 }, card: { borderRadius: 18, backgroundColor: C.card, padding: 14, gap: 8 }, aside: { width: 50, height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center', backgroundColor: C.glass },
  top: { height: 48, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center' }, side: { marginHorizontal: 14 }, head: { fontSize: 13, fontWeight: '700', color: C.soft }, hint: { fontSize: 12.5, color: C.faint },
  chip: { height: 36, borderRadius: 18, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: C.chip }, wide: { flexDirection: 'row', gap: 6, paddingHorizontal: 13 }, bar: { minWidth: 62, height: 42, borderRadius: 13, paddingHorizontal: 10, alignItems: 'center', justifyContent: 'center' },
  key: { position: 'absolute', top: 0, borderBottomLeftRadius: 7, borderBottomRightRadius: 7, alignItems: 'center', justifyContent: 'flex-end', paddingBottom: 7 }, foot: { flexDirection: 'row', gap: 10, paddingHorizontal: 14, paddingVertical: 8 },
});
