// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';

import { findRegion, framesPerBeat, regions } from '../edit';
import { engine, type HitAt, type WarpKind } from '../engine';
import { beatsPerBar, tempoOf } from '../format';
import { dropWarp, hearUnwarped, hearWarp, hitsIn, putWarp, shapeOf, uriOf } from '../making';
import { studio, useStudio } from '../studio';
import { placeName } from '../trail';
import { Footed } from '../ui/Footed';
import { useKept } from '../ui/keep';
import { Num } from '../ui/Num';
import { Button, Menu, MenuButton, Txt, u } from '../ui/parts';
import { Icon } from '../ui/icons';
import { Ready } from '../ui/Ready';
import { Chips, Empty, Foot, Head, Row, side, Small, t as q, ToolTop, useHeard, Wave } from '../ui/tool';
import { useScreen } from '../ui/screen';
import { C, colorOfTrack } from '../ui/theme';
import { addMark, dropMark, GRIDS, heard, KIND_NAMES, marksOf, moved, pieceFor, pinsOf, pullMark, PULLS, slower, suggestKind, toGrid, type Mark, type Pull } from '../warp';

// Time Warp: the chosen clip with a line on every word or hit. A line that is
// pulled takes the sound along. Its neighbours stay where they are.

interface Kept { clip: string; sound: string; marks: Mark[]; kind: WarpKind; pull: Pull; many: number; own?: number }
export function WarpPage() {
  const v = useStudio(), st = studio(), { wide } = useScreen(), p = v.project, beat = framesPerBeat(p), bpm = tempoOf(p), f = findRegion(p, v.regionId), piece = useMemo(() => pieceFor(p, v.regionId), [p, v.regionId]);
  const [kept, keep] = useKept<Kept | null>('warp/now', null), [shape, setShape] = useState<number[]>([]), [hits, setHits] = useState<HitAt[] | null>(null), [at, setAt] = useState(-1), [aside, setAside] = useState(false), old = useRef<Kept | null>(null), pulls = useRef<Mark[] | null>(null);
  const sound = piece ? `${piece.asset.id}/${piece.from}/${piece.length}` : '', fits = kept && piece && kept.clip === piece.region && kept.sound === sound;
  useEffect(() => {
    if (!piece) return;
    let on = true; setShape([]); setHits(null);
    void shapeOf(piece.asset, piece.from, piece.length).then((x) => on && setShape(x)).catch(() => {});
    void hitsIn(piece.asset, piece.from, piece.length).then((h) => { if (!on) return; setHits(h); if (fits) return; const m = piece.made, kind = m?.kind ?? suggestKind(f?.track.role ?? '', `${f?.track.name} ${piece.asset.name}`, h, piece.length / 48000); keep({ clip: piece.region, sound, kind, marks: m?.marks ?? marksOf(h, piece.length, 0.8), pull: { grid: 3, strength: 0, swing: 0 }, many: 0.8, ...(m?.beat ? { own: m.beat } : {}) }); }).catch(() => on && setHits([]));
    return () => { on = false; };
  }, [sound, piece?.region]);
  useEffect(() => () => studio().hushSound(), []);
  const after = useHeard('warp'), before = useHeard('unwarped');
  // What is drawn is the sound as it will be heard. It stands before the way out, as every page has to ask for the same things each time.
  const marksNow = fits ? kept!.marks : null, longNow = piece?.length ?? 0;
  const drawn = useMemo(() => { if (!shape.length || !longNow || !marksNow || !moved(marksNow)) return shape; const n = shape.length, out = new Array<number>(n).fill(0); for (let i = 0; i < n; i++) { const to = (heard(marksNow, longNow, (i / n) * longNow) / longNow) * n, next = (heard(marksNow, longNow, ((i + 1) / n) * longNow) / longNow) * n; for (let x = Math.floor(to); x < Math.max(Math.floor(to) + 1, Math.ceil(next)) && x < n; x++) out[x] = Math.max(out[x], shape[i]); } return out; }, [shape, marksNow, longNow]);
  if (!f || !piece) return <View style={u.grow}><ToolTop title="Time Warp" help="warp" /><Empty icon="stretch" text={f ? 'This clip has several sounds in it. Merge it into one first' : 'Tap a clip in the song, then come back here'}>{f ? <Button icon="join" label="Merge it" onPress={() => void st.merge([f.region.id])} /> : <Button icon="tracks" label="To the song" onPress={() => st.set({ tab: 'tracks', page: '', panel: '' })} />}</Empty></View>;
  const color = colorOfTrack(f.track), ready = !!fits && !!hits, k: Kept = fits ? kept! : { clip: piece.region, sound, marks: [], kind: 'voice', pull: { grid: 3, strength: 0, swing: 0 }, many: 0.8 }, busy = v.mode === 'recording' || !!v.busy, slow = slower({ beat: k.own }, bpm), change = (x: Partial<Kept>) => keep({ ...k, ...x }), start = piece.start, best = hits ? suggestKind(f.track.role, `${f.track.name} ${piece.asset.name}`, hits, piece.length / 48000) : null;
  // Everything here counts in the time of the first sound. What follows the song is stretched as a whole on top of that.
  const grid = beat / slow, place = start / slow, pulled = (pull: Pull, marks = k.marks) => toGrid(marks, piece.length, pull, place, grid), total = pinsOf(k.marks, piece.length, slow).frames, same = !!piece.made && JSON.stringify(piece.made.marks) === JSON.stringify(k.marks.map((m) => ({ at: Math.round(m.at), to: Math.round(m.to) }))) && piece.made.kind === k.kind && (piece.made.beat ?? 0) === (k.own ?? 0), still = !piece.made && !moved(k.marks) && Math.abs(slow - 1) < 0.001 && !k.own;
  const step = grid * (GRIDS[k.pull.grid] ?? GRIDS[3]).beats, first = Math.ceil(place / step), lines = Array.from({ length: Math.min(400, Math.max(0, Math.floor((place + piece.length) / step) - first + 1)) }, (_, i) => ({ at: (first + i) * step + (Math.abs((first + i) % 2) === 1 ? k.pull.swing * step * 0.5 : 0) - place, strong: Math.abs((((first + i) * step) / grid) % beatsPerBar(p)) < 0.01 })).filter((l) => l.at >= 0 && l.at <= piece.length);
  const setPull = (x: Partial<Pull>) => { const pull = { ...k.pull, ...x }; change({ pull, marks: pulled(pull) }); }, foot = <Foot heard={v.heard === 'warp'} listen={() => void hearWarp(piece, k.marks, k.kind, k.own)} go={piece.made ? 'Change it' : 'Warp it'} disabled={busy || !ready} still={same || still} onGo={() => void putWarp(piece, k.marks, k.kind, k.own)} more={<MenuButton label="More" onPress={() => setAside(true)} style={[q.aside, wide && { width: 36, height: 36 }]}><Icon name="more" size={18} /></MenuButton>} />;
  const ownTempo = piece.asset.bpm && piece.asset.bpm > 0 ? piece.asset.bpm : piece.made ? piece.made.bpm : bpm;
  return (
    <View style={u.grow}>
      <ToolTop title="Time Warp" help="warp" foot={foot}><Ready kind="warp" title="Time Warp" color={color} items={PULLS} groups={['Voice', 'Drums']} disabled={busy || !ready} play={{ on: v.heard === 'warp', toggle: () => void hearWarp(piece, k.marks, k.kind, k.own) }} now={PULLS.find((x) => JSON.stringify(x.pull) === JSON.stringify(k.pull) && (!x.kind || x.kind === k.kind))?.id}
        begin={() => { old.current = k; }} run={(x) => { const pull = x.pull, kind = x.kind ?? old.current?.kind ?? k.kind; change({ pull, kind, marks: pulled(pull) }); }} drop={() => { if (old.current) keep(old.current); }} own={(o) => ({ ...(o.data as { pull: Pull; kind: WarpKind }), id: o.id, name: o.name, note: '', group: 'Mine', own: true })} mine={() => ({ pull: k.pull, kind: k.kind })} /></ToolTop>
      <Footed foot={!wide && foot} id={placeName(v)} style={u.grow} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingTop: 4, paddingBottom: 18, gap: 16 }}>
        <View style={side}><Wave name="The clip. Hold to add a line" height={140} shape={drawn} length={piece.length} color={color} lines={lines} at={after >= 0 ? after / slow : before} marks={k.marks.map((m, i) => ({ at: m.to, label: `Line ${i + 1}${Math.abs(m.to - m.at) > 24 ? ', moved' : ''}`, on: i === at, moved: Math.abs(m.to - m.at) > 24 }))}
          onTap={() => setAt(-1)} onHold={(x) => change({ marks: addMark(k.marks, x, piece.length) })} onMark={(i) => setAt(i === at ? -1 : i)} onPull={(i, x, done) => { if (!pulls.current) pulls.current = k.marks; const near = lines.reduce((b, l) => (Math.abs(l.at - x) < Math.abs(b - x) ? l.at : b), Infinity), to = Math.abs(near - x) < Math.min(step * 0.18, 1400) ? near : x; change({ marks: pullMark(k.marks, i, to, piece.length) }); setAt(i); if (done) pulls.current = null; }} /></View>
        <View style={[side, { flexDirection: 'row', gap: 6, alignItems: 'center', marginTop: -10, flexWrap: 'wrap' }]}>
          {at >= 0 && k.marks[at] ? <><Small icon="undo" name="Put it back" disabled={Math.abs(k.marks[at].to - k.marks[at].at) < 1} onPress={() => change({ marks: pullMark(k.marks, at, k.marks[at].at, piece.length) })} /><Small icon="trash" name="Take the line out" onPress={() => { change({ marks: dropMark(k.marks, at) }); setAt(-1); }} /></> : <><Txt style={[u.grow, { color: C.soft, fontSize: 13 }]}>{!ready ? 'Listening for words and hits' : moved(k.marks) ? `${moved(k.marks)} of ${k.marks.length} moved` : `${k.marks.length} words or hits`}</Txt><Small icon="undo" name="As it was" disabled={!moved(k.marks)} onPress={() => change({ marks: marksOf(hits ?? [], piece.length, k.many), pull: { ...k.pull, strength: 0 } })} /><Small icon="phones" name={before >= 0 ? 'Stop' : 'The first sound'} on={before >= 0} onPress={() => void hearUnwarped(piece)} /></>}
        </View>
        <View style={[side, { gap: 8 }]}><Head name="What kind of sound" /><Chips name="Kind" items={KIND_NAMES.map((x) => ({ id: x.id, name: x.name, star: x.id === best }))} value={k.kind} onPick={(kind) => change({ kind })} /><Txt style={{ fontSize: 12.5, color: C.soft }}>{KIND_NAMES.find((x) => x.id === k.kind)?.note}</Txt></View>
        <View style={[side, q.card]}><Head name="Pull to the grid" />
          <Chips name="Grid" items={GRIDS.map((x, id) => ({ id, name: x.name }))} value={k.pull.grid} onPick={(g) => setPull({ grid: g })} />
          <Row name="Strength" note="How far every line goes to its place" color={color} value={k.pull.strength} rest={0} show={(x) => `${Math.round(x * 100)}%`} onDone={(strength) => setPull({ strength })} />
          <Row name="Swing" note="Every second step comes later" color={color} value={k.pull.swing} rest={0} show={(x) => `${Math.round(x * 100)}%`} onDone={(swing) => setPull({ swing })} />
          <Row name="Lines" note="How many words and hits get a line" color={color} value={k.many} rest={0.8} show={() => String(k.marks.length)} text={() => String(k.marks.length)} read={(n) => n / Math.max(1, hits?.length ?? 1)} onDone={(many) => { const marks = marksOf(hits ?? [], piece.length, many); change({ many, marks: k.pull.strength ? pulled(k.pull, marks) : marks }); setAt(-1); }} />
        </View>
        <View style={[side, q.card]}><Head name="Tempo"><Small name="Follow the song" on={!!k.own} onPress={() => change({ own: k.own ? undefined : ownTempo })} /></Head>
          {k.own ? <View style={{ flexDirection: 'row', alignItems: 'center' }}><Txt style={[u.grow, { fontSize: 13.5, fontWeight: '600' }]}>Its own tempo</Txt><Num name="Its own tempo" show={`${k.own} BPM`} text={String(k.own)} onSet={(n) => change({ own: Math.max(40, Math.min(240, Math.round(n * 10) / 10)) })} /><Small name="Find it" onPress={() => void st.run('Finding the tempo', async () => { const r = await engine.tempo(uriOf(piece.asset)); if (r.bpm > 0) change({ own: Math.round(r.bpm * 10) / 10 }); else st.say('It has no steady beat'); })} /></View> : null}
          <Txt style={{ fontSize: 12.5, color: C.soft, lineHeight: 18 }}>{k.own ? (Math.abs(slow - 1) < 0.001 ? `The song is in ${bpm} BPM too. Change the tempo of the song and this clip goes along` : `From ${k.own} to ${bpm} BPM. ${(total / 48000).toFixed(1)} s instead of ${(piece.length / 48000).toFixed(1)} s`) : 'The clip gets the tempo of the song, and keeps it when you change that'}</Txt>
        </View>
      </Footed>
      <Menu pop color={color} onClose={() => setAside(false)} items={aside ? [{ label: 'Hear it with the song', icon: 'play', disabled: !piece.made, onPress: () => { st.hushSound(); st.seek(f.region.start); void st.play(); } }, { label: 'Another clip of this track', icon: 'right', disabled: regions(p, f.track).length < 2, onPress: () => { const all = regions(p, f.track), i = all.findIndex((r) => r.id === f.region.id); st.set({ regionId: all[(i + 1) % all.length].id }); } }, { label: 'Take the warp off', note: 'Back to the first sound', icon: 'undo', line: true, disabled: !piece.made, onPress: () => { keep(null); dropWarp(f.region.id); } }] : null} />
    </View>
  );
}
