// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { memo, useEffect, useMemo, useState } from 'react';
import Svg, { Path } from 'react-native-svg';
import { View } from 'react-native';

import type { AudioClip, Project } from '../format';
import { FRAMES_PER_PEAK, soundShape } from '../storage';

// Waveforms. The engine measures each sound once; here it is only drawn, and
// only the piece that is near the screen, so a long song stays light.

const STEP = 1.5; // points between two places of the outline
const TILE = 240;

/** The loudest value of every slice, of every two slices, every four, and so on. Any stretch of sound is found in a moment, and never misses a short loud sound, so the picture stays the same while zooming. */
type Shape = Uint8Array[];
const ready = new Map<string, Shape>();
function pyramid(text: string): Shape {
  let level = new Uint8Array(text.length >> 1);
  const digit = (i: number) => { const c = text.charCodeAt(i); return c < 58 ? c - 48 : (c | 32) - 87; };
  for (let i = 0; i < level.length; i++) level[i] = digit(2 * i) * 16 + digit(2 * i + 1);
  const all = [level];
  while (level.length > 1) { const half = new Uint8Array((level.length + 1) >> 1); for (let i = 0; i < level.length; i++) if (level[i] > half[i >> 1]) half[i >> 1] = level[i]; all.push(half); level = half; }
  return all;
}
/** How loud it gets between two frames, 0 to 1, as the square root of the level. */
function loudest(shape: Shape, from: number, to: number): number {
  const a = Math.floor(from / FRAMES_PER_PEAK), b = Math.max(a, Math.ceil(to / FRAMES_PER_PEAK) - 1), k = Math.min(shape.length - 1, Math.max(0, 31 - Math.clz32(b - a + 1))), level = shape[k];
  let top = 0;
  for (let i = Math.max(0, a >> k); i <= Math.min(level.length - 1, b >> k); i++) if (level[i] > top) top = level[i];
  return b < 0 ? 0 : top / 255;
}

/** The level at one place, going smoothly from one slice to the next. For when a slice is wider than a point on the screen. */
function between(shape: Shape, frame: number): number {
  const level = shape[0], at = frame / FRAMES_PER_PEAK - 0.5, i = Math.floor(at), x = at - i, v = (k: number) => level[Math.max(0, Math.min(level.length - 1, k))] ?? 0, soft = (1 - Math.cos(Math.PI * x)) / 2;
  return at < -0.5 || at > level.length - 0.5 ? 0 : (v(i) * (1 - soft) + v(i + 1) * soft) / 255;
}
/** The outline of a sound, filled. `level(x)` is 0 to 1, as the square root of how loud it is there. */
export function outline(level: (x: number) => number, width: number, height: number, step = STEP): string {
  const mid = height / 2, room = mid - 3, high: number[] = [], xs: number[] = [];
  // Quiet words are drawn a little higher than they are, so they can be seen. Loud and quiet still keep their order.
  for (let x = 0; ; x = Math.min(width, x + step)) { xs.push(x); high.push(Math.max(0.5, Math.pow(Math.min(1, level(x)), 1.45) * room)); if (x >= width) break; }
  const side = (way: number, i: number) => `${xs[i].toFixed(1)} ${(mid + way * high[i]).toFixed(1)}`;
  let out = `M${side(-1, 0)}`;
  for (let i = 1; i < xs.length; i++) out += `L${side(-1, i)}`;
  for (let i = xs.length - 1; i >= 0; i--) out += `L${side(1, i)}`;
  return `${out}Z`;
}
const Tile = memo(function Tile({ shape, source, scale, x, width, height, color, gain }: { shape: Shape; source: number; scale: number; x: number; width: number; height: number; color: string; gain: number }) {
  const d = useMemo(() => {
    const loud = Math.sqrt(gain), half = STEP / 2 / scale, fine = STEP / scale < FRAMES_PER_PEAK * 1.2;
    return outline((at) => { const f = source + (x + at) / scale; return (fine ? between(shape, f) : loudest(shape, f - half, f + half)) * loud; }, width, height);
  }, [shape, source, scale, x, width, height, gain]);
  return <Svg width={width} height={height} style={{ position: 'absolute', left: x, top: 0 }} pointerEvents="none"><Path d={d} fill={color} /></Svg>;
});

function useShape(p: Project, assetId: string): Shape | null {
  const key = `${p.id}/${assetId}`, [, setSeen] = useState(''), asset = p.assets.find((a) => a.id === assetId), known = ready.get(key);
  // Once worked out, a shape is there from the first moment, so a clip never blinks when it is drawn again.
  useEffect(() => { let here = true; if (asset && !ready.has(key)) soundShape(p, asset).then((s) => { if (!ready.has(key)) ready.set(key, pyramid(s)); if (ready.size > 60) ready.delete(ready.keys().next().value!); if (here) setSeen(key); }, () => {}); return () => { here = false; }; /* the file never changes */ }, [key]);
  return known ?? null;
}

/** The part of one clip between `from` and `to`, both in points from its left edge. */
export const ClipWave = memo(function ClipWave({ project, clip, scale, height, color, from = 0, to = 1e9 }: { project: Project; clip: Pick<AudioClip, 'asset' | 'sourceStartFrame' | 'lengthFrames' | 'gainDb'>; scale: number; height: number; color: string; from?: number; to?: number }) {
  const shape = useShape(project, clip.asset), width = clip.lengthFrames * scale, tiles = [];
  if (shape) for (let x = Math.max(0, Math.floor(from / TILE) * TILE); x < Math.min(width, to); x += TILE)
    tiles.push(<Tile key={x} shape={shape} source={clip.sourceStartFrame} scale={scale} x={x} width={Math.min(TILE, width - x)} height={height} color={color} gain={Math.pow(10, clip.gainDb / 20)} />);
  // Never as wide as the clip: a very wide view is more than some phones can draw.
  return <View style={{ width: 1, height }} pointerEvents="none">{tiles}</View>;
}, (a, b) => a.project.id === b.project.id && a.clip.asset === b.clip.asset && a.clip.sourceStartFrame === b.clip.sourceStartFrame && a.clip.lengthFrames === b.clip.lengthFrames && a.clip.gainDb === b.clip.gainDb && a.scale === b.scale && a.height === b.height && a.color === b.color && a.from === b.from && a.to === b.to);
