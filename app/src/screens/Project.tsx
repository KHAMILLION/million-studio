// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import * as DocumentPicker from 'expo-document-picker';
import * as Sharing from 'expo-sharing';
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import { cloud } from '../drive';
import { engine, type Shared } from '../engine';
import { useNav, type Nav, type Screen } from '../nav';
import { player } from '../player';
import { isProjectFile, songName } from '../received';
import * as S from '../storage';
import { studio } from '../studio';
import { AskName, Button, Later, Sheet, Tap, Txt, u } from '../ui/parts';
import { Icon } from '../ui/icons';
import { C } from '../ui/theme';

// Songs on their way out and in. A project file (.million) holds everything a
// song is made of, so somebody else can go on working on it. And other apps
// can hand over a sound or a video, which becomes a new song.

const ONE = 'Opens in Million Studio with all tracks, effects and lyrics.';
/** Makes one file of some songs, and then asks where it should go. */
export function useShare() {
  const [made, setMade] = useState<{ uri: string; name: string; many: boolean } | null>(null), [placed, setPlaced] = useState('');
  const close = () => { if (made) S.deleteFile(made.uri); setMade(null); setPlaced(''); };
  return {
    make: (ids: string[], title: string) => studio().run(ids.length === 1 ? 'Packing your song' : 'Packing your songs', async () => {
      if (!ids.length) throw new Error('There is no song to share yet.');
      const need = ids.reduce((n, id) => n + S.sizeOf(id), 0) / 1e6 + 50, free = engine.deviceInfo().freeStorageMb;
      if (free < need) throw new Error(`This needs about ${Math.round(need)} MB, and only ${free} MB is free.`);
      const file = S.backupFile(title);
      await S.packSongs(ids, file.uri, studio().chains().filter((x) => !x.auto));
      setMade({ ...file, many: ids.length > 1 });
    }),
    sheet: made && <Sheet title={made.name.replace(/\.million$/, '')} onClose={close}><View style={{ paddingHorizontal: 20, gap: 10 }}>
      <Txt style={{ color: placed ? C.brand : C.soft, lineHeight: 21, marginBottom: 6 }}>{placed || (made.many ? 'Keep it outside this phone too, or it is gone when the phone is.' : ONE)}</Txt>
      <Button label="Share" icon="share" kind="main" onPress={() => { void Sharing.shareAsync(made.uri, { mimeType: 'application/octet-stream' }); }} />
      <Button label="Save to Downloads" icon="down" disabled={!!placed} onPress={() => studio().run('Saving', async () => setPlaced(`Saved in ${await engine.saveToDownloads(made.uri, made.name)}`))} />
      {!made.many && <Tap label="Send to a friend. Comes later" onPress={() => studio().say('Sending to friends comes later')} style={[u.row, { paddingHorizontal: 4 }]}><Icon name="user" size={20} color={C.soft} /><Txt style={[u.grow, { marginLeft: 12, fontWeight: '600', color: C.soft }]}>Send to a friend</Txt><Later /></Tap>}
    </View></Sheet>,
  };
}
export const PROJECT_NOTE = ONE;

/** Takes the songs out of a project file and goes to them. Nothing on the phone is replaced. */
export async function openProjectFile(uri: string, nav: Nav, stay = false): Promise<void> {
  const st = studio();
  await st.run('Opening', async () => {
    await player().close();
    const r = await S.openBackup(uri), mine = st.chains(), fresh = r.presets.filter((x) => !mine.some((m) => m.id === x.id)), all = r.added + r.same;
    if (r.loose) { await openLoose(r.loose, nav, stay); return; }
    if (fresh.length) await st.changeSettings({ chains: [...mine, ...fresh] });
    if (!all) { st.say(fresh.length === 1 ? `${fresh[0].name} is in My presets` : fresh.length ? `${fresh.length} presets are in My presets` : r.presets.length ? 'You have this preset already' : 'There is no song in this file', null, fresh.length > 0); return; }
    cloud().soon();
    if (stay) { /* the song that is open stays open */ } else if (all === 1) nav.start({ name: 'home' }, { name: 'songs' }, { name: 'song', id: r.first }); else nav.start({ name: 'home' }, { name: 'songs' });
    st.say(!r.added ? (all === 1 ? 'This song is here already' : 'All of these songs are here already') : r.added === 1 ? 'The song is here' : `${r.added} songs are here`, null, r.added > 0);
  });
}
/** The song file out of Google Drive. The song itself is on this phone, or it is fetched from there. */
async function openLoose({ id, title }: { id: string; title: string }, nav: Nav, stay: boolean): Promise<void> {
  const st = studio(), here = async () => (await S.listProjects()).some((x) => x.id === id);
  if (!await here() && cloud().view.account) { st.set({ busy: `Bringing ${title} from your Google Drive` }); await cloud().now(); }
  if (!await here()) throw new Error(cloud().view.account ? `The sounds of ${title} are not in this file. Ask its owner to share the song from the app, as a .million file.` : `The sounds of ${title} are in Google Drive. Sign in under Account, and the song comes by itself.`);
  if (!stay) nav.start({ name: 'home' }, { name: 'songs' }, { name: 'song', id });
  st.say(`${title} is here`, null, true);
}
/** Lets the user look for a project file on the phone. */
export async function pickProject(nav: Nav): Promise<void> {
  const picked = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: false });
  if (!picked.canceled) await openProjectFile(picked.assets[0].uri, nav);
}

/** Waits for what other apps hand over. `stack` is where the user is now. */
export function Received({ stack }: { stack: Screen[] }) {
  const nav = useNav(), [files, setFiles] = useState<Shared[]>([]), [name, setName] = useState<string | null>(null), top = stack[stack.length - 1]?.name, ready = !!top && top !== 'welcome', act = useRef(stack), busy = useRef(false);
  act.current = stack;
  useEffect(() => { setFiles(engine.shared()); return engine.onShared(setFiles); }, []);
  useEffect(() => {
    if (!files.length || !ready || busy.current) return;
    busy.current = true;
    void (async () => {
      try {
        const st = studio();
        // A preset comes in without leaving the song.
        const preset = files.find((x) => isProjectFile(x) && / preset( ?\(\d+\))?\.million$/i.test(x.name));
        if (preset && act.current.some((x) => x.name === 'studio')) { setFiles([]); await openProjectFile(preset.uri, nav, true); return; }
        // A song that is open is left the usual way, which asks when it has changes.
        if (act.current.some((x) => x.name === 'studio')) { if (!await st.leaving(() => nav.go({ name: 'studio' }))) { setFiles([]); return; } }
        nav.start({ name: 'home' });
        const project = files.find(isProjectFile);
        if (project) { setFiles([]); await openProjectFile(project.uri, nav); return; }
        await player().close();
        setName(songName(files[0].name) || await st.freeName());
      } finally { busy.current = false; }
    })();
  }, [files, ready, nav]);
  const make = async (title: string) => {
    const st = studio(), list = files; setFiles([]);
    await st.newSong(title);
    nav.start({ name: 'home' }, { name: 'studio' });
    let some = false;
    for (const f of list) { if (st.full()) break; some = await st.bring(f) || some; }
    // Nothing could be read, so there is no song either.
    if (!some) { await st.abandon(); nav.start({ name: 'home' }); }
  };
  return <AskName title="Name your song" action="Create" value={name} onClose={() => { setName(null); setFiles([]); }} onDone={(x) => void make(x)} />;
}
