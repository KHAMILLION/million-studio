// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, BackHandler, Easing, PanResponder, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useNav, type Screen } from '../nav';
import { player, usePlayer } from '../player';
import { studio } from '../studio';
import { engine } from '../engine';
import { COMING, SOFT, useComing } from '../ui/come';
import { Cover } from '../ui/Cover';
import { Frost } from '../ui/frost';
import { Icon } from '../ui/icons';
import { Bare, Dots, Later, Menu, Slider, Tap, Txt, u } from '../ui/parts';
import { Pills } from '../ui/swipe';
import { C, shade } from '../ui/theme';
import { lengthText } from '../ui/time';
import { useScreen } from '../ui/screen';

// What floats at the bottom of the screens outside the studio: the menu, and
// above it the song that is playing. A tap or a swipe up opens the full player.

const NAV = 60, GAP = 12, MINI = 62;
/** Room a page needs at its end, so nothing hides behind what floats there. */
export const useBelow = (): number => { const { wide } = useScreen(), open = !!usePlayer().id; return NAV + GAP * 2 + 20 + (open && !wide ? MINI + 8 : 0); };

export function Bottom({ on }: { on: Screen['name'] }) {
  const nav = useNav(), under = usePlayer().full, { wide } = useScreen(), value = on === 'song' ? 'songs' : on;
  // The mark keeps to its place, so the row can be slid along like the one in the studio. Create stays green, whatever is open.
  return <View pointerEvents={under ? 'none' : 'box-none'} style={[s.bottom, wide && s.bottomFlat]}><MiniPlayer /><View style={s.navBox}><Frost corner={NAV / 2} whole="#1E211E" /><Pills style={s.nav} mark={s.here} value={value} onPick={(name) => { engine.feel(); nav.go({ name: name as (typeof HOME)[number] }); }} items={([['home', 'Home', 'home'], ['songs', 'Songs', 'folder'], ['create', 'Create', 'plus'], ['account', 'Account', 'user'], ['settings', 'Settings', 'gear']] as const).map(([id, label, icon]) => ({ id, label, style: [s.tab, id === 'create' && s.create], face: (here) => <Icon name={icon} size={id === 'create' ? 25 : 23} color={id === 'create' ? C.ink : here ? C.brand : C.white} /> }))} /></View></View>;
}
export const HOME = ['home', 'songs', 'create', 'account', 'settings'] as const;

function Progress() {
  const now = usePlayer(), [part, setPart] = useState(0);
  useEffect(() => player().onTick((f) => setPart(now.length ? Math.round((f / now.length) * 300) / 300 : 0)), [now.length]);
  return <View style={s.thin}><View style={{ height: 2, borderRadius: 1, width: `${part * 100}%`, backgroundColor: C.brand }} /></View>;
}
function MiniPlayer() {
  const now = usePlayer(), y = useRef(new Animated.Value(0)).current, come = useRef(new Animated.Value(0)).current, open = !!now.id, { wide } = useScreen();
  useEffect(() => { y.setValue(0); if (open) Animated.timing(come, { toValue: 1, duration: COMING, easing: SOFT, useNativeDriver: true }).start(); else come.setValue(0); }, [open, y, come]);
  const hands = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dy) > 8 && Math.abs(g.dy) > Math.abs(g.dx), onPanResponderTerminationRequest: () => false,
    onPanResponderMove: (_, g) => y.setValue(Math.max(-40, g.dy)),
    onPanResponderRelease: (_, g) => { if (g.dy > 36 || g.vy > 0.7) void player().close(); else { if (g.dy < -16 || g.vy < -0.4) player().setFull(true); Animated.timing(y, { toValue: 0, duration: 140, useNativeDriver: true }).start(); } },
    onPanResponderTerminate: () => y.setValue(0),
  }).panHandlers, [y]);
  if (!open) return null;
  const playing = now.state !== 'paused';
  return (
    <Animated.View {...hands} style={[s.mini, wide && s.miniFlat, { opacity: come, transform: [{ translateY: Animated.add(y, come.interpolate({ inputRange: [0, 1], outputRange: [-46, 0] })) }] }]}>
      <Frost corner={18} whole="#242824" />
      <Tap label={`Open the player. ${now.title}`} onPress={() => player().setFull(true)} style={s.miniMain}><Cover seed={now.seed} uri={now.cover} size={44} /><View style={u.grow}><Txt lines={1} style={{ fontSize: 14, fontWeight: '700' }}>{now.title}</Txt><Txt lines={1} style={{ fontSize: 12, color: now.message ? C.warn : C.soft, marginTop: 1 }}>{now.message || now.about}</Txt></View></Tap>
      <Bare icon={playing ? 'pause' : 'play'} size={22} label={playing ? 'Pause' : 'Play'} onPress={() => player().toggle()} /><Bare icon="x" size={17} color={C.soft} label="Close the player" onPress={() => player().close()} />
      <Progress />
    </Animated.View>
  );
}

