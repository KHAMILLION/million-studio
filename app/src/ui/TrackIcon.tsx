// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { memo, useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';

import type { Track } from '../format';
import { studio } from '../studio';
import { Icon, type IconName } from './icons';
import { C, colorOfTrack } from './theme';

/** What a kind of track is drawn as. */
export const iconOf = (t: { role: Track['role']; type?: Track['type'] }): IconName => (t.type === 'group' ? 'layers' : t.type === 'shared' ? 'sine' : t.role === 'voice' ? 'mic' : t.role === 'beat' ? 'note' : 'tracks');
/**
 * The sign of a track. While the song runs it lights up with the sound of that
 * track, in its colour. A muted track stays dark.
 */
export const TrackIcon = memo(function TrackIcon({ track, index, on, playing, size = 18, rest }: { track: Track; index: number; on: boolean; playing: boolean; size?: number; /** Its colour when nothing plays. */ rest?: string }) {
  const light = useRef(new Animated.Value(0)).current, color = colorOfTrack(track);
  useEffect(() => {
    if (!playing) { light.stopAnimation(); light.setValue(0); return; }
    let held = 0;
    return studio().onPulse((levels) => {
      // From -45 dB on something is seen, and it goes out softly.
      const now = Math.max(0, Math.min(1, ((levels[index] ?? 0) - 0.25) / 0.6));
      held = Math.max(now, held * 0.6);
      Animated.timing(light, { toValue: held, duration: 80, easing: Easing.linear, useNativeDriver: true }).start();
    });
  }, [playing, index, light]);
  const name = iconOf(track), still = rest ?? (track.mute ? C.faint : on ? color : C.white);
  return <View><Icon name={name} size={size} color={playing ? (rest ? `${rest}66` : C.faint) : still} />{playing && <Animated.View style={[StyleSheet.absoluteFill, { opacity: light }]}><Icon name={name} size={size} color={rest ?? color} /></Animated.View>}</View>;
});
