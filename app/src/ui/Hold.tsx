// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useEffect, useRef, type ReactNode } from 'react';
import { Pressable, type StyleProp, type ViewStyle } from 'react-native';

import { engine } from '../engine';
import { u } from './parts';

const FIRST = 380, EVERY = 85; // ms

/** A button for one step. Held, it goes on at a steady speed until the finger lifts. `onStep` runs for each, `onDone` once at the end. */
export function Hold({ label, onStep, onDone, disabled, children, style }: { label: string; onStep: () => void; onDone: () => void; disabled?: boolean; children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const act = useRef({ onStep, onDone }), timer = useRef<ReturnType<typeof setTimeout> | null>(null), on = useRef(false); act.current = { onStep, onDone };
  const stop = () => { if (timer.current) clearTimeout(timer.current); timer.current = null; if (on.current) { on.current = false; act.current.onDone(); } };
  const step = () => { engine.feel(); act.current.onStep(); };
  useEffect(() => stop, []);
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!disabled }} disabled={disabled} hitSlop={4} style={({ pressed }) => [style, disabled ? u.off : pressed && u.pressed]}
    accessibilityActions={[{ name: 'activate' }]} onAccessibilityAction={() => { step(); act.current.onDone(); }}
    onPressIn={() => { on.current = true; step(); const go = () => { step(); timer.current = setTimeout(go, EVERY); }; timer.current = setTimeout(go, FIRST); }} onPressOut={stop}>{children}</Pressable>;
}
