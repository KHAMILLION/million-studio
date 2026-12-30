// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useEffect, useState } from 'react';

import type { Track } from '../format';
import { drawnOn, pointsOf, targetsOf } from '../lanes';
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
  const points = pointsOf(track, target), at = useSongTime(points.length > 0), g = points.length && track ? targetsOf(studio().view.project, track).find((x) => x.id === target) : undefined;
  return g ? drawnOn(points, at, g) : own;
}
/** All settings of an effect right now. */
export function useLinedParams(track: Track | undefined, effect: { id: string; params: Record<string, number> } | undefined): Record<string, number> {
  const lines = track && effect ? track.automation.filter((l) => l.points.length && l.target.startsWith(`effects/${effect.id}/`)) : [], at = useSongTime(lines.length > 0);
  if (!lines.length || !track || !effect) return effect?.params ?? {};
  const all = targetsOf(studio().view.project, track), out = { ...effect.params };
  for (const l of lines) { const g = all.find((x) => x.id === l.target), key = l.target.split('/')[2]; if (g && key !== 'on') out[key] = drawnOn(l.points, at, g); }
  return out;
}
