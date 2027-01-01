// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useEffect, useRef, useState } from 'react';
import { PanResponder, ScrollView, View } from 'react-native';
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg';

import { engine } from '../engine';
import { beatsPerBar, newId, tempoOf, type Mod, type Project, type Track } from '../format';
import { WHOLE, wholeOf } from '../lanes';
import { bothWays, changeMod, modAt, modsOf, MOD_GROUPS, MOD_KINDS, moveable, MOST_KNOBS, MOST_MODS, NEW_MOD, putReady, RATES, READY_MODS, roundOf, setMods, toLine, waveAt, WAVES, type ReadyMod } from '../mods';
import { studio, useStudio } from '../studio';
import { placeName } from '../trail';
import { KeptScroll, useKept } from '../ui/keep';
import { anchorAt, AskName, Bare, Dots, Menu, MenuButton, Tap, Txt, u } from '../ui/parts';
import { Icon, type IconName } from '../ui/icons';
import { Ready } from '../ui/Ready';
import { Chips, Head, Row, side, Small, t as q, ToolTop } from '../ui/tool';
import { useScreen } from '../ui/screen';
import { C, colorOfTrack, tint } from '../ui/theme';

// Modulators: a track on top, its movements below as cards, and the chosen one
// with its picture and the knobs it moves.

const ICON: Record<Mod['kind'], IconName> = { wave: 'sine', steps: 'pads', random: 'wand', follow: 'cWave', macro: 'gain' };
const nameOf = (m: Mod) => m.name || MOD_KINDS.find((x) => x.id === m.kind)!.name;
let copied: Omit<Mod, 'id'> | null = null;

