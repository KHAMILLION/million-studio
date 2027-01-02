// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Animated, PanResponder, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type StyleProp, type TextStyle, type ViewInstance, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg from 'react-native-svg';

import { engine } from '../engine';
import { gentle } from '../scroll';
import { Come, Shade, spring, useComing } from './come';
import { Frost } from './frost';
import { Arc, Glass, THICK } from './glass';
import { Icon, type IconName } from './icons';
import { Layer } from './layer';
import { C } from './theme';
import { useScreen } from './screen';

// The small building blocks every screen shares.

type Kids = { children?: ReactNode; style?: StyleProp<ViewStyle> };
export const Txt = ({ children, style, lines }: { children: ReactNode; style?: StyleProp<TextStyle>; lines?: number }) => <Text style={[u.text, style]} numberOfLines={lines}>{children}</Text>;
export const Card = ({ children, style }: Kids) => <View style={[u.card, style]}>{children}</View>;
export const Heading = ({ children }: { children: ReactNode }) => <Text style={u.heading} accessibilityRole="header">{children}</Text>;

export function Tap({ label, onPress, onLongPress, disabled, children, style, on }: { label: string; onPress?: () => unknown; onLongPress?: (x: number, y: number) => unknown; disabled?: boolean; on?: boolean } & Kids) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!disabled, selected: !!on }} disabled={disabled} onPress={() => { onPress?.(); }} onLongPress={onLongPress && ((e) => { engine.feel('lift'); onLongPress(e.nativeEvent.pageX, e.nativeEvent.pageY); })} delayLongPress={350}
      hitSlop={4} style={({ pressed }) => [style, disabled ? u.off : pressed && u.pressed]}>{children}</Pressable>
  );
}
export const Round = ({ icon, label, onPress, disabled, on, size = 40, color, clear }: { /** It lies on a pane of its own. */ clear?: boolean; icon: IconName; label: string; onPress?: () => unknown; disabled?: boolean; on?: boolean; size?: number; color?: string }) => (
  <Tap label={label} onPress={onPress} disabled={disabled} on={on} style={[u.round, { width: size, height: size, borderRadius: size / 2 }, clear && { backgroundColor: 'transparent' }, on && u.white]}><Icon name={icon} size={size / 2} color={on ? C.black : color ?? C.white} /></Tap>
);
export const Bare = ({ icon, label, onPress, disabled, on, size = 20, color, style }: { style?: StyleProp<ViewStyle>; icon: IconName; label: string; onPress?: () => unknown; disabled?: boolean; on?: boolean; size?: number; color?: string }) => (
  <Tap label={label} onPress={onPress} disabled={disabled} on={on} style={[u.bare, on && u.white, style]}><Icon name={icon} size={size} color={on ? C.black : color ?? C.white} /></Tap>
);

