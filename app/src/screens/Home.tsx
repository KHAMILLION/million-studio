// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import * as DocumentPicker from 'expo-document-picker';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { ask } from '../ask';
import { songLength } from '../edit';
import type { Project } from '../format';
import { SECTIONS } from '../guide';
import { useNav } from '../nav';
import { player, usePlayer } from '../player';
import * as S from '../storage';
import { studio } from '../studio';
import { Cover } from '../ui/Cover';
import { Icon, type IconName } from '../ui/icons';
import { anchorAt, AskName, Button, Dots, Heading, Menu, Round, Tap, Txt, u } from '../ui/parts';
import { KeptScroll, useKept } from '../ui/keep';
import { Sideways } from '../ui/swipe';
import { C } from '../ui/theme';
import { useBelow } from './Bottom';
import { dayText, lengthText, momentText } from '../ui/time';

// Create, Songs and one song's own page.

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
  const nav = useNav(), open = useOpen(), below = useBelow(), { songs } = useSongs(), naming = useNaming(), [held, setHeld] = useState<S.SongInfo | null>(null);
  const start = (then?: () => unknown) => naming.ask(async () => { nav.go({ name: 'studio' }); await then?.(); });
  const tool = (label: string, icon: IconName, go: () => void) => <Tap label={label} onPress={go} style={s.tool}><View style={s.toolIcon}><Icon name={icon} size={24} /></View><Txt style={s.toolText}>{label}</Txt></Tap>;
  return (
    <View style={u.grow}>
      <KeptScroll id={'screen/create//'} contentContainerStyle={[s.page, { paddingBottom: below }]}>
        <Txt style={s.title}>Create</Txt>
        <View style={s.start}>
          <Tap label="Start new song" onPress={() => start(() => nav.go({ name: 'newTrack' }))} style={s.big}><Icon name="plus" size={26} color={C.ink} /><Txt style={s.bigText}>Start new song</Txt></Tap>
          <View style={u.pair}>
            <Tap label="Import file" onPress={() => start(() => studio().importFile())} style={s.half}><Icon name="note" size={23} /><Txt style={u.rowTitle}>Import file</Txt></Tap>
            <Tap label="Record audio" onPress={() => start(() => studio().set({ panel: 'voice' }))} style={s.half}><Icon name="mic" size={23} /><Txt style={u.rowTitle}>Record audio</Txt></Tap>
          </View>
        </View>
        {songs && songs.length > 0 && <View><View style={s.pad}><Heading>Recent songs</Heading></View>
          <Sideways><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.recent}>
            {songs.slice(0, 8).map((x) => <Tap key={x.id} label={`Open ${x.title}`} onPress={() => nav.go({ name: 'song', id: x.id })} onLongPress={(px, py) => { anchorAt(px, py); setHeld(x); }} style={s.recentItem}><Cover seed={x.id} uri={x.cover} /><View style={{ maxWidth: 140 }}><Txt style={u.rowTitle} lines={1}>{x.title}</Txt><Txt style={u.note}>{dayText(x.modifiedAt).split(',')[0]}</Txt></View></Tap>)}
          </ScrollView></Sideways></View>}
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
          {([['Ideas', 'Ideas when you are stuck'], ['Shapes', 'Song shapes that work']] as const).map(([kind, title]) => <Tap key={kind} label={title} onPress={() => nav.go({ name: 'guide', kind })} style={s.learn}><View style={u.grow}><Txt style={u.rowTitle}>{title}</Txt></View><Icon name="right" size={18} /></Tap>)}
        </View>
      </KeptScroll>
      {naming.dialog}
      <Menu pop title={held?.title} onClose={() => setHeld(null)} items={held && [{ label: 'Play', icon: 'play', disabled: !held.frames, onPress: () => player().toggle(held.id, '') }, { label: 'Open in studio', icon: 'mixer', onPress: () => open.studio(held.id) }, { label: 'Export', icon: 'down', disabled: !held.frames, onPress: () => open.export(held.id) }]} />
    </View>
  );
}

