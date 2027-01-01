// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useEffect, useState } from 'react';

import type { Project } from '../format';
import { shapeFile, soundShape } from '../storage';

// Which sounds have been looked at. The engine measures each sound once and
// writes its shape into a file, and the pictures of the song read that file.

const ready = new Map<string, string>(), asked = new Set<string>(), watch = new Set<() => void>();
const keyOf = (p: Project, asset: string): string => `${p.id}/${asset}`;
/** The file with the shape of a sound, or nothing while it is being measured. */
export const knownShape = (p: Project, asset: string): string | undefined => ready.get(keyOf(p, asset));
/** Measures every sound of these that is not known yet. Changes with each one that is done. */
export function useShapes(p: Project, assets: string[]): number {
  const [n, again] = useState(0), all = assets.map((a) => keyOf(p, a)).join();
  useEffect(() => { const f = () => again((x) => x + 1); watch.add(f); return () => { watch.delete(f); }; }, []);
  useEffect(() => {
    for (const id of new Set(assets)) {
      const a = p.assets.find((x) => x.id === id), key = keyOf(p, id);
      if (!a || ready.has(key) || asked.has(key)) continue;
      asked.add(key);
      soundShape(p, a).then(() => { ready.set(key, shapeFile(p, a)); watch.forEach((f) => f()); }, () => {}).finally(() => { asked.delete(key); });
    }
  }, [all]);
  return n;
}
