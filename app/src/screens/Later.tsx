// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, useWindowDimensions, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg';

import { comingOf, type LaterId } from '../later';
import { useNav } from '../nav';
import { Icon } from '../ui/icons';
import { Bare, Later, Txt, u } from '../ui/parts';
import { C, TRACK_COLORS, tint } from '../ui/theme';

// How the things that come later will look. These are pictures of screens, not
// screens: nothing here can be moved, and each one says so at the top.

const COLOR = Object.fromEntries(TRACK_COLORS) as Record<string, string>, GREEN = COLOR.Green, BLUE = COLOR.Blue, PINK = COLOR.Pink, ORANGE = COLOR.Orange, PURPLE = COLOR.Purple, YELLOW = COLOR.Yellow, TEAL = COLOR.Teal;
/** The same made-up sound every time. */
const sound = (n: number, seed: number): number[] => { let x = seed * 7919 + 17; return Array.from({ length: n }, (_, i) => { x = (x * 48271) % 2147483647; const swell = 0.35 + 0.65 * Math.abs(Math.sin((i / n) * Math.PI * (2 + (seed % 3)))); return Math.max(0.06, (x / 2147483647) * swell); }); };
const bars = (w: number, h: number, seed: number, step = 4) => sound(Math.floor(w / step), seed).map((v, i) => `M${i * step + 2} ${(h / 2 - (v * h) / 2.3).toFixed(1)}V${(h / 2 + (v * h) / 2.3).toFixed(1)}`).join('');
const line = (points: [number, number][]) => points.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('');
const smooth = (points: [number, number][]) => points.map(([x, y], i) => { if (!i) return `M${x} ${y}`; const [a, b] = points[i - 1], m = (a + x) / 2; return `C${m} ${b} ${m} ${y} ${x} ${y}`; }).join('');

const Box = ({ children, style }: { children?: ReactNode; style?: StyleProp<ViewStyle> }) => <View style={[s.box, style]}>{children}</View>;
const Small = ({ children, color = C.soft }: { children: ReactNode; color?: string }) => <Txt lines={1} style={{ fontSize: 12, fontWeight: '600', color }}>{children}</Txt>;
const Chip = ({ label, on, color = C.white }: { label: string; on?: boolean; color?: string }) => <View style={[s.chip, on && { backgroundColor: color }]}><Txt lines={1} style={{ fontSize: 13, fontWeight: '600', color: on ? C.ink : C.white }}>{label}</Txt></View>;
const Chips = ({ items, on = 0, color }: { items: string[]; on?: number; color?: string }) => <View style={s.row}>{items.map((x, i) => <Chip key={x} label={x} on={i === on} color={color} />)}</View>;
const Wave = ({ w, h, seed, color, back = true }: { w: number; h: number; seed: number; color: string; back?: boolean }) => <View style={{ width: w, height: h, borderRadius: 9, overflow: 'hidden', backgroundColor: back ? tint(color, 0.2) : 'transparent' }}><Svg width={w} height={h}><Path d={bars(w, h, seed)} stroke={color} strokeWidth={2} strokeLinecap="round" /></Svg></View>;
/** A knob, turned to `at`. */
function Dial({ name, value, at, color = GREEN, size = 58 }: { name: string; value: string; at: number; color?: string; size?: number }) {
  const m = size / 2, spot = (t: number, r: number) => { const a = ((-135 + 270 * t - 90) * Math.PI) / 180; return `${(m + r * Math.cos(a)).toFixed(1)} ${(m + r * Math.sin(a)).toFixed(1)}`; }, arc = (t: number) => `M${spot(0, m - 3)}A${m - 3} ${m - 3} 0 ${t > 0.667 ? 1 : 0} 1 ${spot(t, m - 3)}`;
  return <View style={{ alignItems: 'center', minWidth: size + 10 }}><Svg width={size} height={size}><Path d={arc(1)} stroke="#2C302C" strokeWidth={4} fill="none" strokeLinecap="round" /><Path d={arc(Math.max(0.01, at))} stroke={color} strokeWidth={4} fill="none" strokeLinecap="round" /><Circle cx={m} cy={m} r={m - 10} fill="#242824" /><Path d={`M${spot(at, m - 20)}L${spot(at, m - 12)}`} stroke={C.white} strokeWidth={3} strokeLinecap="round" /></Svg><Small color={C.white}>{name}</Small><Small>{value}</Small></View>;
}
const Bar = ({ name, value, at, color = GREEN }: { name: string; value: string; at: number; color?: string }) => <View style={{ gap: 9 }}><View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><Txt style={{ fontWeight: '600' }}>{name}</Txt><Small>{value}</Small></View><View style={{ height: 4, borderRadius: 2, backgroundColor: '#2C302C' }}><View style={{ width: `${at * 100}%`, height: 4, borderRadius: 2, backgroundColor: color }} /><View style={{ position: 'absolute', left: `${at * 100}%`, top: -7, width: 18, height: 18, borderRadius: 9, marginLeft: -9, backgroundColor: color }} /></View></View>;
/** Eight bars of a piano, with some keys held. */
function Piano({ w, h, down = [] }: { w: number; h: number; down?: number[] }) {
  const white = w / 14, black = [1, 3, 6, 8, 10];
  return <Svg width={w} height={h}>{Array.from({ length: 14 }, (_, i) => <Rect key={i} x={i * white + 1} y={0} width={white - 2} height={h} rx={5} fill={down.includes(i) ? GREEN : '#E8EBE6'} />)}{Array.from({ length: 24 }, (_, n) => n).filter((n) => black.includes(n % 12)).map((n) => { const at = [0, 0.65, 0, 1.65, 0, 0, 3.65, 0, 4.65, 0, 5.65][n % 12] + Math.floor(n / 12) * 7; return <Rect key={`b${n}`} x={at * white} y={0} width={white * 0.7} height={h * 0.6} rx={4} fill="#0B0D0B" />; })}</Svg>;
}

