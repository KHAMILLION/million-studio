// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, PanResponder, ScrollView, StyleSheet, useWindowDimensions, View, type StyleProp, type ViewStyle } from 'react-native';

import { moveTrack, setTrack } from '../edit';
import { fxOn } from '../effects';
import { engine } from '../engine';
import type { Track } from '../format';
import { useNav } from '../nav';
import { studio, useStudio } from '../studio';
import { Icon } from '../ui/icons';
import { Meter } from '../ui/Meter';
import { anchorAt, AskName, Dots, PanKnob, Slider, Tap, Txt, u } from '../ui/parts';
import { C } from '../ui/theme';
import { TrackMenu } from './TrackMenu';

// The mixer: one strip for each track, and the whole song below them.

const STRIP = 84, SIDE = 58;
const dbText = (n: number) => (n <= -59.5 ? 'Off' : `${n > 0 ? '+' : ''}${n.toFixed(1)}`);
// The slider gives most of its way to the loudness people really use.
const toSlider = (db: number) => (db <= -60 ? 0 : db < -20 ? ((db + 60) / 40) * 0.3 : 0.3 + ((db + 20) / 32) * 0.7), fromSlider = (x: number) => Math.round((x <= 0 ? -60 : x < 0.3 ? -60 + (x / 0.3) * 40 : -20 + ((x - 0.3) / 0.7) * 32) * 10) / 10;

export function Mixer() {
  const v = useStudio(), st = studio(), nav = useNav(), { width } = useWindowDimensions(), [menu, setMenu] = useState(''), [drag, setDrag] = useState<{ from: number; dy: number } | null>(null), [rename, setRename] = useState<Track | null>(null);
  const tracks = v.project.tracks, to = drag ? Math.max(0, Math.min(tracks.length - 1, drag.from + Math.round(drag.dy / STRIP))) : -1, wide = width - SIDE, metered = tracks.find((t) => t.id === v.metered);
  return (
    <View style={s.mixer}>
      <ScrollView scrollEnabled={!drag} showsVerticalScrollIndicator={false} style={u.grow}>
        <View style={{ height: tracks.length * STRIP + 66 }}>
          {tracks.map((t, i) => {
            const mine = drag?.from === i, on = t.id === v.trackId, ink = on ? C.ink : C.white, back = on ? C.brand : C.strip, chip = on ? 'rgba(4,16,2,0.13)' : 'rgba(255,255,255,0.10)';
            const shift = !drag || mine ? 0 : i > drag.from && i <= to ? -STRIP : i < drag.from && i >= to ? STRIP : 0;
            const button = (label: string, words: string, lit: boolean, tap: () => void) => <Tap label={words} on={lit} onPress={() => { engine.feel(); tap(); }} style={[s.ms, lit && { backgroundColor: ink }]}><Txt style={{ fontSize: 12, fontWeight: '700', color: lit ? back : ink }}>{label}</Txt></Tap>;
            return (
              <Strip key={t.id} index={i} count={tracks.length} onDrag={setDrag} onTwice={() => setRename(t)} style={[s.strip, { width: wide, top: i * STRIP + shift + (mine ? drag.dy : 0), backgroundColor: back }, mine && s.stripUp]}>
                <View style={s.stripTop}><Txt style={{ fontSize: 11, width: 18, color: ink, opacity: 0.6 }}>{i + 1}</Txt><Txt lines={1} style={[u.grow, { fontSize: 14, fontWeight: '600', color: ink }]}>{t.name}</Txt>
                  <FxSwitch name={t.name} on={fxOn(t)} ink={ink} back={back} chip={chip} dark={on} onOpen={() => st.set({ trackId: t.id, panel: 'effects', mixer: false })} onSwitch={(x) => st.switchFx(t.id, x)} />
                  <View style={[s.msPill, { backgroundColor: chip }]}>{button('M', `Mute ${t.name}`, t.mute, () => st.mix(t.id, { mute: !t.mute }))}{button('S', `Only hear ${t.name}`, t.solo, () => st.mix(t.id, { solo: !t.solo }))}</View>
                  <View style={{ marginHorizontal: -8 }}><Dots label={`Options for ${t.name}`} color={ink} size={18} onPress={() => setMenu(t.id)} /></View></View>
                <View style={s.stripLow}><Fader track={t} ink={ink} /><PanKnob label={`${t.name}, left and right`} value={t.pan} color={ink} needle={back} onChange={(x) => st.livePan(t.id, x)} onDone={(pan) => st.mix(t.id, { pan })} /></View>
              </Strip>
            );
          })}
          {tracks.map((t, i) => <View key={t.id} style={[s.side, { top: i * STRIP }]}><Tap label={`Select ${t.name}`} on={t.id === v.trackId} onPress={() => { engine.feel(); choose(t.id); }} onLongPress={(x, y) => { anchorAt(x, y); setMenu(t.id); }} style={[s.sideButton, t.id === v.trackId && { backgroundColor: C.brandRow }]}><Icon name={t.role === 'voice' ? 'mic' : 'note'} color={t.id === v.trackId ? C.brand : C.soft} /></Tap></View>)}
          <View style={[s.side, { top: tracks.length * STRIP, height: 62 }]}><Tap label="Add track" onPress={() => nav.go({ name: 'newTrack' })} style={s.add}><Icon name="plus" size={21} /></Tap></View>
        </View>
      </ScrollView>
      <View style={s.foot}>
        <View style={s.master}><Tap label="Show the level of the whole song" on={!metered} onPress={() => { engine.feel(); st.meter(''); }} style={[s.whole, !metered && { backgroundColor: C.brandDark }]}><Txt style={{ fontSize: 13, fontWeight: '600', color: metered ? C.white : C.brand }}>Whole song</Txt></Tap><Master /></View>
        <Meter name={metered?.name ?? 'Whole song'} />
      </View>
      <TrackMenu trackId={menu} onClose={() => setMenu('')} />
      <AskName title="Rename track" action="Save" value={rename?.name ?? null} onClose={() => setRename(null)} onDone={(name) => st.edit(setTrack(st.view.project, rename!.id, { name }), 'Renamed a track', { sound: false })} />
    </View>
  );
}
/** The chosen track is also the one whose level is shown. */
const choose = (id: string) => { const st = studio(); st.set({ trackId: id }); st.meter(id); };

