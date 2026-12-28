// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, BackHandler, Linking, PermissionsAndroid, StatusBar, StyleSheet, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

import { NavContext, type Screen } from './nav';
import { Create, NewTrack, SongPage, Songs } from './screens/Home';
import { Export, Guide, Licences, PhoneTest, Settings } from './screens/More';
import { StudioScreen } from './screens/Studio';
import { runSelfTest } from './selftest';
import { clearSession, lastSession, saveSession } from './storage';
import { studio, useStudio } from './studio';
import { Txt } from './ui/parts';
import { C } from './ui/theme';

export default function App() {
  const [stack, setStack] = useState<Screen[]>([]), [opening, setOpening] = useState('');
  const nav = useMemo(() => ({
    go: (s: Screen) => setStack((x) => [...x, s]), back: () => setStack((x) => (x.length > 1 ? x.slice(0, -1) : x)), start: (...s: Screen[]) => setStack(s),
  }), []);

  // Android may have closed the app while the user was in the studio. Then it
  // opens where they stopped, and a recording that was cut short is put back.
  useEffect(() => {
    void (async () => {
      const url = await Linking.getInitialURL().catch(() => null), [scheme, order] = (url ?? '').split('://');
      const st = studio();
      await st.loadSettings();
      if (scheme === 'millionstudio-poc' && order === 'selftest') { nav.start({ name: 'create' }); return void automaticTest(); }
      if (scheme === 'millionstudio-poc' && order === 'record') { await st.newSong(); nav.start({ name: 'studio' }); await st.record(); return; }
      const last = await lastSession();
      // If opening it closed the app twice, stop trying: the song is safe in the list.
      if (last && (last.tries ?? 0) < 2) {
        await saveSession({ ...last, tries: (last.tries ?? 0) + 1 });
        setOpening('Loading your last session');
        const [ok] = await Promise.all([st.resume(last), new Promise((r) => setTimeout(r, 600))]);
        setOpening('');
        // Read by the automatic test that kills the app during a recording.
        console.log(`MILLION_SESSION ${JSON.stringify({ ok, song: st.view.project.id === last.projectId, takes: st.view.project.assets.length, frames: st.view.project.assets.map((a) => a.frames), message: st.view.message })}`);
        if (ok) { nav.start({ name: 'songs' }, { name: 'song', id: last.projectId }, { name: 'studio' }); return; }
      }
      clearSession();
      nav.start({ name: 'create' });
    })();
  }, [nav]);

  const back = useCallback(() => { if (stack.length < 2) return false; nav.back(); return true; }, [stack.length, nav]);
  useEffect(() => { const sub = BackHandler.addEventListener('hardwareBackPress', back); return () => sub.remove(); }, [back]);

  const top = stack[stack.length - 1];
  return (
    <SafeAreaProvider>
      <SafeAreaView style={s.screen}>
        <StatusBar barStyle="light-content" />
        <NavContext.Provider value={nav}>
          {opening ? <View style={s.opening}><ActivityIndicator size="large" color={C.brand} /><Txt style={s.openingText}>{opening}</Txt></View>
            : !top ? null : top.name === 'create' ? <Create /> : top.name === 'songs' ? <Songs /> : top.name === 'song' ? <SongPage id={top.id} /> : top.name === 'newTrack' ? <NewTrack /> : top.name === 'studio' ? <StudioScreen />
            : top.name === 'export' ? <Export /> : top.name === 'settings' ? <Settings /> : top.name === 'phoneTest' ? <PhoneTest /> : top.name === 'guide' ? <Guide kind={top.kind} /> : <Licences />}
        </NavContext.Provider>
        <Notice />
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

/** A short message, and a sign that something is being worked on. */
function Notice() {
  const { message, busy } = useStudio();
  if (!message && !busy) return null;
  return <View pointerEvents="none" style={s.notice}><View style={s.noticeBox} accessibilityLiveRegion="polite">{busy ? <ActivityIndicator size="small" color={C.brand} /> : null}<Txt style={{ flexShrink: 1, lineHeight: 20 }}>{busy ? `${busy}...` : message}</Txt></View></View>;
}

// Lets the automatic build test start without a finger on the screen.
async function automaticTest(): Promise<void> {
  if ((await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO)) !== PermissionsAndroid.RESULTS.GRANTED) return;
  const r = await runSelfTest({ seconds: 10 });
  console.log(`MILLION_RESULT ${JSON.stringify(r)}`);
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.black }, opening: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 18 }, openingText: { fontSize: 17, fontWeight: '600' },
  notice: { position: 'absolute', left: 16, right: 16, bottom: 132, alignItems: 'center' }, noticeBox: { maxWidth: 420, flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 18, paddingHorizontal: 16, paddingVertical: 11, backgroundColor: 'rgba(34,37,34,0.97)', borderWidth: 1, borderColor: C.glassLine },
});
