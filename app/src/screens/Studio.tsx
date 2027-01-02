// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { BackHandler, Pressable, ScrollView, StyleSheet, TextInput, View, type ScrollViewInstance, type TextInputInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { cloud } from '../drive';
import { engine } from '../engine';
import { fxOn } from '../effects';
import { newId, type LyricSection } from '../format';
import { nameSections, SECTIONS, syllables } from '../guide';
import { useNav } from '../nav';
import { CLICKS, studio, useStudio, type Panel, type Tab } from '../studio';
import { placeName, ROOT } from '../trail';
import { tuned } from '../tune';
import { Icon, type IconName } from '../ui/icons';
import { anchorAt, Bare, Button, Dots, Menu, MenuButton, Round, Tap, Txt, u } from '../ui/parts';
import { Pills } from '../ui/swipe';
import { C, colorOfTrack, shade } from '../ui/theme';
import { useKeyboard } from '../ui/keyboard';
import { Come } from '../ui/come';
import { AboveContext, BelowContext, Frost, StillContext, Under } from '../ui/frost';
import { closeMixer, SlideMixer, SlidePanel, useCovered } from '../ui/slide';
import { DrumsPage } from './Drums';
import { InstrumentPage } from './Instrument';
import { LibraryPage } from './Library';
import { MidiPage } from './Midi';
import { RollPage } from './Roll';
import { Advanced } from './Advanced';
import { MasteringPanel, TunerPanel } from './Master';
import { ClipTool } from './ClipTool';
import { MovesSheet, MoveTool } from './Moves';
import { EffectsPanel, Rack } from './Effects';
import { Mixer, stands, STANDING, TrackStrip } from './Mixer';
import { PitchPanel } from './Pitch';
import { HearButton, RecordMenu, TakesPanel, VoicePanel } from './Panels';
import { SoundsPanel } from './Sounds';
import { StudioSettings } from './Settings';
import { Ruler, Tracks } from './Timeline';
import { KeptScroll } from '../ui/keep';
import { useScreen } from '../ui/screen';

// The studio: four tabs on top, the song in the middle, the controls below.

