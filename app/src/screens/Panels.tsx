// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState, ScrollView, StyleSheet, View, type ScrollViewInstance } from 'react-native';

import { deleteTake, keepChosen, pickTake, regions, setTrack, takeAt } from '../edit';
import { engine, type Input, type InputKind } from '../engine';
import { beatsPerBar, type LyricSection } from '../format';
import { secondsOf } from '../guide';
import { studio, useStudio } from '../studio';
import { HelpMark } from '../ui/HelpMark';
import { STANDING } from './Mixer';
import { Icon, type IconName } from '../ui/icons';
import { TrackIcon } from '../ui/TrackIcon';
import { Bare, Button, Menu, MenuButton, Tap, Txt, u } from '../ui/parts';
import { placeName } from '../trail';
import { KeptScroll, useKept } from '../ui/keep';
import { useClosePanel } from '../ui/slide';
import { C, colorOfTrack, shade, tint } from '../ui/theme';
import { ClipWave } from '../ui/wave';
import { BigLane, LaneTools } from './Timeline';
import { useScreen } from '../ui/screen';

// The panels that open over the tracks: Voice and Takes. Effects and Pitch have files of their own.

export function PanelTop({ title, right, icon, color = C.brand }: { color?: string; title: string; right?: ReactNode; icon?: IconName }) {
  const close = useClosePanel(), v = useStudio(), index = v.project.tracks.findIndex((t) => t.id === v.trackId), track = v.project.tracks[index];
  return <View><View style={s.grab} /><View style={s.top}>{icon || !track ? <Icon name={icon ?? 'mic'} size={21} color={color} /> : <TrackIcon track={track} index={index} on playing={v.mode !== 'stopped'} size={21} />}<Txt style={[u.grow, { fontWeight: '600' }]} lines={1}>{title}</Txt>{right}<Tap label="Close panel" onPress={close} style={u.bare}><Icon name="x" /></Tap></View></View>;
}

// ---- Voice ----

