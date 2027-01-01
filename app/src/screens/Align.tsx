// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { addLeave, addPin, alignedTo, dropMark, leadOf, marksOn, SHARES, spotAt, voices, whereIs, type Shares } from '../align';
import { findRegion, regions } from '../edit';
import { engine } from '../engine';
import type { Spot } from '../format';
import { ALIGNS } from '../ready';
import { studio, useStudio } from '../studio';
import { placeName } from '../trail';
import { HelpMark } from '../ui/HelpMark';
import { Ready } from '../ui/Ready';
import { Icon } from '../ui/icons';
import { Num } from '../ui/Num';
import { KeptScroll, useKept } from '../ui/keep';
import { Bare, Button, Dots, Menu, MenuButton, Slider, Tap, Txt, u } from '../ui/parts';
import * as sc from '../ui/scene';
import { Playhead } from '../ui/song';
import { C, colorOfTrack } from '../ui/theme';
import { clockText, RATE } from '../ui/time';
import { useScreen } from '../ui/screen';
import { LaneTools, TrackLane } from './Timeline';

// Vocal Align: doubles, harmonies and ad-libs follow the words of the lead.

/** How far the work is, while it runs. */
function useShare(): number {
  const [share, setShare] = useState(-1);
  useEffect(() => { const t = setInterval(() => setShare(studio().alignShare()), 120); return () => clearInterval(t); }, []);
  return share;
}
export function AlignPage() {
  const v = useStudio(), st = studio(), p = v.project, all = voices(p), [leadId, setLead] = useKept('align/lead', leadOf(p)?.id ?? ''), lead = all.find((t) => t.id === leadId) ?? leadOf(p), [off, setOff] = useKept<string[]>('align/off', []), share = useShare(), [menu, setMenu] = useState(''), before = useRef<Shares | null>(null);
  const known = all.map((t) => (t.id === lead?.id ? undefined : alignedTo(p, t))).find(Boolean), [shares, setShares] = useKept<Shares>('align/shares', known ? { timing: known.timing, pitch: known.pitch, loudness: known.loudness } : SHARES), [live, setLive] = useState<Partial<Shares>>({});
  // ---- Set by hand: a place is where the line of the song stands ----
  const [hand, setHand] = useState<{ id: string; kind: 'pin' | 'leave'; first?: Spot; at?: number } | null>(null), [mark, setMark] = useState<{ id: string; kind: 'pins' | 'leave'; i: number; name: string } | null>(null), words = useRef(new Map<string, number[]>());
  // Words begin where the voice gets loud. A place near one goes onto it.
  const near = async (id: string, f: number): Promise<number> => { let list = words.current.get(id); if (!list) { list = (await st.voice(id)).lines.flatMap((l) => l.words.map((w) => w.from)); words.current.set(id, list); } const best = list.reduce((a, b) => (Math.abs(b - f) < Math.abs(a - f) ? b : a), -1e12); return Math.abs(best - f) < 0.12 * RATE ? Math.max(0, Math.round(best)) : Math.round(f); };
  const begin = (id: string, kind: 'pin' | 'leave') => { engine.feel('press'); words.current.clear(); const t = p.tracks.find((x) => x.id === id); if (t && alignedTo(p, t) && !v.asSung) st.hearSung(true); setHand({ id, kind }); };
  const here = async () => {
    if (!hand || !lead) return;
    const q = st.view.project, t = q.tracks.find((x) => x.id === hand.id), on = hand.kind === 'pin' && !hand.first ? q.tracks.find((x) => x.id === lead.id) : t;
    if (!t || !on) { setHand(null); return; }
    const f = await near(on.id, st.clock.position), spot = spotAt(q, on, f) ?? spotAt(q, on, Math.round(st.clock.position));
    if (!spot) { st.say(`Nothing is sung there on ${on.name}`); return; }
    engine.feel('press');
    if (!hand.first) { st.seek(f); setHand({ ...hand, first: spot, at: f }); return; }
    if (hand.kind === 'pin') { if (Math.abs(f - hand.at!) > 2.4 * RATE) { st.say('These two are too far apart. Move the clip closer first'); return; } st.edit(addPin(q, t.id, hand.first, spot), 'Pinned a word', { sound: false }); st.say('Pinned. Now tap Align', null, true); }
    else { if (spot.asset !== hand.first.asset || Math.abs(spot.at - hand.first.at) < 2400) { st.say('Begin and end have to lie in the same clip'); return; } st.edit(addLeave(q, t.id, spot.asset, Math.min(spot.at, hand.first.at), Math.max(spot.at, hand.first.at)), 'Left a place alone', { sound: false }); st.say('This place stays as it was sung', null, true); }
    setHand(null);
  };
  useEffect(() => () => studio().hearSung(false), []);
  const leadSpots = all.filter((t) => t.id !== lead?.id).flatMap((t) => (t.align?.pins ?? []).flatMap((x) => { const f = lead ? whereIs(p, lead, x.guide) : null; return f === null ? [] : [{ f, color: colorOfTrack(t) }]; }));
  const sel = findRegion(p, v.regionId), mine = sel && sel.track.id !== lead?.id && all.some((t) => t.id === sel.track.id) ? sel : null, [only, setOnly] = useState(true), one = mine && only ? mine : null;
  // The voices are looked at, so the line goes to them when it stands somewhere else.
  useEffect(() => { const spots = lead ? regions(p, lead) : [], at = st.clock.position; if (spots.length && st.view.mode === 'stopped' && !spots.some((r) => at >= r.start && at < r.end)) st.seek(spots[0].start + Math.min(spots[0].end - spots[0].start, 2 * RATE) / 2); }, []);
  const { wide: flat } = useScreen();
  const others = all.filter((t) => t.id !== lead?.id), on = others.filter((t) => !off.includes(t.id)), busy = share >= 0;
  const slider = (name: string, key: keyof Shares) => <View style={s.line}><Txt style={{ width: 78, fontWeight: '600' }}>{name}</Txt><View style={u.grow}><Slider calm disabled={busy} label={name} color={C.brand} value={shares[key]} rest={SHARES[key]} onChange={(n) => setLive({ [key]: n })} onDone={(n) => { setLive({}); setShares({ ...shares, [key]: Math.round(n * 100) / 100 }); }} /></View><Num plain disabled={busy} name={name} show={`${Math.round((live[key] ?? shares[key]) * 100)}%`} text={String(Math.round(shares[key] * 100))} note="In percent, from 0 to 100" onSet={(n) => setShares({ ...shares, [key]: Math.max(0, Math.min(1, n / 100)) })} style={s.number} /></View>;
  if (!lead || !others.length) return <View style={u.grow}><Head /><View style={s.empty}><Icon name="align" size={34} color={C.faint} /><Txt style={{ color: C.soft, textAlign: 'center', lineHeight: 22 }}>{lead ? 'Sing a double on another track' : 'There is no voice in this song yet'}</Txt><Button label="Record" icon="mic" onPress={() => st.set({ tab: 'tracks', panel: 'voice' })} /></View></View>;
  const go = <Button kind="main" style={flat && { minHeight: 36, height: 36, borderRadius: 18, paddingHorizontal: 16, marginRight: 8 }} disabled={(!on.length && !one) || v.mode === 'recording'} label={one ? 'Align this clip' : on.length === 1 ? `Align ${on[0].name}` : `Align ${on.length} tracks`} onPress={() => { engine.feel('press'); void st.align(lead.id, one ? [one.track.id] : on.map((t) => t.id), shares, one?.region.id); }} />;
  return (
    <View style={u.grow}>
      <Head extra={flat && !busy && !hand ? go : null}><Ready kind="align" title="Vocal Align" items={ALIGNS} groups={['Doubles', 'Harmonies', 'Rap']} now={ALIGNS.find((x) => JSON.stringify(x.shares) === JSON.stringify(shares))?.id} disabled={busy} begin={() => { before.current = shares; }} run={(x) => setShares(x.shares)} drop={() => { if (before.current) setShares(before.current); }}
          own={(o) => ({ id: o.id, name: o.name, note: '', group: 'Mine', own: true, shares: o.data as Shares })} mine={() => shares} /></Head>
      <KeptScroll id={placeName(v)} style={u.grow} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 16 }}>
        <View>
          {[lead, ...others].map((t) => { const first = t === lead, lit = first || on.includes(t), a = first ? undefined : alignedTo(p, t), color = colorOfTrack(t); return <View key={t.id} style={{ marginBottom: 8 }}>
            <View style={s.head}>
              <Tap label={first ? `${t.name}, the lead` : `${lit ? 'Leave out' : 'Take along'} ${t.name}`} on={lit} disabled={busy} onPress={() => { if (first) return; engine.feel(); setOff(lit ? [...off, t.id] : off.filter((x) => x !== t.id)); }} style={s.name}>
                <View style={[s.box, { backgroundColor: lit ? color : C.chip }]}>{first ? <Icon name="star" size={13} color={C.ink} /> : lit ? <Icon name="check" size={14} color={C.ink} /> : null}</View><Txt lines={1} style={{ fontSize: 15, fontWeight: '700', flexShrink: 1, color: lit ? C.white : C.soft }}>{t.name}</Txt><Txt lines={1} style={{ fontSize: 12, fontWeight: '600', color: a ? color : C.soft }}>{first ? 'Lead' : a ? 'Aligned' : ''}</Txt>
              </Tap>
              <Dots label={`Options for ${t.name}`} size={17} color={C.soft} onPress={() => setMenu(t.id)} />
            </View>
            <TrackLane track={t} height={first ? 72 : 60} dim={!lit} paged marks={first ? leadSpots.map((x) => sc.dot(x.f, 62, 5, x.color, C.black, 1.5)) : marksOn(p, t, lead).flatMap((x) => (x.kind === 'pins' ? [sc.dot(x.from, 10, 5, color, C.black, 1.5)] : [sc.piece({ from: x.from, to: x.to, y: 2, h: 56, round: 6, color: '#000000A0' })]))} />
            {!first && !!marksOn(p, t, lead).length && <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 6, paddingHorizontal: 14, paddingTop: 6 }}>{marksOn(p, t, lead).map((x) => { const name = x.kind === 'pins' ? `Pinned at ${clockText(x.from)}` : `Left alone at ${clockText(x.from)}`; return <MenuButton key={`${x.kind}${x.i}`} label={name} onPress={() => { st.seek(x.from); setMark({ id: t.id, kind: x.kind, i: x.i, name }); }} style={s.mark}><Icon name={x.kind === 'pins' ? 'spot' : 'safe'} size={13} color={color} /><Txt style={{ fontSize: 12, fontWeight: '600' }}>{clockText(x.from)}</Txt></MenuButton>; })}</ScrollView>}
          </View>; })}
          <Playhead needed={false} top={false} />
        </View>
        {!busy && !hand && <LaneTools />}
        {!busy && (mine || others.some((t) => alignedTo(p, t)) || v.asSung) && <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 14, paddingTop: 4 }}>
          {mine && <Pair a="This clip" b="All of it" on={only} set={setOnly} />}{(v.asSung || others.some((t) => alignedTo(p, t))) && <Pair a="As sung" b="Aligned" on={v.asSung} set={(x) => st.hearSung(x)} />}</View>}
        <View style={s.card}>{slider('Timing', 'timing')}{slider('Pitch', 'pitch')}{slider('Loudness', 'loudness')}</View>
      </KeptScroll>
      <View style={flat && !hand && !busy ? null : { paddingHorizontal: 14, paddingVertical: 8 }}>
        {hand ? <View style={[s.work, { paddingRight: 8, gap: 8 }]}><Txt lines={2} style={[u.grow, { fontSize: 13.5, fontWeight: '600' }]}>{hand.kind === 'pin' ? (hand.first ? `Now the line on the same word of ${all.find((t) => t.id === hand.id)?.name}` : `Put the line on the word of ${lead.name}`) : hand.first ? 'Now the line where it ends' : 'Put the line where it begins'}</Txt><Tap label="Here" onPress={() => void here()} style={s.here}><Txt style={{ fontWeight: '800', color: C.ink }}>Here</Txt></Tap><Bare icon="x" label="Not now" onPress={() => { engine.feel(); setHand(null); }} /></View>
          : busy ? <View style={s.work} accessible accessibilityLabel={`Aligning, ${Math.round(share * 100)}%`}><View style={[s.done, { width: `${Math.max(2, share * 100)}%` }]} /><Txt style={[u.grow, { fontWeight: '700' }]}>{`Listening to the words, ${Math.round(share * 100)}%`}</Txt><Bare icon="x" label="Stop aligning" onPress={st.alignCancel} /></View>
          : flat ? null : go}
      </View>
      <Menu pop onClose={() => setMenu('')} items={menu ? [
        ...(menu !== lead.id ? [{ label: 'Make this the lead', icon: 'star' as const, onPress: () => setLead(menu) }] : []),
        ...(menu !== lead.id ? [{ label: 'Pin a word', note: 'When it landed on the wrong one', icon: 'spot' as const, onPress: () => begin(menu, 'pin') }, { label: 'Leave a place alone', note: 'It stays as it was sung', icon: 'safe' as const, onPress: () => begin(menu, 'leave') }] : []),
        { label: 'Play alone', icon: 'phones', on: !!p.tracks.find((t) => t.id === menu)?.solo, onPress: () => st.mix(menu, { solo: !p.tracks.find((t) => t.id === menu)?.solo }) },
        ...(alignedTo(p, p.tracks.find((t) => t.id === menu)!) ? [{ label: 'Back to how it was sung', icon: 'undo' as const, line: true, onPress: () => st.unalign(menu) }] : []),
      ] : null} />
      <Menu pop title={mark?.name} onClose={() => setMark(null)} items={mark ? [{ label: 'Listen from here', icon: 'play', onPress: () => void st.play() }, { label: mark.kind === 'pins' ? 'Take the pin out' : 'Align this place too', icon: 'trash', line: true, onPress: () => { st.edit(dropMark(p, mark.id, mark.kind, mark.i), 'Removed a mark', { sound: false }); } }] : null} />
    </View>
  );
}
/** Two ways, one of them on. */
const Pair = ({ a, b, on, set }: { a: string; b: string; on: boolean; set: (a: boolean) => void }) => <View style={s.pair}>{([[a, true], [b, false]] as const).map(([name, x]) => <Tap key={name} label={name} on={on === x} onPress={() => { if (on !== x) { engine.feel(); set(x); } }} style={[s.half, on === x && { backgroundColor: C.white }]}><Txt lines={1} style={{ fontSize: 13, fontWeight: '600', color: on === x ? C.black : C.white }}>{name}</Txt></Tap>)}</View>;
const Head = ({ children, extra }: { children?: ReactNode; extra?: ReactNode }) => <View style={s.top}><Bare icon="back" label="Back" onPress={studio().back} /><Txt style={[u.grow, { fontSize: 19, fontWeight: '700' }]}>Vocal Align</Txt>{extra}<HelpMark id="align" />{children}</View>;

