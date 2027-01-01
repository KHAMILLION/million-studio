// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import type { IconName } from './ui/icons';

// The tools of the Advanced tab, and the names of the pages that fill the studio.

export type LaterId = 'automation' | 'routing' | 'align' | 'warp' | 'timefx' | 'modulators' | 'chords' | 'snapshots' | 'suite' | 'slicer' | 'arranger'
  | 'drums' | 'instrument' | 'roll' | 'library' | 'keys' | 'calibrate' | 'keyboard' | 'history';
export interface Coming { id: LaterId; name: string; note: string; icon: IconName }
/** The tools for people who know what they are after. They have the Advanced tab to themselves. */
export const PRO: Coming[] = [
  { id: 'automation', name: 'Automation', note: 'Every move, written on the song', icon: 'curve' },
  { id: 'routing', name: 'Routing', note: 'Groups and shared effects', icon: 'route' },
  { id: 'align', name: 'Vocal Align', note: 'Doubles tight on the lead', icon: 'align' },
  { id: 'keys', name: 'Play on Keys', note: 'Any sound becomes an instrument', icon: 'keys' },
  { id: 'warp', name: 'Time Warp', note: 'Pull any beat into place', icon: 'stretch' },
  { id: 'timefx', name: 'Time FX', note: 'Stops, stutters and half speed', icon: 'time' },
  { id: 'modulators', name: 'Modulators', note: 'Make any knob move by itself', icon: 'sine' },
  { id: 'chords', name: 'Chord Track', note: 'Chords the whole song follows', icon: 'note' },
  { id: 'snapshots', name: 'Mix Snapshots', note: 'Compare whole mixes', icon: 'layers' },
  { id: 'suite', name: 'Mastering Suite', note: 'EQ, width, loudness, one by one', icon: 'wand' },
  { id: 'slicer', name: 'Slicer', note: 'Cut a sound into pads', icon: 'split' },
  { id: 'arranger', name: 'Arranger', note: 'Move whole parts of the song', icon: 'blocks' },
];