/** The big waveform gives way on short screens, so the words above it stay readable. */
const useLane = () => { const { height, wide } = useScreen(); return wide ? Math.max(92, Math.min(120, height - 268)) : Math.round(Math.max(110, Math.min(210, (height - 560) * 0.9))); };
function MicLevel() {
  const [n, setN] = useState(0), color = colorOfTrack(studio().track());
  useEffect(() => studio().onTick((c) => setN((old) => Math.max(c.input > 0 ? Math.max(0, Math.min(22, Math.round(((20 * Math.log10(c.input) + 54) / 54) * 22))) : 0, old - 2))), []);
  const word = n >= 22 ? 'Too loud, move back' : n >= 11 ? 'Good' : n >= 3 ? 'Quiet' : 'Nothing heard';
  return (
    <View style={s.pad}><View style={s.between}><Txt style={{ fontSize: 14 }}>Microphone level</Txt><Txt style={{ fontSize: 14, fontWeight: '600', color: n >= 22 ? '#FF5A5A' : n >= 11 ? color : C.soft }}>{word}</Txt></View>
      <View style={s.level} accessibilityLabel={`Microphone level: ${word}`}>{Array.from({ length: 22 }, (_, i) => <View key={i} style={[s.levelBit, i < n && { backgroundColor: i >= 20 ? '#FF5A5A' : color }]} />)}</View></View>
  );
}
export const INPUT_NAMES: Record<InputKind, string> = { phone: 'Phone microphone', earphones: 'Earphone microphone', usb: 'USB microphone' };
/** What can be recorded from, checked again now and then, because earphones come and go. */
export function useInputs(): Input[] {
  const [list, setList] = useState<Input[]>(() => engine.inputs());
  useEffect(() => { const t = setInterval(() => { if (studio().view.mode !== 'recording') setList((old) => { const now = engine.inputs(); return JSON.stringify(now) === JSON.stringify(old) ? old : now; }); }, 1500); return () => clearInterval(t); }, []);
  return list;
}
export function useMicMenu() {
  const v = useStudio(), inputs = useInputs(), [open, setOpen] = useState(false), track = v.project.tracks.find((t) => t.id === v.trackId), chosen = (track?.input as InputKind | undefined) ?? v.settings.input ?? 'phone', has = (k: InputKind) => inputs.some((x) => x.kind === k);
  // A track that has a microphone of its own keeps that apart from the setting for all.
  const pick = (input: InputKind) => () => { if (track?.input) studio().edit(setTrack(studio().view.project, track.id, { input }), 'Changed a track', { sound: false }); else void studio().changeSettings({ input }); };
  return {
    name: INPUT_NAMES[chosen], missing: !has(chosen), show: () => setOpen(true),
    menu: <Menu pop color={track ? colorOfTrack(track) : undefined} title="Record from" onClose={() => setOpen(false)} items={open ? [
      { label: INPUT_NAMES.phone, note: 'Often the best sound. Keep your earphones in for the beat', icon: 'mic', on: chosen === 'phone', onPress: pick('phone') },
      { label: INPUT_NAMES.earphones, note: has('earphones') ? 'Plugged in' : 'Plug in wired earphones with a microphone', icon: 'phones', disabled: !has('earphones'), on: chosen === 'earphones', onPress: pick('earphones') },
      ...(has('usb') || chosen === 'usb' ? [{ label: inputs.find((x) => x.kind === 'usb')?.name || INPUT_NAMES.usb, note: has('usb') ? 'USB, plugged in' : 'Not plugged in', icon: 'mixer' as const, disabled: !has('usb'), on: chosen === 'usb', onPress: pick('usb') }] : []),
    ] : null} />,
  };
}
function MicChoice() {
  const mic = useMicMenu(), short = { [INPUT_NAMES.phone]: 'Phone', [INPUT_NAMES.earphones]: 'Earphones', [INPUT_NAMES.usb]: 'USB' }[mic.name];
  return <><MenuButton label={`Microphone: ${mic.name}`} onPress={mic.show} style={s.mic}><Icon name={mic.name === INPUT_NAMES.earphones ? 'phones' : 'mic'} size={16} /><Txt style={{ fontSize: 14, fontWeight: '600', color: mic.missing ? '#FFC24A' : C.white }}>{short}</Txt></MenuButton>{mic.menu}</>;
}
/** Who sings hears himself. Green while it is on, with how late it is, as the phone itself tells it. */
export function HearButton() {
  const v = useStudio(), st = studio(), [ms, setMs] = useState(-1), on = !!v.settings.hear;
  useEffect(() => { if (!on) { setMs(-1); return; } const look = () => setMs(Math.round(st.hearMs())), t = setInterval(look, 1000); look(); return () => clearInterval(t); }, [on, st]);
  return <Tap label={on ? `You hear yourself${ms > 0 ? `, ${ms} ms late` : ''}` : 'Hear yourself'} on={on} onPress={() => void st.toggleHear()} style={s.hear}><Icon name="phones" size={21} color={on ? C.brand : C.white} /><Txt lines={1} style={{ fontSize: 10, fontWeight: '700', color: on ? C.brand : C.soft }}>{!on ? 'Hear me' : ms > 0 ? `${ms} ms` : 'On'}</Txt></Tap>;
}
const LEADS = [0, 1, 2, 4], bars = (n: number) => (!n ? 'Off' : n === 1 ? '1 bar' : `${n} bars`);
/** Behind the record button: the ways to record. */
export function RecordMenu({ open, onClose }: { open: boolean; onClose: () => void }) {
  const v = useStudio(), st = studio(), { hear, leadBars = 0, countInBars = 1 } = v.settings;
  return <Menu pop title="Ways to record" onClose={onClose} items={open ? [
    { label: 'Punch in and out', note: 'Starts and stops by itself at two places', icon: 'mic', on: !!v.fix?.punch, onPress: () => (v.fix?.punch ? st.closeFix() : void st.punch()) },
    { label: 'Hear yourself', note: 'With earphones on a wire', icon: 'phones', on: !!hear, stay: true, onPress: () => void st.toggleHear() },
    { label: 'Song starts earlier', note: 'You hear it before you come in', icon: 'back', value: bars(leadBars), line: true, stay: true, onPress: () => void st.changeSettings({ leadBars: LEADS[(LEADS.indexOf(leadBars) + 1) % LEADS.length] }) },
    { label: 'Count in', note: 'Clicks before the song', icon: 'metro', value: bars(countInBars), stay: true, onPress: () => void st.changeSettings({ countInBars: (countInBars + 1) % 3 }) },
  ] : null} />;
}
/**
 * The words beside the microphone. With `auto` they flow by themselves, each
 * line for as long as its syllables need at the tempo of the song. A finger on
 * them holds them, and moves them where it likes; from there they go on.
 */
