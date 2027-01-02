// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useEffect, useRef, useState } from 'react';
import { ScrollView, View, type ScrollViewInstance } from 'react-native';

import { chordsIn, degree, dropChord, endOf, keyFor, nameOf, nextFor, PROGRESSION_GROUPS, PROGRESSIONS, putChords, repeatFrom, setChord, SHAPES, splitChord, stepsIn, stretchChord, swapChord, withChords, type Progression } from '../chords';
import { framesPerBeat, songLength } from '../edit';
import { engine } from '../engine';
import { beatsPerBar, type Project, type SongChord, type SongChords } from '../format';
import { findChords, hearChords } from '../making';
import { studio, useStudio } from '../studio';
import { placeName } from '../trail';
import { keyName, NOTES } from '../tune';
import { Footed } from '../ui/Footed';
import { useKept } from '../ui/keep';
import { anchorAt, Bare, Menu, MenuButton, Tap, Txt, u } from '../ui/parts';
import { Icon } from '../ui/icons';
import { Ready } from '../ui/Ready';
import { Chips, Foot, Head, Rows, side, t as q, ToolTop, useHeard } from '../ui/tool';
import { useScreen } from '../ui/screen';
import { C, colorOfTrack, tint } from '../ui/theme';

// Chord Track: the song in rows of four bars, with its chords as blocks. Below
// it the chosen one, what often comes next, and what should follow the chords.

/** Every note has a colour of its own, so the same chord is found again at a glance. */
const TONES = ['#66FF00', '#FF5D5D', '#FFC933', '#B58CFF', '#3FE0C5', '#FF8A3D', '#6F8CFF', '#E8F04A', '#FF6FC4', '#33C6FF', '#FFA8A0', '#5FD68A'], toneOf = (root: number): string => TONES[root];
let copied: Pick<SongChord, 'beats' | 'root' | 'kind'> | null = null;

