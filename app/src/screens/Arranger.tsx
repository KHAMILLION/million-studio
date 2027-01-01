// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useMemo, useRef, useState } from 'react';
import { Animated, PanResponder, StyleSheet, View } from 'react-native';

import { stretches } from '../arrange';
import { framesPerBar } from '../edit';
import { engine } from '../engine';
import { kindOfPart } from '../sections';
import { studio, useStudio } from '../studio';
import { placeName } from '../trail';
import { HelpMark } from '../ui/HelpMark';
import { Icon } from '../ui/icons';
import { KeptScroll } from '../ui/keep';
import { Bare, Button, Dots, Menu, Txt, u } from '../ui/parts';
import { C, shade } from '../ui/theme';
import { clockText } from '../ui/time';
import { PartsMenu } from './SongParts';

// The Arranger: the song as a list of its parts. Hold one and slide it to
// another place, and everything in it goes along on all tracks.

const HIGH = 60, STEP = HIGH + 8;
export function ArrangerPage() {
  const v = useStudio(), st = studio(), p = v.project, list = useMemo(() => stretches(p), [p]), bar = framesPerBar(p), [held, setHeld] = useState(-1), [to, setTo] = useState(-1), [menu, setMenu] = useState(-1), [adding, setAdding] = useState(false), y = useRef(new Animated.Value(0)).current;
  const n = useRef(list.length); n.current = list.length;
  const hands = useMemo(() => {
    let timer: ReturnType<typeof setTimeout> | null = null, from = -1, target = -1, lifted = false;
    const cancel = () => { if (timer) clearTimeout(timer); timer = null; }, end = () => { cancel(); lifted = false; setHeld(-1); setTo(-1); y.setValue(0); };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true, onPanResponderTerminationRequest: () => !lifted, onShouldBlockNativeResponder: () => false,
      onPanResponderGrant: (e) => { from = Math.floor(e.nativeEvent.locationY / STEP); target = from; lifted = false; if (studio().view.mode !== 'recording') timer = setTimeout(() => { if (from >= 0 && from < n.current) { lifted = true; engine.feel('lift'); setHeld(from); setTo(from); } }, 280); },
      onPanResponderMove: (_, g) => { if (!lifted) { if (Math.hypot(g.dx, g.dy) > 9) cancel(); return; } y.setValue(g.dy); const next = Math.max(0, Math.min(n.current - 1, from + Math.round(g.dy / STEP))); if (next !== target) { target = next; engine.feel(); setTo(next); } },
      onPanResponderRelease: (_, g) => { const go = lifted && target !== from, tap = !lifted && Math.hypot(g.dx, g.dy) < 10; end(); if (go) studio().moveStretch(from, target); else if (tap) { const x = stretches(studio().view.project)[from]; if (x) { engine.feel(); studio().seek(x.from); } } },
      onPanResponderTerminate: end,
    }).panHandlers;
  }, [y]);
  const chosen = list[menu], long = Math.max(1, ...list.map((x) => x.to - x.from)), bars = (x: (typeof list)[number]) => { const k = Math.round(((x.to - x.from) / bar) * 10) / 10; return `${k} ${k === 1 ? 'bar' : 'bars'}`; };
  const row = (x: (typeof list)[number], i: number) => {
    const look = x.part ? shade(kindOfPart(x.name)).bg : '#3A403A', shift = held < 0 || i === held ? 0 : i > held && i <= to ? -STEP : i < held && i >= to ? STEP : 0, name = x.name || 'No name';
    return <Animated.View key={x.key} pointerEvents="none" accessible accessibilityLabel={`${name}, ${bars(x)}`} style={[s.row, { top: i * STEP + shift }, i === held && { zIndex: 3, elevation: 8, backgroundColor: '#2A302A', transform: [{ translateY: y }, { scale: 0.97 }] }]}>
      <View style={{ width: 7, alignSelf: 'stretch', backgroundColor: look }} /><View style={{ width: 92 }}><Txt lines={1} style={{ fontWeight: '700', color: x.part ? C.white : C.soft }}>{name}</Txt><Txt lines={1} style={{ fontSize: 12, color: C.soft }}>{bars(x)}</Txt></View>
      <View style={u.grow}><View style={{ height: 14, borderRadius: 5, backgroundColor: look, width: `${Math.max(6, ((x.to - x.from) / long) * 100)}%` }} /></View><Txt style={{ fontSize: 12, color: C.soft, fontVariant: ['tabular-nums'], marginRight: 44 }}>{clockText(x.from).replace(/\.\d$/, '')}</Txt>
    </Animated.View>;
  };
  return (
    <View style={u.grow}>
      <View style={s.top}><Bare icon="back" label="Back" onPress={st.back} /><Txt style={[u.grow, { fontSize: 19, fontWeight: '700' }]}>Arranger</Txt><HelpMark id="arranger" /></View>
      <KeptScroll id={placeName(v)} style={u.grow} scrollEnabled={held < 0} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 14, paddingTop: 6, paddingBottom: 20 }}>
        {p.parts?.length ? <View style={{ height: list.length * STEP }}><View {...hands} style={StyleSheet.absoluteFill}>{list.map(row)}</View>
          {held < 0 && list.map((x, i) => <View key={x.key} style={{ position: 'absolute', right: 2, top: i * STEP, height: HIGH, justifyContent: 'center' }}><Dots label={`Options for ${x.name || 'the part without a name'}`} size={17} color={C.soft} onPress={() => setMenu(i)} /></View>)}</View>
          : <View style={s.empty}><Icon name="blocks" size={34} color={C.faint} /><Txt style={{ color: C.soft }}>No song parts yet</Txt></View>}
      </KeptScroll>
      <View style={{ paddingHorizontal: 14, paddingVertical: 8 }}><Button kind={p.parts?.length ? 'glass' : 'main'} icon="plus" label="New part" disabled={v.mode === 'recording'} onPress={() => setAdding(true)} /></View>
      <PartsMenu open={adding} fresh behind onClose={() => setAdding(false)} />
      <Menu pop title={chosen?.name} onClose={() => setMenu(-1)} items={chosen ? [
        { label: 'Repeat it right behind', icon: 'dup', disabled: v.mode === 'recording', onPress: () => st.repeatStretch(menu) },
        ...(menu > 0 ? [{ label: 'One place up', icon: 'up' as const, onPress: () => st.moveStretch(menu, menu - 1) }] : []), ...(menu < list.length - 1 ? [{ label: 'One place down', icon: 'chev' as const, onPress: () => st.moveStretch(menu, menu + 1) }] : []),
        { label: 'Loop it', icon: 'loop', onPress: () => st.loop({ on: true, start: chosen.from, end: chosen.to }) },
        { label: 'Take it out of the song', icon: 'trash', danger: true, line: true, disabled: v.mode === 'recording' || list.length < 2, onPress: () => st.removeStretch(menu) },
      ] : null} />
    </View>
  );
}

const s = StyleSheet.create({
  top: { height: 48, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center' }, row: { position: 'absolute', left: 0, right: 0, height: HIGH, borderRadius: 16, overflow: 'hidden', backgroundColor: C.card, flexDirection: 'row', alignItems: 'center', gap: 12 }, empty: { alignItems: 'center', gap: 12, paddingVertical: 70 },
});
