// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, PanResponder, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { moveTrack, setTrack } from '../edit';
import { fxOn } from '../effects';
import { engine } from '../engine';
import type { Track } from '../format';
import { useNav } from '../nav';
import { studio, useStudio } from '../studio';
import { Glass, Pill, THICK } from '../ui/glass';
import { Icon } from '../ui/icons';
import { Meter } from '../ui/Meter';
import { AskName, Dots, Menu, PanKnob, Slider, Tap, Txt, u } from '../ui/parts';
import { Num, readNumber } from '../ui/Num';
import { gentle } from '../scroll';
import { dbText, fromSlider, toSlider, WHOLE } from '../lanes';
import { useLined } from '../ui/lined';
import { TrackIcon } from '../ui/TrackIcon';
import { C, colorOfTrack, tint } from '../ui/theme';
import { TrackMenu } from './TrackMenu';
import { AboveContext, BelowContext, Frost, Under } from '../ui/frost';
import { clear } from '../ui/scene';
import { KeptScroll } from '../ui/keep';
import { useScreen } from '../ui/screen';

// The mixer: one pane of glass for each track, and the whole song below them.

const STRIP = 84, SIDE = 58, FOOT = 114;
/** The pane of a track: clear glass in its own colour, and lit while the track is chosen. The others step back. */
const paneOf = (color: string, on: boolean): ViewStyle => ({ backgroundColor: clear(color, on ? 0.34 : 0.13) });