function Words({ list, auto, bpm, perBar, waiting, singing }: { list: LyricSection[]; auto: boolean; bpm: number; perBar: number; waiting: boolean; singing: boolean }) {
  const box = useRef<ScrollViewInstance>(null), [high, setHigh] = useState(200), y = useRef(0), held = useRef(false), end = useRef(0), blocks = useRef(new Map<string, number>()), lines = useRef(new Map<string, { y: number; h: number }>()), act = useRef({ list, bpm, perBar, waiting, high }); act.current = { list, bpm, perBar, waiting, high };
  // The line that is sung stands a little above the middle.
  const lead = Math.round(high * 0.34);
  useEffect(() => { if (singing && auto && y.current >= end.current - 4) { y.current = 0; box.current?.scrollTo({ y: 0, animated: false }); } }, [singing]);
  useEffect(() => {
    if (!auto) return;
    let last = Date.now();
    const timer = setInterval(() => {
      const now = Date.now(), dt = Math.min(200, now - last) / 1000, a = act.current; last = now;
      if (held.current || a.waiting) return;
      // How fast the line goes by that stands at the reading place.
      let speed = 0;
      for (const l of a.list) l.text.trim().split('\n').forEach((text, i) => { const at = lines.current.get(`${l.id}/${i}`), top = (blocks.current.get(l.id) ?? 0) + (at?.y ?? 0); if (at && y.current >= top - 1 - (i ? 0 : 60) && y.current < top + at.h) speed = at.h / secondsOf(text, a.bpm, a.perBar); });
      const next = Math.min(end.current, y.current + (speed || 40) * dt);
      if (next > y.current) { y.current = next; box.current?.scrollTo({ y: next, animated: false }); }
    }, 33);
    return () => clearInterval(timer);
  }, [auto]);
  return (
    <ScrollView ref={box} showsVerticalScrollIndicator={false} nestedScrollEnabled scrollEventThrottle={16} onLayout={(e) => setHigh(e.nativeEvent.layout.height)} onContentSizeChange={(_, h) => { end.current = Math.max(0, h - act.current.high); }}
      onTouchStart={() => { held.current = true; }} onTouchEnd={() => { held.current = false; }} onTouchCancel={() => { held.current = false; }} onScrollBeginDrag={() => { held.current = true; }} onScrollEndDrag={() => { held.current = false; }} onMomentumScrollBegin={() => { held.current = true; }} onMomentumScrollEnd={() => { held.current = false; }}
      onScroll={(e) => { if (held.current || !auto) y.current = e.nativeEvent.contentOffset.y; }}>
      {auto && <View style={{ height: lead }} />}
      {list.map((l) => <View key={l.id} onLayout={(e) => { blocks.current.set(l.id, e.nativeEvent.layout.y - (auto ? lead : 0)); }} style={{ marginBottom: 14 }}>{l.name ? <View style={[s.wordKind, { backgroundColor: shade(l.kind).bg }]}><Txt style={{ fontSize: 12, fontWeight: '700', color: shade(l.kind).ink }}>{l.name}</Txt></View> : null}{l.text.trim().split('\n').map((text, i) => <View key={i} onLayout={(e) => { lines.current.set(`${l.id}/${i}`, { y: e.nativeEvent.layout.y, h: e.nativeEvent.layout.height }); }}><Txt style={s.word}>{text || ' '}</Txt></View>)}</View>)}
      {auto && <View style={{ height: Math.max(0, high - lead - 40) }} />}
    </ScrollView>
  );
}
export function VoicePanel() {
  const st = studio(), hear = useStudio().settings.hear;
  // While nothing plays the microphone is open for the ears alone. Away from the app it is closed.
  useEffect(() => {
    if (!hear) return;
    const look = () => void st.rehearse(AppState.currentState !== 'background');
    look();
    const t = setInterval(look, 1500), sub = AppState.addEventListener('change', look);
    return () => { clearInterval(t); sub.remove(); };
  }, [hear, st]);
  useEffect(() => () => { void studio().rehearse(false); }, []);
  const lane = useLane(), { width, wide: flat } = useScreen(), beside = useStudio().strip ? { marginLeft: STANDING } : null;
  const v = useStudio(), track = v.project.tracks.find((t) => t.id === v.trackId), recording = v.mode === 'recording';
  const last = track && v.lastTake ? regions(v.project, track).find((r) => r.id === v.lastTake) : undefined;
  const own = track ? colorOfTrack(track) : C.brand, words = v.project.lyrics.filter((l) => l.text.trim()), [auto, setAuto] = useKept('studio/voice/auto', false);
  const flow = words.length > 0 && <Tap label="Auto scroll" on={auto} onPress={() => { engine.feel(); setAuto(!auto); }} style={s.flow}><Icon name="flow" size={18} color={auto ? own : C.white} /><Txt lines={1} style={{ fontSize: 9, fontWeight: '700', color: auto ? own : C.soft }}>Auto scroll</Txt></Tap>;
  // The strip of the track stands on the left: the words and the level go beside it, and the song runs behind it.
  const top = <View style={[s.words, beside]}>
        {last && !recording ? <Txt style={s.saved}>{last.takes > 1 ? `Take ${last.takes} saved` : 'Take saved'}</Txt>
          : words.length ? <Words list={words} auto={auto} bpm={v.project.tempoMap[0].bpm} perBar={beatsPerBar(v.project)} waiting={v.counting > 0} singing={recording} />
          : <Txt style={s.saved}>{recording ? 'Recording' : 'Ready to record'}</Txt>}
        {v.round > 0 && <View style={[s.round, { backgroundColor: colorOfTrack(track) }]}><Icon name="loop" size={15} color={C.ink} /><Txt style={{ fontWeight: '700', color: C.ink }}>{`Take ${v.round}`}</Txt></View>}
      </View>;
  return (
    <View style={u.grow}>
      <PanelTop title={track?.name ?? 'Voice'} right={recording ? flow : <><Bare icon="fork" label="Tuner" onPress={() => studio().set({ panel: 'tuner' })} />{flow}<MicChoice /></>} />
      {flat ? <View style={u.grow}>
        <View style={{ flex: 1, justifyContent: 'center' }}><View><BigLane height={lane} />{v.counting > 0 && <View pointerEvents="none" style={s.count}><Txt style={[s.countText, { color: colorOfTrack(track) }]}>{v.counting}</Txt></View>}</View>
        <View style={[s.under, beside]}>{recording ? <MicLevel /> : v.regionId || (v.spot && v.copied) ? <LaneTools /> : last ? <View style={[u.pair, s.pad]}>{last.takes > 1 && <Button label={`See ${last.takes} takes`} style={u.grow} onPress={() => studio().set({ regionId: last.id, panel: 'takes' })} />}<Button label="Record again" style={u.grow} onPress={() => studio().record()} /></View> : null}</View></View>
        {/* Sideways the words have the left half, beside what is being recorded. A chosen clip gets the whole width. */}
        {words.length > 0 && !v.regionId && !(last && !recording) ? <View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: width / 2 - 8, backgroundColor: C.black }}>{top}</View> : null}
        {!words.length && <View style={{ position: 'absolute', left: 0, top: 0, width: width / 2 - 8 }}>{top}</View>}
      </View> : <>
      {top}
      <View><BigLane height={lane} />{v.counting > 0 && <View pointerEvents="none" style={s.count}><Txt style={[s.countText, { color: colorOfTrack(track) }]}>{v.counting}</Txt></View>}</View>
      <View style={[s.under, beside]}>{recording ? <MicLevel /> : v.regionId || (v.spot && v.copied) ? <LaneTools /> : last ? <View style={[u.pair, s.pad]}>{last.takes > 1 && <Button label={`See ${last.takes} takes`} style={u.grow} onPress={() => studio().set({ regionId: last.id, panel: 'takes' })} />}<Button label="Record again" style={u.grow} onPress={() => studio().record()} /></View> : null}</View>
      </>}
    </View>
  );
}

