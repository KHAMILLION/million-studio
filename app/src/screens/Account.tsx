// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import * as DocumentPicker from 'expo-document-picker';
import * as Sharing from 'expo-sharing';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { engine } from '../engine';
import { player } from '../player';
import * as S from '../storage';
import { studio } from '../studio';
import { Icon } from '../ui/icons';
import { KeptScroll } from '../ui/keep';
import { Button, Card, Heading, Later, Line, Row, Sheet, Tap, Txt, u } from '../ui/parts';
import { C } from '../ui/theme';
import { useBelow } from './Bottom';
import { mb, tidyStorage } from './Settings';

// The songs, and how to keep them safe. Today that is one file to put
// somewhere else. Signing in and keeping them online come later.

/** Makes one file of some songs, and then asks where it should go. */
export function useBackup() {
  const [made, setMade] = useState<{ uri: string; name: string } | null>(null), [placed, setPlaced] = useState('');
  const close = () => { if (made) S.deleteFile(made.uri); setMade(null); setPlaced(''); };
  return {
    make: (ids: string[], title: string) => studio().run(ids.length === 1 ? 'Packing your song' : 'Packing your songs', async () => {
      if (!ids.length) throw new Error('There is no song to back up yet.');
      const need = ids.reduce((n, id) => n + S.sizeOf(id), 0) / 1e6 + 50, free = engine.deviceInfo().freeStorageMb;
      if (free < need) throw new Error(`This needs about ${Math.round(need)} MB, and only ${free} MB is free.`);
      const file = S.backupFile(title);
      await S.packSongs(ids, file.uri, studio().chains().filter((x) => !x.auto));
      setMade(file);
    }),
    sheet: made && <Sheet title={ids(made.name)} onClose={close}><View style={{ paddingHorizontal: 20, gap: 10 }}>
      <Txt style={{ color: placed ? C.brand : C.soft, lineHeight: 21, marginBottom: 6 }}>{placed || 'Keep it outside this phone too, or it is gone when the phone is.'}</Txt>
      <Button label="Send it somewhere" icon="share" kind="main" onPress={() => { void Sharing.shareAsync(made.uri, { mimeType: 'application/octet-stream' }); }} />
      <Button label="Save to Downloads" icon="down" disabled={!!placed} onPress={() => studio().run('Saving', async () => setPlaced(`Saved in ${await engine.saveToDownloads(made.uri, made.name)}`))} />
    </View></Sheet>,
  };
}
const ids = (name: string) => name.replace(/\.million$/, '');

export function Account() {
  const below = useBelow(), backup = useBackup(), [songs, setSongs] = useState<S.SongInfo[]>([]), [size, setSize] = useState<number | null>(null);
  const load = async () => { setSongs(await S.listProjects()); setSize(S.sizeOf()); };
  useEffect(() => { void load(); }, []);
  const open = async () => {
    const picked = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: false });
    if (picked.canceled) return;
    await studio().run('Opening the backup', async () => {
      await player().close();
      const r = await S.openBackup(picked.assets[0].uri), st = studio(), mine = st.chains(), fresh = r.presets.filter((x) => !mine.some((m) => m.id === x.id));
      if (fresh.length) await st.changeSettings({ chains: [...mine, ...fresh] });
      await load();
      st.say(r.added ? `${r.added} ${r.added === 1 ? 'song is' : 'songs are'} back${r.same ? `, ${r.same} already here` : ''}` : r.same ? 'All of its songs are here already' : 'There is no song in this backup', null, r.added > 0);
    });
  };
  return (
    <View style={u.grow}>
      <KeptScroll id={'screen/account//'} contentContainerStyle={{ paddingTop: 16, paddingBottom: below, paddingHorizontal: 14, gap: 10 }}>
        <Txt style={s.title}>Account</Txt>
        <Card style={{ padding: 18, gap: 14 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}><View style={s.face}><Icon name="user" size={26} color={C.soft} /></View><View style={u.grow}><Txt style={{ fontSize: 17, fontWeight: '700' }}>Not signed in</Txt><Txt style={u.note}>Your songs live on this phone</Txt></View></View>
          <Tap label="Sign in with Google" onPress={() => studio().say('Signing in comes later')} style={s.google}><Icon name="cloud" size={20} color={C.soft} /><Txt style={{ fontWeight: '700', color: C.soft }}>Sign in with Google</Txt><Later /></Tap>
        </Card>
        <View style={{ marginTop: 16, paddingHorizontal: 6 }}><Heading>Keep your songs safe</Heading></View>
        <Card><Row title="Back up all songs" note={songs.length ? `${songs.length} ${songs.length === 1 ? 'song' : 'songs'} in one file` : 'No songs yet'} onPress={() => backup.make(songs.map((x) => x.id), 'Million Studio songs')} /><Line /><Row title="Open a backup" note="Nothing here is replaced" onPress={open} /></Card>
        <Card style={{ marginTop: 10 }}><Row title="Storage" value={size === null ? undefined : mb(size)} onPress={() => tidyStorage(size ?? 0, undefined, load)} /></Card>
      </KeptScroll>
      {backup.sheet}
    </View>
  );
}
const s = StyleSheet.create({
  title: { fontSize: 30, fontWeight: '800', letterSpacing: -0.6, paddingHorizontal: 6, marginBottom: 8 }, face: { width: 54, height: 54, borderRadius: 27, backgroundColor: '#222522', alignItems: 'center', justifyContent: 'center' },
  google: { height: 50, borderRadius: 25, backgroundColor: '#232723', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
});
