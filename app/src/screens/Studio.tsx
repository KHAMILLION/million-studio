// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useEffect, useRef, useState } from 'react';
import { BackHandler, ScrollView, StyleSheet, TextInput, useWindowDimensions, View, type ScrollViewInstance, type TextInputInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ask } from '../ask';
import { setBeatsPerBar, setTempo } from '../edit';
import { engine } from '../engine';
import { newId, type LyricSection } from '../format';
import { nameSections, SECTIONS, syllables } from '../guide';
import { useNav } from '../nav';
import { studio, useStudio, type Tab } from '../studio';
import { tuned } from '../tune';
import { Icon, type IconName } from '../ui/icons';
import { AskName, Bare, Card, Dots, Heading, Line, Menu, MenuButton, Round, Row, Slider, Tap, Toggle, Txt, u } from '../ui/parts';
import { C, shade } from '../ui/theme';
import { useKeyboard } from '../ui/keyboard';
import { closeMixer, SlideMixer, SlidePanel } from '../ui/slide';
import { ClipTool } from './ClipTool';
import { Mixer } from './Mixer';
import { FindKey, KeyRows, PitchPanel } from './Pitch';
import { EffectsPanel, TakesPanel, useMicMenu, VoicePanel } from './Panels';
import { Ruler, Tracks } from './Timeline';
import { Tools } from './Tools';

// The studio: four tabs on top, the song in the middle, the controls below.

export function StudioScreen() {
  const v = useStudio(), nav = useNav(), st = studio(), leaving = useRef(false), wide = useRef(0); wide.current = useWindowDimensions().width;
  const edge = useSafeAreaInsets(), keys = useKeyboard();
  const leave = async () => {
    if (leaving.current) return;
    leaving.current = true;
    await st.leave();
    const p = st.view.project;
    nav.start({ name: 'songs' }, { name: 'song', id: p.id });
  };
  useEffect(() => { st.arrive(); }, [st]);
  // The studio has the whole screen. Android's own bars come back with a swipe from the edge, and when the studio closes.
  useEffect(() => { engine.setFullScreen(true); return () => engine.setFullScreen(false); }, []);
  const goBack = useRef(leave); goBack.current = leave;
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      const now = st.view;
      if (now.mode === 'recording') void st.stop(); else if (now.tool) st.closeTool(); else if (now.panel) st.set({ panel: '' }); else if (now.mixer) closeMixer(wide.current); else if (now.regionId) st.set({ regionId: '' }); else if (now.page) st.set({ page: '' }); else if (now.tab !== 'tracks') st.set({ tab: 'tracks' }); else void goBack.current();
      return true;
    });
    return () => sub.remove();
  }, [st]);
  const recording = v.mode === 'recording', tab = (name: Tab, label: string, icon: IconName) => <Tap label={label} on={v.tab === name} disabled={recording} onPress={() => { st.closeTool(); st.set({ tab: name, regionId: '' }); }} style={[s.tab, v.tab === name && { backgroundColor: C.white }]}><Icon name={icon} color={v.tab === name ? C.black : C.white} /></Tap>;
  return (
    <View style={[u.grow, { paddingTop: edge.top ? 0 : 8, paddingBottom: edge.bottom || keys ? 0 : 6 }]}>
      <View style={s.head}>
        <Round icon="back" label="Leave the studio" onPress={leave} />
        <View style={s.tabs}>{tab('tracks', 'Tracks', 'tracks')}{tab('lyrics', 'Lyrics', 'pen')}{tab('tools', 'Tools', 'wand')}{tab('settings', 'Settings', 'gear')}</View>
        <Round icon="share" label="Export" disabled={recording} onPress={async () => { await st.stop(); nav.go({ name: 'export' }); }} />
      </View>
      {(v.tab === 'tracks' || v.tab === 'lyrics') && <Ruler />}
      <View style={[u.grow, { overflow: 'hidden' }]}>
        {v.tab === 'lyrics' ? <Lyrics /> : v.tab === 'settings' ? <SongSettings /> : v.tab === 'tools' ? <Tools />
          : v.panel ? <SlidePanel under={<Tracks />}>{v.panel === 'voice' ? <VoicePanel /> : v.panel === 'effects' ? <EffectsPanel /> : v.panel === 'pitch' ? <PitchPanel /> : <TakesPanel />}</SlidePanel>
          : <><Tracks />{v.mixer && <SlideMixer><Mixer /></SlideMixer>}</>}
      </View>
      {v.tab === 'tracks' && v.tool ? <ClipTool /> : <>{v.tab === 'tracks' && <View style={s.voice}><View style={s.pills}>
        {([['voice', 'Voice', 'mic'], ['effects', 'Effects', null], ['pitch', 'Pitch', null]] as const).map(([name, label, icon]) => <Tap key={name} label={label} on={v.panel === name} disabled={recording} onPress={() => st.set({ panel: v.panel === name ? '' : name, mixer: false })} style={[s.pill, v.panel === name && { backgroundColor: C.white }]}>{icon && <Icon name={icon} size={17} color={v.panel === name ? C.black : C.white} />}<Txt style={[s.pillText, v.panel === name && { color: C.black }]}>{label}</Txt>{name === 'pitch' && v.project.tracks.some((t) => t.id === v.trackId && tuned(t)) && <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: v.panel === name ? C.black : C.brand }} />}</Tap>)}
      </View></View>}
      {!keys && <Transport />}</>}
    </View>
  );
}

