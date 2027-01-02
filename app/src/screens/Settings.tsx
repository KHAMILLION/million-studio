// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { PanResponder, StyleSheet, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import { version } from '../../package.json';
import { ask } from '../ask';
import { framesPerBar, loopOf, setBeatsPerBar, setTempo } from '../edit';
import { unitOf } from '../effects';
import { engine, LEVELS, suggestedLevel, type InputKind, type Level } from '../engine';
import { useNav } from '../nav';
import { gentle } from '../scroll';
import { listVersions, sizeOf, tidyFiles } from '../storage';
import { CLICKS, studio, useStudio, type Page } from '../studio';
import { NOTES, SCALES } from '../tune';
import { Icon, type IconName } from '../ui/icons';
import { AskName, Card, Line, MenuButton, Radio, Row, Slider, Tap, Toggle, Txt, u } from '../ui/parts';
import { glassHere } from '../ui/pane';
import { Num } from '../ui/Num';
import { KeptScroll, useKept } from '../ui/keep';
import { Hold } from '../ui/Hold';
import { Pages, Pills } from '../ui/swipe';
import { AboveContext, BelowContext, Frost, Under } from '../ui/frost';
import { C } from '../ui/theme';
import { useBelow } from './Bottom';
import { PartsMenu } from './SongParts';
import { FindKey } from './Pitch';
import { INPUT_NAMES, useInputs } from './Panels';
import { useScreen } from '../ui/screen';

// Settings, on short pages where every choice is in sight. The studio shows
// Song, Recording and Audio Engine. Outside it the last two are the same pages.

const Block = ({ title, right, children }: { title?: string; right?: ReactNode; children?: ReactNode }) => <View style={s.block}>{title ? <View style={s.head}><Txt style={{ fontSize: 15, fontWeight: '600' }}>{title}</Txt>{right}</View> : null}{children}</View>;
/** A few choices side by side. They can be tapped or slid along. */
export function Choice({ items, value, onPick }: { items: [string, string][]; value: string; onPick: (id: string) => void }) {
  const { width } = useScreen(), wide = Math.floor((Math.min(width, 560) - 28 - 32 - 6) / items.length);
  return <Pills style={s.choice} mark={{ top: 3, bottom: 3, borderRadius: 10 }} value={value} onPick={(id) => { engine.feel(); onPick(id); }} items={items.map(([id, label]) => ({ id, label, style: { width: wide, height: 36, alignItems: 'center', justifyContent: 'center' }, face: (on) => <Txt style={{ fontSize: 14, fontWeight: '600', color: on ? C.black : C.white }}>{label}</Txt> }))} />;
}

// ---- Song ----

