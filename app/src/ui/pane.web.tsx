// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import type { ReactNode } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';

// The same in a browser, where the page does it by itself.

export const glassHere = true;
export const Pane = ({ corner, tint, soft, style }: { of: string; corner: number; tint: string; soft: number; lens: number; style?: StyleProp<ViewStyle> }) => <View style={[style, { borderRadius: corner, backgroundColor: tint, backgroundImage: 'linear-gradient(rgba(255,255,255,0.11), rgba(255,255,255,0.04) 55%, rgba(255,255,255,0.06))', borderWidth: corner < 1 ? 0 : 1, borderColor: 'rgba(255,255,255,0.11)', backdropFilter: `blur(${soft}px) saturate(1.7)` } as never]} />;
export const Ground = ({ style, children }: { id: string; style?: StyleProp<ViewStyle>; children: ReactNode }) => <View style={style}>{children}</View>;
