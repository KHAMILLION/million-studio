// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, View } from 'react-native';

import { framesPerBeat } from '../edit';
import { engine } from '../engine';
import { beatsPerBar } from '../format';
import { assetOfClip, opened, pickSound, putPart } from '../making';
import { BEAT_GROUPS, beatNotes, BEATS, DRUMS, inOrder, KITS, MOST_PART_BARS, newPart, PAD0, PADS, padZone, setBars, setStep, stepNotes, ZONE, type Part, type PNote, type ReadyBeat, type ZoneSpec } from '../parts';
import { studio, useStudio } from '../studio';
import { placeName } from '../trail';
import { Pads, useHands, useRound } from '../ui/hands';
import { Footed } from '../ui/Footed';
import { useKept } from '../ui/keep';
import { anchorAt, Bare, Menu, MenuButton, Tap, Txt, u } from '../ui/parts';
import { Icon } from '../ui/icons';
import { Ready } from '../ui/Ready';
import { both, Foot, Head, Row, side, Small, t as q, ToolTop } from '../ui/tool';
import { useScreen } from '../ui/screen';
import { C, colorOfTrack } from '../ui/theme';
import { Num } from '../ui/Num';
import { findRegion } from '../edit';

// Drum machine: a row of steps for every pad, or sixteen pads for the fingers.
// The beat goes round in the engine, so every change is heard at once.

const volume = { place: (n: number) => (n + 36) / 48, value: (x: number) => Math.round((x * 48 - 36) * 2) / 2 }, pan = both(100, 5), tune = both(24), tone = both(100, 5), ms = (x: number) => Math.round(30 * (3000 / 30) ** x), fromMs = (n: number) => Math.log(Math.max(30, n) / 30) / Math.log(100);

/** One row: taps turn a step on and off, a finger that is pulled along paints, and a held one opens the menu. */
const Steps = memo(function Steps({ name, pad, notes, from, per, color, at, on, onStep, onHold, onName }: { name: string; pad: number; /** A sign for the notes of this row, so only changed rows are drawn again. */ sign: string; notes: PNote[]; from: number; per: number; color: string; at: number; on: boolean; onStep: (pad: number, step: number, on: boolean) => void; onHold: (pad: number, step: number, x: number, y: number) => void; onName: (pad: number) => void }) {
  const width = useRef(1), act = useRef({ notes, from, per, onStep }), paint = useRef({ to: true, last: -1 }); act.current = { notes, from, per, onStep };
  const lit = (s: number) => act.current.notes.filter((n) => Math.floor(n.at * 4 + 0.02) === act.current.from + s);
  const left = useRef(0), pull = useRef(PanResponder.create({
    onMoveShouldSetPanResponderCapture: (_e, g) => Math.abs(g.dx) > 9 && Math.abs(g.dx) > Math.abs(g.dy) * 1.6, onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: (_e, g) => { const s = Math.floor(((g.x0 - left.current) / width.current) * act.current.per); paint.current = { to: !lit(s).length, last: -1 }; go(g.x0); },
    onPanResponderMove: (_e, g) => go(g.moveX),
  })).current, box = useRef<React.ComponentRef<typeof View>>(null);
  const go = (x: number) => { const a = act.current, s = Math.floor(((x - left.current) / width.current) * a.per); if (s < 0 || s >= a.per || s === paint.current.last) return; paint.current.last = s; if (!!lit(s).length !== paint.current.to) { engine.feel(); a.onStep(pad, a.from + s, paint.current.to); } };
  return <View style={{ flexDirection: 'row', alignItems: 'center', height: 32 }}>
    <Tap label={`Sound ${name}`} on={on} onPress={() => onName(pad)} style={{ width: 66, height: 28, justifyContent: 'center', paddingLeft: 2 }}><Txt lines={1} style={{ fontSize: 11.5, fontWeight: '700', color: on ? C.white : C.soft }}>{name}</Txt></Tap>
    <View ref={box} collapsable={false} {...pull.panHandlers} onLayout={(e) => { width.current = e.nativeEvent.layout.width; box.current?.measureInWindow((x) => { left.current = x; }); }} style={{ flex: 1, flexDirection: 'row', gap: 2 }}>{Array.from({ length: per }, (_, s) => { const list = lit(s), n = list[0], here = at === from + s; return <Tap key={s} label={`${name}, step ${s + 1}${n ? '' : ', empty'}`} on={!!n} onPress={() => { engine.feel(); onStep(pad, from + s, !n); }} onLongPress={(x, y) => onHold(pad, from + s, x, y)} style={{ flex: 1, height: 28, borderRadius: 5, marginLeft: s && s % 4 === 0 ? 3 : 0, overflow: 'hidden', backgroundColor: here ? '#5B625A' : s % 8 < 4 ? '#20241F' : '#161916', justifyContent: 'flex-end' }}>{n && <View style={{ height: `${Math.round(30 + n.vel * 70)}%`, borderRadius: 5, backgroundColor: color, opacity: here ? 1 : 0.45 + n.vel * 0.5, alignItems: 'center', justifyContent: 'center' }}>{list.length > 1 && <Txt style={{ fontSize: 9, fontWeight: '800', color: C.ink }}>{list.length}</Txt>}</View>}</Tap>; })}</View>
  </View>;
}, (a, b) => a.sign === b.sign && a.from === b.from && a.per === b.per && a.color === b.color && a.on === b.on && a.name === b.name && (a.at === b.at || ((a.at < a.from || a.at >= a.from + a.per) && (b.at < b.from || b.at >= b.from + b.per))));

