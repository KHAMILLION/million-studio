// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { framesPerBar, gridLevels, type Region } from '../edit';
import { shapeNumber, type Project } from '../format';
import { knownShape } from './shapes';

// What lies on the time of the song, written down for the picture that draws
// it (SongPainter.java on Android, SongCanvas.web.tsx in a browser): one thing
// in each line, its words separated by tabs. Places are frames of the song, and
// everything else is points. So moving and zooming need nothing new from here.

const clean = (x: string): string => x.replace(/[\t\n]/g, ' ');
const put = (...x: (string | number | boolean | undefined)[]): string => x.map((v) => (v === undefined || v === '' ? '' : typeof v === 'boolean' ? (v ? '1' : '0') : typeof v === 'number' ? String(Math.round(v * 1000) / 1000) : clean(v))).join('\t');
const byte = (x: number): string => Math.round(Math.max(0, Math.min(1, x)) * 255).toString(16).padStart(2, '0');
/** A colour that lets some of what is under it through. */
export const clear = (hex: string, share: number): string => `${hex.slice(0, 7)}${byte(share)}`;
/** Dark words on a light colour, white ones on a dark one. */
export function inkOn(hex: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => Math.pow(parseInt(hex.slice(i, i + 2), 16) / 255, 2.2));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.2 ? '#041002' : '#FFFFFF';
}

const GROUND = '#212121', SHADE = '#1A1A1A'; // the floor of the song, and every other four bars
/** The lines behind the clips. */
export const grid = (p: Project, y: number, h: number): string => put('grid', y, h, gridLevels(p).map((x) => Math.round(x * 1000) / 1000).join(), framesPerBar(p), GROUND, SHADE);
/** A flat piece with a name on it: a part of the song, a time effect, a note. */
export const piece = (x: { from: number; to: number; y: number; h: number; round?: number; color: string; line?: string; thick?: number; name?: string; ink?: string; pad?: number; room?: number; ends?: string }): string => put('rect', x.from, x.to, x.y, x.h, x.round ?? 5, x.color, x.line, x.line ? x.thick ?? 1.5 : 0, x.name, x.ink, x.pad ?? 6, x.room ?? 18, x.ends);
/** `bar`: the strip with the name on top. `stick`: how far from the left edge the name stays when the clip begins outside. */
export function clip(p: Project, r: Region, x: { y: number; h: number; bar: number; color: string; body: string; ink: string; wave: string; chosen?: boolean; lifted?: boolean; name: string; about?: string; stick?: number }): string {
  const waves = r.clips.flatMap((c) => { const file = knownShape(p, c.asset); return file ? [file, c.sourceStartFrame, c.startFrame, c.lengthFrames, Math.pow(10, c.gainDb / 20)] : []; });
  return put('clip', r.start, r.end, x.y, x.h, x.bar, x.body, x.color, x.ink, x.wave, !!x.chosen, !!x.lifted, r.takes > 1 ? `${r.takes} takes` : '', x.name, x.about, r.group.fadeInFrames, r.group.fadeOutFrames, x.stick ?? 6, `${shapeNumber(r.group.fadeInShape)},${shapeNumber(r.group.fadeOutShape)}`, ...waves);
}
/** `points`: frame, height, and 1 when it stays there until the next one. It goes on to both sides, unless it `ends` with its points. */
export const line = (points: [number, number, number][], color: string, thick: number, ends = false): string => put('line', points.map(([f, y, hold]) => `${Math.round(f)},${Math.round(y * 10) / 10},${hold}`).join(), color, thick, ends);
export const dot = (at: number, y: number, r: number, color: string, edge?: string, thick = 0): string => put('dot', at, y, r, color, edge, thick);
export const tag = (at: number, y: number, wide: number, high: number, name: string): string => put('tag', at, y, wide, high, name);
export const bars = (p: Project, color: string): string => put('bars', framesPerBar(p), color);
export const mark = (at: number, color: string): string => put('mark', at, color);
export const loopBar = (x: { from: number; to: number; y: number; h: number; on: boolean; mic: boolean; color: string; ink: string; ends: string }): string => put('loop', x.from, x.to, x.y, x.h, x.on, x.mic, x.color, x.ink, x.ends);
/** The name of a track, left of where the song begins. */
export const head = (y: number, h: number, name: string, color: string, label: string, back: string, ink: string, left: number): string => put('head', y, h, name, color, label, back, ink, left);
/** `id`: of the curve, see `SongCanvas`. `begins`: where its first moment lies in the song. `high`: the note of the top row. */
export const tune = (id: string, begins: number, from: number, to: number, high: number, row: number, color: string, thick: number): string => put('tune', id, begins, from, to, high, row, color, thick);
export const sung = (y: number, h: number, color: string, ink: string): string => put('live', y, h, color, ink);
/** The light that the line leaves behind while the song runs. */
export const glow = (color: string): string => put('glow', color);
/** The line in the middle. `needed`: it is used to aim, so it stays bright. */
export const now = (color: string, top: boolean, needed: boolean): string => put('now', color, top, needed);
export const scene = (...lines: (string | false | null | undefined | (string | false | null | undefined)[])[]): string => lines.flat().filter(Boolean).join('\n');
