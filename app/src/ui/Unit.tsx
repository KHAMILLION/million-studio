// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Image, PanResponder, StyleSheet, View } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

import { EQ_BANDS, placeOf, valueAt, type Knob, type Unit } from '../effects';
import { engine, type Seen } from '../engine';
import type { Effect } from '../format';
import { gentle } from '../scroll';
import { useStudio } from '../studio';
import { DRUM, FADER, GLOW, HORN, HUB, PLATE, REEL, SPOTS, TALL } from './art';
import { Txt } from './parts';
import { dbOf, NOTHING, useSeen } from './seen';
import { C } from './theme';

// A unit as it stands in a studio. Its knobs turn under the finger, and its
// needles, lamps and screens show what the engine is doing to the sound.

type Params = Record<string, number>;
const hex = (s: string, i: number) => parseInt(s.slice(2 * i, 2 * i + 2), 16);
/** The loudest on each side. */
const sidesOf = (s: Seen): [number, number] => { let l = 0, r = 0; for (let i = 0; i < s.sides.length / 4; i++) { l = Math.max(l, Math.abs(hex(s.sides, 2 * i) / 127.5 - 1)); r = Math.max(r, Math.abs(hex(s.sides, 2 * i + 1) / 127.5 - 1)); } return [l, r]; };

// ---- The pictures of what happens ----