const s = StyleSheet.create({
  mark: { height: 28, borderRadius: 14, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: C.chip }, here: { height: 36, borderRadius: 18, paddingHorizontal: 18, justifyContent: 'center', backgroundColor: C.brand }, pair: { flex: 1, height: 36, borderRadius: 18, flexDirection: 'row', backgroundColor: C.chip, padding: 3 }, half: { flex: 1, borderRadius: 15, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  top: { height: 48, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center' }, head: { height: 40, paddingLeft: 14, paddingRight: 6, flexDirection: 'row', alignItems: 'center' }, name: { flex: 1, height: 40, flexDirection: 'row', alignItems: 'center', gap: 10 }, box: { width: 24, height: 24, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  card: { borderRadius: 20, backgroundColor: C.card, padding: 16, gap: 14, marginHorizontal: 14, marginTop: 8 }, line: { flexDirection: 'row', alignItems: 'center', gap: 10 }, number: { width: 44, textAlign: 'right', color: C.soft, fontVariant: ['tabular-nums'] },
  work: { height: 50, borderRadius: 25, overflow: 'hidden', backgroundColor: C.glass, flexDirection: 'row', alignItems: 'center', paddingLeft: 20, paddingRight: 6 }, done: { position: 'absolute', left: 0, top: 0, bottom: 0, backgroundColor: '#24400F' }, empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, paddingBottom: 60, paddingHorizontal: 40 },
});
