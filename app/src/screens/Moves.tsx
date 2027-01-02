// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { memo, useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View, type ScrollViewInstance } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { blockSpan, blocksOf, changeBlock, clipsOf, dropBlock, findBlock, linksOf, movePoints, PATTERN, pullBlock, SPEEDS, speedName, WAVES } from '../blocks';
import { spread } from '../curves';
import { engine } from '../engine';
import type { AutoBlock, Movement, Project, Track } from '../format';
import { holderOf, movedKnobs, targetOf, targetsOf, valueOn, WHOLE, wholeOf } from '../lanes';
import { asBlocks, clipFor, keepBlock, putBlocks, putMove, READY_BLOCKS, sendBlock, toPoints, toTrackLine, turnBlock, type OwnBlock, type ReadyBlock, type Turn } from '../moves';
import { keepMoves, MOVE_GROUPS, MOVES, putMoves, type Move, type OwnMove, type Voice } from '../ready';
import { studio, useStudio } from '../studio';
import { Frost } from '../ui/frost';
import { Icon } from '../ui/icons';
import { AskName, Bare, Menu, MenuButton, Slider, Tap, Txt, u, type MenuItem } from '../ui/parts';
import { ReadyList } from '../ui/Ready';
import { useScreen } from '../ui/screen';
import { Sideways } from '../ui/swipe';
import { C, colorOfTrack } from '../ui/theme';

// Automation in blocks: what can be done with a chosen one, the panel that
// turns a movement while the song plays, and the list of ready ones.

const FLAT = { now: 0.5, place: (x: number) => x, value: (x: number) => x };
const faces = new Map<string, string>();
/** Two rounds of a movement, or the line of a ready one, as a small picture. */
function face(m: Movement | undefined, line: ReadyBlock['line'] | undefined, w: number, h: number): string {
  const key = JSON.stringify([m, line, w, h]), old = faces.get(key);
  if (old) return old;
  const long = 48000, pts = m ? movePoints({ ...m, beats: 1, depth: 0.95, from: 'around', smooth: Math.min(0.3, m.smooth) }, { from: 0, to: long * 2 }, FLAT, 60) : (line ?? []).map(([x, v, curve = 'linear', amount]) => ({ frame: Math.round(x * long * 2), value: 0.5 + v * 0.45, curve, ...(amount === undefined ? {} : { amount }) }));
  const even = spread(pts), n = 48, d = Array.from({ length: n + 1 }, (_, i) => `${i ? 'L' : 'M'}${((i / n) * w).toFixed(1)} ${(2 + (1 - valueOn(even, (i / n) * long * 2)) * (h - 4)).toFixed(1)}`).join('');
  faces.set(key, d);
  return d;
}
export const MoveFace = memo(function MoveFace({ move, line, color = C.white, w = 34, h = 18 }: { move?: Movement; line?: ReadyBlock['line']; color?: string; w?: number; h?: number }) {
  return <Svg width={w} height={h}><Path d={face(move, line, w, h)} stroke={color} strokeWidth={1.8} fill="none" strokeLinejoin="round" strokeLinecap="round" /></Svg>;
});
/** What a block is called on the lane. */
export const blockName = (b: AutoBlock): string => b.off ? 'Off' : b.move ? `${b.name ?? WAVES.find((w) => w.id === b.move!.wave)?.name ?? ''}, ${speedName(b.move.beats)}` : b.name ?? '';

