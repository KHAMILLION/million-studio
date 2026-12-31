// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useMemo, useRef, useState } from 'react';
import { PanResponder, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

import { engine } from '../engine';
import { Num } from './Num';
import { Txt } from './parts';
import { C } from './theme';

const TURN = 270, MARKS = 45;
/** The one control most people need, from nothing to all of it. The finger goes up or to the right for more, and two taps bring back `rest`. */
export function BigKnob({ label, word, rest, size, value, on, onChange, onDone, color = C.brand }: { color?: string; label: string; word: (v: number) => string; rest: number; size: number; value: number; on: boolean; onChange: (v: number) => void; onDone: (v: number) => void }) {
  const [live, setLive] = useState<number | null>(null), act = useRef({ value, rest, onChange, onDone }), hold = useRef({ from: 0, last: 0, tapped: 0 }), at = live ?? value;
  act.current = { value, rest, onChange, onDone };
  const hands = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true, onMoveShouldSetPanResponder: () => true, onPanResponderTerminationRequest: () => false, onShouldBlockNativeResponder: () => true,
    onPanResponderGrant: () => { hold.current.from = hold.current.last = act.current.value; setLive(act.current.value); },
    onPanResponderMove: (_, g) => {
      const v = Math.round(100 * Math.max(0, Math.min(1, hold.current.from + (g.dx - g.dy) / 260))) / 100;
      if (v === hold.current.last) return;
      if (v === 0 || v === 1 || Math.floor(v * 10) !== Math.floor(hold.current.last * 10)) engine.feel();
      hold.current.last = v; setLive(v); act.current.onChange(v);
    },
    onPanResponderRelease: (_, g) => {
      setLive(null);
      if (Math.hypot(g.dx, g.dy) > 3) { act.current.onDone(hold.current.last); return; }
      const now = Date.now(), twice = now - hold.current.tapped < 350; hold.current.tapped = twice ? 0 : now;
      if (twice) { engine.feel(); act.current.onDone(act.current.rest); }
    },
    onPanResponderTerminate: () => { setLive(null); act.current.onDone(hold.current.last); },
  }).panHandlers, []);
  const mid = size / 2, spot = (turn: number, r: number) => { const a = ((turn - 90) * Math.PI) / 180; return `${(mid + r * Math.cos(a)).toFixed(1)} ${(mid + r * Math.sin(a)).toFixed(1)}`; };
  const marks = (lit: boolean) => Array.from({ length: MARKS }, (_, i) => i).filter((i) => (i / (MARKS - 1) <= at + 1e-6 && at > 0) === lit).map((i) => { const turn = -TURN / 2 + (TURN * i) / (MARKS - 1); return `M${spot(turn, mid - 10 - (4 * i) / MARKS)}L${spot(turn, mid - 2)}`; }).join('');
  const turn = -TURN / 2 + TURN * at;
  return (
    <View style={{ alignItems: 'center' }}>
      <View {...hands} accessible accessibilityRole="adjustable" accessibilityLabel={label} accessibilityValue={{ text: `${Math.round(at * 100)}%, ${word(at)}` }} accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]} onAccessibilityAction={(e) => onDone(Math.max(0, Math.min(1, Math.round(100 * (at + (e.nativeEvent.actionName === 'increment' ? 0.05 : -0.05))) / 100)))} style={{ width: size, height: size }}>
        <Svg width={size} height={size} pointerEvents="none">
          <Path d={marks(false)} stroke="#262A26" strokeWidth={3} fill="none" /><Path d={marks(true)} stroke={on ? color : C.faint} strokeWidth={3} fill="none" />
          <Circle cx={mid} cy={mid} r={mid - 24} fill={C.clip} /><Path d={`M${spot(turn, mid - 48)}L${spot(turn, mid - 32)}`} stroke={C.white} strokeWidth={4} strokeLinecap="round" fill="none" />
        </Svg>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, height: 28, marginTop: 2 }}>{on ? <Num plain name={label} show={`${Math.round(at * 100)}%`} text={String(Math.round(at * 100))} note="In percent, from 0 to 100" onSet={(n) => onDone(Math.max(0, Math.min(1, n / 100)))} style={{ fontSize: 17, fontWeight: '800' }} /> : <Txt style={{ fontSize: 17, fontWeight: '800' }}>Off</Txt>}{on && <Txt style={{ fontSize: 14, color: C.soft }}>{word(at)}</Txt>}</View>
    </View>
  );
}
