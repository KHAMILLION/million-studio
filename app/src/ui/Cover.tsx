// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { memo } from 'react';
import { View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { C } from './theme';

/** A small picture for a song, drawn from its id, so songs are easy to tell apart. */
export const Cover = memo(function Cover({ seed, size = 52 }: { seed: string; size?: number }) {
  let n = 7;
  for (const c of seed) n = (n * 31 + c.charCodeAt(0)) % 1000003;
  const bars = 7, w = size * 0.6, gap = w / bars, h = size * 0.46;
  let d = '';
  for (let i = 0; i < bars; i++) { n = (n * 1103 + 377) % 1000003; const a = h * (0.25 + 0.75 * ((n % 100) / 100)) / 2, x = (size - w) / 2 + gap * (i + 0.5); d += `M${x.toFixed(1)} ${(size / 2 - a).toFixed(1)}V${(size / 2 + a).toFixed(1)}`; }
  return (
    <View style={{ width: size, height: size, borderRadius: size * 0.24, backgroundColor: '#1C1F1B', borderWidth: 1, borderColor: C.line }} accessible={false}>
      <Svg width={size - 2} height={size - 2} viewBox={`1 1 ${size - 2} ${size - 2}`}><Path d={d} stroke={C.brand} strokeWidth={size * 0.05} strokeLinecap="round" /></Svg>
    </View>
  );
});
