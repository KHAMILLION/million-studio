// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { createContext } from 'react';

// What a part of the screen has to know about what lies around it.

/** So much of a page lies under bars of glass at its lower end. */
export const BelowContext = createContext(0);
/** And so much under the bars at its upper end. */
export const AboveContext = createContext(0);
/** Something whole lies over the song, so its pictures rest. */
export const StillContext = createContext(false);
/** How many layers lie under this one. Glass on glass would show the page through both, so only the lowest is clear. */
export const DepthContext = createContext(0);