function Transport() {
  const v = useStudio(), st = studio(), recording = v.mode === 'recording', playing = v.mode === 'playing', { width } = useWindowDimensions(), mixing = v.mixer && v.tab === 'tracks' && !v.panel;
  return (
    <View style={s.transport}>
      <Bare icon="mixer" label="Mixer" on={mixing} disabled={recording} onPress={() => { if (mixing) closeMixer(width); else st.set({ mixer: true, tab: 'tracks', panel: '', regionId: '' }); }} />
      <Bare icon="undo" label="Undo" disabled={!v.canUndo || recording} onPress={st.undo} />
      <Bare icon="start" label="Back to the start" disabled={recording} onPress={st.toStart} />
      {recording ? <Tap label="Stop recording" onPress={() => { engine.feel('press'); void st.stop(); }} style={[s.rec, { backgroundColor: C.brandDark }]}><Icon name="stop" size={22} color={C.brand} /></Tap> : <Tap label="Record" onPress={() => { engine.feel('press'); void st.record(); }} style={s.rec} />}
      <Bare icon={playing ? 'stop' : 'play'} size={23} label={playing ? 'Stop' : 'Play'} disabled={recording} onPress={() => st.toggle()} />
      <Bare icon="redo" label="Redo" disabled={!v.canRedo || recording} onPress={st.redo} />
      <Bare icon="metro" label={v.click ? 'Metronome is on' : 'Metronome is off'} color={v.click ? C.brand : C.white} onPress={st.toggleClick} />
    </View>
  );
}

// ---- Lyrics ----

