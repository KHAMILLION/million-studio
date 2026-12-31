// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, PanResponder, StyleSheet, useWindowDimensions, View, type StyleProp, type ViewStyle } from 'react-native';

import { moveTrack, setTrack } from '../edit';
import { fxOn } from '../effects';
import { engine } from '../engine';
import type { Track } from '../format';
import { useNav } from '../nav';
import { studio, useStudio } from '../studio';
import { Cap, Groove, Key, lit, Plate } from '../ui/hard';
import { Icon } from '../ui/icons';
import { Meter } from '../ui/Meter';
import { AskName, Dots, Menu, PanKnob, Slider, Tap, Txt, u } from '../ui/parts';
import { gentle } from '../scroll';
import { dbText, fromSlider, toSlider } from '../lanes';
import { useLined } from '../ui/lined';
import { TrackIcon } from '../ui/TrackIcon';
import { C, colorOfTrack, tint } from '../ui/theme';
import { TrackMenu } from './TrackMenu';
import { KeptScroll } from '../ui/keep';

// The mixer: one strip for each track, and the whole song below them.

const STRIP = 84, SIDE = 58;

export function Mixer() {
  const v = useStudio(), st = studio(), nav = useNav(), { width } = useWindowDimensions(), [menu, setMenu] = useState(''), [drag, setDrag] = useState<{ from: number; dy: number } | null>(null), [rename, setRename] = useState<Track | null>(null), [whole, setWhole] = useState(false), [typing, setTyping] = useState<string | null>(null), finished = !!v.project.master.finish?.on;
  const tracks = v.project.tracks, to = drag ? Math.max(0, Math.min(tracks.length - 1, drag.from + Math.round(drag.dy / STRIP))) : -1, wide = width - SIDE, metered = tracks.find((t) => t.id === v.metered);
  return (
    <View style={s.mixer}>
      <KeptScroll id={`song/${v.project.id}/mixer/`} scrollEnabled={!drag} showsVerticalScrollIndicator={false} style={u.grow}>
        <View style={{ height: tracks.length * STRIP + 66 }}>
          {tracks.map((t, i) => {
            const mine = drag?.from === i, on = t.id === v.trackId, ink = on ? C.ink : C.white, back = on ? colorOfTrack(t) : '#232723';
            const shift = !drag || mine ? 0 : i > drag.from && i <= to ? -STRIP : i < drag.from && i >= to ? STRIP : 0;
            return (
              <Strip key={t.id} index={i} count={tracks.length} onDrag={setDrag} onTwice={() => setRename(t)} style={[s.strip, { width: wide, top: i * STRIP + shift + (mine ? drag.dy : 0), backgroundColor: back }, mine && s.stripUp]}>
                <Plate color={back} radius={6} />
                <View style={s.stripTop}><Txt style={{ fontSize: 11, width: 18, color: ink, opacity: 0.6 }}>{i + 1}</Txt><Txt lines={1} style={[u.grow, { fontSize: 14, fontWeight: '600', color: ink }]}>{t.name}</Txt>
                  <Switches track={t} dark={on} />
                  <View style={{ marginHorizontal: -8 }}><Dots label={`Options for ${t.name}`} color={ink} size={18} onPress={() => setMenu(t.id)} /></View></View>
                <View style={s.stripLow}><Fader track={t} ink={ink} /><Pan track={t} ink={ink} /></View>
              </Strip>
            );
          })}
          {/* The sign of a track goes with it: a tap chooses the track, holding it lifts the track. Its menu is behind the dots. */}
          {tracks.map((t, i) => {
            const mine = drag?.from === i, shift = !drag || mine ? 0 : i > drag.from && i <= to ? -STRIP : i < drag.from && i >= to ? STRIP : 0;
            return <Strip key={t.id} label={`Select ${t.name}`} index={i} count={tracks.length} onDrag={setDrag} onTwice={() => setRename(t)} style={[s.side, { top: i * STRIP + shift + (mine ? drag.dy : 0) }, mine && { zIndex: 5 }]}><View style={[s.sideButton, t.id === v.trackId && { backgroundColor: tint(colorOfTrack(t), 0.16) }]}><TrackIcon track={t} index={i} on={t.id === v.trackId} playing={v.mode !== 'stopped'} size={20} /></View></Strip>;
          })}
          <View style={[s.side, { top: tracks.length * STRIP, height: 62 }]}><Tap label="Add track" onPress={() => nav.go({ name: 'newTrack' })} style={s.add}><Icon name="plus" size={21} /></Tap></View>
        </View>
      </KeptScroll>
      <View style={s.foot}>
        <View style={s.master}><Tap label="Show the level of the whole song" on={!metered} onPress={() => { engine.feel(); st.meter(''); }} style={[s.whole, !metered && { backgroundColor: C.brandDark }]}><Txt style={{ fontSize: 13, fontWeight: '600', color: metered ? C.white : C.brand }}>Whole song</Txt></Tap><Master />
          <Tap label="Mastering" on={finished} onPress={() => { engine.feel(); st.set({ panel: 'master', mixer: false }); }} style={[s.wand, finished && { backgroundColor: C.brand }]}><Icon name="wand" size={18} color={finished ? C.ink : C.white} /></Tap>
          <View style={{ marginLeft: -6, marginRight: -10 }}><Dots label="Options for the whole song" size={18} onPress={() => setWhole(true)} /></View></View>
        <Meter name={metered?.name ?? 'Whole song'} />
      </View>
      <TrackMenu trackId={menu} onClose={() => setMenu('')} />
      <Menu pop title="Whole song" onClose={() => setWhole(false)} items={whole ? [
        { label: 'Mastering', icon: 'wand', more: true, onPress: () => st.set({ panel: 'master', mixer: false }) },
        { label: 'Type a value', icon: 'pen', value: `${dbText(v.project.master.gainDb)} dB`, onPress: () => setTyping(String(v.project.master.gainDb)) },
        { label: 'Reset volume', icon: 'undo', disabled: !v.project.master.gainDb, onPress: () => st.master(0) },
        { label: v.writing ? 'Stop recording moves' : 'Record my moves', icon: 'curve', line: true, on: v.writing, onPress: st.toggleWriting },
        { label: 'Level history', icon: 'tracks', later: true, onPress: () => { void st.stop().then(() => nav.go({ name: 'later', id: 'history' })); } },
        { label: 'Mix snapshots', icon: 'layers', later: true, onPress: () => st.set({ tab: 'advanced', page: 'snapshots', mixer: false }) },
      ] : null} />
      <AskName title="Whole song" note="Volume in dB, from -60 to 12" numeric action="Set" value={typing} onClose={() => setTyping(null)} onDone={(x) => { const n = readNumber(x); if (n !== null) st.master(Math.max(-60, Math.min(12, n))); else st.say('Please type a number.'); }} />
      <AskName title="Rename track" action="Save" value={rename?.name ?? null} onClose={() => setRename(null)} onDone={(name) => st.edit(setTrack(st.view.project, rename!.id, { name }), 'Renamed a track', { sound: false })} />
    </View>
  );
}
/** Left and right of a track. */
function Pan({ track: t, ink }: { track: Track; ink: string }) {
  const st = studio(), pan = useLined(t, 'pan', t.pan);
  return <PanKnob label={`${t.name}, left and right`} value={pan} color={ink} needle={lit(colorOfTrack(t), ink === C.ink ? 0.45 : 0)} onChange={(x) => st.livePan(t.id, x)} onDone={(x) => st.mix(t.id, { pan: x })} />;
}
export const readNumber = (x: string): number | null => { const n = parseFloat(x.replace(',', '.').replace('−', '-')); return Number.isFinite(n) ? n : null; };
/** Effects, mute and solo: the same three in the mixer and in the strip beside a panel. */
function Switches({ track: t, dark, standing }: { track: Track; /** On the colour of the track, and not on a dark strip. */ dark: boolean; standing?: boolean }) {
  const st = studio(), tone = colorOfTrack(t), tones: Record<string, string> = { M: C.warn, S: dark ? C.white : tone }, button = (label: 'M' | 'S', words: string, on: boolean, tap: () => void) => <Tap label={words} on={on} onPress={() => { engine.feel(); tap(); }} ><Key on={on} tone={tones[label]}><Txt style={{ fontSize: 12, fontWeight: '800', color: on ? C.ink : C.white }}>{label}</Txt></Key></Tap>;
  return <View style={standing ? { gap: 8 } : { flexDirection: 'row', gap: 6 }}>
    <FxSwitch name={t.name} on={fxOn(t)} tone={dark ? lit(tone, 0.55) : tone} onOpen={() => st.set({ tab: 'tracks', trackId: t.id, panel: 'effects', mixer: false })} onSwitch={(x) => st.switchFx(t.id, x)} />
    <View style={s.msPill}>{button('M', `Mute ${t.name}`, t.mute, () => st.mix(t.id, { mute: !t.mute }))}{button('S', `Only hear ${t.name}`, t.solo, () => st.mix(t.id, { solo: !t.solo }))}</View>
  </View>;
}
/** The chosen track is also the one whose level is shown. */
const choose = (id: string) => { const st = studio(); st.set({ trackId: id }); st.meter(id); };