/** Follows a value the way a needle does. */
function useGlide(to: number, ms = 110): Animated.Value {
  const v = useRef(new Animated.Value(to)).current;
  useEffect(() => { Animated.timing(v, { toValue: to, duration: ms, easing: Easing.out(Easing.quad), useNativeDriver: true }).start(); }, [to]);
  return v;
}
const SCALE = [[-20, 0], [-10, 0.2], [-7, 0.32], [-5, 0.43], [-3, 0.55], [-1, 0.68], [0, 0.76]];
const onScale = (db: number) => { for (let i = 1; i < SCALE.length; i++) if (db <= SCALE[i][0]) { const [a, x] = SCALE[i - 1], [b, y] = SCALE[i]; return Math.max(0, x + ((db - a) / (b - a)) * (y - x)); } return 0.76; };
function Needle({ W, seen }: { W: number; seen: Seen }) {
  const n = SPOTS.comp.needle![0], [x, y] = n.at, turn = useGlide(onScale(seen.reduction)), long = (n.r + 0.012) * W, short = 0.088 * W;
  return <>
    <Animated.View pointerEvents="none" style={{ position: 'absolute', left: x * W - 1, top: y * W - long, width: 2, height: long * 2, transform: [{ rotate: turn.interpolate({ inputRange: [0, 1], outputRange: ['-50deg', '50deg'] }) }] }}><View style={{ height: long - short, borderRadius: 1, backgroundColor: '#1A0E08' }} /></Animated.View>
    <Txt style={{ position: 'absolute', left: 0.215 * W, top: 0.372 * W, fontSize: W * 0.036, fontWeight: '700', color: '#241A10', fontVariant: ['tabular-nums'] }}>{`${seen.reduction < -0.05 ? seen.reduction.toFixed(1) : '0.0'} dB`}</Txt>
  </>;
}
/** Lamps in a row, lit by number. */
const Bars = memo(function Bars({ W, unit, lit }: { W: number; unit: 'gate' | 'limit' | 'deess'; lit: string }) {
  const paths = useMemo(() => {
    const out = new Map<string, string>();
    SPOTS[unit].bar!.forEach((b, i) => { if (lit[i] !== '1') return; const [x, y] = [b.at[0] - b.w / 2, b.at[1] - b.h / 2].map((v) => v * W), w = b.w * W, h = b.h * W; out.set(b.color, `${out.get(b.color) ?? ''}M${x.toFixed(1)} ${y.toFixed(1)}h${w.toFixed(1)}v${h.toFixed(1)}h${(-w).toFixed(1)}z`); });
    return [...out];
  }, [W, unit, lit]);
  return <Svg width={W} height={W * TALL} style={StyleSheet.absoluteFill} pointerEvents="none">{paths.map(([color, d]) => <Path key={color} d={d} fill={color} />)}</Svg>;
});
function Scope({ W, seen }: { W: number; seen: Seen }) {
  const { at: [x, y], r } = SPOTS.wide.scope![0];
  let d = '';
  const loud = Math.max(0.12, ...sidesOf(seen)), k = (r * W * 0.62) / loud;
  for (let i = 0; i < seen.sides.length / 4; i++) { const a = hex(seen.sides, 2 * i) / 127.5 - 1, b = hex(seen.sides, 2 * i + 1) / 127.5 - 1; d += `${i ? 'L' : 'M'}${(x * W + (b - a) * k * 0.9).toFixed(1)} ${(y * W - (a + b) * k * 0.75).toFixed(1)}`; }
  return <Svg width={W} height={W * TALL} style={StyleSheet.absoluteFill} pointerEvents="none">{d ? <Path d={d} stroke="#F08CFF" strokeWidth={1.6} strokeLinejoin="round" fill="none" /> : <Circle cx={x * W} cy={y * W} r={2.5} fill="#F08CFF" />}</Svg>;
}
function Reels({ W, time, unit }: { W: number; time: number; unit: 'echo' | 'tape' }) {
  const playing = useStudio().mode !== 'stopped', turn = useRef(new Animated.Value(0)).current;
  useEffect(() => { if (!playing) { turn.stopAnimation(); return; } const spin = Animated.loop(Animated.timing(turn, { toValue: 1, duration: Math.max(1400, Math.min(6000, 1400 + time * 5)), easing: Easing.linear, useNativeDriver: true })); spin.start(); return () => spin.stop(); }, [playing, time > 0 ? Math.round(time / 60) : 0]);
  const rotate = turn.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '-360deg'] });
  return <>{SPOTS[unit].reel!.map(({ at: [x, y], r }) => { const size = r * W * 2 * (unit === 'tape' ? 1.25 / 0.84 : 3.4 / 3); return <Animated.Image key={x} source={unit === 'tape' ? HUB : REEL} fadeDuration={0} style={{ position: 'absolute', left: x * W - size / 2, top: y * W - size / 2, width: size, height: size, transform: [{ rotate }] }} />; })}</>;
}
/** The ball goes over the net once for every repeat. */
function Ball({ W, time, on }: { W: number; time: number; on: boolean }) {
  const playing = useStudio().mode !== 'stopped' && on, go = useRef(new Animated.Value(0)).current, b = SPOTS.pingpong.ball![0], r = b.r * W, [x, y] = b.at, each = Math.round(Math.max(160, time) / 10) * 10;
  useEffect(() => {
    if (!playing) { Animated.timing(go, { toValue: 0, duration: 200, useNativeDriver: true }).start(); return; }
    const way = (toValue: number) => Animated.timing(go, { toValue, duration: each, easing: Easing.linear, useNativeDriver: true }), run = Animated.loop(Animated.sequence([way(1), way(0)]));
    run.start(); return () => run.stop();
  }, [playing, each]);
  return <Animated.View style={{ position: 'absolute', left: x * W - r, top: y * W - r, width: 2 * r, height: 2 * r, borderRadius: r, backgroundColor: '#FFB01F', transform: [{ translateX: go.interpolate({ inputRange: [0, 1], outputRange: [0, b.w * W] }) }, { translateY: go.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, -r * 2.2, 0] }) }] }} />;
}
// ---- The rhythm of Milli Taps is drawn by hand ----
const TAPS = 8, TAP_PAD = 0.018;
const tapScreen = () => { const { at: [x, y], w, h } = SPOTS.taps.screen![0]; return { x: x + TAP_PAD, y: y + TAP_PAD * 1.4, w: w - 2 * TAP_PAD, h: h - 2.8 * TAP_PAD }; };
const tapAt = (x: number, y: number): { key: string; value: number } => { const m = tapScreen(), v = Math.max(0, Math.min(1, 1 - (y - m.y) / m.h)); return { key: `tap${1 + Math.max(0, Math.min(TAPS - 1, Math.floor(((x - m.x) / m.w) * TAPS)))}`, value: v < 0.05 ? 0 : Math.round(v * 100) / 100 }; };
const TapBars = memo(function TapBars({ W, p, held }: { W: number; p: Params; held: number }) {
  const m = tapScreen(), wide = (m.w / TAPS) * W, bar = wide * 0.72;
  return <Svg width={W} height={W * TALL} style={StyleSheet.absoluteFill}>{Array.from({ length: TAPS }, (_, i) => { const v = p[`tap${i + 1}`] ?? 0, x = m.x * W + i * wide + (wide - bar) / 2, high = Math.max(3, v * m.h * W), low = (m.y + m.h) * W; return [<Rect key={`${i}b`} x={x} y={m.y * W} width={bar} height={m.h * W} rx={5} fill="rgba(255,255,255,0.07)" />, <Rect key={i} x={x} y={low - high} width={bar} height={high} rx={Math.min(5, high / 2)} fill={held === i ? '#FFFFFF' : v > 0 ? '#9AA6FF' : 'rgba(154,166,255,0.5)'} />]; })}</Svg>;
});
function Glow({ W, unit, value }: { W: number; unit: 'heat' | 'space'; value: number }) {
  const opacity = useGlide(value, 130);
  return <Animated.Image source={GLOW[unit]!} fadeDuration={0} style={{ position: 'absolute', left: 0, top: 0, width: W, height: W * TALL, opacity }} />;
}

