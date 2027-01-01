// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useSyncExternalStore } from 'react';

import { engine, type Seen } from '../engine';
import { studio } from '../studio';

// What the effect that is open does right now, about fifteen times a second
// while the song plays. The engine tells each moment only once, so everything
// on the screen shares one look.

export const NOTHING: Seen = { fresh: false, reduction: 0, peak: 0, in: 0, out: 0, bands: '', sides: '' };
let now = NOTHING, quiet = 0, timer: ReturnType<typeof setInterval> | null = null;
const who = new Set<() => void>();
const give = (x: Seen) => { if (x === now) return; now = x; who.forEach((f) => f()); };
const look = () => {
  if (studio().view.mode === 'stopped') { give(NOTHING); return; }
  const s = engine.seen();
  if (s.fresh) { quiet = 0; give(s); } else if (++quiet === 6) give(NOTHING);
};
const listen = (f: () => void) => {
  who.add(f); timer ??= setInterval(look, 66);
  return () => { who.delete(f); if (!who.size && timer) { clearInterval(timer); timer = null; now = NOTHING; } };
};
export const useSeen = (): Seen => useSyncExternalStore(listen, () => now, () => now);
export const dbOf = (v: number): number => 20 * Math.log10(Math.max(1e-6, v));
