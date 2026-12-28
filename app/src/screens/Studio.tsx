// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Alert, BackHandler, PanResponder, ScrollView, StyleSheet, TextInput, useWindowDimensions, View, type StyleProp, type ViewStyle } from 'react-native';

import { copyTrack, moveTrack, removeTrack, setBeatsPerBar, setTempo, setTrack } from '../edit';
import { newId, type LyricSection, type Track } from '../format';
import { PROMPTS, SECTIONS, SONG_SHAPES, syllables } from '../guide';
import { useNav } from '../nav';
import { studio, useStudio, type Tab } from '../studio';
import { Icon, type IconName } from '../ui/icons';
import { AskName, Bare, Button, Card, Dots, Heading, Line, Menu, PanKnob, Round, Row, Slider, Tap, Toggle, Txt, u } from '../ui/parts';
import { C } from '../ui/theme';
import { closeMixer, SlideMixer, SlidePanel } from '../ui/slide';
import { EffectsPanel, PitchPanel, TakesPanel, useMicMenu, VoicePanel } from './Panels';
import { Ruler, Tracks } from './Timeline';

// The studio: three tabs on top, the song in the middle, the controls below.

export function StudioScreen() {
  const v = useStudio(), nav = useNav(), st = studio(), leaving = useRef(false), wide = useRef(0); wide.current = useWindowDimensions().width;
  const leave = async () => {
    if (leaving.current) return;
    leaving.current = true;
    await st.leave();
    const p = st.view.project;
    nav.start({ name: 'songs' }, { name: 'song', id: p.id });
  };
  useEffect(() => { st.arrive(); }, [st]);
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      const now = st.view;
      if (now.mode === 'recording') void st.stop(); else if (now.panel) st.set({ panel: '' }); else if (now.mixer) closeMixer(wide.current); else if (now.regionId) st.set({ regionId: '' }); else if (now.tab !== 'tracks') st.set({ tab: 'tracks' }); else void leave();
      return true;
    });
    return () => sub.remove();
  });
  const recording = v.mode === 'recording', tab = (name: Tab, label: string, icon: IconName) => <Tap label={label} on={v.tab === name} disabled={recording} onPress={() => st.set({ tab: name, regionId: '' })} style={[s.tab, v.tab === name && { backgroundColor: C.white }]}><Icon name={icon} color={v.tab === name ? C.black : C.white} /></Tap>;
  return (
    <View style={u.grow}>
      <View style={s.head}>
        <Round icon="back" label="Leave the studio" onPress={leave} />
        <View style={s.tabs}>{tab('tracks', 'Tracks', 'tracks')}{tab('lyrics', 'Lyrics', 'pen')}{tab('settings', 'Settings', 'gear')}</View>
        <Round icon="share" label="Export" disabled={recording} onPress={async () => { await st.stop(); nav.go({ name: 'export' }); }} />
      </View>
      {v.tab !== 'settings' && <Ruler />}
      <View style={[u.grow, { overflow: 'hidden' }]}>
        {v.tab === 'lyrics' ? <Lyrics /> : v.tab === 'settings' ? <SongSettings />
          : v.panel ? <SlidePanel under={<Tracks />}>{v.panel === 'voice' ? <VoicePanel /> : v.panel === 'effects' ? <EffectsPanel /> : v.panel === 'pitch' ? <PitchPanel /> : <TakesPanel />}</SlidePanel>
          : <><Tracks />{v.mixer && <SlideMixer><Mixer /></SlideMixer>}</>}
      </View>
      {v.tab === 'tracks' && <View style={s.voice}><View style={s.pills}>
        {([['voice', 'Voice', 'mic'], ['effects', 'Effects', null], ['pitch', 'Pitch', null]] as const).map(([name, label, icon]) => <Tap key={name} label={label} on={v.panel === name} disabled={recording} onPress={() => st.set({ panel: v.panel === name ? '' : name, mixer: false })} style={[s.pill, v.panel === name && { backgroundColor: C.white }]}>{icon && <Icon name={icon} size={17} color={v.panel === name ? C.black : C.white} />}<Txt style={[s.pillText, v.panel === name && { color: C.black }]}>{label}</Txt></Tap>)}
      </View></View>}
      <Transport />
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
      {recording ? <Tap label="Stop recording" onPress={() => st.stop()} style={[s.rec, { backgroundColor: C.brandDark }]}><Icon name="stop" size={22} color={C.brand} /></Tap> : <Tap label="Record" onPress={() => st.record()} style={s.rec} />}
      <Bare icon={playing ? 'stop' : 'play'} size={23} label={playing ? 'Stop' : 'Play'} disabled={recording} onPress={() => st.toggle()} />
      <Bare icon="redo" label="Redo" disabled={!v.canRedo || recording} onPress={st.redo} />
      <Bare icon="metro" label={v.click ? 'Metronome is on' : 'Metronome is off'} color={v.click ? C.brand : C.white} onPress={st.toggleClick} />
    </View>
  );
}

