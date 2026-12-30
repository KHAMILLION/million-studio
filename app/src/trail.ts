// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import type { Screen } from './nav';
import type { View } from './studio';

// The way back. Back always goes to the screen that was open before, never to
// one that was not visited. Going to a place that is already on the way back
// shortens the way to it, so nobody walks in circles.

export type Place = Pick<View, 'tab' | 'page' | 'panel' | 'inner' | 'rack' | 'mixer'> & { unit: string };
export const ROOT: Place = { tab: 'tracks', page: '', panel: '', inner: '', rack: '', unit: '', mixer: false };
export const placeOf = (v: Place): Place => ({ tab: v.tab, page: v.page, panel: v.panel, inner: v.inner, rack: v.rack, unit: v.unit, mixer: v.mixer });
/** Which place it is, whatever is chosen in it. The pages of Settings are one place, and so are the effects of one chain. */
export const placeName = (x: Place): string => ['studio', x.tab, x.tab === 'settings' ? '' : x.page, x.panel, x.inner, x.rack, x.mixer ? 'mixer' : ''].join('/') + '/';
const atRoot = (x: Place) => placeName(x) === placeName(ROOT);

/** The way back after going from `a` to `b`, and whether `b` is entered anew. */
export function step(trail: Place[], a: Place, b: Place): { trail: Place[]; fresh: boolean } {
  const name = placeName(b);
  if (placeName(a) === name) return { trail, fresh: false };
  // The tracks are where the studio begins.
  if (atRoot(b)) return { trail: [], fresh: false };
  const before = trail.findIndex((x) => placeName(x) === name);
  if (before >= 0) return { trail: trail.slice(0, before), fresh: false };
  // A list that something was picked from, and a chain that was emptied, are done with.
  const done = (a.rack === 'add' && b.rack === 'chain') || (a.rack !== '' && b.rack === '' && b.panel === 'effects');
  return { trail: done ? trail : [...trail, a], fresh: true };
}

// ---- The screens outside the studio ----

export const screenName = (x: Screen): string => ['screen', x.name, 'id' in x ? x.id : 'kind' in x ? x.kind : ''].join('/') + '/';
const TABS = ['home', 'songs', 'create', 'account', 'settings'];
export function goTo(stack: Screen[], x: Screen): Screen[] {
  // There is one studio. Coming to it again goes back to it.
  const studio = x.name === 'studio' ? stack.findIndex((y) => y.name === 'studio') : -1;
  if (studio >= 0) return stack.slice(0, studio + 1);
  if (screenName(stack[stack.length - 1] ?? { name: 'home' }) === screenName(x) && stack.length) return stack;
  return [...(TABS.includes(x.name) ? stack.filter((y) => y.name !== x.name) : stack), x];
}

// ---- What a screen looked like ----

const kept = new Map<string, unknown>();
export const recall = <T>(key: string): T | undefined => kept.get(key) as T | undefined;
export const keep = (key: string, value: unknown): void => { kept.set(key, value); };
/** A screen that is entered anew starts fresh. */
export const forget = (name: string): void => { for (const k of [...kept.keys()]) if (k.startsWith(name)) kept.delete(k); };
