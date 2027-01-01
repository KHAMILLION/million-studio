// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { requireNativeView } from 'expo';
import type { ComponentType } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';

// A picture of the song: clips, waves, lines, names. It knows by itself where
// the song is and how far it is zoomed in, and draws both for the same moment,
// see SongCanvas.kt. `scene` is what there is to see, from scene.ts.

export interface SongCanvasProps { scene: string; /** What was sung, see `tune` in scene.ts. */ curves?: string; style?: StyleProp<ViewStyle>; pointerEvents?: 'none' }
const Native = requireNativeView<SongCanvasProps>('MillionEngine') as ComponentType<SongCanvasProps>;
export const SongCanvas = (x: SongCanvasProps) => <Native pointerEvents="none" curves="" {...x} />;
