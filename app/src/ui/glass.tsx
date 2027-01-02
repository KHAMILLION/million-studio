// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { memo, useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import { Circle, Path } from 'react-native-svg';

import { studio } from '../studio';

// The mixer is glass over the song. Every track lies on a clear pane of its own
// colour, and its colour is light: a bar on the left, the slim way of the fader,
// the arc of the knob. What is heard glows in the fader itself.

/** How thick a fader is to the finger. What is seen of it is slimmer. */
export const THICK = 24;
const SLIM = 10, IN = (THICK - SLIM) / 2;
/** How loud a track is right now, as light that fills what holds it. */
const Glow = memo(function Glow({ index, color, up, long }: { index: number; color: string; up?: boolean; long: number }) {
  const x = useRef(new Animated.Value(0)).current;
  useEffect(() => studio().onPulse((l) => Animated.timing(x, { toValue: Math.max(0, Math.min(1, ((l[index] ?? 0) - 0.2) / 0.8)), duration: 90, easing: Easing.linear, useNativeDriver: true }).start()), [index, x]);
  const far = x.interpolate({ inputRange: [0, 1], outputRange: up ? [long, 0] : [-long, 0] });
  return <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: color, transform: up ? [{ translateY: far }] : [{ translateX: far }] }]} />;
});
/** A fader: a slim way that is filled up to the level. `share` 0 to 1, `zero` is where 0 dB lies, `level` the track whose loudness shines in it. */
export const Glass = memo(function Glass({ share, zero, color, up, dim, level }: { share: number; zero?: number; color: string; up?: boolean; dim?: boolean; level?: number }) {
  const at = `${Math.max(0, Math.min(1, share)) * 100}%` as const, mark = zero === undefined ? null : (`${zero * 100}%` as const), [long, setLong] = useState(0), shines = level !== undefined;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <View style={[{ position: 'absolute', borderRadius: SLIM / 2, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.16)' }, up ? { top: 0, bottom: 0, left: IN, right: IN } : { left: 0, right: 0, top: IN, bottom: IN }]}>
        <View onLayout={(e) => setLong(up ? e.nativeEvent.layout.height : e.nativeEvent.layout.width)} style={[{ position: 'absolute', overflow: 'hidden' }, up ? { left: 0, right: 0, bottom: 0, height: at } : { left: 0, top: 0, bottom: 0, width: at }]}>
          <View style={[StyleSheet.absoluteFill, { backgroundColor: color, opacity: (shines ? 0.5 : 0.95) * (dim ? 0.7 : 1) }]} />
          {shines && long > 0 && <Glow index={level} color={color} up={up} long={long} />}
        </View>
        {mark && <View style={[{ position: 'absolute', backgroundColor: 'rgba(0,0,0,0.45)' }, up ? { left: 0, right: 0, height: 1.5, bottom: mark } : { top: 0, bottom: 0, width: 1.5, left: mark }]} />}
      </View>
      <View style={[{ position: 'absolute', borderRadius: 3.5, backgroundColor: '#FFFFFF' }, up ? { left: 1, right: 1, height: 7, bottom: at, marginBottom: -3.5 } : { top: 1, bottom: 1, width: 7, left: at, marginLeft: -3.5 }]} />
    </View>
  );
});
const X = 20, Y = 18, R = 12.5, spot = (a: number, r = R) => `${(X + r * Math.sin(a)).toFixed(1)} ${(Y - r * Math.cos(a)).toFixed(1)}`;
/** Left and right as an arc of light that grows out of the middle. `a` is the angle, 0 is up. */
export const Arc = memo(function Arc({ a, color, rest }: { a: number; color: string; rest: string }) {
  const end = (130 * Math.PI) / 180;
  return <>
    <Path d={`M${spot(-end)}A${R} ${R} 0 1 1 ${spot(end)}`} stroke={rest} strokeWidth={4} strokeLinecap="round" fill="none" />
    {Math.abs(a) > 0.02 && <Path d={a > 0 ? `M${spot(0)}A${R} ${R} 0 0 1 ${spot(a)}` : `M${spot(a)}A${R} ${R} 0 0 1 ${spot(0)}`} stroke={color} strokeWidth={4} strokeLinecap="round" fill="none" />}
    <Circle cx={X + R * Math.sin(a)} cy={Y - R * Math.cos(a)} r={3.6} fill="#FFFFFF" />
  </>;
});
/** A small key: flat glass, and full of light while it is on. */
export const Pill = ({ on, tone, children, wide = 30 }: { on: boolean; tone: string; children: ReactNode; wide?: number }) => <View style={[k.pill, { width: wide }, on && { backgroundColor: tone }]}>{children}</View>;
const k = StyleSheet.create({ pill: { height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.13)' } });
