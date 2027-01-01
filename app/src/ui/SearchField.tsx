// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { StyleSheet, TextInput, View } from 'react-native';

import { Icon } from './icons';
import { Bare } from './parts';
import { C } from './theme';

export function SearchField({ value, onChange, hint, onClose, auto = true }: { value: string; onChange: (t: string) => void; hint: string; onClose?: () => void; auto?: boolean }) {
  return <View style={s.search}><Icon name="search" size={18} color={C.soft} /><TextInput value={value} onChangeText={onChange} autoFocus={auto} placeholder={hint} placeholderTextColor={C.soft} selectionColor={C.brand} accessibilityLabel={hint} style={s.input} returnKeyType="search" />{onClose && (value !== '' || auto) && <Bare icon="x" size={16} label="Close search" onPress={onClose} />}</View>;
}

const s = StyleSheet.create({ search: { height: 44, borderRadius: 22, backgroundColor: C.glass, flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 16 }, input: { flex: 1, color: C.white, fontSize: 15, padding: 0, height: 44 } });
