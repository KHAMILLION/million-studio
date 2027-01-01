// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

// A part in the song: its made sound under a clip. Apart from parts.ts, because
// format.ts needs that file, and edit.ts needs format.ts.

import { findRegion, putGroup } from './edit.ts';
import type { Asset, Project } from './format.ts';
import { partFrames } from './parts.ts';

/** The made sound under its clip. The clip is as long as its bars, and what rings on can be pulled out at its end. */
export function layPart(p: Project, id: string, a: Asset): Project {
  const f = findRegion(p, id), now = a.part!;
  if (!f) return p;
  const g = f.region.group, take = g.takes.find((k) => k.id === g.parts[0]?.take) ?? g.takes[0], old = p.assets.find((x) => x.id === take.asset), was = old?.part, by = was ? was.bpm / now.bpm : 1, skip = Math.round((g.startFrame - take.atFrame) * by), whole = !was || Math.abs(g.lengthFrames + (g.startFrame - take.atFrame) - partFrames(was)) < 480 || g.lengthFrames >= old!.frames - 480, long = Math.max(480, Math.min(a.frames - skip, whole ? partFrames(now) - skip : Math.round(g.lengthFrames * by)));
  return putGroup({ ...p, assets: [...p.assets, a] }, id, { ...g, lengthFrames: long, takes: [{ ...take, asset: a.id, atFrame: g.startFrame - skip }], parts: [{ ...g.parts[0], take: take.id, startFrame: g.startFrame }] });
}