/** Where the button is that was pressed last, so that its menu can open right beside it. */
interface Rect { x: number; y: number; width: number; height: number }
let anchor: Rect = { x: 0, y: 0, width: 0, height: 0 };
/** A button that opens a menu beside itself. */
export function MenuButton({ label, onPress, children, style, disabled, on }: { label: string; onPress: () => void; disabled?: boolean; on?: boolean } & Kids) {
  const box = useRef<ViewInstance>(null);
  return <View ref={box} collapsable={false}><Tap label={label} disabled={disabled} on={on} style={style} onPress={() => box.current?.measureInWindow((x, y, width, height) => { anchor = { x, y, width, height }; onPress(); })}>{children}</Tap></View>;
}
/** Opens a menu beside a place that was pressed and held. */
export const anchorAt = (x: number, y: number): void => { anchor = { x: x - 4, y: y - 14, width: 8, height: 28 }; };
/** Three dots standing up: the options of the thing beside it. */
export const Dots = ({ label, onPress, color, size = 20 }: { label: string; onPress: () => void; color?: string; size?: number }) => <MenuButton label={label} onPress={onPress} style={[u.bare, u.stand]}><Icon name="more" size={size} color={color ?? C.white} /></MenuButton>;
export function Button({ label, icon, onPress, kind = 'glass', disabled, style, color: own }: { label: string; icon?: IconName; onPress: () => unknown; kind?: 'main' | 'glass' | 'white'; color?: string; disabled?: boolean; style?: StyleProp<ViewStyle> }) {
  const color = own ?? (kind === 'main' ? C.ink : kind === 'white' ? C.black : C.white);
  return <Tap label={label} onPress={onPress} disabled={disabled} style={[u.button, u[kind], style]}>{icon && <Icon name={icon} color={color} />}<Text style={[u.buttonText, { color }]} numberOfLines={1}>{label}</Text></Tap>;
}
export const Toggle = ({ label, value, onChange, disabled, color = C.brand }: { color?: string; label: string; value: boolean; onChange: (on: boolean) => void; disabled?: boolean }) => (
  <Pressable accessibilityRole="switch" accessibilityLabel={label} accessibilityState={{ checked: value, disabled: !!disabled }} disabled={disabled} hitSlop={10} onPress={() => onChange(!value)} style={[u.toggle, value && { backgroundColor: color }, disabled && u.off]}>
    <View style={[u.knob, value ? { right: 3, backgroundColor: C.black } : { left: 3 }]} />
  </Pressable>
);
export function Row({ title, note, value, onPress, right }: { title: string; note?: string; value?: string; onPress?: () => void; right?: ReactNode }) {
  const body = <><View style={u.grow}><Txt style={u.rowTitle}>{title}</Txt>{note ? <Txt style={u.note}>{note}</Txt> : null}</View>{value ? <Txt style={{ color: C.soft }}>{value}</Txt> : null}{right}{onPress && <Icon name="right" size={16} color={C.soft} />}</>;
  return onPress ? <Tap label={title} onPress={onPress} style={u.row}>{body}</Tap> : <View style={u.row}>{body}</View>;
}
export const Radio = ({ title, note, on, onPress, disabled }: { title: string; note?: string; on: boolean; onPress: () => void; disabled?: boolean }) => (
  <Pressable accessibilityRole="radio" accessibilityLabel={title} accessibilityState={{ checked: on, disabled: !!disabled }} disabled={disabled} onPress={onPress} style={({ pressed }) => [u.row, pressed && u.pressed, disabled && u.off]}>
    <View style={u.grow}><Txt style={u.rowTitle}>{title}</Txt>{note ? <Txt style={u.note}>{note}</Txt> : null}</View><View style={[u.radio, on && { borderColor: C.brand }]}>{on && <View style={u.radioDot} />}</View>
  </Pressable>
);
export const Line = () => <View style={u.line} />;

/**
 * A finger-friendly slider. `onChange` runs while dragging, `onDone` once at
 * the end. With `rest`, it holds on to that value for a moment as it passes,
 * and two quick taps go back to it.
 */
