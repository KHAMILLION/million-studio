// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, StyleSheet, View } from 'react-native';
import Svg, { Line, Path, Rect } from 'react-native-svg';

import { stretches } from '../arrange';
import { engine, type InputKind } from '../engine';
import { useNav } from '../nav';
import { kindOfPart } from '../sections';
import { studio, useStudio } from '../studio';
import { KeptScroll } from '../ui/keep';
import { Bare, Button, Txt, u } from '../ui/parts';
import { C, shade } from '../ui/theme';
import { clockText, RATE } from '../ui/time';
import { useScreen } from '../ui/screen';

// Two looks at loudness: how loud every second of the song is, and how loud a
// voice comes into the microphone.

const Head = ({ title }: { title: string }) => { const nav = useNav(); return <View style={s.top}><Bare icon="back" label="Back" onPress={nav.back} /><Txt style={[u.grow, { fontSize: 19, fontWeight: '700' }]}>{title}</Txt></View>; };
const db = (x: number) => (x <= -99 ? 'Silent' : `${x < 0 ? '−' : ''}${Math.abs(x).toFixed(1)}`);

// ---- Level history ----

const HIGH = 190, FLOOR = -40;
type Levels = NonNullable<Awaited<ReturnType<ReturnType<typeof studio>['levels']>>>;
/** The loudness of a stretch: the middle of what is heard there, without its silence. */
const middle = (list: number[]): number => { const x = list.filter((v) => v > -50); return x.length ? 10 * Math.log10(x.reduce((n, v) => n + 10 ** (v / 10), 0) / x.length) : -100; };
export function LevelHistory() {
  const v = useStudio(), st = studio(), nav = useNav(), p = v.project, w = Math.min(useScreen().width, 560) - 28, [r, setR] = useState<Levels | null>(null), [failed, setFailed] = useState(false), [share, setShare] = useState(0), [at, setAt] = useState(-1);
  useEffect(() => { let here = true; const t = setInterval(() => setShare(engine.exportProgress()), 150); void st.levels().then((x) => { clearInterval(t); if (here) { if (x?.seconds.length) setR(x); else setFailed(true); } }); return () => { here = false; clearInterval(t); }; }, []);
  const list = r?.seconds ?? [], n = list.length, now = useRef({ n, w }); now.current = { n, w };
  const hands = useMemo(() => {
    let begin = 0; const go = (x: number) => { const { n: k, w: wide } = now.current; if (k) setAt((old) => { const i = Math.max(0, Math.min(k - 1, Math.floor((x / wide) * k))); if (i !== old) engine.feel(); return i; }); };
    return PanResponder.create({ onStartShouldSetPanResponder: () => true, onPanResponderTerminationRequest: () => false, onPanResponderGrant: (e) => { begin = e.nativeEvent.locationX; go(begin); }, onPanResponderMove: (_, g) => go(begin + g.dx) }).panHandlers;
  }, []);
  const y = (x: number) => HIGH - 4 - Math.max(0, Math.min(1, (x - FLOOR) / -FLOOR)) * (HIGH - 10), bars = Math.min(n, Math.floor(w / 3)), per = n / Math.max(1, bars), loudest = list.reduce((k, x, i) => (x.lufs > (list[k]?.lufs ?? -200) ? i : k), 0);
  const shape = (key: 'lufs' | 'peakDb') => Array.from({ length: bars }, (_, i) => { const top = Math.max(...list.slice(Math.floor(i * per), Math.max(Math.floor(i * per) + 1, Math.floor((i + 1) * per))).map((x) => x[key])); return top <= FLOOR ? '' : `M${((i + 0.5) * w) / bars} ${HIGH - 4}V${y(top).toFixed(1)}`; }).join('');
  const parts = p.parts?.length ? stretches(p).filter((x) => x.name && x.from < n * RATE).map((x) => ({ ...x, lufs: middle(list.slice(Math.floor(x.from / RATE), Math.ceil(x.to / RATE)).map((q) => q.lufs)) })) : [], best = Math.max(-100, ...parts.map((x) => x.lufs));
  return (
    <View style={u.grow}>
      <Head title="Level history" />
      {!r ? <View style={s.wait}>{failed ? <Txt style={{ color: C.soft }}>There is nothing to hear yet</Txt> : <><View style={s.rail}><View style={{ height: 6, borderRadius: 3, backgroundColor: C.brand, width: `${Math.max(3, share * 100)}%` }} /></View><Txt style={{ color: C.soft }}>Listening to the whole song</Txt></>}</View>
        : <KeptScroll id="screen/levels//" showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 14, paddingBottom: 24, gap: 14 }}>
          <View style={{ height: 46, flexDirection: 'row', alignItems: 'flex-end' }}>{at < 0 ? <Txt style={{ color: C.soft }}>Slide over the picture</Txt> : <><Txt style={[u.grow, { fontSize: 24, fontWeight: '800', fontVariant: ['tabular-nums'] }]}>{clockText(at * RATE, 0)}</Txt><Txt style={s.now}>{`${db(list[at].lufs)} LUFS`}</Txt><Txt style={[s.now, { color: C.soft }]}>{`Peak ${db(list[at].peakDb)}`}</Txt></>}</View>
          <View {...hands} accessible accessibilityLabel="How loud every moment of the song is" style={{ height: HIGH, borderRadius: 16, overflow: 'hidden', backgroundColor: C.card }}>
            <Svg pointerEvents="none" width={w} height={HIGH}>{[-30, -20, -10].map((x) => <Line key={x} x1={0} x2={w} y1={y(x)} y2={y(x)} stroke="#262A26" />)}<Path d={shape('peakDb')} stroke="rgba(255,255,255,0.2)" strokeWidth={Math.max(1.5, w / bars - 1.2)} /><Path d={shape('lufs')} stroke={C.brand} strokeWidth={Math.max(1.5, w / bars - 1.2)} />{at >= 0 && <Rect x={Math.max(0, ((at + 0.5) * w) / n - 1)} y={0} width={2} height={HIGH} fill={C.white} />}</Svg>
            {[-10, -20, -30].map((x) => <Txt key={x} style={{ position: 'absolute', left: 6, top: y(x) - 13, fontSize: 9, fontWeight: '700', color: C.soft }}>{x}</Txt>)}
          </View>
          {parts.length > 0 && <View style={{ height: 24 }}>{parts.map((x) => { const left = (x.from / (n * RATE)) * w, wide = (Math.min(x.to, n * RATE) / (n * RATE)) * w - left - 2, look = shade(kindOfPart(x.name)); return <View key={x.key} style={{ position: 'absolute', left, width: Math.max(2, wide), height: 24, borderRadius: 7, backgroundColor: look.bg, justifyContent: 'center', overflow: 'hidden' }}>{wide > 30 && <Txt lines={1} style={{ fontSize: 11, fontWeight: '700', color: look.ink, paddingHorizontal: 6 }}>{x.name}</Txt>}</View>; })}</View>}
          <View style={s.numbers}>{([['Whole song', `${db(r.lufs)} LUFS`], ['Loudest second', `${db(list[loudest].lufs)} LUFS`], ['Highest peak', `${db(r.peakDb)} dB`]] as const).map(([a, b]) => <View key={a} style={{ flex: 1, alignItems: 'center', gap: 4 }}><Txt lines={1} style={{ fontWeight: '700' }}>{b}</Txt><Txt lines={1} style={{ fontSize: 12, color: C.soft }}>{a}</Txt></View>)}</View>
          {parts.length > 0 && <View style={s.card}>{parts.map((x) => <View key={x.key} accessible accessibilityLabel={`${x.name}, ${db(x.lufs)} LUFS`} style={{ height: 38, flexDirection: 'row', alignItems: 'center', gap: 12 }}><Txt lines={1} style={{ width: 92, fontWeight: '600' }}>{x.name}</Txt><View style={u.grow}><View style={{ height: 8, borderRadius: 4, backgroundColor: x.lufs === best ? C.brand : '#3E5A2B', width: `${Math.max(3, Math.min(1, (x.lufs - FLOOR) / (best - FLOOR || 1)) * 100)}%` }} /></View><Txt style={{ width: 60, textAlign: 'right', color: C.soft, fontVariant: ['tabular-nums'] }}>{db(x.lufs)}</Txt></View>)}</View>}
          <Button label={at < 0 ? 'Go to the loudest second' : 'Go there in the song'} icon="spot" onPress={() => { st.seek((at < 0 ? loudest : at) * RATE); nav.back(); st.set({ mixer: false, tab: 'tracks', panel: '' }); }} />
        </KeptScroll>}
    </View>
  );
}

