// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useEffect, useRef, type ReactNode } from 'react';
import { Animated, Easing, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';

// How everything arrives on the screen: it comes down a little, from top to
// bottom, and fades in on the way. One movement for the whole app.

export const COMING = 280; // ms
export const SOFT = Easing.bezier(0.22, 1, 0.36, 1); // sets off quickly and settles without a stop
/** 0 is not here yet, 1 is in place. */
export function useComing(ms = COMING): Animated.Value {
  const x = useRef(new Animated.Value(0)).current;
  useEffect(() => { Animated.timing(x, { toValue: 1, duration: ms, easing: SOFT, useNativeDriver: true }).start(); }, [x, ms]);
  return x;
}
export const coming = (x: Animated.Value, from = 40) => ({ opacity: x.interpolate({ inputRange: [0, 0.7, 1], outputRange: [0, 1, 1] }), transform: [{ translateY: x.interpolate({ inputRange: [0, 1], outputRange: [-from, 0] }) }] });
/** Puts what is inside on the screen in that way. Give it another key and it comes again. */
export function Come({ children, from, ms, style }: { children: ReactNode; from?: number; ms?: number; style?: StyleProp<ViewStyle> }) {
  const x = useComing(ms);
  return <Animated.View style={[style, coming(x, from)]}>{children}</Animated.View>;
}
/** The dark behind something that lies over the screen. */
export function Shade({ dark }: { dark: number }) { const x = useComing(180); return <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: `rgba(0,0,0,${dark})`, opacity: x }]} />; }