/** The horn and the drum turn against each other, and need their time to change speed. */
function Rotors({ W, speed }: { W: number; speed: number }) {
  const playing = useStudio().mode !== 'stopped', horn = useRef(new Animated.Value(0)).current, drum = useRef(new Animated.Value(0)).current, at = useRef([0, 0]);
  useEffect(() => {
    const ids = [horn, drum].map((v, i) => v.addListener(({ value }) => { at.current[i] = value; }));
    const pace = !playing ? 0 : speed === 1 ? 6.7 : speed === 0 ? 0.83 : 0;
    // Each turn is its own move, a little quicker or slower than the one before. At full speed it is shown at a third, which the eye follows.
    let here = true, now = 0;
    const turn = (v: Animated.Value, way: number, heavy: number) => { let mine = now; const step = () => { if (!here) return; mine += (pace * (pace > 2 ? 0.34 : 1) * (way < 0 ? 0.85 : 1) - mine) * heavy; if (mine < 0.02) { setTimeout(step, 200); return; } const from = at.current[way > 0 ? 0 : 1]; Animated.timing(v, { toValue: from + way * 0.25, duration: 250 / mine, easing: Easing.linear, useNativeDriver: true }).start(({ finished }) => { if (finished) step(); }); }; step(); };
    turn(horn, 1, 0.35); turn(drum, -1, 0.18);
    return () => { here = false; horn.stopAnimation(); drum.stopAnimation(); horn.removeListener(ids[0]); drum.removeListener(ids[1]); };
  }, [playing, speed]);
  return <>{SPOTS.rotary.reel!.map(({ at: [x, y], r }, i) => { const size = r * W * 2 * (3.4 / 3.24); return <Animated.Image key={x} source={i ? DRUM : HORN} fadeDuration={0} style={{ position: 'absolute', left: x * W - size / 2, top: y * W - size / 2, width: size, height: size, transform: [{ rotate: (i ? drum : horn).interpolate({ inputRange: [-1000, 1000], outputRange: ['-360000deg', '360000deg'] }) }] }} />; })}</>;
}
/** The sound in three colours: what each band holds on its own. */
function Three({ W, p, seen }: { W: number; p: Params; seen: Seen }) {
  const { at: [x, y], w, h } = SPOTS.bands.screen![0], X = (x + 0.012) * W, Y = (y + 0.012) * W, wide = (w - 0.024) * W, high = (h - 0.024) * W, rows = ['', '', ''], dim = ['', '', ''], N = 24, ROW = 15, a = Math.log(40), b = Math.log(16000);
  for (let i = 0; i < N; i++) {
    const v = seen.bands ? Math.max(hex(seen.bands, 2 * i), hex(seen.bands, 2 * i + 1)) / 255 : 0, hz = Math.exp(a + ((b - a) * (i + 0.5)) / N), k = hz < p.lowHz ? 0 : hz < p.highHz ? 1 : 2, lit = Math.round(Math.max(0, (v - 0.15) / 0.85) * ROW), cw = wide / N, ch = high / ROW;
    for (let j = 0; j < ROW; j++) { const box = `M${(X + i * cw + 0.8).toFixed(1)} ${(Y + high - (j + 1) * ch + 0.8).toFixed(1)}h${(cw - 1.6).toFixed(1)}v${(ch - 1.6).toFixed(1)}h${(1.6 - cw).toFixed(1)}z`; if (j < lit) rows[k] += box; else dim[k] += box; }
  }
  const ink = ['#3D7BFF', '#66FF00', '#FFB01F'];
  return <Svg width={W} height={W * TALL} style={StyleSheet.absoluteFill}>{ink.map((c, i) => [<Path key={`${c}d`} d={dim[i] || 'M0 0'} fill={c} fillOpacity={0.13} />, <Path key={c} d={rows[i] || 'M0 0'} fill={c} />])}</Svg>;
}