// ---- Turning a movement ----
/** Takes the place of the controls while a movement is turned. Everything is heard at once. */
export function MoveTool() {
  const v = useStudio(), st = studio(), { wide } = useScreen(), id = v.turning, f = findBlock(v.project, id), was = useRef<Project | null>(null), [live, setLive] = useState<Movement | null>(null), sent = useRef(0), shapes = useRef<ScrollViewInstance>(null), speeds = useRef<ScrollViewInstance>(null), at = useRef({ shape: false, speed: false });
  // What is chosen stands in sight.
  const show = (list: React.RefObject<ScrollViewInstance | null>, x: number) => setTimeout(() => list.current?.scrollTo({ x: Math.max(0, x - 90), animated: false }), 0);
  useEffect(() => { was.current = st.view.project; }, [id]);
  const m = live ?? f?.block.move;
  useEffect(() => { if (!f) st.set({ turning: '' }); }, [!f]);
  if (!f || !m) return null;
  const color = colorOfTrack(f.track), g = targetOf(v.project, f.track, f.block.target), playing = v.mode === 'playing', side = f.block.target === 'pan', jumps = ['square', 'steps', 'random', 'pump'].includes(m.wave);
  const put = (x: Partial<Movement>, now = false) => { const next = { ...m, ...x }; if (now) { setLive(next); if (Date.now() - sent.current > 70) { sent.current = Date.now(); st.blocks(changeBlock(st.view.project, id, { move: next }), '', true); } return; } setLive(null); st.blocks(changeBlock(st.view.project, id, { move: next }), 'Changed a movement'); };
  const chip = (key: string, label: string, on: boolean, onPress: () => void, inner?: React.ReactNode) => <View key={key} onLayout={(e) => { const x = e.nativeEvent.layout.x, d = at.current; if (!on) return; if (!d.shape && WAVES.some((w) => w.id === key)) { d.shape = true; show(shapes, x); } else if (!d.speed && SPEEDS.some((q) => q.name === key)) { d.speed = true; show(speeds, x); } }}><Tap label={label} on={on} onPress={() => { engine.feel(); onPress(); }} style={[s.chip, on && { backgroundColor: color }]}>{inner ?? <Txt lines={1} style={{ fontSize: 13, fontWeight: '700', color: on ? C.ink : C.white }}>{label}</Txt>}</Tap></View>;
  const slide = (label: string, value: number, text: string, on: (x: number, now: boolean) => void, rest?: number) => <View style={s.slide}><Txt style={s.word}>{label}</Txt><View style={u.grow}><Slider label={label} value={value} rest={rest} color={color} text={text} onChange={(x) => on(x, true)} onDone={(x) => on(x, false)} /></View><Txt style={s.number}>{text}</Txt></View>;
  const steps = m.steps ?? PATTERN;
  return (
    <View style={s.box}><Frost of="song" corner={24} />
      <View style={s.top}>
        <Bare icon="x" label="Put it back" onPress={() => { const old = was.current && findBlock(was.current, id); if (old && old.block !== f.block) st.blocks(changeBlock(st.view.project, id, { move: old.block.move, points: old.block.points }), 'Put a movement back'); st.set({ turning: '' }); }} />
        <View style={{ flex: 1, alignItems: 'center' }}><Txt lines={1} style={{ fontSize: 15, fontWeight: '700' }}>{f.block.name ?? 'Movement'}</Txt><Txt lines={1} style={{ fontSize: 12, color: C.soft }}>{[g?.group, g?.name].filter(Boolean).join(', ')}</Txt></View>
        <Bare icon={playing ? 'stop' : 'play'} size={22} label={playing ? 'Stop' : 'Play'} onPress={st.toggle} />
        <Tap label="Done" onPress={() => { engine.feel('press'); st.set({ turning: '' }); }} style={[s.done, { backgroundColor: color }]}><Icon name="check" size={21} color={C.ink} /></Tap>
      </View>
      <ScrollView style={{ flexGrow: 0, maxHeight: wide ? 190 : 330 }} showsVerticalScrollIndicator={false}>
        <Sideways><ScrollView ref={shapes} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.row}>{WAVES.map((w) => chip(w.id, w.name, m.wave === w.id, () => put({ wave: w.id, ...(w.id === 'random' ? { seed: Math.floor(Math.random() * 1000) + 1 } : {}) }), <View style={{ alignItems: 'center', gap: 2 }}><MoveFace move={{ ...m, wave: w.id, grow: undefined, first: -1 }} color={m.wave === w.id ? C.ink : C.white} h={16} /><Txt style={{ fontSize: 11, fontWeight: '600', color: m.wave === w.id ? C.ink : C.soft }}>{w.name}</Txt></View>))}</ScrollView></Sideways>
        {m.wave === 'steps' && <View style={s.steps}>{steps.map((h, i) => <Tap key={i} label={`Step ${i + 1}: ${Math.round(h * 100)}%`} onPress={() => { engine.feel(); const up = [0, 0.35, 0.7, 1], next = up[(up.findIndex((x) => x >= h - 0.01) + 1) % 4]; put({ steps: steps.map((x, k) => (k === i ? next : x)) }); }} style={s.step}><View style={{ height: 4 + h * 30, borderRadius: 4, backgroundColor: h > 0 ? color : C.faint }} /></Tap>)}</View>}
        <Sideways><ScrollView ref={speeds} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.row}>{SPEEDS.map((x) => chip(x.name, x.name, speedName(m.beats) === x.name, () => put({ beats: x.beats })))}</ScrollView></Sideways>
        {slide('Depth', m.depth, `${Math.round(m.depth * 100)}%`, (x, now) => put({ depth: Math.round(Math.max(0.02, x) * 100) / 100 }, now))}
        {jumps && slide(m.wave === 'pump' ? 'Shape' : 'Softer', m.smooth, `${Math.round(m.smooth * 100)}%`, (x, now) => put({ smooth: Math.round(x * 100) / 100 }, now))}
        <View style={s.last}>
          {chip('first', side ? (m.first > 0 ? 'Right first' : 'Left first') : m.first > 0 ? 'High first' : 'Low first', false, () => put({ first: m.first > 0 ? -1 : 1 }))}
          {chip('from', m.from === 'around' ? 'Both ways' : m.from === 'below' ? (side ? 'Only left' : 'Only down') : side ? 'Only right' : 'Only up', false, () => put({ from: m.from === 'around' ? 'below' : m.from === 'below' ? 'above' : 'around' }))}
          {chip('grow', !m.grow ? 'Even' : m.grow > 0 ? 'Grows' : 'Dies away', false, () => put({ grow: !m.grow ? 1 : m.grow > 0 ? -1 : undefined }))}
        </View>
      </ScrollView>
    </View>
  );
}