/** One strip. Tap to choose it, twice to rename it, or hold it anywhere outside its controls to lift it and move it up or down. */
function Strip({ index, count, onDrag, onTwice, style, children }: { index: number; count: number; onDrag: (d: { from: number; dy: number } | null) => void; onTwice: () => void; style: StyleProp<ViewStyle>; children: ReactNode }) {
  const now = useRef({ index, count, onDrag, onTwice }); now.current = { index, count, onDrag, onTwice };
  const hands = useMemo(() => {
    let timer: ReturnType<typeof setTimeout> | null = null, from = 0, lifted = false, tapped = 0;
    const cancel = () => { if (timer) clearTimeout(timer); timer = null; };
    const done = () => { cancel(); lifted = false; now.current.onDrag(null); };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true, onShouldBlockNativeResponder: () => false, onPanResponderTerminationRequest: () => !lifted,
      onPanResponderGrant: () => { lifted = false; from = now.current.index; timer = setTimeout(() => { lifted = true; engine.feel('lift'); now.current.onDrag({ from, dy: 0 }); }, 320); },
      onPanResponderMove: (_, g) => { if (lifted) now.current.onDrag({ from, dy: g.dy }); else if (Math.abs(g.dx) + Math.abs(g.dy) > 8) cancel(); },
      onPanResponderRelease: (_, g) => {
        const st = studio(), at = Math.max(0, Math.min(now.current.count - 1, from + Math.round(g.dy / STRIP)));
        if (lifted && at !== from) st.edit(moveTrack(st.view.project, from, at), 'Moved a track');
        else if (!lifted && Math.abs(g.dx) + Math.abs(g.dy) < 12) {
          const t = Date.now();
          if (t - tapped < 340) { tapped = 0; now.current.onTwice(); } else { tapped = t; choose(st.view.project.tracks[from].id); }
        }
        done();
      },
      onPanResponderTerminate: done,
    }).panHandlers;
  }, []);
  return <View {...hands} style={style}>{children}</View>;
}

