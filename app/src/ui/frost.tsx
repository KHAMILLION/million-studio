// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { createContext, useContext, type ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { useStudio } from '../studio';
import { glassHere, Pane, Ground } from './pane';
import { C } from './theme';

// Glass, for what floats over something else: the bars, the menus, the tools
// of a clip. What lies under it is seen through it, soft. Content itself is
// never glass. Without it, on an older phone or switched off in the settings,
// the same pane is dark and whole.

/** Something panes can lie on. `id` is what they call it. */
export const Under = ({ id, style, children }: { id: string; style?: StyleProp<ViewStyle>; children: ReactNode }) => <Ground id={id} style={style}>{children}</Ground>;

/** So much of a page lies under bars of glass at its lower end. */
export const BelowContext = createContext(0);
/** How many layers lie under this one. Glass on glass would show the page through both, so only the lowest is clear. */
export const DepthContext = createContext(0);
export const useGlass = (): boolean => { const v = useStudio(); return glassHere && v.settings.glass !== false; };
/** The pane itself, behind what stands on it. It is laid into a box that has its shape. `calm`: dark and whole for now. */
export function Frost({ of = 'app', corner, tint = C.frost, whole = C.pop, soft = 15, lens = 10, calm }: { of?: string; corner: number; /** Over what is seen through it. */ tint?: string; /** When there is nothing to see through it. */ whole?: string; soft?: number; lens?: number; calm?: boolean }) {
  const on = useGlass(), depth = useContext(DepthContext), clear = on && !calm && depth === 0;
  return <View pointerEvents="none" collapsable={false} style={[StyleSheet.absoluteFill, { borderRadius: corner, overflow: 'hidden' }, !clear && { backgroundColor: whole }]}>{clear && <Pane of={of} corner={corner} tint={tint} soft={soft} lens={lens} style={StyleSheet.absoluteFill} />}</View>;
}