function Times() {
  const now = usePlayer(), [at, setAt] = useState(0);
  useEffect(() => player().onTick(setAt), []);
  return <View><Slider big calm label="Place in the song" value={Math.min(at, now.length)} max={Math.max(1, now.length)} text={`${lengthText(at)} of ${lengthText(now.length)}`} onChange={player().hold} onDone={player().seek} /><View style={s.times}><Txt style={s.time}>{lengthText(at)}</Txt><Txt style={s.time}>{lengthText(now.length)}</Txt></View></View>;
}
/** The whole-screen player. Swipe down, the arrow or Back make it small again. */
export function FullPlayer() {
  const now = usePlayer();
  return now.full && now.id ? <Full /> : null;
}
function Full() {
  const now = usePlayer(), nav = useNav(), edge = useSafeAreaInsets(), { width, height, wide } = useScreen(), y = useRef(new Animated.Value(0)).current, come = useComing(340), [menu, setMenu] = useState(false), scrolled = useRef(0);
  const go = (to: number, done?: () => void) => Animated.timing(y, { toValue: to, duration: 220, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start(({ finished }) => { if (finished) done?.(); });
  const away = useRef(() => {}); away.current = () => go(height, () => player().setFull(false));
  useEffect(() => { const sub = BackHandler.addEventListener('hardwareBackPress', () => { away.current(); return true; }); return () => sub.remove(); }, []);
  // Only the top line and the cover pull the player down. Everywhere else a finger scrolls the page, wherever it lands.
  const hands = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) => g.dy > 10 && g.dy > Math.abs(g.dx) * 1.4 && scrolled.current <= 0, onPanResponderTerminationRequest: () => false,
    onPanResponderMove: (_, g) => y.setValue(Math.max(0, g.dy)),
    onPanResponderRelease: (_, g) => { if (g.dy > 110 || g.vy > 0.6) away.current(); else go(0); }, onPanResponderTerminate: () => go(0),
  }).panHandlers, []);
  const playing = now.state !== 'paused', size = wide ? Math.min(210, height - 130) : Math.min(width - 56, height * 0.42);
  const leave = (to: 'studio' | 'export') => async () => { const { id, version } = now; await player().close(); if (version ? await studio().openVersion(id, version) : await studio().openSong(id)) nav.go({ name: to }); };
  return (
    <Animated.View style={[StyleSheet.absoluteFill, { elevation: 20, backgroundColor: C.black, paddingTop: edge.top, paddingBottom: edge.bottom, opacity: come, transform: [{ translateY: Animated.add(y, come.interpolate({ inputRange: [0, 1], outputRange: [-80, 0] })) }] }]}>
      <View {...hands} style={s.fullTop}><Bare icon="chev" size={24} label="Make the player small" onPress={() => away.current()} /><Txt style={s.from}>{now.version ? 'Earlier version' : 'Your songs'}</Txt><Dots label="Options for this song" onPress={() => setMenu(true)} /></View>
      <ScrollView showsVerticalScrollIndicator={false} scrollEventThrottle={32} onScroll={(e) => { scrolled.current = e.nativeEvent.contentOffset.y; }} contentContainerStyle={{ paddingHorizontal: 28, paddingBottom: 40 }}>
        <View style={wide && { flexDirection: 'row', alignItems: 'center', gap: 28 }}>
        <View {...hands} style={{ alignItems: 'center', marginTop: wide ? 0 : Math.max(8, height * 0.03) }}><Cover seed={now.seed} uri={now.cover} size={size} /></View>
        <View style={wide && u.grow}><Txt lines={2} style={[s.fullTitle, wide && { marginTop: 0 }]}>{now.title}</Txt><Txt style={{ color: now.message ? C.warn : C.soft, marginTop: 4, marginBottom: 14 }}>{now.message || now.about}</Txt>
        <Times />
        <View style={s.controls}>
          <Bare icon="loop" size={22} label={now.repeat ? 'Repeat is on' : 'Repeat is off'} color={now.repeat ? C.brand : C.white} onPress={() => player().setRepeat(!now.repeat)} />
          <Bare icon="prev" size={27} label="Song before" onPress={() => player().step(-1)} />
          <Tap label={playing ? 'Pause' : 'Play'} onPress={() => player().toggle()} style={s.play}><Icon name={playing ? 'pause' : 'play'} size={30} color={C.ink} /></Tap>
          <Bare icon="next" size={27} label="Next song" disabled={!now.after} onPress={() => player().step(1)} />
          <Bare icon="mixer" size={22} label="Open in studio" onPress={leave('studio')} />
        </View></View></View>
        {now.lyrics.length > 0 && <View style={s.words}><View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 14 }}><Txt style={[u.grow, { fontSize: 16, fontWeight: '700' }]}>Lyrics</Txt><Txt style={{ fontSize: 13, color: C.soft }}>Follow the song</Txt><Later /></View>{now.lyrics.map((l) => <View key={l.id} style={{ marginBottom: 18 }}>{l.name ? <View style={[s.kind, { backgroundColor: shade(l.kind).bg }]}><Txt style={{ fontSize: 12, fontWeight: '700', color: shade(l.kind).ink }}>{l.name}</Txt></View> : null}<Txt style={s.line}>{l.text.trim()}</Txt></View>)}</View>}
        {now.details.length > 0 && <View style={[s.words, { marginTop: now.lyrics.length ? 12 : 32, gap: 12 }]}><Txt style={{ fontSize: 16, fontWeight: '700', marginBottom: 2 }}>Details</Txt>{now.details.map((d) => <View key={d.label} style={{ flexDirection: 'row', gap: 14 }}><Txt style={{ width: 104, fontSize: 14, color: C.soft }}>{d.label}</Txt><Txt style={[u.grow, { fontSize: 14, fontWeight: '600' }]}>{d.value}</Txt></View>)}</View>}
      </ScrollView>
      <Menu pop title={now.title} onClose={() => setMenu(false)} items={menu ? [
        { label: 'Open in studio', icon: 'mixer', onPress: leave('studio') }, { label: 'Export', icon: 'down', onPress: leave('export') },
        { label: 'Go to the song', icon: 'note', onPress: () => { const { id } = now; player().setFull(false); nav.go({ name: 'song', id }); } },
      ] : null} />
    </Animated.View>
  );
}

