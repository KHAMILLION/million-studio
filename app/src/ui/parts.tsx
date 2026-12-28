// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Modal, PanResponder, Pressable, StyleSheet, Text, TextInput, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

import { Icon, type IconName } from './icons';
import { C } from './theme';

// The small building blocks every screen shares.

type Kids = { children?: ReactNode; style?: StyleProp<ViewStyle> };
export const Txt = ({ children, style, lines }: { children: ReactNode; style?: StyleProp<TextStyle>; lines?: number }) => <Text style={[u.text, style]} numberOfLines={lines}>{children}</Text>;
export const Card = ({ children, style }: Kids) => <View style={[u.card, style]}>{children}</View>;
export const Heading = ({ children }: { children: ReactNode }) => <Text style={u.heading} accessibilityRole="header">{children}</Text>;

export function Tap({ label, onPress, onLongPress, disabled, children, style, on }: { label: string; onPress?: () => unknown; onLongPress?: () => unknown; disabled?: boolean; on?: boolean } & Kids) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!disabled, selected: !!on }} disabled={disabled} onPress={() => { onPress?.(); }} onLongPress={onLongPress && (() => { onLongPress(); })}
      hitSlop={4} style={({ pressed }) => [style, disabled ? u.off : pressed && u.pressed]}>{children}</Pressable>
  );
}
export const Round = ({ icon, label, onPress, disabled, on, size = 40, color }: { icon: IconName; label: string; onPress?: () => unknown; disabled?: boolean; on?: boolean; size?: number; color?: string }) => (
  <Tap label={label} onPress={onPress} disabled={disabled} on={on} style={[u.round, { width: size, height: size, borderRadius: size / 2 }, on && u.white]}><Icon name={icon} size={size / 2} color={on ? C.black : color ?? C.white} /></Tap>
);
export const Bare = ({ icon, label, onPress, disabled, on, size = 20, color }: { icon: IconName; label: string; onPress?: () => unknown; disabled?: boolean; on?: boolean; size?: number; color?: string }) => (
  <Tap label={label} onPress={onPress} disabled={disabled} on={on} style={[u.bare, on && u.white]}><Icon name={icon} size={size} color={on ? C.black : color ?? C.white} /></Tap>
);
/** Three dots standing up: the options of the thing beside it. */
export const Dots = ({ label, onPress, color }: { label: string; onPress: () => void; color?: string }) => <Tap label={label} onPress={onPress} style={[u.bare, u.stand]}><Icon name="more" color={color ?? C.white} /></Tap>;
export function Button({ label, icon, onPress, kind = 'glass', disabled, style }: { label: string; icon?: IconName; onPress: () => unknown; kind?: 'main' | 'glass' | 'white'; disabled?: boolean; style?: StyleProp<ViewStyle> }) {
  const color = kind === 'main' ? C.ink : kind === 'white' ? C.black : C.white;
  return <Tap label={label} onPress={onPress} disabled={disabled} style={[u.button, u[kind], style]}>{icon && <Icon name={icon} color={color} />}<Text style={[u.buttonText, { color }]} numberOfLines={1}>{label}</Text></Tap>;
}
export const Toggle = ({ label, value, onChange, disabled }: { label: string; value: boolean; onChange: (on: boolean) => void; disabled?: boolean }) => (
  <Pressable accessibilityRole="switch" accessibilityLabel={label} accessibilityState={{ checked: value, disabled: !!disabled }} disabled={disabled} hitSlop={10} onPress={() => onChange(!value)} style={[u.toggle, value && { backgroundColor: C.brand }, disabled && u.off]}>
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

/** A finger-friendly slider. `onChange` runs while dragging, `onDone` once at the end. */
export function Slider({ label, value, min = 0, max = 1, onChange, onDone, color = C.white, track = 'rgba(255,255,255,0.22)', text, disabled }: {
  label: string; value: number; min?: number; max?: number; onChange?: (v: number) => void; onDone?: (v: number) => void; color?: string; track?: string; text?: string; disabled?: boolean;
}) {
  const [live, setLive] = useState<number | null>(null), box = useRef({ width: 1, from: 0 });
  const act = useRef({ onChange, onDone, min, max, value, disabled }); act.current = { onChange, onDone, min, max, value, disabled };
  const pan = useMemo(() => {
    const share = (v: number) => (v - act.current.min) / (act.current.max - act.current.min);
    const at = (dx: number) => act.current.min + Math.max(0, Math.min(1, box.current.from + dx / box.current.width)) * (act.current.max - act.current.min);
    return PanResponder.create({
      onStartShouldSetPanResponder: () => !act.current.disabled, onStartShouldSetPanResponderCapture: () => !act.current.disabled, onPanResponderTerminationRequest: () => false,
      // Touching the bar anywhere picks the handle up without a jump.
      onPanResponderGrant: () => { box.current.from = share(act.current.value); setLive(act.current.value); },
      onPanResponderMove: (_, g) => { const v = at(g.dx); setLive(v); act.current.onChange?.(v); },
      onPanResponderRelease: (_, g) => { setLive(null); if (g.dx) act.current.onDone?.(at(g.dx)); },
      onPanResponderTerminate: (_, g) => { setLive(null); if (g.dx) act.current.onDone?.(at(g.dx)); },
    });
  }, []);
  const v = live ?? value, share = Math.max(0, Math.min(1, (v - min) / (max - min))), step = (max - min) / 20;
  return (
    <View {...pan.panHandlers} accessible accessibilityRole="adjustable" accessibilityLabel={label} accessibilityValue={{ text: text ?? `${Math.round(share * 100)}%` }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]} onAccessibilityAction={(e) => { const n = Math.max(min, Math.min(max, v + (e.nativeEvent.actionName === 'increment' ? step : -step))); onChange?.(n); onDone?.(n); }}
      onLayout={(e) => { box.current.width = Math.max(1, e.nativeEvent.layout.width - 16); }} style={[u.slider, disabled && u.off]}>
      <View style={[u.bar, { backgroundColor: track }]} /><View style={[u.bar, { width: `${share * 100}%`, backgroundColor: color, right: undefined }]} />
      <View pointerEvents="none" style={u.rail}><View style={[u.thumb, { left: `${share * 100}%`, backgroundColor: color }]} /></View>
    </View>
  );
}

