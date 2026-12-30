// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { songLength } from '../edit';
import { PRESETS, TABS, unitById, type Preset, type Unit } from '../effects';
import { engine } from '../engine';
import { colorOf, COLORS, FIRST_AMOUNT, loudWord } from '../master';
import { useNav, type Nav } from '../nav';
import { studio, useStudio, type Page } from '../studio';
import { placeName } from '../trail';
import { NOTES } from '../tune';
import { Icon, type IconName } from '../ui/icons';
import { BigKnob } from '../ui/Knob';
import { Bare, Tap, Toggle, Txt, u } from '../ui/parts';
import { KeptScroll, useKept } from '../ui/keep';
import { Sideways } from '../ui/swipe';
import { C } from '../ui/theme';
import { Face, findPresets, findUnits, PresetCover, SearchField, UnitCard, UnitList } from './Effects';

// Advanced: everything behind the sound in one place, and one search for all of
// it. Nobody has to come here for ordinary work: every one of these things can
// also be reached from the track, the mixer or the panel it belongs to.

interface Tool { name: string; note: string; icon: IconName; words: string; go: (nav: Nav) => void }
const page = (p: Page) => () => studio().set({ tab: 'advanced', page: p }), setting = (p: Page) => () => studio().set({ tab: 'settings', page: p });
const TOOLS: Tool[] = [
  { name: 'Mastering', note: 'Loud and even, ready to release', icon: 'wand', words: 'master loudness lufs finish release loud', go: page('master') },
  { name: 'Stems', note: 'Every track as its own file', icon: 'split', words: 'stem export tracks separate acapella instrumental', go: (nav) => { void studio().stop().then(() => nav.go({ name: 'export', parts: ['stems'] })); } },
  { name: 'Takes', note: 'Choose the best of each part', icon: 'mic', words: 'comp comping takes swipe best', go: () => studio().set({ tab: 'tracks', panel: 'takes' }) },
  { name: 'Pitch correction', note: 'Styles, harmonies and every note', icon: 'transpose', words: 'autotune tune notes harmony robot choir vocoder', go: () => studio().openTune() },
  { name: 'Tuner', note: 'See the note you sing or play', icon: 'tune', words: 'tuner note guitar pitch', go: page('tuner') },
];
/** What only the search shows, because it lives somewhere else. */
const ELSEWHERE: Tool[] = [
  { name: 'Tempo', note: 'Settings, Song', icon: 'metro', words: 'bpm speed tap beat', go: setting('') }, { name: 'Key', note: 'Settings, Song', icon: 'note', words: 'scale major minor find key', go: setting('') }, { name: 'Time signature', note: 'Settings, Song', icon: 'metro', words: '4/4 3/4 6/8 bar', go: setting('') },
  { name: 'Metronome', note: 'Settings, Recording', icon: 'metro', words: 'click count in', go: setting('recording') }, { name: 'Microphone', note: 'Settings, Recording', icon: 'mic', words: 'input earphones usb', go: setting('recording') }, { name: 'Delay fix', note: 'Settings, Recording', icon: 'phones', words: 'latency late sync offset', go: setting('recording') },
  { name: 'Audio performance', note: 'Settings, Engine', icon: 'gear', words: 'buffer latency crackle cpu memory stability', go: setting('engine') }, { name: 'Mixer', note: 'Volume, left and right, mute and solo', icon: 'mixer', words: 'pan volume level mute solo', go: () => studio().set({ tab: 'tracks', panel: '', mixer: true }) }, { name: 'Lyrics', note: 'Write your song', icon: 'pen', words: 'words notes verse chorus write', go: () => studio().set({ tab: 'lyrics' }) }, { name: 'Export', note: 'WAV, MP3, M4A, AIFF', icon: 'share', words: 'save share mp3 wav download bounce', go: (nav) => { void studio().stop().then(() => nav.go({ name: 'export' })); } },
];
const findTools = (text: string): Tool[] => { const words = text.toLowerCase().split(/\s+/).filter(Boolean); return [...TOOLS, ...ELSEWHERE].filter((x) => { const hay = `${x.name} ${x.words}`.toLowerCase(); return words.every((w) => hay.includes(w)); }); };
/** Puts a preset on the chosen track and shows it there. */
const usePreset = (x: Preset) => { const st = studio(), t = st.track() ?? st.view.project.tracks[0]; if (!t) { st.say('Add a track first'); return; } st.set({ tab: 'tracks', trackId: t.id, mixer: false, panel: 'effects' }); if (t.preset?.id !== x.id || t.preset.edited || t.effectsOff) st.choosePreset(x); };

