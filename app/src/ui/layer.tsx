// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useEffect, useId, useLayoutEffect, useRef, useSyncExternalStore, type ReactNode } from 'react';
import { BackHandler, StyleSheet, View } from 'react-native';

import { DepthContext } from './frost';

// Menus and dialogs are drawn over everything by one host at the top of the
// app, instead of in windows of their own. A new Android window would bring
// the phone's navigation bar back while the studio fills the screen.

let layers: { id: string; content: ReactNode }[] = [];
const watchers = new Set<() => void>();
const changed = () => watchers.forEach((f) => f());

export function Layer({ children, onBack }: { children: ReactNode; onBack?: () => void }) {
  const id = useId(), back = useRef(onBack); back.current = onBack;
  useLayoutEffect(() => {
    layers = layers.some((l) => l.id === id) ? layers.map((l) => (l.id === id ? { id, content: children } : l)) : [...layers, { id, content: children }];
    changed();
  });
  useLayoutEffect(() => () => { layers = layers.filter((l) => l.id !== id); changed(); }, [id]);
  // The phone's Back closes the newest layer first.
  useEffect(() => { const sub = BackHandler.addEventListener('hardwareBackPress', () => { if (layers[layers.length - 1]?.id !== id) return false; back.current?.(); return true; }); return () => sub.remove(); }, [id]);
  return null;
}
// Android gives a touch to the view with the highest elevation, even when
// another one is drawn over it. So what lies on top also has to stand highest.
export function LayerHost() {
  const list = useSyncExternalStore((f) => { watchers.add(f); return () => { watchers.delete(f); }; }, () => layers);
  return <>{list.map((l, i) => <DepthContext.Provider key={l.id} value={i}><View style={[StyleSheet.absoluteFill, { elevation: 30 }]}>{l.content}</View></DepthContext.Provider>)}</>;
}