/** One strip. Tap to choose it, twice to rename it, or hold it anywhere outside its controls to lift it and move it up or down. */
function Strip({ label, index, count, onDrag, onTwice, style, children }: { label?: string; index: number; count: number; onDrag: (d: { from: number; dy: number } | null) => void; onTwice: () => void; style: StyleProp<ViewStyle>; children: ReactNode }) {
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
  return <View {...hands} style={style} {...(label ? { accessible: true, accessibilityRole: 'button' as const, accessibilityLabel: label, accessibilityActions: [{ name: 'activate' }], onAccessibilityAction: () => choose(studio().view.project.tracks[index].id) } : {})}>{children}</View>;
}

const PILL = 60, KNOB = 30;
/** Slide it to turn all effects of a track off and on. Tap it to choose them. */
function FxSwitch({ name, on, tone, onOpen, onSwitch }: { name: string; on: boolean; /** The colour it has while it is on. */ tone: string; onOpen: () => void; onSwitch: (on: boolean) => void }) {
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
  // A slot with a key in it. While it is on, the key has the colour of the track.
  return (
    <View {...hands} accessible accessibilityRole="switch" accessibilityLabel={`Effects of ${name}`} accessibilityState={{ checked: on }} accessibilityActions={[{ name: 'activate', label: 'Open the effects' }, { name: 'longpress', label: on ? 'Turn off' : 'Turn on' }]} onAccessibilityAction={(e) => (e.nativeEvent.actionName === 'activate' ? onOpen() : onSwitch(!on))} hitSlop={{ top: 7, bottom: 7, left: 2, right: 0 }} style={s.fx}>
      <Animated.View style={[s.fxKnob, { transform: [{ translateX: x.interpolate({ inputRange: [0, 1], outputRange: [0, PILL - KNOB] }) }] }]}><Key on={on} tone={tone} wide={KNOB}><Txt style={{ fontSize: 12, fontWeight: '800', color: on ? C.ink : C.white }}>FX</Txt></Key></Animated.View>
    </View>
  );
}
// ---- One strip, beside or under something else ----