export function Slider({ label, value, min = 0, max = 1, rest, from, onChange, onDone, color = C.white, track = 'rgba(255,255,255,0.24)', text, disabled, big, calm, glass, dim, level }: {
  label: string; value: number; min?: number; max?: number; rest?: number; from?: number; onChange?: (v: number) => void; onDone?: (v: number) => void; color?: string; track?: string; text?: string; disabled?: boolean; big?: boolean; /** Stands in a page that scrolls: takes the finger only when it moves sideways. */ calm?: boolean; /** A thick one of the mixer. */ glass?: boolean; dim?: boolean; /** The track whose loudness shines in it. */ level?: number;
}) {
  const [live, setLive] = useState<number | null>(null), box = useRef({ width: 1, at: 0, dx: 0, time: 0, tapped: 0 });
  const act = useRef({ onChange, onDone, min, max, value, disabled, rest, calm }); act.current = { onChange, onDone, min, max, value, disabled, rest, calm };
  const pan = useMemo(() => {
    const share = (v: number) => (v - act.current.min) / (act.current.max - act.current.min);
    /** A slow finger moves it finely. At the resting place it only taps the finger and never holds on to it. */
    const at = (dx: number) => {
      const { min: lo, max: hi, rest: r } = act.current, b = box.current, now = Date.now();
      if (dx !== b.dx) { const old = b.at; b.at = Math.max(0, Math.min(1, old + gentle(dx - b.dx, now - b.time) / b.width)); b.dx = dx; b.time = now; const q = r === undefined ? -1 : share(r); if (q >= 0 && (old - q) * (b.at - q) < 0) engine.feel(); }
      return lo + b.at * (hi - lo);
    };
    const end = (dx: number) => { setLive(null); if (Math.abs(dx) > 1) { box.current.tapped = 0; act.current.onDone?.(at(dx)); } };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => !act.current.disabled && !act.current.calm, onStartShouldSetPanResponderCapture: () => !act.current.disabled && !act.current.calm, onPanResponderTerminationRequest: () => false,
      onMoveShouldSetPanResponder: (_, g) => !act.current.disabled && Math.abs(g.dx) > 4 && Math.abs(g.dx) > Math.abs(g.dy),
      // Touching the bar anywhere picks the handle up without a jump.
      onPanResponderGrant: () => { const a = act.current; Object.assign(box.current, { at: share(a.value), dx: 0, time: Date.now() }); setLive(a.value); },
      onPanResponderMove: (_, g) => { const v = at(g.dx); setLive(v); act.current.onChange?.(v); },
      onPanResponderRelease: (_, g) => {
        const a = act.current, now = Date.now();
        if (Math.abs(g.dx) <= 3 && a.rest !== undefined && now - box.current.tapped < 350) { setLive(null); engine.feel(); a.onChange?.(a.rest); a.onDone?.(a.rest); box.current.tapped = 0; return; }
        box.current.tapped = now;
        end(g.dx);
      },
      onPanResponderTerminate: (_, g) => end(g.dx),
    });
  }, []);
  const v = live ?? value, part = (x: number) => Math.max(0, Math.min(1, (x - min) / (max - min))), share = part(v), start = part(from ?? min), step = (max - min) / 20, dot = glass ? 0 : big ? 20 : 14, zero = rest === undefined ? undefined : part(rest);
  return (
    <View {...pan.panHandlers} accessible accessibilityRole="adjustable" accessibilityLabel={label} accessibilityValue={{ text: text ?? `${Math.round(share * 100)}%` }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]} onAccessibilityAction={(e) => { const n = Math.max(min, Math.min(max, v + (e.nativeEvent.actionName === 'increment' ? step : -step))); onChange?.(n); onDone?.(n); }}
      onLayout={(e) => { box.current.width = Math.max(1, e.nativeEvent.layout.width - dot); }} style={[u.slider, big && { height: 48 }, disabled && u.off]}>
      {glass ? <View pointerEvents="none" style={{ height: THICK }}><Glass share={share} zero={zero} color={color} dim={dim} level={level} /></View> : <View pointerEvents="none" style={{ marginHorizontal: dot / 2, height: dot, justifyContent: 'center' }}>
        <View style={[u.track, { backgroundColor: track }]} />
        <View style={[u.bar, { left: `${Math.min(start, share) * 100}%`, width: `${Math.abs(share - start) * 100}%`, backgroundColor: color }]} />
        <View style={{ position: 'absolute', width: dot, height: dot, borderRadius: dot / 2, marginLeft: -dot / 2, left: `${share * 100}%`, backgroundColor: color }} />
      </View>}
    </View>
  );
}

