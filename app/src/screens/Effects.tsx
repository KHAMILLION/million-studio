// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import * as Sharing from 'expo-sharing';
import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, Image, PanResponder, ScrollView, StyleSheet, View, type ScrollViewInstance } from 'react-native';

import { blendOf, changeEffect, clearEffects, EQ_BANDS, wholeParams, fxOn, GROUPS, MOST_UNITS, moveEffect, noteName, paramsFor, placeOf, PRESETS, setBlend, settingOf, TABS, readyOf, unitOf, UNITS, USES, valueAt, type Knob, type Preset, type Unit, typed, typedIn } from '../effects';
import { engine } from '../engine';
import { INSTRUMENTS, newPart, readyIns } from '../parts';
import type { Effect, Track } from '../format';
import type { LaterId } from '../later';
import { backupFile, packSongs } from '../storage';
import { studio, useStudio } from '../studio';
import { keep, placeName } from '../trail';
import { coverOf, FACE, TALL } from '../ui/art';
import { UnitHelp } from '../ui/HelpMark';
import { Icon, type IconName } from '../ui/icons';
import { anchorAt, AskName, Bare, Dots, Menu, MenuButton, Slider, Tap, Toggle, Txt, u, type MenuItem } from '../ui/parts';
import { KeptScroll, useKept } from '../ui/keep';
import { Ready } from '../ui/Ready';
import { SearchField } from '../ui/SearchField';
import { Pages, Pills, Sideways } from '../ui/swipe';
import { C, colorOfTrack } from '../ui/theme';
import { canListen, isSound } from '../routes';
import { KnobDots } from '../ui/KnobDots';
import { Num } from '../ui/Num';
import { useLinedParams } from '../ui/lined';
import { dbOf, NOTHING, useSeen } from '../ui/seen';
import { UnitPicture } from '../ui/Unit';
import { Beside, STANDING, useRoom } from './Mixer';
import { PanelTop } from './Panels';
import { useScreen } from '../ui/screen';

// Effects. In front: presets with a picture, and one blend. Behind the sliders
// button: the chain itself, where every unit looks and turns like a real one.

const pc = (n: number) => `${Math.round(n * 100)}%`;
export const Face = memo(function Face({ id, width }: { id: Unit['id'] | 'tune'; width: number }) { return <Image source={FACE[id]} fadeDuration={0} style={{ width, height: width * TALL }} resizeMode="contain" />; });
export const PresetCover = ({ name, size, radius }: { name: string; size: number; radius: number }) => <Image source={coverOf(name)} fadeDuration={0} style={{ width: size, height: size, borderRadius: radius }} />;
export const Star = ({ id, name, color = C.brand }: { id: string; name: string; color?: string }) => { const on = studio().loves(id); useStudio(); return <Tap label={on ? `${name} is a favourite` : `Make ${name} a favourite`} on={on} onPress={() => studio().love(id)} style={u.bare}><Icon name={on ? 'starred' : 'star'} size={20} color={on ? color : C.white} /></Tap>; };

/** How much of all effects together is heard. Two taps bring back all of it. */
const Blend = memo(function Blend({ track }: { track: Track }) {
  const [live, setLive] = useState<number | null>(null), st = studio(), v = useStudio(), now = live ?? blendOf(track), round = (x: number) => Math.round(x * 100) / 100;
  return <View style={s.blend}><Txt style={{ fontSize: 14, fontWeight: '600' }}>Blend</Txt><View style={u.grow}><Slider label="Blend" value={blendOf(track)} rest={1} text={pc(now)} color={colorOfTrack(track)} onChange={(x) => { setLive(round(x)); st.fx(setBlend(v.project, track.id, round(x)), '', true); }} onDone={(x) => { setLive(null); st.fx(setBlend(v.project, track.id, round(x)), 'Changed effects'); }} /></View><Num plain name="Blend" show={pc(now)} text={String(Math.round(blendOf(track) * 100))} note="In percent, from 0 to 100" onSet={(n) => st.fx(setBlend(v.project, track.id, Math.max(0, Math.min(1, n / 100))), 'Changed effects')} style={{ width: 44, textAlign: 'right' }} /></View>;
});

/** One preset in a small file. A friend taps it, and it stands in their own presets. */
const sharePreset = (x: Preset) => studio().run('', async () => {
  const file = backupFile(x.name, 'preset'), { auto: _a, ...rest } = x;
  // One of ours becomes one of theirs, so it also opens in an app that does not have it.
  await packSongs([], file.uri, [x.own ? rest : { ...rest, id: `${x.id}-shared`, own: true, tabs: [] }]);
  await Sharing.shareAsync(file.uri, { mimeType: 'application/octet-stream' });
});
/** What can be done with a preset, from its dots and by holding it. */
function usePresetMenu(saved?: () => void) {
  const st = studio(), v = useStudio(), [open, setOpen] = useState<Preset | 'chain' | null>(null), [name, setName] = useState<{ text: string; id: string } | null>(null), track = st.track();
  const items = (): MenuItem[] | null => {
    if (!open) return null;
    if (open === 'chain') return [
      { label: 'Save as my preset', icon: 'plus', onPress: () => setName({ text: st.presetById(track?.preset?.id)?.name ?? 'My chain', id: '' }) },
      { label: track && fxOn(track) ? 'Turn off' : 'Turn on', icon: 'gain', onPress: () => track && st.switchFx(track.id, !fxOn(track)) },
      { label: 'Modulators', icon: 'sine', more: true, line: true, onPress: () => st.set({ tab: 'advanced', page: 'modulators' }) },
      { label: 'Remove all effects', icon: 'trash', danger: true, line: true, onPress: () => { if (track) { st.fx(clearEffects(v.project, track.id), 'Removed the effects'); st.set({ rack: '', unit: '' }); } } },
    ];
    const loved = st.loves(open.id);
    return [{ label: loved ? 'Remove from favourites' : 'Add to favourites', icon: loved ? 'starred' : 'star', onPress: () => st.love(open.id) },
      { label: 'Share with a friend', icon: 'share', onPress: () => void sharePreset(open) },
      ...(open.own ? [{ label: 'Rename', icon: 'pen' as const, onPress: () => setName({ text: open.name, id: open.id }) }, { label: 'Delete', icon: 'trash' as const, danger: true, line: true, onPress: () => st.deleteChain(open.id) }] : [])];
  };
  return {
    show: (x: Preset | 'chain') => setOpen(x), save: () => setName({ text: st.presetById(track?.preset?.id)?.name ?? 'My chain', id: '' }),
    menu: <><Menu pop title={open && open !== 'chain' ? open.name : undefined} onClose={() => setOpen(null)} items={items()} /><AskName title={name?.id ? 'Rename preset' : 'Name your preset'} action="Save" value={name?.text ?? null} onClose={() => setName(null)} onDone={(x) => { if (name?.id) st.changeChain(name.id, { name: x }); else void st.saveChain(x).then(saved); }} /></>,
  };
}

