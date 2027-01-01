// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { requireNativeView } from 'expo';
import type { ComponentType, ReactNode } from 'react';
import { Platform, processColor, type StyleProp, type ViewStyle } from 'react-native';

// The two native views behind frost.tsx, see Glass.kt.

/** Can this phone do it? Blur on the graphics chip came with Android 12. */
export const glassHere = Platform.OS === 'android' && Number(Platform.Version) >= 31;
interface PaneProps { of: string; corner: number; tint: number; soft: number; lens: number; style?: StyleProp<ViewStyle> }
const NativePane = requireNativeView<PaneProps>('MillionEngine', 'GlassPane') as ComponentType<PaneProps>;
const NativeGround = requireNativeView<{ id: string }>('MillionEngine', 'GlassUnder') as unknown as ComponentType<{ name: string; style?: StyleProp<ViewStyle>; children: ReactNode }>;
export const Pane = ({ tint, ...x }: Omit<PaneProps, 'tint'> & { tint: string }) => <NativePane {...x} tint={processColor(tint) as number} />;
export const Ground = ({ id, style, children }: { id: string; style?: StyleProp<ViewStyle>; children: ReactNode }) => <NativeGround name={id} style={style}>{children}</NativeGround>;