export function Songs() {
  const nav = useNav(), open = useOpen(), below = useBelow(), playing = usePlayer(), naming = useNaming(), [deleted, setDeleted] = useKept('screen/songs//deleted', false), { songs, load } = useSongs(deleted);
  const [find, setFind] = useKept<string | null>('screen/songs//find', null), [byName, setByName] = useKept('screen/songs//byName', false), [menu, setMenu] = useState<S.SongInfo | null>(null), [rename, setRename] = useState<S.SongInfo | null>(null);
  const shown = useMemo(() => {
    const list = (songs ?? []).filter((x) => !find || x.title.toLowerCase().includes(find.toLowerCase()));
    return byName ? [...list].sort((a, b) => a.title.localeCompare(b.title)) : list;
  }, [songs, find, byName]);
  return (
    <View style={u.grow}>
      <KeptScroll id={'screen/songs//'} contentContainerStyle={[s.page, { paddingBottom: below }]} keyboardShouldPersistTaps="handled">
        <View style={s.head}>
          {find === null ? <Txt style={[s.title, u.grow, { paddingHorizontal: 0 }]}>Songs</Txt> : <TextInput value={find} onChangeText={setFind} autoFocus={!find} placeholder="Search songs" placeholderTextColor={C.soft} selectionColor={C.brand} style={[u.input, u.grow]} accessibilityLabel="Search songs" />}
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
            <Tap label={`Open ${x.title}`} disabled={deleted} onPress={() => nav.go({ name: 'song', id: x.id })} onLongPress={(px, py) => { anchorAt(px, py); setMenu(x); }} style={s.songMain}><Cover seed={x.id} uri={x.cover} /><View style={u.grow}><Txt style={[{ fontSize: 16, fontWeight: '600' }, playing.id === x.id && { color: C.brand }]} lines={1}>{x.title}</Txt><Txt style={u.note}>{x.frames ? `${lengthText(x.frames)}, ${dayText(x.modifiedAt).replace(/^[TY]/, (c) => c.toLowerCase())}` : dayText(x.modifiedAt)}</Txt></View></Tap>
            <Dots label={`Options for ${x.title}`} onPress={() => setMenu(x)} />
          </View>
        ))}
      </KeptScroll>
      {naming.dialog}
      <Menu pop title={menu?.title} onClose={() => setMenu(null)} items={menu && (deleted ? [
        { label: 'Bring back', icon: 'undo', onPress: () => { S.restoreProject(menu.id); void load(); } },
        { label: 'Delete for good', icon: 'trash', danger: true, onPress: async () => { if (await ask({ title: 'Delete for good?', text: `"${menu.title}" and all its recordings will be erased. This cannot be undone.`, yes: 'Delete', no: 'Cancel', danger: true })) { S.deleteProject(menu.id); await load(); } } },
      ] : [
        { label: 'Play', icon: 'play', disabled: !menu.frames, onPress: () => player().toggle(menu.id, '') },
        { label: 'Open in studio', icon: 'mixer', onPress: () => open.studio(menu.id) },
        { label: 'Export', icon: 'down', disabled: !menu.frames, onPress: () => open.export(menu.id) },
        { label: 'Rename', icon: 'pen', onPress: () => setRename(menu) },
        { label: menu.cover ? 'Change cover' : 'Add a cover', icon: 'image', onPress: async () => { await pickCover(menu.id); await load(); } },
        { label: 'Delete', icon: 'trash', danger: true, line: true, onPress: async () => { if (playing.id === menu.id) await player().close(); await S.trashProject(menu.id); await load(); studio().say(`"${menu.title}" is in Deleted for 30 days`, { label: 'Undo', run: () => { S.restoreProject(menu.id); void load(); } }); } },
      ])} />
      <AskName title="Rename song" action="Save" value={rename?.title ?? null} onClose={() => setRename(null)} onDone={async (title) => { const id = rename!.id; await S.saveProject({ ...(await S.openProject(id)).project, title }, true); player().refresh(id, { title }); await load(); }} />
    </View>
  );
}

