// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useMemo, useRef, useState } from 'react';
import { Animated, PanResponder, ScrollView, StyleSheet, View } from 'react-native';

import { moveMany, openOrder, ordersOf, removeMany, removeOrder, renameOrder, repeatMany, splitStretch, STRUCTURE_GROUPS, STRUCTURES, stretches, structure, type Stretch } from '../arrange';
import { framesPerBar } from '../edit';
import { engine } from '../engine';
import { kindOfPart, renamePart } from '../sections';
import { studio, useStudio } from '../studio';
import { placeName } from '../trail';
import { HelpMark } from '../ui/HelpMark';
import { Icon } from '../ui/icons';
import { KeptScroll } from '../ui/keep';
import { AskName, Bare, Button, Dots, Menu, MenuButton, Tap, Txt, u } from '../ui/parts';
import { Ready } from '../ui/Ready';
import { useScreen } from '../ui/screen';
import { C, shade } from '../ui/theme';
import { clockText } from '../ui/time';
import { AskBars, Length } from './Bars';
import { PartsMenu } from './SongParts';

// The Arranger: the song as a list of its parts. Hold one and slide it to
// another place, and everything in it goes along on all tracks.

const HIGH = 60, STEP = HIGH + 8;
export function ArrangerPage() {
  const v = useStudio(), st = studio(), p = v.project, list = useMemo(() => stretches(p), [p]), bar = framesPerBar(p), [held, setHeld] = useState(-1), [to, setTo] = useState(-1), [menu, setMenu] = useState(-1), [adding, setAdding] = useState(false), y = useRef(new Animated.Value(0)).current;
  const [picked, setPicked] = useState<string[] | null>(null), [size, setSize] = useState(-1), [bars, setBars] = useState<number | null>(null), [naming, setNaming] = useState<{ id: string; text: string; order?: boolean } | null>(null), [orderMenu, setOrderMenu] = useState('');
  const chosenAt = picked ? list.flatMap((x, i) => (picked.includes(x.key) ? [i] : [])) : [], act = useRef({ n: 0, list, picked, chosenAt }); act.current = { n: list.length, list, picked, chosenAt };
  const hands = useMemo(() => {
    let timer: ReturnType<typeof setTimeout> | null = null, from = -1, target = -1, lifted = false;
    const cancel = () => { if (timer) clearTimeout(timer); timer = null; }, end = () => { cancel(); lifted = false; setHeld(-1); setTo(-1); y.setValue(0); };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true, onPanResponderTerminationRequest: () => !lifted, onShouldBlockNativeResponder: () => false,
      onPanResponderGrant: (e) => { from = Math.floor(e.nativeEvent.locationY / STEP); target = from; lifted = false; if (studio().view.mode !== 'recording') timer = setTimeout(() => { const a = act.current; if (from >= 0 && from < a.n) { lifted = true; engine.feel('lift'); setHeld(from); setTo(from); if (a.picked && !a.chosenAt.includes(from)) setPicked([...a.picked, a.list[from].key]); } }, 280); },
      onPanResponderMove: (_, g) => { if (!lifted) { if (Math.hypot(g.dx, g.dy) > 9) cancel(); return; } y.setValue(g.dy); const next = Math.max(0, Math.min(act.current.n - 1, from + Math.round(g.dy / STEP))); if (next !== target) { target = next; engine.feel(); setTo(next); } },
      onPanResponderRelease: (_, g) => {
        const a = act.current, go = lifted && target !== from, tap = !lifted && Math.hypot(g.dx, g.dy) < 10; end();
        if (go) {
          // Several go as one block, to where the finger let go among the others.
          if (a.chosenAt.length > 1 && a.chosenAt.includes(from)) { const others = a.list.map((_x, i) => i).filter((i) => !a.chosenAt.includes(i)), down = target > from, place = others.filter((i) => (down ? i <= target : i < target)).length; studio().arrange(moveMany(studio().view.project, a.chosenAt, place), 'Moved parts of the song'); }
          else studio().moveStretch(from, target);
        } else if (tap && a.list[from]) { engine.feel(); const x = a.list[from]; if (a.picked) setPicked(a.picked.includes(x.key) ? a.picked.filter((k) => k !== x.key) : [...a.picked, x.key]); else studio().seek(x.from); }
      },
      onPanResponderTerminate: end,
    }).panHandlers;
  }, [y]);
  const chosen = list[menu], long = Math.max(1, ...list.map((x) => x.to - x.from)), count = (x: Stretch) => Math.round(((x.to - x.from) / bar) * 10) / 10, barsOf = (x: Stretch) => `${count(x)} ${count(x) === 1 ? 'bar' : 'bars'}`, busy = v.mode === 'recording';
  const row = (x: Stretch, i: number) => {
    const look = x.part ? shade(kindOfPart(x.name)).bg : '#3A403A', shift = held < 0 || i === held ? 0 : i > held && i <= to ? -STEP : i < held && i >= to ? STEP : 0, name = x.name || 'No name', on = !!picked?.includes(x.key), many = i === held && chosenAt.length > 1;
    return <Animated.View key={x.key} pointerEvents="none" accessible accessibilityLabel={`${name}, ${barsOf(x)}`} accessibilityState={{ selected: on }} style={[s.row, { top: i * STEP + shift }, on && { backgroundColor: '#24301E' }, held >= 0 && on && i !== held && { opacity: 0.35 }, i === held && { zIndex: 3, elevation: 8, backgroundColor: '#2A302A', transform: [{ translateY: y }, { scale: 0.97 }] }]}>
      <View style={{ width: 7, alignSelf: 'stretch', backgroundColor: look }} />{picked && <View style={[s.check, on && { backgroundColor: C.brand }]}>{on && <Icon name="check" size={13} color={C.ink} />}</View>}<View style={{ width: 92 }}><Txt lines={1} style={{ fontWeight: '700', color: x.part ? C.white : C.soft }}>{many ? `${chosenAt.length} parts` : name}</Txt><Txt lines={1} style={{ fontSize: 12, color: C.soft }}>{barsOf(x)}</Txt></View>
      <View style={u.grow}><View style={{ height: 14, borderRadius: 5, backgroundColor: look, width: `${Math.max(6, ((x.to - x.from) / long) * 100)}%` }} /></View><Txt style={{ fontSize: 12, color: C.soft, fontVariant: ['tabular-nums'], marginRight: picked ? 14 : 44 }}>{clockText(x.from).replace(/\.\d$/, '')}</Txt>
    </Animated.View>;
  };
  const orders = ordersOf(p), open = openOrder(p), choose = (go: () => void) => () => { if (!chosenAt.length) { st.say('Tap the parts you want first'); return; } go(); };
  const { wide: flat } = useScreen(), foot = picked ? <View style={s.bar}><Txt style={[u.grow, { fontSize: 14, fontWeight: '600', color: C.soft }]}>{chosenAt.length ? `${chosenAt.length} chosen` : 'Tap the parts'}</Txt><Bare icon="copy" label="Copy them with the music" onPress={choose(() => st.copyMusic(chosenAt))} /><Bare icon="dup" label="Repeat them behind" onPress={choose(() => st.arrange(repeatMany(p, chosenAt), 'Repeated parts of the song'))} /><Bare icon="trash" label="Take them out" onPress={choose(() => { if (chosenAt.length >= list.length) { st.say('One part has to stay'); return; } st.arrange(removeMany(p, chosenAt), 'Took out parts of the song'); setPicked([]); })} /><Bare icon="check" label="Done" onPress={() => { engine.feel(); setPicked(null); }} /></View>
        : <View style={[s.foot, flat && s.footUp]}>{list.length > 1 && <Button icon="choose" label="Choose" style={flat ? s.low : u.grow} disabled={busy} onPress={() => { engine.feel(); setPicked([]); }} />}<Button kind={p.parts?.length ? 'glass' : 'main'} icon="plus" label="New part" style={flat ? s.low : u.grow} disabled={busy} onPress={() => setAdding(true)} /></View>;
  return (
    <View style={u.grow}>
      <View style={s.top}><Bare icon="back" label="Back" onPress={st.back} /><Txt style={[u.grow, { fontSize: 19, fontWeight: '700' }]}>Arranger</Txt>{flat && !picked && foot}<HelpMark id="arranger" /><Ready kind="structures" title="Arranger" items={STRUCTURES} groups={STRUCTURE_GROUPS} what="Chose a structure" disabled={busy} put={(q, x) => structure(q, x)} /></View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 7, paddingHorizontal: 14, paddingBottom: 8, alignItems: 'center' }}>
        {orders.map((x) => { const on = x === open; return on ? <MenuButton key={x.id} on label={`${x.name}, open. Options`} onPress={() => setOrderMenu(x.id)} style={[s.order, { backgroundColor: C.white }]}><Txt lines={1} style={{ fontSize: 13, fontWeight: '700', color: C.black }}>{x.name}</Txt><Icon name="chev" size={11} color={C.black} /></MenuButton> : <Tap key={x.id} label={`Open ${x.name}`} disabled={busy} onPress={() => { setPicked(null); st.openOrder(x.id); }} style={s.order}><Txt lines={1} style={{ fontSize: 13, fontWeight: '600' }}>{x.name}</Txt></Tap>; })}
        <Tap label="Try another order" disabled={busy || !list.length} onPress={() => { setPicked(null); st.newOrder(); }} style={s.order}><Icon name="plus" size={14} />{!orders.length && <Txt style={{ fontSize: 13, fontWeight: '600' }}>Try another order</Txt>}</Tap>
      </ScrollView>
      <KeptScroll id={placeName(v)} style={u.grow} scrollEnabled={held < 0} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 14, paddingTop: 2, paddingBottom: 20 }}>
        {p.parts?.length ? <View style={{ height: list.length * STEP }}><View {...hands} collapsable={false} style={StyleSheet.absoluteFill}>{list.map(row)}</View>
          {held < 0 && !picked && list.map((x, i) => <View key={x.key} style={{ position: 'absolute', right: 2, top: i * STEP, height: HIGH, justifyContent: 'center' }}><Dots label={`Options for ${x.name || 'the part without a name'}`} size={17} color={C.soft} onPress={() => setMenu(i)} /></View>)}</View>
          : <View style={s.empty}><Icon name="blocks" size={34} color={C.faint} /><Txt style={{ color: C.soft }}>No song parts yet</Txt></View>}
      </KeptScroll>
      {(!flat || !!picked) && foot}
      <PartsMenu open={adding} fresh behind onClose={() => setAdding(false)} />
      <Menu pop title={chosen?.name} onClose={() => setMenu(-1)} items={chosen ? [
        { label: 'Copy with the music', icon: 'copy', onPress: () => st.copyMusic([menu]) },
        ...(st.musicCopied ? [{ label: 'Paste behind it', note: st.musicCopied.name, icon: 'put' as const, disabled: busy, onPress: () => st.pasteMusic({ behind: menu }) }] : []),
        { label: 'Repeat it right behind', icon: 'dup', disabled: busy, onPress: () => st.repeatStretch(menu) },
        { label: 'Shorter or longer', icon: 'stretch', value: barsOf(chosen), disabled: busy, onPress: () => setSize(menu) },
        ...(chosen.part && count(chosen) >= 2 ? [{ label: 'Cut in two', icon: 'split' as const, disabled: busy, onPress: () => { const at = st.clock.position, inside = at > chosen.from + bar / 2 && at < chosen.to - bar / 2, q = splitStretch(p, menu, inside ? Math.round(at / bar) * bar : chosen.from + Math.round(count(chosen) / 2) * bar); if (q) st.parts(q, 'Cut a part in two'); } }] : []),
        { label: 'Empty bars behind it', icon: 'plus', disabled: busy, onPress: () => setBars(chosen.to) }, ...(menu === 0 ? [{ label: 'Empty bars before it', icon: 'plus' as const, disabled: busy, onPress: () => setBars(chosen.from) }] : []),
        ...(chosen.part ? [{ label: 'Rename', icon: 'pen' as const, line: true, onPress: () => setNaming({ id: chosen.part!.id, text: chosen.name }) }] : []),
        ...(menu > 0 ? [{ label: 'One place up', icon: 'up' as const, disabled: busy, onPress: () => st.moveStretch(menu, menu - 1) }] : []), ...(menu < list.length - 1 ? [{ label: 'One place down', icon: 'chev' as const, disabled: busy, onPress: () => st.moveStretch(menu, menu + 1) }] : []),
        { label: 'Loop it', icon: 'loop', onPress: () => st.loop({ on: true, start: chosen.from, end: chosen.to }) },
        { label: 'Take it out of the song', icon: 'trash', danger: true, line: true, disabled: busy || list.length < 2, onPress: () => st.removeStretch(menu) },
      ] : null} />
      <Menu pop title={open?.name} onClose={() => setOrderMenu('')} items={orderMenu && open ? [{ label: 'Rename', icon: 'pen', onPress: () => setNaming({ id: open.id, text: open.name, order: true }) }, { label: 'Delete this order', icon: 'trash', danger: true, line: true, onPress: () => st.arrange(removeOrder(p, open.id), 'Deleted an order') }] : null} />
      <AskName title={naming?.order ? 'Name of the order' : 'Name of the part'} action="Save" value={naming?.text ?? null} onClose={() => setNaming(null)} onDone={(x) => { if (naming) st.parts(naming.order ? renameOrder(st.view.project, naming.id, x) : renamePart(st.view.project, naming.id, x), 'Renamed it'); }} />
      <AskBars at={bars} onClose={() => setBars(null)} />
      {size >= 0 && list[size] && <Length key={list[size].key} at={size} onClose={() => setSize(-1)} />}
    </View>
  );
}

const s = StyleSheet.create({
  top: { height: 48, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center' }, row: { position: 'absolute', left: 0, right: 0, height: HIGH, borderRadius: 16, overflow: 'hidden', backgroundColor: C.card, flexDirection: 'row', alignItems: 'center', gap: 12 }, empty: { alignItems: 'center', gap: 12, paddingVertical: 70 },
  foot: { flexDirection: 'row', gap: 10, paddingHorizontal: 14, paddingVertical: 8 }, footUp: { paddingHorizontal: 0, paddingVertical: 0, marginRight: 8, gap: 8 }, low: { minHeight: 36, height: 36, borderRadius: 18, paddingHorizontal: 14 }, order: { height: 32, maxWidth: 160, borderRadius: 16, paddingHorizontal: 13, flexDirection: 'row', gap: 6, alignItems: 'center', backgroundColor: C.chip }, check: { width: 22, height: 22, borderRadius: 7, alignItems: 'center', justifyContent: 'center', backgroundColor: C.chip }, bar: { height: 50, borderRadius: 25, marginHorizontal: 14, marginVertical: 8, paddingLeft: 18, paddingRight: 4, flexDirection: 'row', alignItems: 'center', backgroundColor: C.glass },
});
