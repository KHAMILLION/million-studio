// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useEffect, useRef, useState, type RefObject } from 'react';
import { ScrollView, type ScrollViewInstance, type ScrollViewProps } from 'react-native';

import { keep, recall } from '../trail';

/** A state that is still there when Back returns to the screen. */
export function useKept<T>(key: string, first: T): [T, (x: T) => void] {
  const [value, setValue] = useState<T>(() => recall<T>(key) ?? first);
  return [value, (x: T) => { keep(key, x); setValue(x); }];
}
/**
 * A list that is still at the same line when Back returns to it. It is not
 * seen before it is there, so nothing jumps. `list`: for a screen that also
 * moves it by itself.
 */
export function KeptScroll({ id, list: outer, onScroll, onLayout, onContentSizeChange, onScrollBeginDrag, style, ...rest }: ScrollViewProps & { id: string; list?: RefObject<ScrollViewInstance | null> }) {
  const key = `${id}scroll`, own = useRef<ScrollViewInstance>(null), list = outer ?? own, [first] = useState(() => recall<number>(key) ?? 0), want = useRef(first), size = useRef({ box: 0, all: 0 }), [here, setHere] = useState(!first), flat = !!rest.horizontal;
  const place = (to: number) => (flat ? { x: to, y: 0 } : { x: 0, y: to });
  // What is inside may come in little by little, so it waits until the line is there.
  const settle = () => {
    const { box, all } = size.current;
    if (!want.current || !box || all - box < want.current - 1) return;
    list.current?.scrollTo({ ...place(want.current), animated: false });
    want.current = 0;
    requestAnimationFrame(() => setHere(true));
  };
  // A list that has become shorter meanwhile goes to its end.
  useEffect(() => { if (here) return; const t = setTimeout(() => { const { box, all } = size.current; if (want.current) list.current?.scrollTo({ ...place(Math.max(0, all - box)), animated: false }); want.current = 0; setHere(true); }, 450); return () => clearTimeout(t); }, []);
  return <ScrollView scrollEventThrottle={64} {...rest} ref={list} style={[style, !here && { opacity: 0 }]} contentOffset={first ? place(first) : undefined}
    onLayout={(e) => { size.current.box = flat ? e.nativeEvent.layout.width : e.nativeEvent.layout.height; onLayout?.(e); settle(); }} onContentSizeChange={(w, h) => { size.current.all = flat ? w : h; onContentSizeChange?.(w, h); settle(); }}
    onScrollBeginDrag={(e) => { want.current = 0; setHere(true); onScrollBeginDrag?.(e); }} onScroll={(e) => { if (!want.current) keep(key, flat ? e.nativeEvent.contentOffset.x : e.nativeEvent.contentOffset.y); onScroll?.(e); }} />;
}
