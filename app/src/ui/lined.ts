// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useEffect, useState } from 'react';

import type { Track } from '../format';
import { drawnOn, heardLine, movedKnobs, targetOf } from '../lanes';
import { studio } from '../studio';

// A knob with a line stands where the line is, and moves while the song plays.

/** Where the song is, eight times a second, and only while somebody asks. */
function useSongTime(on: boolean): number {
  const [at, setAt] = useState(studio().clock.position);
  useEffect(() => { if (!on) return; let last = 0; return studio().onTick((c) => { const now = Date.now(); if (c.mode === 'stopped' || now - last > 120) { last = now; setAt(c.position); } }); }, [on]);
  return at;
}
/** The value of one knob right now. */
export function useLined(track: Track | undefined, target: string, own: number): number {
  const p = studio().view.project, moved = !!track && movedKnobs(track).includes(target), at = useSongTime(moved), g = moved ? targetOf(p, track, target) : undefined, points = heardLine(p, track, g);
  return g && points.length ? drawnOn(points, at, g, points) : own;
}
/** All settings of an effect right now. */
export function useLinedParams(track: Track | undefined, effect: { id: string; params: Record<string, number> } | undefined): Record<string, number> {
  const knobs = track && effect ? movedKnobs(track).filter((x) => x.startsWith(`effects/${effect.id}/`)) : [], at = useSongTime(knobs.length > 0), p = studio().view.project;
  if (!knobs.length || !track || !effect) return effect?.params ?? {};
  const out = { ...effect.params };
  for (const x of knobs) { const g = targetOf(p, track, x), key = x.split('/')[2], points = heardLine(p, track, g); if (g && points.length && key !== 'on') out[key] = drawnOn(points, at, g, points); }
  return out;
}