const FRONT = ['star', 'My presets', ...TABS];
/** Finds presets by name, by what they are for and by the units in them. */
export const findPresets = (all: Preset[], text: string): Preset[] => { const words = text.toLowerCase().split(/\s+/).filter(Boolean); return !words.length ? all : all.filter((x) => { const hay = `${x.name} ${x.about} ${x.words ?? ''} ${x.tabs.join(' ')} ${x.effects.map((e) => { const n = unitOf(e.type); return n ? `${n.name} ${n.kind}` : ''; }).join(' ')}`.toLowerCase(); return words.every((w) => hay.includes(w)); }); };

export function EffectsPanel() {
  const v = useStudio(), st = studio(), track = st.track(), whole = useRoom(), { width: screen, wide: flat } = useScreen(), width = flat ? whole - 304 : whole, menu = usePresetMenu(), mine = st.chains(), loved = v.settings.loved ?? [], here = placeName(v), [find, setFind] = useKept<string | null>(`${here}find`, null);
  const chosen = track ? st.presetById(track.preset?.id) : undefined, [tab, setTab] = useKept(`${here}tab`, chosen?.own ? 'My presets' : chosen?.tabs[0] ?? 'Vocal'), strip = useRef<ScrollViewInstance>(null), places = useRef(new Map<string, number>());
  useEffect(() => { const x = places.current.get(tab); if (x !== undefined) strip.current?.scrollTo({ x: Math.max(0, x - 60), animated: true }); }, [tab]);
  if (!track) return <View style={u.grow}><PanelTop title="Effects" /><Txt style={s.none}>Add a track first.</Txt></View>;
  const on = fxOn(track), across = flat ? Math.max(2, Math.floor((width - 17) / 117)) : width < screen ? 2 : 3, size = Math.floor((width - 28 - 11 * (across - 1)) / across), all = [...mine, ...PRESETS];
  const list = find !== null ? findPresets(all, find) : tab === 'star' ? all.filter((x) => loved.includes(x.id)) : tab === 'My presets' ? mine : PRESETS.filter((x) => x.tabs.includes(tab));
  const tile = (x: Preset) => { const active = track.preset?.id === x.id && on; return (
    <Tap key={x.id} label={x.name} on={active} onPress={() => { engine.feel(); st.choosePreset(x); }} onLongPress={(px, py) => { anchorAt(px, py); menu.show(x); }} style={{ width: size }}>
      <PresetCover name={x.cover} size={size} radius={16} />{active && <View style={[s.ring, { width: size, height: size }]} />}{loved.includes(x.id) && <View style={s.loved}><Icon name="starred" size={13} color={colorOfTrack(track)} /></View>}
      <Txt style={[s.tileName, active && { color: C.white }]} lines={1}>{x.name}</Txt>
    </Tap>); };
  /** The way to a preset of one's own stands first in every group of ours. */
  const own = find === null && TABS.includes(tab) && <Tap key="own" label="Make your own preset" onPress={() => { engine.feel(); st.startOwn(); }} style={{ width: size }}><View style={[s.own, { width: size, height: size, backgroundColor: colorOfTrack(track) }]}><Icon name="plus" size={30} color={C.ink} /></View><Txt style={s.tileName} lines={2}>Make your own preset</Txt></Tap>;
  const has = track.effects.length > 0, name = !has ? 'No effects' : `${chosen?.name ?? 'My chain'}${track.preset?.edited ? ', edited' : ''}`;
  return (
    <View style={u.grow}>
      <PanelTop title={track.name} right={<Bare icon="search" label="Search presets" onPress={() => setFind(find === null ? '' : null)} />} />
      {find !== null ? <View style={{ paddingHorizontal: 14, paddingBottom: 10 }}><SearchField value={find} onChange={setFind} hint="Search presets" auto={!find} onClose={() => setFind(null)} /></View>
        : null}
      <Beside><View style={[u.grow, flat && { flexDirection: 'row' }]}><View style={u.grow}>
      {find === null && <Sideways><ScrollView ref={strip} horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={s.tabs}>
          {FRONT.map((x) => <View key={x} onLayout={(e) => { places.current.set(x, e.nativeEvent.layout.x); }}><Tap label={x === 'star' ? 'Favourites' : x} on={tab === x} onPress={() => { engine.feel(); setTab(x); }} style={[s.tab, tab === x && { borderColor: C.white }]}>{x === 'star' ? <Icon name={tab === x ? 'starred' : 'star'} size={20} /> : <Txt style={[s.tabText, tab === x && { color: C.white }]}>{x}</Txt>}</Tap></View>)}
        </ScrollView></Sideways>}
      <Pages at={find === null ? FRONT.indexOf(tab) : 0} count={find === null ? FRONT.length : 1} onGo={(i) => setTab(FRONT[i])}>
        <KeptScroll key={tab} id={`${here}${tab}`} contentContainerStyle={s.grid} keyboardShouldPersistTaps="handled">{own}{list.length ? list.map(tile) : <Txt style={s.empty}>{find ? 'Nothing found' : tab === 'star' ? 'No favourites yet' : 'Nothing saved yet'}</Txt>}</KeptScroll>
      </Pages></View>
      {/* What is chosen, what is in it and how much of it. */}
      <View style={[s.now, flat && { width: 282, alignSelf: 'flex-end' }]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          {has && <PresetCover name={chosen?.cover ?? 'lead'} size={48} radius={12} />}
          <View style={u.grow}><View style={{ flexDirection: 'row', alignItems: 'center', height: 24 }}><Txt lines={1} style={{ fontWeight: '700', fontSize: 16, flexShrink: 1 }}>{name}</Txt>{has && chosen && <Tap label={st.loves(chosen.id) ? `${chosen.name} is a favourite` : `Make ${chosen.name} a favourite`} on={st.loves(chosen.id)} onPress={() => st.love(chosen.id)} style={s.starred}><Icon name={st.loves(chosen.id) ? 'starred' : 'star'} size={19} color={st.loves(chosen.id) ? colorOfTrack(track) : C.white} /></Tap>}</View><Txt lines={1} style={u.note}>{!has ? 'As it was recorded' : !on ? 'Off' : track.preset?.edited || !chosen ? 'Your own settings' : chosen.about}</Txt></View>
          {has && <Tap label="Edit effects" onPress={() => st.set({ rack: 'chain', unit: track.effects[0].id })} style={s.edit}><Icon name="tune" size={19} /></Tap>}
          {has && <View style={{ marginHorizontal: -8 }}><Dots label="Options for these effects" onPress={() => menu.show('chain')} /></View>}
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 10 }}>
          <Sideways style={{ flexShrink: 1 }}><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 7 }}>{track.effects.map((e) => { const x = unitOf(e.type); return x && <Tap key={e.id} label={`Open ${x.name}`} onPress={() => st.set({ rack: 'chain', unit: e.id })} style={!e.enabled || !on ? { opacity: 0.4 } : undefined}><Face id={x.id} width={50} /></Tap>; })}</ScrollView></Sideways>
          <Tap label="Add effect" onPress={() => st.set({ rack: 'add' })} style={[s.plus, !has && { flex: 1, marginLeft: 0, flexDirection: 'row', gap: 8 }]}><Icon name="plus" size={18} />{!has && <Txt style={{ fontWeight: '600' }}>Add effect</Txt>}</Tap>
        </View>
        {has && <View style={{ marginTop: 6 }}><Blend track={track} /></View>}
      </View></View>
      </Beside>
      {menu.menu}
    </View>
  );
}

