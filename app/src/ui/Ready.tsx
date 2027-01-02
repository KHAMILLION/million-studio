// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { engine } from '../engine';
import type { Project } from '../format';
import type { Own } from '../ready';
import { studio, useStudio } from '../studio';
import { COMING, useComing } from './come';
import { Frost } from './frost';
import { Icon } from './icons';
import { useKept } from './keep';
import { Layer } from './layer';
import { AskName, Bare, Button, Dots, Menu, Tap, Txt, u } from './parts';
import { SearchField } from './SearchField';
import { Sideways } from './swipe';
import { C } from './theme';
import { useScreen } from './screen';

// The button with ready settings, the same in every tool. It opens a list over
// the lower half, so what is being changed stays in sight above it. A tap puts
// one on at once to be heard. The tick keeps it, the cross brings back what was
// there before.

export interface ReadyItem { id: string; name: string; note?: string; group: string; words?: string; own?: boolean }
interface Props<T extends ReadyItem> {
  /** Ours and the user's own are kept under this name. */
  kind: string; title: string; items: T[]; groups: readonly string[];
  /** What is on right now, if it is one of them. */
  now?: string;
  color?: string;
  /** The song with this one on it, made from the song as it was when the list was opened. Nothing when it does not fit here. */
  put?: (before: Project, x: T) => Project | string;
  /** What Undo calls it. */
  what?: string;
  after?: (x: T) => void;
  /** For a tool that keeps its settings itself: puts one on, and takes it back. */
  run?: (x: T) => void; drop?: () => void; begin?: () => void;
  /** What its play button plays, when that is not the song. */
  play?: { on: boolean; toggle: () => void };
  /** Something above the list, like the track it is for. */
  above?: ReactNode;
  /** One of the user's own, as an item of this list. */
  own?: (x: Own) => T;
  /** What can be kept as one's own right now. */
  mine?: () => unknown | null;
  face?: (x: T, on: boolean) => ReactNode;
  disabled?: boolean;
  /** Only the sign, where there is no room for the word. */
  small?: boolean;
}
export function Ready<T extends ReadyItem>(props: Props<T>) {
  const [open, setOpen] = useState(false), narrow = useScreen().width < 345, name = `Presets for ${props.title}`;
  return <>
    <Tap label={name} disabled={props.disabled} onPress={() => { engine.feel(); props.begin?.(); setOpen(true); }} style={props.small ? u.bare : [s.button, narrow && { paddingHorizontal: 10 }]}>{(props.small || !narrow) && <Icon name="list" size={props.small ? 20 : 16} />}{!props.small && <Txt style={{ fontSize: 13, fontWeight: '700' }}>Presets</Txt>}</Tap>
    {open && <ReadyList {...props} onClose={() => setOpen(false)} />}
  </>;
}
const seek = (text: string) => text.toLowerCase().split(/\s+/).filter(Boolean);
export function ReadyList<T extends ReadyItem>({ kind, title, items, groups, now, color = C.brand, put, what = 'Chose a preset', after, run, drop, play, above, own, mine, face, onClose }: Props<T> & { onClose: () => void }) {
  const v = useStudio(), st = studio(), { height, width, wide } = useScreen(), side = wide ? Math.max(0, (width - 620) / 2) : 0, { bottom } = useSafeAreaInsets(), come = useComing(COMING), [group, setGroup] = useKept(`ready/${kind}`, 'All'), [find, setFind] = useState<string | null>(null);
  const [on, setOn] = useState(now ?? ''), [tried, setTried] = useState(false), [naming, setNaming] = useState<{ id: string; text: string } | null>(null), [menu, setMenu] = useState<T | null>(null), over = useRef(false);
  const kept = own ? st.ownOf(kind).map(own) : [], all = [...kept, ...items], loved = v.settings.loved ?? [], star = (x: T) => `${kind}:${x.id}`;
  // Whatever way the list goes, what was chosen stays, as one step for Undo. Only the cross brings back the old.
  useEffect(() => { if (!put) return; st.beginTry(what); return () => { if (!over.current) st.endTry(true); }; }, []);
  const close = (keep: boolean) => { over.current = true; if (put) st.endTry(keep); else if (!keep && tried) drop?.(); onClose(); };
  const pick = (x: T) => { engine.feel('press'); if (put) { if (!st.tryOut((p) => put(p, x))) return; } else run?.(x); setOn(x.id); setTried(true); after?.(x); };
  const has = (x: T, words: string[]) => { const hay = `${x.name} ${x.note ?? ''} ${x.group} ${x.words ?? ''}`.toLowerCase(); return words.every((w) => hay.includes(w)); };
  const shown = find ? all.filter((x) => has(x, seek(find))) : group === 'star' ? all.filter((x) => loved.includes(star(x))) : group === 'Mine' ? kept : group === 'All' ? all : items.filter((x) => x.group === group);
  const tabs = ['All', 'star', ...(own ? ['Mine'] : []), ...groups.filter((g) => items.some((x) => x.group === g))], head = (x: T, i: number) => (group === 'All' || !!find) && (i === 0 || shown[i - 1].group !== x.group || !!shown[i - 1].own !== !!x.own);
  const playing = play ? play.on : v.mode === 'playing', busy = v.mode === 'recording';
  return (
    <Layer onBack={() => close(true)}>
      <Pressable style={StyleSheet.absoluteFill} onPress={() => close(true)} accessibilityLabel="Close presets" />
      <Animated.View style={[s.sheet, { left: side, right: side, height: Math.round(height * (wide ? 0.86 : find !== null ? 0.9 : 0.58)), paddingBottom: bottom, transform: [{ translateY: come.interpolate({ inputRange: [0, 1], outputRange: [height * 0.4, 0] }) }] }]}><Frost corner={26} soft={26} tint="rgba(24,28,24,0.84)" />
        <View style={s.top}>
          <Bare icon="x" label={tried ? 'Put it back' : 'Close'} onPress={() => close(false)} />
          <Txt lines={1} style={s.title}>{title}</Txt>
          <Bare icon={playing ? 'stop' : 'play'} label={playing ? 'Stop' : 'Play'} disabled={busy} onPress={play?.toggle ?? st.toggle} /><Bare icon="search" label="Search" onPress={() => setFind(find === null ? '' : null)} />
          <Tap label="Done" onPress={() => { engine.feel('press'); close(true); }} style={[s.done, { backgroundColor: color }]}><Icon name="check" size={20} color={C.ink} /></Tap>
        </View>
        {above}
        {find !== null ? <View style={{ paddingHorizontal: 14, paddingBottom: 8 }}><SearchField value={find} onChange={setFind} hint="Search presets" auto={!find} onClose={() => setFind(null)} /></View>
          : <Sideways><ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={s.tabs}>{tabs.map((x) => <Tap key={x} label={x === 'star' ? 'Favourites' : x} on={group === x} onPress={() => { engine.feel(); setGroup(x); }} style={[s.tab, group === x && { backgroundColor: C.white }]}>{x === 'star' ? <Icon name={group === x ? 'starred' : 'star'} size={16} color={group === x ? C.black : C.white} /> : <Txt style={{ fontSize: 13, fontWeight: '600', color: group === x ? C.black : C.white }}>{x}</Txt>}</Tap>)}</ScrollView></Sideways>}
        <ScrollView key={group} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 10, paddingBottom: 18 }}>
          {own && mine && !find && (group === 'All' || group === 'Mine') && <Tap label="Save as mine" onPress={() => { if (mine() === null) st.say('There is nothing to keep yet'); else setNaming({ id: '', text: '' }); }} style={s.row}><View style={s.plus}><Icon name="plus" size={16} /></View><Txt style={{ fontWeight: '600' }}>Save as mine</Txt></Tap>}
          {shown.map((x, i) => { const lit = x.id === on; return <View key={x.id}>{head(x, i) && <Txt style={s.head}>{x.own ? 'Mine' : x.group}</Txt>}
            <View style={[s.row, { paddingLeft: 0, gap: 0 }, lit && { backgroundColor: color }]}><Tap label={x.name} on={lit} disabled={busy} onPress={() => pick(x)} style={s.main}>
              {face?.(x, lit)}<View style={u.grow}><Txt lines={1} style={{ fontWeight: '600', color: lit ? C.ink : C.white }}>{x.name}</Txt>{x.note ? <Txt lines={1} style={{ fontSize: 12.5, marginTop: 1, color: lit ? 'rgba(4,16,2,0.72)' : C.soft }}>{x.note}</Txt> : null}</View></Tap>
              <Tap label={loved.includes(star(x)) ? `${x.name} is a favourite` : `Make ${x.name} a favourite`} on={loved.includes(star(x))} onPress={() => st.love(star(x))} style={s.star}><Icon name={loved.includes(star(x)) ? 'starred' : 'star'} size={17} color={lit ? C.ink : loved.includes(star(x)) ? color : C.soft} /></Tap>
              {x.own && <Dots label={`Options for ${x.name}`} color={lit ? C.ink : C.white} onPress={() => setMenu(x)} />}
            </View></View>; })}
          {!shown.length && <Txt style={s.none}>{find ? 'Nothing found' : group === 'star' ? 'No favourites yet' : 'Nothing saved yet'}</Txt>}
        </ScrollView>
      </Animated.View>
      <Menu pop title={menu?.name} onClose={() => setMenu(null)} items={menu ? [{ label: 'Rename', icon: 'pen', onPress: () => setNaming({ id: menu.id, text: menu.name }) }, { label: 'Delete', icon: 'trash', danger: true, line: true, onPress: () => st.deleteOwn(kind, menu.id) }] : null} />
      <AskName title={naming?.id ? 'Rename preset' : 'Name your preset'} action="Save" value={naming?.text ?? null} onClose={() => setNaming(null)} onDone={(text) => { if (naming?.id) st.renameOwn(kind, naming.id, text); else { const id = st.saveOwn(kind, text, mine!()); setGroup('Mine'); setOn(id); } }} />
    </Layer>
  );
}
/** The same button, big, for a screen that is empty without one. */
export const ReadyWide = <T extends ReadyItem>({ label, ...props }: Props<T> & { label: string }) => { const [open, setOpen] = useState(false); return <><Button label={label} icon="list" onPress={() => setOpen(true)} />{open && <ReadyList {...props} onClose={() => setOpen(false)} />}</>; };