// ---- The equaliser draws what it does ----

const LOW = 20, HIGH = 20000, REACH = 21; // dB up and down
const across = (hz: number) => Math.log(hz / LOW) / Math.log(HIGH / LOW), hzAt = (x: number) => LOW * Math.pow(HIGH / LOW, x);
/** How loud a tone leaves the equaliser, by the same formulas as the engine. */
export function eqAt(p: Params, hz: number): number {
  const rate = 48000, w = (2 * Math.PI * hz) / rate, c1 = Math.cos(w), s1 = Math.sin(w), c2 = Math.cos(2 * w), s2 = Math.sin(2 * w);
  const size = (b0: number, b1: number, b2: number, a0: number, a1: number, a2: number) => 10 * Math.log10(((b0 + b1 * c1 + b2 * c2) ** 2 + (b1 * s1 + b2 * s2) ** 2) / ((a0 + a1 * c1 + a2 * c2) ** 2 + (a1 * s1 + a2 * s2) ** 2) + 1e-12);
  const cut = (hz0: number, q: number, high: boolean) => { const o = (2 * Math.PI * hz0) / rate, c = Math.cos(o), al = Math.sin(o) / (2 * q); return high ? size((1 - c) / 2, 1 - c, (1 - c) / 2, 1 + al, -2 * c, 1 - al) : size((1 + c) / 2, -(1 + c), (1 + c) / 2, 1 + al, -2 * c, 1 - al); };
  const bell = (at: number, db: number, q: number) => { if (!db) return 0; const A = 10 ** (db / 40), o = (2 * Math.PI * at) / rate, c = Math.cos(o), al = Math.sin(o) / (2 * q); return size(1 + al * A, -2 * c, 1 - al * A, 1 + al / A, -2 * c, 1 - al / A); };
  const shelf = (at: number, db: number, high: boolean) => { if (!db) return 0; const A = 10 ** (db / 40), o = (2 * Math.PI * at) / rate, c = Math.cos(o), k = 2 * Math.sqrt(A) * (Math.sin(o) / 2) * Math.SQRT2, s = high ? -1 : 1; return size(A * (A + 1 - s * (A - 1) * c + k), s * 2 * A * (A - 1 - s * (A + 1) * c), A * (A + 1 - s * (A - 1) * c - k), A + 1 + s * (A - 1) * c + k, -s * 2 * (A - 1 + s * (A + 1) * c), A + 1 + s * (A - 1) * c - k); };
  const low = p.steep >= 0.5 ? cut(p.lowCutHz, 0.5412, false) + cut(p.lowCutHz, 1.3066, false) : cut(p.lowCutHz, 0.7071, false);
  return low + shelf(p.lowHz, p.lowGainDb, false) + bell(p.midHz, p.midGainDb, p.midQ) + shelf(p.highHz, p.highGainDb, true) + (p.highCutHz < 19900 ? cut(p.highCutHz, 0.7071, true) : 0) + bell(p.aHz, p.aDb, p.aQ) + bell(p.bHz, p.bDb, p.bQ) + bell(p.cHz, p.cDb, p.cQ);
}
const screen = () => { const { at: [x, y], w, h } = SPOTS.eq.screen![0]; return { x, y, w, h }; };
/** Eight places to take hold of, in the order of EQ_BANDS. What does nothing waits on the middle line, small and dark. */
const nodesOf = (p: Params): { hz: number; on: boolean }[] => EQ_BANDS.map((b) => { const at = p[b.hz], on = b.db ? p[b.db] !== 0 : b.n === 1 ? at > 21 : at < 19900; return { hz: b.n === 1 ? Math.max(24, at) : b.n === 5 ? Math.min(17500, at) : b.n === 2 ? at * 0.62 : b.n === 4 ? Math.min(16000, at * 1.5) : at, on }; });
/** Where the handle of a band stands, as shares of the width of the picture. */
const nodeAt = (p: Params, i: number): [number, number] => { const m = screen(), n = nodesOf(p)[i]; return [m.x + across(n.hz) * m.w, m.y + m.h / 2 - (Math.max(-REACH, Math.min(REACH, eqAt(p, n.hz))) / REACH) * (m.h / 2)]; };
function Curve({ W, p, seen, held, band }: { W: number; p: Params; seen: Seen; held: number; /** The band whose knobs stand under the picture. */ band: number }) {
  const { x, y, w, h } = screen(), X = x * W, Y = y * W, wide = w * W, high = h * W, up = (db: number) => Y + high / 2 - (Math.max(-REACH, Math.min(REACH, db)) / REACH) * (high / 2 - 3);
  const line = useMemo(() => { let d = ''; for (let i = 0; i <= 90; i++) d += `${i ? 'L' : 'M'}${(X + (wide * i) / 90).toFixed(1)} ${up(eqAt(p, hzAt(i / 90))).toFixed(1)}`; return d; }, [p, W]);
  let bars = '';
  for (let i = 0; i < seen.bands.length / 2; i++) { const v = hex(seen.bands, i) / 255, a = across(40 * Math.pow(400, i / 48)), b = across(40 * Math.pow(400, (i + 1) / 48)), tall = Math.max(0, (v - 0.12) / 0.88) * high * 0.92; if (tall > 1) bars += `M${(X + a * wide + 0.8).toFixed(1)} ${(Y + high).toFixed(1)}v${(-tall).toFixed(1)}h${((b - a) * wide - 1.6).toFixed(1)}v${tall.toFixed(1)}z`; }
  return (
    <Svg width={W} height={W * TALL} style={StyleSheet.absoluteFill} pointerEvents="none">
      {bars ? <Path d={bars} fill="#2B7A12" /> : null}<Rect x={X} y={up(0) - 0.5} width={wide} height={1} fill="rgba(255,255,255,0.22)" />
      <Path d={line} stroke={C.brand} strokeWidth={2.8} strokeLinejoin="round" fill="none" />
      {nodesOf(p).map((n, i) => { const cx = X + across(n.hz) * wide, cy = up(eqAt(p, n.hz)); return i === held ? <Circle key={i} cx={cx} cy={cy} r={11} fill={C.white} /> : i === band ? <Circle key={i} cx={cx} cy={cy} r={7.5} fill={C.white} stroke="#0B2A03" strokeWidth={2.4} /> : n.on ? <Circle key={i} cx={cx} cy={cy} r={6.5} fill="#0B2A03" stroke={C.white} strokeWidth={2.2} /> : <Circle key={i} cx={cx} cy={cy} r={4.5} fill="#0B1408" stroke="rgba(255,255,255,0.5)" strokeWidth={1.6} />; })}
    </Svg>
  );
}