// ---- The chain, over the whole screen ----

/** The units of a track in their order. Hold one, it gets smaller, and slide it to another place. */
const Strip = memo(function Strip({ track, unit }: { track: Track; unit: string }) {
  const st = studio(), v = useStudio(), WIDE = 70, x = useRef(new Animated.Value(0)).current, [held, setHeld] = useState(-1), [to, setTo] = useState(-1), list = useRef<ScrollViewInstance>(null), wide = useRef(300), scrolled = useRef(0);
  const act = useRef({ track, p: v.project }); act.current = { track, p: v.project };
  const at = track.effects.findIndex((e) => e.id === unit);
  const show = () => { if (at < 0) return; const a = at * WIDE; if (a < scrolled.current) list.current?.scrollTo({ x: Math.max(0, a - 20), animated: true }); else if (a + WIDE > scrolled.current + wide.current) list.current?.scrollTo({ x: a + WIDE + 24 - wide.current, animated: true }); };
  useEffect(show, [at, track.effects.length]);
  const hands = useMemo(() => {
    let timer: ReturnType<typeof setTimeout> | null = null, from = -1, lifted = false, target = -1;
    const cancel = () => { if (timer) clearTimeout(timer); timer = null; }, end = () => { cancel(); lifted = false; setHeld(-1); setTo(-1); x.setValue(0); };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true, onPanResponderTerminationRequest: () => !lifted, onShouldBlockNativeResponder: () => false,
      onPanResponderGrant: (e) => { lifted = false; from = Math.floor(e.nativeEvent.locationX / WIDE); target = from; timer = setTimeout(() => { if (from >= 0 && from < act.current.track.effects.length) { lifted = true; engine.feel('lift'); setHeld(from); setTo(from); } }, 300); },
      onPanResponderMove: (_, g) => { if (!lifted) { if (Math.hypot(g.dx, g.dy) > 9) cancel(); return; } x.setValue(g.dx); const next = Math.max(0, Math.min(act.current.track.effects.length - 1, from + Math.round(g.dx / WIDE))); if (next !== target) { target = next; engine.feel(); setTo(next); } },
      onPanResponderRelease: (_, g) => {
        const e = act.current.track.effects[from];
        if (lifted) { if (target !== from) st.fx(moveEffect(act.current.p, act.current.track.id, from, target), 'Moved an effect'); if (e) st.set({ unit: e.id }); }
        else if (e && Math.hypot(g.dx, g.dy) < 12) { engine.feel(); st.set({ unit: e.id }); }
        end();
      },
      onPanResponderTerminate: end,
    }).panHandlers;
  }, []);
  return (
    <Sideways style={u.grow}><ScrollView ref={list} horizontal scrollEnabled={held < 0} showsHorizontalScrollIndicator={false} onLayout={(e) => { wide.current = e.nativeEvent.layout.width; show(); }} scrollEventThrottle={32} onScroll={(e) => { scrolled.current = e.nativeEvent.contentOffset.x; }}>
      <View {...hands} style={{ width: track.effects.length * WIDE, height: 60 }}>
        {track.effects.map((e, i) => {
          const q = unitOf(e.type), shift = held < 0 || i === held ? 0 : i > held && i <= to ? -WIDE : i < held && i >= to ? WIDE : 0;
          return <Animated.View key={e.id} pointerEvents="none" accessible accessibilityRole="button" accessibilityLabel={`Show ${q?.name ?? e.type}`} accessibilityState={{ selected: e.id === unit }} style={[s.small, { left: i * WIDE + shift, borderColor: e.id === unit ? colorOfTrack(track) : 'transparent' }, i === held && { zIndex: 3, elevation: 8, transform: [{ translateX: x }, { scale: 0.78 }] }]}><View style={!e.enabled || track.effectsOff ? { opacity: 0.35 } : undefined}>{q && <Face id={q.id} width={56} />}</View></Animated.View>;
        })}
      </View>
    </ScrollView></Sideways>
  );
});