export function StudioScreen() {
  const v = useStudio(), nav = useNav(), st = studio(), leaving = useRef(false), wide = useRef(0); wide.current = useScreen().width;
  const edge = useSafeAreaInsets(), keys = useKeyboard(), room = useScreen(), flat = room.wide, [stack, setStack] = useState(0), [head, setHead] = useState(92), covered = useCovered();
  const leave = async () => {
    if (leaving.current) return;
    leaving.current = true;
    const id = st.view.project.id, gone = await st.leaving(() => nav.go({ name: 'studio' }));
    leaving.current = false;
    if (!gone) return;
    cloud().soon();
    nav.out(id);
  };
  useEffect(() => { st.arrive(); }, [st]);
  // The studio has the whole screen. Android's own bars come back with a swipe from the edge, and when the studio closes.
  useEffect(() => { engine.setFullScreen(true); return () => engine.setFullScreen(false); }, []);
  const goBack = useRef(leave); goBack.current = leave;
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      const now = st.view;
      const to = st.behind();
      if (now.mode === 'recording') void st.stop(); else if (now.turning) st.set({ turning: '' }); else if (now.tool) st.closeTool(); else if (now.strip) st.set({ strip: false }); else if (now.rack === 'chain' && now.tab === 'tracks' && st.rackOut) st.rackOut();
      else if (to && now.mixer && !now.panel && placeName(to) === placeName(ROOT)) closeMixer(wide.current);
      else if (to) st.back(); else if (now.regionId || now.many.length || now.block) st.set({ regionId: '', many: [], block: '' }); else void goBack.current();
      return true;
    });
    return () => sub.remove();
  }, [st]);
  const recording = v.mode === 'recording', names = PANELS.map((x) => x[0] as string), panel = names.includes(v.panel) ? v.panel : '', track = v.project.tracks.find((t) => t.id === v.trackId);
  // A dot says that there is something behind the sign already: a recording, effects that are on, a tuned voice.
  const active: Record<string, boolean> = { voice: track?.role === 'voice' && track.clips.length > 0, effects: !!track && fxOn(track), pitch: !!track && tuned(track) };
  // The effects of a track, one by one, have the whole screen. The controls stay where the thumb is.
  if (v.tab === 'tracks' && v.panel === 'effects' && v.rack) return flat ? <Come key="rack" from={60} style={u.grow}><View style={[u.grow, { flexDirection: 'row' }]}><View style={[u.grow, { overflow: 'hidden' }]}><View style={[u.grow, v.strip && { marginLeft: STANDING }]}><Rack /></View>{!keys && v.writing && <Writing />}{v.strip && <TrackStrip standing />}</View>{!keys && <Transport side />}</View></Come> : <Come key="rack" from={60} style={u.grow}><View style={[u.grow, { paddingTop: edge.top ? 0 : 6, paddingBottom: edge.bottom || keys ? 0 : 6 }]}><View style={[u.grow, { overflow: 'hidden' }]}><Rack /></View>{!keys && v.writing && <Writing />}{!keys && v.strip && <TrackStrip standing={false} />}{!keys && <Transport />}</View></Come>;
  const standing = stands(v) || (flat && v.strip && v.tab === 'tracks' && !v.mixer);
  const tabs = <Pills style={[s.tabs, { backgroundColor: 'transparent' }]} mark={{ borderRadius: 18, backgroundColor: C.brand }} value={v.tab} again={v.tab === 'tracks' && !!ROOMS[v.page]} onPick={(name) => { engine.feel(); st.closeTool(); st.set({ tab: name as Tab, page: '', regionId: '' }); }} items={TABS.map(([id, label, icon]) => ({ id, label, disabled: recording, style: flat ? (room.width < 760 ? s.smaller : s.small) : s.tab, face: (on) => <Icon name={icon} size={flat ? 19 : undefined} color={on ? C.ink : C.white} /> }))} />;
  // Drums, instruments, notes and sounds belong to the tracks, and take the whole room while they are open.
  const Room = v.tab === 'tracks' ? ROOMS[v.page] : undefined;
  // The song goes on under the bars, which are glass. A page that has its own end stays above them.
  const song = v.tab === 'tracks' && !Room && !v.panel, floats = !flat && !keys && (song || v.tab === 'settings' || (v.tab === 'advanced' && !v.page)), below = floats ? stack : 0;
  // At the upper end as well: what is long enough to be moved goes on under it.
  const slides = song || v.tab === 'settings' || v.tab === 'lyrics' || (v.tab === 'advanced' && !v.page), above = slides ? head : 0;
  const rest = covered && v.mixer && v.mode !== 'stopped';
  const pills = <View style={[(floats || flat) && s.pillsBox, flat && { backgroundColor: C.pale }]}>{floats && <Frost of="song" corner={22} whole={C.glass} calm={rest} />}<Pills style={[s.pills, (floats || flat) && { backgroundColor: 'transparent' }]} mark={{ borderRadius: 19 }} value={panel} onPick={(name) => { engine.feel(); st.set({ panel: v.panel === name ? '' : (name as Panel), mixer: false }); }} items={PANELS.map(([id, label, icon]) => ({ id, label, disabled: recording, style: flat ? (room.width < 760 ? s.smaller : s.small) : s.pill, face: (on) => <><Icon name={icon} size={flat ? 19 : 21} color={on ? C.black : C.white} />{active[id] && <View style={[s.pillDot, flat && { right: 6, top: 5 }, { backgroundColor: on ? C.black : track ? colorOfTrack(track) : C.brand }]} />}</> }))} /></View>;
  // All of them stand on one strip of glass. Four panes instead of one would cost four times as much while the song moves under them.
  const pane = (x: ReactNode, name = 'tabs') => <View key={`${name}${flat ? ' flat' : ''}`} style={{ borderRadius: 19, overflow: 'hidden', backgroundColor: C.pale }}>{x}</View>;
  const exit = pane(<Round clear icon="back" label="Leave the studio" onPress={leave} />, 'exit'), out = pane(<Round clear icon="share" label="Export" disabled={recording} onPress={async () => { await st.stop(); nav.go({ name: 'export' }); }} />, 'out');
  const ears = !recording && track?.role !== 'beat' && <HearButton />;
  return (
    <View style={[u.grow, { paddingTop: edge.top ? 0 : flat ? 4 : 8, paddingBottom: edge.bottom || keys || flat ? 0 : 6 }]}>
      {/* Sideways there is little height, so everything around the song fits in one row. While typing, the words need all of it. */}
      <View pointerEvents="box-none" style={{ zIndex: 3 }} onLayout={(e) => setHead(Math.round(e.nativeEvent.layout.height))}>
      {/* While the song runs under it, this widest strip rests. So playing costs no more than without it. */}
      {slides && <Frost of="song" corner={0} lens={0} whole={song ? '#1A1D1A' : C.black} calm={rest || (song && v.mode !== 'stopped')} />}
      {!flat ? <View pointerEvents="box-none" style={s.head}>{exit}{pane(tabs)}{out}</View> : !keys && <View style={[s.flat, room.width < 760 && { gap: 4, paddingHorizontal: 4 }]}>{exit}{pane(tabs)}{v.tab === 'tracks' && !Room && !v.fix && pills}<View style={u.grow} />{v.tab === 'tracks' && !Room && room.width > 850 && ears}<Transport />{out}</View>}
      {!Room && !(flat && (keys || (v.tab === 'tracks' && (v.mixer || (v.panel && v.panel !== 'voice'))))) && (v.tab === 'tracks' || v.tab === 'lyrics' || (v.tab === 'advanced' && v.page === 'automation')) && <Ruler />}
      </View>
      <View style={[u.grow, { overflow: 'hidden', marginBottom: -below, marginTop: -above }]}><AboveContext.Provider value={above}><BelowContext.Provider value={below}><Under id="song" style={u.grow}>
        {Room ? <Come key={v.page} from={26} style={u.grow}><Room /></Come> : v.tab !== 'tracks' ? <Come key={v.tab} from={26} style={u.grow}>{v.tab === 'lyrics' ? <Lyrics /> : v.tab === 'settings' ? <StudioSettings /> : <Advanced />}</Come>
          : v.panel ? <SlidePanel under={<Tracks />}><View style={u.grow}>{v.panel === 'voice' ? <VoicePanel /> : v.panel === 'effects' ? <EffectsPanel /> : v.panel === 'pitch' ? <PitchPanel /> : v.panel === 'master' ? <MasteringPanel /> : v.panel === 'tuner' ? <TunerPanel /> : v.panel === 'sounds' ? <SoundsPanel /> : <TakesPanel />}</View></SlidePanel>
          : <><StillContext.Provider value={covered && v.mixer}><Tracks /></StillContext.Provider>{v.mixer && <View pointerEvents="box-none" style={StyleSheet.absoluteFill}><SlideMixer><Mixer /></SlideMixer></View>}</>}
        {standing && <TrackStrip standing />}
      </Under></BelowContext.Provider></AboveContext.Provider></View>
      <View pointerEvents="box-none" onLayout={(e) => setStack(Math.round(e.nativeEvent.layout.height))}>
      {v.turning && !v.moving && (v.tab === 'tracks' || v.page === 'automation') ? <MoveTool key={v.turning} /> : v.tab === 'tracks' && v.tool ? <ClipTool /> : <>{!keys && v.writing && v.page !== 'automation' && <Writing />}{!keys && !!v.pen && v.tab === 'tracks' && <Penning />}{v.tab === 'tracks' && v.fix ? <FixBar /> : v.tab === 'tracks' && !Room && !flat && <View pointerEvents="box-none" style={s.voice}>{pills}<View style={u.grow} />{ears && (floats ? <View style={s.earsBox}><Frost of="song" corner={22} calm={rest} />{ears}</View> : ears)}</View>}
      {!keys && v.strip && !standing && <TrackStrip standing={false} />}
      {!keys && !flat && <Transport floats={floats} rest={rest} />}</>}
      </View>
      {!!v.moving && <MovesSheet />}
    </View>
  );
}
const ROOMS: Record<string, (() => ReactNode) | undefined> = { drums: DrumsPage, instrument: InstrumentPage, roll: RollPage, library: LibraryPage, keyboard: MidiPage };
const TABS: [Tab, string, IconName][] = [['tracks', 'Tracks', 'arrange'], ['lyrics', 'Lyrics', 'book'], ['advanced', 'Advanced', 'rack'], ['settings', 'Settings', 'gear']];
const PANELS: [Panel, string, IconName][] = [['voice', 'Voice', 'mic'], ['effects', 'Effects', 'fx'], ['pitch', 'Pitch', 'voices']];

