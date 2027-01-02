// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';

import { findRegion, framesPerBeat } from '../edit';
import { engine, type HitAt } from '../engine';
import { beatsPerBar } from '../format';
import { assetOfClip, bar, barsOfClip, given, hearPad, hearSlices, hitsIn, padToKeys, pieceMade, pieceOfClip, putSlices, shapeOf, type Piece } from '../making';
import { addCut, barsOf, BEATS, CUTS, cutsOf, dropCut, FINE, MOST_BARS, MOST_PADS, mostOver, moveCut, NO_STEPS, ORDER_GROUPS, ORDERS, PAD, padEnd, padsAt, setBars, setFine, setPad, stepsPerBar, type CutBy, type Pad, type SlicePlan, type Step } from '../slicer';
import { studio, useStudio } from '../studio';
import { placeName } from '../trail';
import { Footed } from '../ui/Footed';
import { useKept } from '../ui/keep';
import { Num } from '../ui/Num';
import { anchorAt, Bare, Button, Menu, MenuButton, Tap, Txt, u } from '../ui/parts';
import { Icon } from '../ui/icons';
import { Ready } from '../ui/Ready';
import { both, Chips, Empty, Foot, Head, Row, Rows, side, Small, t as q, ToolTop, useHeard, Wave } from '../ui/tool';
import { useScreen } from '../ui/screen';
import { C, colorOfTrack, tint } from '../ui/theme';
import { TONE } from '../ui/Works';

// Slicer: on top the sound with its cuts, below it a pad for each piece, and a
// grid of steps that plays them in a new order.

type Kept = { clip: string; piece: Omit<Piece, 'asset'> & { asset: string }; plan: SlicePlan };
const pitch = both(24), pan = both(100, 5), filter = both(100, 5);
const ms = (n: number) => `${Math.round(n)} ms`, short = (x: number, most: number) => Math.round(x ** 3 * most), long = (n: number, most: number) => Math.cbrt(Math.max(0, Math.min(1, n / most)));
let copied: Omit<Pad, 'at'> | null = null;
const clipBars = (id: string): number => { const f = findRegion(studio().view.project, id); return f ? (f.region.end - f.region.start) / bar() : 0; };
/** Of a long clip only four bars to begin with. */
const openAs = (id: string): Piece | null => (clipBars(id) > 8.5 ? barsOfClip(id, 4, true) : pieceOfClip(id));

