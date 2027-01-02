// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useState, type ComponentProps, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { Frost, Under } from './frost';
import { KeptScroll } from './keep';
import { u } from './parts';

/** A page with its buttons at the lower end. They lie on glass, and the page goes on under them. */
export function Footed({ foot, contentContainerStyle, ...x }: ComponentProps<typeof KeptScroll> & { foot: ReactNode }) {
  const [high, setHigh] = useState(64), own = (StyleSheet.flatten(contentContainerStyle) ?? {}) as { paddingBottom?: number };
  if (!foot) return <KeptScroll {...x} contentContainerStyle={contentContainerStyle} />;
  return <View style={u.grow}>
    <Under id={`foot ${x.id}`} style={u.grow}><KeptScroll {...x} contentContainerStyle={[contentContainerStyle, { paddingBottom: (own.paddingBottom ?? 0) + high }]} /></Under>
    <View onLayout={(e) => setHigh(Math.round(e.nativeEvent.layout.height) + 4)} style={{ position: 'absolute', left: 6, right: 6, bottom: 2, borderRadius: 30 }}><Frost of={`foot ${x.id}`} corner={30} />{foot}</View>
  </View>;
}