/** Left and right. Drag to turn, tap twice to go back to the middle. */
export function PanKnob({ label, value, onChange, onDone, color }: { label: string; value: number; onChange: (v: number) => void; onDone: (v: number) => void; color: string }) {
  const [live, setLive] = useState<number | null>(null), act = useRef({ value, onChange, onDone, from: 0, tapped: 0 }); act.current = { ...act.current, value, onChange, onDone };
  const pan = useMemo(() => {
    let last = 0;
    const at = (dx: number) => { let v = Math.max(-1, Math.min(1, act.current.from + dx / 90)); v = Math.round(v * 100) / 100; if (last * v < 0 || (v === 0 && last !== 0)) engine.feel(); last = v; return v; };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true, onStartShouldSetPanResponderCapture: () => true, onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => { act.current.from = act.current.value; last = act.current.value; },
      onPanResponderMove: (_, g) => { const v = at(g.dx - g.dy); setLive(v); act.current.onChange(v); },
      onPanResponderRelease: (_, g) => {
        const still = Math.abs(g.dx) + Math.abs(g.dy) < 5, now = Date.now(), twice = still && now - act.current.tapped < 350;
        act.current.tapped = still ? now : 0; setLive(null);
        if (still && !twice) return;
        const v = twice ? 0 : at(g.dx - g.dy);
        if (twice) engine.feel();
        act.current.onChange(v); act.current.onDone(v);
      },
      onPanResponderTerminate: () => setLive(null),
    });
  }, []);
  const v = live ?? value, a = (v * 130 * Math.PI) / 180, words = v === 0 ? 'Middle' : `${Math.round(Math.abs(v) * 100)}% ${v < 0 ? 'left' : 'right'}`;
  return (
    <View {...pan.panHandlers} accessible accessibilityRole="adjustable" accessibilityLabel={label} accessibilityValue={{ text: words }} accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => { const n = Math.max(-1, Math.min(1, v + (e.nativeEvent.actionName === 'increment' ? 0.1 : -0.1))); onChange(n); onDone(n); }} style={u.panKnob} hitSlop={6}>
      <Svg width={40} height={38} viewBox="0 0 40 38" pointerEvents="none"><Arc a={a} color={color} rest="rgba(255,255,255,0.16)" /></Svg>
      <Text style={[u.lr, { left: 0 }]}>L</Text><Text style={[u.lr, { right: 0 }]}>R</Text>
      {/* While it is turned, the value stands above the finger, minus for left and plus for right. */}
      {live !== null && <View pointerEvents="none" style={u.panValue}><Text style={u.panText}>{`${v > 0 ? '+' : v < 0 ? '-' : ''}${Math.round(Math.abs(v) * 100)}`}</Text></View>}
    </View>
  );
}

// ---- Things that lie over the screen ----

export interface MenuItem { label: string; icon?: IconName; onPress: () => unknown; danger?: boolean; note?: string; on?: boolean; disabled?: boolean; value?: string; more?: boolean; line?: boolean; dot?: string; /** Has its place already and does not work yet. */ later?: boolean; /** A colour at the end of the row. */ dotAfter?: string; /** The list stays open, to try several. */ stay?: boolean }
/** Marks what does not work yet. */
export const Later = ({ style }: { style?: StyleProp<ViewStyle> }) => <View style={[u.later, style]}><Text style={u.laterText}>Later</Text></View>;
/** A list of choices. With `pop` it hangs on the button that opened it, otherwise it comes up from the bottom. */
export function Menu({ title, items, onClose, pop, color = C.brand }: { /** Of the track it belongs to. */ color?: string; title?: string; items: MenuItem[] | null; onClose: () => void; pop?: boolean }) {
  if (!items) return null;
  return pop ? <Popover title={title} items={items} onClose={onClose} color={color} /> : <Sheet title={title} onClose={onClose}><Items items={items} onClose={onClose} color={color} /></Sheet>;
}
export const Items = ({ items, onClose, tight, color }: { color: string; items: MenuItem[]; onClose: () => void; tight?: boolean }) => <>{items.map((m, i) => (
  <View key={`${i}${m.label}`}>{m.line && <View style={u.split} />}
    <Tap label={m.label} on={m.on} disabled={m.disabled} onPress={() => { if (!m.stay) onClose(); m.onPress(); }} style={[u.menuItem, tight && u.popItem]}>
      {m.dot && <View style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: m.dot }} />}{m.icon && <Icon name={m.icon} size={tight ? 21 : 20} color={m.danger ? C.bad : m.later ? C.soft : C.white} />}<View style={u.grow}><Txt style={[u.rowTitle, m.danger && { color: C.bad }, m.later && { color: C.soft }]}>{m.label}</Txt>{m.note ? <Txt style={u.note}>{m.note}</Txt> : null}</View>{m.value ? <Txt style={{ color, fontSize: 13, fontWeight: '600' }}>{m.value}</Txt> : null}{m.dotAfter && <View style={{ width: 16, height: 16, borderRadius: 8, backgroundColor: m.dotAfter }} />}{m.on && <Icon name="check" color={color} />}{m.later ? <Later /> : m.more && <Icon name="right" size={16} color={C.soft} />}
    </Tap></View>
))}</>;