// ---- Mixer ----

const STRIP = 67;
const dbText = (n: number) => (n <= -59.5 ? 'Off' : `${n > 0 ? '+' : ''}${n.toFixed(1)}`);
// The slider gives most of its way to the loudness people really use.
const toSlider = (db: number) => (db <= -60 ? 0 : db < -20 ? ((db + 60) / 40) * 0.3 : 0.3 + ((db + 20) / 32) * 0.7), fromSlider = (x: number) => Math.round((x <= 0 ? -60 : x < 0.3 ? -60 + (x / 0.3) * 40 : -20 + ((x - 0.3) / 0.7) * 32) * 10) / 10;

function Mixer() {
  const v = useStudio(), st = studio(), nav = useNav(), { width } = useWindowDimensions(), [menu, setMenu] = useState(''), [rename, setRename] = useState<Track | null>(null), [drag, setDrag] = useState<{ from: number; dy: number } | null>(null), [scroll, setScroll] = useState(0);
  const tracks = v.project.tracks, item = tracks.find((t) => t.id === menu), to = drag ? Math.max(0, Math.min(tracks.length - 1, drag.from + Math.round(drag.dy / STRIP))) : -1;
  return (
    <View style={s.mixer}>
      <View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, right: 0, backgroundColor: C.black }} />
      <ScrollView scrollEnabled={!drag} onScroll={(e) => setScroll(e.nativeEvent.contentOffset.y)} scrollEventThrottle={64} contentContainerStyle={{ paddingBottom: 12 }}>
        <View style={{ height: tracks.length * STRIP }}>
          {tracks.map((t, i) => {
            const mine = drag?.from === i, on = t.id === v.trackId, ink = on ? C.ink : C.white, chip = on ? 'rgba(4,16,2,0.14)' : 'rgba(255,255,255,0.13)';
            const shift = !drag || mine ? 0 : i > drag.from && i <= to ? -STRIP : i < drag.from && i >= to ? STRIP : 0;
            const button = (label: string, words: string, lit: boolean, tap: () => void) => <Tap label={words} on={lit} onPress={tap} style={[s.ms, { backgroundColor: lit ? ink : chip }]}><Txt style={{ fontSize: 12, fontWeight: '700', color: lit ? (on ? C.brand : C.black) : ink }}>{label}</Txt></Tap>;
            return (
              <Strip key={t.id} index={i} count={tracks.length} onDrag={setDrag} style={[s.strip, { width: width - 68, top: i * STRIP + 1 + shift + (mine ? drag.dy : 0), backgroundColor: on ? C.brand : '#1B1E1B' }, mine && s.stripUp]}>
                <View style={s.stripTop}><Txt style={{ fontSize: 12, width: 13, color: ink, opacity: 0.75 }}>{i + 1}</Txt><Txt lines={1} style={[u.grow, { fontSize: 13, fontWeight: '600', color: ink }]}>{t.name}</Txt>
                  <Tap label={`Effects of ${t.name}`} onPress={() => st.set({ trackId: t.id, panel: 'effects', mixer: false })} style={[s.fx, { backgroundColor: chip }]}><Txt style={{ fontSize: 11, fontWeight: '700', color: ink }}>{t.effects.some((e) => e.enabled) ? 'FX on' : '+ FX'}</Txt></Tap>
                  {button('M', `Mute ${t.name}`, t.mute, () => st.mix(t.id, { mute: !t.mute }))}{button('S', `Only hear ${t.name}`, t.solo, () => st.mix(t.id, { solo: !t.solo }))}
                  <View style={{ marginHorizontal: -9 }}><Dots label={`Options for ${t.name}`} color={ink} onPress={() => setMenu(t.id)} /></View></View>
                <View style={s.stripLow}><Fader track={t} ink={ink} /><PanKnob label={`${t.name}, left and right`} value={t.pan} color={ink} onChange={(x) => st.livePan(t.id, x)} onDone={(pan) => st.mix(t.id, { pan })} /></View>
              </Strip>
            );
          })}
        </View>
        <View style={[u.card, s.master, { width: width - 68 }]}><Txt style={{ fontSize: 13, fontWeight: '700' }}>Whole song</Txt><Master /></View>
      </ScrollView>
      <View pointerEvents="none" style={{ position: 'absolute', right: 0, top: -scroll, width: 56 }}>{tracks.map((t) => <View key={t.id} style={{ height: STRIP, alignItems: 'center', justifyContent: 'center' }}><Icon name={t.role === 'voice' ? 'mic' : 'note'} color={t.id === v.trackId ? C.brand : C.white} /></View>)}</View>
      <View style={{ position: 'absolute', right: 6, bottom: 12 }}><Round icon="plus" label="Add track" size={46} onPress={() => nav.go({ name: 'newTrack' })} /></View>
      <Menu title={item?.name} onClose={() => setMenu('')} items={item ? [
        { label: 'Effects', icon: 'tune', onPress: () => st.set({ trackId: item.id, panel: 'effects', mixer: false }) }, { label: 'Rename', icon: 'pen', onPress: () => setRename(item) }, { label: 'Copy track', icon: 'dup', onPress: () => st.edit(copyTrack(v.project, item.id), 'Copied a track') },
        { label: item.role === 'voice' ? 'Count it as part of the beat' : 'Count it as a voice', icon: item.role === 'voice' ? 'note' : 'mic', note: 'Decides what is in the instrumental and the acapella', onPress: () => st.edit(setTrack(v.project, item.id, { role: item.role === 'voice' ? 'beat' : 'voice' }), 'Changed a track', { sound: false }) },
        { label: 'Delete track', icon: 'trash', danger: true, note: 'Undo brings it back', onPress: () => st.edit(removeTrack(v.project, item.id), 'Deleted a track') },
      ] : null} />
      <AskName title="Rename track" action="Save" value={rename?.name ?? null} onClose={() => setRename(null)} onDone={(name) => st.edit(setTrack(v.project, rename!.id, { name }), 'Renamed a track', { sound: false })} />
    </View>
  );
}
/** One strip. Press and hold it anywhere outside its controls to lift it, then move it up or down. */
function Strip({ index, count, onDrag, style, children }: { index: number; count: number; onDrag: (d: { from: number; dy: number } | null) => void; style: StyleProp<ViewStyle>; children: ReactNode }) {
  const now = useRef({ index, count, onDrag }); now.current = { index, count, onDrag };
  const hands = useMemo(() => {
    let timer: ReturnType<typeof setTimeout> | null = null, from = 0, lifted = false;
    const cancel = () => { if (timer) clearTimeout(timer); timer = null; };
    const done = () => { cancel(); lifted = false; now.current.onDrag(null); };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true, onShouldBlockNativeResponder: () => false, onPanResponderTerminationRequest: () => !lifted,
      onPanResponderGrant: () => { lifted = false; from = now.current.index; timer = setTimeout(() => { lifted = true; now.current.onDrag({ from, dy: 0 }); }, 320); },
      onPanResponderMove: (_, g) => { if (lifted) now.current.onDrag({ from, dy: g.dy }); else if (Math.abs(g.dx) + Math.abs(g.dy) > 8) cancel(); },
      onPanResponderRelease: (_, g) => {
        const st = studio(), at = Math.max(0, Math.min(now.current.count - 1, from + Math.round(g.dy / STRIP)));
        if (lifted && at !== from) st.edit(moveTrack(st.view.project, from, at), 'Moved a track');
        else if (!lifted && Math.abs(g.dx) + Math.abs(g.dy) < 12) st.set({ trackId: st.view.project.tracks[from].id });
        done();
      },
      onPanResponderTerminate: done,
    }).panHandlers;
  }, []);
  return <View {...hands} style={style}>{children}</View>;
}
function Fader({ track, ink }: { track: Track; ink: string }) {
  const [live, setLive] = useState<number | null>(null), st = studio(), db = live ?? track.gainDb;
  return <><Slider label={`${track.name} volume`} value={toSlider(track.gainDb)} text={`${dbText(db)} dB`} color={ink} track={ink === C.ink ? 'rgba(4,16,2,0.25)' : undefined} onChange={(x) => { const n = fromSlider(x); setLive(n); st.liveGain(track.id, n); }} onDone={(x) => { setLive(null); st.mix(track.id, { gainDb: fromSlider(x) }); }} />
    <Txt style={{ width: 38, fontSize: 12, textAlign: 'right', color: ink, fontVariant: ['tabular-nums'] }}>{dbText(db)}</Txt></>;
}
function Master() {
  const v = useStudio(), [live, setLive] = useState<number | null>(null), db = live ?? v.project.master.gainDb, st = studio();
  return <><Slider label="Whole song volume" value={toSlider(v.project.master.gainDb)} text={`${dbText(db)} dB`} color={C.brand} onChange={(x) => { const n = fromSlider(x); setLive(n); st.liveMaster(n); }} onDone={(x) => { setLive(null); st.master(fromSlider(x)); }} /><Txt style={{ fontSize: 13, width: 56, textAlign: 'right' }}>{dbText(db)} dB</Txt></>;
}

