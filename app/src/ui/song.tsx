// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, PanResponder, StyleSheet, View } from 'react-native';

import { Finger, glideCurve } from '../scroll';
import { studio, type Clock } from '../studio';
import { C } from './theme';
import { RATE } from './time';

// How the song moves under the line in the middle. Everything that lies on the
// time of the song uses this: clips, lines, parts and sung notes.

const FAR = 1e9;
/**
 * The song's movement, driven by the phone's graphics side between two looks at
 * the engine. The moving value counts frames, not points, so zooming changes the
 * picture and its place in the same moment and nothing jumps.
 */
export function useSongMotion(scale: number, width: number) {
  const at = useRef(new Animated.Value(0)).current, [centre, setCentre] = useState(0), seen = useRef({ last: 0, centre: 0, glide: null as Clock['glide'] });
  const x = useMemo(() => at.interpolate({ inputRange: [0, FAR], outputRange: [0, -FAR * scale] }), [at, scale]);
  useEffect(() => studio().onTick((c: Clock) => {
    const now = seen.current, to = c.position;
    // What is drawn reaches a whole screen further on both sides, and is renewed long before it runs out.
    if (Math.abs(to - now.centre) * scale > width / 2) { now.centre = (Math.round((to * scale) / (width / 2)) * (width / 2)) / scale; setCentre(now.centre); }
    if (c.glide) {
      // One long movement, handed to the graphics side as a whole, so it stays smooth on any phone.
      if (c.glide !== now.glide) { const { ms, k } = c.glide; now.glide = c.glide; at.stopAnimation(); at.setValue(to); Animated.timing(at, { toValue: c.glide.to, duration: ms, easing: (t) => glideCurve(t, k), useNativeDriver: true }).start(); }
      now.last = to;
      return;
    }
    now.glide = null;
    // While running, aim a little ahead, so the movement never waits.
    // Going back, as at the end of a loop, is a jump and never a slide.
    if (c.mode === 'stopped' || c.hand || to < now.last - 480 || (to - now.last) * scale > width) { at.stopAnimation(); at.setValue(to); }
    else Animated.timing(at, { toValue: to + 0.08 * RATE, duration: 100, easing: Easing.linear, useNativeDriver: true }).start();
    now.last = to;
  }), [scale, width, at]);
  // Points from the start of the song that are worth drawing right now.
  return { x, from: centre * scale - width * 1.5, to: centre * scale + width * 1.5 };
}

/**
 * The line in the middle. It is bright while it is needed to aim: under a
 * finger, while recording, and while a clip is chosen or waits to be pasted.
 * Otherwise it steps back and leaves the song to be seen.
 */
export function Playhead({ left, needed }: { left: number; needed: boolean }) {
  const light = useRef(new Animated.Value(1)).current, need = useRef(needed); need.current = needed;
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null, wait = 0, bright = true;
    const go = (on: boolean) => { if (on === bright) return; bright = on; Animated.timing(light, { toValue: on ? 1 : 0.28, duration: on ? 110 : 600, useNativeDriver: true }).start(); };
    const look = (c: Clock) => {
      const now = need.current || c.hand || !!c.glide || c.mode === 'recording';
      if (now) { if (timer) clearTimeout(timer); timer = null; go(true); return; }
      if (Date.now() - c.touched < 120) { if (timer) clearTimeout(timer); timer = null; go(true); }
      const soon = c.mode === 'playing' ? 700 : 2000;
      if (bright && (!timer || soon < wait)) { if (timer) clearTimeout(timer); wait = soon; timer = setTimeout(() => { timer = null; go(false); }, soon); }
    };
    const stop = studio().onTick(look);
    return () => { stop(); if (timer) clearTimeout(timer); };
  }, [light]);
  useEffect(() => { if (needed) light.setValue(1); studio().nudge(); }, [needed, light]);
  return <Animated.View pointerEvents="none" style={[s.playhead, { left: left - 1, opacity: light }]}><View style={s.dot} /></Animated.View>;
}

/** One finger moves through the song. */
export function useScrub(scale: number) {
  const now = useRef(scale); now.current = scale;
  return useMemo(() => {
    let from = 0, begin = 0;
    const finger = new Finger();
    return PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 5 && Math.abs(g.dx) > Math.abs(g.dy), onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (_, g) => { studio().grab(); finger.reset(); from = studio().clock.position; begin = g.dx; }, onPanResponderMove: (_, g) => { finger.add(g.dx); studio().drag(from - (g.dx - begin) / now.current, finger.speed()); },
      onPanResponderRelease: () => studio().fling(finger.speed()), onPanResponderTerminate: () => studio().letGo(),
    }).panHandlers;
  }, []);
}


const s = StyleSheet.create({ playhead: { position: 'absolute', top: 0, bottom: 0, width: 2, backgroundColor: C.white }, dot: { position: 'absolute', left: -4, top: 0, width: 10, height: 10, borderRadius: 5, backgroundColor: C.white } });
