// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useEffect, useMemo, useRef } from 'react';
import { Animated, BackHandler, Easing, Modal, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { Come } from './come';
import { Logo } from './Logo';
import { Button, Txt } from './parts';
import { C } from './theme';
import { useScreen } from './screen';

// The screen while a song is exported: the logo, and a sound wave that keeps
// flowing and fills with green as the work goes on. All movement runs on the
// phone's graphics side, so it stays smooth while the engine is busy.

const HIGH = 56;
const WAVE = 150; // points until the wave repeats itself

function wavePath(width: number): string {
  let d = '';
  for (let x = 0; x <= width + WAVE; x += 3) {
    const a = (x / WAVE) * 2 * Math.PI, y = HIGH / 2 + (HIGH / 2 - 4) * (0.62 * Math.sin(2 * a) + 0.38 * Math.sin(3 * a + 0.8)) * (0.72 + 0.28 * Math.cos(a));
    d += `${x ? 'L' : 'M'}${x} ${y.toFixed(1)}`;
  }
  return d;
}

/** `share` runs from 0 to 1. */
export function FlowingWave({ share, width }: { share: number; width: number }) {
  const flow = useRef(new Animated.Value(0)).current, fill = useRef(new Animated.Value(0)).current, d = useMemo(() => wavePath(width), [width]);
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(flow, { toValue: 1, duration: 1500, easing: Easing.linear, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [flow]);
  useEffect(() => { Animated.timing(fill, { toValue: Math.max(0, Math.min(1, share)), duration: 260, easing: Easing.linear, useNativeDriver: true }).start(); }, [share, fill]);
  const line = (color: string) => (
    <Animated.View style={{ width: width + WAVE, height: HIGH, transform: [{ translateX: flow.interpolate({ inputRange: [0, 1], outputRange: [-WAVE, 0] }) }] }}>
      <Svg width={width + WAVE} height={HIGH}><Path d={d} stroke={color} strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" fill="none" /></Svg>
    </Animated.View>
  );
  // A window slides over the green wave while the wave itself stays in place.
  const window = fill.interpolate({ inputRange: [0, 1], outputRange: [-width, 0] }), stay = fill.interpolate({ inputRange: [0, 1], outputRange: [width, 0] });
  return (
    <View style={{ width, height: HIGH, overflow: 'hidden' }} accessible accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round(share * 100) }}>
      {line('#1B4A0C')}
      <Animated.View style={[s.window, { width, transform: [{ translateX: window }] }]}><Animated.View style={{ transform: [{ translateX: stay }] }}>{line(C.brand)}</Animated.View></Animated.View>
    </View>
  );
}

export function Working({ title, note, share, onCancel }: { title: string; note: string; share: number; onCancel?: () => void }) {
  const { width } = useScreen();
  useEffect(() => { const sub = BackHandler.addEventListener('hardwareBackPress', () => { onCancel?.(); return true; }); return () => sub.remove(); }, [onCancel]);
  return (
    <Modal visible transparent animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={onCancel}>
      <Come from={70} ms={340} style={s.screen}>
        <View style={s.middle}>
          <Logo />
          <View style={{ height: 44 }} />
          <FlowingWave share={share} width={Math.min(320, width - 72)} />
          <Txt style={s.percent}>{Math.round(share * 100)}%</Txt>
          <Txt style={s.title}>{title}</Txt><Txt style={s.note}>{note}</Txt>
        </View>
        {onCancel && <Button label="Cancel" onPress={onCancel} style={s.cancel} />}
      </Come>
    </Modal>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.black }, middle: { flex: 1, alignItems: 'center', justifyContent: 'center' }, window: { position: 'absolute', left: 0, top: 0, height: HIGH, overflow: 'hidden' },
  percent: { fontSize: 34, fontWeight: '800', marginTop: 22, fontVariant: ['tabular-nums'] }, title: { fontSize: 17, fontWeight: '600', marginTop: 4 }, note: { color: C.soft, marginTop: 4, minHeight: 20 }, cancel: { marginHorizontal: 24, marginBottom: 64, minHeight: 52 },
});
