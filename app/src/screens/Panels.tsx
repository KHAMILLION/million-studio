// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { amountOf, applyPreset, changeEffect, deleteTake, keepChosen, pickTake, presetOf, PRESETS, regions, setAmount, takeAt } from '../edit';
import { engine, type Input, type InputKind } from '../engine';
import { studio, useStudio } from '../studio';
import { Icon } from '../ui/icons';
import { Button, Dots, Menu, Round, Slider, Tap, Toggle, Txt, u } from '../ui/parts';
import { useClosePanel } from '../ui/slide';
import { C, shade } from '../ui/theme';
import { RATE } from '../ui/time';
import { ClipWave } from '../ui/wave';
import { BigLane } from './Timeline';

// The panels that open over the tracks: Voice, Takes and Effects. Pitch has a file of its own.

export function PanelTop({ title, right }: { title: string; right?: ReactNode }) {
  const close = useClosePanel();
  return <View><View style={s.grab} /><View style={s.top}><Icon name="mic" size={21} color={C.brand} /><Txt style={[u.grow, { fontWeight: '600' }]} lines={1}>{title}</Txt>{right}<Tap label="Close panel" onPress={close} style={u.bare}><Icon name="x" /></Tap></View></View>;
}

// ---- Voice ----

/** The big waveform gives way on short screens, so the words above it stay readable. */
const useLane = () => Math.round(Math.max(110, Math.min(210, (useWindowDimensions().height - 560) * 0.9)));
/** The take that is being recorded right now, drawn as it comes in. */
function LiveTake({ lane }: { lane: number }) {
  const { width } = useWindowDimensions(), scale = useStudio().zoom / RATE, [d, setD] = useState({ path: '', wide: 0 });
  useEffect(() => studio().onTick((c) => {
    const list = studio().livePeaks, mid = (lane - 20) / 2;
    if (!list.length) { setD({ path: '', wide: 0 }); return; }
    let path = '', last = 1e9;
    for (let i = list.length - 1; i >= 0; i--) {
      const x = width / 2 - (c.position - list[i].frame) * scale;
      if (x < 0) break;
      if (last - x < 3.5) continue;
      last = x;
      const h = Math.max(1, Math.min(1, Math.sqrt(list[i].peak)) * (mid - 14));
      path += `M${x.toFixed(1)} ${(mid - h).toFixed(1)}V${(mid + h).toFixed(1)}`;
    }
    setD({ path, wide: Math.min(width / 2, (c.position - list[0].frame) * scale) });
  }), [scale, width, lane]);
  return <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 10, width: width / 2, height: lane - 20 }}><View style={[s.live, { width: d.wide }]} /><Svg width={width / 2} height={lane - 20} style={{ position: 'absolute', left: 0, top: 0 }}><Path d={d.path} stroke={C.ink} strokeWidth={2.6} strokeLinecap="round" /></Svg></View>;
}
function MicLevel() {
  const [n, setN] = useState(0);
  useEffect(() => studio().onTick((c) => setN((old) => Math.max(c.input > 0 ? Math.max(0, Math.min(22, Math.round(((20 * Math.log10(c.input) + 54) / 54) * 22))) : 0, old - 2))), []);
  const word = n >= 22 ? 'Too loud, move back' : n >= 11 ? 'Good' : n >= 3 ? 'Quiet' : 'Nothing heard';
  return (
    <View style={s.pad}><View style={s.between}><Txt style={{ fontSize: 14 }}>Microphone level</Txt><Txt style={{ fontSize: 14, fontWeight: '600', color: n >= 22 ? '#FF5A5A' : n >= 11 ? C.brand : C.soft }}>{word}</Txt></View>
      <View style={s.level} accessibilityLabel={`Microphone level: ${word}`}>{Array.from({ length: 22 }, (_, i) => <View key={i} style={[s.levelBit, i < n && { backgroundColor: i >= 20 ? '#FF5A5A' : C.brand }]} />)}</View></View>
  );
}
export const INPUT_NAMES: Record<InputKind | 'auto', string> = { auto: 'Automatic', phone: 'Phone microphone', earphones: 'Earphone microphone', usb: 'USB microphone' };
/** What can be recorded from, checked again now and then, because earphones come and go. */
function useInputs(): Input[] {
  const [list, setList] = useState<Input[]>(() => engine.inputs());
  useEffect(() => { const t = setInterval(() => { if (studio().view.mode !== 'recording') setList((old) => { const now = engine.inputs(); return JSON.stringify(now) === JSON.stringify(old) ? old : now; }); }, 1500); return () => clearInterval(t); }, []);
  return list;
}
export function useMicMenu() {
  const v = useStudio(), inputs = useInputs(), [open, setOpen] = useState(false), chosen = v.settings.input ?? 'auto', has = (k: InputKind) => inputs.some((x) => x.kind === k);
  const pick = (input?: InputKind) => () => studio().changeSettings({ input });
  return {
    name: INPUT_NAMES[chosen], missing: chosen !== 'auto' && !has(chosen), show: () => setOpen(true),
    menu: <Menu title="Record from" onClose={() => setOpen(false)} items={open ? [
      { label: INPUT_NAMES.auto, note: 'Uses the earphone microphone when one is plugged in', icon: 'tune', on: chosen === 'auto', onPress: pick() },
      { label: INPUT_NAMES.phone, note: 'Often the best sound. Keep your earphones in for the beat', icon: 'mic', on: chosen === 'phone', onPress: pick('phone') },
      { label: INPUT_NAMES.earphones, note: has('earphones') ? 'Plugged in' : 'Plug in wired earphones with a microphone', icon: 'phones', disabled: !has('earphones'), on: chosen === 'earphones', onPress: pick('earphones') },
      ...(has('usb') || chosen === 'usb' ? [{ label: inputs.find((x) => x.kind === 'usb')?.name || INPUT_NAMES.usb, note: has('usb') ? 'USB, plugged in' : 'Not plugged in', icon: 'mixer' as const, disabled: !has('usb'), on: chosen === 'usb', onPress: pick('usb') }] : []),
    ] : null} />,
  };
}
function MicChoice() {
  const mic = useMicMenu(), short = { [INPUT_NAMES.auto]: 'Auto', [INPUT_NAMES.phone]: 'Phone', [INPUT_NAMES.earphones]: 'Earphones', [INPUT_NAMES.usb]: 'USB' }[mic.name];
  return <><Tap label={`Microphone: ${mic.name}`} onPress={mic.show} style={s.mic}><Icon name={mic.name === INPUT_NAMES.earphones ? 'phones' : 'mic'} size={16} /><Txt style={{ fontSize: 14, fontWeight: '600', color: mic.missing ? '#FFC24A' : C.white }}>{short}</Txt></Tap>{mic.menu}</>;
}
export function VoicePanel() {
  const lane = useLane();
  const v = useStudio(), track = v.project.tracks.find((t) => t.id === v.trackId), recording = v.mode === 'recording';
  const last = track && v.lastTake ? regions(v.project, track).find((r) => r.id === v.lastTake) : undefined;
  const words = v.project.lyrics.filter((l) => l.text.trim());
  return (
    <View style={u.grow}>
      <PanelTop title={track?.name ?? 'Voice'} right={recording ? null : <MicChoice />} />
      <View style={s.words}>
        {last && !recording ? <Txt style={s.saved}>{last.takes > 1 ? `Take ${last.takes} saved` : 'Take saved'}</Txt>
          : words.length ? <ScrollView showsVerticalScrollIndicator={false} nestedScrollEnabled>{words.map((l) => <View key={l.id} style={{ marginBottom: 14 }}><View style={[s.wordKind, { backgroundColor: shade(l.kind).bg }]}><Txt style={{ fontSize: 12, fontWeight: '700', color: shade(l.kind).ink }}>{l.name}</Txt></View><Txt style={s.word}>{l.text.trim()}</Txt></View>)}</ScrollView>
          : <Txt style={s.saved}>{recording ? 'Recording' : 'Ready to record'}</Txt>}
      </View>
      <View><BigLane height={lane} />{recording && <LiveTake lane={lane} />}{v.counting > 0 && <View pointerEvents="none" style={s.count}><Txt style={s.countText}>{v.counting}</Txt></View>}</View>
      <View style={s.under}>{recording ? <MicLevel /> : last ? <View style={[u.pair, s.pad]}>{last.takes > 1 && <Button label={`See ${last.takes} takes`} style={u.grow} onPress={() => studio().set({ regionId: last.id, panel: 'takes' })} />}<Button label="Record again" style={u.grow} onPress={() => studio().record()} /></View> : null}</View>
    </View>
  );
}

