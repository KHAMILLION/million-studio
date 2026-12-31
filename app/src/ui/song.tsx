// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, PanResponder, StyleSheet, useWindowDimensions, View, type GestureResponderEvent } from 'react-native';

import { Finger, glideCurve } from '../scroll';
import { studio, useStudio, type Clock } from '../studio';
import { C } from './theme';
import { RATE } from './time';

// How the song moves under the line in the middle. Everything that lies on the
// time of the song uses this: clips, lines, parts and sung notes.

const FAR = 1e9;
/**
 * The song's movement, driven by the phone's graphics side between two looks at
 * the engine. The moving value counts frames, not points.
 *
 * A pinch changes the scale many times a second. The graphics side would then
 * be one picture behind, with the old scale and the new picture, and things
 * would flash. So while two fingers zoom, the place is a plain number that comes
 * with the picture, and with every new scale the movement starts from a new
 * value that already stands at the right place.
 */
export function useSongMotion(scale: number, width: number) {
  const st = studio(), { pinching } = useStudio(), at = useMemo(() => new Animated.Value(st.now()), [scale, pinching, st]), [, again] = useState(0);
  const seen = useRef({ last: 0, centre: st.now(), scale, glide: null as Clock['glide'] }), now = seen.current;
  // What is drawn is always around the place that is seen, also right after the scale changed.
  if (now.scale !== scale) { now.scale = scale; now.centre = st.now(); }
  const moving = useMemo(() => at.interpolate({ inputRange: [0, FAR], outputRange: [0, -FAR * scale] }), [at, scale]);
  useEffect(() => { now.glide = null; return st.onTick((c: Clock) => {
    const to = c.position;
    if (pinching) { now.last = to; if (c.mode !== 'stopped') again((n) => n + 1); return; }
    // What is drawn reaches a whole screen further on both sides, and is renewed long before it runs out.
    if (Math.abs(to - now.centre) * scale > width / 2) { now.centre = to; again((n) => n + 1); }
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
  }); }, [scale, width, at, pinching]);
  // Points from the start of the song that are worth drawing right now.
  return { x: pinching ? -st.now() * scale : moving, from: now.centre * scale - width * 1.5, to: now.centre * scale + width * 1.5 };
}
export const ZOOM = { least: 6, most: 1600 }; // points for a second
/** Two fingers that zoom. The line in the middle stays where it is. */
export class Pinch {
  private spread = 0; private zoom0 = 0; private at = 0;
  static gap = (e: GestureResponderEvent): number => { const t = e.nativeEvent.touches; return t.length > 1 ? Math.hypot(t[0].pageX - t[1].pageX, t[0].pageY - t[1].pageY) : 0; };
  start(gap: number): void { studio().letGo(); this.spread = gap; this.zoom0 = studio().view.zoom; studio().set({ pinching: true }); }
  move(gap: number): void { const t = Date.now(); if (!gap || t - this.at < 24) return; this.at = t; studio().set({ zoom: Math.max(ZOOM.least, Math.min(ZOOM.most, (this.zoom0 * gap) / Math.max(20, this.spread))) }); }
  end(): void { studio().set({ pinching: false }); }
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

/** One finger moves through the song, two zoom. A tap goes to `onTap` with the place in the song. */
export function useScrub(scale: number, onTap?: (frame: number, y: number) => void) {
  const now = useRef({ scale, onTap }), { width } = useWindowDimensions(), middle = useRef(width / 2); now.current = { scale, onTap }; middle.current = width / 2;
  return useMemo(() => {
    let from = 0, begin = 0, mode: '' | 'scrub' | 'pinch' = '', x = 0, y = 0;
    const finger = new Finger(), pinch = new Pinch();
    const end = () => { if (mode === 'pinch') pinch.end(); };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => !!now.current.onTap,
      onMoveShouldSetPanResponder: (e, g) => Pinch.gap(e) > 0 || (Math.abs(g.dx) > 5 && Math.abs(g.dx) > Math.abs(g.dy)), onPanResponderTerminationRequest: () => mode === '',
      onPanResponderGrant: (e, g) => { mode = ''; studio().grab(); finger.reset(); from = studio().clock.position; begin = g.dx; x = e.nativeEvent.pageX; y = e.nativeEvent.locationY; },
      onPanResponderMove: (e, g) => {
        const gap = Pinch.gap(e);
        if (gap && mode !== 'pinch') { mode = 'pinch'; pinch.start(gap); return; }
        if (mode === 'pinch') { pinch.move(gap); return; }
        if (mode === '' && Math.abs(g.dx - begin) < 5) return;
        if (mode === '') { mode = 'scrub'; begin = g.dx; }
        finger.add(g.dx); studio().drag(from - (g.dx - begin) / now.current.scale, finger.speed());
      },
      onPanResponderRelease: (_, g) => {
        if (mode === 'scrub') { studio().fling(finger.speed()); return; }
        end(); studio().letGo();
        if (mode === '' && Math.hypot(g.dx, g.dy) < 12) now.current.onTap?.(from + (x - middle.current) / now.current.scale, y);
      },
      onPanResponderTerminate: () => { end(); studio().letGo(); },
    }).panHandlers;
  }, []);
}

const s = StyleSheet.create({ playhead: { position: 'absolute', top: 0, bottom: 0, width: 2, backgroundColor: C.white }, dot: { position: 'absolute', left: -4, top: 0, width: 10, height: 10, borderRadius: 5, backgroundColor: C.white } });