/** The tempo. Tap it to type, or slide on it: slowly for one step, faster for many. */
function Tempo() {
  const v = useStudio(), st = studio(), p = v.project, bpm = p.tempoMap[0].bpm, taps = useRef<number[]>([]), [typing, setTyping] = useState<string | null>(null), [live, setLive] = useState<number | null>(null);
  const tempo = (n: number) => { engine.feel(); st.edit(setTempo(st.view.project, n), 'Changed the tempo'); }, act = useRef({ bpm, tempo }); act.current = { bpm, tempo };
  const beat = () => { const t = Date.now(); taps.current = [...taps.current.filter((x) => t - x < 6000 && t - taps.current[taps.current.length - 1] < 2000), t].slice(-9); const n = taps.current.length; if (n >= 4) tempo(Math.round((60000 * (n - 1)) / (t - taps.current[0]))); else st.say(`Keep tapping on the beat (${n} of 4)`); };
  const hands = useMemo(() => {
    let at = 0, last = 0, dx = 0, time = 0;
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true, onPanResponderTerminationRequest: () => false, onShouldBlockNativeResponder: () => true,
      onPanResponderGrant: () => { at = last = act.current.bpm; dx = 0; time = Date.now(); },
      onPanResponderMove: (_, g) => { if (Math.abs(g.dx) < 5 && live === null && dx === 0) return; const t = Date.now(); at = Math.max(40, Math.min(240, at + gentle(g.dx - dx, t - time) / 5)); dx = g.dx; time = t; const n = Math.round(at); if (n !== last) { last = n; engine.feel(); setLive(n); } },
      onPanResponderRelease: (_, g) => { setLive(null); if (Math.abs(g.dx) < 5 && Math.abs(g.dy) < 10) setTyping(String(act.current.bpm)); else if (last !== act.current.bpm) act.current.tempo(last); },
      onPanResponderTerminate: () => setLive(null),
    }).panHandlers;
  }, []);
  // Held, it counts on. The song takes the tempo once, when the finger lifts.
  const counting = useRef(0);
  const side = (label: string, sign: string, by: number) => <Hold label={label} onStep={() => { counting.current = Math.max(40, Math.min(240, (counting.current || act.current.bpm) + by)); setLive(counting.current); }} onDone={() => { const n = counting.current; counting.current = 0; setLive(null); if (n && n !== act.current.bpm) act.current.tempo(n); }} style={s.step}><Txt style={{ fontSize: 28 }}>{sign}</Txt></Hold>, small = (label: string, act2: () => void, off: boolean, flex: number) => <Tap label={label} disabled={off} onPress={act2} style={[s.small, { flex }]}><Txt style={{ fontWeight: '600', fontSize: 14 }}>{label}</Txt></Tap>;
  return (
    <Block title="Tempo" right={<Txt style={{ color: C.soft }}>BPM</Txt>}>
      <View style={s.tempo}>{side('Slower', '−', -1)}<View {...hands} accessible accessibilityRole="adjustable" accessibilityLabel={`Tempo ${bpm}. Type another one`} accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }, { name: 'activate' }]} onAccessibilityAction={(e) => { const n = e.nativeEvent.actionName; if (n === 'activate') setTyping(String(bpm)); else tempo(bpm + (n === 'increment' ? 1 : -1)); }} style={{ flex: 1, height: 68, justifyContent: 'center' }}><Txt style={[s.bpm, live !== null && { color: C.brand }]}>{live ?? bpm}</Txt></View>{side('Faster', '+', 1)}</View>
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>{small('Half', () => tempo(bpm / 2), bpm < 80, 1)}{small('Tap the beat', beat, false, 2)}{small('Double', () => tempo(bpm * 2), bpm > 120, 1)}</View>
      <AskName title="Tempo in BPM" action="Set" numeric value={typing} onClose={() => setTyping(null)} onDone={(t) => { const n = Number(t.replace(',', '.')); if (n >= 40 && n <= 240) tempo(n); else st.say('The tempo can be from 40 to 240.'); }} />
    </Block>
  );
}
const SHORT: Record<string, string> = { harmonicMinor: 'Harm. minor', melodicMinor: 'Mel. minor', majorPentatonic: 'Major penta', minorPentatonic: 'Minor penta' };
/** Every key and every scale at once. */
function Key() {
  const v = useStudio(), st = studio(), key = v.project.key ?? { root: 0, scale: 'chromatic' }, all = key.scale === 'chromatic', { width } = useScreen(), room = Math.min(width, 560) - 28 - 32;
  const set = (change: Partial<typeof key>) => { const { notes: _n, ...rest } = key; engine.feel(); st.setKey({ ...rest, ...change }); };
  const cell = (id: string, text: string, label: string, on: boolean, wide: number, go: () => void, faint = false) => <Tap key={id} label={label} on={on} onPress={go} style={[s.cell, { width: wide }, on && { backgroundColor: C.brand }]}><Txt lines={1} style={{ fontSize: 13, fontWeight: '600', color: on ? C.ink : faint ? C.soft : C.white }}>{text}</Txt></Tap>;
  const scales = [...Object.entries(SCALES).map(([id, x]) => [id, x.name] as const), ...(key.scale === 'own' ? [['own', 'Own notes'] as const] : [])];
  return (
    <Block title="Key" right={<FindKey />}>
      <View style={s.wrap}>{NOTES.map((n, i) => cell(n, n, `Key of ${n}`, !all && key.root === i, Math.floor((room - 30) / 6), () => set({ root: i, ...(all || key.scale === 'own' ? { scale: 'major' } : {}) }), all))}</View>
      <View style={[s.wrap, { marginTop: 10 }]}>{scales.map(([id, name]) => cell(id, SHORT[id] ?? name, name, key.scale === id, Math.floor((room - 12) / 3), () => { if (id !== 'own') set({ scale: id }); }))}</View>
    </Block>
  );
}
/** The part that repeats, in whole bars. The same one that stands above the tracks. */
function LoopPart() {
  const v = useStudio(), st = studio(), p = v.project, l = loopOf(p), bar = framesPerBar(p), from = Math.round(l.start / bar) + 1, to = Math.max(from, Math.round(l.end / bar)), now = useRef({ from, to }); now.current = { from, to };
  const set = (a: number, b: number) => st.loop({ on: loopOf(st.view.project).on, start: (a - 1) * bar, end: b * bar });
  const one = (name: string, value: number, step: (by: number) => void) => <View style={{ flex: 1 }}><Txt style={{ fontSize: 13, color: C.soft, textAlign: 'center' }}>{name}</Txt><View style={s.count}><Hold label={`${name} earlier`} onStep={() => step(-1)} onDone={() => {}} style={s.countStep}><Txt style={{ fontSize: 22 }}>−</Txt></Hold><Txt style={{ flex: 1, textAlign: 'center', fontSize: 18, fontWeight: '700', fontVariant: ['tabular-nums'] }}>{value}</Txt><Hold label={`${name} later`} onStep={() => step(1)} onDone={() => {}} style={s.countStep}><Txt style={{ fontSize: 22 }}>+</Txt></Hold></View></View>;
  return <Block><View style={s.line}><Txt style={[u.grow, u.rowTitle]}>Loop</Txt><Toggle label="Loop" value={l.on} onChange={(on) => { engine.feel(); st.loop({ ...l, on }); }} /></View>
    <View style={{ flexDirection: 'row', gap: 10, marginTop: 6 }}>{one('First bar', from, (by) => { const n = now.current, a = Math.max(1, Math.min(n.to, n.from + by)); if (a !== n.from) set(a, n.to); })}{one('Last bar', to, (by) => { const n = now.current, b = Math.max(n.from, Math.min(999, n.to + by)); if (b !== n.to) set(n.from, b); })}</View></Block>;
}
function SongPart() {
  const v = useStudio(), st = studio(), [naming, setNaming] = useState<string | null>(null), [parts, setParts] = useState(false), m = v.project.timeSignatures[0] ?? { numerator: 4, denominator: 4 };
  return <><Tempo /><Block title="Time signature"><View style={{ marginTop: 8 }}><Choice value={`${m.numerator}/${m.denominator}`} items={['4/4', '3/4', '2/4', '6/8'].map((x) => [x, x])} onPick={(x) => { const [a, b] = x.split('/').map(Number); st.edit(setBeatsPerBar(st.view.project, a, b), 'Changed the time signature'); }} /></View></Block><Key /><LoopPart />
    <Card><MenuButton label="Song parts" onPress={() => setParts(true)} style={u.row}><View style={u.grow}><Txt style={u.rowTitle}>Song parts</Txt><Txt style={u.note}>Intro, verse and chorus above the tracks</Txt></View><Txt style={{ color: C.soft }}>{v.project.parts?.length ? String(v.project.parts.length) : ''}</Txt><Icon name="right" size={16} color={C.soft} /></MenuButton></Card>
    <PartsMenu open={parts} onClose={() => setParts(false)} />
    <Card><Row title="Save this version" note="Under a name, to come back to" onPress={() => setNaming(`${v.project.title} ${new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`)} /></Card>
    <AskName title="Name this version" action="Save" value={naming} onClose={() => setNaming(null)} onDone={(name) => void st.saveVersion(name)} /></>;
}

