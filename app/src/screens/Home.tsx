// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { SECTIONS } from '../guide';
import { useNav } from '../nav';
import * as S from '../storage';
import { studio, useStudio } from '../studio';
import { Cover } from '../ui/Cover';
import { Icon, type IconName } from '../ui/icons';
import { AskName, Button, Dots, Heading, Menu, Round, Tap, Txt, u } from '../ui/parts';
import { C } from '../ui/theme';
import { dayText, lengthText, momentText } from '../ui/time';

// Create, Songs and one song's own page.

export function TabBar({ on }: { on: 'songs' | 'create' | 'settings' }) {
  const nav = useNav();
  const item = (name: 'songs' | 'settings', label: string, icon: IconName) => (
    <Tap label={label} on={on === name} onPress={() => nav.start({ name })} style={s.tab}><Icon name={icon} size={22} color={on === name ? C.white : C.soft} /><Txt style={[s.tabText, on === name && { color: C.white }]}>{label}</Txt></Tap>
  );
  return (
    <View style={s.tabs}>
      {item('songs', 'Songs', 'folder')}
      <Tap label="Create" on={on === 'create'} onPress={() => nav.start({ name: 'create' })} style={[s.plus, on === 'create' && { backgroundColor: C.white }]}><Icon name="plus" size={24} color={on === 'create' ? C.black : C.ink} /></Tap>
      {item('settings', 'Settings', 'tune')}
    </View>
  );
}

function useSongs(deleted = false) {
  const [songs, setSongs] = useState<S.SongInfo[] | null>(null);
  const load = useCallback(async () => setSongs(await S.listProjects(deleted)), [deleted]);
  useEffect(() => { setSongs(null); void load(); }, [load]);
  return { songs, load };
}

/** Every new song gets its name first. */
function useNaming() {
  const [name, setName] = useState<string | null>(null), then = useRef<() => unknown>(() => {});
  return {
    ask: (next: () => unknown) => { then.current = next; void studio().freeName().then(setName); },
    dialog: <AskName title="Name your song" action="Create" value={name} onClose={() => setName(null)} onDone={async (title) => { await studio().newSong(title); await then.current(); }} />,
  };
}

export function Create() {
  const nav = useNav(), { songs } = useSongs(), naming = useNaming();
  const start = (then?: () => unknown) => naming.ask(async () => { nav.go({ name: 'studio' }); await then?.(); });
  const tool = (label: string, icon: IconName, go: () => void) => <Tap label={label} onPress={go} style={s.tool}><View style={s.toolIcon}><Icon name={icon} size={24} /></View><Txt style={s.toolText}>{label}</Txt></Tap>;
  return (
    <View style={u.grow}>
      <ScrollView contentContainerStyle={s.page}>
        <Txt style={s.title}>Create</Txt>
        <View style={s.start}>
          <Tap label="Start new song" onPress={() => start(() => nav.go({ name: 'newTrack' }))} style={s.big}><Icon name="plus" size={26} color={C.ink} /><Txt style={s.bigText}>Start new song</Txt></Tap>
          <View style={u.pair}>
            <Tap label="Import file" onPress={() => start(() => studio().importFile())} style={s.half}><Icon name="note" size={23} /><Txt style={u.rowTitle}>Import file</Txt></Tap>
            <Tap label="Record audio" onPress={() => start(() => studio().set({ panel: 'voice' }))} style={s.half}><Icon name="mic" size={23} /><Txt style={u.rowTitle}>Record audio</Txt></Tap>
          </View>
        </View>
        {songs && songs.length > 0 && <View><View style={s.pad}><Heading>Recent songs</Heading></View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.recent}>
            {songs.slice(0, 8).map((x) => <Tap key={x.id} label={`Open ${x.title}`} onPress={() => nav.go({ name: 'song', id: x.id })} style={s.recentItem}><Cover seed={x.id} /><View style={{ maxWidth: 140 }}><Txt style={u.rowTitle} lines={1}>{x.title}</Txt><Txt style={u.note}>{dayText(x.modifiedAt).split(',')[0]}</Txt></View></Tap>)}
          </ScrollView></View>}
        <View style={s.pad}><Heading>Tools</Heading>
          <View style={s.tools}>
            {tool('Lyrics', 'pen', () => start(() => studio().set({ tab: 'lyrics' })))}
            {tool('Delay fix', 'phones', () => nav.go({ name: 'settings' }))}
            {tool('Engine test', 'check', () => nav.go({ name: 'phoneTest' }))}
            {tool('Licences', 'folder', () => nav.go({ name: 'licences' }))}
          </View>
        </View>
        <View style={s.pad}><Heading>Learn</Heading>
          {SECTIONS.filter((x) => ['Chorus', 'Verse', 'Bridge'].includes(x.kind)).reverse().map((x) => (
            <Tap key={x.kind} label={`How to write a ${x.kind.toLowerCase()}`} onPress={() => nav.go({ name: 'guide', kind: x.kind })} style={s.learn}><View style={u.grow}><Txt style={u.rowTitle}>How to write a {x.kind.toLowerCase()}</Txt><Txt style={u.note}>1 minute read, works offline</Txt></View><Icon name="right" size={18} /></Tap>
          ))}
        </View>
      </ScrollView>
      <TabBar on="create" />
      {naming.dialog}
    </View>
  );
}