// ---- Takes ----

export function TakesPanel() {
  const v = useStudio(), { width } = useWindowDimensions(), [cut, setCut] = useState(4), [menu, setMenu] = useState('');
  const track = v.project.tracks.find((t) => t.id === v.trackId), list = useMemo(() => (track ? regions(v.project, track) : []), [v.project, track]);
  const r = list.find((x) => x.id === v.regionId && x.takes > 1) ?? list.find((x) => x.takes > 1);
  if (!track || !r) return <View style={u.grow}><PanelTop title={track?.name ?? 'Takes'} /><Txt style={s.none}>Record the same part twice and your takes appear here, one under the other. One is heard and the others stay muted.</Txt></View>;
  const long = r.end - r.start, cell = (width - 32 - 3 * (cut - 1)) / cut, scale = cell / (long / cut), st = studio();
  const piece = (takeId: string, i: number, color: string, h: number) => {
    const t = r.group.takes.find((k) => k.id === takeId), a = t && v.project.assets.find((x) => x.id === t.asset);
    if (!t || !a) return null;
    const from = Math.max(r.start + (long * i) / cut, t.atFrame), to = Math.min(r.start + (long * (i + 1)) / cut, t.atFrame + a.frames);
    return to > from ? <View style={{ position: 'absolute', left: (from - r.start - (long * i) / cut) * scale, top: 0 }}><ClipWave project={v.project} clip={{ asset: t.asset, sourceStartFrame: Math.round(from - t.atFrame), lengthFrames: Math.round(to - from), gainDb: 0 }} scale={scale} height={h} color={color} /></View> : null;
  };
  const cells = Array.from({ length: cut }, (_, i) => i), heard = cells.map((i) => takeAt(r.group, r.start + (long * (i + 0.5)) / cut)), item = r.group.takes.find((k) => k.id === menu);
  return (
    <View style={u.grow}>
      <PanelTop title={`${track.name}, ${r.takes} takes`} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 16 }}>
        <View style={[s.between, { marginBottom: 8, alignItems: 'center' }]}><Txt style={{ fontWeight: '600', fontSize: 14 }}>You will hear</Txt>
          <View style={s.cuts}>{[1, 2, 4, 8].map((n) => <Tap key={n} label={`Cut into ${n} ${n === 1 ? 'part' : 'parts'}`} on={cut === n} onPress={() => setCut(n)} style={[s.cut, cut === n && { backgroundColor: C.white }]}><Txt style={{ fontSize: 13, fontWeight: '700', color: cut === n ? C.black : C.white }}>{n}</Txt></Tap>)}</View></View>
        <View style={s.cells}>{cells.map((i) => <View key={i} style={{ width: cell }}><View style={[s.cell, { backgroundColor: heard[i] ? C.brand : C.clip }]}>{piece(heard[i], i, C.ink, 56)}</View>{cut < 8 && <Txt style={s.cellName} lines={1}>{r.group.takes.find((k) => k.id === heard[i])?.name ?? 'Silence'}</Txt>}</View>)}</View>
        {[...r.group.takes].reverse().map((t) => (
          <View key={t.id} style={{ marginTop: 10 }}>
            <View style={[s.between, { alignItems: 'center' }]}><Txt style={{ fontSize: 14, fontWeight: '600' }}>{t.name}</Txt><Dots label={`Options for ${t.name}`} onPress={() => setMenu(t.id)} /></View>
            <View style={s.cells}>{cells.map((i) => { const on = heard[i] === t.id; return (
              <Tap key={i} label={`Use ${t.name} for part ${i + 1}`} on={on} onPress={() => st.edit(pickTake(v.project, r.id, t.id, r.start + (long * i) / cut, r.start + (long * (i + 1)) / cut), 'Picked a take')} style={[s.cell, { width: cell, borderWidth: 2, borderColor: on ? C.brand : '#2C302C', backgroundColor: on ? C.brandDark : '#151715' }]}>{piece(t.id, i, on ? C.brand : 'rgba(255,255,255,0.42)', 52)}</Tap>); })}</View>
          </View>
        ))}
        <Txt style={s.hint}>Tap a part to use it. The rest stays muted.</Txt>
      </ScrollView>
      <Menu pop title={item?.name} onClose={() => setMenu('')} items={item ? [
        { label: 'Use this take everywhere', icon: 'check', onPress: () => st.edit(pickTake(v.project, r.id, item.id), 'Picked a take') },
        { label: 'Keep only what is heard', icon: 'tune', note: 'Removes the takes that are not used', onPress: () => st.edit(keepChosen(v.project, r.id), 'Tidied the takes') },
        { label: 'Delete this take', icon: 'trash', danger: true, onPress: () => st.edit(deleteTake(v.project, r.id, item.id), 'Deleted a take') },
      ] : null} />
    </View>
  );
}