// ---- Lyrics ----

function Lyrics() {
  const v = useStudio(), st = studio(), [adding, setAdding] = useState(false), [guide, setGuide] = useState(false), [page, setPage] = useState(0), [kind, setKind] = useState('Verse'), [first, setFirst] = useState(() => Math.floor(Math.random() * PROMPTS.length)), [menu, setMenu] = useState('');
  const lyrics = v.project.lyrics, put = (next: LyricSection[], undo = true) => st.edit({ ...st.view.project, lyrics: next }, 'Wrote lyrics', { sound: false, undo });
  const add = (k: string) => { const n = lyrics.filter((l) => l.kind === k).length + 1, many = ['Verse', 'Bridge'].includes(k); put([...lyrics, { id: newId('l'), kind: k, name: many ? `${k} ${n}` : k, text: '' }]); setKind(k); };
  const help = SECTIONS.find((x) => x.kind === kind)!, item = lyrics.findIndex((l) => l.id === menu);
  return (
    <View style={u.grow}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 20, paddingBottom: 90 }}>
        {!lyrics.length && <View style={{ marginBottom: 18, gap: 8 }}><Txt style={{ fontSize: 22, fontWeight: '700' }}>Write your song</Txt><Txt style={{ color: C.soft, lineHeight: 21 }}>Add a verse or a chorus and start typing. Your words show on the screen while you record, and are saved as you type.</Txt></View>}
        {lyrics.map((l) => <LyricBox key={l.id} item={l} on={kind === l.kind} onFocus={() => setKind(l.kind)} onMenu={() => setMenu(l.id)} onText={(text, undo) => put(st.view.project.lyrics.map((x) => (x.id === l.id ? { ...x, text } : x)), undo)} />)}
        <Button label="Add section" icon="plus" style={{ alignSelf: 'flex-start' }} onPress={() => setAdding(true)} />
      </ScrollView>
      {guide && <View style={s.guide}>
        <View style={s.guideTabs}>{['Structure', 'Ideas', 'Song shapes'].map((t, i) => <Tap key={t} label={t} on={page === i} onPress={() => setPage(i)} style={s.guideTab}><Txt style={{ fontWeight: '600', color: page === i ? C.brand : C.white }}>{t}</Txt></Tap>)}</View>
        <ScrollView nestedScrollEnabled style={{ maxHeight: 190 }} contentContainerStyle={{ padding: 16, paddingTop: 4 }}>
          {page === 0 && <><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, marginBottom: 12 }}>{SECTIONS.map((x) => <Tap key={x.kind} label={x.kind} on={x.kind === kind} onPress={() => setKind(x.kind)} style={[s.kind, x.kind === kind && { backgroundColor: C.white }]}><Txt style={{ fontSize: 13, fontWeight: '600', color: x.kind === kind ? C.black : C.white }}>{x.kind}</Txt></Tap>)}</ScrollView><Txt style={s.job}>{help.job}</Txt>{help.tips.map((t) => <Txt key={t} style={s.tip}>{t}</Txt>)}</>}
          {page === 1 && <><Txt style={s.job}>Stuck? Try one of these</Txt>{[0, 1, 2].map((i) => <Txt key={i} style={s.tip}>{PROMPTS[(first + i) % PROMPTS.length]}</Txt>)}<Button label="Three more" style={{ marginTop: 12 }} onPress={() => setFirst(first + 3)} /></>}
          {page === 2 && <><Txt style={s.job}>Shapes that work</Txt>{SONG_SHAPES.map((t) => <Txt key={t} style={s.tip}>{t}</Txt>)}<Txt style={[s.tip, { color: C.soft }]}>The number beside a line is about how many syllables it has. Lines that match are easier to sing.</Txt></>}
        </ScrollView>
      </View>}
      <Button label={guide ? 'Close guide' : 'Writing guide'} style={s.guideButton} onPress={() => setGuide(!guide)} />
      <Menu title="Add section" onClose={() => setAdding(false)} items={adding ? SECTIONS.map((x) => ({ label: x.kind, note: x.job, onPress: () => add(x.kind) })) : null} />
      <Menu title={lyrics[item]?.name} onClose={() => setMenu('')} items={item >= 0 ? [
        ...(item > 0 ? [{ label: 'Move up', onPress: () => { const n = [...lyrics]; n.splice(item - 1, 0, ...n.splice(item, 1)); put(n); } }] : []), ...(item < lyrics.length - 1 ? [{ label: 'Move down', onPress: () => { const n = [...lyrics]; n.splice(item + 1, 0, ...n.splice(item, 1)); put(n); } }] : []),
        { label: 'Copy', icon: 'dup', onPress: () => put([...lyrics.slice(0, item + 1), { ...lyrics[item], id: newId('l') }, ...lyrics.slice(item + 1)]) }, { label: 'Delete', icon: 'trash', danger: true, note: 'Undo brings it back', onPress: () => put(lyrics.filter((l) => l.id !== menu)) },
      ] : null} />
    </View>
  );
}
function LyricBox({ item, on, onFocus, onMenu, onText }: { item: LyricSection; on: boolean; onFocus: () => void; onMenu: () => void; onText: (t: string, undo: boolean) => void }) {
  const [text, setText] = useState(item.text), timer = useRef<ReturnType<typeof setTimeout> | null>(null), waiting = useRef<string | null>(null), save = useRef(onText), typing = useRef(false);
  save.current = onText;
  useEffect(() => { if (waiting.current === null) setText(item.text); }, [item.text]);
  const flush = () => { if (timer.current) clearTimeout(timer.current); timer.current = null; const t = waiting.current; waiting.current = null; if (t !== null) { save.current(t, !typing.current); typing.current = true; } };
  useEffect(() => flush, []);
  return (
    <View style={{ marginBottom: 24 }}>
      <View style={s.lyricTop}><View style={[s.kindTag, on && { backgroundColor: C.white }]}><Txt style={{ fontSize: 13, fontWeight: '700', color: on ? C.black : C.white }}>{item.name}</Txt></View><View style={u.grow} /><Txt style={{ fontSize: 12, color: C.soft }}>Syllables</Txt><Dots label={`Options for ${item.name}`} onPress={onMenu} /></View>
      <View style={{ flexDirection: 'row' }}>
        {/* Saved half a second after the last letter, and at once when the app is left. */}
        <TextInput value={text} multiline scrollEnabled={false} onFocus={() => { typing.current = false; onFocus(); }} onBlur={flush} onChangeText={(t) => { setText(t); waiting.current = t; if (timer.current) clearTimeout(timer.current); timer.current = setTimeout(flush, 500); }} placeholder="Type your lines here" placeholderTextColor={C.faint} selectionColor={C.brand} accessibilityLabel={`Words of ${item.name}`} style={s.lyric} />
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
        <Row title="Time signature" value={`${meter.numerator}/${meter.denominator}`} onPress={() => setSign(true)} /></Card>
      <View style={{ paddingLeft: 6, marginTop: 24 }}><Heading>Studio</Heading></View>
      <Card><Row title="Metronome" right={<Toggle label="Metronome" value={v.click} onChange={st.toggleClick} />} /><Line />
        <View style={[u.row, { gap: 16 }]}><Txt style={u.rowTitle}>Metronome volume</Txt><Slider label="Metronome volume" value={v.settings.clickVolume ?? 0.5} onDone={(clickVolume) => st.changeSettings({ clickVolume })} /></View><Line />
        <Row title="Count in" note="Ticks before recording starts" value={countIn ? `${countIn} ${countIn === 1 ? 'bar' : 'bars'}` : 'Off'} onPress={() => setBars(true)} /><Line /><Row title="Snap to beat" note="Clips jump from beat to beat" right={<Toggle label="Snap to beat" value={v.snap} onChange={(snap) => st.set({ snap })} />} /><Line />
        <Row title="Microphone" note={mic.missing ? 'Not plugged in. Another one is used' : undefined} value={mic.name} onPress={mic.show} /><Line />
        <Row title="Delay fix" note={v.settings.speakerDelayMs === undefined ? 'Lines your voice up with the beat' : 'Measured. Tap to measure again'} value={v.settings.speakerDelayMs === undefined ? undefined : `${v.settings.speakerDelayMs.toFixed(0)} ms`} onPress={() => askDelay()} /></Card>
      {mic.menu}<AskName title="Tempo in BPM" action="Set" numeric value={typing} onClose={() => setTyping(null)} onDone={(t) => { const n = Number(t.replace(',', '.')); if (n >= 40 && n <= 240) tempo(n); else st.say('The tempo can be from 40 to 240.'); }} />
      <Menu title="Time signature" onClose={() => setSign(false)} items={sign ? [[4, 4], [3, 4], [2, 4], [6, 8]].map(([a, b]) => ({ label: `${a}/${b}`, onPress: () => st.edit(setBeatsPerBar(p, a, b), 'Changed the time signature') })) : null} />
      <Menu title="Count in" onClose={() => setBars(false)} items={bars ? [0, 1, 2].map((n) => ({ label: n ? `${n} ${n === 1 ? 'bar' : 'bars'}` : 'Off', onPress: () => st.changeSettings({ countInBars: n }) })) : null} />
    </ScrollView>
  );
}
export const askDelay = () => Alert.alert('Delay fix', 'Your phone will play a few short sounds and listen for them. Unplug earphones, turn the volume up and find a quiet place.', [{ text: 'Cancel' }, { text: 'Start', onPress: () => { void studio().measureDelay(); } }]);

