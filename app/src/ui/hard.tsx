// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { memo, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';

// The mixer looks a little like a desk of metal and rubber: light comes from
// above, so what stands out is lighter on top, and what lies deeper is dark
// there. Everything keeps the colours of the app.

const hexOf = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
/** A colour closer to white (above 0) or to black (below 0). */
export const lit = (hex: string, by: number): string => `#${hexOf(hex).map((v) => Math.round(by > 0 ? v + (255 - v) * by : v * (1 + by)).toString(16).padStart(2, '0')).join('')}`;

/** The front of a strip: a plate with a lit edge on top and a shadow below. */
export const Plate = memo(function Plate({ color, radius = 0 }: { color: string; radius?: number }) {
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: radius, overflow: 'hidden' }]}>
      <Svg width="100%" height="100%"><Defs><LinearGradient id={`plate${color.slice(1)}`} x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor={lit(color, 0.13)} /><Stop offset="0.12" stopColor={color} /><Stop offset="1" stopColor={lit(color, -0.2)} /></LinearGradient></Defs><Rect width="100%" height="100%" fill={`url(#plate${color.slice(1)})`} /></Svg>
      <View style={{ position: 'absolute', left: 0, right: 0, top: 0, height: 1, backgroundColor: 'rgba(255,255,255,0.38)' }} /><View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 2, backgroundColor: 'rgba(0,0,0,0.42)' }} />
    </View>
  );
});
/** Behind a slider: a slot cut into the plate. */
export const Groove = ({ up }: { up?: boolean }) => <View pointerEvents="none" style={[{ position: 'absolute', borderRadius: 4, backgroundColor: 'rgba(0,0,0,0.55)', borderColor: 'rgba(255,255,255,0.22)' }, up ? { top: 4, bottom: 4, width: 8, borderBottomWidth: 1 } : { left: -4, right: -4, height: 8, borderBottomWidth: 1 }]} />;
/** The cap of a fader, with a line in its middle that shows where it stands. */
export const Cap = memo(function Cap({ up, mark }: { up?: boolean; mark: string }) {
  const W = up ? 32 : 20, H = up ? 20 : 30;
  return (
    <Svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} pointerEvents="none">
      <Defs><LinearGradient id="cap" x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor="#5C625C" /><Stop offset="0.45" stopColor="#343934" /><Stop offset="0.55" stopColor="#292D29" /><Stop offset="1" stopColor="#151815" /></LinearGradient></Defs>
      <Rect x={1} y={2.5} width={W - 2} height={H - 2.5} rx={4.5} fill="#000000" fillOpacity={0.45} />
      <Rect x={1} y={1} width={W - 2} height={H - 3} rx={4.5} fill="url(#cap)" />
      <Path d={`M5 1.7H${W - 5}`} stroke="#FFFFFF" strokeOpacity={0.5} strokeWidth={1} strokeLinecap="round" />
      {up ? <Path d={`M4 5.500H${W - 4}M4 ${H - 7.5}H${W - 4}`} stroke="#000000" strokeOpacity={0.4} strokeWidth={1} /> : <Path d={`M5.500 5V${H - 7}M${W - 5.5} 5V${H - 7}`} stroke="#000000" strokeOpacity={0.4} strokeWidth={1} />}
      <Path d={up ? `M4 ${H / 2 - 0.5}H${W - 4}` : `M${W / 2} 4V${H - 6}`} stroke={mark} strokeWidth={2} strokeLinecap="round" />
    </Svg>
  );
});
/** A round knob that stands out of the plate. `a` is the angle of its pointer, 0 is up. */
export const KnobCap = memo(function KnobCap({ a, x = 20, y = 18, r = 11.5, mark }: { a: number; x?: number; y?: number; r?: number; mark: string }) {
  return <>
    <Defs><LinearGradient id="knob" x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor="#616861" /><Stop offset="0.5" stopColor="#303530" /><Stop offset="1" stopColor="#121512" /></LinearGradient><LinearGradient id="knobTop" x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor="#2B302B" /><Stop offset="1" stopColor="#454B45" /></LinearGradient></Defs>
    <Circle cx={x} cy={y + 1.8} r={r + 0.6} fill="#000000" fillOpacity={0.4} /><Circle cx={x} cy={y} r={r} fill="url(#knob)" /><Circle cx={x} cy={y} r={r * 0.72} fill="url(#knobTop)" />
    <Path d={`M${(x - r * 0.7).toFixed(1)} ${(y - r * 0.66).toFixed(1)}A${r - 0.4} ${r - 0.4} 0 0 1 ${(x + r * 0.7).toFixed(1)} ${(y - r * 0.66).toFixed(1)}`} stroke="#FFFFFF" strokeOpacity={0.5} strokeWidth={0.9} fill="none" strokeLinecap="round" />
    <Path d={`M${(x + r * 0.3 * Math.sin(a)).toFixed(1)} ${(y - r * 0.3 * Math.cos(a)).toFixed(1)}L${(x + r * 0.86 * Math.sin(a)).toFixed(1)} ${(y - r * 0.86 * Math.cos(a)).toFixed(1)}`} stroke={mark} strokeWidth={2.4} strokeLinecap="round" />
  </>;
});
/** A key: it stands out, and is pressed in and lit while it is on. */
export function Key({ on, tone, children, wide = 28 }: { on: boolean; tone: string; children: ReactNode; wide?: number }) {
  return <View style={[k.key, { width: wide }, on ? { backgroundColor: tone, borderTopColor: 'rgba(0,0,0,0.45)', borderBottomColor: 'rgba(255,255,255,0.35)' } : null]}>{children}</View>;
}
const k = StyleSheet.create({ key: { height: 26, borderRadius: 7, alignItems: 'center', justifyContent: 'center', backgroundColor: '#2A2E2A', borderTopWidth: 1, borderBottomWidth: 2, borderTopColor: 'rgba(255,255,255,0.32)', borderBottomColor: 'rgba(0,0,0,0.6)' } });