// ---- Recording ----

export const askDelay = async (): Promise<void> => { if (await ask({ title: 'Delay fix', text: 'Your phone will play a few short sounds and listen for them. Unplug earphones, turn the volume up and find a quiet place.', yes: 'Start', no: 'Cancel' })) void studio().measureDelay(); };
function Microphones() {
  const v = useStudio(), st = studio(), inputs = useInputs(), has = (x: InputKind) => inputs.some((i) => i.kind === x), chosen = v.settings.input, wired = has('earphones'), now: InputKind = chosen ?? 'phone';
  const one = (k: InputKind, icon: IconName, name: string, note: string, off = false) => { const on = now === k; return <Tap key={k} label={INPUT_NAMES[k]} on={on} disabled={off} onPress={() => { engine.feel(); void st.changeSettings({ input: k }); }} style={[s.mic, on && { backgroundColor: C.brand }]}><Icon name={icon} size={23} color={on ? C.ink : C.white} /><View style={{ flexShrink: 1 }}><Txt lines={1} style={{ fontSize: 15, fontWeight: '700', color: on ? C.ink : C.white }}>{name}</Txt><Txt lines={1} style={{ fontSize: 12, marginTop: 1, color: on ? C.ink : C.soft }}>{note}</Txt></View></Tap>; };
  const usb = inputs.find((i) => i.kind === 'usb');
  return <Block title="Microphone"><View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>{one('phone', 'mic', 'Phone', 'Best sound')}{one('earphones', 'phones', 'Earphones', wired ? 'Plugged in' : 'Not plugged in', !wired && chosen !== 'earphones')}{(usb || chosen === 'usb') && one('usb', 'mixer', 'USB', usb ? 'Plugged in' : 'Not plugged in')}</View></Block>;
}
function RecordingPart({ inside }: { inside: boolean }) {
  const v = useStudio(), st = studio(), nav = useNav(), ms = v.settings.speakerDelayMs, volume = v.settings.clickVolume ?? 0.5, [live, setLive] = useState<number | null>(null);
  return <>
    <Microphones />
    <Block><View style={s.line}><View style={u.grow}><Txt style={u.rowTitle}>Delay fix</Txt><Txt style={u.note}>{ms === undefined ? 'Lines your voice up with the beat' : 'Voice on the beat'}</Txt></View>{ms !== undefined && <Txt style={{ fontWeight: '700', color: C.brand }}>{`${ms.toFixed(0)} ms`}</Txt>}<Tap label="Delay fix" onPress={askDelay} style={s.pill}><Txt style={{ fontSize: 14, fontWeight: '600' }}>Measure</Txt></Tap></View></Block>
    <Block><View style={s.line}><Txt style={[u.grow, u.rowTitle]}>Metronome</Txt>{inside && <Toggle label="Metronome" value={v.click} onChange={st.toggleClick} />}</View>
      <View style={[s.line, { marginTop: 4 }]}><Txt style={{ fontSize: 14, color: C.soft }}>Volume</Txt><View style={u.grow}><Slider calm label="Metronome volume" value={volume} rest={0.5} onChange={setLive} onDone={(clickVolume) => { setLive(null); void st.changeSettings({ clickVolume }); }} /></View><Num plain name="Metronome volume" show={`${Math.round((live ?? volume) * 100)}%`} text={String(Math.round(volume * 100))} note="In percent, from 0 to 100" onSet={(n) => void st.changeSettings({ clickVolume: Math.max(0, Math.min(1, n / 100)) })} style={s.percent} /></View>
      <View style={{ marginTop: 8 }}><Choice value={v.settings.clickSound ?? 'beep'} items={CLICKS.map((x) => [x.id, x.name])} onPick={(x) => void st.setClickSound(x)} /></View></Block>
    <Block title="Count in before recording"><View style={{ marginTop: 8 }}><Choice value={String(v.settings.countInBars ?? 1)} items={[['0', 'Off'], ['1', '1 bar'], ['2', '2 bars']]} onPick={(n) => void st.changeSettings({ countInBars: Number(n) })} /></View></Block>
    <Block title="Song starts earlier"><View style={{ marginTop: 8 }}><Choice value={String(v.settings.leadBars ?? 0)} items={[['0', 'Off'], ['1', '1 bar'], ['2', '2 bars'], ['4', '4 bars']]} onPick={(n) => void st.changeSettings({ leadBars: Number(n) })} /></View><Txt style={[u.note, { marginTop: 8 }]}>You hear the song before the place where you record, instead of the clicks.</Txt></Block>
    <Block><View style={s.line}><View style={u.grow}><Txt style={u.rowTitle}>Hear yourself</Txt><Txt style={u.note}>While you sing, with earphones on a wire</Txt></View><Toggle label="Hear yourself" value={!!v.settings.hear} onChange={() => void st.toggleHear()} /></View>
      {!!v.settings.hear && <><View style={[s.line, { marginTop: 4 }]}><Txt style={{ fontSize: 14, color: C.soft }}>Volume</Txt><View style={u.grow}><Slider calm label="How loud you hear yourself" value={((v.settings.hearDb ?? 0) + 24) / 36} rest={24 / 36} onChange={(x) => engine.setMouth(Math.pow(10, (x * 36 - 24) / 20), -1)} onDone={(x) => void st.changeSettings({ hearDb: Math.round((x * 36 - 24) * 2) / 2 })} /></View><Num plain name="How loud you hear yourself" show={`${(v.settings.hearDb ?? 0) > 0 ? '+' : ''}${(v.settings.hearDb ?? 0).toFixed(1)} dB`} text={String(v.settings.hearDb ?? 0)} note="In dB, from -24 to 12" onSet={(n) => void st.changeSettings({ hearDb: Math.max(-24, Math.min(12, n)) })} style={s.percent} /></View><Txt style={[u.note, { marginTop: 6 }]}>Your voice comes through the effects of its track, as late as your phone is. Under 15 ms feels natural, over 30 you hear an echo. Then one ear without the earphone is better. Your recording is never late.</Txt></>}</Block>
    {inside && <Block><View style={s.line}><Txt style={[u.grow, u.rowTitle]}>Snap to beat</Txt><Toggle label="Snap to beat" value={v.snap} onChange={(snap) => st.set({ snap })} /></View></Block>}
    <Card><Row title="Input level" note="Finds the right distance to the microphone" onPress={async () => { await st.stop(); nav.go({ name: 'inputLevel' }); }} /></Card>
  </>;
}

