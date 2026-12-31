// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useState } from 'react';
import { StyleSheet, type StyleProp, type TextStyle } from 'react-native';

import { engine } from '../engine';
import { studio } from '../studio';
import { AskName, Tap, Txt } from './parts';
import { C } from './theme';

// Every number in the app that can be changed can also be typed: a tap on it is enough.

/** What was typed as a number, or nothing. */
export const readNumber = (x: string): number | null => { const n = parseFloat(x.replace(',', '.').replace('\u2212', '-')); return Number.isFinite(n) ? n : null; };
/** A value that can be read, and typed after a tap. `text` stands in the box, `onSet` gets the number. */
export function Num({ name, show, text, note, onSet, disabled, style, plain }: { name: string; /** As it is seen. */ show: string; text: string; note?: string; onSet: (n: number) => void; disabled?: boolean; style?: StyleProp<TextStyle>; /** Without the pane behind it. */ plain?: boolean }) {
  const [typing, setTyping] = useState(false);
  return <><Tap label={`${name}: ${show}. Type another value`} disabled={disabled} onPress={() => { engine.feel(); setTyping(true); }} style={plain ? s.plain : s.pane}><Txt lines={1} style={[{ fontSize: 14, fontWeight: '600', fontVariant: ['tabular-nums'] }, style]}>{show}</Txt></Tap>
    <AskName title={name} note={note} numeric action="Set" value={typing ? text : null} onClose={() => setTyping(false)} onDone={(x) => { const n = readNumber(x); if (n !== null) onSet(n); else studio().say('Please type a number.'); }} /></>;
}

const s = StyleSheet.create({ pane: { minHeight: 28, borderRadius: 10, paddingHorizontal: 10, justifyContent: 'center', backgroundColor: C.card }, plain: { minHeight: 28, justifyContent: 'center' } });