function Value({ knob, value, text, onTurn, onDone, small, track, effect }: { track: string; effect: string; knob: Knob; value: number; text: (v: number) => string; onTurn: (v: number) => void; onDone: (v: number) => void; small: boolean }) {
  const [live, setLive] = useState<number | null>(null), now = live ?? value;
  return <View style={[s.tile, small && { paddingTop: 9, paddingBottom: 1 }]}><View style={{ flexDirection: 'row', alignItems: 'center' }}><Txt lines={1} style={[s.tileTitle, { flexShrink: 1 }]}>{knob.name}</Txt><View style={u.grow} /><View style={{ marginVertical: -8 }}><Num plain name={knob.name} show={text(now)} text={String(Math.round(value * typed(knob) * 100) / 100)} note={`From ${knob.show(knob.min)} to ${knob.show(knob.max)}`} onSet={(n) => onDone(typedIn(knob, n))} style={s.tileValue} /></View><View style={{ width: 22, height: 18, alignItems: 'center', justifyContent: 'center', marginRight: -8 }}><KnobDots small track={track} target={`effects/${effect}/${knob.key}`} name={knob.name} text={String(Math.round(value * typed(knob) * 100) / 100)} note={`From ${knob.show(knob.min)} to ${knob.show(knob.max)}`} read={(n) => typedIn(knob, n)} onSet={onDone} onReset={Math.abs(value - knob.rest) < 1e-6 ? undefined : () => onDone(knob.rest)} /></View></View>
    <Slider calm label={knob.name} value={placeOf(knob, value)} rest={placeOf(knob, knob.rest)} text={text(now)} onChange={(x) => { const n = valueAt(knob, x); setLive(n); onTurn(n); }} onDone={(x) => { setLive(null); onDone(valueAt(knob, x)); }} /></View>;
}

