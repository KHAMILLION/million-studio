// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { memo, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Circle, Path } from 'react-native-svg';

// The mixer is dark glass. Every track lies on its own pane, and its colour is
// light: a bar on the left, the filling of the fader, the arc of the knob. The
// chosen pane is lit in that colour. No metal, no shadows, no gradients.

export const PANE = '#191C19';
/** How thick a fader is. The whole of it is filled, like a glass. */
export const THICK = 24;
/** A fader: a glass that is filled up to the level. `share` 0 to 1, `zero` is where 0 dB lies. */
export const Glass = memo(function Glass({ share, zero, color, up, dim }: { share: number; zero?: number; color: string; up?: boolean; dim?: boolean }) {
  const at = `${Math.max(0, Math.min(1, share)) * 100}%` as const, mark = zero === undefined ? null : (`${zero * 100}%` as const);
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: THICK / 2, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.10)' }]}>
      <View style={[{ position: 'absolute', backgroundColor: color, opacity: dim ? 0.55 : 1 }, up ? { left: 0, right: 0, bottom: 0, height: at } : { left: 0, top: 0, bottom: 0, width: at }]} />
      {mark && <View style={[{ position: 'absolute', backgroundColor: 'rgba(0,0,0,0.35)' }, up ? { left: 0, right: 0, height: 1.5, bottom: mark } : { top: 0, bottom: 0, width: 1.5, left: mark }]} />}
      <View style={[{ position: 'absolute', borderRadius: 2, backgroundColor: '#FFFFFF' }, up ? { left: 6, right: 6, height: 3, bottom: at, marginBottom: -5 } : { top: 6, bottom: 6, width: 3, left: at, marginLeft: -6 }]} />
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