const s = StyleSheet.create({
  button: { height: 34, borderRadius: 17, paddingHorizontal: 13, flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: C.chip },
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, borderTopLeftRadius: 24, borderTopRightRadius: 24, overflow: 'hidden', elevation: 24 }, top: { height: 52, paddingLeft: 6, paddingRight: 10, flexDirection: 'row', alignItems: 'center' }, title: { flex: 1, fontSize: 16, fontWeight: '700' },
  done: { width: 38, height: 38, borderRadius: 19, marginLeft: 6, alignItems: 'center', justifyContent: 'center' }, tabs: { paddingHorizontal: 12, gap: 6, paddingBottom: 8 }, tab: { height: 32, minWidth: 40, borderRadius: 16, paddingHorizontal: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: C.chip },
  head: { fontSize: 12, fontWeight: '700', color: C.soft, marginTop: 12, marginBottom: 4, marginLeft: 12 }, row: { minHeight: 48, borderRadius: 14, paddingLeft: 12, paddingVertical: 5, flexDirection: 'row', alignItems: 'center', gap: 12 }, plus: { width: 28, height: 28, borderRadius: 14, backgroundColor: C.chip, alignItems: 'center', justifyContent: 'center' }, star: { width: 40, height: 38, alignItems: 'center', justifyContent: 'center' },
  main: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 12, minHeight: 38 }, none: { color: C.faint, textAlign: 'center', marginTop: 34 },
});