export function ChordsPage() {
  const v = useStudio(), st = studio(), p = v.project, { wide, width } = useScreen(), beats = beatsPerBar(p), one = framesPerBeat(p), list = chordsIn(p), [chosen, choose] = useKept<string>('chords/now', ''), now = list.find((c) => c.id === chosen), key = keyFor(p), [menu, setMenu] = useState<'' | 'chord' | 'find' | 'more'>(''), old = useRef<Project | null>(null);
  const [line, setLine] = useState(Math.floor(st.clock.position / one * 4) / 4), heard = useHeard('chords'), busy = v.mode === 'recording' || !!v.busy; useEffect(() => st.onTick((c) => setLine(Math.floor((c.position / one) * 4) / 4)), [one]);
  useEffect(() => () => studio().hushSound(), []);
  const at = heard >= 0 && list.length ? list[0].at + heard / one : line, edit = (next: Project, what: string) => st.edit(next, what, { sound: false }), total = Math.max(endOf(p), Math.ceil(songLength(p) / one)), bars = Math.max(4, Math.min(200, Math.ceil(total / beats - 0.01))), per = wide ? 8 : 4, rows = Math.ceil(bars / per), row = per * beats;
  // The row that plays, or that was chosen, is always in sight.
  const strip = useRef<ScrollViewInstance>(null), look = now && v.mode !== 'playing' && heard < 0 ? now.at : at, lookRow = Math.floor(look / row); useEffect(() => { strip.current?.scrollTo({ y: Math.max(0, (lookRow - 1) * 56), animated: true }); }, [lookRow]);
  const hearOne = (c: Pick<SongChord, 'root' | 'kind'>) => { if (v.mode === 'stopped') void hearChords('chord', [{ at: 0, beats: 2, root: c.root, kind: c.kind }]); };
  const set = (x: Partial<SongChord>, what = 'Changed a chord') => { if (!now) return; edit(setChord(p, now.id, x), what); if ('root' in x || 'kind' in x) hearOne({ ...now, ...x }); };
  const putAt = (where: number, c: { root: number; kind: string }, long = beats, push = false) => { const r = putChords(p, where, [{ at: 0, beats: long, root: c.root, kind: c.kind }], push); edit(r.project, 'Added a chord'); choose(r.ids[0]); hearOne(c); };
  /** Behind the chosen one, in the place of what is there or in the free place. */
  const behind = (c: { root: number; kind: string }) => putAt(now ? now.at + now.beats : endOf(p), c, now ? now.beats : beats), follow = (x: Partial<SongChords>) => edit(withChords(p, x), 'Changed what follows the chords');
  const tracks = p.tracks.filter((t) => t.type === 'audio' && t.clips.some((c) => c.type === 'audio')), beat = tracks.filter((t) => t.role === 'beat'), find = () => { if (!tracks.length) { st.say('There is no sound in this song yet'); return; } if (beat.length === 1) void findChords(beat[0].id); else setMenu('find'); };
  const foot = <Foot heard={v.heard === 'chords'} listen={() => void hearChords('chords', list)} go="Find chords" goIcon="wand" disabled={busy} onGo={find} more={<MenuButton label="More" onPress={() => setMenu('more')} style={[q.aside, wide && { width: 36, height: 36 }]}><Icon name="more" size={18} /></MenuButton>} />, own = Array.from({ length: 7 }, (_, i) => degree(key, i + 1));
  const Switch = ({ name, note, on, onPress }: { name: string; note: string; on: boolean; onPress: () => void }) => <Tap label={`${name}. ${note}`} on={on} onPress={() => { engine.feel(); onPress(); }} style={{ flexDirection: 'row', alignItems: 'center', minHeight: 48, gap: 10, paddingVertical: 4 }}><View style={u.grow}><Txt style={{ fontSize: 14, fontWeight: '700' }}>{name}</Txt><Txt style={{ fontSize: 12.5, color: C.soft }}>{note}</Txt></View><View style={{ width: 42, height: 25, borderRadius: 13, padding: 3, alignItems: on ? 'flex-end' : 'flex-start', backgroundColor: on ? C.brand : C.chip }}><View style={{ width: 19, height: 19, borderRadius: 10, backgroundColor: on ? C.black : C.soft }} /></View></Tap>;
  return (
    <View style={u.grow}>
      <ToolTop title="Chord Track" help="chords" foot={foot}><Ready kind="chords" title="Chord Track" items={PROGRESSIONS} groups={PROGRESSION_GROUPS} what="Put chords in" disabled={busy} begin={() => { old.current = p; }} play={{ on: v.heard === 'chords', toggle: () => void hearChords('chords', chordsIn(studio().view.project)) }}
        put={(before, x) => { const from = now && chordsIn(before).some((c) => c.id === now.id) ? now.at : 0, r = putChords(before, from, stepsIn(x, keyFor(before))); return r.project; }} own={(o) => ({ ...(o.data as Pick<Progression, 'list'>), id: o.id, name: o.name, note: '', group: 'Mine', own: true, steps: [] })} mine={() => (list.length ? { list: list.slice(0, 64).map((c) => ({ at: c.at - list[0].at, beats: c.beats, root: c.root, kind: c.kind })) } : null)} /></ToolTop>
      <Footed foot={!wide && foot} id={placeName(v)} style={u.grow} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingTop: 4, paddingBottom: 18, gap: 16 }}>
        {!list.length && <Txt style={[side, { color: C.soft, lineHeight: 21 }]}>No chords yet. Let it find them in your beat, take some from Presets, or tap a bar</Txt>}
        <ScrollView ref={strip} nestedScrollEnabled showsVerticalScrollIndicator={false} style={[side, { flexGrow: 0, maxHeight: (wide ? 2 : 4.5) * 56 }]} contentContainerStyle={{ gap: 6 }}>{Array.from({ length: rows }, (_, r) => { const from = r * row, here = at >= from && at < from + row; return <View key={r} style={{ height: 50, borderRadius: 10, overflow: 'hidden', backgroundColor: '#0E100E' }}>
          <View style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, flexDirection: 'row' }}>{Array.from({ length: per }, (_x, b) => <Tap key={b} label={`Bar ${r * per + b + 1}, free`} onPress={() => { engine.feel(); const last = [...list].reverse().find((c) => c.at < from + b * beats); putAt(from + b * beats, copied ?? nextFor(key, last)[0]); }} style={{ flex: 1, borderLeftWidth: b ? 1 : 0, borderColor: '#242824', padding: 5 }}><Txt style={{ fontSize: 10, color: C.faint }}>{r * per + b + 1}</Txt></Tap>)}</View>
          {list.filter((c) => c.at < from + row && c.at + c.beats > from).map((c) => { const a = Math.max(c.at, from), z = Math.min(c.at + c.beats, from + row), on = c.id === now?.id, tone = toneOf(c.root), lit = at >= c.at && at < c.at + c.beats && (v.mode === 'playing' || heard >= 0); return <Tap key={c.id} label={`${nameOf(c)}, bar ${Math.floor(c.at / beats) + 1}`} on={on} onPress={() => { engine.feel(); choose(on ? '' : c.id); hearOne(c); }} onLongPress={(x, y) => { choose(c.id); anchorAt(x, y); setMenu('chord'); }} style={{ position: 'absolute', top: 0, bottom: 0, left: `${((a - from) / row) * 100}%`, width: `${((z - a) / row) * 100}%`, paddingRight: 3 }}><View style={{ flex: 1, borderRadius: 10, paddingHorizontal: (z - a) < beats * 0.75 ? 3 : 7, justifyContent: 'center', backgroundColor: on ? C.white : lit ? tone : tint(tone, 0.5) }}><Txt lines={1} style={{ fontSize: (z - a) < beats * 0.75 ? (nameOf(c).length > 3 ? 10.5 : 12.5) : nameOf(c).length > 5 ? 14 : 16, fontWeight: '800', color: on ? C.black : lit ? C.ink : C.white }}>{c.at >= from ? nameOf(c) : ''}</Txt></View></Tap>; })}
          {here && <View pointerEvents="none" style={{ position: 'absolute', top: 0, bottom: 0, width: 2, left: `${((at - from) / row) * 100}%`, backgroundColor: C.brand }} />}
        </View>; })}</ScrollView>
        {now ? <View style={[side, q.card, { gap: 10 }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}><Txt style={[u.grow, { fontSize: 20, fontWeight: '800' }]}>{nameOf(now)}</Txt><Bare icon="minus" size={16} label="Shorter" disabled={now.beats <= 1} onPress={() => edit(stretchChord(p, now.id, now.beats - 1), 'Made a chord shorter')} /><Txt style={{ fontSize: 13, fontWeight: '700', minWidth: 58, textAlign: 'center' }}>{now.beats % beats === 0 ? `${now.beats / beats} ${now.beats === beats ? 'bar' : 'bars'}` : `${now.beats} ${now.beats === 1 ? 'beat' : 'beats'}`}</Txt><Bare icon="plus" size={16} label="Longer" onPress={() => edit(stretchChord(p, now.id, now.beats + 1), 'Made a chord longer')} /><MenuButton label={`Options for ${nameOf(now)}`} onPress={() => setMenu('chord')} style={u.bare}><Icon name="more" size={17} color={C.soft} /></MenuButton></View>
          <View style={{ gap: 5 }}>{Rows(NOTES as unknown as string[], wide ? 12 : 6, 5, (n, i) => { const on = now.root === i, inKey = own.some((c) => c.root === i); return <Tap key={n} label={`Root ${n}`} on={on} onPress={() => { engine.feel(); const fit = own.find((c) => c.root === i); set({ root: i, ...(fit && SHAPES[0].id === '' && ['', 'm', 'dim'].includes(now.kind) ? { kind: fit.kind } : {}) }); }} style={[q.chip, { flex: 1, height: 34 }, on ? { backgroundColor: C.white } : !inKey && { opacity: 0.5 }]}><Txt style={{ fontSize: 13, fontWeight: '700', color: on ? C.black : C.white }}>{n}</Txt></Tap>; })}</View>
          <Chips name="Kind" wrap items={SHAPES.map((x) => ({ id: x.id, name: x.name }))} value={now.kind} onPick={(kind) => set({ kind })} />
        </View> : null}
        <View style={[side, { gap: 8 }]}><Head name={now ? `What often comes after ${nameOf(now)}` : 'A good one to begin with'}><Txt style={{ fontSize: 12.5, color: C.soft }}>{p.key ? keyName(p.key) : list.length ? `Sounds like ${keyName(key)}` : ''}</Txt></Head>
          <View style={{ gap: 6 }}>{Rows(nextFor(key, now), width < 345 ? 2 : wide ? 6 : 3, 6, (c, i) => <Tap key={i} label={`${nameOf(c)}, ${c.feel}`} onPress={() => { engine.feel(); behind(c); }} onLongPress={() => hearOne(c)} style={{ flex: 1, height: 50, borderRadius: 14, paddingHorizontal: 10, justifyContent: 'center', backgroundColor: tint(toneOf(c.root), 0.28) }}><Txt lines={1} style={{ fontSize: 15, fontWeight: '800' }}>{nameOf(c)}</Txt><Txt lines={1} style={{ fontSize: 11.5, color: C.soft }}>{c.feel}</Txt></Tap>)}</View></View>
        <View style={[side, q.card, { gap: 4 }]}><Txt style={q.head}>What follows the chords</Txt>
          <Switch name="Harmonies" note="Other voices sing the notes of the chord" on={p.chords?.voices ?? true} onPress={() => follow({ voices: !(p.chords?.voices ?? true) })} /><Switch name="Tuning" note="The lead is tuned to notes that fit the chord" on={p.chords?.tune ?? false} onPress={() => follow({ tune: !(p.chords?.tune ?? false) })} /><Switch name="Play on Keys" note="Phrases with the chords of the song are played again" on={p.chords?.keys ?? true} onPress={() => follow({ keys: !(p.chords?.keys ?? true) })} />
        </View>
      </Footed>
      <Menu pop title={menu === 'chord' && now ? nameOf(now) : menu === 'find' ? 'Listen to' : undefined} onClose={() => setMenu('')} items={menu === 'chord' && now ? [
        { label: 'Copy', icon: 'copy', onPress: () => { copied = { beats: now.beats, root: now.root, kind: now.kind }; st.say('Copied. Tap a free bar to paste it'); } }, ...(copied ? [{ label: 'Paste behind it', note: 'What lies behind makes room', icon: 'put' as const, onPress: () => putAt(now.at + now.beats, copied!, copied!.beats, true) }] : []), { label: 'Duplicate', icon: 'dup', onPress: () => putAt(now.at + now.beats, now, now.beats, true) },
        { label: 'Split in two', icon: 'split', line: true, disabled: now.beats < 0.5, onPress: () => edit(splitChord(p, now.id), 'Split a chord') }, { label: 'Move earlier', icon: 'back', disabled: list[0]?.id === now.id, onPress: () => edit(swapChord(p, now.id, -1), 'Moved a chord') }, { label: 'Move later', icon: 'right', disabled: list[list.length - 1]?.id === now.id, onPress: () => edit(swapChord(p, now.id, 1), 'Moved a chord') },
        { label: 'Repeat up to here', note: 'These chords again until the song ends', icon: 'loop', line: true, onPress: () => edit(repeatFrom(p, now.id, Math.max(total, bars * beats)), 'Repeated the chords') }, { label: 'Put the line here', icon: 'spot', onPress: () => st.seek(Math.round(now.at * one)) }, { label: 'Delete', icon: 'trash', danger: true, line: true, onPress: () => edit(dropChord(p, now.id), 'Deleted a chord') },
      ] : menu === 'find' ? tracks.map((t) => ({ label: t.name, dot: colorOfTrack(t), onPress: () => void findChords(t.id) })) : menu === 'more' ? [{ label: 'Listen to another track', icon: 'wand', onPress: () => setTimeout(() => setMenu('find'), 250) }, { label: 'Open them in Play on Keys', icon: 'keys', disabled: !list.length, onPress: () => st.set({ page: 'keys' }) }, { label: `Use ${keyName(key)} for the song`, icon: 'note', disabled: !list.length || !!p.key, onPress: () => st.edit({ ...p, key }, 'Chose the key') }, { label: 'Delete all chords', icon: 'trash', danger: true, line: true, disabled: !list.length, onPress: () => edit(withChords(p, { list: [] }), 'Deleted the chords') }] : null} />
    </View>
  );
}