/** One round of it, or two, with a dot where it is now. */
function Picture({ p, t, m, width, height, color, still }: { p: Project; t: Track; m: Mod; width: number; height: number; color: string; still?: boolean }) {
  const [at, setAt] = useState(studio().clock.position);
  useEffect(() => (still ? undefined : studio().onTick((c) => setAt(c.position))), [still]);
  const two = bothWays(m), y = (v: number) => (two ? height / 2 - v * (height / 2 - 6) : height - 6 - v * (height - 12)), rounds = m.kind === 'random' ? 4 : still ? 1 : 2, round = roundOf(p, m), now = modAt(p, t, m, at), calm = m.kind === 'macro' || m.kind === 'follow';
  const first = m.kind === 'random' && !still ? Math.floor(at / round / rounds) * rounds : 0, n = still ? 40 : 160, path = calm ? '' : Array.from({ length: n + 1 }, (_, i) => `${((i / n) * width).toFixed(1)} ${y(waveAt(m, first + (i / n) * rounds - 1e-6)).toFixed(1)}`).join('L');
  // What is followed is drawn as it was a moment ago and will be.
  const trail = m.kind === 'follow' && !still ? Array.from({ length: 121 }, (_, i) => `${((i / 120) * width).toFixed(1)} ${y(modAt(p, t, m, Math.max(0, at + (i / 120 - 0.5) * 48000 * 4))).toFixed(1)}`).join('L') : '', x = m.kind === 'follow' ? width / 2 : (((at / round - first) % rounds) + rounds) % rounds * (width / rounds);
  return <Svg width={width} height={height}>
    {!still && [0.25, 0.5, 0.75].map((k) => <Line key={k} x1={width * k} x2={width * k} y1={0} y2={height} stroke="#FFFFFF" strokeOpacity={0.08} />)}<Line x1={0} x2={width} y1={y(0)} y2={y(0)} stroke="#FFFFFF" strokeOpacity={0.16} />
    {m.kind === 'macro' ? <><Rect x={0} y={height / 2 - 3} width={width} height={6} rx={3} fill="#FFFFFF" fillOpacity={0.12} /><Rect x={0} y={height / 2 - 3} width={Math.max(6, width * now)} height={6} rx={3} fill={color} /></> : <Path d={`M${path || trail || `0 ${y(0)}L${width} ${y(0)}`}`} stroke={color} strokeWidth={still ? 1.8 : 2.4} fill="none" strokeLinejoin="round" />}
    {!still && m.kind !== 'macro' && <Circle cx={Math.max(5, Math.min(width - 5, x))} cy={y(now)} r={5} fill={C.white} />}
  </Svg>;
}
/** Bars that a finger draws. */
function Draw({ steps, color, width, onDone, onLive }: { steps: number[]; color: string; width: number; onLive: (s: number[]) => void; onDone: (s: number[]) => void }) {
  const [live, setLive] = useState<number[] | null>(null), now = live ?? steps, act = useRef({ steps, width, onDone, onLive }), work = useRef<number[]>(steps), last = useRef(-1), high = 92; act.current = { steps, width, onDone, onLive };
  const pan = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => true, onMoveShouldSetPanResponder: () => true, onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: (e) => { work.current = [...act.current.steps]; last.current = -1; put(e.nativeEvent.locationX, e.nativeEvent.locationY); begin.current = { x: e.nativeEvent.locationX, y: e.nativeEvent.locationY }; },
    onPanResponderMove: (_e, g) => put(begin.current.x + g.dx, begin.current.y + g.dy), onPanResponderRelease: () => { setLive(null); act.current.onDone(work.current); }, onPanResponderTerminate: () => { setLive(null); act.current.onDone(work.current); },
  })).current, begin = useRef({ x: 0, y: 0 });
  const put = (x: number, y: number) => { const n = work.current.length, i = Math.max(0, Math.min(n - 1, Math.floor((x / act.current.width) * n))), v = Math.round(Math.max(0, Math.min(1, 1 - (y - 6) / (high - 12))) * 20) / 20, from = last.current < 0 ? i : last.current; for (let k = Math.min(from, i); k <= Math.max(from, i); k++) work.current[k] = v; if (i !== last.current) engine.feel(); last.current = i; setLive([...work.current]); act.current.onLive([...work.current]); };
  return <View {...pan.panHandlers} accessible accessibilityLabel={`Steps: ${steps.map((x) => Math.round(x * 100)).join(', ')}`} style={{ height: high, flexDirection: 'row', gap: 3 }}>{now.map((v, i) => <View key={i} pointerEvents="none" style={{ flex: 1, borderRadius: 6, backgroundColor: i % 4 === 0 ? '#232823' : '#1A1D1A', justifyContent: 'flex-end', overflow: 'hidden' }}><View style={{ height: Math.max(3, v * high), backgroundColor: color, opacity: 0.35 + v * 0.65 }} /></View>)}</View>;
}
export function ModsPage() {
  const v = useStudio(), st = studio(), p = v.project, { width, wide } = useScreen(), [whole, setWhole] = useKept<boolean>('mods/whole', false), t = whole ? wholeOf(p) : p.tracks.find((x) => x.id === v.trackId) ?? p.tracks[0], id = t?.id ?? WHOLE, mods = t ? modsOf(p, id) : [], [chosen, choose] = useKept<string>('mods/now', ''), m = mods.find((x) => x.id === chosen) ?? mods[0], [menu, setMenu] = useState<'' | 'mod' | 'from' | 'knob' | 'new'>(''), [naming, setNaming] = useState(false), old = useRef<Project | null>(null);
  if (!t) return <View style={u.grow}><ToolTop title="Modulators" help="modulators" /></View>;
  const color = whole ? C.brand : colorOfTrack(t), all = moveable(p, t), change = (x: Partial<Mod>, what = 'Changed a movement') => m && st.mods(id, changeMod(p, id, m.id, x), what), live = (x: Partial<Mod>) => m && v.mode === 'playing' && st.mods(id, changeMod(p, id, m.id, x), '', true), room = width - 28 - (wide ? 40 : 0);
  const add = (x: Omit<Mod, 'id'>) => { if (mods.length >= MOST_MODS) { st.say(`${MOST_MODS} movements are the most for one track`); return; } const one: Mod = { ...x, id: newId('mod') }; st.mods(id, setMods(p, id, [...mods, one]), 'Added a movement'); choose(one.id); };
  const ready = (before: Project, x: ReadyMod): Project | string => { const r = putReady(before, id, x); if (typeof r === 'string') return r; choose(r.mod); return r.project; };
  return (
    <View style={u.grow}>
      <ToolTop title="Modulators" help="modulators"><Ready kind="mods" title="Modulators" color={color} items={READY_MODS} groups={MOD_GROUPS} what="Put a movement on" disabled={v.mode === 'recording'} begin={() => { old.current = p; }} put={ready} after={() => st.mods(id, studio().view.project, '', true)}
        own={(o) => { const d = o.data as { mod: Partial<Mod>; knobs: ReadyMod['knobs'] }; return { id: o.id, name: o.name, note: '', group: 'Mine', own: true, mod: d.mod, knobs: d.knobs }; }}
        mine={() => { if (!m) return null; const { id: _i, knobs, from: _f, name: _n, ...mod } = m; return { mod, knobs: knobs.flatMap((k): ReadyMod['knobs'] => { const [what, e, key] = k.target.split('/'), fx = t.effects.find((y) => y.id === e), unit = fx?.type.replace('million.', ''); return what === 'gainDb' || what === 'pan' ? [{ target: what, depth: k.depth }] : what === 'effects' && fx ? [{ unit: ({ compressor: 'comp', deesser: 'deess', limiter: 'limit', reverb: 'space', delay: 'echo', drive: 'dirt' } as Record<string, string>)[unit!] as never ?? unit as never, key, params: { [key]: fx.params[key] }, depth: k.depth }] : []; }) }; }} /></ToolTop>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ paddingHorizontal: 14, gap: 6, paddingBottom: 8 }}>
        {[...p.tracks, wholeOf(p)].map((x) => { const on = x.id === id, c = x.id === WHOLE ? C.brand : colorOfTrack(x), n = modsOf(p, x.id).length; return <Tap key={x.id} label={x.name} on={on} onPress={() => { engine.feel(); setWhole(x.id === WHOLE); if (x.id !== WHOLE) st.set({ trackId: x.id }); }} style={[q.chip, { paddingHorizontal: 13, backgroundColor: on ? c : tint(c, 0.2) }]}><Txt lines={1} style={{ fontSize: 13, fontWeight: '700', maxWidth: 130, color: on ? C.ink : C.white }}>{x.name}</Txt>{n > 0 && <Txt style={{ fontSize: 11, fontWeight: '800', color: on ? C.ink : c }}>{n}</Txt>}</Tap>; })}
      </ScrollView>
      <KeptScroll id={placeName(v)} style={u.grow} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingTop: 2, paddingBottom: 18, gap: 14 }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ paddingHorizontal: 14, gap: 8 }}>
          {mods.map((x) => { const on = x.id === m?.id; return <Tap key={x.id} label={`Movement ${nameOf(x)}${x.on ? '' : ', off'}`} on={on} onPress={() => { engine.feel(); choose(x.id); }} onLongPress={(a, b) => { choose(x.id); anchorAt(a, b); setMenu('mod'); }} style={{ width: 132, borderRadius: 16, padding: 10, gap: 6, backgroundColor: on ? tint(color, 0.28) : C.card, opacity: x.on ? 1 : 0.5 }}><Picture still p={p} t={t} m={x} width={112} height={30} color={color} /><View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}><Icon name={ICON[x.kind]} size={13} color={on ? C.white : C.soft} /><Txt lines={1} style={[u.grow, { fontSize: 12.5, fontWeight: '700' }]}>{nameOf(x)}</Txt></View></Tap>; })}
          <MenuButton label="New movement" onPress={() => setMenu('new')} style={{ width: mods.length ? 62 : 190, height: 69, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: C.chip, flexDirection: 'row', gap: 8 }}><Icon name="plus" size={18} />{!mods.length && <Txt style={{ fontWeight: '700' }}>New movement</Txt>}</MenuButton>
        </ScrollView>
        {!m && <Txt style={[side, { color: C.soft, lineHeight: 21 }]}>Nothing moves on {t.name} yet. Presets has the ones people ask for, like Pump with the kick</Txt>}
        {m && <View style={[side, q.card, { gap: 12 }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><Txt lines={1} style={[u.grow, { fontSize: 16, fontWeight: '800' }]}>{nameOf(m)}</Txt><Small name={m.on ? 'On' : 'Off'} label={m.on ? 'Turn this movement off' : 'Turn this movement on'} on={m.on} onPress={() => change({ on: !m.on }, m.on ? 'Turned a movement off' : 'Turned a movement on')} /><Dots label={`Options for ${nameOf(m)}`} size={17} color={C.soft} onPress={() => setMenu('mod')} /></View>
          {m.kind !== 'steps' && <Picture p={p} t={t} m={m} width={room - 28} height={wide ? 64 : 92} color={color} />}
          {m.kind === 'steps' && <Draw steps={m.steps} color={color} width={room - 28} onLive={(steps) => live({ steps })} onDone={(steps) => change({ steps })} />}
          <Chips name="Kind" items={MOD_KINDS} value={m.kind} onPick={(kind) => change({ kind, name: undefined })} />
          {m.kind === 'wave' && <Chips name="Shape" wrap items={WAVES} value={m.wave} onPick={(wave) => change({ wave })} />}
          {m.kind === 'steps' && <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><Txt style={[q.head, u.grow]}>Steps</Txt>{[4, 8, 16, 32].map((n) => <Small key={n} name={String(n)} label={`${n} steps`} on={m.steps.length === n} onPress={() => change({ steps: Array.from({ length: n }, (_, i) => m.steps[i % m.steps.length] ?? 0) })} />)}</View>}
          {(m.kind === 'wave' || m.kind === 'steps' || m.kind === 'random') && <View style={{ gap: 8 }}><Head name={m.kind === 'random' ? 'A new place every' : 'One round takes'} /><Chips name="Round" wrap items={RATES.map((x, i) => ({ id: i, name: x.name }))} value={m.rate} onPick={(rate) => change({ rate })} /></View>}
          {m.kind === 'wave' && <Row name="Begins at" color={color} value={m.phase} rest={0} show={(x) => `${Math.round(x * 100)}%`} onLive={(phase) => live({ phase })} onDone={(phase) => change({ phase: Math.min(0.999, phase) })} />}
          {(m.kind === 'steps' || m.kind === 'random') && <Row name="Soft" note="How slowly it goes to the next place" color={color} value={m.smooth} rest={0.1} show={(x) => `${Math.round(x * 100)}%`} onLive={(smooth) => live({ smooth })} onDone={(smooth) => change({ smooth })} />}
          {m.kind === 'random' && <View style={{ flexDirection: 'row' }}><Small icon="loop" name="Another way" onPress={() => change({ seed: m.seed + 1 })} /></View>}
          {m.kind === 'follow' && <><View style={{ flexDirection: 'row', alignItems: 'center' }}><Txt style={[u.grow, { fontSize: 13.5, fontWeight: '600' }]}>Listens to</Txt><MenuButton label="Listens to" onPress={() => setMenu('from')} style={[q.chip, { paddingHorizontal: 13 }]}><Txt lines={1} style={{ fontSize: 13, fontWeight: '700', maxWidth: 150 }}>{p.tracks.find((x) => x.id === m.from)?.name ?? (whole ? 'The whole song' : 'Itself')}</Txt><Icon name="chev" size={13} color={C.soft} /></MenuButton></View>
            <Row name="Feels" note="How little sound is enough" color={color} value={m.sense} rest={0.5} show={(x) => `${Math.round(x * 100)}%`} onLive={(sense) => live({ sense })} onDone={(sense) => change({ sense })} />
            <Row name="Rises in" color={color} value={Math.cbrt(m.attack / 1000)} rest={Math.cbrt(0.01)} show={(x) => `${Math.round(x ** 3 * 1000)} ms`} text={(x) => String(Math.round(x ** 3 * 1000))} read={(n) => Math.cbrt(n / 1000)} onDone={(x) => change({ attack: Math.round(x ** 3 * 1000) })} />
            <Row name="Falls in" color={color} value={Math.cbrt(m.release / 3000)} rest={Math.cbrt(0.05)} show={(x) => `${Math.round(x ** 3 * 3000)} ms`} text={(x) => String(Math.round(x ** 3 * 3000))} read={(n) => Math.cbrt(n / 3000)} onDone={(x) => change({ release: Math.round(x ** 3 * 3000) })} /></>}
          {m.kind === 'macro' && <Row name="Macro" color={color} value={m.value} rest={0} show={(x) => `${Math.round(x * 100)}%`} onLive={(value) => live({ value })} onDone={(value) => change({ value })} />}
          <Head name="Moves">{m.knobs.length < MOST_KNOBS && <MenuButton label="Add a knob" onPress={() => setMenu('knob')} style={q.small}><Icon name="plus" size={14} /><Txt style={{ fontSize: 12.5, fontWeight: '600' }}>Add a knob</Txt></MenuButton>}</Head>
          {!m.knobs.length && <Txt style={{ color: C.soft, fontSize: 13 }}>No knob yet, so nothing is heard</Txt>}
          {m.knobs.map((k) => { const g = all.find((x) => x.id === k.target), set = (depth: number) => m.knobs.map((y) => (y.target === k.target ? { ...y, depth } : y)); return g && <View key={k.target} style={{ gap: 2 }}><View style={{ flexDirection: 'row', alignItems: 'center' }}><Txt lines={1} style={[u.grow, { fontSize: 13.5, fontWeight: '700' }]}>{g.name}{g.group ? <Txt style={{ color: C.soft, fontWeight: '600', fontSize: 12.5 }}>{`  ${g.group}`}</Txt> : null}</Txt><Small icon="curve" name="To a line" label={`${g.name} to a line`} onPress={() => { st.mods(id, toLine(p, id, m.id, k.target), 'Wrote a movement into a line'); st.say('It is a line in Automation now', { label: 'Show', run: () => st.set({ tab: 'advanced', page: 'automation' }) }); }} /><Bare icon="x" size={15} color={C.soft} label={`Let go of ${g.name}`} onPress={() => change({ knobs: m.knobs.filter((y) => y.target !== k.target) })} /></View><Row name="How far" color={color} value={(k.depth + 1) / 2} rest={0.5} show={(x) => { const n = Math.round((x * 2 - 1) * 100); return n > 0 ? `+${n}` : String(n); }} text={(x) => String(Math.round((x * 2 - 1) * 100))} read={(n) => (n / 100 + 1) / 2} onLive={(x) => live({ knobs: set(x * 2 - 1) })} onDone={(x) => change({ knobs: set(Math.round((x * 2 - 1) * 100) / 100) })} /></View>; })}
          <Txt style={{ fontSize: 12, color: C.faint }}>{`${tempoOf(p)} BPM, ${beatsPerBar(p)} beats in a bar. It follows when you change them`}</Txt>
        </View>}
      </KeptScroll>
      <Menu pop color={color} onClose={() => setMenu('')} items={menu === 'mod' && m ? [
        { label: 'Name it', icon: 'note', onPress: () => setNaming(true) }, { label: 'Copy', icon: 'copy', line: true, onPress: () => { const { id: _i, ...x } = m; copied = x; st.say('Copied. Open another track to paste it'); } },
        ...(copied ? [{ label: 'Paste', icon: 'put' as const, onPress: () => { const has = new Set(all.map((g) => g.id)); add({ ...copied!, knobs: copied!.knobs.filter((k) => has.has(k.target)) }); } }] : []), { label: 'Duplicate', icon: 'dup', onPress: () => { const { id: _i, ...x } = m; add(x); } },
        { label: 'Turn it round', note: 'What went up goes down', icon: 'reverse', line: true, onPress: () => change({ knobs: m.knobs.map((k) => ({ ...k, depth: -k.depth })) }) }, { label: 'Delete', icon: 'trash', danger: true, line: true, onPress: () => st.mods(id, setMods(p, id, mods.filter((x) => x.id !== m.id)), 'Deleted a movement') },
      ] : menu === 'new' ? [...MOD_KINDS.map((x) => ({ label: x.name, note: x.note, icon: ICON[x.id], onPress: () => add({ ...NEW_MOD, kind: x.id, seed: mods.length + 1, knobs: [{ target: 'gainDb', depth: x.id === 'macro' ? -0.2 : 0.15 }] }) })), ...(copied ? [{ label: 'Paste', icon: 'put' as const, line: true, onPress: () => { const has = new Set(all.map((g) => g.id)); add({ ...copied!, knobs: copied!.knobs.filter((k) => has.has(k.target)) }); } }] : [])]
        : menu === 'from' && m ? [{ label: whole ? 'The whole song' : 'Itself', on: !m.from, onPress: () => change({ from: '' }) }, ...p.tracks.filter((x) => x.id !== id && x.type !== 'shared').map((x) => ({ label: x.name, dot: colorOfTrack(x), on: m.from === x.id, onPress: () => change({ from: x.id }) }))]
        : menu === 'knob' && m ? all.filter((g) => !m.knobs.some((k) => k.target === g.id)).map((g, i, list) => ({ label: g.group ? `${g.name}, ${g.group}` : g.name, line: i > 0 && g.group !== list[i - 1].group, onPress: () => change({ knobs: [...m.knobs, { target: g.id, depth: 0.25 }] }, 'Gave a movement another knob') })) : null} />
      {naming && m && <AskName title="Name of the movement" value={nameOf(m)} action="Save" onDone={(name) => { setNaming(false); if (name.trim()) change({ name: name.trim().slice(0, 40) }); }} onClose={() => setNaming(false)} />}
    </View>
  );
}