// ---- Input level ----

const LOOKS = 56, SUNG = -42; // bars on the picture; dB from which it is a voice and not the room
const WORDS = { wait: ['Sing your loudest line', C.white], low: ['Come closer', C.warn], good: ['Good. Stay where you are', C.brand], high: ['Step back a little', C.bad] } as const;
const MIC: Record<InputKind, string> = { phone: 'Microphone of the phone', earphones: 'Microphone of the earphones', usb: 'USB microphone' };
export function InputLevel() {
  const v = useStudio(), st = studio(), w = Math.min(useScreen().width, 560) - 28, [list, setList] = useState<number[]>([]), seen = useRef({ list: [] as number[], top: -120, sung: 0, room: [] as number[] }), [now, setNow] = useState({ top: -120, enough: false, room: -120, on: false });
  useEffect(() => {
    void st.inputLevel(true);
    const t = setInterval(() => {
      const h = st.hear(), c = seen.current; if (!h.on) return;
      const peak = h.peak > 0 ? 20 * Math.log10(h.peak) : -120, level = h.level > 0 ? 20 * Math.log10(h.level) : -120;
      if (peak <= -119 && !c.list.length) return;
      c.list = [...c.list.slice(1 - LOOKS), peak]; c.top = Math.max(c.top, peak); if (peak > SUNG) c.sung++;
      c.room = [...c.room.slice(-150), level];
      // The quiet moments tell how loud the room is.
      const calm = [...c.room].sort((a, b) => a - b)[Math.floor(c.room.length * 0.1)] ?? -120;
      setList(c.list); setNow({ top: c.top, enough: c.sung >= 14, room: c.room.length > 20 ? calm : -120, on: true });
    }, 70);
    return () => { clearInterval(t); void st.inputLevel(false); };
  }, []);
  const word = !now.enough ? 'wait' : now.top > -2 ? 'high' : now.top < -18 ? 'low' : 'good', [text, color] = WORDS[word], place = (x: number) => Math.max(0.02, Math.min(1, (x + 54) / 54)), high = 170, one = w / LOOKS, line = (x: number) => (place(x) * high) / 2;
  const chosen = v.settings.input ?? 'phone';
  return (
    <View style={u.grow}>
      <Head title="Input level" />
      <View style={{ flex: 1, paddingHorizontal: 14, justifyContent: 'center', gap: 26, paddingBottom: 40 }}>
        <Txt style={{ textAlign: 'center', fontSize: 24, fontWeight: '800', color }}>{text}</Txt>
        <View accessible accessibilityLabel={`Loudest moment ${db(now.top)} dB`} style={{ height: high }}>
          {/* The best place for the loudest moment lies between the lines. */}
          {[0, 1].map((k) => <View key={k} style={{ position: 'absolute', left: 0, right: 0, height: line(-2) - line(-18), backgroundColor: 'rgba(102,255,0,0.13)', ...(k ? { top: high / 2 + line(-18) } : { bottom: high / 2 + line(-18) }) }} />)}
          <Svg width={w} height={high}>{list.map((x, i) => <Path key={i} d={`M${(LOOKS - list.length + i + 0.5) * one} ${high / 2 - line(x)}V${high / 2 + line(x)}`} stroke={x > -2 ? C.bad : x > SUNG ? C.brand : '#4A504A'} strokeWidth={Math.max(2, one - 2.4)} strokeLinecap="round" />)}</Svg>
        </View>
        <View style={s.numbers}>{([['Loudest moment', now.top > -119 ? `${db(now.top)} dB` : '-'], ['Your room', now.room <= -119 ? '-' : now.room < -50 ? 'Quiet' : now.room < -38 ? 'A little noise' : 'Noisy']] as const).map(([a, b]) => <View key={a} style={{ flex: 1, alignItems: 'center', gap: 4 }}><Txt lines={1} style={{ fontSize: 17, fontWeight: '700' }}>{b}</Txt><Txt lines={1} style={{ fontSize: 12, color: C.soft }}>{a}</Txt></View>)}</View>
        <Txt style={{ textAlign: 'center', color: C.soft, fontSize: 13 }}>{MIC[chosen]}</Txt>
        <Button label="Once more" icon="undo" disabled={!now.on} onPress={() => { seen.current = { list: [], top: -120, sung: 0, room: seen.current.room }; setList([]); setNow({ ...now, top: -120, enough: false }); }} />
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  top: { height: 52, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center' }, wait: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, paddingBottom: 80 }, rail: { width: 220, height: 6, borderRadius: 3, backgroundColor: '#2C302C', overflow: 'hidden' },
  now: { fontWeight: '700', marginLeft: 14, fontVariant: ['tabular-nums'] }, numbers: { flexDirection: 'row', borderRadius: 20, backgroundColor: C.card, paddingVertical: 16, paddingHorizontal: 8 }, card: { borderRadius: 20, backgroundColor: C.card, paddingHorizontal: 16, paddingVertical: 8 },
});