export function Songs() {
  const nav = useNav(), naming = useNaming(), [deleted, setDeleted] = useState(false), { songs, load } = useSongs(deleted);
  const [find, setFind] = useState<string | null>(null), [byName, setByName] = useState(false), [menu, setMenu] = useState<S.SongInfo | null>(null), [rename, setRename] = useState<S.SongInfo | null>(null);
  const shown = useMemo(() => {
    const list = (songs ?? []).filter((x) => !find || x.title.toLowerCase().includes(find.toLowerCase()));
    return byName ? [...list].sort((a, b) => a.title.localeCompare(b.title)) : list;
  }, [songs, find, byName]);
  return (
    <View style={u.grow}>
      <ScrollView contentContainerStyle={s.page} keyboardShouldPersistTaps="handled">
        <View style={s.head}>
          {find === null ? <Txt style={[s.title, u.grow, { paddingHorizontal: 0 }]}>Songs</Txt> : <TextInput value={find} onChangeText={setFind} autoFocus placeholder="Search songs" placeholderTextColor={C.soft} selectionColor={C.brand} style={[u.input, u.grow]} accessibilityLabel="Search songs" />}
          <Round icon={find === null ? 'search' : 'x'} label={find === null ? 'Search songs' : 'Close search'} onPress={() => setFind(find === null ? '' : null)} />
        </View>
        <View style={s.switch}>{(['My songs', 'Deleted'] as const).map((t, i) => <Tap key={t} label={t} on={deleted === !!i} onPress={() => setDeleted(!!i)} style={[s.switchItem, deleted === !!i && s.switchOn]}><Txt style={[u.rowTitle, deleted !== !!i && { color: C.soft }]}>{t}</Txt></Tap>)}</View>
        <View style={s.sort}>
          <Txt style={[u.rowTitle, u.grow]}>{deleted ? 'Kept for 30 days' : byName ? 'A to Z' : 'Newest first'}</Txt>
          <Tap label="Change order" onPress={() => setByName(!byName)} style={u.bare}><Icon name="sort" /></Tap>
          {!deleted && <Button label="New" icon="plus" kind="white" style={{ minHeight: 40, paddingHorizontal: 16 }} onPress={() => naming.ask(() => { nav.go({ name: 'studio' }); nav.go({ name: 'newTrack' }); })} />}
        </View>
        {songs && !shown.length && <Txt style={s.empty}>{find ? 'No song has that name.' : deleted ? 'Nothing here. Deleted songs wait here for 30 days.' : 'No songs yet. Tap New to start your first one.'}</Txt>}
        {shown.map((x) => (
          <View key={x.id} style={s.song}>
            <Tap label={`Open ${x.title}`} disabled={deleted} onPress={() => nav.go({ name: 'song', id: x.id })} style={s.songMain}><Cover seed={x.id} /><View style={u.grow}><Txt style={{ fontSize: 16, fontWeight: '600' }} lines={1}>{x.title}</Txt><Txt style={u.note}>{x.frames ? `${lengthText(x.frames)}, ${dayText(x.modifiedAt).replace(/^[TY]/, (c) => c.toLowerCase())}` : dayText(x.modifiedAt)}</Txt></View></Tap>
            <Dots label={`Options for ${x.title}`} onPress={() => setMenu(x)} />
          </View>
        ))}
      </ScrollView>
      <TabBar on="songs" />
      {naming.dialog}
      <Menu title={menu?.title} onClose={() => setMenu(null)} items={menu && (deleted ? [
        { label: 'Bring back', icon: 'undo', onPress: () => { S.restoreProject(menu.id); void load(); } },
        { label: 'Delete for good', icon: 'trash', danger: true, onPress: () => Alert.alert('Delete for good?', `"${menu.title}" and all its recordings will be erased. This cannot be undone.`, [{ text: 'Cancel' }, { text: 'Delete', style: 'destructive', onPress: () => { S.deleteProject(menu.id); void load(); } }]) },
      ] : [
        { label: 'Open in studio', icon: 'mixer', onPress: async () => { if (await studio().openSong(menu.id)) nav.go({ name: 'studio' }); } },
        { label: 'Rename', icon: 'pen', onPress: () => setRename(menu) },
        { label: 'Delete', icon: 'trash', danger: true, note: 'You can bring it back for 30 days', onPress: async () => { await S.trashProject(menu.id); await load(); } },
      ])} />
      <AskName title="Rename song" action="Save" value={rename?.title ?? null} onClose={() => setRename(null)} onDone={async (title) => { const id = rename!.id; await S.saveProject({ ...(await S.openProject(id)).project, title }); await load(); }} />
    </View>
  );
}

