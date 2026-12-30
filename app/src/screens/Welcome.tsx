// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useEffect, useRef, useState } from 'react';
import { BackHandler, ScrollView, TextInput, View, type TextInputInstance } from 'react-native';

import { engine } from '../engine';
import { studio, useStudio } from '../studio';
import { Come } from '../ui/come';
import { Logo } from '../ui/Logo';
import { Button, Tap, Txt, u } from '../ui/parts';
import { C } from '../ui/theme';

// Who the artist is. Asked once, when the app opens for the first time, and
// changed later in Account. It stays on this phone.

const KINDS = ['Singer', 'Rapper', 'Producer', 'Songwriter', 'Just for fun'], AGES = ['Under 18', '18 to 24', '25 to 34', '35 or more'];
export function Welcome({ onDone, again }: { onDone: () => void; /** Opened from Account. */ again?: boolean }) {
  const me = useStudio().settings.me, [name, setName] = useState(me?.name ?? ''), [kind, setKind] = useState(me?.kind ?? ''), [age, setAge] = useState(me?.age ?? ''), field = useRef<TextInputInstance>(null);
  const done = (keep: boolean) => { void studio().changeSettings({ me: keep ? { name: name.trim(), ...(kind ? { kind } : {}), ...(age ? { age } : {}) } : me ?? { name: '' } }); onDone(); };
  useEffect(() => { const sub = BackHandler.addEventListener('hardwareBackPress', () => { done(false); return true; }); return () => sub.remove(); });
  const chips = (list: string[], now: string, pick: (x: string) => void) => <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{list.map((x) => <Tap key={x} label={x} on={x === now} onPress={() => { engine.feel(); pick(x === now ? '' : x); }} style={{ height: 42, borderRadius: 21, paddingHorizontal: 17, justifyContent: 'center', backgroundColor: x === now ? C.brand : C.glass }}><Txt style={{ fontWeight: '700', color: x === now ? C.ink : C.white }}>{x}</Txt></Tap>)}</View>;
  return (
    <Come style={u.grow}>
      <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 24, paddingTop: 28, paddingBottom: 20 }}>
        {!again && <View style={{ alignItems: 'flex-start', marginLeft: -4, marginBottom: 14 }}><Logo size={62} /></View>}
        <Txt style={{ fontSize: 32, lineHeight: 38, fontWeight: '800', letterSpacing: -0.6 }}>{again ? 'Your profile' : 'Welcome to your studio'}</Txt>
        <Txt style={{ color: C.soft, fontSize: 16, marginTop: 26, marginBottom: 10 }}>Your artist name</Txt>
        <TextInput ref={field} value={name} onChangeText={setName} maxLength={32} autoCapitalize="words" returnKeyType="done" placeholder="Artist name" placeholderTextColor={C.faint} selectionColor={C.brand} accessibilityLabel="Artist name" style={[u.input, { height: 60, fontSize: 22, fontWeight: '700', borderRadius: 18, paddingHorizontal: 18, backgroundColor: C.card }]} />
        <Txt style={{ color: C.soft, fontSize: 16, marginTop: 26, marginBottom: 10 }}>What do you do?</Txt>{chips(KINDS, kind, setKind)}
        <Txt style={{ color: C.soft, fontSize: 16, marginTop: 26, marginBottom: 10 }}>Your age</Txt>{chips(AGES, age, setAge)}
        <View style={{ flex: 1, minHeight: 24 }} />
        <Txt style={{ color: C.soft, fontSize: 13, textAlign: 'center', marginBottom: 12 }}>This stays on your phone.</Txt>
        <Button label={again ? 'Save' : 'Enter the studio'} kind="main" disabled={!name.trim()} style={{ minHeight: 56, borderRadius: 28 }} onPress={() => done(true)} />
        <Button label={again ? 'Cancel' : 'Skip for now'} style={{ minHeight: 48, marginTop: 8, backgroundColor: 'transparent' }} onPress={() => done(false)} />
      </ScrollView>
    </Come>
  );
}
