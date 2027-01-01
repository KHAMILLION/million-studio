// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { PanResponder, Pressable, ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Line, Path, Rect } from 'react-native-svg';

import { engine } from '../engine';
import type { HelpId } from '../help';
import { studio, useStudio } from '../studio';
import { HelpMark } from './HelpMark';
import { Icon, type IconName } from './icons';
import { Num } from './Num';
import { Bare, Button, Slider, Tap, Txt, u } from './parts';
import { useScreen } from './screen';
import { C, tint } from './theme';

// What the pages of the large tools have in common: the top, rows with a
// slider, rows of choices, the buttons below, and a sound with marks on it.

export function ToolTop({ title, help, foot, children }: { title: string; help: HelpId; /** Beside the name when the phone lies on its side. */ foot?: ReactNode; children?: ReactNode }) {
  const { wide, width } = useScreen();
  return <View style={t.top}><Bare icon="back" label="Back" onPress={studio().back} /><Txt lines={1} style={[u.grow, { fontSize: width < 345 ? 17 : 19, fontWeight: '700' }]}>{title}</Txt>{wide && foot}<HelpMark id={help} />{children}</View>;
}
/** Listen on the left, the deed on the right. On its side the phone has them in the top. */
export function Foot({ heard, listen, listenName = 'Listen', go, goIcon = 'check', onGo, disabled, still, more }: { heard: boolean; listen: () => void; listenName?: string; go: string; goIcon?: IconName; onGo: () => void; disabled?: boolean; /** Nothing to do yet. */ still?: boolean; more?: ReactNode }) {
  const { wide, width } = useScreen(), slim = width < 345 || (!wide && go.length > (more ? 10 : 15)), low = { minHeight: 36, height: 36, borderRadius: 18, paddingHorizontal: 14 };
  return <View style={wide ? { flexDirection: 'row', gap: 8, marginRight: 8 } : t.foot}><Button icon={slim ? undefined : heard ? 'stop' : 'phones'} label={heard ? 'Stop' : listenName} disabled={disabled} style={wide ? low : u.grow} onPress={listen} /><Button kind="main" icon={slim ? undefined : goIcon} label={go} disabled={disabled || still} style={wide ? low : { flex: 1.4 }} onPress={onGo} />{more}</View>;
}
export const Head = ({ name, children }: { name: string; children?: ReactNode }) => <View style={t.headRow}><Txt lines={1} style={[t.head, u.grow]}>{name}</Txt>{children}</View>;
export const Small = ({ icon, label, name, onPress, disabled, on }: { icon?: IconName; /** What is read on it. */ name: string; label?: string; onPress: () => void; disabled?: boolean; on?: boolean }) => <Tap label={label ?? name} on={on} disabled={disabled} onPress={() => { engine.feel(); onPress(); }} style={[t.small, on && { backgroundColor: C.white }]}>{icon && <Icon name={icon} size={14} color={on ? C.black : C.white} />}<Txt lines={1} style={{ fontSize: 12.5, fontWeight: '600', color: on ? C.black : C.white }}>{name}</Txt></Tap>;
/** One of a few. They share the width, and break into a second row before a word is cut. */
export function Chips<T extends string | number>({ name, items, value, onPick, color = C.white, disabled, wrap }: { name: string; items: readonly { id: T; name: string; star?: boolean }[]; value: T | null; onPick: (x: T) => void; color?: string; disabled?: boolean; wrap?: boolean }) {
  const { width } = useScreen(), tight = !wrap && items.length > 4, size = tight ? (width < 345 ? 11.5 : 12.5) : 13;
  return <View style={{ flexDirection: 'row', flexWrap: wrap ? 'wrap' : 'nowrap', gap: tight ? 5 : 6 }}>{items.map((x) => { const on = x.id === value; return <Tap key={String(x.id)} label={`${name}: ${x.name}${x.star ? ', suggested' : ''}`} on={on} disabled={disabled} onPress={() => { engine.feel(); onPick(x.id); }} style={[t.chip, wrap ? { flexGrow: 1, paddingHorizontal: 12 } : { flexGrow: 1, flexBasis: 0, paddingHorizontal: tight ? 1 : 4 }, on && { backgroundColor: color }]}>{x.star && <Icon name="star" size={11} color={on ? C.black : C.brand} />}<Txt lines={1} style={{ fontSize: size, fontWeight: '600', color: on ? C.black : C.white }}>{x.name}</Txt></Tap>; })}</View>;
}
/** A name, a slider and its value, which can be typed. `live` is called while the finger moves. */
export function Row({ name, note, value, show, text, read, rest, color = C.brand, onDone, onLive, disabled, wide = 84 }: { name: string; note?: string; value: number; show: (x: number) => string; text?: (x: number) => string; /** What was typed, as a place on the slider. */ read?: (n: number) => number; rest?: number; color?: string; onDone: (x: number) => void; onLive?: (x: number) => void; disabled?: boolean; wide?: number }) {
  const [live, setLive] = useState<number | null>(null), now = live ?? value;
  return <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 34 }}><View style={{ width: wide }}><Txt lines={1} style={{ fontSize: 13.5, fontWeight: '600' }}>{name}</Txt></View><View style={u.grow}><Slider calm disabled={disabled} label={note ? `${name}. ${note}` : name} color={color} value={value} rest={rest} onChange={(x) => { setLive(x); onLive?.(x); }} onDone={(x) => { setLive(null); onDone(Math.round(x * 1000) / 1000); }} /></View><Num plain disabled={disabled} name={name} note={note} show={show(now)} text={text ? text(now) : String(Math.round(now * 100))} onSet={(n) => onDone(Math.max(0, Math.min(1, read ? read(n) : n / 100)))} style={{ width: 54, fontSize: 13, textAlign: 'right', color: C.soft }} /></View>;
}
/** Things in rows of the same width, whatever the screen. */
export function Rows<T>(list: T[], each: number, gap: number, draw: (x: T, i: number) => ReactNode): ReactNode { return Array.from({ length: Math.ceil(list.length / each) }, (_, r) => <View key={r} style={{ flexDirection: 'row', gap }}>{Array.from({ length: each }, (_y, k) => (r * each + k < list.length ? draw(list[r * each + k], r * each + k) : <View key={k} style={u.grow} />))}</View>); }
export const pc = (x: number): string => `${Math.round(x * 100)}%`;
/** Both ways from the middle: -most to most. */
export const both = (most: number, by = 1) => ({ place: (n: number) => (n / most + 1) / 2, value: (x: number) => Math.round(((x * 2 - 1) * most) / by) * by, read: (n: number) => (n / most + 1) / 2 });
export const Empty = ({ icon, text, children }: { icon: IconName; text: string; children?: ReactNode }) => <View style={t.empty}><Icon name={icon} size={34} color={C.faint} /><Txt style={{ color: C.soft, textAlign: 'center', lineHeight: 22 }}>{text}</Txt>{children}</View>;