const PAGES: Record<LaterId, (w: number) => ReactNode> = {
  automation: (w) => <>
    <Chips items={['All lines', 'Volume', 'Effects', 'Tuning']} />
    {([['Vocal', 'Volume', GREEN, 3, [[0, 50], [60, 50], [90, 20], [170, 24], [210, 56], [1000, 40]]], ['Vocal', 'Milli Echo, Amount', GREEN, 3, [[0, 70], [120, 70], [150, 14], [190, 14], [200, 70], [1000, 70]]], ['Afro beat', 'Low cut', BLUE, 5, [[0, 74], [80, 62], [200, 18], [1000, 18]]]] as const).map(([track, knob, color, seed, points], i) => { const list = points.map(([x, y]): [number, number] => [Math.min(x, w), y]); return <View key={i} style={{ gap: 6 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color }} /><Txt style={{ fontWeight: '600', flex: 1 }}>{track}</Txt><Chip label={knob} /></View>
      <View style={[s.lane, { height: 84 }]}><Svg width={w} height={84}><Path d={bars(w, 84, seed)} stroke={tint(color, 0.3)} strokeWidth={2} /><Path d={line(list)} stroke={color} strokeWidth={2.4} fill="none" />{list.slice(0, -1).map(([x, y], k) => <Circle key={k} cx={x} cy={y} r={5.5} fill={color} />)}</Svg></View></View>; })}
    <View style={s.big}><View style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: C.brand }} /><Txt style={{ fontWeight: '700' }}>Record my moves</Txt></View>
  </>,
  routing: (w) => { const h = 330, box = (x: number, y: number, label: string, color: string, wide = w * 0.27) => <View key={label} style={[s.node, { left: x, top: y, width: wide, borderLeftColor: color }]}><Small color={C.white}>{label}</Small></View>, wire = (a: number, b: number, c: number, d: number) => smooth([[a, b], [c, d]]), one = w * 0.27, two = w * 0.37, three = w * 0.73; return <>
    <View style={{ height: h }}><Svg width={w} height={h} style={StyleSheet.absoluteFill}>
      {[[20, 62], [74, 62], [128, 62], [182, 200], [236, 200]].map(([y, to], i) => <Path key={i} d={wire(one, y + 18, two, to + 18)} stroke={i < 3 ? GREEN : BLUE} strokeWidth={2} fill="none" />)}
      <Path d={wire(two + one, 80, three, 150)} stroke={GREEN} strokeWidth={2.4} fill="none" /><Path d={wire(two + one, 218, three, 150)} stroke={BLUE} strokeWidth={2.4} fill="none" />
      <Path d={wire(two + one * 0.5, 100, two + one * 0.5, 280)} stroke={PURPLE} strokeWidth={1.6} strokeDasharray={[4, 4]} fill="none" /><Path d={wire(two + one, 298, three, 170)} stroke={PURPLE} strokeWidth={2} fill="none" />
      <Path d={wire(one, 200, one, 254)} stroke={ORANGE} strokeWidth={1.8} strokeDasharray={[3, 4]} fill="none" />
    </Svg>
      {box(0, 20, 'Lead', GREEN)}{box(0, 74, 'Double', GREEN)}{box(0, 128, 'Ad-libs', GREEN)}{box(0, 182, 'Kick', BLUE)}{box(0, 236, 'Bass', BLUE)}
      {box(two, 62, 'Vocals', GREEN)}{box(two, 200, 'Drums, bass', BLUE)}{box(two, 280, 'Echo send', PURPLE)}{box(three, 132, 'Whole song', C.white)}</View>
    <Box><Bar name="Kick pushes the bass down" value="-6 dB" at={0.55} color={ORANGE} /><Bar name="Vocals into the echo" value="24%" at={0.24} color={PURPLE} /></Box></>; },
  align: (w) => <>
    <View style={{ gap: 4 }}><Small color={GREEN}>Lead, the guide</Small><Wave w={w} h={76} seed={4} color={GREEN} /></View>
    <Svg width={w} height={34}>{[0.08, 0.24, 0.41, 0.6, 0.78, 0.92].map((x, i) => <Path key={i} d={`M${x * w} 0L${x * w + [9, -7, 12, -10, 6, 8][i]} 34`} stroke={C.white} strokeWidth={1.4} strokeDasharray={[3, 3]} />)}</Svg>
    <View style={{ gap: 4 }}><Wave w={w} h={76} seed={4} color={PINK} /><Small color={PINK}>Double, moved onto it</Small></View>
    <Box><Bar name="Timing" value="85%" at={0.85} /><Bar name="Pitch" value="40%" at={0.4} /><Bar name="Loudness" value="60%" at={0.6} /></Box><View style={s.big}><Txt style={{ fontWeight: '700' }}>Align 3 doubles</Txt></View></>,
  warp: (w) => <>
    <Chips items={['Beats', 'Voice', 'Whole song', 'Tape']} />
    <View style={[s.lane, { height: 190 }]}><Svg width={w} height={190}>{Array.from({ length: 9 }, (_, i) => <Line key={i} x1={(i * w) / 8} x2={(i * w) / 8} y1={0} y2={190} stroke={i % 4 ? '#23272390' : '#3A403A'} strokeWidth={1.4} />)}<Path d={bars(w, 190, 8)} stroke={GREEN} strokeWidth={2.2} strokeLinecap="round" />{[0.125, 0.29, 0.5, 0.625, 0.86].map((x, i) => <Path key={`m${i}`} d={`M${x * w - 7} 0H${x * w + 7}L${x * w} 11ZM${x * w} 8V190`} fill={i === 2 ? YELLOW : C.white} stroke={i === 2 ? YELLOW : C.white} strokeWidth={1.6} />)}</Svg></View>
    <Box><Bar name="Pull to the grid" value="70%" at={0.7} /><Bar name="Swing" value="54%" at={0.35} /></Box><Chips items={['1/4', '1/8', '1/16', 'Triplets']} on={2} /></>,
  timefx: (w) => <>
    <View style={[s.lane, { height: 190 }]}><Svg width={w} height={190}>{[1, 2, 3].map((i) => <Line key={i} x1={(i * w) / 4} x2={(i * w) / 4} y1={0} y2={190} stroke="#2C302C" strokeWidth={1.2} />)}<Path d={bars(w, 190, 6)} stroke="#26301F" strokeWidth={2.4} /><Path d={line([[0, 20], [w / 2, 20], [w / 2, 60], [w * 0.625, 60], [w * 0.625, 60], [w * 0.75, 60]]) + smooth([[w * 0.75, 60], [w, 176]])} stroke={GREEN} strokeWidth={3} fill="none" /></Svg></View>
    <View style={s.grid}>{['Tape stop', 'Stutter', 'Half speed', 'Backwards', 'Gate', 'Scratch'].map((x, i) => <View key={x} style={[s.tile, { width: (w - 16) / 3 }, i === 0 && { backgroundColor: GREEN }]}><Svg width={54} height={26}><Path d={[smooth([[2, 5], [52, 23]]), 'M4 4V22M12 4V22M20 4V22M34 4V22', line([[2, 20], [52, 6]]), line([[2, 6], [50, 20]]), 'M2 22H12V5H22V22H32V5H42V22H52', smooth([[2, 13], [14, 4], [26, 22], [38, 4], [52, 13]])][i]} stroke={i === 0 ? C.ink : C.white} strokeWidth={2.2} fill="none" strokeLinecap="round" /></Svg><Txt style={{ fontSize: 13, fontWeight: '600', color: i === 0 ? C.ink : C.white }}>{x}</Txt></View>)}</View>
    <Box style={s.dials}><Dial name="Length" value="1 bar" at={0.5} /><Dial name="Smooth" value="20%" at={0.2} /><Dial name="Mix" value="100%" at={1} /></Box></>,
  modulators: (w) => <>
    <Chips items={['Wave', 'Follows the sound', 'Steps', 'Macros']} color={PURPLE} />
    <View style={[s.lane, { height: 130 }]}><Svg width={w} height={130}><Path d={smooth([[0, 65], [w * 0.125, 20], [w * 0.375, 110], [w * 0.625, 20], [w * 0.875, 110], [w, 65]])} stroke={PURPLE} strokeWidth={3} fill="none" /><Circle cx={w * 0.375} cy={110} r={6} fill={C.white} /></Svg></View>
    <Box style={s.dials}><Dial name="Speed" value="1/4" at={0.45} color={PURPLE} /><Dial name="Depth" value="60%" at={0.6} color={PURPLE} /><Dial name="Shape" value="Round" at={0.2} color={PURPLE} /></Box>
    {[['Milli Echo, Amount', '35%', 0.35], ['Milli EQ, High', '3 dB', 0.55], ['Left and right', '20', 0.2]].map(([a, b, c]) => <Box key={a as string}><Bar name={a as string} value={b as string} at={c as number} color={PURPLE} /></Box>)}</>,
  chords: (w) => <>
    <View style={{ flexDirection: 'row', gap: 3 }}>{([['Am', 2, GREEN], ['F', 2, BLUE], ['C', 1, ORANGE], ['G', 1, PINK]] as const).map(([x, long, color]) => <View key={x} style={{ flex: long, height: 58, borderRadius: 12, backgroundColor: color, alignItems: 'center', justifyContent: 'center' }}><Txt style={{ fontSize: 20, fontWeight: '800', color: C.ink }}>{x}</Txt></View>)}</View>
    <Wave w={w} h={64} seed={4} color={GREEN} /><Txt style={s.head}>Chords that fit A minor</Txt>
    <View style={s.grid}>{['Am', 'C', 'Dm', 'Em', 'F', 'G', 'Am7', 'Fmaj7', 'Csus2'].map((x, i) => <View key={x} style={[s.tile, { width: (w - 16) / 3, height: 56 }, i === 4 && { backgroundColor: BLUE }]}><Txt style={{ fontSize: 17, fontWeight: '700', color: i === 4 ? C.ink : C.white }}>{x}</Txt></View>)}</View>
    <Box>{['Harmonies follow the chords', 'Tuning follows the chords'].map((x) => <View key={x} style={{ flexDirection: 'row', alignItems: 'center' }}><Txt style={{ flex: 1, fontWeight: '600' }}>{x}</Txt><View style={s.switch}><View style={s.dot} /></View></View>)}</Box></>,
  snapshots: (w) => <>
    <View style={s.grid}>{([['Loud vocal', GREEN, 1], ['More bass', BLUE, 2], ['For the club', PINK, 5], ['First idea', ORANGE, 7]] as const).map(([x, color, seed], i) => <View key={x} style={[s.tile, { width: (w - 8) / 2, height: 150, justifyContent: 'space-between', paddingVertical: 14 }, i === 0 && { backgroundColor: tint(color, 0.28) }]}><Svg width={w * 0.36} height={78}>{sound(7, seed + 3).map((v, k) => { const x0 = 6 + k * ((w * 0.36 - 12) / 6), y = 66 - v * 56; return <Path key={k} d={`M${x0} 6V72M${x0 - 5} ${y}H${x0 + 5}`} stroke={color} strokeOpacity={0.9} strokeWidth={2.4} strokeLinecap="round" />; })}</Svg><Txt style={{ fontWeight: '700' }}>{x}</Txt></View>)}</View>
    <Box><Txt style={{ fontWeight: '600' }}>What it brings back</Txt><Chips items={['Volume', 'Effects', 'Left, right']} on={-1} /></Box><View style={s.big}><Icon name="plus" size={18} /><Txt style={{ fontWeight: '700' }}>Keep this mix</Txt></View></>,
  suite: (w) => <>
    <Box style={{ padding: 0, overflow: 'hidden' }}><Svg width={w} height={130}>{[0.2, 0.4, 0.6, 0.8].map((x) => <Line key={x} x1={x * w} x2={x * w} y1={0} y2={130} stroke="#262A26" />)}<Path d={smooth([[0, 80], [w * 0.2, 54], [w * 0.42, 76], [w * 0.7, 66], [w, 34]])} stroke={GREEN} strokeWidth={3} fill="none" />{[[0.2, 54], [0.42, 76], [0.7, 66]].map(([x, y]) => <Circle key={x} cx={x * w} cy={y} r={7} fill={GREEN} />)}</Svg></Box>
    <Box style={s.dials}><Dial name="Low glue" value="2 dB" at={0.35} /><Dial name="Mid glue" value="1 dB" at={0.2} /><Dial name="High glue" value="3 dB" at={0.45} /></Box>
    <Box style={s.dials}><Dial name="Width" value="112%" at={0.6} color={BLUE} /><Dial name="Warmth" value="18%" at={0.18} color={ORANGE} /><Dial name="Ceiling" value="-1 dB" at={0.85} color={PINK} /></Box>
    <Box><Bar name="Loudness" value="-11 LUFS" at={0.68} /><Chips items={['Streaming', 'Club', 'Video']} color={GREEN} /></Box></>,
  slicer: (w) => <>
    <View style={{ flexDirection: 'row', gap: 2 }}>{[1.1, 0.7, 1.3, 0.9, 1, 0.6, 1.2, 1].map((long, i) => { const wide = (w - 14) * (long / 7.8), color = [GREEN, BLUE, PINK, ORANGE, PURPLE, YELLOW, TEAL, COLOR.Red][i]; return <Wave key={i} w={wide} h={120} seed={i + 2} color={color} />; })}</View>
    <Chips items={['By beat', 'By hit', 'By hand']} on={1} /><Bar name="How many slices" value="8" at={0.4} />
    <View style={s.grid}>{[GREEN, BLUE, PINK, ORANGE, PURPLE, YELLOW, TEAL, COLOR.Red].map((color, i) => <View key={color} style={[s.tile, { width: (w - 24) / 4, height: (w - 24) / 4, backgroundColor: i === 2 ? color : tint(color, 0.28) }]}><Txt style={{ fontSize: 18, fontWeight: '800', color: i === 2 ? C.ink : color }}>{i + 1}</Txt></View>)}</View><View style={s.big}><Txt style={{ fontWeight: '700' }}>Put the pads on a new track</Txt></View></>,
  arranger: (w) => <>
    {([['Intro', 4, TEAL, 0], ['Verse 1', 16, GREEN, 0], ['Chorus', 8, YELLOW, 1], ['Verse 2', 16, GREEN, 0], ['Chorus', 8, YELLOW, 0], ['Bridge', 8, PURPLE, 0], ['Outro', 4, TEAL, 0]] as const).map(([x, long, color, up], i) => <View key={i} style={[{ flexDirection: 'row', alignItems: 'center', height: 58, borderRadius: 16, backgroundColor: C.card, paddingRight: 14, gap: 12, overflow: 'hidden' }, up ? { transform: [{ translateX: 14 }, { scale: 1.02 }], backgroundColor: '#262B26' } : null]}><View style={{ width: 8, height: 58, backgroundColor: color }} /><View style={{ width: 84 }}><Txt style={{ fontWeight: '700' }}>{x}</Txt><Small>{`${long} bars`}</Small></View><Wave w={Math.max(20, (w - 170) * (long / 16))} h={34} seed={i + 1} color={color} back={false} /><View style={u.grow} /><Icon name="sort" size={18} color={C.soft} /></View>)}</>,
  drums: (w) => { const pad = (w - 24) / 4, names = ['Kick', 'Snare', 'Clap', 'Rim', 'Hat', 'Open hat', 'Shaker', 'Ride', 'Log drum', 'Conga', 'Talking', 'Tom', 'Crash', 'Perc', 'Vox', 'FX'], colors = [GREEN, YELLOW, ORANGE, BLUE]; return <>
    <View style={s.grid}>{names.map((x, i) => { const color = colors[Math.floor(i / 4)], on = i === 0 || i === 4; return <View key={x} style={[s.tile, { width: pad, height: pad * 0.86, backgroundColor: on ? color : tint(color, 0.26) }]}><Txt lines={1} style={{ fontSize: 12, fontWeight: '700', color: on ? C.ink : color }}>{x}</Txt></View>; })}</View>
    <Box style={{ gap: 7, padding: 12 }}>{([['Kick', '1000001010000010', GREEN], ['Clap', '0000100000001000', ORANGE], ['Hat', '1011101110111011', YELLOW], ['Shaker', '0101010101010101', BLUE]] as const).map(([x, steps, color]) => <View key={x} style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}><View style={{ width: 48 }}><Small>{x}</Small></View>{[...steps].map((n, i) => <View key={i} style={{ flex: 1, height: 26, borderRadius: 5, marginLeft: i && i % 4 === 0 ? 4 : 0, backgroundColor: n === '1' ? color : '#262A26' }} />)}</View>)}</Box>
    <View style={{ flexDirection: 'row', gap: 10 }}><View style={u.grow}><Bar name="Swing" value="56%" at={0.4} /></View><View style={u.grow}><Bar name="Punch" value="30%" at={0.3} /></View></View><Box style={{ flexDirection: 'row', alignItems: 'center' }}><Txt style={{ flex: 1, fontWeight: '600' }}>Each drum on its own track</Txt><View style={s.switch}><View style={s.dot} /></View></Box></>; },
  instrument: (w) => <>
    <Chips items={['Synth', 'Keys', 'Bass', 'Sampler']} color={GREEN} />
    <Box style={{ flexDirection: 'row', alignItems: 'center' }}><Icon name="back" size={18} /><View style={{ flex: 1, alignItems: 'center' }}><Txt style={{ fontSize: 17, fontWeight: '800' }}>Lagos pluck</Txt><Small>Milli Synth</Small></View><Icon name="right" size={18} /></Box>
    <Box style={{ padding: 0, overflow: 'hidden' }}><Svg width={w} height={96}><Path d={smooth([[0, 48], [w / 8, 14], [(3 * w) / 8, 82], [(5 * w) / 8, 14], [(7 * w) / 8, 82], [w, 48]])} stroke={GREEN} strokeWidth={3} fill="none" /></Svg></Box>
    <Box style={s.dials}><Dial size={50} name="Cutoff" value="4.2 kHz" at={0.62} /><Dial size={50} name="Attack" value="4 ms" at={0.1} /><Dial size={50} name="Release" value="320 ms" at={0.45} /><Dial size={50} name="Space" value="18%" at={0.18} /></Box><Piano w={w} h={150} down={[0, 2, 4]} /></>,
  roll: (w) => { const h = 300, rows = 15, row = h / rows, notes = [[0, 9, 2], [2, 7, 1], [3, 6, 1.5], [4.5, 4, 2], [6.5, 6, 1], [0, 13, 4], [4, 11, 4]]; return <>
    <Chips items={['Draw', 'Choose', 'Length', 'Loudness']} color={GREEN} />
    <View style={[s.lane, { height: h }]}><Svg width={w} height={h}>{Array.from({ length: rows }, (_, i) => <Rect key={i} x={0} y={i * row} width={w} height={row - 1} fill={[1, 3, 6, 8, 10, 13].includes(i) ? '#0C0E0C' : '#151815'} />)}{Array.from({ length: 9 }, (_, i) => <Line key={`l${i}`} x1={34 + (i * (w - 34)) / 8} x2={34 + (i * (w - 34)) / 8} y1={0} y2={h} stroke={i % 4 ? '#232723' : '#3A403A'} />)}{Array.from({ length: rows }, (_, i) => <Rect key={`k${i}`} x={0} y={i * row} width={30} height={row - 1} rx={3} fill={[1, 3, 6, 8, 10, 13].includes(i) ? '#0B0D0B' : '#D7DBD5'} />)}{notes.map(([x, y, long], i) => <Rect key={`n${i}`} x={35 + (x * (w - 34)) / 8} y={y * row + 1} width={(long * (w - 34)) / 8 - 3} height={row - 3} rx={4} fill={i === 2 ? C.white : GREEN} />)}</Svg></View>
    <View style={[s.lane, { height: 70 }]}><Svg width={w} height={70}>{notes.map(([x, , ], i) => <Path key={i} d={`M${40 + (x * (w - 34)) / 8} 66V${18 + i * 5}`} stroke={GREEN} strokeWidth={5} strokeLinecap="round" />)}</Svg></View><Small>Loudness of each note</Small></>; },
  library: (w) => <>
    <Box style={{ flexDirection: 'row', alignItems: 'center', gap: 10, height: 46, paddingVertical: 0, borderRadius: 23 }}><Icon name="search" size={18} color={C.soft} /><Txt style={{ color: C.soft }}>Search sounds</Txt></Box><Chips items={['All', 'Drums', 'Loops', 'Bass', 'Yours']} color={GREEN} />
    {([['Log drum, low', 'One shot', GREEN], ['Shaker 112', 'Loop, 112 BPM', BLUE], ['Clap, wide', 'One shot', ORANGE], ['Guitar pluck, Am', 'Loop, 104 BPM', PINK], ['My ad-lib', 'Yours', PURPLE]] as const).map(([a, b, color], i) => <Box key={a} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 }}><View style={[s.round, { backgroundColor: tint(color, 0.28) }]}><Icon name="play" size={15} color={color} /></View><View style={{ width: w * 0.4 }}><Txt lines={1} style={{ fontWeight: '600' }}>{a}</Txt><Small>{b}</Small></View><Wave w={w * 0.24} h={30} seed={i + 3} color={color} back={false} /></Box>)}</>,
  hearing: () => <>
    <Box style={{ flexDirection: 'row', alignItems: 'center' }}><View style={u.grow}><Txt style={{ fontSize: 17, fontWeight: '700' }}>Hear yourself</Txt><Small>With earphones only</Small></View><View style={s.switch}><View style={s.dot} /></View></Box><Box><Bar name="Your voice" value="-6 dB" at={0.6} /><Bar name="A little room" value="15%" at={0.15} /></Box>
    <View style={{ alignItems: 'center', paddingVertical: 18, gap: 6 }}><Txt style={{ fontSize: 54, fontWeight: '800', color: GREEN }}>9 ms</Txt><Small>An example. Under 12 ms feels natural</Small></View></>,
  calibrate: (w) => <>
    <View style={{ alignItems: 'center', gap: 16, paddingVertical: 10 }}><Txt style={{ fontSize: 22, fontWeight: '800' }}>Sing your loudest line</Txt><Svg width={w} height={150}>{sound(Math.floor(w / 9), 5).map((v, i) => <Path key={i} d={`M${i * 9 + 5} ${75 - v * 62}V${75 + v * 62}`} stroke={v > 0.82 ? C.warn : GREEN} strokeWidth={5} strokeLinecap="round" />)}<Line x1={0} x2={w} y1={18} y2={18} stroke={C.white} strokeWidth={1.4} strokeDasharray={[4, 4]} /><Line x1={0} x2={w} y1={132} y2={132} stroke={C.white} strokeWidth={1.4} strokeDasharray={[4, 4]} /></Svg></View>
    <Box><Bar name="Loudest moment" value="-8 dB" at={0.72} /><Txt style={{ fontWeight: '700', color: GREEN }}>Good. Stay one hand away from the microphone.</Txt></Box></>,
  keyboard: (w) => <>
    <Box style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}><Icon name="keys" size={24} color={GREEN} /><View style={u.grow}><Txt style={{ fontWeight: '700' }}>USB keyboard, 25 keys</Txt><Small>Plugged in</Small></View><View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: GREEN }} /></Box><Piano w={w} h={130} down={[4, 6, 8]} />
    {[['Knob 1', 'Volume of the chosen track'], ['Knob 2', 'Milli Echo, Amount'], ['Pads', 'Drum machine']].map(([a, b]) => <Box key={a} style={{ flexDirection: 'row' }}><Txt style={{ width: 80, fontWeight: '700' }}>{a}</Txt><Txt style={{ color: C.soft, flex: 1 }}>{b}</Txt></Box>)}</>,
  history: (w) => <>
    <View style={[s.lane, { height: 200 }]}><Svg width={w} height={200}>{[50, 100, 150].map((y) => <Line key={y} x1={0} x2={w} y1={y} y2={y} stroke="#262A26" />)}<Path d={`${smooth([[0, 150], [w * 0.12, 120], [w * 0.3, 112], [w * 0.38, 56], [w * 0.55, 62], [w * 0.62, 116], [w * 0.78, 110], [w * 0.85, 48], [w, 90]])}`} stroke={GREEN} strokeWidth={3} fill="none" /><Path d={smooth([[0, 120], [w * 0.12, 90], [w * 0.3, 84], [w * 0.38, 24], [w * 0.55, 30], [w * 0.62, 88], [w * 0.78, 80], [w * 0.85, 18], [w, 60]])} stroke={C.white} strokeOpacity={0.4} strokeWidth={1.6} fill="none" /></Svg></View>
    <View style={{ flexDirection: 'row', gap: 3 }}>{([['Verse', 4, GREEN], ['Chorus', 3, YELLOW], ['Verse', 3, GREEN], ['Chorus', 2, YELLOW]] as const).map(([x, long, color], i) => <View key={i} style={{ flex: long, height: 28, borderRadius: 8, backgroundColor: tint(color, 0.3), alignItems: 'center', justifyContent: 'center' }}><Small color={color}>{x}</Small></View>)}</View>
    <Box style={s.dials}>{[['Whole song', '-11.8 LUFS'], ['Loudest part', '-8.9 LUFS'], ['Highest peak', '-1.0 dB']].map(([a, b]) => <View key={a} style={{ alignItems: 'center', gap: 4 }}><Txt style={{ fontWeight: '700' }}>{b}</Txt><Small>{a}</Small></View>)}</Box></>,
};