/** While knobs write their lines, this says so and stops it. */
const Penning = () => { const draw = useStudio().pen === 'draw'; return <Tap label="Put the pen away" onPress={() => studio().setPen('')} style={[s.writing, { backgroundColor: 'transparent' }]}><Frost of="song" corner={17} whole={C.glass} /><Icon name={draw ? 'pen' : 'choose'} size={14} color={C.brand} /><Txt style={{ fontSize: 13, fontWeight: '600', flex: 1 }}>{draw ? 'Draw on the lines' : 'Choose a piece of a line'}</Txt><Icon name="x" size={14} color={C.soft} /></Tap>; };
const Writing = () => <Tap label="Stop recording moves" onPress={() => studio().toggleWriting()} style={[s.writing, { backgroundColor: 'transparent' }]}><Frost of="song" corner={17} tint="rgba(74,20,20,0.66)" whole="#2A1212" /><View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: C.bad }} /><Txt style={{ fontSize: 13, fontWeight: '600', flex: 1 }}>Recording my moves</Txt><Icon name="x" size={14} color={C.soft} /></Tap>;
/** One line that is sung again. The record button records only what is marked on the ruler. */
function FixBar() {
  const v = useStudio(), st = studio(), recording = v.mode === 'recording', playing = v.mode === 'playing', own = v.fix?.punch, done = <Button label="Done" disabled={recording} onPress={st.closeFix} style={{ minHeight: 36, height: 36, paddingHorizontal: 14 }} />, hear = <Bare icon={playing ? 'stop' : 'phones'} label={playing ? 'Stop' : own ? 'Hear this part' : 'Hear this line'} disabled={recording} onPress={st.hearFix} />, words = (text: string) => <View style={{ flex: 1, alignItems: 'center' }}><Txt lines={1} style={{ fontWeight: '700' }}>{text}</Txt></View>;
  if (own) return <View style={s.fix}><Frost of="song" corner={24} />{recording ? words(v.counting ? String(v.counting) : 'Records the red part') : <><View style={{ flex: 1, flexDirection: 'row', gap: 6, paddingLeft: 8 }}>{([['Starts here', 0], ['Stops here', 1]] as const).map(([name, end]) => <Tap key={name} label={`Recording ${name.toLowerCase()}`} onPress={() => st.punchHere(end)} style={s.punch}><Txt lines={1} style={{ fontSize: 13, fontWeight: '600' }}>{name}</Txt></Tap>)}</View>{hear}{done}</>}</View>;
  return <View style={s.fix}><Frost of="song" corner={24} /><Bare icon="back" label="The line before" disabled={recording} onPress={() => void st.stepFix(-1)} />{words(recording ? (v.counting ? String(v.counting) : 'Sing the red line') : 'Sing this line')}<Bare icon="right" label="The next line" disabled={recording} onPress={() => void st.stepFix(1)} />{hear}{done}</View>;
}
function Transport({ side, floats, rest }: { /** The glass rests while the mixer moves over it. */ rest?: boolean; /** Over the song, as a bar of glass. */ floats?: boolean; /** Standing at the right end, for the rack when the phone lies. */ side?: boolean }) {
  const [clicks, setClicks] = useState(false), [ways, setWays] = useState(false), v = useStudio(), st = studio(), recording = v.mode === 'recording', playing = v.mode === 'playing', { width, wide } = useScreen(), tight = wide && !side && width < 760 ? s.tight : undefined, mixing = v.mixer && v.tab === 'tracks' && !v.panel, over = (!wide && v.tab !== 'tracks') || ['voice', 'effects', 'pitch'].includes(v.panel);
  return (
    <View style={side ? s.side : [s.transport, wide && s.transportFlat, floats && s.bar]}>{floats && <Frost of="song" corner={30} calm={rest} />}
      <Bare style={tight} icon="mixer" label="Mixer" on={mixing || v.strip} disabled={recording} onPress={() => { if (mixing) closeMixer(width); else if (over && v.project.tracks.length) st.set({ strip: !v.strip }); else st.set({ mixer: true, tab: 'tracks', panel: '', regionId: '' }); }} />
      <Bare style={tight} icon="undo" label="Undo" disabled={!v.canUndo || recording} onPress={st.undo} />
      <Bare style={tight} icon="spot" label="Back to where you were, and from there to the beginning" disabled={recording} onPress={st.toMark} />
      {recording ? <Tap label="Stop recording" onPress={() => { engine.feel('press'); void st.stop(); }} style={[s.rec, { backgroundColor: C.brandDark }]}><Icon name="stop" size={22} color={C.brand} /></Tap> : <Tap label="Record. Hold for the ways to record" onPress={() => { engine.feel('press'); void st.record(); }} onLongPress={(x, y) => { anchorAt(x, y); setWays(true); }} style={s.rec} />}
      <Bare style={tight} icon={playing ? 'stop' : 'play'} size={23} label={playing ? 'Stop' : 'Play'} disabled={recording} onPress={() => st.toggle()} />
      <Bare style={tight} icon="redo" label="Redo" disabled={!v.canRedo || recording} onPress={st.redo} />
      <Tap label={v.click ? 'Metronome is on. Hold for its sound' : 'Metronome is off. Hold for its sound'} onPress={st.toggleClick} onLongPress={(x, y) => { anchorAt(x, y); setClicks(true); }} style={[u.bare, tight]}><Icon name="metro" size={20} color={v.click ? C.brand : C.white} /></Tap>
      <RecordMenu open={ways} onClose={() => setWays(false)} />
      <Menu pop title="Metronome" onClose={() => setClicks(false)} items={clicks ? CLICKS.map((x) => ({ label: x.name, on: (v.settings.clickSound ?? 'beep') === x.id, stay: true, onPress: () => void st.setClickSound(x.id) })) : null} />
    </View>
  );
}

