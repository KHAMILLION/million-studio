// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { memo } from 'react';
import Svg, { Path } from 'react-native-svg';

// Our own icons, drawn on a 20 by 20 grid.
const ICONS = {
  tracks: { d: 'M3 8.5v3M6 6v8M9 3.5v13M12 6.5v7M15 5v10M18 8.5v3' },
  pen: { d: 'M4 16l1-4 8.5-8.5a1.8 1.8 0 0 1 2.6 0l.4.4a1.8 1.8 0 0 1 0 2.6L8 15zM11 16h6' },
  gear: { d: 'M7.4 10a2.6 2.6 0 1 0 5.2 0a2.6 2.6 0 1 0 -5.2 0M10 2.5v2.2M10 15.3v2.2M2.5 10h2.2M15.3 10h2.2M4.7 4.7l1.55 1.55M13.75 13.75l1.55 1.55M15.3 4.7l-1.55 1.55M6.25 13.75 4.7 15.3' },
  mixer: { d: 'M3 5h3M11 5h6M3 10h8M16 10h1M3 15h2M10 15h7M6.2 5a2.3 2.3 0 1 0 4.6 0a2.3 2.3 0 1 0 -4.6 0M11.2 10a2.3 2.3 0 1 0 4.6 0a2.3 2.3 0 1 0 -4.6 0M5.2 15a2.3 2.3 0 1 0 4.6 0a2.3 2.3 0 1 0 -4.6 0' },
  phones: { d: 'M3.5 13v-2.5a6.5 6.5 0 0 1 13 0V13M3.5 12.5h2.3v4H4.6a1.1 1.1 0 0 1-1.1-1.1zM16.5 12.5h-2.3v4h1.2a1.1 1.1 0 0 0 1.1-1.1z' },
  folder: { d: 'M3 6.2A1.7 1.7 0 0 1 4.7 4.5h3l1.8 2h5.8A1.7 1.7 0 0 1 17 8.2v6.1a1.7 1.7 0 0 1-1.7 1.7H4.7A1.7 1.7 0 0 1 3 14.3z' },
  x: { d: 'm5 5 10 10M15 5 5 15' },
  sort: { d: 'M4 6h12M4 10h8M4 14h4' },
  note: { d: 'M8 15V5l8-1.5V13.5M3.5 15a2.2 2.2 0 1 0 4.4 0a2.2 2.2 0 1 0 -4.4 0M11.5 13.5a2.2 2.2 0 1 0 4.4 0a2.2 2.2 0 1 0 -4.4 0' },
  right: { d: 'm8 4 6 6-6 6' },
  back: { d: 'M12 4 6 10l6 6' },
  share: { d: 'M10 12V3M6.5 6.2 10 3l3.5 3.2M4 10v6h12v-6' },
  undo: { d: 'M4 8h8a4 4 0 0 1 0 8H8M7 5 4 8l3 3' },
  redo: { d: 'M16 8H8a4 4 0 0 0 0 8h4M13 5l3 3-3 3' },
  start: { d: 'M5 4v12M15.5 4.5 8 10l7.5 5.5z' },
  play: { d: 'M6 3.8v12.4L16.5 10z', fill: true },
  metro: { d: 'M7 3h6l3 14H4zM10 12l5-7' },
  plus: { d: 'M10 4v12M4 10h12' },
  split: { d: 'M10 2.5v15M7 6H3v8h4M13 6h4v8h-4' },
  dup: { d: 'M9 7h5.5a2 2 0 0 1 2 2v5.5a2 2 0 0 1 -2 2h-5.5a2 2 0 0 1 -2 -2v-5.5a2 2 0 0 1 2 -2zM13 7V5a1.6 1.6 0 0 0-1.6-1.6H5A1.6 1.6 0 0 0 3.4 5v6.4A1.6 1.6 0 0 0 5 13h2' },
  loop: { d: 'M4 9a4 4 0 0 1 4-4h7M12.5 2.5 15 5l-2.5 2.5M16 11a4 4 0 0 1-4 4H5M7.5 12.5 5 15l2.5 2.5' },
  trash: { d: 'M4 6h12M8 6V4h4v2M5.5 6l.8 10.5h7.4L14.5 6' },
  more: { d: 'M4.5 10h.01M10 10h.01M15.5 10h.01', width: 3 },
  mic: { d: 'M10 2.5h0a2.8 2.8 0 0 1 2.8 2.8v3.4a2.8 2.8 0 0 1 -2.8 2.8h-0a2.8 2.8 0 0 1 -2.8 -2.8v-3.4a2.8 2.8 0 0 1 2.8 -2.8zM4 9.5a6 6 0 0 0 12 0M10 15.5v2' },
  search: { d: 'M3.5 9a5.5 5.5 0 1 0 11 0a5.5 5.5 0 1 0 -11 0M13.2 13.2l3.8 3.8' },
  tune: { d: 'M3 6h7M14 6h3M3 14h3M10 14h7M10 6a2 2 0 1 0 4 0a2 2 0 1 0 -4 0M6 14a2 2 0 1 0 4 0a2 2 0 1 0 -4 0' },
  down: { d: 'M10 3v9M6.5 8.8 10 12.3l3.5-3.5M4 16.5h12' },
  check: { d: 'm4.5 10.5 3.7 3.7L15.5 6.5', width: 2.4 },
  magnet: { d: 'M5 3v6a5 5 0 0 0 10 0V3M5 6.5h3M12 6.5h3M8 3v6a2 2 0 0 0 4 0V3' },
  stop: { d: 'M7.2 5h5.6a2.2 2.2 0 0 1 2.2 2.2v5.6a2.2 2.2 0 0 1 -2.2 2.2h-5.6a2.2 2.2 0 0 1 -2.2 -2.2v-5.6a2.2 2.2 0 0 1 2.2 -2.2z', fill: true },
} satisfies Record<string, { d: string; fill?: boolean; width?: number }>;
export type IconName = keyof typeof ICONS;

export const Icon = memo(function Icon({ name, size = 20, color = '#FFFFFF' }: { name: IconName; size?: number; color?: string }) {
  const i: { d: string; fill?: boolean; width?: number } = ICONS[name];
  return (
    <Svg width={size} height={size} viewBox="0 0 20 20" fill="none">
      <Path d={i.d} stroke={color} strokeWidth={i.width ?? 1.6} strokeLinecap="round" strokeLinejoin="round" fill={i.fill ? color : 'none'} />
    </Svg>
  );
});