// ---- Takes ----

export function TakesPanel() {
  const v = useStudio(), { width } = useScreen(), [cut, setCut] = useState(4);
  const track = v.project.tracks.find((t) => t.id === v.trackId), list = useMemo(() => (track ? regions(v.project, track) : []), [v.project, track]);
  const r = list.find((x) => x.id === v.regionId && x.takes > 1) ?? list.find((x) => x.takes > 1);
  if (!track || !r) return <View style={u.grow}><PanelTop title={track?.name ?? 'Takes'} /><Txt style={s.none}>Record the same part twice and your takes appear here, one under the other. One is heard and the others stay muted.</Txt></View>;
  const long = r.end - r.start, gap = cut > 8 ? 1.5 : 3, cell = (width - 32 - gap * (cut - 1)) / cut, scale = cell / (long / cut), st = studio(), color = colorOfTrack(track);
  const piece = (takeId: string, i: number, color: string, h: number) => {
    const t = r.group.takes.find((k) => k.id === takeId), a = t && v.project.assets.find((x) => x.id === t.asset);
    if (!t || !a) return null;
    const from = Math.max(r.start + (long * i) / cut, t.atFrame), to = Math.min(r.start + (long * (i + 1)) / cut, t.atFrame + a.frames);
    return to > from ? <View style={{ position: 'absolute', left: (from - r.start - (long * i) / cut) * scale, top: 0 }}><ClipWave project={v.project} clip={{ asset: t.asset, sourceStartFrame: Math.round(from - t.atFrame), lengthFrames: Math.round(to - from), gainDb: 0 }} scale={scale} height={h} color={color} /></View> : null;
  };
  const cells = Array.from({ length: cut }, (_, i) => i), heard = cells.map((i) => takeAt(r.group, r.start + (long * (i + 0.5)) / cut)), spare = r.group.takes.some((k) => !r.group.parts.some((q) => q.take === k.id));
  return (
    <View style={u.grow}>
      <PanelTop title={`${track.name}, ${r.takes} takes`} right={<HelpMark id="takes" />} />
      <KeptScroll id={`${placeName(v)}${r.id}/`} contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 16 }}>
        <View style={[s.between, { marginBottom: 8, alignItems: 'center' }]}><Txt style={{ fontWeight: '600', fontSize: 14 }}>You will hear</Txt>
          <View style={s.cuts}>{[1, 2, 4, 8, 16].map((n) => <Tap key={n} label={`Cut into ${n} ${n === 1 ? 'part' : 'parts'}`} on={cut === n} onPress={() => setCut(n)} style={[s.cut, cut === n && { backgroundColor: C.white }]}><Txt style={{ fontSize: 13, fontWeight: '700', color: cut === n ? C.black : C.white }}>{n}</Txt></Tap>)}</View></View>
        <View style={[s.cells, { gap }]}>{cells.map((i) => <View key={i} style={{ width: cell }}><View style={[s.cell, { backgroundColor: heard[i] ? color : C.clip }]}>{piece(heard[i], i, C.ink, 56)}</View>{cut < 8 && <Txt style={[s.cellName, { color }]} lines={1}>{r.group.takes.find((k) => k.id === heard[i])?.name ?? 'Silence'}</Txt>}</View>)}</View>
        {[...r.group.takes].reverse().map((t) => (
          <View key={t.id} style={{ marginTop: 10 }}>
            <View style={[s.between, { alignItems: 'center' }]}><Tap label={`Use ${t.name} everywhere`} onPress={() => { engine.feel(); st.edit(pickTake(v.project, r.id, t.id), 'Picked a take'); }} style={{ height: 40, justifyContent: 'center', flex: 1 }}><Txt style={{ fontSize: 14, fontWeight: '600', color: heard.every((x) => x === t.id) ? color : C.white }}>{t.name}</Txt></Tap><Bare icon="trash" size={18} color={C.soft} label={`Delete ${t.name}`} onPress={() => { engine.feel('press'); st.edit(deleteTake(v.project, r.id, t.id), 'Deleted a take'); st.say(`${t.name} is deleted`, { label: 'Undo', run: st.undo }); }} /></View>
            <View style={[s.cells, { gap }]}>{cells.map((i) => { const on = heard[i] === t.id; return (
              <Tap key={i} label={`Use ${t.name} for part ${i + 1}`} on={on} onPress={() => st.edit(pickTake(v.project, r.id, t.id, r.start + (long * i) / cut, r.start + (long * (i + 1)) / cut), 'Picked a take')} style={[s.cell, cut > 8 && { borderRadius: 5 }, { width: cell, borderWidth: cut > 8 ? 1 : 2, borderColor: on ? color : '#2C302C', backgroundColor: on ? tint(color, 0.22) : '#151715' }]}>{piece(t.id, i, on ? color : 'rgba(255,255,255,0.42)', 52)}</Tap>); })}</View>
          </View>
        ))}
        <Txt style={s.hint}>Tap a part to use it, or a name to use all of it</Txt>
        {spare && <Button label="Keep only what is heard" icon="tune" style={{ marginTop: 14 }} onPress={() => { engine.feel('press'); st.edit(keepChosen(v.project, r.id), 'Tidied the takes'); }} />}
      </KeptScroll>
    </View>
  );
}