export function Rack() {
  const v = useStudio(), st = studio(), track = st.track(), { width: all, height, wide: flat } = useScreen(), after = useRef(false), menu = usePresetMenu(() => { if (after.current) { after.current = false; st.back(); } }), [more, setMore] = useState(false), [band, setBand] = useState(0);
  // While a finger turns something, the picture and the sliders below follow each other. Twenty times a second is enough for the eye; the engine hears every step.
  const [live, setLive] = useState<Effect['params'] | null>(null), drawn = useRef(0);
  const at = track?.effects.findIndex((e) => e.id === v.unit) ?? -1, e = track?.effects[at], unit = e && unitOf(e.type), lined = useLinedParams(track, e);
  useEffect(() => { st.watchUnit(); }, [v.unit, v.project.tracks, v.mode]);
  useEffect(() => () => { engine.watchEffect(-2, -1); const a = studio().view.alone; if (a) studio().hearAlone(a.unit, 0); }, []);
  useEffect(() => { setMore(false); setLive(null); setBand(0); }, [v.unit]);
  const out = async () => { const way = await st.leavingRack(); after.current = way === 'name'; if (way === 'name') menu.save(); else if (way === 'go') st.back(); }, leave = useRef(out); leave.current = out;
  useEffect(() => { st.rackOut = () => void leave.current(); return () => { st.rackOut = null; }; }, [st]);
  if (v.rack === 'add') return <AddEffect />;
  if (!track || !e || !unit) return <View style={u.grow}><Top title="Effects" onBack={st.back} /><Txt style={s.none}>{e ? 'This effect was made by a newer version.' : 'No effects yet.'}</Txt></View>;
  const bpm = v.project.tempoMap[0].bpm, chosen = st.presetById(track.preset?.id), room = flat ? all - 54 - (v.strip ? STANDING : 0) : all, W = flat ? Math.min(Math.round(room * 0.5), Math.round((height - 120) / TALL)) : Math.min(room - 12, Math.round((height * 0.375) / TALL)), width = flat ? room - W - 14 : room, knobs = unit.knobs.filter((n) => more || !n.more), small = knobs.length > 4;
  const now = live ?? lined, turn = (all: Effect['params'], done: boolean) => {
    if (done) setLive(null); else if (Date.now() - drawn.current > 50) { drawn.current = Date.now(); setLive(all); }
    // What has a line, or is written right now, goes into the line. The rest is a setting.
    const params = { ...e.params }; let rest = false;
    for (const [key, x] of Object.entries(all)) if (Math.abs(x - (lined[key] ?? NaN)) > 1e-9 || !(key in lined)) { if (!st.fxKnob(track.id, e.id, key, x, !done)) { params[key] = x; rest = true; } }
    if (rest || done && !Object.keys(all).some((key) => all[key] !== lined[key])) st.fx(changeEffect(v.project, track.id, e.id, { params, enabled: true }), done ? 'Changed effects' : '', !done); };
  const step = (by: number) => { const n = (settingOf(e, bpm) + by + unit.settings.length + (settingOf(e, bpm) < 0 && by < 0 ? 1 : 0)) % unit.settings.length; engine.feel(); turn({ ...lined, ...paramsFor(unit.settings[n], bpm) }, true); };
  const which = settingOf(e, bpm), whole = wholeParams(unit, now), alone = v.alone?.unit === e.id ? v.alone.n : 0;
  const text = (n: Knob) => (x: number) => { const beat = n.key.startsWith('time') ? noteName(bpm, x) : ''; return beat || n.show(x); };
  const save = <Tap label="Save as my preset" onPress={() => { after.current = false; menu.save(); }} style={s.chip}><Txt style={s.chipText}>Save</Txt></Tap>, dots = <View style={{ marginRight: -8 }}><Dots label="Options for these effects" onPress={() => menu.show('chain')} /></View>;
  const chain = <><Strip track={track} unit={v.unit} /><Tap label="Add effect" disabled={track.effects.length >= MOST_UNITS} onPress={() => st.set({ rack: 'add' })} style={s.add}><Icon name="plus" size={21} /></Tap></>;
  const named = (
          <View style={s.name}><Toggle color={colorOfTrack(track)} label={unit.name} value={e.enabled && !track.effectsOff} onChange={(enabled) => { engine.feel(); st.fx(changeEffect(v.project, track.id, e.id, { enabled }), 'Changed effects'); }} /><View style={u.grow}><Txt lines={1} style={{ fontSize: 16, fontWeight: '700' }}>{unit.name}</Txt><Txt lines={1} style={{ fontSize: 12, color: C.soft }}>{unit.kind}</Txt></View>
            <UnitHelp unit={unit} /><Star id={unit.id} name={unit.name} color={colorOfTrack(track)} /><Bare icon="trash" label={`Remove ${unit.name}`} onPress={() => st.removeUnit(e.id)} /></View>
  ), picture = (
          <View style={[{ alignItems: 'center', marginTop: 2 }, (!e.enabled || !!track.effectsOff) && { opacity: 0.55 }]}><UnitPicture key={unit.id} unit={unit} effect={{ ...e, params: whole, enabled: e.enabled && !track.effectsOff }} W={W} bpm={bpm} band={band} onBand={(i) => { setBand(i); if (alone) st.hearAlone(e.id, EQ_BANDS[i].n); }} onTurn={turn} onSwitch={() => st.fx(changeEffect(v.project, track.id, e.id, { enabled: !e.enabled }), 'Changed effects')} /></View>
  ), controls = <>
          <View style={s.bar}>
            <Ready key={e.id} kind={`fx/${unit.id}`} title={unit.name} color={colorOfTrack(track)} items={readyOf(unit, bpm)} groups={USES} now={which < 0 ? '' : unit.settings[which].name} what="Changed effects" disabled={v.mode === 'recording'}
              put={(q, x) => changeEffect(q, track.id, e.id, { params: { ...e.params, ...('setting' in x && x.setting ? paramsFor(x.setting, bpm) : {}) }, enabled: true })}
              own={(o) => ({ id: o.id, name: o.name, note: '', group: 'Mine', words: '', own: true, setting: { name: o.name, use: 'Ideas' as const, params: o.data as Effect['params'] } })} mine={() => ({ ...e.params })} />
            <View style={s.steps}><Bare icon="back" size={16} label="Setting before" onPress={() => step(-1)} /><Txt lines={1} style={{ fontSize: 14, fontWeight: '600' }}>{which < 0 ? 'Your own' : unit.settings[which].name}</Txt><Bare icon="right" size={16} label="Next setting" onPress={() => step(1)} /></View>
          </View>
          {unit.levels && <LevelRows down={unit.levels === 'down'} on={e.enabled && !track.effectsOff} color={colorOfTrack(track)} />}
          {canListen(e.type) && <Listens track={track} effect={e} />}
          {unit.ways && <Pills style={s.kinds} mark={{ top: 3, bottom: 3, borderRadius: 10 }} value={String(Math.round(whole[unit.ways.key]))} onPick={(k) => { engine.feel(); turn({ ...lined, [unit.ways!.key]: Number(k) }, true); }} items={unit.ways.names.map((label, i) => ({ id: String(i), label, style: { width: (width - 38) / unit.ways!.names.length, height: 36, alignItems: 'center', justifyContent: 'center' }, face: (on) => <Txt style={{ fontSize: 14, fontWeight: '600', color: on ? C.black : C.white }}>{label}</Txt> }))} />}
          {unit.id === 'eq' ? <EqBand track={track.id} effect={e.id} unit={unit} p={whole} band={band} alone={alone} width={width} color={colorOfTrack(track)} onBand={(i) => { setBand(i); if (alone) st.hearAlone(e.id, EQ_BANDS[i].n); }} onTurn={turn} /> : <>
          {unit.alone && <Alone unit={unit} n={alone} color={colorOfTrack(track)} onPick={(n) => st.hearAlone(e.id, n)} />}
          <View style={s.tiles}>{knobs.map((n) => <View key={n.key} style={{ width: (width - 40) / 2 }}><Value track={track.id} effect={e.id} knob={n} small={small} value={whole[n.key]} text={text(n)} onTurn={(x) => turn({ ...lined, [n.key]: x }, false)} onDone={(x) => turn({ ...lined, [n.key]: x }, true)} /></View>)}
            {unit.knobs.some((n) => n.more) && !more && <Tap label="More controls" onPress={() => setMore(true)} style={[s.tile, s.moreTile, { width: (width - 40) / 2 }]}><Txt style={{ fontSize: 13, fontWeight: '600' }}>More</Txt><Icon name="chev" size={15} /></Tap>}</View>
          </>}
  </>;
  return (
    <View style={u.grow}>
      {flat ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingRight: 8, height: 62 }}><Bare icon="back" label="Back" onPress={out} />{chain}<View style={{ width: 190 }}><Blend track={track} /></View>{save}{dots}</View> : <>
      <View style={s.top}><Bare icon="back" label="Back" onPress={out} /><PresetCover name={chosen?.cover ?? 'lead'} size={30} radius={9} /><View style={u.grow}><Txt lines={1} style={{ fontSize: 16, fontWeight: '700' }}>{`${chosen?.name ?? 'My chain'}${track.preset?.edited ? ', edited' : ''}`}</Txt><Txt lines={1} style={{ fontSize: 12, color: C.soft }}>{track.name}</Txt></View>{save}{dots}</View>
      <View style={{ paddingHorizontal: 16 }}><Blend track={track} /></View>
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingLeft: 12, paddingRight: 12, gap: 8 }}>{chain}</View></>}
      <Pages at={at} count={track.effects.length} onGo={(i) => st.set({ unit: track.effects[i]?.id ?? v.unit })}>
        {flat ? <View key={e.id} style={{ flex: 1, flexDirection: 'row' }}><View style={{ width: W + 14 }}>{named}{picture}</View><KeptScroll id={`${placeName(v)}${e.id}/`} style={u.grow} contentContainerStyle={{ paddingBottom: 14 }} showsVerticalScrollIndicator={false}>{controls}</KeptScroll></View>
          : <KeptScroll key={e.id} id={`${placeName(v)}${e.id}/`} contentContainerStyle={{ paddingBottom: 14 }} showsVerticalScrollIndicator={false}>{named}{picture}{controls}</KeptScroll>}
      </Pages>
      {menu.menu}
    </View>
  );
}
// ---- What goes in, what comes out ----