// ---- The unit ----

const START = -135, TURN = 270;
type Hold = { kind: 'knob' | 'fader'; at: number } | { kind: 'node' | 'taps'; at: number };
/**
 * `onTurn` gets the settings while the finger moves and once more, with `done`,
 * when it lifts. A finger beside the knobs is left to the page.
 */
export function UnitPicture({ unit, effect, W, bpm, band = 0, onBand, onTurn, onSwitch }: { /** The chosen band of the equaliser. */ band?: number; onBand?: (i: number) => void; unit: Unit; effect: Effect; W: number; bpm: number; onTurn: (p: Params, done: boolean) => void; onSwitch: () => void }) {
  const seen = useSeen(), spots = SPOTS[unit.id], [live, setLive] = useState<Params | null>(null), [held, setHeld] = useState<Hold | null>(null);
  const p = live ?? effect.params, on = effect.enabled, set = unit.id === 'gate' ? spots.fader! : spots.knob!;
  const act = useRef({ p: effect.params, unit, W, band, onBand, onTurn, onSwitch }); act.current = { p: effect.params, unit, W, band, onBand, onTurn, onSwitch };
  const hands = useMemo(() => {
    let hold: Hold | null = null, now: Params = {}, place = 0, tick = 0, dx = 0, dy = 0, time = 0, tapped = { at: 0, what: '' }, lamp = -1, page = { x: 0, y: 0 };
    const find = (x: number, y: number): Hold | null => {
      const { unit: q, W: w, p: v } = act.current, s = SPOTS[q.id];
      if (q.id === 'eq') { const m = screen(); if (y < m.y + m.h + 0.02) { let best = -1, near = 0.11; nodesOf(v).forEach((n, i) => { const [nx, ny] = nodeAt(v, i), d = Math.hypot(nx - x, ny - y) * (i === act.current.band ? 0.6 : n.on ? 0.85 : 1); if (d < near) { near = d; best = i; } }); return best < 0 ? null : { kind: 'node', at: best }; } }
      if (q.id === 'taps') { const m = SPOTS.taps.screen![0]; if (y < m.at[1] + m.h + 0.01) return { kind: 'taps', at: Number(tapAt(x, y).key.slice(3)) - 1 }; }
      if (s.fader) { const i = s.fader.findIndex((f) => Math.abs(f.at[0] - x) < 0.085 && y < f.at[1] + 0.07 && y > f.at[1] - f.h - 0.07); return i < 0 ? null : { kind: 'fader', at: i }; }
      let best = -1, near = 1e9; s.knob!.forEach((n, i) => { const d = Math.hypot(n.at[0] - x, n.at[1] - y); if (d < Math.max(n.r * 1.35, 22 / w + n.r) && d / n.r < near) { near = d / n.r; best = i; } });
      return best < 0 ? null : { kind: 'knob', at: best };
    };
    const lampAt = (x: number, y: number) => { const { unit: q } = act.current; if (q.id !== 'motion') return -1; if (Math.hypot(x - 0.5, y - 0.66) < 0.075) return 3; return SPOTS.motion.lamp!.findIndex((l, i) => i < 3 && Math.hypot(l.at[0] - x, l.at[1] + 0.02 - y) < 0.055); };
    const change = (next: Params, done = false) => { now = next; setLive(done ? null : next); act.current.onTurn(next, done); };
    const knob = (): Knob => act.current.unit.knobs[hold!.at];
    const step = (to: number) => { place = Math.max(0, Math.min(1, to)); const t = Math.round(place * 20); if (t !== tick) { tick = t; if (t % 20 === 0 || t % 5 === 0) engine.feel(); } const n = knob(); change({ ...now, [n.key]: valueAt(n, place) }); };
    const draw = (x: number, y: number) => { const w = act.current.W, t = tapAt(x / w, y / w), i = Number(t.key.slice(3)) - 1; if (hold && hold.at !== i) { hold = { kind: 'taps', at: i }; setHeld(hold); engine.feel(); } change({ ...now, [t.key]: t.value }); };
    return PanResponder.create({
      onStartShouldSetPanResponder: (e) => { const { locationX: x, locationY: y } = e.nativeEvent, w = act.current.W; hold = find(x / w, y / w); lamp = hold ? -1 : lampAt(x / w, y / w); return !!hold || lamp >= 0; },
      onPanResponderTerminationRequest: () => false, onShouldBlockNativeResponder: () => true,
      onPanResponderGrant: (e) => {
        now = act.current.p; dx = dy = 0; time = Date.now(); page = { x: e.nativeEvent.locationX, y: e.nativeEvent.locationY };
        if (!hold) return;
        setHeld(hold);
        if (hold.kind === 'node') act.current.onBand?.(hold.at);
        if (hold.kind === 'taps') { engine.feel(); draw(page.x, page.y); return; }
        if (hold.kind !== 'node') { place = placeOf(knob(), now[knob().key]); tick = Math.round(place * 20); }
      },
      onPanResponderMove: (_, g) => {
        if (!hold) return;
        if (hold.kind === 'taps') { draw(page.x + g.dx, page.y + g.dy); return; }
        const w = act.current.W, t = Date.now(), mx = g.dx - dx, my = g.dy - dy;
        if (hold.kind === 'node') {
          if (Math.hypot(g.dx, g.dy) < 3) return;
          const m = screen(), x = Math.max(0, Math.min(1, ((page.x + g.dx) / w - m.x) / m.w)), db = Math.max(-18, Math.min(18, (((m.y + m.h / 2) - (page.y + g.dy) / w) / (m.h / 2)) * REACH));
          const b = EQ_BANDS[hold.at], n = act.current.unit.knobs.find((o) => o.key === b.hz)!, place = b.n === 2 ? hzAt(x) / 0.62 : b.n === 4 ? hzAt(x) / 1.5 : hzAt(x);
          change({ ...now, [b.hz]: Math.max(n.min, Math.min(n.max, b.n === 5 && x > 0.97 ? n.max : place)), ...(b.db ? { [b.db]: Math.abs(db) < 0.35 ? 0 : db } : {}) });
          return;
        }
        if (Math.hypot(g.dx, g.dy) < 3) return;
        // A slow finger moves it finely, as with every slider.
        const way = hold.kind === 'fader' ? -my / (SPOTS.gate.fader![0].h * w) : gentle(mx - my, t - time) / 230;
        dx = g.dx; dy = g.dy; time = t; step(place + way);
      },
      onPanResponderRelease: (_, g) => {
        setHeld(null);
        if (!hold) { if (Math.hypot(g.dx, g.dy) < 12) { engine.feel('press'); if (lamp === 3) act.current.onSwitch(); else change({ ...now, kind: lamp }, true); } return; }
        if (hold.kind === 'taps') { change(now, true); return; }
        const still = Math.hypot(g.dx, g.dy) < 4, what = `${hold.kind}${hold.at}`, t = Date.now(), twice = still && tapped.what === what && t - tapped.at < 350;
        tapped = still && !twice ? { at: t, what } : { at: 0, what: '' };
        if (!still) { change(now, true); return; }
        setLive(null);
        if (!twice) return;
        // Two taps put it back to where it does nothing special.
        engine.feel();
        const all = act.current.unit.knobs, back: Params = hold.kind !== 'node' ? { [knob().key]: knob().rest } : Object.fromEntries([EQ_BANDS[hold.at].hz, EQ_BANDS[hold.at].db, EQ_BANDS[hold.at].q].flatMap((key) => (key ? [[key, all.find((n) => n.key === key)!.rest]] : [])));
        change({ ...now, ...back }, true);
      },
      onPanResponderTerminate: () => { setHeld(null); if (hold) change(now, true); },
    }).panHandlers;
  }, []);

  const loud = Math.max(0, Math.min(1, (dbOf(seen.peak) + 42) / 40)), mine = held && held.kind !== 'node' && held.kind !== 'taps' ? unit.knobs[held.at] : null;
  const lit = (() => {
    if (!on) return '';
    if (unit.id === 'gate') { const n = Math.round(((dbOf(seen.peak) + 60) / 60) * 18); return Array.from({ length: 18 }, (_, i) => (i < n ? 1 : 0)).join(''); }
    if (unit.id === 'limit') { const rows = sidesOf(seen).map((v) => Math.round(((dbOf(v) + 48) / 48) * 38)); return Array.from({ length: 76 }, (_, i) => (i % 38 < rows[i < 38 ? 0 : 1] ? 1 : 0)).join(''); }
    if (unit.id === 'deess') { const n = Math.min(13, Math.max(0, -seen.reduction) * (13 / Math.max(4, p.rangeDb))); return Array.from({ length: 26 }, (_, i) => (Math.abs(i - 12.5) < n ? 1 : 0)).join(''); }
    return '';
  })();
  const spot = mine ? set[held!.at] : null;
  return (
    <View {...hands} accessible accessibilityLabel={`${unit.name}, ${unit.kind}`} style={{ width: W, height: W * TALL }}>
      <Image source={PLATE[unit.id]} fadeDuration={0} style={{ width: W, height: W * TALL }} />
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        {unit.id === 'heat' && <Glow W={W} unit="heat" value={on ? 0.2 + 0.8 * p.mix * (0.35 + 0.65 * p.drive) * (0.4 + 0.6 * loud) : 0} />}
        {unit.id === 'space' && <Glow W={W} unit="space" value={on ? loud * (0.35 + p.mix) : 0} />}
        {unit.id === 'comp' && <Needle W={W} seen={on ? seen : NOTHING} />}
        {lit.includes('1') && <Bars W={W} unit={unit.id as 'gate'} lit={lit} />}
        {unit.id === 'wide' && <Scope W={W} seen={on ? seen : NOTHING} />}
        {(unit.id === 'echo' || unit.id === 'tape') && <Reels unit={unit.id} W={W} time={on ? p.timeMs : 9000} />}
        {unit.id === 'pingpong' && <Ball W={W} time={p.timeMs} on={on} />}
        {unit.id === 'taps' && <TapBars W={W} p={p} held={held?.kind === 'taps' ? held.at : -1} />}
        {unit.id === 'eq' && <Curve W={W} p={p} seen={on ? seen : NOTHING} held={held?.kind === 'node' ? held.at : -1} band={band} />}
        {unit.id === 'bands' && <Three W={W} p={p} seen={on ? seen : NOTHING} />}
        {unit.id === 'rotary' && <Rotors W={W} speed={on ? Math.round(p.speed) : 2} />}
        {spots.ring && <Rings W={W} unit={unit} p={p} on={on} />}
        {unit.id !== 'gate' && spots.knob!.map((n, i) => unit.knobs[i] && <Pointer key={i} W={W} n={n} at={placeOf(unit.knobs[i], p[unit.knobs[i].key])} />)}
        {spots.fader?.map((f, i) => { const w = 0.136 * W, h = w * (1.8 / 1.4); return <Image key={i} source={FADER} fadeDuration={0} style={{ position: 'absolute', left: f.at[0] * W - w / 2, top: (f.at[1] - f.h * placeOf(unit.knobs[i], p[unit.knobs[i].key])) * W - h / 2, width: w, height: h }} />; })}
        <Lamps W={W} unit={unit} on={on} kind={Math.round(p.kind ?? 0)} />
        {mine && spot && <View style={[s.value, { left: Math.max(4, Math.min(W - 92, spot.at[0] * W - 44)), top: Math.max(2, (held!.kind === 'fader' ? spot.at[1] - (spot as { h: number }).h * placeOf(mine, p[mine.key]) - 0.085 : spot.at[1] - (spot as { r: number }).r) * W - 44) }]}><Txt style={s.valueText} lines={1}>{mine.key === 'timeMs' && bpm ? mine.show(p.timeMs) : mine.show(p[mine.key])}</Txt></View>}
      </View>
    </View>
  );
}
const Pointer = memo(function Pointer({ W, n, at }: { W: number; n: { at: [number, number]; r: number; a: number; b: number; w: number; color: string }; at: number }) {
  const r = n.r * W, wide = Math.max(2.2, n.w * W);
  return <View style={{ position: 'absolute', left: n.at[0] * W - r, top: n.at[1] * W - r, width: 2 * r, height: 2 * r, alignItems: 'center', transform: [{ rotate: `${START + TURN * at}deg` }] }}><View style={{ marginTop: r * (1 - n.b), width: wide, height: r * (n.b - n.a), borderRadius: wide / 2, backgroundColor: n.color }} /></View>;
});
function Rings({ W, unit, p, on }: { W: number; unit: Unit; p: Params; on: boolean }) {
  const { ring, knob } = SPOTS[unit.id];
  if (!on) return null;
  return <Svg width={W} height={W * TALL} style={StyleSheet.absoluteFill}>{ring!.map((o, k) => {
    // A ring belongs to the knob it stands around.
    const i = knob!.reduce((best, n, j) => (Math.hypot(n.at[0] - o.at[0], n.at[1] - o.at[1]) < Math.hypot(knob![best].at[0] - o.at[0], knob![best].at[1] - o.at[1]) ? j : best), 0), at = placeOf(unit.knobs[i], p[unit.knobs[i].key]);
    let d = '';
    for (let t = 0; t < o.n; t++) { const v = t / (o.n - 1); if (v > at + 1e-6) break; const a = ((START + TURN * v - 90) * Math.PI) / 180, long = o.l * (t === 0 || t === (o.n - 1) / 2 || t === o.n - 1 ? 1.5 : 1); d += `M${((o.at[0] + o.r * Math.cos(a)) * W).toFixed(1)} ${((o.at[1] + o.r * Math.sin(a)) * W).toFixed(1)}L${((o.at[0] + (o.r + long) * Math.cos(a)) * W).toFixed(1)} ${((o.at[1] + (o.r + long) * Math.sin(a)) * W).toFixed(1)}`; }
    return <Path key={k} d={d} stroke={o.color} strokeWidth={Math.max(2, W * 0.0045)} strokeLinecap="butt" fill="none" />;
  })}</Svg>;
}
const Lamps = memo(function Lamps({ W, unit, on, kind }: { W: number; unit: Unit; on: boolean; kind: number }) {
  const lit = SPOTS[unit.id].lamp!.filter((_, i) => on && (unit.id !== 'motion' || i === 3 || i === kind));
  return <Svg width={W} height={W * TALL} style={StyleSheet.absoluteFill}>{lit.map((l) => { const x = l.at[0] * W, y = l.at[1] * W, r = l.r * W; return [3.2, 2.3, 1.6].map((k, i) => <Circle key={`${x}${i}`} cx={x} cy={y} r={r * k} fill={l.color} fillOpacity={0.1 + i * 0.05} />).concat(<Circle key={`${x}l`} cx={x} cy={y} r={r * 1.02} fill={l.color} />, <Circle key={`${x}h`} cx={x - r * 0.3} cy={y - r * 0.35} r={r * 0.3} fill="#FFFFFF" fillOpacity={0.75} />); })}</Svg>;
});

const s = StyleSheet.create({ value: { position: 'absolute', width: 88, height: 32, borderRadius: 11, backgroundColor: C.white, alignItems: 'center', justifyContent: 'center', elevation: 6 }, valueText: { fontSize: 14, fontWeight: '800', color: C.black, fontVariant: ['tabular-nums'] } });