const STAND = 78, LEFT = 14; // as far from the edge as the way out of the studio
export const STANDING = LEFT + STAND + 6;
const PANEL_TOP = 60; // the heading of a panel stays where it is, above the strip
/** What makes room for the strip: everything in a panel but its heading. */
export function Beside({ children }: { children: ReactNode }) { const v = useStudio(); return <View style={[u.grow, stands(v) && v.panel !== 'voice' && { marginLeft: STANDING }]}>{children}</View>; }
/** Does the strip stand on the left right now? Then what is beside it has less room. */
export const stands = (v: ReturnType<typeof useStudio>): boolean => v.strip && v.tab === 'tracks' && !v.rack && !v.inner && ['voice', 'effects', 'pitch'].includes(v.panel);
/** The width a panel has. The voice panel lets the strip lie over it. */
export const useRoom = (): number => { const v = useStudio(), { width } = useWindowDimensions(); return width - (stands(v) && v.panel !== 'voice' ? STANDING : 0); };

/** How loud a track is, as a line that grows. */
function Level({ index, ink, up, rail }: { index: number; ink: string; up?: boolean; rail: string }) {
  const x = useRef(new Animated.Value(0)).current;
  useEffect(() => studio().onPulse((l) => Animated.timing(x, { toValue: Math.max(0, Math.min(1, ((l[index] ?? 0) - 0.2) / 0.8)), duration: 80, easing: Easing.linear, useNativeDriver: false }).start()), [index, x]);
  const size = x.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] });
  return up ? <View style={{ width: 4, borderRadius: 2, alignSelf: 'stretch', justifyContent: 'flex-end', backgroundColor: rail }}><Animated.View style={{ height: size, borderRadius: 2, backgroundColor: ink }} /></View>
    : <View style={{ height: 3, borderRadius: 2, backgroundColor: rail }}><Animated.View style={{ width: size, height: 3, borderRadius: 2, backgroundColor: ink }} /></View>;
}
/** The volume, standing up. Moves like the lying one: finely under a slow finger, and two taps go back to 0 dB. */
function TallFader({ track, ink }: { track: Track; ink: string }) {
  const own = useLined(track, 'gainDb', track.gainDb), [live, setLive] = useState<number | null>(null), [tall, setTall] = useState(0), st = studio(), act = useRef({ track, tall, own }); act.current = { track, tall, own };
  const hands = useMemo(() => {
    let at = 0, dy = 0, time = 0, tapped = 0;
    const move = (to: number) => { const now = Date.now(), old = at; at = Math.max(0, Math.min(1, at - gentle(to - dy, now - time) / Math.max(1, act.current.tall - KNOB_TALL))); dy = to; time = now; if ((old - toSlider(0)) * (at - toSlider(0)) < 0) engine.feel(); return fromSlider(at); };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true, onStartShouldSetPanResponderCapture: () => true, onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => { at = toSlider(act.current.own); dy = 0; time = Date.now(); },
      onPanResponderMove: (_, g) => { const n = move(g.dy); setLive(n); st.liveGain(act.current.track.id, n); },
      onPanResponderRelease: (_, g) => {
        const now = Date.now(), still = Math.abs(g.dy) <= 3; setLive(null);
        if (still && now - tapped < 350) { engine.feel(); st.mix(act.current.track.id, { gainDb: 0 }); tapped = 0; return; }
        tapped = now; if (!still) st.mix(act.current.track.id, { gainDb: fromSlider(at) });
      },
      onPanResponderTerminate: () => { setLive(null); st.liveGain(act.current.track.id, act.current.own); },
    }).panHandlers;
  }, []);
  const db = live ?? own, y = (1 - toSlider(db)) * Math.max(0, tall - KNOB_TALL);
  return <><View {...hands} accessible accessibilityRole="adjustable" accessibilityLabel={`${track.name} volume`} accessibilityValue={{ text: `${dbText(db)} dB` }} accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]} onAccessibilityAction={(e) => st.mix(track.id, { gainDb: fromSlider(Math.max(0, Math.min(1, toSlider(own) + (e.nativeEvent.actionName === 'increment' ? 0.05 : -0.05)))) })} onLayout={(e) => setTall(e.nativeEvent.layout.height)} style={{ flex: 1, width: 40, alignItems: 'center' }}>
      <Groove up /><View pointerEvents="none" style={{ position: 'absolute', top: y + 8, bottom: 6, width: 4, borderRadius: 2, backgroundColor: ink }} />
      <View pointerEvents="none" style={{ position: 'absolute', top: y }}><Cap up mark={ink} /></View></View></>;
}
const KNOB_TALL = 20;
const RAIL = 'rgba(4,16,2,0.28)';
/** The mixer strip of the chosen track, so its volume can be moved without leaving what is open. Standing on the left, or flat above the buttons. */
export function TrackStrip({ standing }: { standing: boolean }) {
  const v = useStudio(), st = studio(), index = v.project.tracks.findIndex((t) => t.id === v.trackId), t = v.project.tracks[index], { width } = useWindowDimensions(), come = useRef(new Animated.Value(0)).current, [menu, setMenu] = useState(''), volume = useLined(t, 'gainDb', t?.gainDb ?? 0);
  useEffect(() => { Animated.timing(come, { toValue: 1, duration: 170, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start(); }, [come]);
  const hands = useMemo(() => PanResponder.create({ onMoveShouldSetPanResponder: (_, g) => g.dx < -14 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5, onPanResponderTerminationRequest: () => false, onPanResponderRelease: (_, g) => { if (g.dx < -34) st.set({ strip: false }); } }).panHandlers, []);
  if (!t) return null;
  const back = colorOfTrack(t), ink = C.ink, db = dbText(volume), full = () => { engine.feel(); st.set({ tab: 'tracks', panel: '', mixer: true, regionId: '' }); };
  const pan = <Pan track={t} ink={ink} />;
  const dots = <Dots label={`Options for ${t.name}`} color={ink} size={18} onPress={() => setMenu(t.id)} />, icon = <TrackIcon track={t} index={index} on playing={v.mode !== 'stopped'} rest={ink} />;
  // Standing, it is as tall as it is wide when it lies.
  return standing ? (
    <View pointerEvents="box-none" style={s.stands}><Animated.View {...hands} accessibilityLabel={`Mixer strip of ${t.name}`} style={[s.stand, { height: Math.max(338, width - 12), backgroundColor: back, transform: [{ translateX: come.interpolate({ inputRange: [0, 1], outputRange: [-STANDING, 0] }) }] }]}>
      <Plate color={back} radius={14} />
      <Tap label="Open the whole mixer" onPress={full} style={s.arrow}><Icon name="right" size={18} color={ink} /></Tap>
      {icon}<Txt lines={1} style={{ fontSize: 12, fontWeight: '700', color: ink, marginTop: 3, marginBottom: 6, maxWidth: STAND - 10 }}>{t.name}</Txt>
      <Switches track={t} dark standing />
      <View style={{ marginTop: 8 }}>{pan}</View>
      <View style={{ flex: 1, flexDirection: 'row', marginTop: 8, marginLeft: 8 }}><TallFader track={t} ink={lit(back, 0.45)} /><View style={{ paddingVertical: 8 }}><Level index={index} ink={ink} rail={RAIL} up /></View></View>
      <Txt style={{ fontSize: 11, color: ink, fontVariant: ['tabular-nums'] }}>{db}</Txt>
      <View style={{ marginVertical: -6 }}>{dots}</View>
      <TrackMenu trackId={menu} onClose={() => setMenu('')} />
    </Animated.View></View>
  ) : (
    <Animated.View {...hands} accessibilityLabel={`Mixer strip of ${t.name}`} style={[s.lying, { backgroundColor: back, opacity: come }]}>
      <Plate color={back} radius={14} />
      <View style={{ width: 38, alignItems: 'center' }}>{icon}</View>
      <View style={u.grow}><View style={[s.stripTop, { height: 38 }]}><Txt lines={1} style={[u.grow, { fontSize: 14, fontWeight: '700', color: ink }]}>{t.name}</Txt><Switches track={t} dark /><View style={{ marginHorizontal: -8 }}>{dots}</View></View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, height: 38 }}><View style={u.grow}><View style={{ flexDirection: 'row', alignItems: 'center' }}><Fader track={t} ink={ink} /></View></View>{pan}</View><Level index={index} ink={ink} rail={RAIL} /></View>
      <Tap label="Open the whole mixer" onPress={full} style={{ width: 38, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center' }}><Icon name="right" size={18} color={ink} /></Tap>
      <TrackMenu trackId={menu} onClose={() => setMenu('')} />
    </Animated.View>
  );
}

function Fader({ track, ink }: { track: Track; ink: string }) {
  const own = useLined(track, 'gainDb', track.gainDb), [live, setLive] = useState<number | null>(null), st = studio(), db = live ?? own;
  return <><Slider label={`${track.name} volume`} value={toSlider(own)} text={`${dbText(db)} dB`} color={lit(colorOfTrack(track), ink === C.ink ? 0.45 : 0)} hard rest={toSlider(0)} onChange={(x) => { const n = fromSlider(x); setLive(n); st.liveGain(track.id, n); }} onDone={(x) => { setLive(null); st.mix(track.id, { gainDb: fromSlider(x) }); }} />
    <Txt style={{ width: 34, fontSize: 11, textAlign: 'right', color: ink, opacity: 0.7, fontVariant: ['tabular-nums'] }}>{dbText(db)}</Txt></>;
}
function Master() {
  const v = useStudio(), [live, setLive] = useState<number | null>(null), db = live ?? v.project.master.gainDb, st = studio();
  return <><Slider hard label="Whole song volume" value={toSlider(v.project.master.gainDb)} text={`${dbText(db)} dB`} color={C.brand} rest={toSlider(0)} onChange={(x) => { const n = fromSlider(x); setLive(n); st.liveMaster(n); }} onDone={(x) => { setLive(null); st.master(fromSlider(x)); }} /><Txt style={{ fontSize: 12, width: 36, textAlign: 'right', fontVariant: ['tabular-nums'] }}>{dbText(db)}</Txt></>;
}

const s = StyleSheet.create({
  mixer: { ...StyleSheet.absoluteFill, overflow: 'hidden', backgroundColor: C.black }, strip: { position: 'absolute', left: 0, height: STRIP - 2, borderTopRightRadius: 6, borderBottomRightRadius: 6, paddingLeft: 10, paddingRight: 2 }, stripUp: { zIndex: 5, elevation: 8, opacity: 0.94 }, stripTop: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 40 }, stripLow: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 40, paddingLeft: 14, paddingRight: 8 },
  msPill: { flexDirection: 'row', gap: 4 }, fx: { width: PILL, height: 26, borderRadius: 7, backgroundColor: 'rgba(0,0,0,0.5)', borderBottomWidth: 1, borderColor: 'rgba(255,255,255,0.22)' }, fxKnob: { width: KNOB, height: 26 },
  side: { position: 'absolute', right: 0, width: SIDE, height: STRIP - 2, alignItems: 'center', justifyContent: 'center' }, sideButton: { width: 46, height: 56, borderRadius: 14, alignItems: 'center', justifyContent: 'center' }, add: { width: 46, height: 46, borderRadius: 14, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center' },
  foot: { borderTopWidth: 1, borderColor: C.line, backgroundColor: C.black }, master: { height: 48, paddingLeft: 12, paddingRight: 16, flexDirection: 'row', alignItems: 'center', gap: 8 }, whole: { height: 30, borderRadius: 15, paddingHorizontal: 12, justifyContent: 'center', backgroundColor: C.glass },
  wand: { width: 32, height: 32, borderRadius: 16, backgroundColor: C.glass, alignItems: 'center', justifyContent: 'center' },
  stands: { position: 'absolute', left: LEFT, top: PANEL_TOP, bottom: 0, zIndex: 4 }, stand: { width: STAND, maxHeight: '100%', borderRadius: 14, alignItems: 'center', paddingBottom: 2, elevation: 8 }, arrow: { width: 44, height: 30, alignItems: 'center', justifyContent: 'center' },
  lying: { height: 86, marginHorizontal: 6, marginBottom: 4, borderRadius: 14, flexDirection: 'row', alignItems: 'center', paddingBottom: 4 },
});
