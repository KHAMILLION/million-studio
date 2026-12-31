// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useState } from 'react';

import { studio } from '../studio';
import { dotItems } from '../screens/TrackMenu';
import { AskName, Dots, Menu } from './parts';
import { C } from './theme';

/** The three dots of a knob: type its value, reset it, or let it move by itself. `text` is what stands in the box, `read` turns it back. */
export function KnobDots({ name, text, note, read, onSet, onReset, noReset, small, track, target }: { name: string; text: string; note?: string; read: (n: number) => number; onSet: (v: number) => void; onReset?: () => void; noReset?: boolean; small?: boolean; /** The knob whose line this is. */ track?: string; target?: string }) {
  const [open, setOpen] = useState(false), [typing, setTyping] = useState(false);
  return <><Dots label={`Options for ${name}`} size={small ? 15 : 17} color={C.soft} onPress={() => setOpen(true)} />
    <Menu pop title={name} onClose={() => setOpen(false)} items={open ? dotItems({ onLine: track && target ? () => studio().openLine(track, target) : undefined, onType: () => setTyping(true), onReset, noReset }) : null} />
    <AskName title={name} note={note} numeric action="Set" value={typing ? text : null} onClose={() => setTyping(false)} onDone={(x) => { const n = parseFloat(x.replace(',', '.').replace('−', '-')); if (Number.isFinite(n)) onSet(read(n)); else studio().say('Please type a number.'); }} /></>;
}