const WIDE = 268;
const Popover = ({ title, items, onClose, color }: { color: string; title?: string; items: MenuItem[]; onClose: () => void }) => <Pop onClose={onClose}><View style={{ paddingVertical: 8 }}>{title ? <Txt style={u.popTitle} lines={1}>{title}</Txt> : null}<Items items={items} onClose={onClose} color={color} tight /></View></Pop>;
/** A box that hangs on the button that opened it. */
export function Pop({ children, onClose, wide: want = WIDE }: { children: ReactNode; onClose: () => void; wide?: number }) {
  const [at] = useState(anchor), [tall, setTall] = useState(0), [host, setHost] = useState<Rect | null>(null), box = useRef<ViewInstance>(null), show = useRef(new Animated.Value(0)).current;
  const ready = !!host && tall > 0;
  useEffect(() => { if (ready) spring(show, 1, 300).start(); }, [ready, show]);
  const H = host?.height ?? 700, W = host?.width ?? 360, wide = Math.min(want, W - 20), top = at.y - (host?.y ?? 0), under = top + at.height + 8, below = H - under - 12, above = top - 8 - 12;
  // Beside the button: under it when there is room, otherwise over it.
  const down = tall <= below || below >= above, lying = H < 560 && tall > Math.max(below, above), high = lying ? Math.min(tall, H - 16) : Math.min(tall || 1000, Math.max(160, down ? below : above)), y = lying ? Math.max(8, Math.min(H - high - 8, top + at.height / 2 - high / 2)) : down ? under : top - 8 - high; // sideways a long menu takes the whole height
  const x = Math.max(10, Math.min(W - wide - 10, at.x - (host?.x ?? 0) + at.width - wide));
  return (
    <Layer onBack={onClose}>
      <View ref={box} collapsable={false} style={u.grow} onLayout={() => box.current?.measureInWindow((hx, hy, width, height) => setHost({ x: hx, y: hy, width, height }))}>
        <Shade dark={0.45} /><Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close menu" />
        <Animated.View style={[u.pop, { width: wide, left: x, top: y, height: tall ? high : undefined, transformOrigin: [Math.max(18, Math.min(wide - 18, at.x - (host?.x ?? 0) + at.width / 2 - x)), lying ? high / 2 : down ? 0 : high, 0] }, { opacity: show.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, 1, 1], extrapolate: 'clamp' }), transform: [{ scale: show.interpolate({ inputRange: [0, 1], outputRange: [0.55, 1] }) }] }]}><Frost corner={24} />
          <ScrollView bounces={false} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="always"><View onLayout={(e) => setTall(Math.ceil(e.nativeEvent.layout.height))}>{children}</View></ScrollView>
        </Animated.View>
      </View>
    </Layer>
  );
}
/** Lies at the bottom. Goes away by pulling it down from anywhere on it, tapping beside it, or the phone's Back. `close`: with a cross as well. */
export function Sheet({ title, children, onClose, close }: { title?: string; children: ReactNode; onClose: () => void; close?: boolean }) {
  const { height, width, wide } = useScreen(), side = wide ? Math.max(0, (width - 560) / 2) : 0, { bottom } = useSafeAreaInsets(), y = useRef(new Animated.Value(0)).current, come = useComing(), [size, setSize] = useState({ box: 0, all: 0 }), up = useRef(true), gone = useRef(false), leave = useRef(onClose); leave.current = () => { if (!gone.current) { gone.current = true; onClose(); } };
  const hands = useMemo(() => {
    const back = () => Animated.timing(y, { toValue: 0, duration: 140, useNativeDriver: true }).start();
    return PanResponder.create({
      // Also over the list inside, for as long as that one stands at its beginning.
      onMoveShouldSetPanResponder: (_, g) => g.dy > 8 && g.dy > Math.abs(g.dx) && up.current, onMoveShouldSetPanResponderCapture: (_, g) => g.dy > 8 && g.dy > Math.abs(g.dx) && up.current, onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_, g) => y.setValue(Math.max(0, g.dy)),
      onPanResponderRelease: (_, g) => { if (g.dy > 90 || g.vy > 0.6) Animated.timing(y, { toValue: height, duration: 180, useNativeDriver: true }).start(() => leave.current()); else back(); },
      onPanResponderTerminate: back,
    }).panHandlers;
  }, [y, height]);
  return (
    <Layer onBack={leave.current}>
      <Shade dark={0.6} /><Pressable style={StyleSheet.absoluteFill} onPress={leave.current} accessibilityLabel="Close menu" />
      <Animated.View {...hands} style={[u.sheet, { left: side, right: side, maxHeight: height * (wide ? 0.94 : 0.8) + 60, paddingBottom: 82 + bottom, opacity: come, transform: [{ translateY: Animated.add(y, come.interpolate({ inputRange: [0, 1], outputRange: [-46, 0] })) }] }]}><Frost corner={26} /><View style={u.grab} />
        {title ? close ? <View style={{ flexDirection: 'row', alignItems: 'center', paddingRight: 12, marginBottom: 4 }}><Txt style={[u.sheetTitle, u.grow, { fontSize: 24, fontWeight: '800', marginBottom: 0 }]} lines={1}>{title}</Txt><Tap label="Close" onPress={leave.current} style={u.bare}><Icon name="x" size={21} /></Tap></View> : <Txt style={u.sheetTitle} lines={2}>{title}</Txt> : null}<ScrollView bounces={false} scrollEnabled={size.all > size.box + 2} onLayout={(e) => { const box = e.nativeEvent.layout.height; setSize((o) => (o.box === box ? o : { ...o, box })); }} onContentSizeChange={(_, all) => setSize((o) => (o.all === all ? o : { ...o, all }))} scrollEventThrottle={32} onScroll={(e) => { up.current = e.nativeEvent.contentOffset.y <= 0; }} style={{ flexGrow: 0 }} keyboardShouldPersistTaps="always">{children}</ScrollView>
      </Animated.View>
    </Layer>
  );
}
/** A box near the top, so the keyboard never covers it. */
export function Dialog({ title, children, onClose, low }: { title: string; children: ReactNode; onClose: () => void; low?: boolean }) {
  const { width, wide } = useScreen();
  return <Layer onBack={onClose}><Shade dark={0.65} /><Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" /><View pointerEvents="box-none" style={[u.grow, { justifyContent: low ? 'center' : 'flex-start' }]}><Come style={[u.dialog, !low && { marginTop: wide ? 10 : '24%' }, wide && { marginHorizontal: Math.max(22, (width - 480) / 2), paddingVertical: 14, gap: 10 }]}><Frost corner={26} /><Txt style={u.sheetTitle2}>{title}</Txt>{children}</Come></View></Layer>;
}
export function AskName({ title, value, action, numeric, note, empty, onDone, onClose }: { /** Nothing at all is an answer too. */ empty?: boolean; title: string; value: string | null; action: string; numeric?: boolean; note?: string; onDone: (v: string) => void; onClose: () => void }) {
  return value === null ? null : <NameBox title={title} value={value} action={action} numeric={numeric} note={note} empty={empty} onDone={onDone} onClose={onClose} />;
}
function NameBox({ title, value, action, numeric, note, empty, onDone, onClose }: { empty?: boolean; title: string; value: string; action: string; numeric?: boolean; note?: string; onDone: (v: string) => void; onClose: () => void }) {
  const [text, setText] = useState(value), done = () => { const v = text.trim(); if (v || empty) { onClose(); onDone(v); } };
  return (
    <Dialog title={title} onClose={onClose}>
      <TextInput value={text} onChangeText={setText} autoFocus selectTextOnFocus maxLength={80} keyboardType={numeric ? 'numeric' : 'default'} onSubmitEditing={done} returnKeyType="done" style={u.input} selectionColor={C.brand} accessibilityLabel={title} />
      {note ? <Txt style={{ color: C.soft, fontSize: 13 }}>{note}</Txt> : null}
      <View style={u.pair}><Button label="Cancel" onPress={onClose} style={u.grow} /><Button label={action} kind="main" disabled={!text.trim() && !empty} onPress={done} style={u.grow} /></View>
    </Dialog>
  );
}

