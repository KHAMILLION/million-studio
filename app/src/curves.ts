// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

// The shape of a line of automation between two points. A point says how the
// line goes on from it: straight, bent, in steps or in waves. The engine only
// knows straight lines and steps, so everything else becomes many small ones.

import type { AutomationPoint, Curve } from './format.ts';

export interface CurveKind { id: Curve; name: string; /** What its amount means. */ ask?: 'bend' | 'times'; amount?: number }
/** In the order of the menu. "bend" stands there twice, once for each way. */
export const CURVES: (CurveKind & { key: string })[] = [
  { key: 'linear', id: 'linear', name: 'Straight' },
  { key: 'slow', id: 'bend', name: 'Slow start', ask: 'bend', amount: 0.6 },
  { key: 'fast', id: 'bend', name: 'Fast start', ask: 'bend', amount: -0.6 },
  { key: 'smooth', id: 'smooth', name: 'Smooth' },
  { key: 'hold', id: 'hold', name: 'Hold' },
  { key: 'stairs', id: 'stairs', name: 'Stairs', ask: 'times', amount: 4 },
  { key: 'pulse', id: 'pulse', name: 'Pulse', ask: 'times', amount: 4 },
  { key: 'wave', id: 'wave', name: 'Wave', ask: 'times', amount: 4 },
];
export const TIMES = [1, 2, 3, 4, 6, 8, 12, 16, 24, 32];
export const curveKey = (q: Pick<AutomationPoint, 'curve' | 'amount'>): string => (q.curve === 'bend' ? ((q.amount ?? 0) < 0 ? 'fast' : 'slow') : q.curve);
const times = (q: Pick<AutomationPoint, 'amount'>): number => Math.max(1, Math.min(64, Math.round(q.amount ?? 4)));

/** How far the line has come from this point to the next, 0 to 1, after a share `x` of the way. */
export function shapeAt(q: Pick<AutomationPoint, 'curve' | 'amount'>, x: number): number {
  if (x >= 1) return 1;
  if (x <= 0) return 0;
  const n = times(q);
  switch (q.curve) {
    case 'hold': return 0;
    case 'bend': return Math.pow(x, Math.pow(6, Math.max(-1, Math.min(1, q.amount ?? 0))));
    case 'smooth': return x * x * (3 - 2 * x);
    case 'stairs': return Math.floor(x * (n + 1)) / (n + 1);
    case 'pulse': return Math.floor(x * n * 2) % 2;
    case 'wave': return 0.5 - 0.5 * Math.cos(2 * Math.PI * n * x);
    default: return x;
  }
}
export const plain = (q: AutomationPoint): boolean => q.curve === 'linear' || q.curve === 'hold' || !['bend', 'smooth', 'stairs', 'pulse', 'wave'].includes(q.curve);

export interface Height { place: (v: number) => number; value: (x: number) => number }
const EVEN: Height = { place: (v) => v, value: (x) => x };
const kept = new WeakMap<AutomationPoint[], Map<Height['place'], AutomationPoint[]>>();
const clean = (v: number): number => Math.round(v * 1e5) / 1e5;
/** The same line in straight pieces and steps only. `g` says how high a value stands on the lane: a bend is one to the eye. */
export function spread(points: AutomationPoint[], g: Height = EVEN): AutomationPoint[] {
  if (points.every(plain)) return points;
  const seen = kept.get(points)?.get(g.place);
  if (seen) return seen;
  const out = points.flatMap((a, i): AutomationPoint[] => {
    const b = points[i + 1];
    if (!b || plain(a)) return [plain(a) ? a : { frame: a.frame, value: a.value, curve: 'linear' }];
    const long = b.frame - a.frame, A = g.place(a.value), B = g.place(b.value), n = times(a), at = (x: number) => clean(g.value(A + (B - A) * shapeAt(a, x)));
    // Steps are steps. Everything round is made of enough straight pieces that nobody sees or hears them.
    if (a.curve === 'stairs' || a.curve === 'pulse') {
      const parts = a.curve === 'stairs' ? n + 1 : n * 2, rows: AutomationPoint[] = [];
      for (let k = 0; k < parts; k++) { const frame = a.frame + Math.round((long * k) / parts); if (!rows.length || frame > rows[rows.length - 1].frame) rows.push({ frame, value: k ? at((k + 0.5) / parts) : a.value, curve: 'hold' }); }
      return rows;
    }
    const parts = Math.max(1, Math.min(a.curve === 'wave' ? n * 16 : 24, Math.floor(long / 120)));
    // A bend turns the most where it is steep, so the pieces lie closer there.
    const strong = a.curve === 'bend' ? 1 + 2 * Math.abs(a.amount ?? 0) : 1, spot = (u: number) => ((a.amount ?? 0) < 0 && a.curve === 'bend' ? Math.pow(u, strong) : 1 - Math.pow(1 - u, strong));
    return Array.from({ length: parts }, (_, k): AutomationPoint => ({ frame: a.frame + Math.round(long * spot(k / parts)), value: k ? at(spot(k / parts)) : a.value, curve: 'linear' })).filter((q, k, all) => !k || q.frame > all[k - 1].frame);
  });
  if (!kept.has(points)) kept.set(points, new Map());
  kept.get(points)!.set(g.place, out);
  return out;
}
/** Changes how the line goes on from one point. */
export const setCurve = (points: AutomationPoint[], at: number, curve: Curve, amount?: number): AutomationPoint[] =>
  points.map((q, i) => { if (i !== at) return q; const { amount: _a, ...rest } = q; return { ...rest, curve, ...(amount === undefined ? {} : { amount: Math.round(amount * 100) / 100 }) }; });
