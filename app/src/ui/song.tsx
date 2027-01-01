// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useMemo, useRef } from 'react';
import { PanResponder, StyleSheet, type GestureResponderEvent } from 'react-native';

import { Finger } from '../scroll';
import { studio } from '../studio';
import { now, scene } from './scene';
import { SongCanvas } from './SongCanvas';
import { C } from './theme';
import { fingerX, useScreen } from './screen';

// Fingers that move through the song, and the line in the middle. What they
// move is drawn by SongCanvas, which knows the place and the zoom by itself.

export const ZOOM = { least: 6, most: 1600 }; // points for a second
/** Two fingers that zoom. The line in the middle stays where it is. Only the pictures follow while the fingers move; nothing else in the app is drawn again until they let go. */
export class Pinch {
  private spread = 0; private zoom0 = 0;
  static gap = (e: GestureResponderEvent): number => { const t = e.nativeEvent.touches; return t.length > 1 ? Math.hypot(t[0].pageX - t[1].pageX, t[0].pageY - t[1].pageY) : 0; };
  start(gap: number): void { studio().keepPlaying(); studio().letGo(); this.spread = gap; this.zoom0 = studio().view.zoom; }
  move(gap: number): void { if (gap) studio().zoomTo(Math.max(ZOOM.least, Math.min(ZOOM.most, (this.zoom0 * gap) / Math.max(20, this.spread)))); }
  end(): void { studio().zoomed(); }
}

/** The line in the middle, over a whole page. It steps back when nothing moves and nobody aims with it. */
export const Playhead = ({ needed, top = true, under = 0 }: { needed: boolean; /** With a round head. */ top?: boolean; /** It begins this much lower, so it touches nothing above it. */ under?: number }) => <SongCanvas style={[StyleSheet.absoluteFill, under > 0 && { top: under }]} scene={scene(now(C.brand, top, needed))} />;

/** One finger moves through the song, two zoom. A tap goes to `onTap` with the place in the song. */
export function useScrub(scale: number, onTap?: (frame: number, y: number) => void) {
  const now = useRef({ scale, onTap }), { width } = useScreen(), middle = useRef(width / 2); now.current = { scale, onTap }; middle.current = width / 2;
  return useMemo(() => {
    let from = 0, begin = 0, mode: '' | 'scrub' | 'pinch' = '', x = 0, y = 0;
    const finger = new Finger(), pinch = new Pinch();
    const end = () => { if (mode === 'pinch') pinch.end(); };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => !!now.current.onTap,
      onMoveShouldSetPanResponder: (e, g) => Pinch.gap(e) > 0 || (Math.abs(g.dx) > 5 && Math.abs(g.dx) > Math.abs(g.dy)), onPanResponderTerminationRequest: () => mode === '',
      onPanResponderGrant: (e, g) => { mode = ''; studio().grab(); finger.reset(); from = studio().clock.position; begin = g.dx; x = fingerX(e); y = e.nativeEvent.locationY; },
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
