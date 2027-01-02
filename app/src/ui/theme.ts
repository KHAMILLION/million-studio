// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

// One brand colour. It marks what records, what is selected and the main
// button. Everything else is black, white or grey.
export const C = {
  brand: '#66FF00', ink: '#041002', // ink: text on the brand colour
  brandDark: '#16400A', brandRow: '#0A2105', brandLine: '#2F8400',
  black: '#000000', card: '#111311', cardLine: '#252925', glass: '#1E211E', glassLine: '#393D39', clip: '#1D201D',
  pop: '#1C1F1C', frost: 'rgba(34,39,34,0.60)', pale: 'rgba(255,255,255,0.10)', strip: '#191C19', white: '#FFFFFF', soft: 'rgba(255,255,255,0.72)', faint: 'rgba(255,255,255,0.6)', line: 'rgba(255,255,255,0.10)', chip: 'rgba(255,255,255,0.14)', bad: '#FF5A5A', warn: '#FFC24A',
};

/** What a track can be coloured with. The first is our green, which every track has by itself. */
export const TRACK_COLORS: [string, string][] = [['Green', C.brand], ['Yellow', '#FFD84D'], ['Orange', '#FF9F43'], ['Red', '#FF6B6B'], ['Pink', '#FF7AC6'], ['Purple', '#B68CFF'], ['Blue', '#5AA9FF'], ['Teal', '#3FE0D0']];
export const colorOfTrack = (t: { color?: string } | undefined): string => t?.color ?? C.brand;
/** A colour on black: 1 is all of it. */
export const tint = (hex: string, share: number): string => `#${[1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * share).toString(16).padStart(2, '0')).join('')}`;

// Every kind of lyric section has its own shade of our green, from very light
// for verses to the full brand colour for the hook, so a song's shape is
// clear at a glance. The name always stands beside it.
const SHADES: Record<string, { bg: string; ink: string }> = {
  Intro: { bg: '#234014', ink: '#C9F7AE' }, Verse: { bg: '#E3FFD1', ink: C.ink }, 'Pre-chorus': { bg: '#BDFF97', ink: C.ink }, Chorus: { bg: '#91FF4D', ink: C.ink }, Hook: { bg: C.brand, ink: C.ink }, Bridge: { bg: '#44AD00', ink: C.ink }, Outro: { bg: '#234014', ink: '#C9F7AE' },
};
export const shade = (kind: string): { bg: string; ink: string } => SHADES[kind] ?? { bg: '#3A3F3A', ink: C.white };
