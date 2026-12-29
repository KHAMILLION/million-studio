// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';

import { engine } from '../engine';
import { studio } from '../studio';
import { Tap, Txt } from './parts';
import { C } from './theme';

// The level of one track or of the whole song, live. The scale is the one of
// studio meters (IEC 60268-18): the loud part, where it matters, gets the most
// room. A thin line stays at the highest level for a moment, and the red light
// at the end stays on until it is tapped.

const LOW = -60, EVERY = 50, FALL = 1.2, HOLD = 1500; // dB, ms between two looks, dB per look, ms
const POINTS = [[-60, 0], [-50, 0.05], [-40, 0.13], [-30, 0.28], [-20, 0.49], [0, 1]];
/** Where a level stands on the scale, 0 to 1. */
export function meterPlace(db: number): number {
  const i = POINTS.findIndex(([d]) => db <= d);
  if (i === 0) return 0;
  if (i < 0) return 1;
  const [a, x] = POINTS[i - 1], [b, y] = POINTS[i];
  return x + ((db - a) / (b - a)) * (y - x);
}
const toDb = (v: number) => (v > 0 ? 20 * Math.log10(v) : -120);
const MARKS = [-40, -20, -10, -5, 0], HOT = meterPlace(-6);

function Channel({ level, top, wide }: { level: Animated.Value; top: Animated.Value; wide: number }) {
  const move = (v: Animated.Value) => [{ translateX: v.interpolate({ inputRange: [0, 1], outputRange: [0, wide] }) }];
  return (
    <View style={s.channel}>
      <View style={[StyleSheet.absoluteFill, { top: 0.5, bottom: 0.5, backgroundColor: C.brand }]} /><View style={[s.hot, { left: HOT * wide }]} />
      {/* A dark cover slides away from the colours. Only its place changes, so it costs a phone almost nothing. */}
      <Animated.View style={[StyleSheet.absoluteFill, { width: wide + 2, backgroundColor: '#1D201D', transform: move(level) }]} />
      <Animated.View style={[s.top, { transform: move(top) }]} />
    </View>
  );
}

export function Meter({ name }: { name: string }) {
  const [wide, setWide] = useState(0), [over, setOver] = useState(false), [loud, setLoud] = useState('');
  const v = useMemo(() => [0, 1].map(() => ({ level: new Animated.Value(0), top: new Animated.Value(-0.02) })), []), now = useRef([0, 1].map(() => ({ db: -120, top: -120, since: 0 }))), looks = useRef(0);
  useEffect(() => { now.current.forEach((c) => { c.db = c.top = -120; }); setLoud(''); setOver(false); }, [name]);
  useEffect(() => {
    const t = setInterval(() => {
      const mode = studio().view.mode, rest = now.current.every((c) => c.db <= LOW && c.top <= LOW);
      if (mode === 'stopped' && rest) { setLoud(''); return; }
      const l = engine.levels(), at = Date.now();
      [l.left, l.right].forEach((x, i) => {
        const c = now.current[i], db = mode === 'stopped' ? -120 : toDb(x);
        c.db = Math.max(db, c.db - FALL);
        if (db >= c.top) { c.top = db; c.since = at; } else if (at - c.since > HOLD) c.top -= FALL * 2;
        const go = (value: Animated.Value, toValue: number, duration: number) => Animated.timing(value, { toValue, duration, easing: Easing.linear, useNativeDriver: true }).start();
        go(v[i].level, meterPlace(c.db), db >= c.db ? 30 : EVERY + 20);
        go(v[i].top, c.top <= LOW ? -0.02 : meterPlace(c.top) - 0.004, 30);
      });
      setOver(l.over);
      if (++looks.current % 5 === 0) setLoud(mode !== 'stopped' && l.loudness > -70 ? l.loudness.toFixed(1) : '');
    }, EVERY);
    return () => clearInterval(t);
  }, [v]);
  return (
    <View style={s.box}>
      <View style={s.head}><Txt lines={1} style={s.name}>{name}</Txt><Txt style={s.loud}>{loud ? `${loud} LUFS` : 'LUFS'}</Txt></View>
      <View style={s.row}>
        <View style={{ flex: 1, gap: 2 }} onLayout={(e) => setWide(e.nativeEvent.layout.width)}>{wide > 0 && v.map((c, i) => <Channel key={i} level={c.level} top={c.top} wide={wide} />)}</View>
        <Tap label={over ? 'Too loud. Tap to put the light out' : 'Not too loud'} onPress={() => { engine.clearOver(); setOver(false); }} style={[s.light, over && { backgroundColor: C.bad }]} />
      </View>
      <View style={s.scale}>{MARKS.map((d) => <Txt key={d} style={[s.mark, { left: meterPlace(d) * wide - 12 }]}>{d}</Txt>)}</View>
    </View>
  );
}

const s = StyleSheet.create({
  box: { paddingHorizontal: 16, paddingBottom: 6 }, head: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }, name: { flex: 1, fontSize: 11, fontWeight: '600', color: C.soft }, loud: { fontSize: 11, color: C.soft, fontVariant: ['tabular-nums'] },
  row: { flexDirection: 'row', gap: 4 }, channel: { height: 6, borderRadius: 1.5, overflow: 'hidden', backgroundColor: '#1D201D' }, hot: { position: 'absolute', top: 0.5, bottom: 0.5, right: 0, backgroundColor: C.warn }, top: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 2, backgroundColor: C.white }, light: { width: 12, height: 14, borderRadius: 3, backgroundColor: '#3A1B1B' },
  scale: { height: 13, marginTop: 2 }, mark: { position: 'absolute', width: 24, textAlign: 'center', fontSize: 9, color: C.faint, fontVariant: ['tabular-nums'] },
});
