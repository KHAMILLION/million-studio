// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useEffect, useRef, useState } from 'react';
import { BackHandler, ScrollView, TextInput, View, type TextInputInstance } from 'react-native';

import { engine } from '../engine';
import { kindsOf, tidyPhotos } from '../storage';
import { studio, useStudio } from '../studio';
import { EditAvatar, pickPhoto } from '../ui/Avatar';
import { Come } from '../ui/come';
import { Logo } from '../ui/Logo';
import { Button, Tap, Txt, u } from '../ui/parts';
import { C } from '../ui/theme';

// Who the artist is. Asked once, when the app opens for the first time: first
// the name and what they do, then a photo. Changed later in Account. All of it
// stays on this phone.

const KINDS = ['Singer', 'Rapper', 'Songwriter', 'Producer', 'Beatmaker', 'Composer', 'Instrumentalist', 'DJ', 'Mixing engineer', 'Sound designer', 'Podcaster', 'Voice-over artist', 'Video creator', 'Music teacher', 'Student', 'Choir or church', 'Just for fun'], AGES = ['Under 18', '18 to 24', '25 to 34', '35 or more'];
export function Welcome({ onDone, again }: { onDone: () => void; /** Opened from Account. */ again?: boolean }) {
  const me = useStudio().settings.me, [name, setName] = useState(me?.name ?? ''), [kinds, setKinds] = useState(kindsOf(me)), [age, setAge] = useState(me?.age ?? ''), [photo, setPhoto] = useState(me?.photo ?? ''), [step, setStep] = useState(0), field = useRef<TextInputInstance>(null);
  const done = (keep: boolean) => { const who = keep ? { name: name.trim(), ...(kinds.length ? { kinds } : {}), ...(age ? { age } : {}), ...(photo ? { photo } : {}) } : me ?? { name: '' }; void studio().changeSettings({ me: who }).then(() => tidyPhotos(who.photo)); onDone(); };
  useEffect(() => { const sub = BackHandler.addEventListener('hardwareBackPress', () => { if (step) setStep(0); else done(false); return true; }); return () => sub.remove(); });
  const chips = (list: string[], now: string[], pick: (x: string) => void) => <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{list.map((x) => { const on = now.includes(x); return <Tap key={x} label={x} on={on} onPress={() => { engine.feel(); pick(x); }} style={{ height: 40, borderRadius: 20, paddingHorizontal: 15, justifyContent: 'center', backgroundColor: on ? C.brand : C.card }}><Txt style={{ fontSize: 15, fontWeight: '600', color: on ? C.ink : C.white }}>{x}</Txt></Tap>; })}</View>;
  if (step) return (
    <Come key="photo" style={u.grow}>
      <View style={{ flex: 1, paddingHorizontal: 24, paddingBottom: 20 }}>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 28 }}><EditAvatar photo={photo} name={name.trim()} size={176} onChange={setPhoto} /><Txt style={{ fontSize: 28, lineHeight: 35, fontWeight: '800', letterSpacing: -0.5, textAlign: 'center' }}>{photo ? `Looking good, ${name.trim()}` : 'Add your photo'}</Txt></View>
        <Txt style={{ color: C.soft, fontSize: 13, textAlign: 'center', marginBottom: 12 }}>This stays on your phone.</Txt>
        {photo ? <Button label="Enter the studio" kind="main" style={{ minHeight: 56, borderRadius: 28 }} onPress={() => done(true)} /> : <Button label="Choose a photo" icon="image" kind="main" style={{ minHeight: 56, borderRadius: 28 }} onPress={async () => { const x = await pickPhoto(); if (x) setPhoto(x); }} />}
        <Button label={photo ? 'Back' : 'Skip for now'} style={{ minHeight: 48, marginTop: 8, backgroundColor: 'transparent' }} onPress={() => { if (photo) setStep(0); else done(true); }} />
      </View>
    </Come>
  );
  return (
    <Come key="name" style={u.grow}>
      <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 24, paddingTop: 28, paddingBottom: 20 }}>
        {again ? <View style={{ marginBottom: 20 }}><EditAvatar photo={photo} name={name.trim()} size={96} onChange={setPhoto} /></View> : <View style={{ alignItems: 'flex-start', marginLeft: -4, marginBottom: 14 }}><Logo size={62} /></View>}
        <Txt style={{ fontSize: 32, lineHeight: 38, fontWeight: '800', letterSpacing: -0.6 }}>{again ? 'Your profile' : 'Welcome to your studio'}</Txt>
        <Txt style={{ color: C.soft, fontSize: 16, marginTop: 24, marginBottom: 10 }}>What is your name?</Txt>
        <TextInput ref={field} value={name} onChangeText={setName} maxLength={32} autoCapitalize="words" returnKeyType="done" placeholder="Artist name" placeholderTextColor={C.faint} selectionColor={C.brand} accessibilityLabel="Artist name" style={[u.input, { height: 60, fontSize: 22, fontWeight: '700', borderRadius: 18, paddingHorizontal: 20 }]} />
        <Txt style={{ color: C.soft, fontSize: 16, marginTop: 24, marginBottom: 10 }}>What do you do? Pick all that fit</Txt>{chips(KINDS, kinds, (x) => setKinds(kinds.includes(x) ? kinds.filter((y) => y !== x) : [...kinds, x]))}
        <Txt style={{ color: C.soft, fontSize: 16, marginTop: 24, marginBottom: 10 }}>Your age</Txt>{chips(AGES, [age], (x) => setAge(x === age ? '' : x))}
        <View style={{ flex: 1, minHeight: 24 }} />
        <Txt style={{ color: C.soft, fontSize: 13, textAlign: 'center', marginBottom: 12 }}>This stays on your phone.</Txt>
        <Button label={again ? 'Save' : 'Next'} kind="main" disabled={!name.trim()} style={{ minHeight: 56, borderRadius: 28 }} onPress={() => { if (again) done(true); else setStep(1); }} />
        <Button label={again ? 'Cancel' : 'Skip for now'} style={{ minHeight: 48, marginTop: 8, backgroundColor: 'transparent' }} onPress={() => done(false)} />
      </ScrollView>
    </Come>
  );
}
