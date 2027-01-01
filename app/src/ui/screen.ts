// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useSyncExternalStore } from 'react';
import { useWindowDimensions, type GestureResponderEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

// The room there is to draw in. Sideways, the camera cuts into one of the ends
// of the phone. The app keeps away from both by the same amount, so the middle
// of the picture is the middle of the phone, where the line of the song stands.

export interface Room { width: number; height: number; /** The phone lies on its side. */ wide: boolean; /** What is kept free on the left and on the right. */ pad: number }
let pad = 0;
// Android counts its own bars differently from phone to phone, so the width is what the app was really given.
let given = 0;
const waiting = new Set<() => void>();
export const giveWidth = (width: number): void => { if (Math.abs(width - given) < 1) return; given = width; waiting.forEach((f) => f()); };
const listen = (f: () => void) => { waiting.add(f); return () => { waiting.delete(f); }; };
export function useScreen(): Room {
  const window = useWindowDimensions(), edge = useSafeAreaInsets(), own = useSyncExternalStore(listen, () => given, () => given), { height } = window, wide = window.width > height && height < 560;
  // While the phone turns, the last measured width belongs to the other side.
  const width = own > 0 && Math.abs(own - window.width) < 120 ? own : window.width;
  pad = Math.max(edge.left, edge.right);
  return { width: width - 2 * pad, height, wide, pad };
}
/** Where a finger is, counted from the left end of the room. */
export const fingerX = (e: GestureResponderEvent): number => e.nativeEvent.pageX - pad;