const LOW = -48, share = (db: number) => Math.max(0, Math.min(1, (db - LOW) / (6 - LOW)));
/** A bar with the highest point of the last moment as a number. */
function LevelRow({ name, db, color, down }: { name: string; db: number; color: string; /** It grows from the right, for how far something is turned down. */ down?: boolean }) {
  const x = useRef(new Animated.Value(0)).current, top = useRef({ db: -99, at: 0 }), to = down ? Math.min(1, -db / 24) : share(db), t = Date.now();
  if ((down ? db < top.current.db : db > top.current.db) || t - top.current.at > 1200) top.current = { db, at: t };
  useEffect(() => { Animated.timing(x, { toValue: to, duration: 90, easing: Easing.out(Easing.quad), useNativeDriver: false }).start(); }, [to, x]);
  const value = top.current.db, hot = !down && value > -0.1, text = down ? (value < -0.05 ? value.toFixed(1) : '0.0') : value <= LOW ? 'Silent' : value.toFixed(1);
  return <View accessible accessibilityLabel={`${name}: ${text} dB`} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, height: 15 }}><Txt style={{ width: 34, fontSize: 11, color: C.soft }}>{name}</Txt><View style={[{ flex: 1, height: 5, borderRadius: 2.5, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.1)' }, down && { alignItems: 'flex-end' }]}><Animated.View style={{ height: 5, borderRadius: 2.5, backgroundColor: hot ? C.bad : color, width: x.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }) }} /></View><Txt style={{ width: 40, fontSize: 11, textAlign: 'right', fontVariant: ['tabular-nums'], color: hot ? C.bad : C.white }}>{text}</Txt></View>;
}
/** The same lines under every effect that changes how loud a sound is. */
function LevelRows({ down, on, color }: { down: boolean; on: boolean; color: string }) {
  const seen = useSeen(), now = on ? seen : NOTHING;
  return <View style={{ paddingHorizontal: 20, paddingTop: 10 }}><LevelRow name="In" db={dbOf(now.in)} color={C.soft} /><LevelRow name="Out" db={dbOf(now.out)} color={color} />{down && <LevelRow name="Down" db={now.reduction} color={C.warn} down />}</View>;
}
/** Headphones for one part of what an effect does. Nothing of it stays when the effect is closed. */
function Alone({ unit, n, color, onPick }: { unit: Unit; n: number; color: string; onPick: (n: number) => void }) {
  return <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 7, marginTop: 8 }}>{unit.alone!.names.map((name, i) => <Tap key={name} label={`Hear only: ${name}`} on={n === i + 1} onPress={() => { engine.feel(); onPick(n === i + 1 ? 0 : i + 1); }} style={[s.listens, n === i + 1 && { backgroundColor: color }]}><Icon name="phones" size={15} color={n === i + 1 ? C.ink : C.soft} /><Txt lines={1} style={{ fontSize: 13, fontWeight: '600', color: n === i + 1 ? C.ink : C.white }}>{name}</Txt></Tap>)}</View>;
}
/** The equaliser has many knobs, so only those of the chosen band stand here. Choose one in the picture or in the row. */
function EqBand({ track, effect, unit, p, band, alone, width, color, onBand, onTurn }: { track: string; effect: string; unit: Unit; p: Effect['params']; band: number; alone: number; width: number; color: string; onBand: (i: number) => void; onTurn: (p: Effect['params'], done: boolean) => void }) {
  const b = EQ_BANDS[band], st = studio(), row = useRef<ScrollViewInstance>(null), places = useRef(new Map<number, number>()), moves = (i: number) => { const x = EQ_BANDS[i]; return x.db ? p[x.db] !== 0 : x.n === 1 ? p[x.hz] > 21 : p[x.hz] < 19900; };
  useEffect(() => { const x = places.current.get(band); if (x !== undefined) row.current?.scrollTo({ x: Math.max(0, x - width / 2 + 40), animated: true }); }, [band]);
  const knob = (key: string, name: string) => { const n = unit.knobs.find((o) => o.key === key)!; return <View key={key} style={{ width: (width - 40) / 2 }}><Value track={track} effect={effect} knob={{ ...n, name }} small value={p[key]} text={n.show} onTurn={(x) => onTurn({ ...p, [key]: x }, false)} onDone={(x) => onTurn({ ...p, [key]: x }, true)} /></View>; };
  const ends = b.n === 1 || b.n === 5, half = { width: (width - 40) / 2 }, button = (label: string, text: string, icon: IconName, on: boolean, go: () => void) => <Tap key={label} label={label} on={on} onPress={() => { engine.feel(); go(); }} style={[s.tile, s.moreTile, half, on && { backgroundColor: color }]}><Icon name={icon} size={16} color={on ? C.ink : C.white} /><Txt style={{ fontSize: 13, fontWeight: '600', color: on ? C.ink : C.white }}>{text}</Txt></Tap>;
  return <>
    <Sideways><ScrollView ref={row} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingHorizontal: 16, paddingTop: 10 }}>{EQ_BANDS.map((x, i) => <View key={x.n} onLayout={(e) => { places.current.set(i, e.nativeEvent.layout.x); }}><Tap label={x.name} on={i === band} onPress={() => { engine.feel(); onBand(i); }} style={[s.group, { height: 32, flexDirection: 'row', alignItems: 'center', gap: 6 }, i === band && { backgroundColor: C.white }]}>{moves(i) && <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: i === band ? C.black : color }} />}<Txt style={{ fontSize: 13, fontWeight: '600', color: i === band ? C.black : C.white }}>{x.name}</Txt></Tap></View>)}</ScrollView></Sideways>
    <View style={s.tiles}>{knob(b.hz, ends ? 'Cuts at' : 'Place')}{b.db && knob(b.db, 'Gain')}{b.q && knob(b.q, 'Width')}
      {b.n === 1 && button('Steep low cut', 'Steep', 'cFast', p.steep >= 0.5, () => onTurn({ ...p, steep: p.steep >= 0.5 ? 0 : 1 }, true))}
      {button(ends ? 'Hear what it takes away' : `Hear only ${b.name}`, ends ? 'What is cut' : 'Only this', 'phones', alone === b.n, () => st.hearAlone(effect, alone === b.n ? 0 : b.n))}</View>
  </>;
}
/** What a compressor or a gate reacts to: its own sound, or another track, like a kick that makes room for itself. */
function Listens({ track, effect }: { track: Track; effect: Effect }) {
  const v = useStudio(), st = studio(), [open, setOpen] = useState(false), others = v.project.tracks.filter((t) => isSound(t) && t.id !== track.id), now = others.find((t) => t.id === effect.key);
  if (!others.length) return null;
  return <View style={{ alignItems: 'center', marginTop: 8 }}><MenuButton label={`Listens to ${now?.name ?? 'this track'}`} onPress={() => setOpen(true)} style={s.listens}><Txt style={{ fontSize: 13, color: C.soft }}>Listens to</Txt><Txt lines={1} style={{ fontSize: 13, fontWeight: '700', flexShrink: 1, color: now ? colorOfTrack(now) : C.white }}>{now?.name ?? 'this track'}</Txt><Icon name="chev" size={12} color={C.soft} /></MenuButton>
    <Menu pop color={colorOfTrack(track)} title="Listens to" onClose={() => setOpen(false)} items={open ? [{ label: 'This track', on: !now, onPress: () => st.listenTo(track.id, effect.id, '') }, ...others.map((t) => ({ label: t.name, dot: colorOfTrack(t), on: t.id === now?.id, onPress: () => st.listenTo(track.id, effect.id, t.id) }))] : null} /></View>;
}
const Top = ({ title, onBack, right }: { title: string; onBack: () => void; right?: ReactNode }) => <View style={s.top}><Bare icon="back" label="Back" onPress={onBack} /><Txt style={[u.grow, { fontSize: 19, fontWeight: '700' }]}>{title}</Txt>{right}</View>;

