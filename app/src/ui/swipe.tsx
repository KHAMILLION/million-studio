// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, PanResponder, StyleSheet, View, type StyleProp, type ViewInstance, type ViewStyle } from 'react-native';

import { engine } from '../engine';
import { Tap } from './parts';
import { C } from './theme';
import { useScreen } from './screen';

// What a finger expects to work without being told: a menu can be slid along,
// and a page can be pushed aside. Every one of these also has its button.

export interface Pill { id: string; label: string; disabled?: boolean; face: (on: boolean) => ReactNode; style?: StyleProp<ViewStyle> }
/**
 * A row of choices. Tap one, or put the finger anywhere on the row and slide:
 * the mark follows, ticks at each choice and stays where the finger lets go.
 */
export function Pills({ items, value, onPick, style, mark, line, again }: { /** A tap on the chosen one counts as well. */ again?: boolean; items: Pill[]; value: string; onPick: (id: string) => void; style?: StyleProp<ViewStyle>; mark?: StyleProp<ViewStyle>; /** A line under the choice in place of a filled shape. */ line?: boolean }) {
  const places = useRef(new Map<string, [number, number]>()), box = useRef<ViewInstance>(null), left = useRef(0), x = useRef(new Animated.Value(0)).current, w = useRef(new Animated.Value(0)).current, shown = useRef(''), [over, setOver] = useState('');
  const act = useRef({ items, value, onPick, again }); act.current = { items, value, onPick, again };
  const go = (id: string, time = 170) => {
    const at = places.current.get(id);
    if (!at) return;
    // The first time it is simply there.
    if (!shown.current) { x.setValue(at[0]); w.setValue(at[1]); } else Animated.parallel([[x, at[0]] as const, [w, at[1]] as const].map(([v, toValue]) => Animated.spring(v, { toValue, stiffness: 380 * (170 / time), damping: 30, mass: 1, useNativeDriver: false }))).start();
    shown.current = id;
  };
  useEffect(() => { if (value) go(value); else shown.current = ''; }, [value]);
  const hands = useMemo(() => {
    let last = '';
    const under = (page: number) => { const at = page - left.current; let best = '', near = 1e9; for (const i of act.current.items) { const p = places.current.get(i.id); if (!p || i.disabled) continue; const d = Math.max(0, p[0] - at, at - p[0] - p[1]); if (d < near) { near = d; best = i.id; } } return best; };
    const slide = (page: number) => {
      const id = under(page), all = act.current.items.map((i) => places.current.get(i.id)).filter((p): p is [number, number] => !!p), p = places.current.get(id);
      if (!p || !all.length) return;
      const first = all[0][0], end = all[all.length - 1][0] + all[all.length - 1][1];
      x.stopAnimation(); w.stopAnimation(); x.setValue(Math.max(first, Math.min(end - p[1], page - left.current - p[1] / 2))); w.setValue(p[1]); shown.current = id;
      if (id !== last) { if (last) engine.feel(); last = id; setOver(id); }
    };
    return PanResponder.create({
      onMoveShouldSetPanResponderCapture: (_, g) => Math.abs(g.dx) > 7 && Math.abs(g.dx) > Math.abs(g.dy), onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (_, g) => { last = act.current.value; box.current?.measureInWindow((at) => { left.current = at; }); slide(g.moveX || g.x0); },
      onPanResponderMove: (_, g) => slide(g.moveX),
      onPanResponderRelease: () => { setOver(''); if (last && (last !== act.current.value || act.current.again)) act.current.onPick(last); else if (act.current.value) go(act.current.value); else shown.current = ''; },
      onPanResponderTerminate: () => { setOver(''); if (act.current.value) go(act.current.value); },
    }).panHandlers;
  }, []);
  const lit = over || value;
  return (
    <View ref={box} collapsable={false} {...hands} onLayout={() => box.current?.measureInWindow((at) => { left.current = at; })} style={style}>
      {lit !== '' && <Animated.View pointerEvents="none" style={[line ? s.line : s.mark, mark, { left: x, width: w }]} />}
      {items.map((i) => (
        <View key={i.id} onLayout={(e) => { const { x: at, width } = e.nativeEvent.layout; places.current.set(i.id, [at, width]); if (i.id === act.current.value && !over) { shown.current = ''; go(i.id); } }}>
          <Tap label={i.label} on={i.id === lit} disabled={i.disabled} onPress={() => onPick(i.id)} style={i.style}>{i.face(i.id === lit)}</Tap>
        </View>
      ))}
    </View>
  );
}

let kept = false;
/** Around anything inside a page that itself moves sideways, so the page leaves that finger alone. */
export const Sideways = ({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) => <View style={style} onTouchStart={() => { kept = true; }} onTouchEnd={() => { kept = false; }} onTouchCancel={() => { kept = false; }}>{children}</View>;

/** A page that can be pushed aside for the one before or after it. `at` says which one is shown. */
export function Pages({ at, count, onGo, onEdge, children, style }: { at: number; count: number; onGo: (at: number) => void; /** Pushed past the first (-1) or the last (1) one. */ onEdge?: (by: -1 | 1) => void; children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const { width } = useScreen(), x = useRef(new Animated.Value(0)).current, before = useRef(at), act = useRef({ at, count, onGo, onEdge, width }); act.current = { at, count, onGo, onEdge, width };
  const back = () => Animated.timing(x, { toValue: 0, duration: 170, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  // A new page comes in from its own side, also when its button was used.
  useEffect(() => { if (before.current === at) return; const from = at > before.current ? 1 : -1; before.current = at; x.setValue(from * act.current.width * 0.32); back(); }, [at]);
  const hands = useMemo(() => {
    const pull = (dx: number) => { const { at: i, count: n, onEdge: edge } = act.current; return !edge && ((dx > 0 && i <= 0) || (dx < 0 && i >= n - 1)) ? dx * 0.22 : dx; };
    return PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => !kept && Math.abs(g.dx) > 14 && Math.abs(g.dx) > Math.abs(g.dy) * 1.7, onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_, g) => x.setValue(pull(g.dx)),
      onPanResponderRelease: (_, g) => {
        const { at: i, count: n, onGo: go, onEdge: edge, width: wide } = act.current, by = g.dx < -wide * 0.22 || g.vx < -0.45 ? 1 : g.dx > wide * 0.22 || g.vx > 0.45 ? -1 : 0;
        const out = i + by < 0 || i + by >= n;
        if (!by || (out && !edge) || by * g.dx > 0) { back(); return; }
        engine.feel();
        Animated.timing(x, { toValue: -by * wide * 0.6, duration: 90, easing: Easing.in(Easing.quad), useNativeDriver: true }).start(() => { if (out) edge!(by as 1); else go(i + by); setTimeout(() => { if (act.current.at === i) back(); }, 80); });
      },
      onPanResponderTerminate: back,
    }).panHandlers;
  }, []);
  return <View {...hands} style={[s.pages, style]}><Animated.View style={{ flex: 1, transform: [{ translateX: x }], opacity: x.interpolate({ inputRange: [-width * 0.6, 0, width * 0.6], outputRange: [0.25, 1, 0.25], extrapolate: 'clamp' }) }}>{children}</Animated.View></View>;
}

const s = StyleSheet.create({ mark: { position: 'absolute', top: 2, bottom: 2, borderRadius: 24, backgroundColor: C.white }, line: { position: 'absolute', bottom: 0, height: 2, borderRadius: 1, backgroundColor: C.white }, pages: { flex: 1, overflow: 'hidden' } });
