// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { songLength } from '../edit';
import { engine } from '../engine';
import { colorOf, COLORS, FIRST_AMOUNT, loudWord } from '../master';
import { useNav } from '../nav';
import { studio, useStudio } from '../studio';
import { NOTES } from '../tune';
import { Icon, type IconName } from '../ui/icons';
import { BigKnob } from '../ui/Knob';
import { Bare, Tap, Toggle, Txt, u } from '../ui/parts';
import { C } from '../ui/theme';

// Tools for the whole song. What belongs to one voice or one clip stays beside it.

export function Tools() {
  const v = useStudio(), st = studio(), nav = useNav(), f = v.project.master.finish;
  if (v.page === 'master') return <Mastering />;
  if (v.page === 'tuner') return <Tuner />;
  const tool = (icon: IconName, title: string, note: string, go: () => void, on = false) => (
    <Tap key={title} label={title} onPress={() => { engine.feel(); go(); }} style={s.tool}>
      <View style={[s.icon, on && { backgroundColor: C.brand }]}><Icon name={icon} size={23} color={on ? C.ink : C.white} /></View>
      <View style={u.grow}><Txt style={{ fontSize: 16, fontWeight: '600' }}>{title}</Txt><Txt style={u.note}>{note}</Txt></View><Icon name="right" size={18} color={C.soft} />
    </Tap>
  );
  return (
    <ScrollView contentContainerStyle={{ padding: 14, gap: 10, paddingBottom: 24 }}>
      {tool('wand', 'Mastering', f?.on ? `${colorOf(f).name}, ${loudWord(f.amount).toLowerCase()}` : 'Makes the finished song loud and even', () => st.set({ page: 'master' }), !!f?.on)}
      {tool('down', 'Move from BandLab', 'Pick all tracks of a song at once', () => void st.importStems())}
      {tool('split', 'Stems', 'Every track as its own file', () => { void st.stop().then(() => nav.go({ name: 'export', parts: ['stems'] })); })}
      {tool('tune', 'Tuner', 'See the note you sing or play', () => st.set({ page: 'tuner' }))}
    </ScrollView>
  );
}
function PageTop({ title, right }: { title: string; right?: React.ReactNode }) {
  return <View style={s.top}><Bare icon="back" label="Back to tools" onPress={() => studio().set({ page: '' })} /><Txt style={[u.grow, { fontSize: 18, fontWeight: '700' }]}>{title}</Txt>{right}</View>;
}

// ---- Mastering ----

const curve = (points: number[]) => points.map((y, i) => `${i ? 'L' : 'M'}${2 + (i * 32) / (points.length - 1)} ${y}`).join('');
const PICTURES: Record<string, string> = { clean: curve([18, 18, 18, 18, 18]), warm: curve([9, 10, 16, 20, 25]), bright: curve([24, 21, 17, 11, 8]), punch: curve([8, 13, 25, 16, 10]) };