const s = StyleSheet.create({
  bottomFlat: { flexDirection: 'row', justifyContent: 'center', paddingHorizontal: 12 }, miniFlat: { flex: 1, alignSelf: 'auto', marginHorizontal: 0 }, bottom: { position: 'absolute', left: 0, right: 0, bottom: GAP, alignItems: 'center', gap: 8 }, nav: { height: NAV, borderRadius: NAV / 2, padding: 6, gap: 2, flexDirection: 'row', alignItems: 'center' }, navBox: { borderRadius: NAV / 2, elevation: 10 },
  tab: { width: 58, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' }, create: { width: 64, backgroundColor: C.brand }, here: { top: 6, bottom: 6, borderRadius: 24, backgroundColor: 'rgba(255,255,255,0.12)' },
  mini: { alignSelf: 'stretch', height: MINI, marginHorizontal: 12, borderRadius: 18, flexDirection: 'row', alignItems: 'center', paddingRight: 4, overflow: 'hidden', elevation: 8 }, miniMain: { flex: 1, height: MINI, flexDirection: 'row', alignItems: 'center', gap: 11, paddingLeft: 9 }, thin: { position: 'absolute', left: 14, right: 14, bottom: 0, height: 2, borderRadius: 1, backgroundColor: 'rgba(255,255,255,0.16)' },
  fullTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, height: 56 }, from: { fontSize: 13, fontWeight: '600' }, fullTitle: { fontSize: 25, fontWeight: '800', letterSpacing: -0.4, marginTop: 28 },
  times: { flexDirection: 'row', justifyContent: 'space-between', marginTop: -6 }, time: { fontSize: 12, color: C.soft, fontVariant: ['tabular-nums'] }, controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 18, marginHorizontal: -8 }, play: { width: 68, height: 68, borderRadius: 34, backgroundColor: C.brand, alignItems: 'center', justifyContent: 'center' },
  words: { marginTop: 32, padding: 20, borderRadius: 22, backgroundColor: C.card }, kind: { alignSelf: 'flex-start', borderRadius: 10, paddingHorizontal: 9, paddingVertical: 2, marginBottom: 6 }, line: { fontSize: 18, lineHeight: 27, fontWeight: '600' },
});
