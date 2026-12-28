// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

// One brand colour. It marks what records, what is selected and the main
// button. Everything else is black, white or grey.
export const C = {
  brand: '#66FF00', ink: '#041002', // ink: text on the brand colour
  brandDark: '#16400A', brandRow: '#0A2105', brandLine: '#2F8400',
  black: '#000000', card: '#111311', cardLine: '#252925', glass: '#1E211E', glassLine: '#393D39', clip: '#1D201D',
  pop: '#1C1F1C', strip: '#191C19', white: '#FFFFFF', soft: 'rgba(255,255,255,0.72)', faint: 'rgba(255,255,255,0.45)', line: 'rgba(255,255,255,0.10)', chip: 'rgba(255,255,255,0.14)', bad: '#FF5A5A', warn: '#FFC24A',
};

// Every kind of lyric section has its own shade of our green, from very light
// for verses to the full brand colour for the hook, so a song's shape is
// clear at a glance. The name always stands beside it.
const SHADES: Record<string, { bg: string; ink: string }> = {
  Intro: { bg: '#234014', ink: '#C9F7AE' }, Verse: { bg: '#E3FFD1', ink: C.ink }, 'Pre-chorus': { bg: '#BDFF97', ink: C.ink }, Chorus: { bg: '#91FF4D', ink: C.ink }, Hook: { bg: C.brand, ink: C.ink }, Bridge: { bg: '#44AD00', ink: C.ink }, Outro: { bg: '#234014', ink: '#C9F7AE' },
};
export const shade = (kind: string): { bg: string; ink: string } => SHADES[kind] ?? { bg: '#3A3F3A', ink: C.white };
