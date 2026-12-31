// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import type { IconName } from './ui/icons';

// Everything that has its place in the app already and does not work yet. Each
// of these can be opened to see how it will look. Nothing in them does
// anything, and every one says "Later".

export type LaterId = 'automation' | 'routing' | 'align' | 'warp' | 'timefx' | 'modulators' | 'chords' | 'snapshots' | 'suite' | 'slicer' | 'arranger'
  | 'drums' | 'instrument' | 'roll' | 'library' | 'keys' | 'hearing' | 'calibrate' | 'keyboard' | 'history';
export interface Coming { id: LaterId; name: string; note: string; icon: IconName; /** Works already. */ ready?: boolean }
/** The tools for people who know what they are after. They have the Advanced tab to themselves. */
export const PRO: Coming[] = [
  { id: 'automation', name: 'Automation', note: 'Every move, written on the song', icon: 'curve', ready: true },
  { id: 'routing', name: 'Routing', note: 'Groups and shared effects', icon: 'route', ready: true },
  { id: 'align', name: 'Vocal Align', note: 'Doubles tight on the lead', icon: 'align', ready: true },
  { id: 'keys', name: 'Play on Keys', note: 'Any sound becomes an instrument', icon: 'keys', ready: true },
  { id: 'warp', name: 'Time Warp', note: 'Pull any beat into place', icon: 'stretch' },
  { id: 'timefx', name: 'Time FX', note: 'Stops, stutters and half speed', icon: 'time', ready: true },
  { id: 'modulators', name: 'Modulators', note: 'Make any knob move by itself', icon: 'sine' },
  { id: 'chords', name: 'Chord Track', note: 'Chords the whole song follows', icon: 'note' },
  { id: 'snapshots', name: 'Mix Snapshots', note: 'Compare whole mixes', icon: 'layers', ready: true },
  { id: 'suite', name: 'Mastering Suite', note: 'EQ, width, loudness, one by one', icon: 'wand' },
  { id: 'slicer', name: 'Slicer', note: 'Cut a sound into pads', icon: 'split' },
  { id: 'arranger', name: 'Arranger', note: 'Move whole parts of the song', icon: 'blocks', ready: true },
];
export const OTHERS: Coming[] = [
  { id: 'drums', name: 'Drum machine', note: 'Pads and steps', icon: 'pads' },
  { id: 'instrument', name: 'Instruments', note: 'Synth, keys, bass, sampler', icon: 'keys' },
  { id: 'roll', name: 'Piano roll', note: 'Write notes by hand', icon: 'keys' },
  { id: 'library', name: 'Sound library', note: 'Our sounds and yours', icon: 'folder' },
  { id: 'hearing', name: 'Hear yourself', note: 'Your voice in your earphones', icon: 'phones' },
  { id: 'calibrate', name: 'Input level', note: 'Find the right distance', icon: 'mic', ready: true },
  { id: 'keyboard', name: 'MIDI keyboard', note: 'Play with real keys', icon: 'keys' },
  { id: 'history', name: 'Level history', note: 'How loud every part was', icon: 'tracks', ready: true },
];
export const comingOf = (id: string): Coming | undefined => [...PRO, ...OTHERS].find((x) => x.id === id && !x.ready);
