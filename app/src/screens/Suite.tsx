// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import Svg, { Line, Path, Rect } from 'react-native-svg';

import { songLength } from '../edit';
import { unitById, type UnitId } from '../effects';
import { engine } from '../engine';
import type { SuiteStep } from '../format';
import { advise, dropReleased, hearReleased, pickReleased } from '../making';
import { FIRST_AMOUNT, loudWord, moveStep, PLACES, restOf, setFinish, setStep, STEPS, SUITES, suiteFrom, suiteOf, targetOf, type ReadySuite, type StepId, type ToneWish } from '../master';
import { studio, useStudio } from '../studio';
import { placeName } from '../trail';
import { Footed } from '../ui/Footed';
import { useKept } from '../ui/keep';
import { anchorAt, Bare, Menu, MenuButton, Tap, Toggle, Txt, u } from '../ui/parts';
import { Icon, type IconName } from '../ui/icons';
import { Ready } from '../ui/Ready';
import { Chips, Empty, Foot, Head, Row, side, Small, t as q, ToolTop } from '../ui/tool';
import { eqAt } from '../ui/Unit';
import { useScreen } from '../ui/screen';
import { C, tint } from '../ui/theme';

// Mastering Suite: the steps of mastering below each other, in the order in
// which the sound goes through them. The knob of Mastering is the last one.

const ICON: Record<StepId, IconName> = { tone: 'curve', glue: 'blocks', heat: 'sine', width: 'stretch', loud: 'gain' };
const SHOWN: Record<StepId, string[]> = { tone: ['lowCutHz', 'lowGainDb', 'midGainDb', 'midHz', 'highGainDb'], glue: ['lowAmt', 'midAmt', 'highAmt', 'lift', 'speed'], heat: ['drive', 'tone', 'mix'], width: ['width', 'bassHz'], loud: ['ceilingDb', 'releaseMs'] };
const UNIT: Record<StepId, UnitId> = { tone: 'eq', glue: 'bands', heat: 'heat', width: 'wide', loud: 'limit' };
const NAMES: Partial<Record<string, string>> = { lowAmt: 'Deep', midAmt: 'Middle', highAmt: 'High', ceilingDb: 'Never above', releaseMs: 'Lets go in' };
let copied: SuiteStep | null = null;

