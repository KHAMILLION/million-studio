// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useContext, useEffect, useRef, type ReactNode } from 'react';
import { Animated, Easing, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';

import { DepthContext, useGlass } from './frost';

// How everything arrives on the screen: it comes down a little, from top to
// bottom, and fades in on the way. One movement for the whole app.

export const COMING = 280; // ms
export const SOFT = Easing.bezier(0.22, 1, 0.36, 1); // sets off quickly and settles without a stop
/** Everything that arrives does so like a thing with a little weight on a soft spring: quick at first, and it settles. `ms` is about how long that takes. */
export const spring = (x: Animated.Value, toValue: number, ms = COMING): Animated.CompositeAnimation => { const k = COMING / ms; return Animated.spring(x, { toValue, stiffness: 340 * k * k, damping: 30 * k, mass: 1, restDisplacementThreshold: 0.002, restSpeedThreshold: 0.02, useNativeDriver: true }); };
/** 0 is not here yet, 1 is in place. */
export function useComing(ms = COMING): Animated.Value {
  const x = useRef(new Animated.Value(0)).current;
  useEffect(() => { spring(x, 1, ms).start(); }, [x, ms]);
  return x;
}
export const coming = (x: Animated.Value, from = 40) => ({ opacity: x.interpolate({ inputRange: [0, 0.7, 1], outputRange: [0, 1, 1], extrapolate: 'clamp' }), transform: [{ translateY: x.interpolate({ inputRange: [0, 1], outputRange: [-from, 0] }) }] });
/** Puts what is inside on the screen in that way. Give it another key and it comes again. */
export function Come({ children, from, ms, style }: { children: ReactNode; from?: number; ms?: number; style?: StyleProp<ViewStyle> }) {
  const x = useComing(ms);
  return <Animated.View style={[style, coming(x, from)]}>{children}</Animated.View>;
}
/** The dark behind something that lies over the screen. */
export function Shade({ dark }: { dark: number }) {
  const x = useRef(new Animated.Value(0)).current, glass = useGlass(), clear = useContext(DepthContext) === 0 && glass;
  useEffect(() => { Animated.timing(x, { toValue: 1, duration: 180, easing: SOFT, useNativeDriver: true }).start(); }, [x]);
  // Behind glass it is only a little darker, or there would be nothing to see through it.
  return <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: `rgba(0,0,0,${clear ? dark * 0.45 : dark})`, opacity: x }]} />;
}