// ---- The ready ones ----
type Item = (ReadyBlock | Move) & { id: string; own?: boolean };
/** All ready movements, over the song or over the page of Automation. */
export function MovesSheet() {
  const v = useStudio(), st = studio(), p = v.project, [id, setId] = useState(v.moving), t = (id ? holderOf(p, id) : undefined) ?? p.tracks[0], sung = useRef(new Map<string, Voice>()), region = useRef(v.regionId), chosen = useRef(v.block), made = useRef(''), all = clipsOf(t), [every, setEvery] = useState(false), wide = useRef(false), last = useRef<Item | null>(null);
  useEffect(() => { if (t && t.id !== WHOLE) void st.voice(t.id).then((x) => sung.current.set(t.id, x)); }, [t?.id, t?.clips]);
  if (!t) return null;
  const color = colorOfTrack(t), whole = t.id === WHOLE, lie = t.type === 'audio' && !whole;
  const items: Item[] = [...(lie ? READY_BLOCKS : []), ...MOVES.filter((m) => !whole || m.group === 'Volume')].sort((a, b) => MOVE_GROUPS.indexOf(a.group as never) - MOVE_GROUPS.indexOf(b.group as never));
  const put = (q: Project, x: Item): Project | string => {
    const now = holderOf(q, t.id);
    made.current = '';
    if (!now) return q;
    const old = chosen.current ? findBlock(q, chosen.current) : null, here = old?.track.id === t.id ? old.block.clip : clipFor(now, region.current, st.clock.position);
    if ('make' in x) return x.data ? asBlocks({ t: now }, putMoves(q, t.id, x.data)) : putMove({ p: q, t: now, at: st.clock.position, voice: sung.current.get(t.id) ?? { lines: [] } }, x);
    const r = putBlocks(q, t.id, wide.current ? all.map((c) => c.id) : [here], x);
    if (typeof r === 'string') return r;
    made.current = r.ids[wide.current ? Math.max(0, all.findIndex((c) => c.id === here)) : 0];
    return r.project;
  };
  const pick = (x: Item) => { last.current = x; for (const b of made.current ? [findBlock(st.view.project, made.current)] : []) if (b) st.showLine(t.id, b.block.target); if (!made.current) for (const b of holderOf(st.view.project, t.id)?.blocks ?? []) if (!p.tracks.some((y) => y.blocks?.some((z) => z.id === b.id))) st.showLine(t.id, b.target); };
  const scope = (on: boolean) => { engine.feel(); wide.current = on; setEvery(on); const x = last.current; if (x && st.tryOut((q) => put(q, x))) pick(x); };
  return <ReadyList<Item> key={t.id} kind="moves" title={`Movements for ${t.name}`} color={color} items={items} groups={MOVE_GROUPS} what="Chose a movement" put={put} after={pick}
    above={<View style={{ paddingBottom: 8 }}><Sideways><ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 7, paddingHorizontal: 12 }}>
      {[...p.tracks, wholeOf(p)].map((x) => { const lit = x.id === t.id; return <Tap key={x.id} label={`Movements for ${x.name}`} on={lit} onPress={() => { if (lit) return; engine.feel(); region.current = ''; chosen.current = ''; last.current = null; setId(x.id); }} style={[s.pill, lit && { backgroundColor: colorOfTrack(x) }]}><Txt lines={1} style={{ fontSize: 13, fontWeight: '600', color: lit ? C.ink : C.white }}>{x.name}</Txt></Tap>; })}</ScrollView></Sideways>
      {lie && all.length > 1 && <View style={{ flexDirection: 'row', gap: 7, paddingHorizontal: 12, paddingTop: 8 }}>{([[false, 'This clip'], [true, `All ${all.length} clips`]] as const).map(([x, name]) => <Tap key={name} label={name} on={every === x} onPress={() => scope(x)} style={[s.pill, every === x && { backgroundColor: C.white }]}><Txt style={{ fontSize: 13, fontWeight: '600', color: every === x ? C.ink : C.white }}>{name}</Txt></Tap>)}</View>}</View>}
    face={(x, lit) => <View style={{ width: 36, alignItems: 'center' }}>{'make' in x ? <Icon name="curve" size={18} color={lit ? C.ink : C.soft} /> : <MoveFace move={x.move} line={x.line} color={lit ? C.ink : color} />}</View>}
    own={(o) => ('lanes' in (o.data as object) ? { ...MOVES[0], id: o.id, name: o.name, note: 'A whole line', group: 'Mine', own: true, data: o.data as OwnMove } : { ...(o.data as OwnBlock), id: o.id, name: o.name, note: '', group: 'Mine', words: '', own: true })}
    mine={() => { const b = made.current || chosen.current; if (b) return keepBlock(st.view.project, b); const q = movedKnobs(holderOf(st.view.project, t.id)!).reduce((x, k) => toTrackLine(x, t.id, k), st.view.project); return keepMoves(q, holderOf(q, t.id)!); }}
    onClose={() => { const b = made.current && findBlock(st.view.project, made.current), onPage = st.view.page === 'automation'; st.set({ moving: '', ...(b ? { trackId: t.id, ...(onPage ? {} : { tab: 'tracks' as const, panel: '' as const, mixer: false }), block: b.block.id, turning: b.block.move ? b.block.id : '' } : {}) }); }} />;
}