/** The same four ranges of two songs beside each other. */
function Compare({ mine, other, width }: { mine: ToneWish; other: ToneWish; width: number }) {
  const rows = [['Deep', mine.low, other.low], ['Body', mine.body, other.body], ['Words', mine.clear, other.clear], ['Air', mine.air, other.air]] as const, h = (v: number) => Math.max(3, Math.min(56, (v + 28) * 2.1)), w = (width - 30) / 4;
  return <View accessible accessibilityLabel={rows.map(([n, a, b]) => `${n}: yours ${a.toFixed(0)}, theirs ${b.toFixed(0)} dB`).join('. ')}><Svg width={width} height={60}><Line x1={0} x2={width} y1={59} y2={59} stroke="#FFFFFF" strokeOpacity={0.14} />{rows.map(([n, a, b], i) => <Rect key={n} x={i * (w + 10) + w / 2 - 17} y={58 - h(a)} width={15} height={h(a)} rx={4} fill={C.brand} />)}{rows.map(([n, , b], i) => <Rect key={n} x={i * (w + 10) + w / 2 + 2} y={58 - h(b)} width={15} height={h(b)} rx={4} fill="#FFFFFF" fillOpacity={0.45} />)}</Svg><View style={{ flexDirection: 'row', gap: 10 }}>{rows.map(([n]) => <Txt key={n} style={{ width: w, textAlign: 'center', fontSize: 11.5, color: C.soft }}>{n}</Txt>)}</View></View>;
}
function Curve({ x, width }: { x: SuiteStep; width: number }) {
  const e = { lowHz: 160, highHz: 6000, ...x.params }, path = useMemo(() => Array.from({ length: 61 }, (_, i) => { const hz = 20 * 1000 ** (i / 60), db = Math.max(-14, Math.min(14, eqAt(e as never, hz))); return `${((i / 60) * width).toFixed(1)} ${(32 - db * 2.1).toFixed(1)}`; }).join('L'), [JSON.stringify(x.params), width]);
  return <Svg width={width} height={64}><Line x1={0} x2={width} y1={32} y2={32} stroke="#FFFFFF" strokeOpacity={0.16} /><Path d={`M${path}`} stroke={C.brand} strokeWidth={2.4} fill="none" /></Svg>;
}
export function SuitePage() {
  const v = useStudio(), st = studio(), p = v.project, { width, wide } = useScreen(), f = p.master.finish, empty = !songLength(p), on = !!f?.on, suite = f?.suite ?? suiteOf(f?.color ?? 'clean'), amount = f?.amount ?? FIRST_AMOUNT, [open, setOpen] = useKept<StepId | ''>('suite/open', 'tone'), [kind, setKind] = useKept<string>('suite/kind', 'afrobeats'), [said, setSaid] = useKept<{ tone: ToneWish; why: string[] } | null>('suite/said', null), [menu, setMenu] = useState<StepId | 'kind' | ''>(''), other = v.settings.released, busy = v.mode === 'recording' || !!v.busy, before = useRef(f), room = width - 56 - (wide ? 40 : 0);
  const turn = (s: typeof suite, live = false) => { if (live) { if (on && f?.suite) st.mastering({ suite: s }, true); } else st.mastering({ on: true, suite: s }); }, wish = kind === 'released' && other ? other.tone : (SUITES.find((x) => x.id === kind) ?? SUITES[0]).wish, wishName = kind === 'released' && other ? other.name : (SUITES.find((x) => x.id === kind) ?? SUITES[0]).name;
  // Listening to one step or to another place ends with the page.
  useEffect(() => { if (f?.on) void st.matchMaster(); }, []);
  useEffect(() => () => { studio().hushSound(); studio().listenAs({ place: '', stepAlone: '' }); }, []);
  if (empty) return <View style={u.grow}><ToolTop title="Mastering Suite" help="suite" /><Empty icon="wand" text="Record or import something first" /></View>;
  const listen = () => void advise(wish).then((r) => { if (r) setSaid(r); }), foot = <Foot heard={v.mode === 'playing'} listen={() => void (v.mode === 'playing' ? st.stop() : st.play())} listenName="Play" go={width < 345 ? "Suggest" : "Listen and suggest"} goIcon="wand" disabled={busy} onGo={listen} />;
  return (
    <View style={u.grow}>
      <ToolTop title="Mastering Suite" help="suite" foot={foot}><Ready small={width < 400} kind="suite" title="Mastering Suite" items={SUITES} groups={['Kind of music']} what="Mastered the song" disabled={busy} begin={() => { before.current = f; }} put={(was, x) => setFinish(was, { on: true, amount: x.amount, suite: suiteFrom(x) })} after={(x) => { if (!x.own) setKind(x.id); setSaid(null); void st.matchMaster(); }}
        own={(o) => { const d = o.data as { amount: number; suite: ReadySuite['suite'] }; return { ...SUITES[0], id: o.id, name: o.name, note: '', group: 'Mine', own: true, ...d }; }} mine={() => ({ amount, suite })} /></ToolTop>
      <Footed foot={!wide && foot} id={placeName(v)} style={u.grow} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingTop: 2, paddingBottom: 18, gap: 12 }}>
        <View style={[side, { flexDirection: 'row', alignItems: 'center', gap: 10 }]}><Txt style={[u.grow, { color: C.soft, fontSize: 13 }]}>{on ? `${loudWord(amount)}, ${targetOf(amount).toFixed(1)} LUFS` : 'Off. You hear your mix as it is'}</Txt><Toggle label="Mastering" value={on} onChange={(x) => st.mastering({ on: x })} /></View>
        <View style={[side, q.card, { gap: 10 }]}><Head name="Made for"><MenuButton label="Kind of music" onPress={() => setMenu('kind')} style={q.small}><Txt lines={1} style={{ fontSize: 12.5, fontWeight: '700', maxWidth: 160 }}>{wishName}</Txt><Icon name="chev" size={12} color={C.soft} /></MenuButton></Head>
          {said ? <>{said.why.map((x) => <View key={x} style={{ flexDirection: 'row', gap: 8 }}><View style={{ width: 5, height: 5, borderRadius: 3, marginTop: 7, backgroundColor: C.brand }} /><Txt style={[u.grow, { fontSize: 13.5, lineHeight: 19 }]}>{x}</Txt></View>)}</> : <Txt style={{ fontSize: 13, color: C.soft, lineHeight: 19 }}>Tap Listen and suggest. It compares your mix with songs of this kind and sets the steps, with a reason for each</Txt>}
        </View>
        {suite.steps.map((x, i) => { const d = STEPS.find((y) => y.id === x.id)!, unit = unitById(UNIT[x.id])!, wideOpen = open === x.id, alone = v.stepAlone === x.id; return <View key={x.id} style={[side, q.card, { gap: 10, opacity: on ? 1 : 0.6 }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Tap label={`${d.name}. ${d.note}`} on={wideOpen} onPress={() => { engine.feel(); setOpen(wideOpen ? '' : x.id); }} onLongPress={(a, b) => { anchorAt(a, b); setMenu(x.id); }} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 11 }}><View style={{ width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: x.on && on ? tint(C.brand, 0.26) : C.chip }}><Icon name={ICON[x.id]} size={17} color={x.on && on ? C.brand : C.soft} /></View><View style={u.grow}><Txt style={{ fontSize: 15, fontWeight: '800' }}>{`${i + 1}  ${d.name}`}</Txt><Txt lines={1} style={{ fontSize: 12, color: C.soft }}>{d.note}</Txt></View></Tap>
            <Bare icon="phones" size={17} color={alone ? C.brand : C.soft} label={alone ? 'Hear all of it' : `Hear ${d.name} alone`} disabled={!on} onPress={() => st.listenAs({ stepAlone: alone ? '' : x.id })} />
            <Small name={x.on ? 'On' : 'Off'} label={`${d.name} ${x.on ? 'on' : 'off'}`} on={x.on} onPress={() => turn(setStep(suite, x.id, { on: !x.on }))} />
          </View>
          {wideOpen && <>{x.id === 'tone' && <Curve x={x} width={room} />}
            {x.id === 'loud' && <Row name="How loud" value={amount} rest={FIRST_AMOUNT} show={(n) => `${targetOf(n).toFixed(1)}`} text={(n) => targetOf(n).toFixed(1)} read={(n) => (n + 17) / 9} onLive={(n) => { if (on) st.mastering({ amount: n }, true); }} onDone={(n) => st.mastering({ on: true, amount: n })} />}
            {SHOWN[x.id].map((key) => { const k = unit.knobs.find((y) => y.key === key); if (!k) return null; const rest = restOf(x.id)[key] ?? k.rest, toX = (n: number) => (k.log ? Math.log(n / k.min) / Math.log(k.max / k.min) : (n - k.min) / (k.max - k.min)), fromX = (n: number) => (k.log ? k.min * (k.max / k.min) ** n : k.min + n * (k.max - k.min)), by = /Hz$|Ms$/.test(key) ? 1 : 100, now = x.params[key] ?? k.rest, pct = k.max - k.min <= 2.01; return <Row key={key} name={NAMES[key] ?? k.name} note={k.help} value={toX(now)} rest={toX(rest)} show={(n) => k.show(fromX(n))} text={(n) => String(Math.round(fromX(n) * (pct ? 100 : 1) * 10) / 10)} read={(n) => toX(Math.max(k.min, Math.min(k.max, n / (pct ? 100 : 1))))} onLive={(n) => turn(setStep(suite, x.id, { params: { [key]: fromX(n) } }), true)} onDone={(n) => turn(setStep(suite, x.id, { params: { [key]: Math.round(fromX(n) * by) / by } }))} />; })}</>}
        </View>; })}
        <View style={[side, q.card, { gap: 10 }]}><Head name="Hear it on" /><Chips name="Hear it on" items={PLACES} value={v.place as never} onPick={(place) => st.listenAs({ place })} /><Txt style={{ fontSize: 12.5, color: C.soft }}>{v.place === 'mono' ? 'Left and right together. What disappears now will disappear in many shops and clubs' : v.place ? 'Only for listening. It is never exported' : 'Check the words and the bass on other speakers'}</Txt></View>
        <View style={[side, q.card, { gap: 10 }]}><Head name="Beside a released song">{other && <Bare icon="trash" size={16} color={C.soft} label="Take the released song away" onPress={() => { if (kind === 'released') setKind('afrobeats'); void dropReleased(); }} />}</Head>
          {other ? <><View style={{ flexDirection: 'row', gap: 8 }}><Tap label="Yours" on={v.mode === 'playing'} onPress={() => { engine.feel(); st.hushSound(); void st.play(); }} style={[q.chip, { flex: 1 }, v.mode === 'playing' && { backgroundColor: C.brand }]}><Txt style={{ fontSize: 13, fontWeight: '700', color: v.mode === 'playing' ? C.ink : C.white }}>Yours</Txt></Tap><Tap label={`Released: ${other.name}`} on={v.heard === 'released'} onPress={() => { engine.feel(); void hearReleased(); }} style={[q.chip, { flex: 1.4, paddingHorizontal: 10 }, v.heard === 'released' && { backgroundColor: C.white }]}><Txt lines={1} style={{ fontSize: 13, fontWeight: '700', color: v.heard === 'released' ? C.black : C.white }}>{other.name}</Txt></Tap></View>
            <Txt style={{ fontSize: 12.5, color: C.soft }}>{`Both equally loud. It was released at ${other.lufs.toFixed(1)} LUFS`}</Txt>{said && <Compare mine={said.tone} other={other.tone} width={room} />}
            {kind !== 'released' && <View style={{ flexDirection: 'row' }}><Small icon="wand" name="Bring mine closer to it" disabled={busy} onPress={() => { setKind('released'); void advise(other.tone).then((r) => { if (r) setSaid(r); }); }} /></View>}</>
            : <View style={{ gap: 10 }}><Txt style={{ fontSize: 13, color: C.soft, lineHeight: 19 }}>Choose a song you like from your phone. You hear both at the same loudness, and it can be the model. It stays on this phone</Txt><View style={{ flexDirection: 'row' }}><Small icon="folder" name="Choose a song" disabled={busy} onPress={() => void pickReleased()} /></View></View>}
        </View>
      </Footed>
      <Menu pop title={menu && menu !== 'kind' ? STEPS.find((x) => x.id === menu)?.name : undefined} onClose={() => setMenu('')} items={menu === 'kind' ? [...SUITES.map((x) => ({ label: x.name, note: x.note, on: kind === x.id, onPress: () => { setKind(x.id); setSaid(null); } })), ...(other ? [{ label: other.name, note: 'The released song', on: kind === 'released', line: true, onPress: () => { setKind('released'); setSaid(null); } }] : [])]
        : menu ? [{ label: 'Earlier', icon: 'up', disabled: menu === 'loud' || suite.steps[0].id === menu, onPress: () => turn(moveStep(suite, menu, -1)) }, { label: 'Later', icon: 'chev', disabled: menu === 'loud' || suite.steps[3].id === menu, onPress: () => turn(moveStep(suite, menu, 1)) }, { label: 'Copy its settings', icon: 'copy', line: true, onPress: () => { copied = suite.steps.find((x) => x.id === menu) ?? null; st.say('Copied. Another song can take it'); } }, ...(copied?.id === menu ? [{ label: 'Paste the settings', icon: 'put' as const, onPress: () => turn(setStep(suite, menu, { on: copied!.on, params: copied!.params })) }] : []), { label: 'Back to rest', icon: 'undo', line: true, onPress: () => turn(setStep(suite, menu, { params: restOf(menu) })) }] : null} />
    </View>
  );
}