// ---- Adding one ----

export const findUnits = (text: string): Unit[] => { const words = text.toLowerCase().split(/\s+/).filter(Boolean); return UNITS.filter((x) => { const hay = `${x.name} ${x.kind} ${x.about} ${x.group} ${x.words} ${x.settings.map((n) => n.name).join(' ')} ${x.knobs.map((n) => n.name).join(' ')}`.toLowerCase(); return words.every((w) => hay.includes(w)); }); };
export function UnitCard({ unit, onPress }: { unit: Unit; onPress: () => void }) {
  return <View style={s.card}><Tap label={unit.name} onPress={onPress} style={s.cardMain}><Face id={unit.id} width={88} /><View style={u.grow}><Txt lines={1} style={{ fontSize: 12, color: C.soft }}>{unit.kind}</Txt><Txt style={{ fontSize: 16, fontWeight: '700', marginTop: 1 }}>{unit.name}</Txt><Txt lines={1} style={{ fontSize: 13, color: C.soft, marginTop: 3 }}>{unit.about}</Txt></View></Tap><Star id={unit.id} name={unit.name} /></View>;
}
/** Pitch correction has a panel of its own, and belongs in the same list. */
export function TuneCard() {
  return <View style={s.card}><Tap label="Milli Tune" onPress={() => studio().openTune()} style={s.cardMain}><Face id="tune" width={88} /><View style={u.grow}><Txt lines={1} style={{ fontSize: 12, color: C.soft }}>Pitch correction</Txt><Txt style={{ fontSize: 16, fontWeight: '700', marginTop: 1 }}>Milli Tune</Txt><Txt lines={1} style={{ fontSize: 13, color: C.soft, marginTop: 3 }}>Puts every note in key</Txt></View></Tap></View>;
}
/** What will stand in this list later: things that play notes, and things that change them. */
const NOTES: { name: string; kind: string; about: string; group: 'Instruments' | 'MIDI'; icon: IconName; to: LaterId; words: string }[] = [
  { name: 'Milli Synth', kind: 'Synthesizer', about: 'Leads, pads and plucks', group: 'Instruments', icon: 'sine', to: 'instrument', words: 'synth lead pad pluck' }, { name: 'Milli Keys', kind: 'Piano and organ', about: 'Piano, electric piano, organ', group: 'Instruments', icon: 'keys', to: 'instrument', words: 'piano rhodes organ' },
  { name: 'Milli Bass', kind: 'Bass', about: 'Log drum, 808 and sub', group: 'Instruments', icon: 'curve', to: 'instrument', words: '808 sub log drum amapiano' }, { name: 'Milli Sampler', kind: 'Sampler', about: 'Play your own sounds', group: 'Instruments', icon: 'pads', to: 'instrument', words: 'sample own sounds' }, { name: 'Milli Drums', kind: 'Drum machine', about: 'Pads and steps', group: 'Instruments', icon: 'pads', to: 'drums', words: 'drum beat pads kick snare' },
  { name: 'Milli Arp', kind: 'Arpeggiator', about: 'Chords become patterns', group: 'MIDI', icon: 'tracks', to: 'instrument', words: 'arp pattern' }, { name: 'Milli Chords', kind: 'Chord maker', about: 'One key, a whole chord', group: 'MIDI', icon: 'keys', to: 'instrument', words: 'chord' }, { name: 'Milli Scale', kind: 'Scale', about: 'No wrong notes', group: 'MIDI', icon: 'note', to: 'instrument', words: 'key scale notes' },
];
/** Opens an instrument. The ones that help the fingers are in every instrument. */
function openNotes(name: string): void { const st = studio(), kind = ({ 'Milli Synth': 'synth', 'Milli Bass': 'bass', 'Milli Keys': 'keys' } as Record<string, string>)[name], x = kind && INSTRUMENTS.find((i) => i.ins.kind === kind); engine.feel(); if (x) keep('part/now', { clip: '', part: newPart(st.view.project, readyIns(x.id)) }); st.set({ tab: 'tracks', page: name === 'Milli Drums' ? 'drums' : 'instrument', panel: '', rack: '', mixer: false }); }
const ALL = ['star', 'All', ...GROUPS, 'Instruments', 'MIDI'];
/** All units, by group. The same list opens from the chain, from a track and from Advanced. */
export function UnitList({ onPick, find }: { onPick: (x: Unit) => void; find: string }) {
  const v = useStudio(), here = placeName(v), [group, setGroup] = useKept(`${here}group`, 'All'), strip = useRef<ScrollViewInstance>(null), places = useRef(new Map<string, number>()), loved = v.settings.loved ?? [];
  useEffect(() => { const x = places.current.get(group); if (x !== undefined) strip.current?.scrollTo({ x: Math.max(0, x - 70), animated: true }); }, [group]);
  const tune = find ? find.toLowerCase().split(/\s+/).filter(Boolean).every((w) => 'milli tune pitch correction autotune auto-tune autopitch vocal'.includes(w)) : group === 'All' || group === 'Vocal', list = find ? findUnits(find) : group === 'All' ? UNITS : group === 'star' ? UNITS.filter((x) => loved.includes(x.id)) : UNITS.filter((x) => x.group === group);
  const notes = NOTES.filter((x) => (find ? find.toLowerCase().split(/\s+/).filter(Boolean).every((w) => `${x.name} ${x.kind} ${x.about} ${x.group} ${x.words}`.toLowerCase().includes(w)) : group === 'All' || group === x.group));
  return <>
    {!find && <Sideways><ScrollView ref={strip} horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 7, paddingHorizontal: 14, paddingBottom: 12 }}>{ALL.map((x) => <View key={x} onLayout={(e) => { places.current.set(x, e.nativeEvent.layout.x); }}><Tap label={x === 'star' ? 'Favourites' : x} on={group === x} onPress={() => { engine.feel(); setGroup(x); }} style={[s.group, group === x && { backgroundColor: C.white }]}>{x === 'star' ? <Icon name={group === x ? 'starred' : 'star'} size={17} color={group === x ? C.black : C.white} /> : <Txt style={{ fontSize: 14, fontWeight: '600', color: group === x ? C.black : C.white }}>{x}</Txt>}</Tap></View>)}</ScrollView></Sideways>}
    <Pages at={find ? 0 : ALL.indexOf(group)} count={find ? 1 : ALL.length} onGo={(i) => setGroup(ALL[i])}><KeptScroll key={group} id={`${here}${group}`} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 14, paddingBottom: 20, gap: 8 }}>{tune && <TuneCard />}{list.length || tune || notes.length ? list.map((x) => <UnitCard key={x.id} unit={x} onPress={() => onPick(x)} />) : <Txt style={s.empty}>{find ? 'Nothing found' : 'No favourites yet'}</Txt>}{notes.map((x) => <Tap key={x.name} label={x.name} onPress={() => openNotes(x.name)} style={[s.card, { gap: 14, paddingLeft: 12 }]}><View style={s.soon}><Icon name={x.icon} size={26} /></View><View style={u.grow}><Txt lines={1} style={{ fontSize: 12, color: C.soft }}>{x.kind}</Txt><Txt style={{ fontSize: 16, fontWeight: '700', marginTop: 1 }}>{x.name}</Txt><Txt lines={1} style={{ fontSize: 13, color: C.soft, marginTop: 3 }}>{x.about}</Txt></View><Icon name="right" size={17} color={C.soft} /><View style={{ width: 10 }} /></Tap>)}</KeptScroll></Pages>
  </>;
}
function AddEffect() {
  const st = studio(), [find, setFind] = useState('');
  return (
    <View style={u.grow}>
      <Top title="Add effect" onBack={st.back} />
      <View style={{ paddingHorizontal: 14, paddingBottom: 12 }}><SearchField value={find} onChange={setFind} hint="Search effects" auto={false} onClose={() => setFind('')} /></View>
      <UnitList find={find} onPick={(x) => st.openUnit(x, true)} />
    </View>
  );
}

