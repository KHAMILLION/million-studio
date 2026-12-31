// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { createContext, useContext } from 'react';

import type { LaterId } from './later';

export type Screen =
  | { name: 'home' } | { name: 'create' } | { name: 'songs' } | { name: 'account' } | { name: 'settings' } | { name: 'song'; id: string } | { name: 'newTrack' } | { name: 'studio' }
  | { name: 'export'; parts?: string[] } | { name: 'phoneTest' } | { name: 'levels' } | { name: 'inputLevel' } | { name: 'welcome' } | { name: 'licences' } | { name: 'guide'; kind: string } | { name: 'later'; id: LaterId };
export interface Nav { go: (s: Screen) => void; back: () => void; /** Closes this screen, if it is the one on top. */ close: (name: Screen['name']) => void; /** Replaces everything under the new screen. */ start: (...s: Screen[]) => void; /** Out of the studio, to the screen that was open before it. */ out: (song: string) => void }
export const NavContext = createContext<Nav>({ go: () => {}, back: () => {}, close: () => {}, start: () => {}, out: () => {} });
export const useNav = (): Nav => useContext(NavContext);