// ---- Engine ----

function Gauge({ share, text, name, warn }: { share: number; text: string; name: string; warn?: boolean }) {
  const long = 2 * Math.PI * 31;
  return <View accessible accessibilityLabel={`${name}: ${text}`} style={{ flex: 1, alignItems: 'center' }}><View style={{ width: 74, height: 74, alignItems: 'center', justifyContent: 'center' }}><Svg width={74} height={74} style={[StyleSheet.absoluteFill, { transform: [{ rotate: '-90deg' }] }]}><Circle cx={37} cy={37} r={31} stroke="#2C302C" strokeWidth={7} fill="none" />{share > 0.005 && <Circle cx={37} cy={37} r={31} stroke={warn ? C.warn : C.brand} strokeWidth={7} strokeLinecap="round" strokeDasharray={[long * Math.min(1, share), long]} fill="none" />}</Svg><Txt style={{ fontSize: text.length > 4 ? 13 : 16, fontWeight: '700' }}>{text}</Txt></View><Txt style={{ fontSize: 13, color: C.soft, marginTop: 6 }}>{name}</Txt></View>;
}
const costs = new Map<string, number>(); // of one processor core, measured once
export const mb = (bytes: number) => (bytes < 1e6 ? 'Under 1 MB' : bytes < 1e9 ? `${Math.round(bytes / 1e6)} MB` : `${(bytes / 1e9).toFixed(1)} GB`);
/** Clears what can be made again, of one song or of all. */
export async function tidyStorage(size: number, id: string | undefined, then: () => unknown): Promise<void> {
  if (!await ask({ title: 'Storage', text: `${id ? 'This song uses' : 'Your songs use'} ${mb(size)}. Finished exports and helper files can be cleared. Your recordings, beats and versions always stay.`, yes: 'Clear', no: 'Cancel' })) return;
  await tidyFiles(id); await then(); studio().say('Cleared', null, true);
}
function EnginePart({ inside }: { inside: boolean }) {
  const v = useStudio(), st = studio(), nav = useNav(), level = st.level(), d = st.phone, p = v.project, [now, setNow] = useState({ load: 0, memory: 0 }), [top, setTop] = useState<{ name: string; share: number } | null>(null), [kept, setKept] = useState<number | null>(null), [size, setSize] = useState<number | null>(null);
  useEffect(() => { const look = () => { const i = engine.deviceInfo(); setNow({ load: engine.status().load95 || 0, memory: i.memoryMb ? 1 - (i.freeMemoryMb ?? 0) / i.memoryMb : 0 }); }; look(); const t = setInterval(look, 1000); return () => clearInterval(t); }, []);
  const types = inside ? [...new Set(p.tracks.filter((t) => !t.effectsOff).flatMap((t) => t.effects.filter((e) => e.enabled).map((e) => e.type)))].join() : '';
  useEffect(() => {
    let here = true;
    void (async () => { let best: { name: string; share: number } | null = null; for (const type of types.split(',').filter(Boolean)) { if (!costs.has(type)) costs.set(type, await engine.effectCost(type).catch(() => 0)); const n = p.tracks.reduce((k, t) => k + (t.effectsOff ? 0 : t.effects.filter((e) => e.enabled && e.type === type).length), 0), share = costs.get(type)! * n; if (!best || share > best.share) best = { name: unitOf(type)?.name ?? type, share }; } if (here) setTop(best); })();
    return () => { here = false; };
  }, [types]);
  const look = () => { setSize(inside ? sizeOf(p.id) : sizeOf()); if (inside) void listVersions(p.id).then((l) => setKept(l.length)).catch(() => {}); };
  useEffect(look, [p.id]);
  const most = LEVELS[level].tracks, word = now.load >= 0.7 ? 'Close to the limit' : now.load >= 0.5 ? 'Working hard' : 'Running well';
  const tidy = () => tidyStorage(size ?? 0, inside ? p.id : undefined, look);
  return <>
    <Block title="Your phone right now" right={<Txt style={{ fontSize: 13, fontWeight: '700', color: now.load >= 0.5 ? C.warn : C.brand }}>{word}</Txt>}><View style={{ flexDirection: 'row', marginTop: 12 }}><Gauge name="Power" share={now.load} text={`${Math.round(now.load * 100)}%`} warn={now.load >= 0.5} />{inside && <Gauge name="Tracks" share={p.tracks.length / most} text={`${p.tracks.length} of ${most}`} />}<Gauge name="Memory" share={now.memory} text={`${Math.round(now.memory * 100)}%`} warn={now.memory > 0.92} /></View></Block>
    <Card style={{ paddingTop: 12 }}><Txt style={{ fontSize: 15, fontWeight: '600', paddingHorizontal: 18, marginBottom: 2 }}>Audio performance</Txt>{(Object.keys(LEVELS) as Level[]).map((l, i) => <View key={l}>{i > 0 && <Line />}<Radio title={{ basic: 'High stability', standard: 'Balanced', fast: 'Low latency' }[l]} note={`${l === suggestedLevel(d) ? 'Best for your phone' : { basic: 'If the sound crackles', standard: 'For most phones', fast: 'For strong phones' }[l]}, ${LEVELS[l].tracks} tracks`} on={l === level} onPress={() => { engine.feel(); void st.changeSettings({ level: l }); }} /></View>)}</Card>
    {glassHere && <Block><View style={s.line}><View style={u.grow}><Txt style={u.rowTitle}>Glass</Txt><Txt style={u.note}>See the song through menus and bars. Off is lighter for the phone</Txt></View><Toggle label="Glass" value={v.settings.glass !== false} onChange={(glass) => { engine.feel(); void st.changeSettings({ glass }); }} /></View></Block>}
    <Card>{inside && top && <><Row title="Heaviest effect" value={`${top.name}, ${Math.max(1, Math.round(top.share * 100))}%`} onPress={() => { const x = [...costs.keys()].map(unitOf).find((q) => q?.name === top.name); if (x) st.openUnit(x); }} /><Line /></>}
      {inside && kept !== null && <><Row title="Version history" value={`${kept} saved`} onPress={async () => { const gone = await st.leaving(() => nav.go({ name: 'studio' })); if (gone) nav.go(gone === 'left' ? { name: 'song', id: p.id } : { name: 'songs' }); }} /><Line /></>}
      <Row title="Storage" value={size === null ? undefined : mb(size)} onPress={tidy} /><Line /><Row title="Test the engine" onPress={async () => { if (inside) await st.stop(); nav.go({ name: 'phoneTest' }); }} /></Card>
    {inside && <Card><Row title="MIDI keyboard" note="Play with real keys over USB" onPress={() => st.set({ tab: 'tracks', page: 'keyboard', panel: '', mixer: false })} /></Card>}
  </>;
}
function AboutPart() {
  const nav = useNav(), d = studio().phone;
  return <Card><Row title="Million Studio" note={`Test version ${version}. Works without internet. No adverts.`} /><Line /><Row title="Open-source licences" onPress={() => nav.go({ name: 'licences' })} /><Line /><Row title="This phone" note={`${d.maker} ${d.model}, Android ${d.android}, ${(d.memoryMb / 1024).toFixed(1)} GB memory`} /></Card>;
}

