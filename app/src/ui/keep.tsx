// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useRef, useState } from 'react';
import { ScrollView, type ScrollViewInstance, type ScrollViewProps } from 'react-native';

import { keep, recall } from '../trail';

/** A state that is still there when Back returns to the screen. */
export function useKept<T>(key: string, first: T): [T, (x: T) => void] {
  const [value, setValue] = useState<T>(() => recall<T>(key) ?? first);
  return [value, (x: T) => { keep(key, x); setValue(x); }];
}
/** A list that is still scrolled to the same line when Back returns to it. */
export function KeptScroll({ id, onScroll, ...rest }: ScrollViewProps & { id: string }) {
  const list = useRef<ScrollViewInstance>(null), want = useRef(recall<number>(`${id}scroll`) ?? 0), tall = useRef({ box: 0, all: 0 }), touched = useRef(false);
  // What is inside may come in little by little, so it waits until the line is there.
  const settle = () => { const { box, all } = tall.current; if (!want.current || touched.current || !box || all - box < want.current - 1) return; list.current?.scrollTo({ y: want.current, animated: false }); want.current = 0; };
  return <ScrollView {...rest} ref={list} scrollEventThrottle={64} onLayout={(e) => { tall.current.box = e.nativeEvent.layout.height; settle(); }} onContentSizeChange={(_, h) => { tall.current.all = h; settle(); }}
    onScrollBeginDrag={() => { touched.current = true; }} onScroll={(e) => { if (!want.current || touched.current) keep(`${id}scroll`, e.nativeEvent.contentOffset.y); onScroll?.(e); }} />;
}
