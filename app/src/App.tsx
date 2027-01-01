// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, BackHandler, Linking, PermissionsAndroid, StatusBar, StyleSheet, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

import { giveWidth, useScreen } from './ui/screen';

import { cloud } from './drive';
import { NavContext, type Screen } from './nav';
import { player, usePlayer } from './player';
import { Bottom, FullPlayer, HOME } from './screens/Bottom';
import { Account } from './screens/Account';
import { Create, Home, NewTrack, SongPage, Songs } from './screens/Home';
import { InputLevel, LevelHistory } from './screens/Levels';
import { Export, Guide, Licences, PhoneTest } from './screens/More';
import { Received } from './screens/Project';
import { Settings } from './screens/Settings';
import { Welcome } from './screens/Welcome';
import { StudioScreen } from './screens/Studio';
import { runSelfTest, voiceSong } from './selftest';
import { clearSession, lastSession, listProjects, saveSession } from './storage';
import { followChords, followTempo } from './making';
import { studio, useStudio } from './studio';
import { forget, goTo, screenName } from './trail';
import { Come } from './ui/come';
import { Logo, OPENING_SIZE } from './ui/Logo';
import { Asking } from './ui/Asking';
import { Frost, Under } from './ui/frost';
import { Icon } from './ui/icons';
import { useKeyboard } from './ui/keyboard';
import { LayerHost } from './ui/layer';
import { Tap, Txt } from './ui/parts';
import { Pages } from './ui/swipe';
import { C } from './ui/theme';

export default function App() {
  useEffect(() => { studio().tempoMoved = followTempo; studio().chordsMoved = followChords; }, []);
  const [stack, setStack] = useState<Screen[]>([]), [opening, setOpening] = useState('');
  const [shownAt] = useState(() => Date.now());
  const nav = useMemo(() => ({
    go: (s: Screen) => { if (s.name !== 'studio' && !HOME.includes(s.name as (typeof HOME)[number])) forget(screenName(s)); setStack((x) => goTo(x, s)); }, back: () => setStack((x) => (x.length > 1 ? x.slice(0, -1) : x)), close: (name: Screen['name']) => setStack((x) => (x.length > 1 && x[x.length - 1].name === name ? x.slice(0, -1) : x)), start: (...s: Screen[]) => setStack(s),
    out: (id: string) => setStack((x) => (x.length > 1 ? x.slice(0, -1) : [{ name: 'songs' }, { name: 'song', id }])),
  }), []);

  // Android may have closed the app while the user was in the studio. Then it
  // opens where they stopped, and a recording that was cut short is put back.
  useEffect(() => {
    void (async () => {
      const url = await Linking.getInitialURL().catch(() => null), [scheme, order] = (url ?? '').split('://');
      const st = studio();
      await st.loadSettings();
      if (order !== 'selftest') cloud().begin();
      // Long enough to be seen, short enough not to be in the way.
      const logoSeen = () => new Promise((r) => setTimeout(r, Math.max(0, 900 - (Date.now() - shownAt))));
      if (scheme === 'millionstudio-poc' && order === 'selftest') { nav.start({ name: 'create' }); return void automaticTest(); }
      if (scheme === 'millionstudio-poc' && order === 'record') { await st.newSong('Automatic test'); nav.start({ name: 'studio' }); await st.record(); return; }
      if (scheme === 'millionstudio-poc' && order === 'voice') { const p = await voiceSong(); await st.openSong(p.id); st.set({ panel: 'pitch' }); nav.start({ name: 'studio' }); return; }
      if (scheme === 'millionstudio-poc' && order === 'close-up') { const [x] = await listProjects(); if (x) { await st.openSong(x.id); st.set({ zoom: 400 }); st.seek(48000 * 200); nav.start({ name: 'studio' }); return; } }
      const last = await lastSession();
      // If opening it closed the app twice, stop trying: the song is safe in the list.
      if (last && (last.tries ?? 0) < 2) {
        await saveSession({ ...last, tries: (last.tries ?? 0) + 1 });
        setOpening('Loading your last session');
        const [ok] = await Promise.all([st.resume(last), new Promise((r) => setTimeout(r, 1200))]);
        // Read by the automatic test that kills the app during a recording.
        console.log(`MILLION_SESSION ${JSON.stringify({ ok, song: st.view.project.id === last.projectId, takes: st.view.project.assets.length, frames: st.view.project.assets.map((a) => a.frames), message: st.view.message })}`);
        if (ok) { nav.start({ name: 'home' }, { name: 'studio' }); return; }
      }
      clearSession();
      await logoSeen();
      // Who is here? Asked once.
      if (st.view.settings.me) nav.start({ name: 'home' }); else nav.start({ name: 'home' }, { name: 'welcome' });
    })();
  }, [nav, shownAt]);

  // The studio answers the back key by itself: it closes what is open first, and keeps the song when it closes.
  const inside = ['studio', 'newTrack'].includes(stack[stack.length - 1]?.name ?? ''), back = useCallback(() => { if (inside || stack.length < 2) return false; nav.back(); return true; }, [inside, stack.length, nav]);
  useEffect(() => { const sub = BackHandler.addEventListener('hardwareBackPress', back); return () => sub.remove(); }, [back]);

  const top = stack[stack.length - 1], home = !!top && ['home', 'create', 'songs', 'song', 'account', 'settings'].includes(top.name), place = HOME.findIndex((x) => x === top?.name), listening = home || top?.name === 'guide' || top?.name === 'licences';
  // The engine belongs to the studio while it is open.
  useEffect(() => { if (top && !listening) void player().close(); }, [top, listening]);
  // Android draws the keyboard over the app. What it covers is taken off the bottom, unless Android has already made the window smaller.
  const st0 = useStudio().settings, keys = useKeyboard(), full = useRef(0), [high, setHigh] = useState(0), covered = keys ? Math.max(0, keys - (full.current - high)) : 0;
  return (
    <SafeAreaProvider>
      <View style={{ flex: 1, backgroundColor: C.black }} onLayout={(e) => { const h = e.nativeEvent.layout.height; if (!keys || h > full.current) full.current = h; setHigh(h); giveWidth(e.nativeEvent.layout.width); }}>
      <Middle><SafeAreaView edges={EDGES} style={[s.screen, covered > 0 && { marginBottom: covered }]}>
        <StatusBar barStyle="light-content" />
        <NavContext.Provider value={nav}>
          <View style={{ flex: 1 }}>
          <Under id="app" style={{ flex: 1 }}>
          {!top ? null : place >= 0 ? <Pages at={place} count={HOME.length} onGo={(i) => nav.go({ name: HOME[i] })}>{top.name === 'home' ? <Home /> : top.name === 'create' ? <Create /> : top.name === 'songs' ? <Songs /> : top.name === 'account' ? <Account /> : <Settings onEdge={() => nav.go({ name: 'account' })} />}</Pages> : top.name === 'studio' || top.name === 'newTrack' ? <Come key="studio" style={{ flex: 1 }}><StudioScreen /></Come>
            : <Come key={screenName(top)} style={{ flex: 1 }}>{top.name === 'song' ? <SongPage id={top.id} /> : top.name === 'export' ? <Export parts={top.name === 'export' ? top.parts : undefined} /> : top.name === 'phoneTest' ? <PhoneTest /> : top.name === 'levels' ? <LevelHistory /> : top.name === 'inputLevel' ? <InputLevel /> : top.name === 'welcome' ? <Welcome again={!!st0.me?.name} onDone={() => nav.close('welcome')} /> : top.name === 'guide' ? <Guide kind={top.kind} /> : <Licences />}</Come>}
          {top?.name === 'newTrack' && <NewTrack />}
          </Under>
          {home && !keys && <Bottom on={top.name} />}
          {top && <Notice low={top.name === 'studio' ? 128 : home ? 84 : 24} />}
          </View>
          {/* These reach under Android's own bars. */}
          {listening && <FullPlayer />}{top && <Received stack={stack} />}<LayerHost /><Asking />
        </NavContext.Provider>
      </SafeAreaView></Middle>
      </View>
      {/* Over the whole screen, so the logo stands exactly where Android showed it. */}
      {!top && <View style={s.opening}><Logo />{opening ? <Txt style={s.openingText}>{opening}</Txt> : null}</View>}
    </SafeAreaProvider>
  );
}