/** Left and right. Drag to turn, tap to go back to the middle. */
export function PanKnob({ label, value, onChange, onDone, color }: { label: string; value: number; onChange: (v: number) => void; onDone: (v: number) => void; color: string }) {
  const [live, setLive] = useState<number | null>(null), act = useRef({ value, onChange, onDone, from: 0 }); act.current = { ...act.current, value, onChange, onDone };
  const pan = useMemo(() => {
    const at = (dx: number) => { const v = Math.max(-1, Math.min(1, act.current.from + dx / 90)); return Math.abs(v) < 0.06 ? 0 : Math.round(v * 100) / 100; };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true, onStartShouldSetPanResponderCapture: () => true, onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => { act.current.from = act.current.value; },
      onPanResponderMove: (_, g) => { const v = at(g.dx - g.dy); setLive(v); act.current.onChange(v); },
      onPanResponderRelease: (_, g) => { const v = Math.abs(g.dx) + Math.abs(g.dy) < 4 ? 0 : at(g.dx - g.dy); setLive(null); act.current.onChange(v); act.current.onDone(v); },
    });
  }, []);
  const v = live ?? value, a = (v * 130 * Math.PI) / 180, words = v === 0 ? 'Middle' : `${Math.round(Math.abs(v) * 100)}% ${v < 0 ? 'left' : 'right'}`;
  return (
    <View {...pan.panHandlers} accessible accessibilityRole="adjustable" accessibilityLabel={label} accessibilityValue={{ text: words }} accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => { const n = Math.max(-1, Math.min(1, v + (e.nativeEvent.actionName === 'increment' ? 0.1 : -0.1))); onChange(n); onDone(n); }} style={u.panKnob} hitSlop={8}>
      <Svg width={28} height={28} viewBox="0 0 28 28" pointerEvents="none"><Circle cx={14} cy={14} r={11} stroke={color} strokeOpacity={0.4} strokeWidth={2} fill="none" /><Path d={`M14 14L${(14 + 9 * Math.sin(a)).toFixed(1)} ${(14 - 9 * Math.cos(a)).toFixed(1)}`} stroke={color} strokeWidth={2.6} strokeLinecap="round" /></Svg>
    </View>
  );
}

// ---- Things that lie over the screen ----