/** Where the sound that is being tried is right now, in frames, or -1. */
export function useHeard(id: string): number {
  const v = useStudio(), on = v.heard === id, [at, setAt] = useState(-1);
  useEffect(() => { if (!on) { setAt(-1); return; } const k = setInterval(() => setAt(engine.status().position), 50); return () => clearInterval(k); }, [on]);
  return on ? at : -1;
}
export interface WaveMark { at: number; label: string; on?: boolean; /** Was pulled away from its place. */ moved?: boolean; still?: boolean }
/** A sound with marks on it. A tap says where, a held finger too, and a mark is pulled at its knob. */
export function Wave({ shape, length, color, marks, lines = [], part, height = 120, at = -1, name, onTap, onHold, onPull, onMark }: { shape: number[]; length: number; color: string; marks: WaveMark[]; /** Lines of the song behind it: where, and how strong. */ lines?: { at: number; strong: boolean }[]; /** This piece is lit. */ part?: { from: number; to: number } | null; height?: number; /** Plays here. */ at?: number; name: string; onTap?: (frame: number) => void; onHold?: (frame: number) => void; onPull?: (i: number, frame: number, done: boolean) => void; onMark?: (i: number) => void }) {
  const { width: screen, wide } = useScreen(), [zoom, setZoom] = useState(1), [room, setRoom] = useState(Math.max(200, screen - 28)), w = Math.round(room * zoom), list = useRef<React.ComponentRef<typeof ScrollView>>(null), x0 = useRef(0), x = (f: number) => (f / length) * w, high = wide ? Math.min(height, 84) : height;
  const path = useMemo(() => { const n = Math.min(Math.floor(w / 1.6), 2400), up: string[] = [], down: string[] = []; if (!shape.length || n < 2) return ''; for (let i = 0; i <= n; i++) { const a = Math.floor((i / (n + 1)) * shape.length), b = Math.max(a + 1, Math.floor(((i + 1) / (n + 1)) * shape.length)); let top = 0; for (let k = a; k < b && k < shape.length; k++) top = Math.max(top, shape[k]); const h = Math.max(0.6, Math.sqrt(top) * (high / 2 - 5)), at = ((i / n) * w).toFixed(1); up.push(`${at} ${(high / 2 - h).toFixed(1)}`); down.unshift(`${at} ${(high / 2 + h).toFixed(1)}`); } return `M${up.join('L')}L${down.join('L')}Z`; }, [shape, w, high]);
  const go = (z: number) => { engine.feel(); const middle = (x0.current + room / 2) / w; setZoom(z); setTimeout(() => list.current?.scrollTo({ x: Math.max(0, middle * room * z - room / 2), animated: false }), 0); };
  return (
    <View onLayout={(e) => setRoom(Math.round(e.nativeEvent.layout.width))} style={{ gap: 2 }}>
      <ScrollView ref={list} horizontal scrollEnabled={zoom > 1} bounces={false} showsHorizontalScrollIndicator={false} scrollEventThrottle={32} onScroll={(e) => { x0.current = e.nativeEvent.contentOffset.x; }} style={{ borderRadius: 14, backgroundColor: '#0B0D0B' }} contentContainerStyle={{ width: w }}>
        <View style={{ width: w, height: high + (onPull ? 30 : 0) }}>
          <Pressable accessibilityRole="button" accessibilityLabel={name} delayLongPress={350} onPress={(e) => onTap?.(Math.max(0, Math.min(length, (e.nativeEvent.locationX / w) * length)))} onLongPress={onHold ? (e) => { engine.feel('press'); onHold(Math.max(0, Math.min(length, (e.nativeEvent.locationX / w) * length))); } : undefined} style={{ width: w, height: high }}>
            <View pointerEvents="none"><Svg width={w} height={high}>
              {part && <Rect x={x(part.from)} y={0} width={Math.max(1, x(part.to) - x(part.from))} height={high} fill={tint(color, 0.3)} />}
              {lines.map((l, i) => <Line key={i} x1={x(l.at)} x2={x(l.at)} y1={0} y2={high} stroke="#FFFFFF" strokeOpacity={l.strong ? 0.3 : 0.12} strokeWidth={1} />)}
              <Path d={path} fill={color} />
              {marks.map((m, i) => <Line key={i} x1={x(m.at)} x2={x(m.at)} y1={0} y2={high} stroke={m.on ? '#FFFFFF' : m.moved ? C.brand : '#FFFFFF'} strokeOpacity={m.on || m.moved ? 1 : 0.6} strokeWidth={m.on || m.moved ? 2 : 1.2} />)}
              {at >= 0 && <Line x1={x(at)} x2={x(at)} y1={0} y2={high} stroke={C.brand} strokeWidth={2} />}
            </Svg></View>
          </Pressable>
          {onPull && marks.map((m, i) => (m.still ? null : <Knob key={i} at={x(m.at)} y={high} label={m.label} on={!!m.on} moved={!!m.moved} perPoint={length / w} start={m.at} onPull={(f, done) => onPull(i, f, done)} onTap={() => onMark?.(i)} />))}
        </View>
      </ScrollView>
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', height: 30, alignItems: 'center' }}><Bare icon="minus" size={16} label="Show more of it" disabled={zoom <= 1} onPress={() => go(Math.max(1, zoom / 2))} /><Txt style={{ width: 34, textAlign: 'center', fontSize: 12, fontWeight: '700', color: C.soft }}>{zoom}x</Txt><Bare icon="plus" size={16} label="Look closer" disabled={zoom >= 8} onPress={() => go(Math.min(8, zoom * 2))} /></View>
    </View>
  );
}
function Knob({ at, y, label, on, moved, perPoint, start, onPull, onTap }: { at: number; y: number; label: string; on: boolean; moved: boolean; perPoint: number; start: number; onPull: (frame: number, done: boolean) => void; onTap: () => void }) {
  const now = useRef({ perPoint, start, onPull, onTap }), from = useRef(0), went = useRef(false);
  if (!went.current) from.current = start;
  now.current = { perPoint, start, onPull, onTap };
  const pan = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => true, onMoveShouldSetPanResponder: () => true, onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: () => { went.current = false; },
    onPanResponderMove: (_e, g) => { if (!went.current && Math.abs(g.dx) < 3) return; if (!went.current) { went.current = true; engine.feel('press'); } now.current.onPull(from.current + g.dx * now.current.perPoint, false); },
    onPanResponderRelease: (_e, g) => { if (went.current) now.current.onPull(from.current + g.dx * now.current.perPoint, true); else { engine.feel(); now.current.onTap(); } went.current = false; },
    onPanResponderTerminate: (_e, g) => { if (went.current) now.current.onPull(from.current + g.dx * now.current.perPoint, true); went.current = false; },
  })).current;
  return <View {...pan.panHandlers} accessible accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: on }} onAccessibilityTap={onTap} style={{ position: 'absolute', left: at - 14, top: y - 4, width: 28, height: 34, alignItems: 'center', justifyContent: 'center' }}><View style={{ width: on ? 15 : 11, height: on ? 15 : 11, borderRadius: 8, backgroundColor: on ? C.white : moved ? C.brand : '#9AA29A' }} /></View>;
}
export const side: StyleProp<ViewStyle> = { marginHorizontal: 14 };
export const t = StyleSheet.create({
  top: { height: 48, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center' }, foot: { flexDirection: 'row', gap: 10, paddingHorizontal: 14, paddingVertical: 8 }, headRow: { flexDirection: 'row', alignItems: 'center', minHeight: 28, gap: 6 }, head: { fontSize: 13, fontWeight: '700', color: C.soft },
  small: { height: 28, borderRadius: 14, paddingHorizontal: 10, flexDirection: 'row', gap: 5, alignItems: 'center', backgroundColor: C.chip }, chip: { height: 36, borderRadius: 18, paddingHorizontal: 4, flexDirection: 'row', gap: 4, alignItems: 'center', justifyContent: 'center', backgroundColor: C.chip },
  card: { borderRadius: 18, backgroundColor: C.card, padding: 14, gap: 8 }, empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, paddingBottom: 60, paddingHorizontal: 40 }, aside: { width: 50, height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center', backgroundColor: C.glass },
});
