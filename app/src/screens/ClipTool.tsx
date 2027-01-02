// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { findRegion } from '../edit';
import { engine } from '../engine';
import type { FadeShape } from '../format';
import { fadeFrames, FADES, type ReadyFade } from '../ready';
import { studio, useStudio, type Tool } from '../studio';
import { Num } from '../ui/Num';
import { Icon, type IconName } from '../ui/icons';
import { AskName, Bare, Menu, MenuButton, Slider, Tap, Txt, u } from '../ui/parts';
import { Ready } from '../ui/Ready';
import { Frost } from '../ui/frost';
import { C, colorOfTrack } from '../ui/theme';
import { lengthText, RATE } from '../ui/time';

// The control of one clip change. It stands where the record button was, under
// the thumb, and the clip stays in sight above it. What it does is heard and
// seen at once; the tick keeps it, the cross puts the clip back.

export const gainText = (db: number): string => `${db > 0 ? '+' : ''}${db.toFixed(1)} dB`;
const signed = (n: number, digits = 0) => `${n > 0 ? '+' : ''}${n.toFixed(digits)}`, round = (v: number, step: number) => Math.round(v / step) * step;

interface Kind { title: string; min: number; max: number; rest: number; step: number; show: (v: number) => string; ask: string; read?: (n: number) => number; write?: (v: number) => string; log?: boolean }
const KINDS: Record<Tool['kind'], Kind> = {
  gain: { title: 'Gain', min: -24, max: 24, rest: 0, step: 0.5, show: gainText, ask: 'Gain in dB, from -24 to 24' },
  transpose: { title: 'Transpose', min: -12, max: 12, rest: 0, step: 1, show: (v) => (v ? `${signed(v)} ${Math.abs(v) === 1 ? 'semitone' : 'semitones'}` : 'Original pitch'), ask: 'Semitones, from -12 to 12' },
  stretch: { title: 'Time-stretch', min: 0.5, max: 2, rest: 1, step: 0.01, show: (v) => `${v.toFixed(2)}x`, ask: 'Speed in percent, from 50 to 200', read: (n) => n / 100, write: (v) => String(Math.round(v * 100)), log: true },
  shift: { title: 'Shift', min: -300, max: 300, rest: 0, step: 1, show: (v) => (v ? `${Math.abs(v)} ms ${v < 0 ? 'earlier' : 'later'}` : '0 ms'), ask: 'Milliseconds, from -300 to 300. Minus is earlier' },
  fade: { title: 'Fade', min: 0, max: 1, rest: 0, step: 0.05, show: (v) => `${v.toFixed(2)} s`, ask: '' },
  denoise: { title: 'Denoise', min: 0, max: 1, rest: 0, step: 0.05, show: (v) => (v ? `${Math.round(v * 100)}%` : 'Off'), ask: 'Strength in percent, from 0 to 100', read: (n) => n / 100, write: (v) => String(Math.round(v * 100)) },
};