// ---- The pages ----

function Tabs({ items, at, onGo, low }: { low?: boolean; items: string[]; at: number; onGo: (i: number) => void }) {
  return <Pills line style={[s.tabs, low && { marginBottom: 0 }]} value={items[at]} onPick={(x) => { engine.feel(); onGo(items.indexOf(x)); }} items={items.map((x) => ({ id: x, label: x, style: { height: 42, justifyContent: 'center' }, face: (on) => <Txt style={{ fontSize: 16, fontWeight: '700', color: on ? C.white : 'rgba(255,255,255,0.6)' }}>{x}</Txt> }))} />;
}
const PARTS: Page[] = ['', 'recording', 'engine'];
export function StudioSettings({ onEdge }: { onEdge?: (by: -1 | 1) => void }) {
  const v = useStudio(), st = studio(), at = Math.max(0, PARTS.indexOf(v.page)), go = (i: number) => st.set({ page: PARTS[i] }), above = useContext(AboveContext), below = useContext(BelowContext);
  // The three names stand on the glass as well, and the page goes on under both.
  return <View style={u.grow}><View style={{ position: 'absolute', left: 0, right: 0, top: above, zIndex: 2 }}>{above > 0 && <Frost of="settings" corner={0} lens={0} whole={C.black} />}<Tabs items={['Song', 'Recording', 'Audio Engine']} at={at} onGo={go} low /></View><Under id="settings" style={u.grow}><Pages at={at} count={3} onGo={go} onEdge={onEdge && ((by) => { if (by < 0) onEdge(by); })}><KeptScroll key={at} id={`studio/settings//////${at}`} showsVerticalScrollIndicator={false} contentContainerStyle={[s.page, { paddingTop: above + 52, paddingBottom: 20 + below }]}>{at === 0 ? <SongPart /> : at === 1 ? <RecordingPart inside /> : <EnginePart inside />}</KeptScroll></Pages></Under></View>;
}
export function Settings({ onEdge }: { onEdge?: (by: -1 | 1) => void }) {
  const [at, setAt] = useKept('screen/settings//at', 0), below = useBelow();
  return <View style={u.grow}><Txt style={s.title}>Settings</Txt><Tabs items={['Recording', 'Audio Engine', 'About']} at={at} onGo={setAt} /><Pages at={at} count={3} onGo={setAt} onEdge={onEdge && ((by) => { if (by < 0) onEdge(by); })}><KeptScroll key={at} id={`screen/settings//${at}`} showsVerticalScrollIndicator={false} contentContainerStyle={[s.page, { paddingBottom: below }]}>{at === 0 ? <RecordingPart inside={false} /> : at === 1 ? <EnginePart inside={false} /> : <AboutPart />}</KeptScroll></Pages></View>;
}