const s = StyleSheet.create({
  grab: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, marginTop: 6, backgroundColor: 'rgba(255,255,255,0.3)' }, top: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 14, paddingRight: 6, height: 48 }, pad: { paddingHorizontal: 20 }, between: { flexDirection: 'row', justifyContent: 'space-between' },
  hear: { height: 42, minWidth: 48, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center', gap: 1 }, words: { flex: 1, overflow: 'hidden', paddingHorizontal: 20, paddingTop: 6 }, saved: { fontSize: 22, fontWeight: '700' }, savedNote: { color: C.soft, marginTop: 6, lineHeight: 21 }, wordKind: { alignSelf: 'flex-start', borderRadius: 10, paddingHorizontal: 9, paddingVertical: 2, marginBottom: 6 }, word: { fontSize: 21, lineHeight: 28, fontWeight: '700' },
  flow: { width: 52, height: 44, alignItems: 'center', justifyContent: 'center', gap: 2 }, mic: { height: 36, borderRadius: 18, paddingHorizontal: 11, flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: C.glass },
  round: { position: 'absolute', right: 20, top: 8, height: 32, borderRadius: 16, paddingHorizontal: 13, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: C.brand },
  under: { minHeight: 74, justifyContent: 'center' }, level: { flexDirection: 'row', gap: 3, marginTop: 9 }, levelBit: { flex: 1, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.18)' },
  count: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' }, countText: { fontSize: 84, fontWeight: '800', color: C.brand }, none: { color: C.soft, padding: 20, lineHeight: 22 },
  cuts: { flexDirection: 'row', gap: 4 }, cut: { width: 34, height: 30, borderRadius: 15, backgroundColor: C.glass, alignItems: 'center', justifyContent: 'center' }, cells: { flexDirection: 'row' }, cell: { height: 56, borderRadius: 10, overflow: 'hidden' }, cellName: { fontSize: 12, fontWeight: '600', color: C.brand, textAlign: 'center', marginTop: 4 }, hint: { color: C.soft, fontSize: 14, textAlign: 'center', marginTop: 16 },
});
