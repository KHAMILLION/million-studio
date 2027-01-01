// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { alignedTo, leadOf, SHARES, voices, type Shares } from '../align';
import { regions } from '../edit';
import { engine } from '../engine';
import { ALIGNS } from '../ready';
import { studio, useStudio } from '../studio';
import { placeName } from '../trail';
import { HelpMark } from '../ui/HelpMark';
import { Ready } from '../ui/Ready';
import { Icon } from '../ui/icons';
import { Num } from '../ui/Num';
import { KeptScroll, useKept } from '../ui/keep';
import { Bare, Button, Dots, Menu, Slider, Tap, Txt, u } from '../ui/parts';
import { Playhead } from '../ui/song';
import { C, colorOfTrack } from '../ui/theme';
import { RATE } from '../ui/time';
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
  // The voices are looked at, so the line goes to them when it stands somewhere else.
  useEffect(() => { const spots = lead ? regions(p, lead) : [], at = st.clock.position; if (spots.length && st.view.mode === 'stopped' && !spots.some((r) => at >= r.start && at < r.end)) st.seek(spots[0].start + Math.min(spots[0].end - spots[0].start, 2 * RATE) / 2); }, []);
  const others = all.filter((t) => t.id !== lead?.id), on = others.filter((t) => !off.includes(t.id)), busy = share >= 0;
  const slider = (name: string, key: keyof Shares) => <View style={s.line}><Txt style={{ width: 78, fontWeight: '600' }}>{name}</Txt><View style={u.grow}><Slider calm disabled={busy} label={name} color={C.brand} value={shares[key]} rest={SHARES[key]} onChange={(n) => setLive({ [key]: n })} onDone={(n) => { setLive({}); setShares({ ...shares, [key]: Math.round(n * 100) / 100 }); }} /></View><Num plain disabled={busy} name={name} show={`${Math.round((live[key] ?? shares[key]) * 100)}%`} text={String(Math.round(shares[key] * 100))} note="In percent, from 0 to 100" onSet={(n) => setShares({ ...shares, [key]: Math.max(0, Math.min(1, n / 100)) })} style={s.number} /></View>;
  if (!lead || !others.length) return <View style={u.grow}><Head /><View style={s.empty}><Icon name="align" size={34} color={C.faint} /><Txt style={{ color: C.soft, textAlign: 'center', lineHeight: 22 }}>{lead ? 'Sing a double on another track' : 'There is no voice in this song yet'}</Txt><Button label="Record" icon="mic" onPress={() => st.set({ tab: 'tracks', panel: 'voice' })} /></View></View>;
  return (
    <View style={u.grow}>
      <Head><Ready kind="align" title="Vocal Align" items={ALIGNS} groups={['Doubles', 'Harmonies', 'Rap']} now={ALIGNS.find((x) => JSON.stringify(x.shares) === JSON.stringify(shares))?.id} disabled={busy} begin={() => { before.current = shares; }} run={(x) => setShares(x.shares)} drop={() => { if (before.current) setShares(before.current); }}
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
            <TrackLane track={t} height={first ? 72 : 60} dim={!lit} paged />
          </View>; })}
          <Playhead needed={false} top={false} />
        </View>
        {!busy && <LaneTools />}
        <View style={s.card}>{slider('Timing', 'timing')}{slider('Pitch', 'pitch')}{slider('Loudness', 'loudness')}</View>
      </KeptScroll>
      <View style={{ paddingHorizontal: 14, paddingVertical: 8 }}>
        {busy ? <View style={s.work} accessible accessibilityLabel={`Aligning, ${Math.round(share * 100)}%`}><View style={[s.done, { width: `${Math.max(2, share * 100)}%` }]} /><Txt style={[u.grow, { fontWeight: '700' }]}>{`Listening to the words, ${Math.round(share * 100)}%`}</Txt><Bare icon="x" label="Stop aligning" onPress={st.alignCancel} /></View>
          : <Button kind="main" disabled={!on.length || v.mode === 'recording'} label={on.length === 1 ? `Align ${on[0].name}` : `Align ${on.length} tracks`} onPress={() => { engine.feel('press'); void st.align(lead.id, on.map((t) => t.id), shares); }} />}
      </View>
      <Menu pop onClose={() => setMenu('')} items={menu ? [
        ...(menu !== lead.id ? [{ label: 'Make this the lead', icon: 'star' as const, onPress: () => setLead(menu) }] : []),
        { label: 'Play alone', icon: 'phones', on: !!p.tracks.find((t) => t.id === menu)?.solo, onPress: () => st.mix(menu, { solo: !p.tracks.find((t) => t.id === menu)?.solo }) },
        ...(alignedTo(p, p.tracks.find((t) => t.id === menu)!) ? [{ label: 'Back to how it was sung', icon: 'undo' as const, line: true, onPress: () => st.unalign(menu) }] : []),
      ] : null} />
    </View>
  );
}
const Head = ({ children }: { children?: ReactNode }) => <View style={s.top}><Bare icon="back" label="Back" onPress={studio().back} /><Txt style={[u.grow, { fontSize: 19, fontWeight: '700' }]}>Vocal Align</Txt><HelpMark id="align" />{children}</View>;

const s = StyleSheet.create({
  top: { height: 48, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center' }, head: { height: 40, paddingLeft: 14, paddingRight: 6, flexDirection: 'row', alignItems: 'center' }, name: { flex: 1, height: 40, flexDirection: 'row', alignItems: 'center', gap: 10 }, box: { width: 24, height: 24, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  card: { borderRadius: 20, backgroundColor: C.card, padding: 16, gap: 14, marginHorizontal: 14, marginTop: 8 }, line: { flexDirection: 'row', alignItems: 'center', gap: 10 }, number: { width: 44, textAlign: 'right', color: C.soft, fontVariant: ['tabular-nums'] },
  work: { height: 50, borderRadius: 25, overflow: 'hidden', backgroundColor: C.glass, flexDirection: 'row', alignItems: 'center', paddingLeft: 20, paddingRight: 6 }, done: { position: 'absolute', left: 0, top: 0, bottom: 0, backgroundColor: '#24400F' }, empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, paddingBottom: 60, paddingHorizontal: 40 },
});
