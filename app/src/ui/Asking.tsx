// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useSyncExternalStore } from 'react';
import { View } from 'react-native';

import { question } from '../ask';
import { Button, Dialog, Txt, u } from './parts';
import { C } from './theme';

/** Shows the question that is being asked, if there is one. */
export function Asking() {
  const q = useSyncExternalStore(question.watch, question.get);
  if (!q) return null;
  return (
    <Dialog title={q.title} low onClose={() => q.answer(false)}>
      <Txt style={{ color: C.soft, lineHeight: 21 }}>{q.text}</Txt>
      {q.ways ? <View style={{ gap: 8 }}>{q.ways.map((w, i) => <Button key={w.label} label={w.label} kind={i ? 'glass' : 'main'} color={w.danger ? C.bad : undefined} onPress={() => q.answer(true, i)} />)}</View>
        : <View style={u.pair}>{q.no ? <Button label={q.no} onPress={() => q.answer(false)} style={u.grow} /> : null}<Button label={q.yes} kind={q.danger ? 'glass' : 'main'} color={q.danger ? C.bad : undefined} onPress={() => q.answer(true)} style={u.grow} /></View>}
    </Dialog>
  );
}