// ---- What can be done with a chosen block ----
export function BlockTools({ top }: { top: (trackId: string, target: string) => number | null }) {
  const v = useStudio(), st = studio(), [more, setMore] = useState(''), [naming, setNaming] = useState(false), f = v.block ? findBlock(v.project, v.block) : null, y = f ? top(f.track.id, f.block.target) : null, g = f ? targetOf(v.project, f.track, f.block.target) : undefined, s1 = f ? blockSpan(f.track, f.block) : null;
  if (!f || y === null || !g || !s1 || v.turning || v.moving) return null;
  const b = f.block, t = f.track, p = v.project, color = colorOfTrack(t), clip = clipsOf(t).find((c) => c.id === b.clip)!, links = linksOf(p, b), turn = (how: Turn) => () => st.blocks(turnBlock(st.view.project, b.id, how), 'Shaped automation');
  const send = (track: Track, target = '') => { const r = sendBlock(st.view.project, b.id, track.id, target); if (typeof r === 'string') { st.say(r); return; } const to = findBlock(r.project, r.id)!; engine.feel('press'); st.blocks(r.project, 'Sent automation on'); st.showLine(track.id, to.block.target); st.set({ trackId: track.id, block: r.id }); };
  const others = p.tracks.filter((x) => x.id !== t.id && x.type === 'audio' && clipsOf(x).length), knobs = targetsOf(p, t).filter((x) => x.id !== b.target), groups = [...new Set(knobs.map((x) => x.group).filter(Boolean))];
  const pages: Record<string, MenuItem[]> = {
    main: [
      { label: b.move ? 'Choose another movement' : 'Choose a movement', icon: 'cWave', more: true, onPress: () => st.set({ moving: t.id }) },
      ...(b.move ? [{ label: 'Open as points', icon: 'curve' as const, note: 'To change them one by one', onPress: () => st.blocks(toPoints(st.view.project, b.id), 'Opened a movement as points') }] : [{ label: 'Shape', icon: 'cSmooth' as const, more: true, onPress: () => setMore('shape') }]),
      ...(b.move ? [{ label: 'Flip, stronger, calmer', icon: 'cSmooth' as const, more: true, onPress: () => setMore('shape') }] : []),
      { label: 'Send to', icon: 'share', more: true, line: true, onPress: () => setMore('send') },
      { label: 'Linked copy', icon: 'layers', note: 'Both change together', onPress: () => st.againBlock(true) },
      ...(links > 1 ? [{ label: 'Let go of the others', icon: 'split' as const, value: `${links}`, onPress: () => st.blocks(changeBlock(st.view.project, b.id, { link: undefined }), 'Unlinked automation') }] : []),
      ...(s1.to < clip.to - 480 && !b.move ? [{ label: 'Repeat to the end of the clip', icon: 'loop' as const, onPress: () => st.blocks(pullBlock(st.view.project, b.id, s1.from, clip.to, true), 'Repeated automation') }] : []),
      ...(s1.to < clip.to - 480 || s1.from > clip.from + 480 ? [{ label: 'As long as the clip', icon: 'stretch' as const, onPress: () => st.blocks(pullBlock(st.view.project, b.id, clip.from, clip.to), 'Pulled automation') }] : []),
      { label: b.off ? 'Switch on' : 'Switch off', icon: 'pause', line: true, onPress: () => st.blocks(changeBlock(st.view.project, b.id, { off: b.off ? undefined : true }), b.off ? 'Switched automation on' : 'Switched automation off') },
      { label: 'Save as mine', icon: 'star', disabled: !keepBlock(p, b.id), onPress: () => setNaming(true) },
      { label: 'Delete', icon: 'trash', danger: true, line: true, onPress: st.deleteBlock },
    ],
    shape: [{ label: 'Flip', icon: 'normal', note: 'High becomes low', stay: true, onPress: turn('flip') }, { label: 'Backwards', icon: 'reverse', stay: true, onPress: turn('back') }, { label: 'Stronger', icon: 'plus', stay: true, disabled: g.step, onPress: turn('stronger') }, { label: 'Calmer', icon: 'minus', stay: true, disabled: g.step, onPress: turn('calmer') }, ...(b.move ? [] : [{ label: 'Stretch over the block', icon: 'stretch' as const, onPress: turn('fill') }, { label: 'Fewer points', icon: 'curve' as const, disabled: b.points.length < 3, onPress: turn('thin') }])],
    send: [...knobs.filter((x) => !x.group).map((x): MenuItem => ({ label: x.name, onPress: () => send(t, x.id) })), ...groups.map((x, i): MenuItem => ({ label: x, more: true, line: i === 0, onPress: () => setMore(`g/${x}`) })), ...others.map((x, i): MenuItem => ({ label: x.name, dot: colorOfTrack(x), line: i === 0, onPress: () => send(x) }))],
  };
  const list = !more ? null : more.startsWith('g/') ? knobs.filter((x) => x.group === more.slice(2)).map((x): MenuItem => ({ label: x.name, onPress: () => send(t, x.id) })) : pages[more];
  return <>
    <View style={[s.tools, { top: y }]}><Frost of={v.page ? 'lines' : 'tracks'} corner={22} />
      {b.move && <Bare icon="tune" color={color} label="Turn this movement" onPress={() => { engine.feel(); st.set({ turning: b.id }); }} />}
      <Bare icon="split" label="Split automation at the line" onPress={st.splitBlock} />
      <Bare icon="trash" label="Delete automation" onPress={st.deleteBlock} />
      <Bare icon="copy" label="Copy automation" onPress={st.copyBlock} />
      {st.blockCopied && st.blockCopied.block.id !== b.id && <Bare icon="put" label="Paste automation at the line" color={C.brand} onPress={() => st.pasteBlock(t.id, b.target)} />}
      <Bare icon="dup" label="Duplicate automation" onPress={() => st.againBlock()} />
      <MenuButton label="More for this automation" onPress={() => setMore('main')} style={[u.bare, { backgroundColor: C.chip, width: 38, height: 38, marginHorizontal: 2 }]}><Icon name="chev" /></MenuButton>
    </View>
    <Menu key={more} pop color={color} title={more === 'send' ? 'Send to' : more === 'shape' ? 'Shape' : more.startsWith('g/') ? more.slice(2) : g.name} onClose={() => setMore('')} items={list} />
    <AskName title="Name your movement" action="Save" value={naming ? b.name ?? '' : null} onClose={() => setNaming(false)} onDone={(x) => { const own = keepBlock(st.view.project, b.id); if (own) st.saveOwn('moves', x, own); }} />
  </>;
}
/** What the name of a line offers for the blocks on it. */
export function laneItems(t: Track, target: string): MenuItem[] {
  const st = studio(), here = blocksOf(t, target), lines = t.automation.some((l) => l.target === target && l.points.length);
  if (t.type !== 'audio') return [];
  return [{ label: 'Movements', icon: 'cWave', more: true, line: true, onPress: () => st.set({ moving: t.id }) },
    ...(st.blockCopied ? [{ label: 'Paste automation at the line', icon: 'put' as const, onPress: () => st.pasteBlock(t.id, target) }] : []),
    ...(lines && clipsOf(t).length ? [{ label: 'Turn into blocks', icon: 'blocks' as const, note: 'One under every clip', onPress: () => st.asBlocks(t.id, target) }] : []),
    ...(here.length ? [{ label: 'One line for the track', icon: 'cLinear' as const, note: 'It stays when clips move', onPress: () => st.asLine(t.id, target) }] : [])];
}
export const clearBlocks = (p: Project, t: Track, target: string): Project => blocksOf(t, target).reduce((q, b) => dropBlock(q, b.id), p);