export function SongPage({ id }: { id: string }) {
  const nav = useNav(), v = useStudio(), [versions, setVersions] = useState<S.Version[]>([]), [menu, setMenu] = useState(false), [rename, setRename] = useState<string | null>(null), [ready, setReady] = useState(false), [old, setOld] = useState<S.Version | null>(null);
  // Opening it in the studio at once means Play, Export and Studio need no waiting.
  const load = useCallback(async () => { if (await studio().openSong(id)) { setVersions(await S.listVersions(id)); setReady(true); } else nav.back(); }, [id, nav]);
  useEffect(() => { void load(); return () => { void studio().stop(); }; }, [load]);
  if (!ready) return <View style={u.grow} />;
  const p = v.project, frames = Math.max(0, ...p.tracks.flatMap((t) => t.clips.map((c) => (c.type === 'audio' ? c.startFrame + c.lengthFrames : 0))));
  return (
    <View style={u.grow}>
      <ScrollView contentContainerStyle={s.page}>
        <View style={s.bar}><Round icon="back" label="Back" onPress={nav.back} /><Txt style={[s.barTitle, u.grow]}>Song</Txt><Dots label="Song options" onPress={() => setMenu(true)} /></View>
        <View style={s.top}><Cover seed={p.id} size={104} /><View style={u.grow}><Txt style={s.songTitle} lines={2}>{p.title}</Txt><Txt style={s.fact}>{lengthText(frames)}, {p.tracks.length} {p.tracks.length === 1 ? 'track' : 'tracks'}</Txt><Txt style={s.fact}>{p.tempoMap[0].bpm} BPM, {p.timeSignatures[0]?.numerator ?? 4}/{p.timeSignatures[0]?.denominator ?? 4}</Txt></View></View>
        <View style={[s.pad, { marginTop: 26 }]}><Heading>Current version</Heading>
          <View style={s.now}><Cover seed={`${p.id}now`} /><View><Txt style={u.rowTitle}>{dayText(p.modifiedAt)}</Txt><Txt style={u.note}>Saved on this phone</Txt></View></View>
          <View style={s.actions}>
            <Round icon={v.mode === 'playing' ? 'stop' : 'play'} label={v.mode === 'playing' ? 'Stop' : 'Play'} size={48} disabled={!frames} onPress={() => studio().toggle()} />
            <Round icon="down" label="Export" size={48} disabled={!frames} onPress={() => nav.go({ name: 'export' })} />
            <View style={u.grow} /><Button label="Studio" icon="mixer" kind="main" style={{ paddingHorizontal: 24 }} onPress={() => { nav.go({ name: 'studio' }); }} />
          </View>
        </View>
        <View style={[s.pad, { marginTop: 26 }]}><Heading>Version history</Heading>
          {!versions.length && <Txt style={{ color: C.soft, lineHeight: 21 }}>A version is kept each time you leave the studio after a change, so you can always go back.</Txt>}
          {versions.map((x) => <View key={x.name} style={s.version}><Cover seed={x.name} size={46} /><View style={u.grow}><Txt style={u.rowTitle}>{momentText(x.at)}</Txt><Txt style={u.note}>{x.note}</Txt></View><Dots label={`Options for the version of ${momentText(x.at)}`} onPress={() => setOld(x)} /></View>)}
        </View>
      </ScrollView>
      <TabBar on="songs" />
      <Menu title={p.title} onClose={() => setMenu(false)} items={menu ? [{ label: 'Rename', icon: 'pen', onPress: () => setRename(p.title) }, { label: 'Delete', icon: 'trash', danger: true, note: 'You can bring it back for 30 days', onPress: async () => { await studio().leave(); await S.trashProject(id); nav.start({ name: 'songs' }); } }] : null} />
      <Menu title={old ? momentText(old.at) : ''} onClose={() => setOld(null)} items={old && [{ label: 'Go back to this version', icon: 'undo', note: 'The current one is kept in the list', onPress: async () => { if (await studio().replaceWithVersion(id, old.name)) await load(); } }]} />
      <AskName title="Rename song" action="Save" value={rename} onClose={() => setRename(null)} onDone={(title) => studio().edit({ ...p, title }, 'Renamed the song', { sound: false })} />
    </View>
  );
}