export function Advanced() {
  const v = useStudio(), st = studio(), nav = useNav(), { width } = useWindowDimensions(), here = placeName(v), [find, setFind] = useKept(`${here}find`, '');
  if (v.page === 'master') return <Mastering />;
  if (v.page === 'tuner') return <Tuner />;
  if (v.page === 'plugins') return <View style={u.grow}><PageTop title="Plugins and Instruments" /><UnitList find="" onPick={(x) => st.openUnit(x)} /></View>;
  if (v.page === 'sounds') return <Sounds />;
  const row = (x: Tool) => { const f = v.project.master.finish, on = x.name === 'Mastering' && !!f?.on; return (
    <Tap key={x.name} label={x.name} onPress={() => { engine.feel(); x.go(nav); }} style={s.tool}><View style={[s.icon, on && { backgroundColor: C.brand }]}><Icon name={x.icon} size={22} color={on ? C.ink : C.white} /></View><View style={u.grow}><Txt style={{ fontSize: 16, fontWeight: '600' }}>{x.name}</Txt><Txt style={u.note}>{on ? `${colorOf(f).name}, ${loudWord(f!.amount).toLowerCase()}` : x.note}</Txt></View><Icon name="right" size={18} color={C.soft} /></Tap>); };
  if (v.page === 'tools') return <View style={u.grow}><PageTop title="Production Tools" /><KeptScroll id={here} contentContainerStyle={{ paddingHorizontal: 14, gap: 8, paddingBottom: 24 }}>{TOOLS.map(row)}</KeptScroll></View>;
  const units = find ? findUnits(find) : [], presets = find ? findPresets([...st.chains(), ...PRESETS], find) : [], tools = find ? findTools(find) : [];
  const recent = [...(v.settings.recent ?? []), 'comp', 'space', 'eq', 'echo', 'heat'].filter((x, i, a) => a.indexOf(x) === i).map(unitById).filter((x): x is Unit => !!x).slice(0, 6);
  const W = Math.min(112, width * 0.29), door = (title: string, note: string, to: Page, art: ReactNode) => <Tap label={title} onPress={() => { engine.feel(); st.set({ page: to }); }} style={s.door}>{art}<View style={s.doorText}><Txt style={{ fontSize: 18, fontWeight: '700' }}>{title}</Txt><Txt style={{ fontSize: 13, lineHeight: 18, color: C.soft, marginTop: 4 }}>{note}</Txt></View></Tap>;
  const two = (a: Unit['id'] | 'tune', b: Unit['id']) => <><View style={[s.art, { right: W * 0.42, top: 14 }]}><Face id={a} width={W} /></View><View style={[s.art, { right: -W * 0.2, top: 38 }]}><Face id={b} width={W * 1.14} /></View></>;
  return (
    <KeptScroll id={here} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 20 }}>
      <View style={{ paddingHorizontal: 18, paddingTop: 6 }}><Txt style={{ fontSize: 24, fontWeight: '800', letterSpacing: -0.4 }}>Advanced Studio</Txt><Txt style={{ color: C.soft, fontSize: 14, marginTop: 2 }}>Everything behind your sound.</Txt></View>
      <View style={{ paddingHorizontal: 14, marginTop: 12 }}><SearchField value={find} onChange={setFind} hint="Search everything" auto={false} onClose={() => setFind('')} /></View>
      {find ? <View style={{ paddingHorizontal: 14, marginTop: 14, gap: 8 }}>
        {tools.map(row)}{units.map((x) => <UnitCard key={x.id} unit={x} onPress={() => st.openUnit(x)} />)}
        {presets.map((x) => <Tap key={x.id} label={x.name} onPress={() => usePreset(x)} style={s.tool}><PresetCover name={x.cover} size={48} radius={12} /><View style={u.grow}><Txt style={{ fontSize: 16, fontWeight: '600' }}>{x.name}</Txt><Txt lines={1} style={u.note}>{x.about}</Txt></View></Tap>)}
        {!tools.length && !units.length && !presets.length && <Txt style={{ color: C.soft, textAlign: 'center', paddingVertical: 28 }}>Nothing found</Txt>}
      </View> : <>
        <Txt style={s.small}>{v.settings.recent?.length ? 'Recently used' : 'Start with these'}</Txt>
        <Sideways><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingHorizontal: 14 }}>{recent.map((x) => <Tap key={x.id} label={x.name} onPress={() => st.openUnit(x)}><Face id={x.id} width={104} /><Txt style={{ fontSize: 13, fontWeight: '600', marginTop: 6, paddingLeft: 4 }}>{x.name}</Txt></Tap>)}</ScrollView></Sideways>
        <View style={{ paddingHorizontal: 14, marginTop: 14, gap: 8 }}>
          {door('Plugins and Instruments', 'Every Milli effect', 'plugins', two('echo', 'dirt'))}
          {door('Production Tools', 'Mastering, stems, takes, tuning', 'tools', two('wide', 'limit'))}
          {door('Sounds and Presets', 'Ready chains and your own', 'sounds', <>{(['hook', 'afro', 'radio'] as const).map((c, i) => <View key={c} style={[s.art, { right: 92 - i * 44, top: 12 + i * 24 }]}><PresetCover name={c} size={84} radius={14} /></View>)}</>)}
        </View>
      </>}
    </KeptScroll>
  );
}
function PageTop({ title, right }: { title: string; right?: ReactNode }) {
  return <View style={s.top}><Bare icon="back" label="Back" onPress={studio().back} /><Txt style={[u.grow, { fontSize: 18, fontWeight: '700' }]}>{title}</Txt>{right}</View>;
}
/** All presets, one's own first. */
function Sounds() {
  const st = studio(), v = useStudio(), { width } = useWindowDimensions(), size = Math.floor((width - 28 - 22) / 3), mine = st.chains(), track = st.track();
  const group = (title: string, list: Preset[]) => list.length > 0 && <View key={title}><Txt style={s.small}>{title}</Txt><View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 11, paddingHorizontal: 14 }}>{list.map((x) => { const on = track?.preset?.id === x.id && !track.effectsOff; return <Tap key={x.id} label={x.name} on={on} onPress={() => { engine.feel(); usePreset(x); }} style={{ width: size }}><PresetCover name={x.cover} size={size} radius={16} />{on && <View style={[s.ring, { width: size, height: size }]} />}<Txt lines={1} style={{ fontSize: 13, fontWeight: '600', marginTop: 6 }}>{x.name}</Txt></Tap>; })}</View></View>;
  // Each one stands in its first group only.
  return <View style={u.grow}><PageTop title="Sounds and Presets" /><KeptScroll id={placeName(v)} contentContainerStyle={{ paddingBottom: 24 }}>{group('Favourites', [...mine, ...PRESETS].filter((x) => v.settings.loved?.includes(x.id)))}{group('My presets', mine)}{TABS.map((t) => group(t, PRESETS.filter((x) => x.tabs[0] === t)))}</KeptScroll></View>;
}