function Lyrics() {
  const v = useStudio(), st = studio(), [menu, setMenu] = useState(''), [label, setLabel] = useState(''), [fresh, setFresh] = useState(''), list = useRef<ScrollViewInstance>(null), places = useRef(new Map<string, number>()), view = useRef({ y: 0, high: 400 }), at = useRef(''), keys = useKeyboard();
  /** Keeps the line that is being written in sight, above the keyboard. */
  const reveal = (id: string, line: number) => { const y = (places.current.get(id) ?? 0) + 40 + line * 30, { y: top, high } = view.current; if (y > top + high - 70) list.current?.scrollTo({ y: y - high + 110, animated: true }); else if (y < top + 40) list.current?.scrollTo({ y: Math.max(0, y - 60), animated: true }); };
  const lyrics = v.project.lyrics, put = (next: LyricSection[], undo = true) => st.edit({ ...st.view.project, lyrics: nameSections(next) }, 'Wrote lyrics', { sound: false, undo });
  /** A new section comes right behind the one that is being written, and is ready to be written on. */
  const add = (kind: string) => { const id = newId('l'), now = st.view.project.lyrics, here = keys ? now.findIndex((l) => l.id === at.current) : -1, n = [...now]; engine.feel(); n.splice(here < 0 ? n.length : here + 1, 0, { id, kind, name: kind, text: '' }); setFresh(id); put(n); };
  const item = lyrics.findIndex((l) => l.id === menu), named = lyrics.find((l) => l.id === label), move = (by: number) => () => { const n = [...lyrics]; n.splice(item + by, 0, ...n.splice(item, 1)); put(n); };
  return (
    <View style={u.grow}>
      <ScrollView ref={list} keyboardShouldPersistTaps="always" scrollEventThrottle={32} onScroll={(e) => { view.current.y = e.nativeEvent.contentOffset.y; }} onLayout={(e) => { view.current.high = e.nativeEvent.layout.height; }} contentContainerStyle={{ padding: 20, paddingBottom: 60 }}>
        {!lyrics.length && <Txt style={{ fontSize: 22, fontWeight: '700', color: C.faint }}>Write your song</Txt>}
        {lyrics.map((l) => <LyricBox key={l.id} item={l} write={fresh === l.id} typing={keys > 0} onPlace={(y) => places.current.set(l.id, y)} onLine={(n) => reveal(l.id, n)} onFocus={() => { at.current = l.id; }} onLabel={() => setLabel(l.id)} onMenu={() => setMenu(l.id)} onText={(text, undo) => put(st.view.project.lyrics.map((x) => (x.id === l.id ? { ...x, text } : x)), undo)} />)}
      </ScrollView>
      <View style={s.adding}><ScrollView horizontal keyboardShouldPersistTaps="always" showsHorizontalScrollIndicator={false} contentContainerStyle={s.sections}>
        {ADD_ORDER.map((kind) => <Tap key={kind} label={`Add ${kind}`} onPress={() => add(kind)} style={[s.section, { backgroundColor: shade(kind).bg }]}><Icon name="plus" size={13} color={shade(kind).ink} /><Txt style={{ fontSize: 13, fontWeight: '700', color: shade(kind).ink }}>{kind}</Txt></Tap>)}
      </ScrollView></View>
      <Menu pop onClose={() => setLabel('')} items={named ? SECTIONS.map((x) => ({ label: x.kind, dot: shade(x.kind).bg, on: x.kind === named.kind, onPress: () => put(st.view.project.lyrics.map((l) => (l.id === named.id ? { ...l, kind: x.kind } : l))) })) : null} />
      <Menu pop title={lyrics[item]?.name} onClose={() => setMenu('')} items={item >= 0 ? [
        ...(item > 0 ? [{ label: 'Move up', icon: 'up' as const, onPress: move(-1) }] : []), ...(item < lyrics.length - 1 ? [{ label: 'Move down', icon: 'chev' as const, onPress: move(1) }] : []),
        { label: 'Copy', icon: 'dup', onPress: () => put([...lyrics.slice(0, item + 1), { ...lyrics[item], id: newId('l') }, ...lyrics.slice(item + 1)]) }, { label: 'Delete', icon: 'trash', danger: true, line: true, onPress: () => put(lyrics.filter((l) => l.id !== menu)) },
      ] : null} />
    </View>
  );
}
/** The ones that are used most stand first. */
const ADD_ORDER = ['Verse', 'Chorus', 'Hook', 'Pre-chorus', 'Bridge', 'Intro', 'Outro'];
function LyricBox({ item, write, typing: open, onPlace, onLine, onFocus, onLabel, onMenu, onText }: { item: LyricSection; write: boolean; typing: boolean; onLabel: () => void; onPlace: (y: number) => void; onLine: (n: number) => void; onFocus: () => void; onMenu: () => void; onText: (t: string, undo: boolean) => void }) {
  const [text, setText] = useState(item.text), timer = useRef<ReturnType<typeof setTimeout> | null>(null), waiting = useRef<string | null>(null), save = useRef(onText), typing = useRef(false), input = useRef<TextInputInstance>(null), line = useRef(0), look = shade(item.kind);
  save.current = onText;
  // A new section is ready to be written on at once. An open keyboard moves over to it without closing.
  useEffect(() => { if (!write) return; if (open) input.current?.focus(); const t = setTimeout(() => { if (!input.current?.isFocused()) input.current?.focus(); }, 60); return () => clearTimeout(t); }, [write]);
  useEffect(() => { if (waiting.current === null) setText(item.text); }, [item.text]);
  const flush = () => { if (timer.current) clearTimeout(timer.current); timer.current = null; const t = waiting.current; waiting.current = null; if (t !== null) { save.current(t, !typing.current); typing.current = true; } };
  useEffect(() => flush, []);
  return (
    <View style={{ marginBottom: 24 }} onLayout={(e) => onPlace(e.nativeEvent.layout.y)}>
      <View style={s.lyricTop}><MenuButton label={`${item.name}. Change the label`} onPress={onLabel} style={[s.kindTag, { backgroundColor: look.bg }]}><Txt style={{ fontSize: 13, fontWeight: '700', color: look.ink }}>{item.name}</Txt><Icon name="chev" size={12} color={look.ink} /></MenuButton><View style={u.grow} /><Txt style={{ fontSize: 12, color: C.soft }}>Syllables</Txt><Dots label={`Options for ${item.name}`} onPress={onMenu} /></View>
      <View style={{ flexDirection: 'row' }}><View style={{ width: 3, borderRadius: 2, marginRight: 12, marginVertical: 5, backgroundColor: look.bg, opacity: 0.55 }} />
        {/* Saved half a second after the last letter, and at once when the app is left. */}
        <TextInput ref={input} value={text} multiline scrollEnabled={false} onFocus={() => { typing.current = false; onFocus(); setTimeout(() => onLine(line.current), 350); }} onSelectionChange={(e) => { const n = text.slice(0, e.nativeEvent.selection.end).split('\n').length - 1; if (n !== line.current) { line.current = n; onLine(n); } }} onBlur={flush} onChangeText={(t) => { setText(t); waiting.current = t; if (timer.current) clearTimeout(timer.current); timer.current = setTimeout(flush, 500); }} placeholder="Type your lines here" placeholderTextColor={C.faint} selectionColor={C.brand} accessibilityLabel={`Words of ${item.name}`} style={s.lyric} />
        <View>{text.split('\n').map((l, i) => <Txt key={i} style={s.count}>{l.trim() ? syllables(l) : ''}</Txt>)}</View>
      </View>
    </View>
  );
}