export interface MenuItem { label: string; icon?: IconName; onPress: () => unknown; danger?: boolean; note?: string; on?: boolean; disabled?: boolean }
export function Menu({ title, items, onClose }: { title?: string; items: MenuItem[] | null; onClose: () => void }) {
  return (
    <Modal visible={!!items} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={u.shade} onPress={onClose} accessibilityLabel="Close menu"><View style={u.sheet} onStartShouldSetResponder={() => true}>
        {title ? <Txt style={u.sheetTitle} lines={2}>{title}</Txt> : null}
        {(items ?? []).map((m) => (
          <Tap key={m.label} label={m.label} on={m.on} disabled={m.disabled} onPress={() => { onClose(); m.onPress(); }} style={u.menuItem}>
            {m.icon && <Icon name={m.icon} color={m.danger ? '#FF5A5A' : C.white} />}<View style={u.grow}><Txt style={[u.rowTitle, m.danger && { color: '#FF5A5A' }]}>{m.label}</Txt>{m.note ? <Txt style={u.note}>{m.note}</Txt> : null}</View>{m.on && <Icon name="check" color={C.brand} />}
          </Tap>
        ))}
      </View></Pressable>
    </Modal>
  );
}
export function AskName({ title, value, action, numeric, onDone, onClose }: { title: string; value: string | null; action: string; numeric?: boolean; onDone: (v: string) => void; onClose: () => void }) {
  const [text, setText] = useState('');
  useEffect(() => { if (value !== null) setText(value); }, [value]);
  const done = () => { const v = text.trim(); if (v) { onClose(); onDone(v); } };
  return (
    <Modal visible={value !== null} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={[u.shade, { justifyContent: 'center' }]} onPress={onClose} accessibilityLabel="Close"><View style={[u.sheet, { borderRadius: 26, margin: 24, padding: 20, gap: 14 }]} onStartShouldSetResponder={() => true}>
        <Txt style={u.sheetTitle2}>{title}</Txt>
        <TextInput value={text} onChangeText={setText} autoFocus selectTextOnFocus maxLength={80} keyboardType={numeric ? 'decimal-pad' : 'default'} onSubmitEditing={done} returnKeyType="done" style={u.input} selectionColor={C.brand} accessibilityLabel={title} />
        <View style={u.pair}><Button label="Cancel" onPress={onClose} style={u.grow} /><Button label={action} kind="main" onPress={done} style={u.grow} /></View>
      </View></Pressable>
    </Modal>
  );
}

export const u = StyleSheet.create({
  text: { color: C.white, fontSize: 15 }, heading: { color: C.white, fontSize: 19, fontWeight: '700', marginBottom: 10 }, grow: { flex: 1 }, pair: { flexDirection: 'row', gap: 10 },
  card: { backgroundColor: C.card, borderColor: C.cardLine, borderWidth: 1, borderRadius: 24 }, line: { height: 1, marginLeft: 18, backgroundColor: C.line },
  round: { alignItems: 'center', justifyContent: 'center', backgroundColor: C.glass, borderWidth: 1, borderColor: C.glassLine }, bare: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' }, stand: { transform: [{ rotate: '90deg' }] },
  pressed: { opacity: 0.6 }, off: { opacity: 0.35 }, white: { backgroundColor: C.white, borderColor: C.white }, main: { backgroundColor: C.brand }, glass: { backgroundColor: C.glass, borderWidth: 1, borderColor: C.glassLine },
  button: { minHeight: 48, borderRadius: 24, paddingHorizontal: 18, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center' }, buttonText: { fontSize: 15, fontWeight: '700' },
  toggle: { width: 48, height: 28, borderRadius: 14, backgroundColor: '#383B38' }, knob: { position: 'absolute', top: 3, width: 22, height: 22, borderRadius: 11, backgroundColor: C.white },
  row: { minHeight: 56, paddingHorizontal: 18, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 10 }, rowTitle: { fontSize: 15, fontWeight: '600' }, note: { color: C.soft, fontSize: 13, marginTop: 2 },
  radio: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: C.faint, alignItems: 'center', justifyContent: 'center' }, radioDot: { width: 12, height: 12, borderRadius: 6, backgroundColor: C.brand },
  slider: { height: 32, justifyContent: 'center', flexGrow: 1 }, bar: { position: 'absolute', left: 0, right: 0, height: 5, borderRadius: 3 }, rail: { marginHorizontal: 8, height: 16 }, thumb: { position: 'absolute', width: 16, height: 16, borderRadius: 8, marginLeft: -8 },
  panKnob: { width: 28, height: 28 },
  shade: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' }, sheet: { backgroundColor: '#161816', borderTopLeftRadius: 28, borderTopRightRadius: 28, borderWidth: 1, borderColor: C.glassLine, paddingTop: 18, paddingBottom: 34 },
  sheetTitle: { fontSize: 18, fontWeight: '700', paddingHorizontal: 22, marginBottom: 8 }, sheetTitle2: { fontSize: 19, fontWeight: '700' }, menuItem: { minHeight: 52, paddingHorizontal: 22, paddingVertical: 6, flexDirection: 'row', alignItems: 'center', gap: 14 },
  input: { color: C.white, fontSize: 17, borderRadius: 14, backgroundColor: C.black, borderWidth: 1, borderColor: C.glassLine, paddingHorizontal: 14, height: 50 },
});