export function Mastering() {
  const v = useStudio(), st = studio(), f = v.project.master.finish, on = !!f?.on, color = colorOf(f), empty = !songLength(v.project), [tall, setTall] = useState(0);
  // A mix that was changed since is listened to again.
  useEffect(() => { if (f?.on) void st.matchMaster(); }, []);
  return (
    <View style={u.grow}>
      <PageTop title="Mastering" right={<Toggle label="Mastering" value={on} onChange={(x) => { if (empty) st.say('Record or import something first'); else st.mastering({ on: x }); }} />} />
      <ScrollView onLayout={(e) => setTall(Math.round(e.nativeEvent.layout.height))} contentContainerStyle={{ flexGrow: 1, justifyContent: 'space-evenly', gap: 18, paddingVertical: 12 }}>
        {tall > 0 && <BigKnob label="Loudness" word={loudWord} rest={FIRST_AMOUNT} size={Math.max(140, Math.min(230, tall - 220))} value={f?.amount ?? FIRST_AMOUNT} on={on} onChange={(amount) => { if (on) st.mastering({ amount }, true); }} onDone={(amount) => { if (!empty) st.mastering({ on: true, amount }); }} />}
        <View style={{ flexDirection: 'row', justifyContent: 'space-evenly', paddingHorizontal: 8 }}>
          {COLORS.map((x) => { const active = on && x.id === color.id; return <Tap key={x.id} label={x.name} on={active} disabled={empty} onPress={() => { engine.feel(); st.mastering({ on: true, color: x.id }); }} style={{ width: 78, alignItems: 'center' }}><View style={[s.disc, active && { backgroundColor: C.brand }]}><Svg width={36} height={36}><Path d={PICTURES[x.id]} stroke={active ? C.ink : C.white} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" fill="none" /></Svg></View><Txt style={[s.name, active && { color: C.white }]}>{x.name}</Txt></Tap>; })}
        </View>
        <Txt style={s.about}>{empty ? 'Record or import something first' : on ? color.about : 'Off. You hear your mix as it is'}</Txt>
      </ScrollView>
    </View>
  );
}

// ---- Tuner ----

const HOLD = 900; // ms a note stays after it was sung
export function Tuner() {
  const [now, setNow] = useState({ note: '', octave: 0, cents: 0, fresh: false }), cents = useRef({ seen: [] as number[], at: 0 }), key = useStudio().project.key?.cents ?? 0;
  useEffect(() => {
    void studio().tuner(true);
    const t = setInterval(() => {
      const { hz } = studio().hear(), c = cents.current, time = Date.now();
      if (!hz) { if (c.seen.length && time - c.at > HOLD) { c.seen = []; setNow((x) => ({ ...x, note: '', fresh: false })); } else if (time - c.at > 160) setNow((x) => (x.fresh ? { ...x, fresh: false } : x)); return; }
      const midi = 69 + 12 * Math.log2(hz / 440) - key / 100;
      // The middle of the last few looks, so the needle is calm. Another note starts anew.
      if (c.seen.length && Math.abs(midi - c.seen[c.seen.length - 1]) > 0.7) c.seen = [];
      c.seen = [...c.seen.slice(-4), midi]; c.at = time;
      const m = [...c.seen].sort((a, b) => a - b)[c.seen.length >> 1], n = Math.round(m);
      setNow({ note: NOTES[((n % 12) + 12) % 12], octave: Math.floor(n / 12) - 1, cents: Math.round((m - n) * 100), fresh: true });
    }, 60);
    return () => { clearInterval(t); void studio().tuner(false); };
  }, []);
  const good = !!now.note && Math.abs(now.cents) <= 8, color = !now.note ? C.faint : good ? C.brand : C.white;
  return (
    <View style={u.grow}>
      <PageTop title="Tuner" />
      <View style={{ flex: 1, justifyContent: 'center', gap: 30, paddingHorizontal: 26, paddingBottom: 30 }}>
        <View accessible accessibilityLabel={now.note ? `${now.note}${now.octave}, ${now.cents} cents` : 'No note'} style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'flex-end', height: 130, opacity: now.fresh || !now.note ? 1 : 0.55 }}>
          <Txt style={{ fontSize: 108, lineHeight: 124, fontWeight: '800', color }}>{now.note || '-'}</Txt>{now.note ? <Txt style={{ fontSize: 28, fontWeight: '700', color: C.soft, marginBottom: 20, marginLeft: 6 }}>{now.octave}</Txt> : null}
        </View>
        <View style={{ height: 46, justifyContent: 'center' }}>
          <View style={s.scale}>{Array.from({ length: 21 }, (_, i) => <View key={i} style={{ width: 2, borderRadius: 1, height: i === 10 ? 34 : i % 5 ? 10 : 18, backgroundColor: i === 10 ? C.white : 'rgba(255,255,255,0.3)' }} />)}</View>
          {!!now.note && <View style={[s.needle, { left: `${50 + now.cents}%`, backgroundColor: color }]} />}
        </View>
        <Txt style={{ textAlign: 'center', fontSize: 16, color: C.soft }}>{!now.note ? 'Sing or play one note' : good ? 'In tune' : now.cents < 0 ? `${-now.cents} too low` : `${now.cents} too high`}</Txt>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  tool: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 76, paddingHorizontal: 14, borderRadius: 22, backgroundColor: C.card }, icon: { width: 48, height: 48, borderRadius: 24, backgroundColor: '#222522', alignItems: 'center', justifyContent: 'center' },
  top: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 54, paddingLeft: 4, paddingRight: 16 }, disc: { width: 60, height: 60, borderRadius: 30, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center' }, name: { fontSize: 13, fontWeight: '600', color: C.soft, marginTop: 7 }, about: { textAlign: 'center', color: C.soft, fontSize: 14 },
  scale: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }, needle: { position: 'absolute', width: 8, height: 46, borderRadius: 4, marginLeft: -4 },
});
