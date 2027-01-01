// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import { findRegion, framesPerBar, framesPerBeat } from '../edit';
import { engine } from '../engine';
import { pickSound, putPart, shapeOf, soundOfClip } from '../making';
import { ARP_RATES, ARPS, fromPlayed, helps, INSTRUMENTS, KINDS, knobOf, knobsOf, NO_HELP, quantise, readyIns, samplerOf, STACKS, ZONE, type Fingers, type Ins, type Kind, type PartKnob, type ReadyIns, type ZoneSpec } from '../parts';
import { studio, useStudio } from '../studio';
import { placeName } from '../trail';
import { keyName, midiName } from '../tune';
import { Piano, useHands, useMidi, useRound } from '../ui/hands';
import { KeptScroll, useKept } from '../ui/keep';
import { Bare, Button, Menu, MenuButton, Txt, u } from '../ui/parts';
import { Icon } from '../ui/icons';
import { Ready } from '../ui/Ready';
import { Chips, Head, Row, side, Small, t as q, ToolTop, Wave } from '../ui/tool';
import { useScreen } from '../ui/screen';
import { C, colorOfTrack } from '../ui/theme';
import { usePart } from './Roll';

// Milli Synth, Bass, Keys and Sampler. Knobs above, keys below. What is played
// while it records becomes notes, and the notes a clip.