// ---- Song settings ----

function SongSettings() {
  const v = useStudio(), st = studio(), p = v.project, taps = useRef<number[]>([]), mic = useMicMenu(), [typing, setTyping] = useState<string | null>(null), [sign, setSign] = useState(false), [bars, setBars] = useState(false), bpm = p.tempoMap[0].bpm, meter = p.timeSignatures[0] ?? { numerator: 4, denominator: 4 };
  const tempo = (n: number) => st.edit(setTempo(p, n), 'Changed the tempo');
  const beat = () => { const t = Date.now(); taps.current = [...taps.current.filter((x) => t - x < 6000 && t - taps.current[taps.current.length - 1] < 2000), t].slice(-9); const n = taps.current.length; if (n >= 4) tempo(Math.round((60000 * (n - 1)) / (t - taps.current[0]))); else st.say(`Keep tapping on the beat (${n} of 4)`); };
  const countIn = v.settings.countInBars ?? 1;
  return (
    <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 24 }}>
      <View style={{ paddingLeft: 6 }}><Heading>Song</Heading></View>
      <Card><View style={{ padding: 16 }}><Txt style={u.rowTitle}>Tempo</Txt>
        <View style={s.tempo}><Tap label="Slower" onPress={() => tempo(bpm - 1)} style={s.tempoButton}><Txt style={{ fontSize: 28 }}>−</Txt></Tap><Tap label={`Tempo ${bpm}. Type another one`} onPress={() => setTyping(String(bpm))} style={u.grow}><Txt style={s.bpm}>{bpm}</Txt></Tap><Tap label="Faster" onPress={() => tempo(bpm + 1)} style={s.tempoButton}><Txt style={{ fontSize: 26 }}>+</Txt></Tap></View>
        <View style={s.tempoRow}>{([['Half', () => tempo(bpm / 2), bpm < 80], ['Tap the beat', beat, false], ['Double', () => tempo(bpm * 2), bpm > 120]] as const).map(([label, act, off], i) => <Tap key={label} label={label} disabled={off} onPress={act} style={[s.tapBeat, { flex: i === 1 ? 2 : 1 }]}><Txt style={{ fontWeight: '600', fontSize: 14 }}>{label}</Txt></Tap>)}</View></View><Line />
        <Row title="Time signature" value={`${meter.numerator}/${meter.denominator}`} onPress={() => setSign(true)} /><Line />
        <Row title="Key" note="Every tuned track follows it" right={<FindKey />} /><View style={{ paddingBottom: 12, marginTop: -2 }}><KeyRows /></View></Card>
      <View style={{ paddingLeft: 6, marginTop: 24 }}><Heading>Studio</Heading></View>
      <Card><Row title="Metronome" right={<Toggle label="Metronome" value={v.click} onChange={st.toggleClick} />} /><Line />
        <View style={[u.row, { gap: 16 }]}><Txt style={u.rowTitle}>Metronome volume</Txt><Slider label="Metronome volume" value={v.settings.clickVolume ?? 0.5} onDone={(clickVolume) => st.changeSettings({ clickVolume })} /></View><Line />
        <Row title="Count in" value={countIn ? `${countIn} ${countIn === 1 ? 'bar' : 'bars'}` : 'Off'} onPress={() => setBars(true)} /><Line /><Row title="Snap to beat" right={<Toggle label="Snap to beat" value={v.snap} onChange={(snap) => st.set({ snap })} />} /><Line />
        <Row title="Microphone" note={mic.missing ? 'Not plugged in. Another one is used' : undefined} value={mic.name} onPress={mic.show} /><Line />
        <Row title="Delay fix" note={v.settings.speakerDelayMs === undefined ? 'Lines your voice up with the beat' : 'Measured. Tap to measure again'} value={v.settings.speakerDelayMs === undefined ? undefined : `${v.settings.speakerDelayMs.toFixed(0)} ms`} onPress={() => askDelay()} /></Card>
      {mic.menu}<AskName title="Tempo in BPM" action="Set" numeric value={typing} onClose={() => setTyping(null)} onDone={(t) => { const n = Number(t.replace(',', '.')); if (n >= 40 && n <= 240) tempo(n); else st.say('The tempo can be from 40 to 240.'); }} />
      <Menu title="Time signature" onClose={() => setSign(false)} items={sign ? [[4, 4], [3, 4], [2, 4], [6, 8]].map(([a, b]) => ({ label: `${a}/${b}`, onPress: () => st.edit(setBeatsPerBar(p, a, b), 'Changed the time signature') })) : null} />
      <Menu title="Count in" onClose={() => setBars(false)} items={bars ? [0, 1, 2].map((n) => ({ label: n ? `${n} ${n === 1 ? 'bar' : 'bars'}` : 'Off', onPress: () => st.changeSettings({ countInBars: n }) })) : null} />
    </ScrollView>
  );
}
export const askDelay = async (): Promise<void> => { if (await ask({ title: 'Delay fix', text: 'Your phone will play a few short sounds and listen for them. Unplug earphones, turn the volume up and find a quiet place.', yes: 'Start', no: 'Cancel' })) void studio().measureDelay(); };