/** A short message, and a sign that something is being worked on. */
function Notice({ low }: { low: number }) {
  // A message never lies over keys somebody is playing, and without a button a finger goes through it. Sideways there is no bar below it in the studio.
  const { message, busy, action, tool, good, page } = useStudio(), { wide } = useScreen(), keys = page === 'instrument' ? (wide ? 130 : 220) : 0, mini = !!usePlayer().id && low === 84;
  if (!message && !busy) return null;
  return <View pointerEvents={action && !busy ? 'box-none' : 'none'} style={[s.notice, { bottom: (wide && low === 128 ? 56 : low) + keys + (tool ? 60 : 0) + (mini ? 70 : 0) }]}><Come from={18} style={s.noticeBox}><Frost corner={18} whole="#2A2E2A" />{busy ? <ActivityIndicator size="small" color={C.brand} /> : null}{good && !busy ? <Icon name="check" size={17} color={C.brand} /> : null}<Txt style={[{ flexShrink: 1, lineHeight: 20 }, good && !busy && { color: C.brand, fontWeight: '700' }]}>{busy ? `${busy}...` : message}</Txt>{action && !busy ? <Tap label={action.label} onPress={() => { studio().hush(); action.run(); }} style={s.noticeAction}><Txt style={{ color: C.brand, fontWeight: '700' }}>{action.label}</Txt></Tap> : null}</Come></View>;
}

// Lets the automatic build test start without a finger on the screen.
async function automaticTest(): Promise<void> {
  if ((await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO)) !== PermissionsAndroid.RESULTS.GRANTED) return;
  const r = await runSelfTest({ seconds: 10 });
  // Android cuts a line off after 4 KB, so it comes in pieces.
  const text = JSON.stringify(r), size = 900, all = Math.ceil(text.length / size);
  for (let i = 0; i < all; i++) console.log(`MILLION_RESULT ${i + 1}/${all} ${text.slice(i * size, (i + 1) * size)}|`);
}

/** Sideways, the same room stays free on the left and on the right. */
const EDGES = ['top', 'bottom'] as const;
function Middle({ children }: { children: ReactNode }) { const { pad } = useScreen(); return <View style={{ flex: 1, paddingHorizontal: pad }}>{children}</View>; }

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.black }, opening: { ...StyleSheet.absoluteFill, backgroundColor: C.black, alignItems: 'center', justifyContent: 'center' }, openingText: { position: 'absolute', left: 20, right: 20, top: '50%', marginTop: OPENING_SIZE / 2 + 30, textAlign: 'center', fontSize: 17, fontWeight: '600' },
  notice: { position: 'absolute', left: 16, right: 16, alignItems: 'center' }, noticeAction: { minHeight: 36, marginVertical: -8, marginRight: -8, paddingHorizontal: 12, justifyContent: 'center' }, noticeBox: { maxWidth: 420, flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 18, paddingHorizontal: 16, paddingVertical: 11, elevation: 14 },
});