export function NewTrack() {
  const nav = useNav();
  const item = (icon: IconName, title: string, note: string, go: (() => void) | null, main = false) => (
    <Pressable key={title} accessibilityRole="button" accessibilityLabel={title} accessibilityState={{ disabled: !go }} disabled={!go} onPress={go ?? undefined} style={({ pressed }) => [s.kind, pressed && u.pressed]}>
      <View style={[s.kindIcon, main && { backgroundColor: C.brand }]}><Icon name={icon} size={23} color={main ? C.ink : go ? C.white : C.faint} /></View><View style={u.grow}><Txt style={{ fontSize: 16, fontWeight: '600', color: go ? C.white : C.soft }}>{title}</Txt><Txt style={u.note}>{note}</Txt></View>
    </Pressable>
  );
  const bring = (role: 'beat' | 'other') => () => { nav.back(); void studio().importFile(role); };
  const voice = () => { const v = studio().view, empty = v.project.tracks.find((t) => t.role === 'voice' && !t.clips.length); if (empty) studio().set({ trackId: empty.id }); else studio().addVoice(); studio().set({ panel: 'voice', mixer: false }); nav.back(); };
  return (
    <View style={[u.grow, { paddingTop: 14 }]}>
      <View style={s.newSheet}><View style={s.grab} />
        <View style={s.newHead}><Txt style={[u.grow, { fontSize: 24, fontWeight: '800' }]}>New track</Txt><Tap label="Close" onPress={nav.back} style={u.bare}><Icon name="x" size={21} /></Tap></View>
        <ScrollView>
          {item('mic', 'Voice or audio', 'Record with effects', voice, true)}{item('note', 'Beat', 'Bring in an instrumental', bring('beat'))}{item('down', 'Sound from a video', 'Only the audio is kept', bring('beat'))}
          <Txt style={s.later}>Coming later</Txt>{item('metro', 'Drum pads', 'After the first release', null)}{item('loop', 'Instruments', 'After the first release', null)}
        </ScrollView>
        <Button label="Import file" icon="note" style={{ minHeight: 56, borderRadius: 20, marginBottom: 18 }} onPress={bring('other')} />
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  page: { paddingTop: 16, paddingBottom: 30 }, pad: { paddingHorizontal: 20, marginTop: 24 }, title: { fontSize: 30, fontWeight: '800', letterSpacing: -0.6, paddingHorizontal: 20 },
  start: { margin: 16, padding: 14, gap: 10, borderRadius: 28, backgroundColor: '#0B0C0B', borderWidth: 1, borderColor: 'rgba(255,255,255,0.07)' }, big: { height: 92, borderRadius: 20, backgroundColor: C.brand, alignItems: 'center', justifyContent: 'center', gap: 6 }, bigText: { color: C.ink, fontSize: 16, fontWeight: '700' },
  half: { flex: 1, height: 88, borderRadius: 20, backgroundColor: C.card, borderWidth: 1, borderColor: C.cardLine, alignItems: 'center', justifyContent: 'center', gap: 8 },
  recent: { paddingHorizontal: 20, gap: 22 }, recentItem: { flexDirection: 'row', alignItems: 'center', gap: 12 }, tools: { flexDirection: 'row', marginHorizontal: -8 }, tool: { flex: 1, alignItems: 'center', gap: 8 }, toolIcon: { width: 60, height: 60, borderRadius: 30, backgroundColor: C.card, borderWidth: 1, borderColor: C.cardLine, alignItems: 'center', justifyContent: 'center' }, toolText: { fontSize: 13, fontWeight: '500' },
  learn: { minHeight: 62, borderRadius: 20, backgroundColor: C.card, borderWidth: 1, borderColor: C.cardLine, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
  tabs: { height: 72, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 22, backgroundColor: '#161816', borderTopWidth: 1, borderColor: C.glassLine }, tab: { flex: 1, alignItems: 'center', gap: 3 }, tabText: { fontSize: 11, fontWeight: '600', color: C.soft }, plus: { width: 48, height: 48, borderRadius: 24, marginHorizontal: 26, backgroundColor: C.brand, alignItems: 'center', justifyContent: 'center' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 20, minHeight: 50 }, switch: { flexDirection: 'row', gap: 26, paddingHorizontal: 20, marginTop: 8 }, switchItem: { height: 42, justifyContent: 'center', borderBottomWidth: 2, borderColor: 'transparent' }, switchOn: { borderColor: C.white },
  sort: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 20, marginTop: 14, marginBottom: 6 }, empty: { color: C.soft, paddingHorizontal: 20, paddingVertical: 24, lineHeight: 21 }, song: { flexDirection: 'row', alignItems: 'center', minHeight: 76, paddingLeft: 20, paddingRight: 12 }, songMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 14 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14 }, barTitle: { fontSize: 19, fontWeight: '700' }, top: { flexDirection: 'row', alignItems: 'center', gap: 18, paddingHorizontal: 20, marginTop: 18 }, songTitle: { fontSize: 24, fontWeight: '800' }, fact: { color: C.soft, marginTop: 4 },
  now: { flexDirection: 'row', alignItems: 'center', gap: 14 }, actions: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 16 }, version: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 66, marginRight: -8 },
  newSheet: { flex: 1, backgroundColor: C.card, borderTopLeftRadius: 30, borderTopRightRadius: 30, borderWidth: 1, borderColor: C.cardLine, paddingHorizontal: 22 }, grab: { alignSelf: 'center', width: 52, height: 5, borderRadius: 3, marginTop: 10, backgroundColor: 'rgba(255,255,255,0.28)' }, newHead: { flexDirection: 'row', alignItems: 'center', marginTop: 18, marginBottom: 6 },
  kind: { flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 76 }, kindIcon: { width: 50, height: 50, borderRadius: 25, backgroundColor: '#222522', alignItems: 'center', justifyContent: 'center' }, later: { fontSize: 17, fontWeight: '700', color: C.soft, marginTop: 14, marginBottom: 4 },
});
