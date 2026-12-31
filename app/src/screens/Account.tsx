// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useEffect, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';

import { ask } from '../ask';
import { cloud, useCloud, type CloudView } from '../drive';
import { engine } from '../engine';
import * as S from '../storage';
import { useNav } from '../nav';
import { studio, useStudio } from '../studio';
import { EditAvatar } from '../ui/Avatar';
import { Icon } from '../ui/icons';
import { KeptScroll } from '../ui/keep';
import { Button, Card, Heading, Line, Row, Tap, Toggle, Txt, u } from '../ui/parts';
import { C } from '../ui/theme';
import { useBelow } from './Bottom';
import { mb, tidyStorage } from './Settings';
import { pickProject, useShare } from './Project';

// The songs, and how to keep them safe: in the user's own Google Drive, by
// itself, or in one file to put somewhere else.

/** What the songs in Drive are doing, in a few words. */
export function cloudWords(v: CloudView, now = new Date()): string {
  const day = v.at ? new Date(v.at) : null, time = day ? `${String(day.getHours()).padStart(2, '0')}:${String(day.getMinutes()).padStart(2, '0')}` : '', when = !day ? '' : day.toDateString() === now.toDateString() ? `, ${time}` : `, ${day.getDate()}/${day.getMonth() + 1}`;
  return v.state === 'working' ? v.text || 'Looking at your songs' : v.state === 'wifi' ? 'Waiting for Wi-Fi' : v.state === 'offline' ? 'Waiting for the internet' : v.text || (v.at ? `Everything is saved${when}` : 'Your songs go to your Drive soon');
}
/** The artist, as Home greets them. */
function Me() {
  const nav = useNav(), me = useStudio().settings.me, kinds = S.kindsOf(me);
  const photo = (x: string) => { const { photo: _old, ...rest } = me ?? { name: '' }; void studio().changeSettings({ me: { ...rest, ...(x ? { photo: x } : {}) } }).then(() => S.tidyPhotos(x)); };
  return <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16, borderRadius: 22, backgroundColor: C.card, padding: 18 }}><EditAvatar photo={me?.photo} name={me?.name} size={72} onChange={photo} /><Tap label={me?.name ? `${me.name}. Change your profile` : 'Add your artist name'} onPress={() => nav.go({ name: 'welcome' })} style={{ flex: 1, minHeight: 60, flexDirection: 'row', alignItems: 'center' }}><View style={u.grow}><Txt lines={1} style={{ fontSize: 19, fontWeight: '800' }}>{me?.name || 'Your artist name'}</Txt><Txt lines={2} style={u.note}>{kinds.join(', ') || 'Shown on Home and when your songs play'}</Txt></View><Icon name="pen" size={18} color={C.soft} /></Tap></View>;
}
/** The picture of the Google account, or its first letter as long as there is none. */
function Face() {
  const v = useCloud(), [lost, setLost] = useState('');
  if (v.account && v.face && lost !== v.face) return <Image source={{ uri: S.faceUri(v.face) }} accessibilityLabel="Your Google picture" style={s.face} onError={() => setLost(v.face)} />;
  return <View style={[s.face, !!v.account && { backgroundColor: C.brand }]}>{v.account ? <Txt style={{ fontSize: 24, fontWeight: '800', color: C.ink }}>{v.account[0].toUpperCase()}</Txt> : <Icon name="user" size={26} color={C.soft} />}</View>;
}
/** Who is signed in, and whether the songs are safe. */
function Person() {
  const v = useCloud(), on = !!v.account, [busy, setBusy] = useState(false);
  const go = async () => { setBusy(true); try { await cloud().signIn(); } finally { setBusy(false); } };
  return <>
    <Card style={{ padding: 18, gap: 14 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}><Face /><View style={u.grow}><Txt lines={1} style={{ fontSize: on ? 15 : 17, fontWeight: '700' }}>{on ? v.account : 'Not signed in'}</Txt><Txt style={[u.note, v.state === 'problem' && { color: C.warn }]}>{on ? cloudWords(v) : v.text || 'Your songs live on this phone'}</Txt></View>{on && v.state === 'idle' && !!v.at && <Icon name="check" color={C.brand} />}</View>
      {on ? (v.state === 'working' ? <View style={s.rail}><View style={{ width: `${Math.max(3, v.share * 100)}%`, height: 4, borderRadius: 2, backgroundColor: C.brand }} /></View> : null)
        : <Button label="Sign in with Google" icon="cloud" kind="white" disabled={busy} onPress={go} />}
    </Card>
    {on && <Card><Row title="Use mobile data" note="Off: only on Wi-Fi" right={<Toggle label="Use mobile data" value={v.mobile} onChange={(x) => void cloud().setMobile(x)} />} /><Line />
      {v.state === 'problem' && /sign in/i.test(v.text) ? <Row title="Sign in again" onPress={go} /> : <Row title="Save now" onPress={() => { engine.feel(); cloud().soon(0); }} />}<Line />
      <Row title="Sign out" onPress={async () => { if (await ask({ title: 'Sign out?', text: 'Your songs stay on this phone and in your Google Drive.', yes: 'Sign out', no: 'Cancel' })) await cloud().signOut(); }} /></Card>}
  </>;
}

export function Account() {
  const below = useBelow(), nav = useNav(), share = useShare(), [songs, setSongs] = useState<S.SongInfo[]>([]), [size, setSize] = useState<number | null>(null);
  const load = async () => { setSongs(await S.listProjects()); setSize(S.sizeOf()); };
  useEffect(() => { void load(); return cloud().onSongs(() => void load()); }, []);
  return (
    <View style={u.grow}>
      <KeptScroll id={'screen/account//'} contentContainerStyle={{ paddingTop: 16, paddingBottom: below, paddingHorizontal: 14, gap: 10 }}>
        <Txt style={s.title}>Account</Txt>
        <Me />
        <Person />
        <View style={{ marginTop: 16, paddingHorizontal: 6 }}><Heading>Your songs in one file</Heading></View>
        <Card><Row title="Share all songs" note={songs.length ? `${songs.length} ${songs.length === 1 ? 'song' : 'songs'} in one .million file` : 'No songs yet'} onPress={() => share.make(songs.map((x) => x.id), 'Million Studio songs')} /><Line /><Row title="Open a .million file" note="Nothing here is replaced" onPress={() => void pickProject(nav)} /></Card>
        <Card style={{ marginTop: 10 }}><Row title="Storage" value={size === null ? undefined : mb(size)} onPress={() => tidyStorage(size ?? 0, undefined, load)} /></Card>
      </KeptScroll>
      {share.sheet}
    </View>
  );
}
const s = StyleSheet.create({
  title: { fontSize: 30, fontWeight: '800', letterSpacing: -0.6, paddingHorizontal: 6, marginBottom: 8 }, face: { width: 54, height: 54, borderRadius: 27, backgroundColor: '#222522', alignItems: 'center', justifyContent: 'center' },
  rail: { height: 4, borderRadius: 2, backgroundColor: '#2C302C', overflow: 'hidden' },
});