// ---- Lyrics ----

function Lyrics() {
  const above = useContext(AboveContext), v = useStudio(), st = studio(), [menu, setMenu] = useState(''), [label, setLabel] = useState(''), [fresh, setFresh] = useState(''), [again, setAgain] = useState(0), list = useRef<ScrollViewInstance>(null), places = useRef(new Map<string, number>()), view = useRef({ y: 0, high: 400 }), at = useRef(''), keys = useKeyboard();
  /** Keeps the line that is being written in sight, above the keyboard. */
  const reveal = (id: string, line: number) => { const y = (places.current.get(id) ?? 0) + 40 + line * 30, { y: top, high } = view.current; if (y > top + high - 70) list.current?.scrollTo({ y: y - high + 110, animated: true }); else if (y < top + above + 40) list.current?.scrollTo({ y: Math.max(0, y - above - 60), animated: true }); };
  const lyrics = v.project.lyrics, put = (next: LyricSection[], undo = true) => st.edit({ ...st.view.project, lyrics: nameSections(next) }, 'Wrote lyrics', { sound: false, undo });
  /** A new section comes right behind the one that is being written, and is ready to be written on. */
  const add = (kind: string) => { const id = newId('l'), now = st.view.project.lyrics, here = keys ? now.findIndex((l) => l.id === at.current) : -1, n = [...now]; engine.feel(); n.splice(here < 0 ? n.length : here + 1, 0, { id, kind, name: kind, text: '' }); setFresh(id); put(n); };
  const item = lyrics.findIndex((l) => l.id === menu), named = lyrics.find((l) => l.id === label), move = (by: number) => () => { const n = [...lyrics]; n.splice(item + by, 0, ...n.splice(item, 1)); put(n); };
  /** A tap on the empty part goes on writing: in the last lines, or in the first ones ever. A label can come later. */
  const write = () => { const last = st.view.project.lyrics[lyrics.length - 1]; if (last) { setAgain((n) => n + 1); setFresh(last.id); return; } const id = newId('l'); setFresh(id); put([{ id, kind: '', name: '', text: '' }]); };
  return (
    <View style={u.grow}>
      <KeptScroll id={`song/${v.project.id}/lyrics/`} list={list} keyboardShouldPersistTaps="always" scrollEventThrottle={32} onScroll={(e) => { view.current.y = e.nativeEvent.contentOffset.y; }} onLayout={(e) => { view.current.high = e.nativeEvent.layout.height; }} contentContainerStyle={{ padding: 20, paddingTop: 20 + above, paddingBottom: 0, flexGrow: 1 }}>
        {lyrics.map((l) => <LyricBox key={l.id} item={l} write={fresh === l.id ? again + 1 : 0} typing={keys > 0} onPlace={(y) => places.current.set(l.id, y)} onLine={(n) => reveal(l.id, n)} onFocus={() => { at.current = l.id; }} onLabel={() => setLabel(l.id)} onMenu={() => setMenu(l.id)} onText={(text, undo) => put(st.view.project.lyrics.map((x) => (x.id === l.id ? { ...x, text } : x)), undo)} />)}
        <Pressable accessibilityRole="button" accessibilityLabel="Write here" onPress={write} style={{ flex: 1, minHeight: 140 }}>{!lyrics.length && <Txt style={{ fontSize: 22, fontWeight: '700', color: C.faint }}>Write your song</Txt>}</Pressable>
      </KeptScroll>
      <View style={s.adding}><ScrollView horizontal keyboardShouldPersistTaps="always" showsHorizontalScrollIndicator={false} contentContainerStyle={s.sections}>
        {ADD_ORDER.map((kind) => <Tap key={kind} label={`Add ${kind}`} onPress={() => add(kind)} style={[s.section, { backgroundColor: shade(kind).bg }]}><Icon name="plus" size={13} color={shade(kind).ink} /><Txt style={{ fontSize: 13, fontWeight: '700', color: shade(kind).ink }}>{kind}</Txt></Tap>)}
      </ScrollView></View>
      <Menu pop onClose={() => setLabel('')} items={named ? SECTIONS.map((x) => ({ label: x.kind, dot: shade(x.kind).bg, on: x.kind === named.kind, onPress: () => put(st.view.project.lyrics.map((l) => (l.id === named.id ? { ...l, kind: x.kind } : l))) })) : null} />
      <Menu pop title={lyrics[item]?.name || undefined} onClose={() => setMenu('')} items={item >= 0 ? [
        ...(item > 0 ? [{ label: 'Move up', icon: 'up' as const, onPress: move(-1) }] : []), ...(item < lyrics.length - 1 ? [{ label: 'Move down', icon: 'chev' as const, onPress: move(1) }] : []),
        ...(lyrics[item].kind ? [] : [{ label: 'Add a label', icon: 'plus' as const, more: true, onPress: () => setLabel(menu) }]),
        { label: 'Duplicate', icon: 'dup', onPress: () => put([...lyrics.slice(0, item + 1), { ...lyrics[item], id: newId('l') }, ...lyrics.slice(item + 1)]) }, { label: 'Delete', icon: 'trash', danger: true, line: true, onPress: () => put(lyrics.filter((l) => l.id !== menu)) },
      ] : null} />
    </View>
  );
}
/** The ones that are used most stand first. */
const ADD_ORDER = ['Verse', 'Chorus', 'Hook', 'Pre-chorus', 'Bridge', 'Intro', 'Outro'];
function LyricBox({ item, write, typing: open, onPlace, onLine, onFocus, onLabel, onMenu, onText }: { item: LyricSection; /** Counts up each time the cursor should go there. */ write: number; typing: boolean; onLabel: () => void; onPlace: (y: number) => void; onLine: (n: number) => void; onFocus: () => void; onMenu: () => void; onText: (t: string, undo: boolean) => void }) {
  const [text, setText] = useState(item.text), timer = useRef<ReturnType<typeof setTimeout> | null>(null), waiting = useRef<string | null>(null), save = useRef(onText), typing = useRef(false), input = useRef<TextInputInstance>(null), line = useRef(0), look = shade(item.kind);
  save.current = onText;
  // A new section is ready to be written on at once. An open keyboard moves over to it without closing.
  useEffect(() => { if (!write) return; if (open) input.current?.focus(); const t = setTimeout(() => { if (!input.current?.isFocused()) input.current?.focus(); }, 60); return () => clearTimeout(t); }, [write]);
  useEffect(() => { if (waiting.current === null) setText(item.text); }, [item.text]);
  const flush = () => { if (timer.current) clearTimeout(timer.current); timer.current = null; const t = waiting.current; waiting.current = null; if (t !== null) { save.current(t, !typing.current); typing.current = true; } };
  useEffect(() => flush, []);
  return (
    <View style={{ marginBottom: 24 }} onLayout={(e) => onPlace(e.nativeEvent.layout.y)}>
      {item.kind ? <View style={s.lyricTop}><MenuButton label={`${item.name}. Change the label`} onPress={onLabel} style={[s.kindTag, { backgroundColor: look.bg }]}><Txt style={{ fontSize: 13, fontWeight: '700', color: look.ink }}>{item.name}</Txt><Icon name="chev" size={12} color={look.ink} /></MenuButton><View style={u.grow} /><Txt style={{ fontSize: 12, color: C.soft }}>Syllables</Txt><Dots label={`Options for ${item.name}`} onPress={onMenu} /></View> : null}
      <View style={{ flexDirection: 'row' }}>{item.kind ? <View style={{ width: 3, borderRadius: 2, marginRight: 12, marginVertical: 5, backgroundColor: look.bg, opacity: 0.55 }} /> : null}
        {/* Saved half a second after the last letter, and at once when the app is left. */}
        <TextInput ref={input} value={text} multiline scrollEnabled={false} onFocus={() => { typing.current = false; onFocus(); setTimeout(() => onLine(line.current), 350); }} onSelectionChange={(e) => { const n = text.slice(0, e.nativeEvent.selection.end).split('\n').length - 1; if (n !== line.current) { line.current = n; onLine(n); } }} onBlur={flush} onChangeText={(t) => { setText(t); waiting.current = t; if (timer.current) clearTimeout(timer.current); timer.current = setTimeout(flush, 500); }} placeholder="Type your lines here" placeholderTextColor={C.faint} selectionColor={C.brand} accessibilityLabel={item.name ? `Words of ${item.name}` : 'Your words'} style={s.lyric} />
        <View>{text.split('\n').map((l, i) => <Txt key={i} style={s.count}>{l.trim() ? syllables(l) : ''}</Txt>)}</View>
        {!item.kind && <View style={{ marginRight: -14, marginTop: -6 }}><Dots label="Options for these lines" onPress={onMenu} /></View>}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  bar: { height: 60, marginHorizontal: 8, marginBottom: 4, paddingHorizontal: 6, paddingBottom: 0, borderRadius: 30 }, pillsBox: { borderRadius: 22 }, earsBox: { borderRadius: 22 }, tight: { width: 36 }, smaller: { width: 35, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' }, flat: { height: 46, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center', gap: 8 }, small: { width: 44, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' }, transportFlat: { height: 46, paddingHorizontal: 0, paddingBottom: 0, gap: 0 }, side: { width: 54, paddingVertical: 4, alignItems: 'center', justifyContent: 'space-between' },
  head: { height: 56, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, tabs: { flexDirection: 'row', padding: 2, borderRadius: 21, backgroundColor: C.glass }, tab: { width: 52, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  writing: { height: 34, marginHorizontal: 12, marginBottom: 4, borderRadius: 17, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 9, backgroundColor: '#2A1212' }, fix: { height: 48, borderRadius: 24, marginHorizontal: 8, marginBottom: 4, paddingLeft: 4, paddingRight: 12, flexDirection: 'row', alignItems: 'center' },
  punch: { flexShrink: 1, height: 36, borderRadius: 18, paddingHorizontal: 12, justifyContent: 'center', backgroundColor: '#3A1616' }, ears: { height: 42, minWidth: 48, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center', gap: 5 }, voice: { paddingHorizontal: 12, paddingTop: 4, paddingBottom: 6, flexDirection: 'row' }, pills: { flexDirection: 'row', padding: 2, borderRadius: 22, backgroundColor: C.glass }, pill: { width: 58, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' }, pillDot: { position: 'absolute', right: 10, top: 7, width: 7, height: 7, borderRadius: 4, backgroundColor: C.brand },
  transport: { height: 56, paddingHorizontal: 8, paddingBottom: 4, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, rec: { width: 46, height: 46, borderRadius: 23, backgroundColor: C.brand, alignItems: 'center', justifyContent: 'center' },
  adding: { height: 52, borderTopWidth: 1, borderColor: C.line }, sections: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14 }, section: { height: 34, borderRadius: 17, paddingLeft: 10, paddingRight: 13, flexDirection: 'row', alignItems: 'center', gap: 5 },
  lyricTop: { flexDirection: 'row', alignItems: 'center', gap: 8, marginRight: -12 }, kindTag: { borderRadius: 13, height: 26, paddingLeft: 11, paddingRight: 8, flexDirection: 'row', alignItems: 'center', gap: 4 },
  lyric: { flex: 1, color: C.white, fontSize: 18, lineHeight: 30, padding: 0, textAlignVertical: 'top', includeFontPadding: false }, count: { fontSize: 13, lineHeight: 30, fontWeight: '600', color: C.soft, width: 26, textAlign: 'right' },
});