export const u = StyleSheet.create({
  text: { color: C.white, fontSize: 15 }, heading: { color: C.white, fontSize: 19, fontWeight: '700', marginBottom: 10 }, grow: { flex: 1 }, pair: { flexDirection: 'row', gap: 10 },
  card: { backgroundColor: C.card, borderRadius: 22 }, line: { height: 1, marginLeft: 18, backgroundColor: C.line },
  round: { alignItems: 'center', justifyContent: 'center', backgroundColor: C.glass }, bare: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' }, stand: { transform: [{ rotate: '90deg' }] },
  pressed: { opacity: 0.6 }, off: { opacity: 0.35 }, white: { backgroundColor: C.white }, main: { backgroundColor: C.brand }, glass: { backgroundColor: '#232723' },
  button: { minHeight: 48, borderRadius: 24, paddingHorizontal: 18, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center' }, buttonText: { fontSize: 15, fontWeight: '700' },
  toggle: { width: 48, height: 28, borderRadius: 14, backgroundColor: '#383B38' }, knob: { position: 'absolute', top: 3, width: 22, height: 22, borderRadius: 11, backgroundColor: C.white },
  row: { minHeight: 56, paddingHorizontal: 18, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 10 }, rowTitle: { fontSize: 15, fontWeight: '600' }, note: { color: C.soft, fontSize: 13, marginTop: 2 },
  radio: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: C.faint, alignItems: 'center', justifyContent: 'center' }, radioDot: { width: 12, height: 12, borderRadius: 6, backgroundColor: C.brand },
  slider: { height: 36, justifyContent: 'center', flexGrow: 1 }, bar: { position: 'absolute', height: 3, borderRadius: 2 }, track: { position: 'absolute', left: 0, right: 0, height: 1.5, borderRadius: 1 },
  panKnob: { width: 40, height: 38 }, lr: { position: 'absolute', bottom: 0, fontSize: 9, lineHeight: 11, fontWeight: '700', color: C.white },
  panValue: { position: 'absolute', left: -2, right: -2, bottom: 42, height: 34, borderRadius: 11, backgroundColor: C.white, alignItems: 'center', justifyContent: 'center', elevation: 6 }, panText: { fontSize: 14, fontWeight: '800', color: C.black, fontVariant: ['tabular-nums'] },
  sheet: { position: 'absolute', left: 0, right: 0, bottom: -60, borderTopLeftRadius: 26, borderTopRightRadius: 26, paddingTop: 10, paddingBottom: 26 }, grab: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, marginBottom: 12, backgroundColor: 'rgba(255,255,255,0.28)' },
  later: { height: 20, borderRadius: 10, paddingHorizontal: 8, justifyContent: 'center', backgroundColor: C.chip }, laterText: { fontSize: 11, fontWeight: '700', color: C.soft },
  sheetTitle: { fontSize: 18, fontWeight: '700', paddingHorizontal: 22, marginBottom: 8 }, sheetTitle2: { fontSize: 19, fontWeight: '700' }, menuItem: { minHeight: 52, paddingHorizontal: 22, paddingVertical: 6, flexDirection: 'row', alignItems: 'center', gap: 14 },
  pop: { position: 'absolute', width: WIDE, borderRadius: 24, overflow: 'hidden', elevation: 12 }, popItem: { minHeight: 48, paddingHorizontal: 18, gap: 16 }, popTitle: { fontSize: 13, fontWeight: '600', color: C.soft, paddingHorizontal: 18, paddingTop: 6, paddingBottom: 6 }, split: { height: 1, backgroundColor: C.line, marginVertical: 5 },
  dialog: { marginHorizontal: 22, padding: 20, gap: 14, borderRadius: 26 }, input: { color: C.white, fontSize: 17, borderRadius: 14, backgroundColor: C.black, paddingHorizontal: 14, height: 50 },
});