const s = StyleSheet.create({
  head: { height: 56, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, tabs: { flexDirection: 'row', padding: 2, borderRadius: 21, backgroundColor: C.glass, borderWidth: 1, borderColor: C.glassLine }, tab: { width: 52, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  voice: { paddingHorizontal: 12, paddingTop: 4, paddingBottom: 6, flexDirection: 'row' }, pills: { flexDirection: 'row', padding: 2, borderRadius: 22, backgroundColor: C.glass, borderWidth: 1, borderColor: C.glassLine }, pill: { height: 38, borderRadius: 19, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 6 }, pillText: { fontSize: 14, fontWeight: '600' },
  transport: { height: 56, paddingHorizontal: 8, paddingBottom: 4, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, rec: { width: 46, height: 46, borderRadius: 23, backgroundColor: C.brand, alignItems: 'center', justifyContent: 'center' },
  mixer: { ...StyleSheet.absoluteFill, overflow: 'hidden' }, strip: { position: 'absolute', left: 8, height: STRIP - 3, borderRadius: 12, paddingLeft: 12, paddingRight: 6 }, stripUp: { zIndex: 5, elevation: 8, opacity: 0.95, borderWidth: 1, borderColor: C.white }, stripTop: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 33 }, stripLow: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 29, paddingLeft: 14, paddingRight: 6 },
  ms: { width: 32, height: 26, borderRadius: 9, alignItems: 'center', justifyContent: 'center' }, fx: { borderRadius: 9, paddingHorizontal: 9, height: 26, justifyContent: 'center' }, master: { marginLeft: 8, marginTop: 6, height: 54, borderRadius: 12, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 12 },
  guide: { position: 'absolute', left: 12, right: 12, bottom: 62, borderRadius: 26, backgroundColor: 'rgba(30,32,30,0.97)', borderWidth: 1, borderColor: C.glassLine }, guideTabs: { flexDirection: 'row', paddingHorizontal: 8 }, guideTab: { flex: 1, height: 46, alignItems: 'center', justifyContent: 'center' }, guideButton: { position: 'absolute', left: 14, bottom: 8, minHeight: 44 },
  kind: { height: 32, borderRadius: 16, paddingHorizontal: 12, justifyContent: 'center', backgroundColor: C.chip }, job: { fontSize: 17, fontWeight: '700', lineHeight: 23, marginBottom: 4 }, tip: { lineHeight: 21, marginTop: 8 }, lyricTop: { flexDirection: 'row', alignItems: 'center', gap: 8, marginRight: -12 }, kindTag: { borderRadius: 8, paddingHorizontal: 10, paddingVertical: 4, backgroundColor: 'rgba(255,255,255,0.15)' },
  lyric: { flex: 1, color: C.white, fontSize: 18, lineHeight: 30, padding: 0, textAlignVertical: 'top', includeFontPadding: false }, count: { fontSize: 13, lineHeight: 30, fontWeight: '600', color: C.soft, width: 26, textAlign: 'right' },
  tempo: { flexDirection: 'row', alignItems: 'center', height: 62, borderRadius: 16, backgroundColor: C.black, marginTop: 10 }, tempoButton: { width: 76, height: 62, alignItems: 'center', justifyContent: 'center' }, bpm: { textAlign: 'center', fontSize: 32, fontWeight: '800' }, tempoRow: { flexDirection: 'row', gap: 8, marginTop: 8 }, tapBeat: { height: 46, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.1)', alignItems: 'center', justifyContent: 'center' },
});
