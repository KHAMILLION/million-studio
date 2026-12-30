// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import * as DocumentPicker from 'expo-document-picker';
import * as Sharing from 'expo-sharing';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { ask } from '../ask';
import { cloud, useCloud, type CloudView } from '../drive';
import { engine } from '../engine';
import { player } from '../player';
import * as S from '../storage';
import { useNav } from '../nav';
import { studio, useStudio } from '../studio';
import { Icon } from '../ui/icons';
import { KeptScroll } from '../ui/keep';
import { Button, Card, Heading, Line, Row, Sheet, Tap, Toggle, Txt, u } from '../ui/parts';
import { C } from '../ui/theme';
import { useBelow } from './Bottom';
import { mb, tidyStorage } from './Settings';

// The songs, and how to keep them safe: in the user's own Google Drive, by
// itself, or in one file to put somewhere else.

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

/** What the songs in Drive are doing, in a few words. */
export function cloudWords(v: CloudView, now = new Date()): string {
  const day = v.at ? new Date(v.at) : null, time = day ? `${String(day.getHours()).padStart(2, '0')}:${String(day.getMinutes()).padStart(2, '0')}` : '', when = !day ? '' : day.toDateString() === now.toDateString() ? `, ${time}` : `, ${day.getDate()}/${day.getMonth() + 1}`;
  return v.state === 'working' ? v.text || 'Looking at your songs' : v.state === 'wifi' ? 'Waiting for Wi-Fi' : v.state === 'offline' ? 'Waiting for the internet' : v.text || (v.at ? `Everything is saved${when}` : 'Your songs go to your Drive soon');
}
/** The artist, as Home greets them. */
function Me() {
  const nav = useNav(), me = useStudio().settings.me;
  return <Tap label={me?.name ? `${me.name}. Change your profile` : 'Add your artist name'} onPress={() => nav.go({ name: 'welcome' })} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, borderRadius: 22, backgroundColor: C.card, padding: 18 }}><View style={[s.face, { backgroundColor: C.brand }]}>{me?.name ? <Txt style={{ fontSize: 24, fontWeight: '800', color: C.ink }}>{me.name[0].toUpperCase()}</Txt> : <Icon name="user" size={26} color={C.ink} />}</View><View style={u.grow}><Txt lines={1} style={{ fontSize: 19, fontWeight: '800' }}>{me?.name || 'Your artist name'}</Txt><Txt lines={1} style={u.note}>{me?.kind || 'Shown on Home and when your songs play'}</Txt></View><Icon name="pen" size={18} color={C.soft} /></Tap>;
}
/** Who is signed in, and whether the songs are safe. */
function Person() {
  const v = useCloud(), on = !!v.account, [busy, setBusy] = useState(false);
  const go = async () => { setBusy(true); try { await cloud().signIn(); } finally { setBusy(false); } };
  return <>
    <Card style={{ padding: 18, gap: 14 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}><View style={[s.face, on && { backgroundColor: C.brand }]}>{on ? <Txt style={{ fontSize: 24, fontWeight: '800', color: C.ink }}>{v.account[0].toUpperCase()}</Txt> : <Icon name="user" size={26} color={C.soft} />}</View><View style={u.grow}><Txt lines={1} style={{ fontSize: on ? 15 : 17, fontWeight: '700' }}>{on ? v.account : 'Not signed in'}</Txt><Txt style={[u.note, v.state === 'problem' && { color: C.warn }]}>{on ? cloudWords(v) : v.text || 'Your songs live on this phone'}</Txt></View>{on && v.state === 'idle' && !!v.at && <Icon name="check" color={C.brand} />}</View>
      {on ? (v.state === 'working' ? <View style={s.rail}><View style={{ width: `${Math.max(3, v.share * 100)}%`, height: 4, borderRadius: 2, backgroundColor: C.brand }} /></View> : null)
        : <Button label="Sign in with Google" icon="cloud" kind="white" disabled={busy} onPress={go} />}
    </Card>
    {on && <Card><Row title="Use mobile data" note="Off: only on Wi-Fi" right={<Toggle label="Use mobile data" value={v.mobile} onChange={(x) => void cloud().setMobile(x)} />} /><Line />
      {v.state === 'problem' && /sign in/i.test(v.text) ? <Row title="Sign in again" onPress={go} /> : <Row title="Save now" onPress={() => { engine.feel(); cloud().soon(0); }} />}<Line />
      <Row title="Sign out" onPress={async () => { if (await ask({ title: 'Sign out?', text: 'Your songs stay on this phone and in your Google Drive.', yes: 'Sign out', no: 'Cancel' })) await cloud().signOut(); }} /></Card>}
  </>;
}

export function Account() {
  const below = useBelow(), backup = useBackup(), [songs, setSongs] = useState<S.SongInfo[]>([]), [size, setSize] = useState<number | null>(null);
  const load = async () => { setSongs(await S.listProjects()); setSize(S.sizeOf()); };
  useEffect(() => { void load(); return cloud().onSongs(() => void load()); }, []);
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
        <Me />
        <Person />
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
  rail: { height: 4, borderRadius: 2, backgroundColor: '#2C302C', overflow: 'hidden' },
});