const PILL = 60, KNOB = 30;
/** Slide it to turn all effects of a track off and on. Tap it to choose them. */
function FxSwitch({ name, on, ink, back, chip, dark, onOpen, onSwitch }: { name: string; on: boolean; ink: string; back: string; chip: string; dark: boolean; onOpen: () => void; onSwitch: (on: boolean) => void }) {
  const x = useRef(new Animated.Value(on ? 1 : 0)).current, act = useRef({ on, onOpen, onSwitch }); act.current = { on, onOpen, onSwitch };
  const rest = (to: boolean) => Animated.timing(x, { toValue: to ? 1 : 0, duration: 130, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  useEffect(() => { rest(on); }, [on]);
  const hands = useMemo(() => {
    let slid = false, side = false;
    const at = (dx: number) => Math.max(0, Math.min(1, (act.current.on ? 1 : 0) + dx / (PILL - KNOB)));
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true, onStartShouldSetPanResponderCapture: () => true, onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => { slid = false; side = act.current.on; },
      onPanResponderMove: (_, g) => { if (Math.abs(g.dx) > 4) slid = true; if (!slid) return; const p = at(g.dx), now = p > 0.5; x.setValue(p); if (now !== side) { side = now; engine.feel(); } },
      onPanResponderRelease: (_, g) => { const a = act.current, to = at(g.dx) > 0.5; if (!slid) { if (Math.abs(g.dy) < 14) a.onOpen(); return; } rest(to); if (to !== a.on) a.onSwitch(to); },
      onPanResponderTerminate: () => rest(act.current.on),
    }).panHandlers;
  }, []);
  // On the green strip the switch is black, on a dark one it is green.
  return (
    <View {...hands} accessible accessibilityRole="switch" accessibilityLabel={`Effects of ${name}`} accessibilityState={{ checked: on }} accessibilityActions={[{ name: 'activate', label: 'Open the effects' }, { name: 'longpress', label: on ? 'Turn off' : 'Turn on' }]} onAccessibilityAction={(e) => (e.nativeEvent.actionName === 'activate' ? onOpen() : onSwitch(!on))} hitSlop={{ top: 7, bottom: 7, left: 2, right: 0 }} style={[s.fx, { backgroundColor: on && !dark ? C.brandDark : chip }]}>
      <Animated.View style={[s.fxKnob, { backgroundColor: on ? (dark ? ink : C.brand) : dark ? 'rgba(4,16,2,0.2)' : 'rgba(255,255,255,0.2)', transform: [{ translateX: x.interpolate({ inputRange: [0, 1], outputRange: [0, PILL - KNOB] }) }] }]}><Txt style={{ fontSize: 12, fontWeight: '700', color: on ? (dark ? back : C.ink) : ink }}>FX</Txt></Animated.View>
    </View>
  );
}
function Fader({ track, ink }: { track: Track; ink: string }) {
  const [live, setLive] = useState<number | null>(null), st = studio(), db = live ?? track.gainDb;
  return <><Slider label={`${track.name} volume`} value={toSlider(track.gainDb)} text={`${dbText(db)} dB`} color={ink} rest={toSlider(0)} track={ink === C.ink ? 'rgba(4,16,2,0.35)' : 'rgba(255,255,255,0.22)'} onChange={(x) => { const n = fromSlider(x); setLive(n); st.liveGain(track.id, n); }} onDone={(x) => { setLive(null); st.mix(track.id, { gainDb: fromSlider(x) }); }} />
    <Txt style={{ width: 34, fontSize: 11, textAlign: 'right', color: ink, opacity: 0.7, fontVariant: ['tabular-nums'] }}>{dbText(db)}</Txt></>;
}
function Master() {
  const v = useStudio(), [live, setLive] = useState<number | null>(null), db = live ?? v.project.master.gainDb, st = studio();
  return <><Slider label="Whole song volume" value={toSlider(v.project.master.gainDb)} text={`${dbText(db)} dB`} color={C.brand} rest={toSlider(0)} onChange={(x) => { const n = fromSlider(x); setLive(n); st.liveMaster(n); }} onDone={(x) => { setLive(null); st.master(fromSlider(x)); }} /><Txt style={{ fontSize: 12, width: 52, textAlign: 'right', fontVariant: ['tabular-nums'] }}>{dbText(db)} dB</Txt></>;
}

const s = StyleSheet.create({
  mixer: { ...StyleSheet.absoluteFill, overflow: 'hidden', backgroundColor: C.black }, strip: { position: 'absolute', left: 0, height: STRIP - 2, borderTopRightRadius: 6, borderBottomRightRadius: 6, paddingLeft: 10, paddingRight: 2 }, stripUp: { zIndex: 5, elevation: 8, opacity: 0.94 }, stripTop: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 40 }, stripLow: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 40, paddingLeft: 14, paddingRight: 8 },
  msPill: { flexDirection: 'row', borderRadius: 13, height: 26 }, ms: { width: 30, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' }, fx: { width: PILL, height: 26, borderRadius: 13 }, fxKnob: { width: KNOB, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  side: { position: 'absolute', right: 0, width: SIDE, height: STRIP - 2, alignItems: 'center', justifyContent: 'center' }, sideButton: { width: 46, height: 56, borderRadius: 14, alignItems: 'center', justifyContent: 'center' }, add: { width: 46, height: 46, borderRadius: 14, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center' },
  foot: { borderTopWidth: 1, borderColor: C.line, backgroundColor: C.black }, master: { height: 48, paddingLeft: 12, paddingRight: 16, flexDirection: 'row', alignItems: 'center', gap: 8 }, whole: { height: 30, borderRadius: 15, paddingHorizontal: 12, justifyContent: 'center', backgroundColor: C.glass },
});
