// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Animated, Easing, PanResponder, StyleSheet, View } from 'react-native';

import { studio } from '../studio';
import { spring, useComing } from './come';
import { C } from './theme';
import { useScreen } from './screen';

// Things that follow the finger: panels slide down and away, the mixer slides
// in and out from the side.

const go = (v: Animated.Value, toValue: number, done?: () => void, duration = 190) => (toValue === 0 ? spring(v, 0, 260) : Animated.timing(v, { toValue, duration, easing: Easing.out(Easing.cubic), useNativeDriver: true })).start(({ finished }) => { if (finished) done?.(); });

const PanelContext = createContext<() => void>(() => {});
/** Slides the panel away. For its close button. */
export const useClosePanel = () => useContext(PanelContext);

/** A panel over the tracks. Pull it down from any place that does not scroll. */
export function SlidePanel({ children, under }: { children: ReactNode; under: ReactNode }) {
  const { height } = useScreen(), y = useRef(new Animated.Value(0)).current, come = useComing(320), [behind, setBehind] = useState(true);
  // The tracks stay visible under it until it has arrived.
  useEffect(() => { const t = setTimeout(() => setBehind(false), 340); return () => clearTimeout(t); }, []);
  const close = useCallback(() => { setBehind(true); go(y, height, () => studio().set({ panel: '' })); }, [y, height]);
  const hands = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) => g.dy > 10 && g.dy > Math.abs(g.dx) * 1.5,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: () => setBehind(true),
    onPanResponderMove: (_, g) => y.setValue(Math.max(0, g.dy)),
    onPanResponderRelease: (_, g) => { if (g.dy > 110 || (g.vy > 0.6 && g.dy > 30)) close(); else go(y, 0, () => setBehind(false)); },
    onPanResponderTerminate: () => go(y, 0, () => setBehind(false)),
  }).panHandlers, [y, close]);
  // The tracks are only drawn behind the panel while it moves. That keeps recording light on small phones.
  return (
    <PanelContext.Provider value={close}>
      {behind && <View style={StyleSheet.absoluteFill} pointerEvents="none">{under}</View>}
      <Animated.View {...hands} style={[s.panel, { opacity: come, transform: [{ translateY: Animated.add(y, come.interpolate({ inputRange: [0, 1], outputRange: [-70, 0] })) }] }]}>{children}</Animated.View>
    </PanelContext.Provider>
  );
}

// ---- The mixer ----

const mixerX = new Animated.Value(0);
let pulled = false, covers = false;
const told = new Set<() => void>(), cover = (on: boolean) => { if (on === covers) return; covers = on; told.forEach((f) => f()); };
/** Does the mixer lie over all of the song, and stand still? Then nobody has to draw what is under it again and again. */
export const useCovered = (): boolean => useSyncExternalStore((f) => { told.add(f); return () => { told.delete(f); }; }, () => covers);
/** The studio's side of the gesture: a finger pulls the mixer in from the left. */
export const pullMixer = {
  start: (width: number) => { pulled = true; cover(false); mixerX.setValue(-width); studio().set({ mixer: true, regionId: '' }); },
  move: (dx: number, width: number) => mixerX.setValue(Math.min(0, dx - width)),
  end: (dx: number, vx: number, width: number) => { pulled = false; if (dx > width * 0.25 || vx > 0.5) go(mixerX, 0, () => cover(true)); else go(mixerX, -width, () => studio().set({ mixer: false })); },
};
export function SlideMixer({ children }: { children: ReactNode }) {
  const { width } = useScreen();
  useEffect(() => { if (!pulled) { mixerX.setValue(-width); go(mixerX, 0, () => cover(true)); } return () => cover(false); }, [width]);
  const hands = useMemo(() => PanResponder.create({
    // Sliders and lifted strips keep their own finger; everything else can swipe the mixer away.
    onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 14 && Math.abs(g.dx) > Math.abs(g.dy) * 2,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: () => cover(false),
    onPanResponderMove: (_, g) => mixerX.setValue(g.dx),
    onPanResponderRelease: (_, g) => { if (Math.abs(g.dx) > width * 0.25 || Math.abs(g.vx) > 0.5) go(mixerX, g.dx < 0 ? -width : width, () => studio().set({ mixer: false })); else go(mixerX, 0, () => cover(true)); },
    onPanResponderTerminate: () => go(mixerX, 0, () => cover(true)),
  }).panHandlers, [width]);
  return <Animated.View {...hands} style={[StyleSheet.absoluteFill, { transform: [{ translateX: mixerX }] }]}>{children}</Animated.View>;
}
export const closeMixer = (width: number) => { cover(false); go(mixerX, -width, () => studio().set({ mixer: false })); };

const s = StyleSheet.create({ panel: { ...StyleSheet.absoluteFill, backgroundColor: C.black } });