export function DrumsPage() {
  const v = useStudio(), st = studio(), p = v.project, { wide, width } = useScreen(), beats = beatsPerBar(p), [kept, keep] = useKept<{ clip: string; part: Part } | null>('drums/now', null), past = useRef<Part[]>([]), [, draw] = useState(0);
  useEffect(() => {
    const id = opened.id; opened.id = ''; const part = id ? assetOfClip(p, id)?.part : undefined;
    if (part) keep({ clip: id, part }); else if (!kept) { const x = BEATS[0]; keep({ clip: '', part: { ...newPart(p, KITS.find((k) => k.id === x.kit)!.ins, beatNotes(x, 2, beats), 2), swing: x.swing } }); }
  }, []);
  const part = kept?.part ?? newPart(p, KITS[0].ins), into = kept && findRegion(p, kept.clip) ? kept.clip : '', [view, setView] = useKept<'steps' | 'pads'>('drums/view', 'steps'), [barAt, setBarAt] = useKept<number>('drums/bar', 0), [pad, setPad] = useKept<number>('drums/pad', 0), [all, setAll] = useKept<boolean>('drums/all', false), [on, setOn] = useState(false), [writing, setWriting] = useState(false), [menu, setMenu] = useState<{ pad: number; step: number } | 'kit' | 'sound' | 'more' | 'bar' | null>(null), old = useRef<Part | null>(null), [lights, setLights] = useState<Set<number>>(new Set());
  const change = (x: Part | Partial<Part>, quiet = false) => { if (!quiet) { past.current = [...past.current.slice(-40), part]; draw((n) => n + 1); } keep({ clip: kept?.clip ?? '', part: { ...part, ...x } }); }, zones = part.ins.zones ?? [], zoneOf = (i: number) => zones.find((z) => z.low === PAD0 + i), zone = zoneOf(pad), per = part.beats * 4, bar = Math.min(barAt, part.bars - 1), color = into ? colorOfTrack(findRegion(p, into)!.track) : C.brand, busy = v.mode === 'recording' || !!v.busy;
  const setZone = (x: Partial<ZoneSpec>, i = pad) => change({ ins: { ...part.ins, zones: zones.map((z) => (z.low === PAD0 + i ? { ...z, ...x } : z)) } });
  useHands(part.ins, undefined, undefined, into ? findRegion(p, into)!.track.id : '');
  const start = into ? findRegion(p, into)!.region.start : 0, at = useRound(part, on, start), step = at < 0 ? -1 : Math.floor(at * 4 + 0.01), hit = (i: number) => { setPad(i); if (writing && at >= 0) { const one = framesPerBeat(p), long = part.bars * part.beats, now = Math.max(0, engine.loopAt()) / one - (0.045 * 48000) / one, s = Math.round(((now % long) + long) % long * 4) % (long * 4); change(setStep(part, PAD0 + i, s, 0.85)); } };
  // The pads light up with the beat. The bar that is seen stays: it would be gone under the finger.
  useEffect(() => { if (step < 0) { setLights(new Set()); return; } if (view === 'pads') setLights(new Set(part.notes.filter((n) => Math.floor(n.at * 4 + 0.02) === step).map((n) => n.note - PAD0))); }, [step]);
  const used = useMemo(() => new Set(part.notes.map((n) => n.note - PAD0)), [part.notes]), rows = Array.from({ length: PADS }, (_, i) => i).filter((i) => zoneOf(i) && (all || used.has(i) || i < 5 || i === pad)), signs = useMemo(() => { const m = new Map<number, PNote[]>(); for (const n of part.notes) { const i = n.note - PAD0; m.set(i, [...(m.get(i) ?? []), n]); } return m; }, [part.notes]);
  const put = (i: number, s: number, x: boolean) => { const now = latest.current; keep({ ...now.kept, part: setStep(now.part, PAD0 + i, s, x ? 0.8 : 0) }); past.current = [...past.current.slice(-40), now.part]; now.part = setStep(now.part, PAD0 + i, s, x ? 0.8 : 0); }, latest = useRef({ part, kept: { clip: kept?.clip ?? '' } }); latest.current = { part, kept: { clip: kept?.clip ?? '' } };
  const cell = menu && typeof menu === 'object' ? menu : null, now = cell ? stepNotes(part, PAD0 + cell.pad, cell.step) : [], setNow = (vel: number, times = Math.max(1, now.length)) => change(setStep(part, PAD0 + cell!.pad, cell!.step, vel, times));
  const ready = (x: ReadyBeat) => { if (x.part) { change(x.part, true); return; } const k = KITS.find((y) => y.id === x.kit)!, same = old.current?.ins.preset && KITS.some((y) => y.id === old.current!.ins.preset) ? k.ins : k.ins; change({ ins: same, notes: beatNotes(x, old.current?.bars ?? part.bars, part.beats), swing: x.swing }, true); setOn(true); };
  const foot = <Foot heard={on} listen={() => setOn(!on)} listenName="Play" go={into ? 'Change it' : 'Put in the song'} goIcon={into ? 'check' : 'put'} disabled={busy} onGo={() => void putPart(part, into).then((id) => { if (id) { setOn(false); keep({ clip: id, part }); } })} more={<MenuButton label="More" onPress={() => setMenu('more')} style={[q.aside, wide && { width: 36, height: 36 }]}><Icon name="more" size={18} /></MenuButton>} />;
  return (
    <View style={u.grow}>
      <ToolTop title={width < 400 && !wide ? 'Drums' : 'Drum machine'} help="drums" foot={foot}><Ready kind="beats" title="Drum machine" color={color} items={BEATS} groups={BEAT_GROUPS} disabled={busy} play={{ on, toggle: () => setOn(!on) }} begin={() => { old.current = part; }} run={ready} drop={() => { if (old.current) change(old.current, true); }}
        own={(o) => ({ ...BEATS[0], id: o.id, name: o.name, note: '', group: 'Mine', own: true, part: o.data as Part })} mine={() => (zones.some((z) => z.asset) ? null : part)} /></ToolTop>
      <View style={[side, { flexDirection: 'row', alignItems: 'center', gap: 6, height: 40 }]}>
        <MenuButton label="Kit" onPress={() => setMenu('kit')} style={[q.chip, { paddingHorizontal: 12, gap: 6 }]}><Icon name="pads" size={15} /><Txt lines={1} style={{ fontSize: 13, fontWeight: '700', maxWidth: 104 }}>{part.ins.name}</Txt><Icon name="chev" size={11} color={C.soft} /></MenuButton><View style={u.grow} />
        <Bare icon="undo" size={18} label="Undo in the beat" disabled={!past.current.length} onPress={() => { const was = past.current.pop(); if (was) keep({ clip: kept?.clip ?? '', part: was }); draw((n) => n + 1); }} />
        <View style={{ flexDirection: 'row', height: 34, borderRadius: 17, backgroundColor: C.chip, padding: 3 }}>{([['steps', 'Steps'], ['pads', 'Pads']] as const).map(([id, name]) => <Tap key={id} label={name} on={view === id} onPress={() => { engine.feel(); setView(id); }} style={{ paddingHorizontal: 13, borderRadius: 14, justifyContent: 'center', backgroundColor: view === id ? C.white : 'transparent' }}><Txt style={{ fontSize: 12.5, fontWeight: '700', color: view === id ? C.black : C.white }}>{name}</Txt></Tap>)}</View>
      </View>
      <Footed foot={!wide && foot} id={placeName(v)} style={u.grow} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingTop: 4, paddingBottom: 18, gap: 14 }}>
        <View style={[side, { flexDirection: 'row', alignItems: 'center', gap: 5 }]}>{Array.from({ length: Math.min(part.bars, 8) }, (_, i) => i + Math.floor(bar / 8) * 8).filter((i) => i < part.bars).map((i) => <Tap key={i} label={`Bar ${i + 1}`} on={i === bar} onPress={() => { engine.feel(); setBarAt(i); }} onLongPress={(x, y) => { setBarAt(i); anchorAt(x, y); setMenu('bar'); }} style={{ flex: 1, height: 28, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: i === bar ? C.white : C.chip }}><Txt style={{ fontSize: 12, fontWeight: '700', color: i === bar ? C.black : C.white }}>{i + 1}</Txt>{step >= 0 && Math.floor(step / per) === i && <View style={{ position: 'absolute', bottom: 3, width: 14, height: 3, borderRadius: 2, backgroundColor: i === bar ? '#2E7D00' : C.brand }} />}</Tap>)}<Bare icon="minus" size={15} label="One bar less" disabled={part.bars < 2} onPress={() => change(setBars(part, part.bars - 1))} /><Bare icon="plus" size={15} label="One bar more" disabled={part.bars >= MOST_PART_BARS} onPress={() => change(setBars(part, part.bars + 1))} /></View>
        {view === 'steps' ? <View style={side}>{rows.map((i) => { const list = signs.get(i) ?? []; return <Steps key={i} name={zoneOf(i)!.name} pad={i} notes={list} sign={list.map((n) => `${n.at},${n.vel}`).join()} from={bar * per} per={per} color={color} at={step} on={i === pad} onStep={put} onHold={(a, s, x, y) => { setPad(a); anchorAt(x, y); setMenu({ pad: a, step: s }); }} onName={(a) => { engine.feel(); setPad(a); engine.press(PAD0 + a, 0.9); }} />; })}
          <View style={{ flexDirection: 'row', marginTop: 8 }}><Small name={all ? 'Only the used ones' : 'All 16 sounds'} onPress={() => setAll(!all)} /></View></View>
          : <View style={[side, { gap: 10 }]}><Pads names={Array.from({ length: PADS }, (_, i) => zoneOf(i)?.name ?? null)} first={PAD0} color={color} height={wide ? 132 : 268} cols={wide ? 8 : 4} chosen={pad} lights={lights} onPress={hit} /><View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}><Small icon="mic" name={writing ? 'Writing what you play' : 'Write what I play'} on={writing} onPress={() => { setWriting(!writing); if (!writing) setOn(true); }} /><Txt style={{ flex: 1, fontSize: 12, color: C.soft }}>{writing ? 'Every hit lands on the nearest step' : ''}</Txt></View></View>}
        {zone && <View style={[side, q.card]}><Head name={zone.name}><Small icon="folder" name="Other sound" onPress={() => setMenu('sound')} /><Small icon="reverse" name="Back" label="Backwards" on={zone.reverse} onPress={() => setZone({ reverse: !zone.reverse })} /></Head>
          <Row name="Tuning" color={color} value={tune.place(zone.tune)} rest={0.5} show={(x) => { const n = tune.value(x); return n > 0 ? `+${n}` : String(n); }} text={(x) => String(tune.value(x))} read={tune.read} onDone={(x) => setZone({ tune: tune.value(x) })} />
          <Row name="Volume" color={color} value={volume.place(zone.gainDb)} rest={0.75} show={(x) => volume.value(x).toFixed(1)} text={(x) => volume.value(x).toFixed(1)} read={volume.place} onDone={(x) => setZone({ gainDb: volume.value(x) })} />
          <Row name="Left, right" color={color} value={pan.place(zone.pan * 100)} rest={0.5} show={(x) => { const n = pan.value(x); return n ? `${Math.abs(n)} ${n < 0 ? 'L' : 'R'}` : 'Middle'; }} text={(x) => String(pan.value(x))} read={pan.read} onDone={(x) => setZone({ pan: pan.value(x) / 100 })} />
          <Row name="Length" color={color} value={zone.hold ? fromMs(zone.hold) : 1} rest={1} show={(x) => (x > 0.995 ? 'Whole' : `${ms(x)} ms`)} text={(x) => String(ms(x))} read={fromMs} onDone={(x) => setZone({ hold: x > 0.995 ? 0 : ms(x) })} />
          <Row name="Tone" note="Left is darker, right thinner" color={color} value={tone.place(zone.tone * 100)} rest={0.5} show={(x) => { const n = tone.value(x); return n ? `${n < 0 ? 'Dark' : 'Thin'} ${Math.abs(n)}` : 'Even'; }} text={(x) => String(tone.value(x))} read={tone.read} onDone={(x) => setZone({ tone: tone.value(x) / 100 })} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><Txt style={{ fontSize: 13.5, fontWeight: '600', flex: 1 }}>Cuts off others of group</Txt>{[0, 1, 2, 3].map((n) => <Small key={n} name={n ? String(n) : 'None'} label={n ? `Group ${n}` : 'No group'} on={zone.choke === n} onPress={() => setZone({ choke: n })} />)}</View>
        </View>}
        <View style={[side, q.card]}><Head name="Feel" />
          <Row name="Swing" note="Every second sixteenth comes later" color={color} value={part.swing} rest={0} show={(x) => `${Math.round(x * 100)}%`} onDone={(swing) => change({ swing })} />
          <Row name="Human" note="A little beside the beat, and not all equally loud" color={color} value={part.human} rest={0} show={(x) => `${Math.round(x * 100)}%`} onDone={(human) => change({ human })} />
          <View style={{ flexDirection: 'row', alignItems: 'center' }}><Txt style={{ fontSize: 13.5, fontWeight: '600', flex: 1 }}>Times over in the song</Txt><Bare icon="minus" size={16} label="Fewer times" disabled={part.over < 2} onPress={() => change({ over: part.over - 1 })} /><Num name="Times over" show={String(part.over)} text={String(part.over)} onSet={(n) => change({ over: Math.max(1, Math.min(32, Math.round(n))) })} style={{ width: 30, alignItems: 'center' }} /><Bare icon="plus" size={16} label="More times" disabled={part.over >= 32} onPress={() => change({ over: part.over + 1 })} /></View>
        </View>
      </Footed>
      <Menu pop color={color} title={cell ? `${zoneOf(cell.pad)?.name}, step ${(cell.step % per) + 1}` : menu === 'bar' ? `Bar ${bar + 1}` : undefined} onClose={() => setMenu(null)} items={cell ? [
        { label: 'Soft', on: now[0]?.vel <= 0.5, onPress: () => setNow(0.42) }, { label: 'Normal', on: now[0]?.vel > 0.5 && now[0]?.vel < 0.95, onPress: () => setNow(0.8) }, { label: 'Loud', on: now[0]?.vel >= 0.95, onPress: () => setNow(1) },
        ...[2, 3, 4].map((n, i) => ({ label: `${n} times quickly`, icon: 'loop' as const, line: i === 0, on: now.length === n, onPress: () => setNow(now[0]?.vel ?? 0.8, now.length === n ? 1 : n) })), { label: 'Take it out', icon: 'trash', line: true, disabled: !now.length, onPress: () => setNow(0) },
      ] : menu === 'kit' ? KITS.map((k) => ({ label: k.name, note: k.note, on: part.ins.preset === k.id, onPress: () => change({ ins: k.ins }) })) : menu === 'bar' ? [
        { label: 'Copy to the next bar', icon: 'dup', disabled: bar >= part.bars - 1, onPress: () => { const from = bar * part.beats, to = from + part.beats; change({ notes: inOrder([...part.notes.filter((n) => n.at < to || n.at >= to + part.beats), ...part.notes.filter((n) => n.at >= from && n.at < to).map((n) => ({ ...n, at: n.at + part.beats }))]) }); setBarAt(bar + 1); } },
        { label: 'Copy to all bars', icon: 'copy', disabled: part.bars < 2, onPress: () => { const from = bar * part.beats, own = part.notes.filter((n) => n.at >= from && n.at < from + part.beats); change({ notes: inOrder(Array.from({ length: part.bars }, (_, i) => own.map((n) => ({ ...n, at: n.at - from + i * part.beats }))).flat()) }); } }, { label: 'Empty this bar', icon: 'trash', line: true, onPress: () => { const from = bar * part.beats; change({ notes: part.notes.filter((n) => n.at < from || n.at >= from + part.beats) }); } },
      ] : menu === 'more' ? [
        { label: 'Open in the piano roll', icon: 'keys', onPress: () => { setOn(false); if (into) { opened.id = into; } st.set({ page: 'roll' }); }, disabled: !into, note: into ? undefined : 'Put it in the song first' }, { label: 'Put it in as a new clip', icon: 'put', disabled: !into, onPress: () => void putPart(part).then((id) => { if (id) keep({ clip: id, part }); }) },
        { label: 'Empty all steps', icon: 'trash', line: true, onPress: () => change({ notes: [] }) }, { label: 'Begin a new one', icon: 'plus', onPress: () => { keep({ clip: '', part: { ...newPart(p, part.ins, [], 2) } }); past.current = []; } },
      ] : null} />
      <Menu onClose={() => setMenu(null)} title={`Sound for pad ${pad + 1}`} items={menu === 'sound' ? [
        { label: 'From the sound library', icon: 'folder', note: 'Yours and ours', onPress: () => pickSound(`Pad ${pad + 1}`, (x) => setZone(x.drum ? { ...padZone(pad, x.drum) } : { ...ZONE, low: PAD0 + pad, high: PAD0 + pad, root: PAD0 + pad, name: x.name.slice(0, 24), drum: undefined, asset: x.asset })) },
        ...DRUMS.flatMap((g, k) => g.drums.map(([id, name], i) => ({ label: name, line: i === 0 || undefined, note: i === 0 && k >= 0 ? g.name : undefined, on: zone?.drum === id, onPress: () => setZone({ ...padZone(pad, id), gainDb: zone?.gainDb ?? 0, pan: zone?.pan ?? 0 }) }))),
      ] : null} />
    </View>
  );
}