export function Mixer() {
  const v = useStudio(), st = studio(), nav = useNav(), { width, wide: flat } = useScreen(), [menu, setMenu] = useState(''), [drag, setDrag] = useState<{ from: number; dy: number } | null>(null), [rename, setRename] = useState<Track | null>(null), [whole, setWhole] = useState(false), [typing, setTyping] = useState<string | null>(null), finished = !!v.project.master.finish?.on, above = useContext(AboveContext), below = useContext(BelowContext);
  const tracks = v.project.tracks, to = drag ? Math.max(0, Math.min(tracks.length - 1, drag.from + Math.round(drag.dy / STRIP))) : -1, wide = width - SIDE - 8, metered = tracks.find((t) => t.id === v.metered);
  const lying = (
    <>
      <Under id="desk" style={u.grow}><KeptScroll id={`song/${v.project.id}/mixer/`} scrollEnabled={!drag} showsVerticalScrollIndicator={false} style={u.grow} contentContainerStyle={{ paddingTop: above + 6, paddingBottom: below + FOOT }}>
        <View style={{ height: tracks.length * STRIP + 66 }}>
          {tracks.map((t, i) => {
            const mine = drag?.from === i, on = t.id === v.trackId, color = colorOfTrack(t);
            const shift = !drag || mine ? 0 : i > drag.from && i <= to ? -STRIP : i < drag.from && i >= to ? STRIP : 0;
            return (
              <Strip key={t.id} index={i} count={tracks.length} onDrag={setDrag} onTwice={() => setRename(t)} style={[s.strip, { width: wide, top: i * STRIP + shift + (mine ? drag.dy : 0) }, paneOf(color, on), mine && s.stripUp]}>
                <View style={[s.light, { backgroundColor: color, opacity: t.mute ? 0.3 : 1 }]} />
                <View style={s.stripTop}><Txt style={{ fontSize: 11, width: 18, opacity: 0.8 }}>{i + 1}</Txt><Txt lines={1} style={[u.grow, { fontSize: 14, fontWeight: '700' }, on && { color }]}>{t.name}</Txt>
                  <Switches track={t} />
                  <View style={{ marginHorizontal: -8 }}><Dots label={`Options for ${t.name}`} size={18} onPress={() => setMenu(t.id)} /></View></View>
                <View style={s.stripLow}><Fader track={t} level={i} dim={!on} /><Pan track={t} /></View>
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
      </KeptScroll></Under>
      <View style={[s.foot, { bottom: Math.max(4, below) }]}><Frost of="desk" corner={24} tint="rgba(30,34,30,0.72)" whole="#20241F" calm={v.mode !== 'stopped'} />
        <View style={s.master}><Tap label="Show the level of the whole song" on={!metered} onPress={() => { engine.feel(); st.meter(''); }} style={[s.whole, !metered && { backgroundColor: C.brandDark }]}><Txt style={{ fontSize: 13, fontWeight: '600', color: metered ? C.white : C.brand }}>Whole song</Txt></Tap><Master />
          <Tap label="Mastering" on={finished} onPress={() => { engine.feel(); st.set({ panel: 'master', mixer: false }); }} style={[s.wand, finished && { backgroundColor: C.brand }]}><Icon name="wand" size={18} color={finished ? C.ink : C.white} /></Tap>
          <View style={{ marginLeft: -6, marginRight: -10 }}><Dots label="Options for the whole song" size={18} onPress={() => setWhole(true)} /></View></View>
        <Meter name={metered?.name ?? 'Whole song'} />
      </View>
    </>
  );
  // Sideways the tracks stand beside each other, like on a real desk, and the whole song keeps its place at the end.
  const desk = (
    <>
      <View style={{ flex: 1, flexDirection: 'row' }}>
        <KeptScroll id={`song/${v.project.id}/mixer/`} horizontal scrollEnabled={!drag} showsHorizontalScrollIndicator={false} style={u.grow}>
          <View style={{ width: tracks.length * NEXT + 70 }}>
            {tracks.map((t, i) => <DeskStrip key={t.id} t={t} i={i} count={tracks.length} drag={drag} onDrag={setDrag} onTwice={() => setRename(t)} onMenu={() => setMenu(t.id)} />)}
            <View style={{ position: 'absolute', left: 8 + tracks.length * NEXT, top: 0, bottom: 0, width: 54, alignItems: 'center', justifyContent: 'center' }}><Tap label="Add track" onPress={() => nav.go({ name: 'newTrack' })} style={s.add}><Icon name="plus" size={21} /></Tap></View>
          </View>
        </KeptScroll>
        <DeskMaster onMenu={() => setWhole(true)} />
      </View>
      <View style={{ marginHorizontal: 8, borderRadius: 16, paddingTop: 5, backgroundColor: C.pale }}><Meter name={metered?.name ?? 'Whole song'} /></View>
    </>
  );
  return (
    <View style={[s.mixer, flat && { paddingTop: above }]}><Frost of="tracks" corner={0} tint="rgba(8,10,8,0.62)" whole={C.black} soft={26} lens={0} />
      {flat ? desk : lying}
      <TrackMenu trackId={menu} onClose={() => setMenu('')} />
      <Menu pop title="Whole song" onClose={() => setWhole(false)} items={whole ? [
        { label: 'Mastering', icon: 'wand', more: true, onPress: () => st.set({ panel: 'master', mixer: false }) },
        { label: 'Type a value', icon: 'pen', value: `${dbText(v.project.master.gainDb)} dB`, onPress: () => setTyping(String(v.project.master.gainDb)) },
        { label: 'Reset volume', icon: 'undo', disabled: !v.project.master.gainDb, onPress: () => st.master(0) },
        { label: 'Automation', icon: 'curve', line: true, more: true, ...(v.project.master.automation.some((l) => l.points.length) ? { dotAfter: C.white } : {}), onPress: () => st.openLine(WHOLE, v.project.master.automation[0]?.target ?? 'gainDb') },
        { label: v.writing ? 'Stop recording moves' : 'Record my moves', icon: 'curve', on: v.writing, onPress: st.toggleWriting },
        { label: 'Level history', icon: 'tracks', onPress: () => nav.go({ name: 'levels' }) },
        { label: 'Mix snapshots', icon: 'layers', onPress: () => st.set({ tab: 'advanced', page: 'snapshots', mixer: false }) },
      ] : null} />
      <AskName title="Whole song" note="Volume in dB, from -60 to 12" numeric action="Set" value={typing} onClose={() => setTyping(null)} onDone={(x) => { const n = readNumber(x); if (n !== null) st.master(Math.max(-60, Math.min(12, n))); else st.say('Please type a number.'); }} />
      <AskName title="Rename track" action="Save" value={rename?.name ?? null} onClose={() => setRename(null)} onDone={(name) => st.edit(setTrack(st.view.project, rename!.id, { name }), 'Renamed a track', { sound: false })} />
    </View>
  );
}
/** Left and right of a track. */
function Pan({ track: t }: { track: Track }) {
  const st = studio(), pan = useLined(t, 'pan', t.pan);
  return <PanKnob label={`${t.name}, left and right`} value={pan} color={colorOfTrack(t)} onChange={(x) => st.livePan(t.id, x)} onDone={(x) => st.mix(t.id, { pan: x })} />;
}
/** Effects, mute and solo: the same three in the mixer and in the strip beside a panel. */
function Switches({ track: t, standing }: { track: Track; standing?: boolean }) {
  const st = studio(), tone = colorOfTrack(t), tones: Record<string, string> = { M: C.warn, S: tone }, button = (label: 'M' | 'S', words: string, on: boolean, tap: () => void) => <Tap label={words} on={on} onPress={() => { engine.feel(); tap(); }}><Pill on={on} tone={tones[label]}><Txt style={{ fontSize: 12, fontWeight: '800', color: on ? C.ink : C.white }}>{label}</Txt></Pill></Tap>;
  return <View style={standing ? { gap: 8 } : { flexDirection: 'row', gap: 6 }}>
    <FxSwitch name={t.name} on={fxOn(t)} tone={tone} onOpen={() => st.set({ tab: 'tracks', trackId: t.id, panel: 'effects', mixer: false })} onSwitch={(x) => st.switchFx(t.id, x)} />
    <View style={s.msPill}>{button('M', `Mute ${t.name}`, t.mute, () => st.mix(t.id, { mute: !t.mute }))}{button('S', `Only hear ${t.name}`, t.solo, () => st.mix(t.id, { solo: !t.solo }))}</View>
  </View>;
}
/** The chosen track is also the one whose level is shown. */
const choose = (id: string) => { const st = studio(); st.set({ trackId: id }); st.meter(id); };

/** One strip. Tap to choose it, twice to rename it, or hold it anywhere outside its controls to lift it and move it up or down. */
function Strip({ label, index, count, onDrag, onTwice, style, children, across }: { /** The tracks stand beside each other. */ across?: boolean; label?: string; index: number; count: number; onDrag: (d: { from: number; dy: number } | null) => void; onTwice: () => void; style: StyleProp<ViewStyle>; children: ReactNode }) {
  const now = useRef({ index, count, onDrag, onTwice }); now.current = { index, count, onDrag, onTwice };
  const hands = useMemo(() => {
    let timer: ReturnType<typeof setTimeout> | null = null, from = 0, lifted = false, tapped = 0;
    const cancel = () => { if (timer) clearTimeout(timer); timer = null; };
    const done = () => { cancel(); lifted = false; now.current.onDrag(null); };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true, onShouldBlockNativeResponder: () => false, onPanResponderTerminationRequest: () => !lifted,
      onPanResponderGrant: () => { lifted = false; from = now.current.index; timer = setTimeout(() => { lifted = true; engine.feel('lift'); now.current.onDrag({ from, dy: 0 }); }, 320); },
      onPanResponderMove: (_, g) => { if (lifted) now.current.onDrag({ from, dy: across ? g.dx : g.dy }); else if (Math.abs(g.dx) + Math.abs(g.dy) > 8) cancel(); },
      onPanResponderRelease: (_, g) => {
        const st = studio(), at = Math.max(0, Math.min(now.current.count - 1, from + Math.round(across ? g.dx / NEXT : g.dy / STRIP)));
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
  // While it is on, the pill has the colour of the track and lies on the right.
  return (
    <View {...hands} accessible accessibilityRole="switch" accessibilityLabel={`Effects of ${name}`} accessibilityState={{ checked: on }} accessibilityActions={[{ name: 'activate', label: 'Open the effects' }, { name: 'longpress', label: on ? 'Turn off' : 'Turn on' }]} onAccessibilityAction={(e) => (e.nativeEvent.actionName === 'activate' ? onOpen() : onSwitch(!on))} hitSlop={{ top: 7, bottom: 7, left: 2, right: 0 }} style={s.fx}>
      <Animated.View style={[s.fxKnob, { transform: [{ translateX: x.interpolate({ inputRange: [0, 1], outputRange: [0, PILL - KNOB] }) }] }]}><Pill on={on} tone={tone} wide={KNOB}><Txt style={{ fontSize: 12, fontWeight: '800', color: on ? C.ink : C.white }}>FX</Txt></Pill></Animated.View>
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
export const useRoom = (): number => { const v = useStudio(), { width } = useScreen(); return width - (stands(v) && v.panel !== 'voice' ? STANDING : 0); };

/** The volume, standing up. Moves like the lying one: finely under a slow finger, and two taps go back to 0 dB. */
function Tall({ name, level, own, color, onLive, onDone, onNumber }: { name: string; /** The track whose loudness shines in it. */ level?: number; own: number; color: string; onLive: (db: number) => void; onDone: (db: number) => void; onNumber?: (db: number | null) => void }) {
  const [live, setLive] = useState<number | null>(null), [tall, setTall] = useState(0), act = useRef({ tall, own, onLive, onDone, onNumber }); act.current = { tall, own, onLive, onDone, onNumber };
  const hands = useMemo(() => {
    let at = 0, dy = 0, time = 0, tapped = 0;
    const show = (n: number | null) => { setLive(n); act.current.onNumber?.(n); };
    const move = (to: number) => { const now = Date.now(), old = at; at = Math.max(0, Math.min(1, at - gentle(to - dy, now - time) / Math.max(1, act.current.tall))); dy = to; time = now; if ((old - toSlider(0)) * (at - toSlider(0)) < 0) engine.feel(); return fromSlider(at); };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true, onStartShouldSetPanResponderCapture: () => true, onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => { at = toSlider(act.current.own); dy = 0; time = Date.now(); },
      onPanResponderMove: (_, g) => { const n = move(g.dy); show(n); act.current.onLive(n); },
      onPanResponderRelease: (_, g) => {
        const now = Date.now(), still = Math.abs(g.dy) <= 3; show(null);
        if (still && now - tapped < 350) { engine.feel(); act.current.onDone(0); tapped = 0; return; }
        tapped = now; if (!still) act.current.onDone(fromSlider(at));
      },
      onPanResponderTerminate: () => { show(null); act.current.onLive(act.current.own); },
    }).panHandlers;
  }, []);
  const db = live ?? own;
  return <View {...hands} accessible accessibilityRole="adjustable" accessibilityLabel={`${name} volume`} accessibilityValue={{ text: `${dbText(db)} dB` }} accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]} onAccessibilityAction={(e) => onDone(fromSlider(Math.max(0, Math.min(1, toSlider(own) + (e.nativeEvent.actionName === 'increment' ? 0.05 : -0.05)))))} onLayout={(e) => setTall(e.nativeEvent.layout.height)} style={{ flex: 1, width: 40, alignItems: 'center' }}>
      <View style={{ flex: 1, width: THICK + 4 }}><Glass up share={toSlider(db)} zero={toSlider(0)} color={color} level={level} /></View></View>;
}
function TallFader({ track, level, onNumber }: { track: Track; level: number; onNumber?: (db: number | null) => void }) {
  const own = useLined(track, 'gainDb', track.gainDb), st = studio();
  return <Tall level={level} name={track.name} own={own} color={colorOfTrack(track)} onLive={(n) => st.liveGain(track.id, n)} onDone={(n) => st.mix(track.id, { gainDb: n })} onNumber={onNumber} />;
}

// ---- The desk: the mixer when the phone lies on its side ----

const WIDE = 118, NEXT = WIDE + 6;
/** One track, standing like on a real desk. Hold it to lift it and move it left or right. */
function DeskStrip({ t, i, count, drag, onDrag, onTwice, onMenu }: { t: Track; i: number; count: number; drag: { from: number; dy: number } | null; onDrag: (d: { from: number; dy: number } | null) => void; onTwice: () => void; onMenu: () => void }) {
  const v = useStudio(), on = t.id === v.trackId, color = colorOfTrack(t), mine = drag?.from === i, to = drag ? Math.max(0, Math.min(count - 1, drag.from + Math.round(drag.dy / NEXT))) : -1, shift = !drag || mine ? 0 : i > drag.from && i <= to ? -NEXT : i < drag.from && i >= to ? NEXT : 0, own = useLined(t, 'gainDb', t.gainDb), [live, setLive] = useState<number | null>(null);
  return (
    <Strip across index={i} count={count} onDrag={onDrag} onTwice={onTwice} style={[s.desk, { left: 8 + i * NEXT + shift + (mine ? drag.dy : 0) }, paneOf(color, on), mine && s.stripUp]}>
      <View style={[s.deskLight, { backgroundColor: color, opacity: t.mute ? 0.3 : 1 }]} />
      <View accessible accessibilityRole="button" accessibilityLabel={`Select ${t.name}`} accessibilityState={{ selected: on }} accessibilityActions={[{ name: 'activate' }]} onAccessibilityAction={() => choose(t.id)} style={s.deskTop}><TrackIcon track={t} index={i} on={on} playing={v.mode !== 'stopped'} size={17} /><Txt lines={1} style={[u.grow, { fontSize: 13, fontWeight: '700' }, on && { color }]}>{t.name}</Txt></View>
      <View style={{ flex: 1, flexDirection: 'row', paddingLeft: 4 }}><View style={{ width: 40 }}><TallFader track={t} level={i} onNumber={setLive} /></View>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'space-evenly' }}><Switches track={t} standing /><Pan track={t} /></View></View>
      <View style={s.deskLow}><VolumeNumber track={t} db={live ?? own} /><Dots label={`Options for ${t.name}`} size={18} onPress={onMenu} /></View>
    </Strip>
  );
}
function DeskMaster({ onMenu }: { onMenu: () => void }) {
  const v = useStudio(), st = studio(), gain = v.project.master.gainDb, [live, setLive] = useState<number | null>(null), finished = !!v.project.master.finish?.on, metered = v.project.tracks.some((t) => t.id === v.metered);
  return (
    <View style={s.deskMaster}>
      <Tap label="Show the level of the whole song" on={!metered} onPress={() => { engine.feel(); st.meter(''); }} style={[s.whole, { alignSelf: 'stretch', alignItems: 'center', paddingHorizontal: 4 }, !metered && { backgroundColor: C.brandDark }]}><Txt lines={1} style={{ fontSize: 13, fontWeight: '600', color: metered ? C.white : C.brand }}>Whole song</Txt></Tap>
      <View style={{ flex: 1, marginTop: 6 }}><Tall name="Whole song" own={gain} color={C.brand} onLive={(n) => st.liveMaster(n)} onDone={(n) => st.master(n)} onNumber={setLive} /></View>
      <Num plain name="Whole song volume" show={dbText(live ?? gain)} text={String(Math.round(gain * 10) / 10)} note="In dB, from -60 to 12" onSet={(n) => st.master(Math.max(-60, Math.min(12, n)))} style={{ fontSize: 12, marginTop: 4 }} />
      <View style={{ flexDirection: 'row', alignItems: 'center' }}><Tap label="Mastering" on={finished} onPress={() => { engine.feel(); st.set({ panel: 'master', mixer: false }); }} style={[s.wand, finished && { backgroundColor: C.brand }]}><Icon name="wand" size={18} color={finished ? C.ink : C.white} /></Tap><Dots label="Options for the whole song" size={18} onPress={onMenu} /></View>
    </View>
  );
}
/** The mixer strip of the chosen track, so its volume can be moved without leaving what is open. Standing on the left, or flat above the buttons. */
export function TrackStrip({ standing }: { standing: boolean }) {
  const v = useStudio(), st = studio(), index = v.project.tracks.findIndex((t) => t.id === v.trackId), t = v.project.tracks[index], { width, wide: flat } = useScreen(), come = useRef(new Animated.Value(0)).current, above = useContext(AboveContext), [menu, setMenu] = useState(''), volume = useLined(t, 'gainDb', t?.gainDb ?? 0);
  useEffect(() => { Animated.timing(come, { toValue: 1, duration: 170, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start(); }, [come]);
  const hands = useMemo(() => PanResponder.create({ onMoveShouldSetPanResponder: (_, g) => g.dx < -14 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5, onPanResponderTerminationRequest: () => false, onPanResponderRelease: (_, g) => { if (g.dx < -34) st.set({ strip: false }); } }).panHandlers, []);
  if (!t) return null;
  const color = colorOfTrack(t), back = tint(color, 0.27), full = () => { engine.feel(); st.set({ tab: 'tracks', panel: '', mixer: true, regionId: '' }); };
  const pan = <Pan track={t} />;
  const dots = <Dots label={`Options for ${t.name}`} size={18} onPress={() => setMenu(t.id)} />, icon = <TrackIcon track={t} index={index} on playing={v.mode !== 'stopped'} />, number = <VolumeNumber track={t} db={volume} />;
  // Standing, it is as tall as it is wide when it lies.
  return standing ? (
    <View pointerEvents="box-none" style={[s.stands, above > 0 && { top: above + 6 }]}><Animated.View {...hands} accessibilityLabel={`Mixer strip of ${t.name}`} style={[s.stand, { height: Math.max(338, width - 12), backgroundColor: back, transform: [{ translateX: come.interpolate({ inputRange: [0, 1], outputRange: [-STANDING, 0] }) }] }]}>
      <Tap label="Open the whole mixer" onPress={full} style={s.arrow}><Icon name="right" size={18} /></Tap>
      {!flat && icon}<Txt lines={1} style={{ fontSize: 12, fontWeight: '700', color, marginTop: 3, marginBottom: 6, maxWidth: STAND - 10 }}>{t.name}</Txt>
      <Switches track={t} standing />
      <View style={{ marginTop: 8 }}>{pan}</View>
      <View style={{ flex: 1, flexDirection: 'row', marginTop: 8, marginLeft: 8 }}><TallFader track={t} level={index} /></View>
      {number}
      <View style={{ marginVertical: -6 }}>{dots}</View>
      <TrackMenu trackId={menu} onClose={() => setMenu('')} />
    </Animated.View></View>
  ) : (
    <Animated.View {...hands} accessibilityLabel={`Mixer strip of ${t.name}`} style={[s.lying, { opacity: come }]}><Frost of="song" corner={20} tint={clear(tint(color, 0.4), 0.62)} whole={back} />
      <View style={{ width: 38, alignItems: 'center' }}>{icon}</View>
      <View style={u.grow}><View style={[s.stripTop, { height: 38 }]}><Txt lines={1} style={[u.grow, { fontSize: 14, fontWeight: '700', color }]}>{t.name}</Txt><Switches track={t} /><View style={{ marginHorizontal: -8 }}>{dots}</View></View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, height: 38 }}><View style={u.grow}><View style={{ flexDirection: 'row', alignItems: 'center' }}><Fader track={t} level={index} /></View></View>{pan}</View></View>
      <Tap label="Open the whole mixer" onPress={full} style={{ width: 38, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center' }}><Icon name="right" size={18} /></Tap>
      <TrackMenu trackId={menu} onClose={() => setMenu('')} />
    </Animated.View>
  );
}

/** The volume as a number. A tap types another one. */
function VolumeNumber({ track, db, wide }: { track: Track; db: number; wide?: number }) {
  return <Num plain name={`${track.name} volume`} show={dbText(db)} text={String(Math.round(db * 10) / 10)} note="In dB, from -60 to 12" onSet={(n) => studio().mix(track.id, { gainDb: Math.max(-60, Math.min(12, n)) })} style={{ fontSize: 11.5, textAlign: 'right', opacity: 0.85, ...(wide ? { width: wide } : {}) }} />;
}
function Fader({ track, level, dim }: { track: Track; level: number; dim?: boolean }) {
  const own = useLined(track, 'gainDb', track.gainDb), [live, setLive] = useState<number | null>(null), st = studio(), db = live ?? own;
  return <><Slider glass level={level} dim={dim || track.mute} label={`${track.name} volume`} value={toSlider(own)} text={`${dbText(db)} dB`} color={colorOfTrack(track)} rest={toSlider(0)} onChange={(x) => { const n = fromSlider(x); setLive(n); st.liveGain(track.id, n); }} onDone={(x) => { setLive(null); st.mix(track.id, { gainDb: fromSlider(x) }); }} />
    <VolumeNumber track={track} db={db} wide={36} /></>;
}
function Master() {
  const v = useStudio(), [live, setLive] = useState<number | null>(null), db = live ?? v.project.master.gainDb, st = studio();
  return <><Slider glass label="Whole song volume" value={toSlider(v.project.master.gainDb)} text={`${dbText(db)} dB`} color={C.brand} rest={toSlider(0)} onChange={(x) => { const n = fromSlider(x); setLive(n); st.liveMaster(n); }} onDone={(x) => { setLive(null); st.master(fromSlider(x)); }} />
    <Num plain name="Whole song volume" show={dbText(db)} text={String(Math.round(db * 10) / 10)} note="In dB, from -60 to 12" onSet={(n) => st.master(Math.max(-60, Math.min(12, n)))} style={{ fontSize: 12, width: 38, textAlign: 'right' }} /></>;
}

const s = StyleSheet.create({
  desk: { position: 'absolute', top: 0, bottom: 4, width: WIDE, borderRadius: 18, overflow: 'hidden', paddingTop: 8 }, deskLight: { position: 'absolute', left: 14, right: 14, top: 4, height: 3.5, borderRadius: 2 }, deskTop: { height: 30, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10 }, deskLow: { height: 32, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: 12 }, deskMaster: { width: 104, marginLeft: 4, marginRight: 8, marginBottom: 4, paddingTop: 6, paddingHorizontal: 6, borderRadius: 18, alignItems: 'center', backgroundColor: C.pale },
  mixer: { ...StyleSheet.absoluteFill, overflow: 'hidden' }, strip: { position: 'absolute', left: 8, height: STRIP - 6, borderRadius: 18, overflow: 'hidden', paddingLeft: 14, paddingRight: 2 }, light: { position: 'absolute', left: 5, top: 12, bottom: 12, width: 3.5, borderRadius: 2 }, stripUp: { zIndex: 5, elevation: 8, opacity: 0.94 }, stripTop: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 40 }, stripLow: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 36, paddingLeft: 4, paddingRight: 10 },
  msPill: { flexDirection: 'row', gap: 4 }, fx: { width: PILL, height: 26, borderRadius: 13, backgroundColor: 'rgba(255,255,255,0.08)' }, fxKnob: { width: KNOB, height: 26 },
  side: { position: 'absolute', right: 0, width: SIDE, height: STRIP - 2, alignItems: 'center', justifyContent: 'center' }, sideButton: { width: 46, height: 56, borderRadius: 14, alignItems: 'center', justifyContent: 'center' }, add: { width: 46, height: 46, borderRadius: 16, backgroundColor: C.pale, alignItems: 'center', justifyContent: 'center' },
  foot: { position: 'absolute', left: 8, right: 8, height: FOOT - 12, borderRadius: 24, overflow: 'hidden' }, master: { height: 48, paddingLeft: 12, paddingRight: 16, flexDirection: 'row', alignItems: 'center', gap: 8 }, whole: { height: 30, borderRadius: 15, paddingHorizontal: 12, justifyContent: 'center', backgroundColor: C.glass },
  wand: { width: 32, height: 32, borderRadius: 16, backgroundColor: C.glass, alignItems: 'center', justifyContent: 'center' },
  stands: { position: 'absolute', left: LEFT, top: PANEL_TOP, bottom: 6, zIndex: 4, justifyContent: 'flex-end' }, stand: { width: STAND, maxHeight: '100%', borderRadius: 20, alignItems: 'center', paddingBottom: 2, elevation: 8 }, arrow: { width: 44, height: 30, alignItems: 'center', justifyContent: 'center' },
  lying: { height: 86, marginHorizontal: 6, marginBottom: 4, borderRadius: 20, flexDirection: 'row', alignItems: 'center', paddingBottom: 4 },
});