/** One of the pages above, with a way back. */
export function LaterPage({ id, onBack }: { id: LaterId; onBack: () => void }) {
  const x = comingOf(id)!, w = Math.min(useWindowDimensions().width, 560) - 28;
  return <View style={u.grow}><View style={s.top}><Bare icon="back" label="Back" onPress={onBack} /><Txt lines={1} style={{ fontSize: 18, fontWeight: '700', flexShrink: 1 }}>{x.name}</Txt><Later /></View>
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 14, paddingBottom: 26, gap: 14 }}><Txt style={{ color: C.soft, marginLeft: 4 }}>{`${x.note}. This is a preview.`}</Txt><View pointerEvents="none" accessible accessibilityLabel={`How ${x.name} will look`} style={{ gap: 14 }}>{PAGES[id](w)}</View></ScrollView></View>;
}
/** The same outside the studio, or over it. */
export function LaterScreen({ id }: { id: LaterId }) { const nav = useNav(); return <LaterPage id={id} onBack={nav.back} />; }

const s = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', gap: 9, height: 54, paddingLeft: 4, paddingRight: 16 }, box: { borderRadius: 20, backgroundColor: C.card, padding: 16, gap: 18 }, dials: { flexDirection: 'row', justifyContent: 'space-around', paddingHorizontal: 6 }, lane: { borderRadius: 14, overflow: 'hidden', backgroundColor: '#0D0F0D' },
  chip: { height: 34, borderRadius: 17, paddingHorizontal: 13, justifyContent: 'center', backgroundColor: C.glass }, row: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 }, big: { height: 50, borderRadius: 25, backgroundColor: C.glass, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 }, head: { fontSize: 15, fontWeight: '700', marginLeft: 4 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 }, tile: { height: 76, borderRadius: 16, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center', gap: 6 }, node: { position: 'absolute', height: 36, borderRadius: 9, borderLeftWidth: 4, backgroundColor: '#1C1F1C', justifyContent: 'center', paddingLeft: 8 },
  switch: { width: 46, height: 27, borderRadius: 14, backgroundColor: C.brand }, dot: { position: 'absolute', right: 3, top: 3, width: 21, height: 21, borderRadius: 11, backgroundColor: C.black }, round: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
});