const s = StyleSheet.create({
  title: { fontSize: 30, fontWeight: '800', letterSpacing: -0.6, paddingHorizontal: 20, paddingTop: 16 }, tabs: { flexDirection: 'row', gap: 26, paddingHorizontal: 20, marginBottom: 10 }, page: { paddingHorizontal: 14, gap: 10, paddingBottom: 20 },
  block: { borderRadius: 22, backgroundColor: C.card, padding: 16, paddingVertical: 14 }, head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 22 }, line: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 38 }, percent: { width: 42, textAlign: 'right', fontSize: 14, fontVariant: ['tabular-nums'] },
  tempo: { flexDirection: 'row', alignItems: 'center', height: 68, borderRadius: 16, backgroundColor: C.black, marginTop: 10 }, step: { width: 74, height: 68, alignItems: 'center', justifyContent: 'center' }, bpm: { textAlign: 'center', fontSize: 36, fontWeight: '800', fontVariant: ['tabular-nums'] }, small: { height: 42, borderRadius: 13, backgroundColor: '#2C302C', alignItems: 'center', justifyContent: 'center' },
  count: { height: 46, borderRadius: 13, backgroundColor: C.black, flexDirection: 'row', alignItems: 'center', marginTop: 6 }, countStep: { width: 44, height: 46, alignItems: 'center', justifyContent: 'center' },
  choice: { flexDirection: 'row', padding: 3, borderRadius: 13, backgroundColor: C.black, alignSelf: 'flex-start' }, wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 }, cell: { height: 37, borderRadius: 11, backgroundColor: '#2C302C', alignItems: 'center', justifyContent: 'center' },
  mic: { flex: 1, height: 74, borderRadius: 16, backgroundColor: '#2C302C', flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12 }, pill: { height: 34, borderRadius: 17, paddingHorizontal: 14, backgroundColor: '#2C302C', justifyContent: 'center' },
});