/** Lets the user pick a picture and makes it the cover of a song and all its versions. */
async function pickCover(id: string): Promise<void> {
  const picked = await DocumentPicker.getDocumentAsync({ type: 'image/*', copyToCacheDirectory: false });
  if (picked.canceled) return;
  await studio().run('Setting the cover', async () => { const p = await S.setCover((await S.openProject(id)).project, picked.assets[0].uri); player().refresh(id, { cover: S.coverUri(p) }); });
}
/** Opens a song, or an earlier version of it, and then goes on. */
function useOpen() {
  const nav = useNav();
  const load = (id: string, version = '') => (version ? studio().openVersion(id, version) : studio().openSong(id));
  return {
    studio: async (id: string, version = '') => { if (await load(id, version)) nav.go({ name: 'studio' }); },
    export: async (id: string, version = '') => { if (await load(id, version)) nav.go({ name: 'export' }); },
  };
}

function VersionRow({ songId, seed, cover, version, title, note, frames, onOpen, onMenu }: { songId: string; seed: string; cover: string; version: string; title: string; note: string; frames: number; onOpen: () => void; onMenu: () => void }) {
  const now = usePlayer(), mine = now.id === songId && now.version === version, on = mine && now.state !== 'paused';
  return (
    <View style={s.version}>
      <Tap label={on ? `Pause ${title}` : `Play ${title}`} disabled={!frames} onPress={() => player().toggle(songId, version)}><Cover seed={seed} uri={cover} size={52} /><View style={s.playOn}><Icon name={on ? 'pause' : 'play'} size={20} color={mine ? C.brand : C.white} /></View></Tap>
      <Tap label={`Open ${title} in the studio`} onPress={onOpen} onLongPress={(x, y) => { anchorAt(x, y); onMenu(); }} style={s.versionText}><Txt lines={1} style={[u.rowTitle, mine && { color: C.brand }]}>{title}</Txt><Txt lines={2} style={u.note}>{note}</Txt></Tap>
      <Dots label={`Options for ${title}`} onPress={onMenu} />
    </View>
  );
}