const SNAPS = [{ id: 0, name: 'As played' }, { id: 0.5, name: 'Half' }, { id: 1, name: 'On the grid' }] as const;
function Knob({ k, ins, color, onSet }: { k: PartKnob; ins: Ins; color: string; onSet: (x: number) => void }) {
  const now = knobOf(ins, k), toX = (n: number) => (k.log ? Math.log(Math.max(k.min, n) / k.min) / Math.log(k.max / k.min) : (n - k.min) / (k.max - k.min)), fromX = (x: number) => (k.log ? k.min * (k.max / k.min) ** x : k.min + x * (k.max - k.min)), pct = k.max - k.min <= 1.01;
  if (k.names) return <View style={{ gap: 6 }}><Txt style={{ fontSize: 13.5, fontWeight: '600' }}>{k.name}</Txt><Chips name={k.name} wrap={k.names.length > 5} items={k.names.map((name, id) => ({ id, name }))} value={Math.round(now)} onPick={onSet} /></View>;
  return <Row name={k.name} note={k.help} wide={104} color={color} value={toX(now)} rest={toX(k.rest)} show={(x) => k.show(fromX(x))} text={(x) => String(Math.round(fromX(x) * (pct ? 100 : 1) * 10) / 10)} read={(n) => toX(Math.max(k.min, Math.min(k.max, n / (pct ? 100 : 1))))} onDone={(x) => onSet(Math.round(fromX(x) * 1000) / 1000)} />;
}
export function InstrumentPage() {
  const v = useStudio(), st = studio(), p = v.project, { wide, width } = useScreen(), { part, into, change, keep } = usePart(), ins = part.ins.kind === 'drums' ? readyIns('keys-grand') : part.ins, groups = knobsOf(ins.kind), [group, setGroup] = useKept<string>(`instrument/${ins.kind}`, groups[0].name), shown = groups.find((g) => g.name === group) ?? groups[0], [octave, setOctave] = useKept<number>('instrument/octave', 0), [snap, setSnap] = useKept<number>('instrument/snap', 1), [taking, setTaking] = useState(-1), [menu, setMenu] = useState<'' | 'rate' | 'sound'>(''), [shape, setShape] = useState<number[]>([]), [on, setOn] = useState(false), old = useRef<Ins | null>(null);
  const track = into ? findRegion(p, into)!.track : p.tracks.find((t) => t.name === ins.name), color = track ? colorOfTrack(track) : C.brand, f: Fingers = part.fingers ?? NO_HELP, setF = (x: Partial<Fingers>) => change({ fingers: { ...f, ...x } }), setIns = (x: Ins) => change({ ins: x }), busy = !!v.busy || v.mode === 'recording', zone = ins.kind === 'sampler' ? ins.zones?.[0] : undefined, sound = zone?.asset ? p.assets.find((a) => a.id === zone.asset) : undefined, setZone = (x: Partial<ZoneSpec>) => zone && setIns({ ...ins, zones: [{ ...zone, ...x }] });
  useHands(ins.kind === 'sampler' && !zone ? null : ins, part.fingers, p.key, track?.id ?? ''); const keys = useMidi(); useRound(part, on && taking < 0, into ? findRegion(p, into)!.region.start : 0);
  useEffect(() => { let here = true; if (sound) void shapeOf(sound, 0, sound.frames).then((x) => here && setShape(x)).catch(() => {}); else setShape([]); return () => { here = false; }; }, [sound?.id]);
  // Leaving the page while it writes down would lose what was played.
  const note = useRef({ taking, done: async () => {} }); useEffect(() => () => { if (note.current.taking >= 0) { engine.writeDown(false); if (studio().view.mode === 'playing') void studio().stop(); } }, []);
  const done = async () => {
    const rows = engine.playedNotes(), from = taking; engine.writeDown(false); setTaking(-1); await st.stop();
    if (!rows.some((r) => r.on)) { st.say('Nothing was played'); return; }
    const one = framesPerBeat(p), bar = framesPerBar(p), first = Math.floor(Math.max(0, (rows.find((r) => r.on)!.frame - 2200 - from)) / bar), raw = fromPlayed(rows, from + first * bar, one, 2200), notes = snap ? quantise(raw, 0.25, snap) : raw, bars = Math.max(1, Math.min(32, Math.ceil(Math.max(...notes.map((n) => n.at + Math.min(n.beats, 0.25))) / part.beats - 0.01))), made = { ...part, ins, notes, bars, over: 1 };
    const clip = await putPart(made, '', from + first * bar); if (clip) keep({ clip, part: made });
  };
  note.current = { taking, done };
  useEffect(() => { if (taking >= 0 && v.mode === 'stopped' && !v.busy) void done(); }, [v.mode]);
  const begin = async () => { setOn(false); const from = await st.playAlong(); if (from < 0) return; engine.writeDown(true); setTaking(from); };
  const kind = (k: Kind) => { if (k === ins.kind) return; if (k === 'sampler') { const x = soundOfClip(v.regionId); setIns(x ? { ...samplerOf(x.asset.id, x.name, 60), zones: [{ ...ZONE, name: x.name, asset: x.asset.id, start: x.start, end: x.end }] } : { kind: 'sampler', preset: '', name: 'Milli Sampler', knobs: {}, zones: [] }); return; } setIns(readyIns(INSTRUMENTS.find((x) => x.ins.kind === k)!.id)); };
  const whites = wide ? 19 : width < 345 ? 9 : 10, low = 48 + 12 * octave, foot = taking >= 0 ? <Button kind="main" icon="stop" label="Stop and keep it" style={wide ? { minHeight: 36, height: 36, borderRadius: 18, paddingHorizontal: 14, marginRight: 8 } : u.grow} onPress={() => void done()} /> : <><Button kind="main" icon="mic" label="Record" disabled={busy || (ins.kind === 'sampler' && !zone)} style={wide ? { minHeight: 36, height: 36, borderRadius: 18, paddingHorizontal: 14 } : { flex: 1.6 }} onPress={() => void begin()} /><Button icon="keys" label="Notes" style={wide ? { minHeight: 36, height: 36, borderRadius: 18, paddingHorizontal: 14, marginRight: 8 } : u.grow} onPress={() => st.set({ page: 'roll' })} /></>;
  return (
    <View style={u.grow}>
      <ToolTop title={KINDS.find((k) => k.id === ins.kind) ? `Milli ${KINDS.find((k) => k.id === ins.kind)!.name}` : 'Instrument'} help="instrument" foot={<View style={{ flexDirection: 'row', gap: 8 }}>{foot}</View>}><Ready kind="instruments" title="Instruments" color={color} items={INSTRUMENTS} groups={['Leads', 'Plucks', 'Pads', 'Brass', '808', 'Bass', 'Piano', 'Organ', 'Plucked', 'Bells']} now={ins.preset} disabled={busy} begin={() => { old.current = ins; }} run={(x: ReadyIns) => change({ ins: JSON.parse(JSON.stringify(x.ins)) as Ins }, true)} drop={() => { if (old.current) change({ ins: old.current }, true); }} play={part.notes.length ? { on, toggle: () => setOn(!on) } : undefined}
        own={(o) => ({ id: o.id, name: o.name, note: '', group: 'Mine', own: true, ins: { ...(o.data as Ins), name: o.name, preset: o.id } })} mine={() => (ins.zones?.length ? null : ins)} /></ToolTop>
      <KeptScroll id={placeName(v)} style={u.grow} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingTop: 2, paddingBottom: 14, gap: 12 }}>
        <View style={side}><Chips name="Instrument" items={KINDS} value={ins.kind} color={color} onPick={kind} /></View>
        {ins.kind === 'sampler' && <View style={[side, q.card]}><Head name={zone ? zone.name : 'Which sound'}><Small icon="folder" name={zone ? 'Other sound' : 'Choose a sound'} onPress={() => setMenu('sound')} /></Head>
          {zone ? <><Wave name="The sound" height={84} shape={shape} length={1000} color={color} marks={[{ at: zone.start * 1000, label: 'Where it starts', on: true }, { at: zone.end * 1000, label: 'Where it ends', on: true }]} part={{ from: zone.start * 1000, to: zone.end * 1000 }} onPull={(i, x) => setZone(i ? { end: Math.max(zone.start + 0.01, Math.min(1, x / 1000)) } : { start: Math.max(0, Math.min(zone.end - 0.01, x / 1000)) })} />
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><Txt style={{ fontSize: 13.5, fontWeight: '600', flex: 1 }}>Its own note</Txt><Bare icon="minus" size={16} label="Half a tone lower" onPress={() => setZone({ root: Math.max(12, zone.root - 1) })} /><Txt style={{ width: 40, textAlign: 'center', fontWeight: '700' }}>{midiName(zone.root)}</Txt><Bare icon="plus" size={16} label="Half a tone higher" onPress={() => setZone({ root: Math.min(115, zone.root + 1) })} />{v.regionId && soundOfClip(v.regionId)?.asset.id === zone.asset ? <Small icon="wand" name="Find it" disabled={busy} onPress={() => void st.noteOf(v.regionId).then((n) => { if (n) setZone({ root: Math.round(n) }); else st.say('It has no clear note'); })} /> : null}</View>
            <View style={{ flexDirection: 'row', gap: 6 }}><Small icon="loop" name="Goes round" on={zone.loop} onPress={() => setZone({ loop: !zone.loop })} /><Small icon="reverse" name="Backwards" on={zone.reverse} onPress={() => setZone({ reverse: !zone.reverse })} /></View>
            <Row name="Comes in" color={color} value={Math.cbrt(zone.attack / 2000)} rest={0.08} show={(x) => `${Math.round(x ** 3 * 2000)} ms`} text={(x) => String(Math.round(x ** 3 * 2000))} read={(n) => Math.cbrt(n / 2000)} onDone={(x) => setZone({ attack: Math.round(x ** 3 * 2000) })} /><Row name="Goes out" color={color} value={Math.cbrt(zone.release / 4000)} rest={Math.cbrt(60 / 4000)} show={(x) => `${Math.round(x ** 3 * 4000)} ms`} text={(x) => String(Math.round(x ** 3 * 4000))} read={(n) => Math.cbrt(n / 4000)} onDone={(x) => setZone({ release: Math.round(x ** 3 * 4000) })} /><Row name="Tone" color={color} value={(zone.tone + 1) / 2} rest={0.5} show={(x) => { const n = Math.round((x * 2 - 1) * 100); return n ? `${n < 0 ? 'Dark' : 'Thin'} ${Math.abs(n)}` : 'Even'; }} text={(x) => String(Math.round((x * 2 - 1) * 100))} read={(n) => (n / 100 + 1) / 2} onDone={(x) => setZone({ tone: Math.round((x * 2 - 1) * 100) / 100 })} /></> : <Txt style={{ color: C.soft, fontSize: 13, lineHeight: 19 }}>A hum, a word, a bottle: choose it, and play it on the keys below</Txt>}
        </View>}
        <View style={[side, q.card, { gap: 10 }]}>{groups.length > 1 && <Chips name="Knobs" items={groups.map((g) => ({ id: g.name, name: g.name }))} value={shown.name} onPick={setGroup} wrap={groups.length > 5} />}{shown.knobs.map((k) => <Knob key={k.key} k={k} ins={ins} color={color} onSet={(x) => setIns({ ...ins, knobs: { ...ins.knobs, [k.key]: x } })} />)}</View>
        <View style={[side, q.card, { gap: 10 }]}><Head name="Help for the fingers">{helps(f) && <Small icon="undo" name="None" onPress={() => change({ fingers: undefined })} />}</Head>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><View style={u.grow}><Txt style={{ fontSize: 14, fontWeight: '700' }}>Milli Scale</Txt><Txt style={{ fontSize: 12.5, color: C.soft }}>{p.key ? `Every key is a note of ${keyName(p.key)}` : 'Choose the key of the song first'}</Txt></View><Small name={f.scale ? 'On' : 'Off'} label="Milli Scale" on={f.scale} disabled={!p.key} onPress={() => setF({ scale: !f.scale })} /></View>
          <Txt style={{ fontSize: 14, fontWeight: '700' }}>Milli Chords</Txt><Chips name="Milli Chords" wrap items={STACKS} value={f.chord} onPick={(chord) => setF({ chord })} />
          <View style={{ flexDirection: 'row', alignItems: 'center' }}><Txt style={{ fontSize: 14, fontWeight: '700', flex: 1 }}>Milli Arp</Txt>{f.arp > 0 && <MenuButton label="How fast" onPress={() => setMenu('rate')} style={q.small}><Txt style={{ fontSize: 12.5, fontWeight: '700' }}>{ARP_RATES[f.rate]?.name}</Txt><Icon name="chev" size={11} color={C.soft} /></MenuButton>}</View><Chips name="Milli Arp" wrap items={ARPS.map((name, id) => ({ id, name }))} value={f.arp} onPick={(arp) => setF({ arp })} />
          {f.arp > 0 && <><View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><Txt style={{ fontSize: 13.5, fontWeight: '600', flex: 1 }}>Octaves</Txt>{[1, 2, 3, 4].map((n) => <Small key={n} name={String(n)} label={`${n} octaves`} on={f.octaves === n} onPress={() => setF({ octaves: n })} />)}</View><Row name="Length" color={color} value={f.gate} rest={0.7} show={(x) => `${Math.round(Math.max(0.05, x) * 100)}%`} onDone={(gate) => setF({ gate: Math.max(0.05, gate) })} /><Row name="Swing" color={color} value={f.swing} rest={0} show={(x) => `${Math.round(x * 100)}%`} onDone={(swing) => setF({ swing })} /></>}
        </View>
        <View style={[side, { gap: 8 }]}><Head name="When I record, notes land" /><Chips name="Notes land" items={SNAPS} value={snap as 0 | 0.5 | 1} onPick={setSnap} /></View>
      </KeptScroll>
      <View style={{ gap: 6, paddingTop: 6 }}>
        <View style={[side, { flexDirection: 'row', alignItems: 'center', height: 30 }]}><Txt lines={1} style={[u.grow, { fontSize: 12.5, color: taking >= 0 ? C.brand : C.soft, fontWeight: '600' }]}>{taking >= 0 ? 'Writing down what you play' : keys.length ? keys[0] : ins.name}</Txt><Bare icon="minus" size={16} label="An octave lower" disabled={octave <= -3} onPress={() => { setOctave(octave - 1); engine.midiShift(0); }} /><Txt style={{ fontSize: 12.5, fontWeight: '700', width: 30, textAlign: 'center' }}>{`C${3 + octave}`}</Txt><Bare icon="plus" size={16} label="An octave higher" disabled={octave >= 3} onPress={() => setOctave(octave + 1)} /></View>
        <Piano low={Math.max(0, Math.min(96, low))} whites={whites} color={color} height={wide ? 104 : 136} songKey={p.key} />
      </View>
      {!wide && <View style={q.foot}>{foot}</View>}
      <Menu pop color={color} onClose={() => setMenu('')} items={menu === 'rate' ? ARP_RATES.map((x, i) => ({ label: x.name, on: f.rate === i, onPress: () => setF({ rate: i }) })) : menu === 'sound' ? [
        { label: 'The chosen clip', note: soundOfClip(v.regionId)?.name ?? 'Tap a clip in the song first', icon: 'cWave', disabled: !soundOfClip(v.regionId), onPress: () => { const x = soundOfClip(v.regionId)!; setIns({ ...samplerOf(x.asset.id, x.name, zone?.root ?? 60), zones: [{ ...ZONE, name: x.name, asset: x.asset.id, start: x.start, end: x.end }] }); } },
        { label: 'From the sound library', icon: 'folder', onPress: () => pickSound('Milli Sampler', (x) => setIns(x.drum ? { ...samplerOf('', x.name, 60), zones: [{ ...ZONE, name: x.name, drum: x.drum }] } : samplerOf(x.asset!, x.name, 60))) },
      ] : null} />
    </View>
  );
}
