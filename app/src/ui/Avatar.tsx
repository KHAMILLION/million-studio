// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import * as DocumentPicker from 'expo-document-picker';
import { useState } from 'react';
import { Image, View } from 'react-native';

import * as S from '../storage';
import { studio, useStudio } from '../studio';
import { Icon } from './icons';
import { Menu, MenuButton, Txt } from './parts';
import { C } from './theme';

/** The artist: their photo, without one the picture of their Google account, or the first letter of their name on our green. */
export function Avatar({ photo, name, size }: { photo?: string; name?: string; size: number }) {
  const round = { width: size, height: size, borderRadius: size / 2 };
  // A picture that cannot be shown gives way to the letter.
  const [lost, setLost] = useState(''), face = useStudio().settings.cloud?.face;
  if (!photo && face && lost !== face) return <Image source={{ uri: S.faceUri(face) }} style={[round, { backgroundColor: C.card }]} accessible={false} onError={() => setLost(face)} />;
  if (photo && lost !== photo) return <Image source={{ uri: S.photoUri(photo) }} style={[round, { backgroundColor: C.card }]} accessible={false} onError={() => setLost(photo)} />;
  return <View style={[round, { backgroundColor: C.brand, alignItems: 'center', justifyContent: 'center' }]}>{name ? <Txt style={{ fontSize: size * 0.44, lineHeight: size * 0.56, fontWeight: '800', color: C.ink }}>{name[0].toUpperCase()}</Txt> : <Icon name="user" size={size * 0.48} color={C.ink} />}</View>;
}
/** Lets the user look for a photo, and gives its name back. */
export async function pickPhoto(): Promise<string> {
  const picked = await DocumentPicker.getDocumentAsync({ type: 'image/*', copyToCacheDirectory: false });
  let name = '';
  if (!picked.canceled) await studio().run('Setting your photo', async () => { name = await S.makePhoto(picked.assets[0].uri); });
  return name;
}
/** The photo with a small sign on it. A tap changes it, or offers to take it away. */
export function EditAvatar({ photo, name, size, onChange }: { photo?: string; name?: string; size: number; onChange: (photo: string) => void }) {
  const [menu, setMenu] = useState(false), pick = async () => { const x = await pickPhoto(); if (x) onChange(x); }, sign = Math.max(24, size * 0.27);
  return <><MenuButton label={photo ? 'Change your photo' : 'Add your photo'} onPress={() => { if (photo) setMenu(true); else void pick(); }} style={{ width: size, height: size }}><Avatar photo={photo} name={name} size={size} /><View style={{ position: 'absolute', right: -2, bottom: -2, width: sign, height: sign, borderRadius: sign / 2, backgroundColor: '#2A2E2A', borderWidth: 2, borderColor: C.black, alignItems: 'center', justifyContent: 'center' }}><Icon name="image" size={sign * 0.55} /></View></MenuButton>
    <Menu pop title="Your photo" onClose={() => setMenu(false)} items={menu ? [{ label: 'Change photo', icon: 'image', onPress: () => void pick() }, { label: 'Remove photo', icon: 'trash', danger: true, onPress: () => onChange('') }] : null} /></>;
}
