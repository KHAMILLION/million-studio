// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { requireNativeView } from 'expo';
import { useContext, type ComponentType } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { StillContext } from './around';

// A picture of the song: clips, waves, lines, names. It knows by itself where
// the song is and how far it is zoomed in, and draws both for the same moment,
// see SongCanvas.kt. `scene` is what there is to see, from scene.ts.

export interface SongCanvasProps { scene: string; /** What was sung, see `tune` in scene.ts. */ curves?: string; style?: StyleProp<ViewStyle> }
const Native = requireNativeView<SongCanvasProps & { still?: boolean }>('MillionEngine') as ComponentType<SongCanvasProps & { still?: boolean }>;
/** A finger goes through the picture to what lies under it. A native view does not know `pointerEvents`, and would take every touch, so a View around it says so. */
export const SongCanvas = ({ style, curves = '', ...x }: SongCanvasProps) => <View pointerEvents="none" collapsable={false} style={style}><Native {...x} still={useContext(StillContext)} curves={curves} style={StyleSheet.absoluteFill} /></View>;