const s = StyleSheet.create({
  starred: { width: 36, height: 34, alignItems: 'center', justifyContent: 'center' }, listens: { height: 34, borderRadius: 17, paddingHorizontal: 14, maxWidth: 300, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: C.chip },
  none: { color: C.soft, padding: 20, lineHeight: 22 }, empty: { color: C.soft, paddingVertical: 28, textAlign: 'center', width: '100%' },
  tabs: { paddingHorizontal: 14, gap: 20, paddingBottom: 10 }, tab: { height: 38, justifyContent: 'center', borderBottomWidth: 2, borderColor: 'transparent' }, tabText: { fontSize: 15, fontWeight: '600', color: C.soft },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 11, rowGap: 13, paddingHorizontal: 14, paddingBottom: 12 }, ring: { position: 'absolute', left: 0, top: 0, borderRadius: 16, borderWidth: 3, borderColor: C.white }, loved: { position: 'absolute', right: 7, top: 7, width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.6)' }, own: { borderRadius: 16, backgroundColor: C.brand, alignItems: 'center', justifyContent: 'center' }, tileName: { fontSize: 13, fontWeight: '600', color: 'rgba(255,255,255,0.86)', marginTop: 7 },
  now: { marginHorizontal: 10, marginBottom: 6, padding: 13, paddingBottom: 6, borderRadius: 22, backgroundColor: C.card }, edit: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#2C302C', alignItems: 'center', justifyContent: 'center' }, plus: { width: 50, height: 40, marginLeft: 7, borderRadius: 9, backgroundColor: '#2C302C', alignItems: 'center', justifyContent: 'center' },
  blend: { flexDirection: 'row', alignItems: 'center', gap: 12 }, percent: { width: 44, textAlign: 'right', fontSize: 14, fontVariant: ['tabular-nums'] },
  top: { flexDirection: 'row', alignItems: 'center', gap: 9, height: 50, paddingLeft: 4, paddingRight: 12 }, chip: { height: 34, borderRadius: 17, paddingHorizontal: 15, backgroundColor: C.glass, justifyContent: 'center' }, chipText: { fontSize: 14, fontWeight: '600' },
  small: { position: 'absolute', top: 1, width: 68, height: 58, borderRadius: 13, borderWidth: 2, alignItems: 'center', justifyContent: 'center' }, add: { width: 50, height: 48, borderRadius: 11, backgroundColor: C.glass, alignItems: 'center', justifyContent: 'center' },
  name: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 48, paddingLeft: 16, paddingRight: 6 }, bar: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, marginTop: 10 }, steps: { flex: 1, height: 42, borderRadius: 21, backgroundColor: C.glass, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  kinds: { flexDirection: 'row', marginHorizontal: 16, marginTop: 8, padding: 3, borderRadius: 13, backgroundColor: C.card },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 16, marginTop: 8 }, tile: { borderRadius: 14, backgroundColor: C.card, paddingHorizontal: 13, paddingTop: 12, paddingBottom: 4 }, tileTitle: { fontSize: 13, fontWeight: '600' }, tileValue: { fontSize: 13, color: C.soft, fontVariant: ['tabular-nums'] }, moreTile: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 58, paddingTop: 0, paddingBottom: 0 },
  soon: { width: 88, height: 58, borderRadius: 12, backgroundColor: '#1C1F1C', alignItems: 'center', justifyContent: 'center' }, card: { height: 88, borderRadius: 18, backgroundColor: C.card, flexDirection: 'row', alignItems: 'center', paddingRight: 4 }, cardMain: { flex: 1, height: 88, flexDirection: 'row', alignItems: 'center', gap: 14, paddingLeft: 12 }, group: { height: 36, borderRadius: 18, paddingHorizontal: 15, backgroundColor: C.glass, alignItems: 'center', justifyContent: 'center' },
});
