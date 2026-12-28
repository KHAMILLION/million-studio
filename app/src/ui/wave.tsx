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

const STEP = 4; // points between two lines
const TILE = 240;

function peakBetween(shape: string, from: number, to: number): number {
  const count = shape.length >> 1, a = Math.max(0, Math.floor(from / FRAMES_PER_PEAK)), b = Math.min(count - 1, Math.max(a, Math.ceil(to / FRAMES_PER_PEAK) - 1));
  let top = 0;
  for (let i = a, by = Math.max(1, Math.floor((b - a) / 8)); i <= b; i += by) top = Math.max(top, parseInt(shape.slice(i * 2, i * 2 + 2), 16));
  return top / 255;
}

const Tile = memo(function Tile({ shape, source, scale, x, width, height, color, gain }: { shape: string; source: number; scale: number; x: number; width: number; height: number; color: string; gain: number }) {
  const d = useMemo(() => {
    let out = '';
    const mid = height / 2;
    for (let at = STEP / 2; at < width; at += STEP) {
      const f = source + (x + at) / scale, h = Math.max(0.8, Math.min(1, Math.sqrt(peakBetween(shape, f - STEP / 2 / scale, f + STEP / 2 / scale) * gain)) * (mid - 3));
      out += `M${at.toFixed(1)} ${(mid - h).toFixed(1)}V${(mid + h).toFixed(1)}`;
    }
    return out;
  }, [shape, source, scale, x, width, height, gain]);
  return <Svg width={width} height={height} style={{ position: 'absolute', left: x, top: 0 }} pointerEvents="none"><Path d={d} stroke={color} strokeWidth={2.2} strokeLinecap="round" /></Svg>;
});

function useShape(p: Project, assetId: string): string {
  const [shape, setShape] = useState(''), asset = p.assets.find((a) => a.id === assetId);
  useEffect(() => { let here = true; if (asset) soundShape(p, asset).then((s) => { if (here) setShape(s); }, () => {}); return () => { here = false; }; /* the file never changes */ }, [p.id, assetId]);
  return shape;
}

/** The part of one clip between `from` and `to`, both in points from its left edge. */
export const ClipWave = memo(function ClipWave({ project, clip, scale, height, color, from = 0, to = 1e9 }: { project: Project; clip: Pick<AudioClip, 'asset' | 'sourceStartFrame' | 'lengthFrames' | 'gainDb'>; scale: number; height: number; color: string; from?: number; to?: number }) {
  const shape = useShape(project, clip.asset), width = clip.lengthFrames * scale, tiles = [];
  if (shape) for (let x = Math.max(0, Math.floor(from / TILE) * TILE); x < Math.min(width, to); x += TILE)
    tiles.push(<Tile key={x} shape={shape} source={clip.sourceStartFrame} scale={scale} x={x} width={Math.min(TILE, width - x)} height={height} color={color} gain={Math.pow(10, clip.gainDb / 20)} />);
  return <View style={{ width, height }} pointerEvents="none">{tiles}</View>;
}, (a, b) => a.project.id === b.project.id && a.clip.asset === b.clip.asset && a.clip.sourceStartFrame === b.clip.sourceStartFrame && a.clip.lengthFrames === b.clip.lengthFrames && a.clip.gainDb === b.clip.gainDb && a.scale === b.scale && a.height === b.height && a.color === b.color && a.from === b.from && a.to === b.to);
