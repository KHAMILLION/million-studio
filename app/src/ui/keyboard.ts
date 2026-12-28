// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useEffect, useState } from 'react';
import { Keyboard } from 'react-native';

/** How much of the screen the keyboard covers, 0 when it is closed. */
export function useKeyboard(): number {
  const [high, setHigh] = useState(0);
  useEffect(() => {
    const on = Keyboard.addListener('keyboardDidShow', (e) => setHigh(e.endCoordinates.height)), off = Keyboard.addListener('keyboardDidHide', () => setHigh(0));
    return () => { on.remove(); off.remove(); };
  }, []);
  return high;
}