// ---- Mastering ----

const curve = (points: number[]) => points.map((y, i) => `${i ? 'L' : 'M'}${2 + (i * 32) / (points.length - 1)} ${y}`).join('');
const PICTURES: Record<string, string> = { clean: curve([18, 18, 18, 18, 18]), warm: curve([9, 10, 16, 20, 25]), bright: curve([24, 21, 17, 11, 8]), punch: curve([8, 13, 25, 16, 10]) };

export function Mastering() {
  const v = useStudio(), st = studio(), f = v.project.master.finish, on = !!f?.on, color = colorOf(f), empty = !songLength(v.project), [tall, setTall] = useState(0);
  // A mix that was changed since is listened to again.
  useEffect(() => { if (f?.on) void st.matchMaster(); }, []);
  return (
    <View style={u.grow}>
      <PageTop title="Mastering" right={<Toggle label="Mastering" value={on} onChange={(x) => { if (empty) st.say('Record or import something first'); else st.mastering({ on: x }); }} />} />
      <ScrollView onLayout={(e) => setTall(Math.round(e.nativeEvent.layout.height))} contentContainerStyle={{ flexGrow: 1, justifyContent: 'space-evenly', gap: 18, paddingVertical: 12 }}>
        {tall > 0 && <BigKnob label="Loudness" word={loudWord} rest={FIRST_AMOUNT} size={Math.max(140, Math.min(230, tall - 220))} value={f?.amount ?? FIRST_AMOUNT} on={on} onChange={(amount) => { if (on) st.mastering({ amount }, true); }} onDone={(amount) => { if (!empty) st.mastering({ on: true, amount }); }} />}
        <View style={{ flexDirection: 'row', justifyContent: 'space-evenly', paddingHorizontal: 8 }}>
          {COLORS.map((x) => { const active = on && x.id === color.id; return <Tap key={x.id} label={x.name} on={active} disabled={empty} onPress={() => { engine.feel(); st.mastering(active ? { on: false } : { on: true, color: x.id }); }} style={{ width: 78, alignItems: 'center' }}><View style={[s.disc, active && { backgroundColor: C.brand }]}><Svg width={36} height={36}><Path d={PICTURES[x.id]} stroke={active ? C.ink : C.white} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" fill="none" /></Svg></View><Txt style={[s.name, active && { color: C.white }]}>{x.name}</Txt></Tap>; })}
        </View>
        <Txt style={s.about}>{empty ? 'Record or import something first' : on ? color.about : 'Off. You hear your mix as it is'}</Txt>
      </ScrollView>
    </View>
  );
}

// ---- Tuner ----

const HOLD = 900; // ms a note stays after it was sung
export function Tuner() {
  const [now, setNow] = useState({ note: '', octave: 0, cents: 0, fresh: false }), cents = useRef({ seen: [] as number[], at: 0 }), key = useStudio().project.key?.cents ?? 0;
  useEffect(() => {
    void studio().tuner(true);
    const t = setInterval(() => {
      const { hz } = studio().hear(), c = cents.current, time = Date.now();
      if (!hz) { if (c.seen.length && time - c.at > HOLD) { c.seen = []; setNow((x) => ({ ...x, note: '', fresh: false })); } else if (time - c.at > 160) setNow((x) => (x.fresh ? { ...x, fresh: false } : x)); return; }
      const midi = 69 + 12 * Math.log2(hz / 440) - key / 100;
      // The middle of the last few looks, so the needle is calm. Another note starts anew.
      if (c.seen.length && Math.abs(midi - c.seen[c.seen.length - 1]) > 0.7) c.seen = [];
      c.seen = [...c.seen.slice(-4), midi]; c.at = time;
      const m = [...c.seen].sort((a, b) => a - b)[c.seen.length >> 1], n = Math.round(m);
      setNow({ note: NOTES[((n % 12) + 12) % 12], octave: Math.floor(n / 12) - 1, cents: Math.round((m - n) * 100), fresh: true });
    }, 60);
    return () => { clearInterval(t); void studio().tuner(false); };
  }, []);
  const good = !!now.note && Math.abs(now.cents) <= 8, color = !now.note ? C.faint : good ? C.brand : C.white;
  return (
    <View style={u.grow}>
      <PageTop title="Tuner" />
      <View style={{ flex: 1, justifyContent: 'center', gap: 30, paddingHorizontal: 26, paddingBottom: 30 }}>
        <View accessible accessibilityLabel={now.note ? `${now.note}${now.octave}, ${now.cents} cents` : 'No note'} style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'flex-end', height: 130, opacity: now.fresh || !now.note ? 1 : 0.55 }}>
          <Txt style={{ fontSize: 108, lineHeight: 124, fontWeight: '800', color }}>{now.note || '-'}</Txt>{now.note ? <Txt style={{ fontSize: 28, fontWeight: '700', color: C.soft, marginBottom: 20, marginLeft: 6 }}>{now.octave}</Txt> : null}
        </View>
        <View style={{ height: 46, justifyContent: 'center' }}>
          <View style={s.scale}>{Array.from({ length: 21 }, (_, i) => <View key={i} style={{ width: 2, borderRadius: 1, height: i === 10 ? 34 : i % 5 ? 10 : 18, backgroundColor: i === 10 ? C.white : 'rgba(255,255,255,0.3)' }} />)}</View>
          {!!now.note && <View style={[s.needle, { left: `${50 + now.cents}%`, backgroundColor: color }]} />}
        </View>
        <Txt style={{ textAlign: 'center', fontSize: 16, color: C.soft }}>{!now.note ? 'Sing or play one note' : good ? 'In tune' : now.cents < 0 ? `${-now.cents} too low` : `${now.cents} too high`}</Txt>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  tool: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 72, paddingHorizontal: 12, borderRadius: 20, backgroundColor: C.card }, icon: { width: 46, height: 46, borderRadius: 23, backgroundColor: '#222522', alignItems: 'center', justifyContent: 'center' }, small: { fontSize: 15, fontWeight: '700', paddingHorizontal: 18, marginTop: 18, marginBottom: 10 }, ring: { position: 'absolute', left: 0, top: 0, borderRadius: 16, borderWidth: 3, borderColor: C.white },
  door: { height: 118, borderRadius: 22, backgroundColor: C.card, overflow: 'hidden', justifyContent: 'center' }, doorText: { width: '50%', paddingLeft: 18 }, art: { position: 'absolute' },
  top: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 54, paddingLeft: 4, paddingRight: 16 }, disc: { width: 60, height: 60, borderRadius: 30, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center' }, name: { fontSize: 13, fontWeight: '600', color: C.soft, marginTop: 7 }, about: { textAlign: 'center', color: C.soft, fontSize: 14 },
  scale: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }, needle: { position: 'absolute', width: 8, height: 46, borderRadius: 4, marginLeft: -4 },
});