const s = StyleSheet.create({
  box: { borderRadius: 24, marginHorizontal: 6, marginBottom: 4, paddingBottom: 8, overflow: 'hidden' }, top: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, height: 52 }, done: { width: 40, height: 40, borderRadius: 20, marginHorizontal: 4, alignItems: 'center', justifyContent: 'center' },
  row: { gap: 6, paddingHorizontal: 12, paddingBottom: 8 }, chip: { minWidth: 46, minHeight: 36, borderRadius: 12, paddingHorizontal: 11, paddingVertical: 5, alignItems: 'center', justifyContent: 'center', backgroundColor: C.chip },
  slide: { height: 42, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16 }, word: { width: 52, fontSize: 13, fontWeight: '600' }, number: { width: 42, fontSize: 13, fontWeight: '700', textAlign: 'right', fontVariant: ['tabular-nums'] }, last: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingHorizontal: 12, paddingTop: 6 },
  steps: { height: 46, flexDirection: 'row', gap: 5, paddingHorizontal: 14, paddingBottom: 8 }, step: { flex: 1, justifyContent: 'flex-end', borderRadius: 6, backgroundColor: C.chip, paddingHorizontal: 3, paddingBottom: 2 },
  pill: { height: 32, maxWidth: 150, borderRadius: 16, paddingHorizontal: 13, justifyContent: 'center', backgroundColor: C.chip }, tools: { position: 'absolute', right: 10, flexDirection: 'row', borderRadius: 22, paddingHorizontal: 4, height: 44, alignItems: 'center' },
});