/** How a fade runs, as a picture: from silence on the left. */
const SHAPES: { id: FadeShape; name: string; note: string; icon: IconName }[] = [{ id: 'straight', name: 'Straight', note: 'Even all the way', icon: 'cLinear' }, { id: 'soft', name: 'Soft', note: 'Loud early, for two clips that cross over', icon: 'cFast' }, { id: 'slow', name: 'Slow', note: 'Quiet for long', icon: 'cSlow' }, { id: 'smooth', name: 'Smooth', note: 'No corner at either end', icon: 'cSmooth' }];
const STEPS = [-6, -3, -1, 1, 3, 6];
export function ClipTool() {
  const v = useStudio(), st = studio(), t = v.tool!, k = KINDS[t.kind], [typing, setTyping] = useState<string | null>(null), r = findRegion(v.project, t.regionId)?.region, playing = v.mode === 'playing', color = colorOfTrack(findRegion(v.project, t.regionId)?.track), [shaping, setShaping] = useState<0 | 1 | null>(null), shapes = t.shapes ?? ['straight', 'straight'], was = useRef<[number, number, [FadeShape, FadeShape]]>([0, 0, ['straight', 'straight']]);
  const to = (x: number) => (k.log ? Math.log2(x) : x), back = (x: number) => (k.log ? Math.pow(2, x) : x), clean = (x: number) => Math.max(k.min, Math.min(k.max, Number(round(x, k.step).toFixed(3))));
  const put = (x: number, live = false) => st.turn(clean(x), t.second, live), long = r ? r.end - r.start : RATE;
  const note = t.working >= 0 ? `Working on it, ${Math.round(t.working * 100)}%` : t.kind === 'stretch' ? `Now ${lengthText(long)} long` : t.kind === 'denoise' ? 'Takes away hiss, hum and fans' : t.kind === 'transpose' ? 'The length stays the same' : t.kind === 'shift' ? 'Puts a late voice back on the beat' : '';
  const fade = (end: 0 | 1, label: string, frames: number, other: number, set: (f: number, live: boolean) => void) => {
    const most = Math.max(480, long - other);
    return <View style={s.fade}><Txt style={{ width: 62, fontSize: 14, fontWeight: '600' }}>{label}</Txt><Slider big label={label} value={Math.min(frames, most)} max={most} rest={0} text={k.show(frames / RATE)} color={color} onChange={(f) => set(f, true)} onDone={(f) => set(f, false)} /><Num plain name={label} show={k.show(frames / RATE)} text={(frames / RATE).toFixed(2)} note="In seconds" onSet={(n) => set(Math.max(0, Math.min(most, n * RATE)), false)} style={s.fadeText} /><MenuButton label={`Shape of ${label.toLowerCase()}: ${SHAPES.find((x) => x.id === shapes[end])?.name}`} onPress={() => setShaping(end)} style={s.shape}><Icon name={SHAPES.find((x) => x.id === shapes[end])?.icon ?? 'cLinear'} size={18} color={color} /></MenuButton></View>;
  };
  return (
    <View style={s.box}><Frost of="song" corner={24} />
      <View style={s.line}>{t.working >= 0 && <View style={{ height: 2, width: `${Math.max(3, t.working * 100)}%`, backgroundColor: color }} />}</View>
      <View style={s.top}>
        <Bare icon="x" label="Put it back" onPress={st.cancelTool} />
        <View style={s.words}><Txt style={{ fontSize: 15, fontWeight: '700' }}>{k.title}</Txt>{note ? <Txt style={s.note} lines={1}>{note}</Txt> : null}</View>
        {t.kind === 'fade' && <Ready small kind="fade" title="Fades" color={color} items={FADES} groups={['Both ends', 'Beginning', 'End']} begin={() => { was.current = [t.value, t.second, shapes as [FadeShape, FadeShape]]; }} drop={() => st.turn(was.current[0], was.current[1], false, was.current[2])}
          run={(x) => { const now = studio().view.tool, f = fadeFrames(x, long, v.project.tempoMap[0].bpm, { into: now?.value ?? 0, out: now?.second ?? 0 }); st.turn(f.into, f.out, false, [x.inShape ?? (x.into === undefined ? now?.shapes?.[0] ?? 'straight' : 'straight'), x.outShape ?? (x.out === undefined ? now?.shapes?.[1] ?? 'straight' : 'straight')]); }}
          own={(o) => ({ id: o.id, name: o.name, note: '', group: 'Mine', own: true, ...(o.data as Partial<ReadyFade>) })} mine={() => (t.value || t.second ? { into: t.value / RATE, out: t.second / RATE, seconds: true, inShape: shapes[0], outShape: shapes[1] } : null)} />}
        <Tap label="Done" onPress={() => { engine.feel('press'); st.closeTool(); }} style={[s.done, { backgroundColor: color }]}><Icon name="check" size={21} color={C.ink} /></Tap>
      </View>
      {t.kind === 'fade' ? <View style={s.fades}><Bare icon={playing ? 'stop' : 'play'} size={22} label={playing ? 'Stop' : 'Play'} onPress={st.toggle} /><View style={u.grow}>{fade(0, 'Fade in', t.value, t.second, (f, live) => st.turn(f, t.second, live))}{fade(1, 'Fade out', t.second, t.value, (f, live) => st.turn(t.value, f, live))}</View></View> : <>
        <View style={s.value}>
          {t.kind === 'stretch' && <Tap label="Match the song's tempo" disabled={t.working >= 0} onPress={() => st.matchTempo(t.regionId)} style={s.chip}><Txt style={s.chipText}>Fit to {v.project.tempoMap[0].bpm} BPM</Txt></Tap>}
          <Tap label={`${k.show(t.value)}. Type a value`} onPress={() => setTyping(k.write ? k.write(t.value) : String(t.value))}><Txt style={s.number}>{k.show(t.value)}</Txt></Tap>
          {t.value !== k.rest && <Tap label="Reset" onPress={() => put(k.rest)} style={s.chip}><Txt style={s.chipText}>Reset</Txt></Tap>}
        </View>
        {t.kind === 'gain' && <View style={s.quick}>{STEPS.map((n) => <Tap key={n} label={`${n > 0 ? '+' : '\u2212'}${Math.abs(n)} dB`} onPress={() => { engine.feel('press'); put(t.value + n); }} style={s.quickOne}><Txt style={s.chipText}>{`${n > 0 ? '+' : '\u2212'}${Math.abs(n)}`}</Txt></Tap>)}</View>}
        <View style={s.row}>
          <Bare icon={playing ? 'stop' : 'play'} size={22} label={playing ? 'Stop' : 'Play'} onPress={st.toggle} />
          <Tap label="A little less" onPress={() => { engine.feel(); put(t.value - k.step); }} style={s.step}><Txt style={s.sign}>−</Txt></Tap>
          <Slider big label={k.title} value={to(t.value)} min={to(k.min)} max={to(k.max)} rest={to(k.rest)} from={to(k.rest)} text={k.show(t.value)} color={color} onChange={(x) => put(back(x), true)} onDone={(x) => put(back(x))} />
          <Tap label="A little more" onPress={() => { engine.feel(); put(t.value + k.step); }} style={s.step}><Txt style={s.sign}>+</Txt></Tap>
        </View></>}
      <Menu pop color={color} title={shaping === 1 ? 'Fade out' : 'Fade in'} onClose={() => setShaping(null)} items={shaping === null ? null : SHAPES.map((x) => ({ label: x.name, note: x.note, icon: x.icon, on: x.id === shapes[shaping], onPress: () => st.turn(t.value, t.second, false, shaping ? [shapes[0], x.id] : [x.id, shapes[1]]) }))} />
      <AskName title={k.title} note={k.ask} numeric action="Set" value={typing} onClose={() => setTyping(null)} onDone={(x) => { const n = Number(x.replace(',', '.').replace('−', '-')); if (Number.isFinite(n)) put(k.read ? k.read(n) : n); else st.say('Please type a number.'); }} />
    </View>
  );
}
const s = StyleSheet.create({
  box: { borderRadius: 24, marginHorizontal: 6, marginBottom: 4, paddingBottom: 6, overflow: 'hidden' }, line: { height: 2 }, top: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, height: 52 }, words: { flex: 1, alignItems: 'center' }, note: { fontSize: 12, color: C.soft, marginTop: 1 },
  done: { width: 40, height: 40, borderRadius: 20, marginHorizontal: 4, backgroundColor: C.brand, alignItems: 'center', justifyContent: 'center' }, value: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12, height: 38 }, number: { fontSize: 22, fontWeight: '800', fontVariant: ['tabular-nums'] },
  quick: { flexDirection: 'row', gap: 6, paddingHorizontal: 14, paddingTop: 2, paddingBottom: 4 }, quickOne: { flex: 1, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: C.chip }, shape: { width: 38, height: 40, alignItems: 'center', justifyContent: 'center', marginRight: -10 },
  chip: { height: 32, borderRadius: 16, paddingHorizontal: 13, justifyContent: 'center', backgroundColor: C.chip }, chipText: { fontSize: 13, fontWeight: '600' }, row: { flexDirection: 'row', alignItems: 'center', paddingLeft: 6, paddingRight: 12, height: 54 }, step: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }, sign: { fontSize: 25, lineHeight: 30 },
  fades: { flexDirection: 'row', alignItems: 'center', paddingLeft: 6, paddingRight: 16 }, fade: { flexDirection: 'row', alignItems: 'center', height: 46 }, fadeText: { width: 54, fontSize: 13, textAlign: 'right', fontVariant: ['tabular-nums'] },
});