export function SongPage({ id }: { id: string }) {
  const nav = useNav(), open = useOpen(), below = useBelow(), [song, setSong] = useState<Project | null>(null), [versions, setVersions] = useState<S.Version[]>([]);
  const [menu, setMenu] = useState<'' | 'song' | 'now' | 'old'>(''), [old, setOld] = useState<S.Version | null>(null), [rename, setRename] = useState<'' | 'song' | 'old'>('');
  const load = useCallback(async () => {
    try { const { project, warnings } = await S.openProject(id); setSong(project); setVersions(await S.listVersions(id)); if (warnings[0]) studio().say(warnings[0]); }
    catch (e) { nav.back(); studio().say(e instanceof Error ? e.message : String(e)); }
  }, [id, nav]);
  useEffect(() => { void load(); }, [load]);
  if (!song) return <View style={u.grow} />;
  const p = song, frames = songLength(p), cover = S.coverUri(p), nameOf = (x: S.Version) => x.title ?? momentText(x.at);
  const later = (work: () => Promise<unknown>) => async () => { await work(); await load(); };
  const erase = async () => { await player().close(); await S.trashProject(id); nav.start({ name: 'songs' }); studio().say(`"${p.title}" is in Deleted for 30 days`, { label: 'Undo', run: () => { S.restoreProject(id); nav.start({ name: 'songs' }, { name: 'song', id }); } }); };
  return (
    <View style={u.grow}>
      <KeptScroll id={`screen/song/${id}/`} contentContainerStyle={[s.page, { paddingBottom: below }]}>
        <View style={s.bar}><Round icon="back" label="Back" onPress={nav.back} /><Txt style={[s.barTitle, u.grow]}>Song</Txt><Dots label="Song options" onPress={() => setMenu('song')} /></View>
        <View style={s.top}><Tap label="Change the cover" onPress={later(() => pickCover(id))}><Cover seed={p.id} uri={cover} size={116} /><View style={s.badge}><Icon name="image" size={16} /></View></Tap>
          <View style={u.grow}><Txt style={s.songTitle} lines={2}>{p.title}</Txt><Txt style={s.fact}>{lengthText(frames)}, {p.tracks.length} {p.tracks.length === 1 ? 'track' : 'tracks'}</Txt><Txt style={s.fact}>{p.tempoMap[0].bpm} BPM, {p.timeSignatures[0]?.numerator ?? 4}/{p.timeSignatures[0]?.denominator ?? 4}</Txt></View></View>
        <View style={[u.pair, { paddingHorizontal: 20, marginTop: 20 }]}><PlayButton id={id} disabled={!frames} /><Button label="Studio" icon="mixer" kind="main" style={u.grow} onPress={() => open.studio(id)} /></View>
        <View style={[s.pad, { marginTop: 28 }]}><Heading>Current version</Heading>
          <VersionRow songId={id} seed={p.id} cover={cover} version="" title={dayText(p.modifiedAt)} note="Saved on this phone" frames={frames} onOpen={() => open.studio(id)} onMenu={() => setMenu('now')} />
        </View>
        <View style={[s.pad, { marginTop: 24 }]}><Heading>Version history</Heading>
          {!versions.length && <Txt style={{ color: C.soft, lineHeight: 21 }}>A version is kept each time you leave the studio after a change, so you can always go back.</Txt>}
          {versions.map((x) => <VersionRow key={x.name} songId={id} seed={p.id} cover={cover} version={x.name} title={nameOf(x)} note={[x.title ? momentText(x.at) : '', x.note].filter(Boolean).join('. ')} frames={x.frames} onOpen={() => open.studio(id, x.name)} onMenu={() => { setOld(x); setMenu('old'); }} />)}
        </View>
      </KeptScroll>
      <Menu pop title={p.title} onClose={() => setMenu('')} items={menu === 'song' ? [
        { label: 'Rename', icon: 'pen', onPress: () => setRename('song') },
        { label: cover ? 'Change cover' : 'Add a cover', icon: 'image', onPress: later(() => pickCover(id)) },
        ...(cover ? [{ label: 'Remove cover', icon: 'x' as const, onPress: later(async () => { await S.changeCover((await S.openProject(id)).project); player().refresh(id, { cover: '' }); }) }] : []),
        { label: 'Export', icon: 'down', disabled: !frames, onPress: () => open.export(id) },
        { label: 'Make a copy', icon: 'dup', onPress: () => studio().run('Copying', async () => { const copy = await S.copyProject(id); nav.go({ name: 'song', id: copy }); }) },
        { label: 'Delete song', icon: 'trash', danger: true, line: true, onPress: erase },
      ] : null} />
      <Menu pop title="Current version" onClose={() => setMenu('')} items={menu === 'now' ? [
        { label: 'Play', icon: 'play', disabled: !frames, onPress: () => player().toggle(id) },
        { label: 'Open in studio', icon: 'mixer', onPress: () => open.studio(id) },
        { label: 'Export', icon: 'down', disabled: !frames, onPress: () => open.export(id) },
      ] : null} />
      <Menu pop title={old ? nameOf(old) : ''} onClose={() => setMenu('')} items={menu === 'old' && old ? [
        { label: 'Play', icon: 'play', disabled: !old.frames, onPress: () => player().toggle(id, old.name) },
        { label: 'Open in studio', icon: 'mixer', onPress: () => open.studio(id, old.name) },
        { label: 'Export', icon: 'down', disabled: !old.frames, onPress: () => open.export(id, old.name) },
        { label: 'Rename', icon: 'pen', onPress: () => setRename('old') },
        { label: 'Make it the current one', icon: 'undo', note: 'The current one stays in the list', onPress: later(async () => { await player().close(); await studio().replaceWithVersion(id, old.name); }) },
        { label: 'Delete version', icon: 'trash', danger: true, line: true, onPress: later(async () => { if (await ask({ title: 'Delete this version?', text: 'Only this version goes. Your song and its recordings stay.', yes: 'Delete', no: 'Cancel', danger: true })) S.deleteVersion(id, old.name); }) },
      ] : null} />
      <AskName title={rename === 'song' ? 'Rename song' : 'Name this version'} action="Save" value={rename === 'song' ? p.title : rename === 'old' && old ? old.title ?? '' : null} onClose={() => setRename('')} onDone={(title) => {
        void later(async () => { if (rename === 'song') { await S.saveProject({ ...(await S.openProject(id)).project, title }, true); player().refresh(id, { title }); } else if (old) await S.renameVersion(id, old.name, title); })();
      }} />
    </View>
  );
}
function PlayButton({ id, disabled }: { id: string; disabled: boolean }) {
  const now = usePlayer(), on = now.id === id && !now.version && now.state !== 'paused';
  return <Button label={on ? 'Pause' : 'Play'} icon={on ? 'pause' : 'play'} kind="white" disabled={disabled} style={u.grow} onPress={() => player().toggle(id, '')} />;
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
  start: { margin: 16, padding: 14, gap: 10, borderRadius: 28, backgroundColor: '#0D0F0D' }, big: { height: 92, borderRadius: 20, backgroundColor: C.brand, alignItems: 'center', justifyContent: 'center', gap: 6 }, bigText: { color: C.ink, fontSize: 16, fontWeight: '700' },
  half: { flex: 1, height: 88, borderRadius: 20, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center', gap: 8 },
  recent: { paddingHorizontal: 20, gap: 22 }, recentItem: { flexDirection: 'row', alignItems: 'center', gap: 12 }, tools: { flexDirection: 'row', marginHorizontal: -8 }, tool: { flex: 1, alignItems: 'center', gap: 8 }, toolIcon: { width: 60, height: 60, borderRadius: 30, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center' }, toolText: { fontSize: 13, fontWeight: '500' },
  learn: { minHeight: 62, borderRadius: 20, backgroundColor: C.card, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 20, minHeight: 50 }, switch: { flexDirection: 'row', gap: 26, paddingHorizontal: 20, marginTop: 8 }, switchItem: { height: 42, justifyContent: 'center', borderBottomWidth: 2, borderColor: 'transparent' }, switchOn: { borderColor: C.white },
  sort: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 20, marginTop: 14, marginBottom: 6 }, empty: { color: C.soft, paddingHorizontal: 20, paddingVertical: 24, lineHeight: 21 }, song: { flexDirection: 'row', alignItems: 'center', minHeight: 76, paddingLeft: 20, paddingRight: 12 }, songMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 14 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14 }, barTitle: { fontSize: 19, fontWeight: '700' }, top: { flexDirection: 'row', alignItems: 'center', gap: 18, paddingHorizontal: 20, marginTop: 18 }, songTitle: { fontSize: 24, fontWeight: '800' }, fact: { color: C.soft, marginTop: 4 },
  version: { flexDirection: 'row', alignItems: 'center', minHeight: 70, marginRight: -10 }, versionText: { flex: 1, minHeight: 60, justifyContent: 'center', paddingLeft: 14 }, playOn: { ...StyleSheet.absoluteFill, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.5)' }, badge: { position: 'absolute', right: 6, bottom: 6, width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.65)' },
  newSheet: { flex: 1, backgroundColor: C.card, borderTopLeftRadius: 30, borderTopRightRadius: 30, paddingHorizontal: 22 }, grab: { alignSelf: 'center', width: 52, height: 5, borderRadius: 3, marginTop: 10, backgroundColor: 'rgba(255,255,255,0.28)' }, newHead: { flexDirection: 'row', alignItems: 'center', marginTop: 18, marginBottom: 6 },
  kind: { flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 76 }, kindIcon: { width: 50, height: 50, borderRadius: 25, backgroundColor: '#222522', alignItems: 'center', justifyContent: 'center' }, later: { fontSize: 17, fontWeight: '700', color: C.soft, marginTop: 14, marginBottom: 4 },
});