const s = StyleSheet.create({
  head: { height: 56, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, tabs: { flexDirection: 'row', padding: 2, borderRadius: 21, backgroundColor: C.glass }, tab: { width: 52, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  voice: { paddingHorizontal: 12, paddingTop: 4, paddingBottom: 6, flexDirection: 'row' }, pills: { flexDirection: 'row', padding: 2, borderRadius: 22, backgroundColor: C.glass }, pill: { height: 38, borderRadius: 19, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 6 }, pillText: { fontSize: 14, fontWeight: '600' },
  transport: { height: 56, paddingHorizontal: 8, paddingBottom: 4, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, rec: { width: 46, height: 46, borderRadius: 23, backgroundColor: C.brand, alignItems: 'center', justifyContent: 'center' },
  adding: { height: 52, borderTopWidth: 1, borderColor: C.line }, sections: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14 }, section: { height: 34, borderRadius: 17, paddingLeft: 10, paddingRight: 13, flexDirection: 'row', alignItems: 'center', gap: 5 },
  lyricTop: { flexDirection: 'row', alignItems: 'center', gap: 8, marginRight: -12 }, kindTag: { borderRadius: 13, height: 26, paddingLeft: 11, paddingRight: 8, flexDirection: 'row', alignItems: 'center', gap: 4 },
  lyric: { flex: 1, color: C.white, fontSize: 18, lineHeight: 30, padding: 0, textAlignVertical: 'top', includeFontPadding: false }, count: { fontSize: 13, lineHeight: 30, fontWeight: '600', color: C.soft, width: 26, textAlign: 'right' },
  tempo: { flexDirection: 'row', alignItems: 'center', height: 62, borderRadius: 16, backgroundColor: C.black, marginTop: 10 }, tempoButton: { width: 76, height: 62, alignItems: 'center', justifyContent: 'center' }, bpm: { textAlign: 'center', fontSize: 32, fontWeight: '800' }, tempoRow: { flexDirection: 'row', gap: 8, marginTop: 8 }, tapBeat: { height: 46, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.1)', alignItems: 'center', justifyContent: 'center' },
});