export function SlicerPage() {
  const v = useStudio(), st = studio(), p = v.project, beats = beatsPerBar(p), beat = framesPerBeat(p), [kept, keep] = useKept<Kept | null>('slicer/now', null), chosen = v.regionId, made = assetOfClip(p, chosen)?.slices;
  const [at, setAt] = useKept<number>('slicer/pad', 0), [shape, setShape] = useState<number[]>([]), [hits, setHits] = useState<HitAt[] | null>(null), [menu, setMenu] = useState<{ pad: number } | { step: number } | null>(null), [throws, setThrows] = useState(1), old = useRef<SlicePlan | null>(null), lastOrder = useRef('');
  // Another clip was chosen: it is opened, as it was cut when it was cut here.
  useEffect(() => { if (!chosen || kept?.clip === chosen) return; const x = made ? pieceMade(made) : openAs(chosen); if (!x) return; const { asset, ...rest } = x; keep({ clip: chosen, piece: { ...rest, asset: asset.id }, plan: made?.plan ?? { cut: 'hit', many: 0.5, pads: [], steps: NO_STEPS(beats), fine: 4, swing: 0, short: true, over: 1 } }); setAt(0); setHits(null); }, [chosen]);
  const asset = kept && p.assets.find((a) => a.id === kept.piece.asset), piece = useMemo<Piece | null>(() => (kept && asset ? { ...kept.piece, asset } : null), [asset?.id, kept?.piece.from, kept?.piece.length]);
  useEffect(() => { let on = true; if (piece) { setShape([]); void shapeOf(piece.asset, piece.from, piece.length).then((x) => on && setShape(x)).catch(() => {}); void hitsIn(piece.asset, piece.from, piece.length).then((x) => on && setHits(x)).catch(() => on && setHits([])); } return () => { on = false; }; }, [piece]);
  // The first time it is cut at its clearest hits, and plays as it was.
  useEffect(() => { if (!kept || !piece || !hits || kept.plan.pads.length) return; const cuts = cutsOf('hit', 0.6, piece.length, hits, beat, beats), plan = { ...kept.plan, ...(cuts.length ? { many: 0.6 } : { cut: 'equal' as const, many: 8 }), pads: padsAt(cuts.length ? cuts : cutsOf('equal', 8, piece.length, [], beat, beats), piece.length) }; keep({ ...kept, plan: ORDERS[0].make(plan, { length: piece.length, framesPerBeat: beat, beatsPerBar: beats, seed: 1 }) }); }, [hits, piece]);
  useEffect(() => () => studio().hushSound(), []);
  const take = (bars: number, line: boolean) => { const x = bars ? barsOfClip(chosen, bars, line) : pieceOfClip(chosen); if (!x || !kept) return; const { asset: a, ...rest } = x; setHits(null); setAt(0); keep({ ...kept, piece: { ...rest, asset: a.id }, plan: { ...kept.plan, cut: 'hit', pads: [] } }); };
  const { wide, width } = useScreen(), plan = kept?.plan, playing = useHeard('slices'), padAt = useHeard(`pad${at}`);
  if (!kept || !piece || !plan) return <View style={u.grow}><ToolTop title="Slicer" help="slicer" /><Empty icon="split" text="Tap a clip in the song, then come back here"><Button icon="tracks" label="To the song" onPress={() => st.set({ tab: 'tracks', page: '', panel: '' })} /></Empty></View>;
  const taken = [1, 2, 4, 8].find((n) => Math.abs(piece.length - n * beats * beat) < 400 && n < clipBars(kept.clip) - 0.2) ?? 0, color = findRegion(p, kept.clip) ? colorOfTrack(findRegion(p, kept.clip)!.track) : TONE.slicer!, change = (x: SlicePlan) => keep({ ...kept, plan: x }), ready = plan.pads.length > 0, now = Math.min(at, Math.max(0, plan.pads.length - 1)), pad = plan.pads[now], busy = v.mode === 'recording' || !!v.busy, into = findRegion(p, kept.clip) && assetOfClip(p, kept.clip)?.slices ? kept.clip : '', per = stepsPerBar(plan, beats), bars = barsOf(plan, beats), most = mostOver(plan, beat), shade = (i: number) => tint(color, 0.95 - (i % 4) * 0.17);
  const cutBy = (cut: CutBy, many: number) => { const pads = padsAt(cut === 'hand' ? plan.pads.map((x) => x.at) : cutsOf(cut, many, piece.length, hits ?? [], beat, beats), piece.length, plan.pads), next = { ...plan, cut, many, pads }; setAt(0); change(pads.length === plan.pads.length ? { ...next, steps: plan.steps } : ORDERS[0].make(next, { length: piece.length, framesPerBeat: beat, beatsPerBar: beats, seed: 1 })); };
  const hit = (i: number) => { setAt(i); void hearPad(plan, i, piece); }, set = (x: Partial<Pad>) => change(setPad(plan, now, x)), stepNow = playing >= 0 ? Math.floor(playing / (beat / plan.fine)) : -1;
  const setStep = (i: number, x: Step | null) => change({ ...plan, steps: plan.steps.map((y, k) => (k === i ? x : y)) }), cols = width < 345 ? 4 : wide ? 8 : 4, padMenu = menu && 'pad' in menu ? menu.pad : -1, stepMenu = menu && 'step' in menu ? menu.step : -1, one = stepMenu >= 0 ? plan.steps[stepMenu] : null;
  const foot = <Foot heard={v.heard === 'slices'} listen={() => void hearSlices(plan, piece)} go={into ? 'Change it' : 'Put in the song'} goIcon={into ? 'check' : 'put'} disabled={busy || !ready} onGo={() => void putSlices(plan, piece, into).then((id) => { if (id) keep({ ...kept, clip: id, plan }); })} />;
  return (
    <View style={u.grow}>
      <ToolTop title="Slicer" help="slicer" foot={foot}><Ready kind="slicer" title="Slicer" color={color} items={ORDERS} groups={ORDER_GROUPS} disabled={busy || !ready} play={{ on: v.heard === 'slices', toggle: () => void hearSlices(plan, piece) }}
        begin={() => { old.current = plan; lastOrder.current = ''; }} run={(x) => { const seed = lastOrder.current === x.id ? throws + 1 : throws; setThrows(seed); lastOrder.current = x.id; change('plan' in x ? { ...plan, ...(x.plan as Partial<SlicePlan>) } : x.make(old.current ?? plan, { length: piece.length, framesPerBeat: beat, beatsPerBar: beats, key: p.key, seed })); }} drop={() => { if (old.current) change(old.current); }}
        own={(o) => ({ ...ORDERS[0], id: o.id, name: o.name, note: '', group: 'Mine', own: true, make: (y: SlicePlan) => { const d = o.data as Pick<SlicePlan, 'steps' | 'fine' | 'swing' | 'short'>; return { ...y, ...d, steps: d.steps.map((z) => (z ? { ...z, pad: z.pad % Math.max(1, y.pads.length) } : z)) }; } })} mine={() => ({ steps: plan.steps, fine: plan.fine, swing: plan.swing, short: plan.short })} /></ToolTop>
      <Footed foot={!wide && foot} id={placeName(v)} style={u.grow} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingTop: 4, paddingBottom: 18, gap: 16 }}>
        <View style={side}><Wave name="The sound. Tap a piece to hear it, hold to cut there" shape={shape} length={piece.length} color={color} at={padAt >= 0 && pad ? pad.at + padAt : -1} part={pad ? { from: pad.at, to: padEnd(plan.pads, now, piece.length) } : null}
          marks={plan.pads.map((x, i) => ({ at: x.at, label: `Cut ${i}`, on: i === now && i > 0, still: i === 0 }))} onTap={(f) => { let i = plan.pads.length - 1; while (i > 0 && plan.pads[i].at > f) i--; if (ready) hit(i); }} onHold={(f) => { const r = addCut(plan, f, piece.length); if (r) { change({ ...r.plan, cut: 'hand' }); setAt(r.pad); } else st.say(plan.pads.length >= MOST_PADS ? '32 pieces is the most' : 'Too close to another cut'); }}
          onPull={(i, f, done) => { const next = moveCut(plan, i, f, piece.length); change({ ...next, cut: 'hand' }); setAt(i); if (done) void hearPad(next, i, piece); }} onMark={(i) => hit(i)} /></View>
        {!into && clipBars(kept.clip) > 1.5 && <View style={[side, { gap: 8, marginTop: -8 }]}><Head name="How much of the clip"><Small icon="spot" name="From the line" onPress={() => take(taken || 4, true)} /></Head><Chips name="How much" items={[...[1, 2, 4, 8].filter((n) => n < clipBars(kept.clip) - 0.2).map((id) => ({ id, name: id === 1 ? '1 bar' : `${id} bars` })), { id: 0, name: 'All' }]} value={taken} onPick={(n) => take(n, false)} /></View>}
        <View style={[side, { gap: 8, marginTop: -8 }]}><Head name="Cut at"><Small icon="split" name="Cut" label="Cut this piece in two" disabled={!ready} onPress={() => { const r = addCut(plan, (pad.at + padEnd(plan.pads, now, piece.length)) / 2, piece.length); if (r) change({ ...r.plan, cut: 'hand' }); else st.say('This piece is too short to cut'); }} /><Small icon="join" name="Join" label="Join this piece with the one before" disabled={now < 1} onPress={() => { change({ ...dropCut(plan, now), cut: 'hand' }); setAt(now - 1); }} /></Head>
          <Chips name="Cut at" items={CUTS} value={plan.cut} color={C.white} onPick={(c) => cutBy(c, c === 'hit' ? 0.6 : c === 'beat' ? 3 : c === 'equal' ? 8 : plan.many)} />
          {plan.cut === 'hit' && <Row name="How many" value={plan.many} color={color} show={() => String(plan.pads.length)} text={() => String(plan.pads.length)} read={(n) => (n - 1) / Math.max(1, Math.min(MOST_PADS - 1, hits?.length ?? 1))} onDone={(x) => cutBy('hit', x)} />}
          {plan.cut === 'equal' && <Row name="How many" value={(plan.many - 2) / 30} color={color} show={(x) => String(Math.round(2 + x * 30))} text={(x) => String(Math.round(2 + x * 30))} read={(n) => (n - 2) / 30} onDone={(x) => cutBy('equal', Math.round(2 + x * 30))} />}
          {plan.cut === 'beat' && <Chips name="Every" items={BEATS.map((x, id) => ({ id, name: x.name }))} value={plan.many} onPick={(n) => cutBy('beat', n)} />}
        </View>
        {ready && <View style={[side, { gap: 6 }]}>{Rows(plan.pads, cols, 6, (x, i) => { const on = i === now; return <Tap key={i} label={`Pad ${i + 1}`} on={on} onPress={() => hit(i)} onLongPress={(a, b) => { setAt(i); anchorAt(a, b); setMenu({ pad: i }); }} style={{ flex: 1, height: plan.pads.length > 16 ? 40 : 54, borderRadius: 14, padding: 8, justifyContent: 'space-between', backgroundColor: on ? color : shade(i) + '40' }}><View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}><Txt style={{ fontSize: 14, fontWeight: '800', color: on ? C.ink : C.white, flex: 1 }}>{i + 1}</Txt>{x.reverse && <Icon name="reverse" size={12} color={on ? C.ink : C.soft} />}{!!x.semitones && <Txt style={{ fontSize: 10.5, fontWeight: '700', color: on ? C.ink : C.soft }}>{x.semitones > 0 ? `+${x.semitones}` : x.semitones}</Txt>}</View></Tap>; })}</View>}
        {ready && <View style={[side, q.card]}><Head name={`Pad ${now + 1}`}><Small icon="reverse" name="Backwards" on={pad.reverse} onPress={() => { set({ reverse: !pad.reverse }); void hearPad(setPad(plan, now, { reverse: !pad.reverse }), now, piece); }} /></Head>
          <Row name="Pitch" note="In half tones" color={color} value={pitch.place(pad.semitones)} rest={0.5} show={(x) => { const n = pitch.value(x); return n > 0 ? `+${n}` : String(n); }} text={(x) => String(pitch.value(x))} read={pitch.read} onDone={(x) => { set({ semitones: pitch.value(x) }); void hearPad(setPad(plan, now, { semitones: pitch.value(x) }), now, piece); }} />
          <Row name="Volume" color={color} value={(pad.gainDb + 36) / 48} rest={0.75} show={(x) => `${(x * 48 - 36).toFixed(1)}`} text={(x) => (x * 48 - 36).toFixed(1)} read={(n) => (n + 36) / 48} onDone={(x) => set({ gainDb: Math.round((x * 48 - 36) * 2) / 2 })} />
          <Row name="Left, right" color={color} value={pan.place(pad.pan * 100)} rest={0.5} show={(x) => { const n = pan.value(x); return n ? `${Math.abs(n)} ${n < 0 ? 'L' : 'R'}` : 'Middle'; }} text={(x) => String(pan.value(x))} read={pan.read} onDone={(x) => set({ pan: pan.value(x) / 100 })} />
          <Row name="Filter" note="Left takes the high sounds away, right the low ones" color={color} value={filter.place(pad.filter * 100)} rest={0.5} show={(x) => { const n = filter.value(x); return n ? `${n < 0 ? 'Dark' : 'Thin'} ${Math.abs(n)}` : 'Off'; }} text={(x) => String(filter.value(x))} read={filter.read} onDone={(x) => set({ filter: filter.value(x) / 100 })} />
          <Row name="Comes in" color={color} value={long(pad.fadeIn, 1000)} rest={long(PAD.fadeIn, 1000)} show={(x) => ms(short(x, 1000))} text={(x) => String(short(x, 1000))} read={(n) => long(n, 1000)} onDone={(x) => set({ fadeIn: short(x, 1000) })} />
          <Row name="Goes out" color={color} value={long(pad.fadeOut, 2000)} rest={long(PAD.fadeOut, 2000)} show={(x) => ms(short(x, 2000))} text={(x) => String(short(x, 2000))} read={(n) => long(n, 2000)} onDone={(x) => set({ fadeOut: short(x, 2000) })} />
        </View>}
        {ready && <View style={[side, { gap: 8 }]}><Head name="New order"><Bare icon="minus" size={16} label="One bar less" disabled={bars < 2} onPress={() => change(setBars(plan, bars - 1, beats))} /><Txt style={{ fontSize: 13, fontWeight: '700', minWidth: 44, textAlign: 'center' }}>{bars === 1 ? '1 bar' : `${bars} bars`}</Txt><Bare icon="plus" size={16} label="One bar more" disabled={bars >= MOST_BARS} onPress={() => change(setBars(plan, bars + 1, beats))} /><MenuButton label="Empty every step" disabled={!plan.steps.some(Boolean)} onPress={() => { engine.feel(); change({ ...plan, steps: plan.steps.map(() => null) }); }} style={{ width: 32, alignItems: 'center' }}><Icon name="trash" size={17} color={C.soft} /></MenuButton></Head>
          <View style={{ gap: 10 }}>{Array.from({ length: bars }, (_, b) => <View key={b} style={{ gap: 4 }}>{Rows(Array.from({ length: per }, () => 0), wide ? per : per > 8 ? per / 2 : per, 4, (_x, k) => { const i = b * per + k, s = plan.steps[i], lit = s && s.pad === now, here = stepNow === i; return <Tap key={k} label={`Bar ${b + 1}, step ${k + 1}, ${s ? `pad ${s.pad + 1}` : 'empty'}`} on={!!s} onPress={() => { engine.feel(); setStep(i, lit && !s.up && !s.back ? null : { pad: now }); }} onLongPress={(a, c) => { if (!s) { setStep(i, { pad: now }); return; } setAt(s.pad); anchorAt(a, c); setMenu({ step: i }); }} style={{ flex: 1, height: 38, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: here ? C.white : s ? (lit ? color : shade(s.pad) + '66') : k % plan.fine === 0 ? '#1F231F' : '#141714' }}>{s && <Txt style={{ fontSize: 13, fontWeight: '800', color: here || lit ? C.ink : C.white }}>{s.pad + 1}</Txt>}{s && (s.up || s.back || (s.times ?? 1) > 1) ? <Txt style={{ fontSize: 9, fontWeight: '700', marginTop: -2, color: here || lit ? C.ink : C.soft }}>{[s.up ? (s.up > 0 ? `+${s.up}` : s.up) : '', (s.times ?? 1) > 1 ? `x${s.times}` : '', s.back ? '<' : ''].filter(Boolean).join(' ')}</Txt> : null}</Tap>; })}</View>)}</View>
          <Chips name="Steps" items={FINE} value={plan.fine} onPick={(x) => change(setFine(plan, x as 2 | 3 | 4, beats))} />
          <Row name="Swing" note="Every second step comes later" color={color} value={plan.swing} rest={0} show={(x) => `${Math.round(x * 100)}%`} onDone={(swing) => change({ ...plan, swing })} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><Small name="Stop at the next one" on={plan.short} onPress={() => change({ ...plan, short: !plan.short })} /><View style={u.grow} /><Txt style={q.head}>Times over</Txt><Bare icon="minus" size={16} label="Fewer times" disabled={plan.over < 2} onPress={() => change({ ...plan, over: plan.over - 1 })} /><Num name="Times over" show={String(plan.over)} text={String(plan.over)} onSet={(x) => change({ ...plan, over: Math.max(1, Math.min(most, Math.round(x))) })} style={{ width: 24, alignItems: 'center' }} /><Bare icon="plus" size={16} label="More times" disabled={plan.over >= most} onPress={() => change({ ...plan, over: plan.over + 1 })} /></View>
        </View>}
        {!ready && <Txt style={[side, { color: C.soft }]}>Looking for the hits</Txt>}
      </Footed>
      <Menu pop color={color} title={padMenu >= 0 ? `Pad ${padMenu + 1}` : undefined} onClose={() => setMenu(null)} items={padMenu >= 0 ? [
        { label: 'Play on Keys', note: 'This piece becomes an instrument', icon: 'keys', onPress: () => { given.piece = null; void padToKeys(plan, padMenu, piece); } },
        { label: 'Copy its sound', icon: 'copy', line: true, onPress: () => { const { at: _a, ...rest } = plan.pads[padMenu]; copied = rest; st.say('Copied'); } },
        ...(copied ? [{ label: 'Paste the sound', icon: 'put' as const, onPress: () => change(setPad(plan, padMenu, copied!)) }, { label: 'Paste on all pads', icon: 'put' as const, onPress: () => change({ ...plan, pads: plan.pads.map((x) => ({ ...x, ...copied! })) }) }] : []),
        { label: 'Put it on every free step', icon: 'dup', onPress: () => change({ ...plan, steps: plan.steps.map((x) => x ?? { pad: padMenu }) }) }, { label: 'As it was recorded', icon: 'undo', line: true, onPress: () => change(setPad(plan, padMenu, PAD)) },
        ...(padMenu > 0 ? [{ label: 'Join with the one before', icon: 'join' as const, onPress: () => { change({ ...dropCut(plan, padMenu), cut: 'hand' }); setAt(padMenu - 1); } }] : []),
      ] : null} />
      <Menu pop color={color} title={one ? `Step ${stepMenu + 1}, pad ${one.pad + 1}` : undefined} onClose={() => setMenu(null)} items={one ? [
        { label: 'Half a tone higher', icon: 'up', onPress: () => setStep(stepMenu, { ...one, up: Math.min(24, (one.up ?? 0) + 1) }) }, { label: 'Half a tone lower', icon: 'chev', onPress: () => setStep(stepMenu, { ...one, up: Math.max(-24, (one.up ?? 0) - 1) }) }, { label: 'An octave higher', icon: 'up', onPress: () => setStep(stepMenu, { ...one, up: (one.up ?? 0) === 12 ? 0 : 12 }), on: one.up === 12 },
        { label: 'Backwards', icon: 'reverse', line: true, on: !!one.back, onPress: () => setStep(stepMenu, { ...one, back: !one.back }) }, ...[2, 3, 4].map((n) => ({ label: `${n} times quickly`, icon: 'loop' as const, on: one.times === n, onPress: () => setStep(stepMenu, { ...one, times: one.times === n ? 1 : n }) })),
        { label: 'Empty this step', icon: 'trash', line: true, onPress: () => setStep(stepMenu, null) },
      ] : null} />
    </View>
  );
}