// ---- Effects ----

type Knob = { key: string; name: string; min: number; max: number; show: (n: number) => string; log?: boolean };
const hz = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)} kHz` : `${Math.round(n)} Hz`), db = (n: number) => `${n > 0 ? '+' : ''}${n.toFixed(1)} dB`, ms = (n: number) => `${n < 10 ? n.toFixed(1) : Math.round(n)} ms`, pc = (n: number) => `${Math.round(n * 100)}%`;
const EFFECTS: Record<string, { name: string; short: string; knobs: Knob[] }> = {
  'million.eq': { name: 'Equaliser', short: 'EQ', knobs: [{ key: 'lowCutHz', name: 'Cut the rumble below', min: 20, max: 400, show: hz, log: true }, { key: 'lowGainDb', name: 'Bass', min: -18, max: 18, show: db }, { key: 'midGainDb', name: 'Middle', min: -18, max: 18, show: db }, { key: 'midHz', name: 'Middle at', min: 200, max: 8000, show: hz, log: true }, { key: 'highGainDb', name: 'Treble', min: -18, max: 18, show: db }] },
  'million.compressor': { name: 'Compressor', short: 'Comp', knobs: [{ key: 'attackMs', name: 'Attack', min: 0.1, max: 200, show: ms, log: true }, { key: 'releaseMs', name: 'Release', min: 10, max: 2000, show: ms, log: true }, { key: 'thresholdDb', name: 'Threshold', min: -60, max: 0, show: db }, { key: 'ratio', name: 'Ratio', min: 1, max: 20, show: (n) => `${n.toFixed(1)} : 1`, log: true }, { key: 'makeupDb', name: 'Gain', min: 0, max: 24, show: db }] },
  'million.delay': { name: 'Delay', short: 'Delay', knobs: [{ key: 'timeMs', name: 'Time', min: 20, max: 1500, show: ms, log: true }, { key: 'feedback', name: 'Repeats', min: 0, max: 0.9, show: pc }, { key: 'mix', name: 'Amount', min: 0, max: 1, show: pc }] },
  'million.reverb': { name: 'Reverb', short: 'Reverb', knobs: [{ key: 'decaySec', name: 'Length', min: 0.2, max: 8, show: (n) => `${n.toFixed(1)} s`, log: true }, { key: 'damping', name: 'Darkness', min: 0, max: 1, show: pc }, { key: 'mix', name: 'Amount', min: 0, max: 1, show: pc }] },
};
function KnobRow({ knob, value, onTurn, onDone }: { knob: Knob; value: number; onTurn: (v: number) => void; onDone: (v: number) => void }) {
  const [live, setLive] = useState<number | null>(null), to = (v: number) => (knob.log ? Math.log(v / knob.min) / Math.log(knob.max / knob.min) : (v - knob.min) / (knob.max - knob.min)), back = (x: number) => (knob.log ? knob.min * Math.pow(knob.max / knob.min, x) : knob.min + x * (knob.max - knob.min));
  const now = live ?? value;
  return <View style={{ marginTop: 14 }}><View style={[s.between, { alignItems: 'center' }]}><Txt style={{ fontWeight: '600' }}>{knob.name}</Txt><View style={s.value}><Txt style={{ fontSize: 14, fontVariant: ['tabular-nums'] }}>{knob.show(now)}</Txt></View></View>
    <Slider label={knob.name} value={to(value)} text={knob.show(now)} onChange={(x) => { setLive(back(x)); onTurn(back(x)); }} onDone={(x) => { setLive(null); onDone(back(x)); }} /></View>;
}
/** How much of a preset is heard. */
function Blend({ value, onTurn, onDone }: { value: number; onTurn: (v: number) => void; onDone: (v: number) => void }) {
  const [live, setLive] = useState<number | null>(null), now = live ?? value, round = (x: number) => Math.round(x * 100) / 100;
  return <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 8 }}><Txt style={{ fontSize: 14, fontWeight: '600' }}>Blend</Txt><View style={u.grow}><Slider label="Blend" value={value} text={pc(now)} color={C.brand} onChange={(x) => { setLive(round(x)); onTurn(round(x)); }} onDone={(x) => { setLive(null); onDone(round(x)); }} /></View><Txt style={{ width: 44, textAlign: 'right', fontSize: 14, fontVariant: ['tabular-nums'] }}>{pc(now)}</Txt></View>;
}
export function EffectsPanel() {
  const v = useStudio(), track = v.project.tracks.find((t) => t.id === v.trackId), [editing, setEditing] = useState(-1), { width } = useWindowDimensions(), st = studio();
  if (!track) return <View style={u.grow}><PanelTop title="Effects" /><Txt style={s.none}>Add a track first.</Txt></View>;
  const on = presetOf(track), any = track.effects.some((e) => e.enabled), size = (width - 32 - 24) / 3;
  if (editing >= 0 && track.effects[editing]) {
    const fx = track.effects[editing], about = EFFECTS[fx.type], turned = (key: string, x: number) => changeEffect(v.project, track.id, editing, { params: { ...fx.params, [key]: x }, enabled: true });
    return (
      <View style={u.grow}>
        <View style={[s.top, { marginTop: 8 }]}><Round icon="back" label="Back to effects" onPress={() => setEditing(-1)} /><Txt style={[u.grow, { fontSize: 19, fontWeight: '700' }]} lines={1}>{on >= 0 ? PRESETS[on].name : 'My settings'}</Txt></View>
        <View style={s.fxTabs}>{track.effects.map((e, i) => <Tap key={e.id} label={EFFECTS[e.type]?.name ?? e.type} on={i === editing} onPress={() => setEditing(i)} style={[s.fxTab, i === editing && { backgroundColor: C.brand }]}><Txt style={{ fontSize: 13, fontWeight: '600', color: i === editing ? C.ink : e.enabled ? C.white : C.faint }}>{EFFECTS[e.type]?.short ?? '?'}</Txt></Tap>)}</View>
        <ScrollView contentContainerStyle={{ paddingBottom: 14 }}><View style={[u.card, s.fxCard]}>
          <View style={s.between}><Toggle label={about?.name ?? fx.type} value={fx.enabled} onChange={(enabled) => st.fx(changeEffect(v.project, track.id, editing, { enabled }), 'Changed effects')} /><Txt style={{ fontSize: 19, fontWeight: '700' }}>{about?.name ?? fx.type}</Txt><View style={{ width: 48 }} /></View>
          <View style={!fx.enabled && u.off}>{about?.knobs.map((k) => <KnobRow key={`${fx.id}${k.key}`} knob={k} value={fx.params[k.key]} onTurn={(x) => st.fx(turned(k.key, x), '', true)} onDone={(x) => st.fx(turned(k.key, x), 'Changed effects')} />)}</View>
        </View></ScrollView>
      </View>
    );
  }
  const tile = (name: string, i: number) => { const active = i < 0 ? !any : i === on; let d = ''; const n = 13; for (let k = 0; k < n; k++) { const h = i < 0 ? 1.5 : 5 + 21 * Math.abs(Math.sin((k + 1) * (0.55 + i * 0.37)) * Math.cos(k * 0.21 * (i + 1))); d += `M${8 + k * 5} ${30 - h}V${30 + h}`; }
    return <Tap key={name} label={name} on={active} onPress={() => { engine.feel(); st.fx(applyPreset(v.project, track.id, i < 0 ? null : i), i < 0 ? 'Effects off' : `Effect: ${name}`); }} style={{ width: size }}><View style={[s.tile, active && s.tileOn]}><Svg width={76} height={60}><Path d={d} stroke={active ? C.ink : C.white} strokeWidth={3} strokeLinecap="round" /></Svg></View><Txt style={[s.tileName, active && { color: C.white }]} lines={1}>{name}</Txt></Tap>; };
  return (
    <View style={u.grow}>
      <PanelTop title={track.name} />
      <ScrollView contentContainerStyle={s.grid}>{tile('No effects', -1)}{PRESETS.map((x, i) => tile(x.name, i))}</ScrollView>
      {/* What is chosen, how much of it, and the way to everything else. */}
      <View style={[u.card, s.now]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <View style={u.grow}><Txt style={{ fontWeight: '700', fontSize: 16 }}>{!any ? 'No effects' : on >= 0 ? PRESETS[on].name : 'My settings'}</Txt><Txt lines={1} style={u.note}>{!any ? 'The voice as it was recorded' : on >= 0 ? PRESETS[on].about : track.effects.filter((e) => e.enabled).map((e) => EFFECTS[e.type]?.name ?? e.type).join(', ')}</Txt></View>
          <Tap label="Advanced effects" onPress={() => { if (!track.effects.length) st.edit(applyPreset(v.project, track.id, 0), 'Changed effects'); setEditing(0); }} style={s.advanced}><Icon name="tune" size={16} /><Txt style={{ fontSize: 13, fontWeight: '600' }}>Advanced</Txt></Tap>
        </View>
        {any && on >= 0 && <Blend value={amountOf(track)} onTurn={(x) => st.fx(setAmount(v.project, track.id, x), '', true)} onDone={(x) => st.fx(setAmount(v.project, track.id, x), 'Changed effects')} />}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  grab: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, marginTop: 6, backgroundColor: 'rgba(255,255,255,0.3)' }, top: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 14, paddingRight: 6, height: 48 }, pad: { paddingHorizontal: 20 }, between: { flexDirection: 'row', justifyContent: 'space-between' },
  words: { flex: 1, overflow: 'hidden', paddingHorizontal: 20, paddingTop: 6 }, saved: { fontSize: 22, fontWeight: '700' }, savedNote: { color: C.soft, marginTop: 6, lineHeight: 21 }, wordKind: { alignSelf: 'flex-start', borderRadius: 10, paddingHorizontal: 9, paddingVertical: 2, marginBottom: 6 }, word: { fontSize: 21, lineHeight: 28, fontWeight: '700' },
  mic: { height: 38, borderRadius: 19, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: C.glass },
  live: { position: 'absolute', right: 0, top: 0, bottom: 0, backgroundColor: C.brand, borderTopRightRadius: 14, borderBottomRightRadius: 14 }, under: { minHeight: 74, justifyContent: 'center' }, level: { flexDirection: 'row', gap: 3, marginTop: 9 }, levelBit: { flex: 1, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.18)' },
  count: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' }, countText: { fontSize: 84, fontWeight: '800', color: C.brand }, none: { color: C.soft, padding: 20, lineHeight: 22 },
  cuts: { flexDirection: 'row', gap: 4 }, cut: { width: 34, height: 30, borderRadius: 15, backgroundColor: C.glass, alignItems: 'center', justifyContent: 'center' }, cells: { flexDirection: 'row', gap: 3 }, cell: { height: 56, borderRadius: 10, overflow: 'hidden' }, cellName: { fontSize: 12, fontWeight: '600', color: C.brand, textAlign: 'center', marginTop: 4 }, hint: { color: C.soft, fontSize: 14, textAlign: 'center', marginTop: 16 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, paddingHorizontal: 16, paddingBottom: 12 }, tile: { height: 92, borderRadius: 16, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center' }, tileOn: { backgroundColor: C.brand, borderWidth: 3, borderColor: C.white }, tileName: { fontSize: 13, fontWeight: '600', color: C.soft, marginTop: 6 },
  now: { marginHorizontal: 14, marginBottom: 10, padding: 14, borderRadius: 22 }, advanced: { height: 38, borderRadius: 19, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: C.chip }, fxTabs: { flexDirection: 'row', gap: 7, paddingHorizontal: 14, marginVertical: 10 }, fxTab: { flex: 1, height: 52, borderRadius: 16, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center' }, fxCard: { marginHorizontal: 14, padding: 18, paddingTop: 14 }, value: { borderRadius: 10, paddingHorizontal: 11, paddingVertical: 5, backgroundColor: C.black },
});
