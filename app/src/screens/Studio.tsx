// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useEffect, useRef, useState } from 'react';
import { BackHandler, ScrollView, StyleSheet, TextInput, useWindowDimensions, View, type ScrollViewInstance, type TextInputInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { engine } from '../engine';
import { newId, type LyricSection } from '../format';
import { nameSections, SECTIONS, syllables } from '../guide';
import { useNav } from '../nav';
import { studio, useStudio, type Panel, type Tab } from '../studio';
import { tuned } from '../tune';
import { Icon, type IconName } from '../ui/icons';
import { Bare, Dots, Menu, MenuButton, Round, Tap, Txt, u } from '../ui/parts';
import { Pills } from '../ui/swipe';
import { C, shade } from '../ui/theme';
import { useKeyboard } from '../ui/keyboard';
import { closeMixer, SlideMixer, SlidePanel } from '../ui/slide';
import { Advanced } from './Advanced';
import { ClipTool } from './ClipTool';
import { EffectsPanel, Rack } from './Effects';
import { Mixer } from './Mixer';
import { PitchPanel } from './Pitch';
import { TakesPanel, VoicePanel } from './Panels';
import { StudioSettings } from './Settings';
import { Ruler, Tracks } from './Timeline';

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
      if (now.mode === 'recording') void st.stop(); else if (now.tool) st.closeTool(); else if (now.rack) st.set(now.rack === 'add' && now.unit ? { rack: 'chain' } : { rack: '', unit: '' }); else if (now.panel) st.set({ panel: '' }); else if (now.mixer) closeMixer(wide.current); else if (now.regionId) st.set({ regionId: '' }); else if (now.page) st.set({ page: '' }); else if (now.tab !== 'tracks') st.set({ tab: 'tracks' }); else void goBack.current();
      return true;
    });
    return () => sub.remove();
  }, [st]);
  const recording = v.mode === 'recording', names = PANELS.map((x) => x[0] as string), panel = names.includes(v.panel) ? v.panel : '', isTuned = v.project.tracks.some((t) => t.id === v.trackId && tuned(t));
  // The effects of a track, one by one, have the whole screen. The controls stay where the thumb is.
  if (v.tab === 'tracks' && v.panel === 'effects' && v.rack) return <View style={[u.grow, { paddingTop: edge.top ? 0 : 6, paddingBottom: edge.bottom || keys ? 0 : 6 }]}><View style={[u.grow, { overflow: 'hidden' }]}><Rack /></View>{!keys && <Transport />}</View>;
  return (
    <View style={[u.grow, { paddingTop: edge.top ? 0 : 8, paddingBottom: edge.bottom || keys ? 0 : 6 }]}>
      <View style={s.head}>
        <Round icon="back" label="Leave the studio" onPress={leave} />
        <Pills style={s.tabs} mark={{ borderRadius: 18 }} value={v.tab} onPick={(name) => { engine.feel(); st.closeTool(); st.set({ tab: name as Tab, regionId: '' }); }} items={TABS.map(([id, label, icon]) => ({ id, label, disabled: recording, style: s.tab, face: (on) => <Icon name={icon} color={on ? C.black : C.white} /> }))} />
        <Round icon="share" label="Export" disabled={recording} onPress={async () => { await st.stop(); nav.go({ name: 'export' }); }} />
      </View>
      {(v.tab === 'tracks' || v.tab === 'lyrics') && <Ruler />}
      <View style={[u.grow, { overflow: 'hidden' }]}>
        {v.tab === 'lyrics' ? <Lyrics /> : v.tab === 'settings' ? <StudioSettings /> : v.tab === 'advanced' ? <Advanced />
          : v.panel ? <SlidePanel under={<Tracks />}>{v.panel === 'voice' ? <VoicePanel /> : v.panel === 'effects' ? <EffectsPanel /> : v.panel === 'pitch' ? <PitchPanel /> : <TakesPanel />}</SlidePanel>
          : <><Tracks />{v.mixer && <SlideMixer><Mixer /></SlideMixer>}</>}
      </View>
      {v.tab === 'tracks' && v.tool ? <ClipTool /> : <>{v.tab === 'tracks' && <View style={s.voice}><Pills style={s.pills} mark={{ borderRadius: 19 }} value={panel} onPick={(name) => { engine.feel(); st.set({ panel: v.panel === name ? '' : (name as Panel), mixer: false }); }} items={PANELS.map(([id, label, icon]) => ({ id, label, disabled: recording, style: s.pill, face: (on) => <>{icon && <Icon name={icon} size={17} color={on ? C.black : C.white} />}<Txt style={[s.pillText, on && { color: C.black }]}>{label}</Txt>{id === 'pitch' && isTuned && <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: on ? C.black : C.brand }} />}</> }))} /></View>}
      {!keys && <Transport />}</>}
    </View>
  );
}
const TABS: [Tab, string, IconName][] = [['tracks', 'Tracks', 'tracks'], ['lyrics', 'Lyrics', 'pen'], ['advanced', 'Advanced', 'rack'], ['settings', 'Settings', 'gear']];
const PANELS: [Panel, string, IconName | null][] = [['voice', 'Voice', 'mic'], ['effects', 'Effects', null], ['pitch', 'Pitch', null]];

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

const s = StyleSheet.create({
  head: { height: 56, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, tabs: { flexDirection: 'row', padding: 2, borderRadius: 21, backgroundColor: C.glass }, tab: { width: 52, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  voice: { paddingHorizontal: 12, paddingTop: 4, paddingBottom: 6, flexDirection: 'row' }, pills: { flexDirection: 'row', padding: 2, borderRadius: 22, backgroundColor: C.glass }, pill: { height: 38, borderRadius: 19, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 6 }, pillText: { fontSize: 14, fontWeight: '600' },
  transport: { height: 56, paddingHorizontal: 8, paddingBottom: 4, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, rec: { width: 46, height: 46, borderRadius: 23, backgroundColor: C.brand, alignItems: 'center', justifyContent: 'center' },
  adding: { height: 52, borderTopWidth: 1, borderColor: C.line }, sections: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14 }, section: { height: 34, borderRadius: 17, paddingLeft: 10, paddingRight: 13, flexDirection: 'row', alignItems: 'center', gap: 5 },
  lyricTop: { flexDirection: 'row', alignItems: 'center', gap: 8, marginRight: -12 }, kindTag: { borderRadius: 13, height: 26, paddingLeft: 11, paddingRight: 8, flexDirection: 'row', alignItems: 'center', gap: 4 },
  lyric: { flex: 1, color: C.white, fontSize: 18, lineHeight: 30, padding: 0, textAlignVertical: 'top', includeFontPadding: false }, count: { fontSize: 13, lineHeight: 30, fontWeight: '600', color: C.soft, width: 26, textAlign: 'right' },
});
