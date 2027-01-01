// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { songLength } from '../edit';
import { engine } from '../engine';
import { colorOf, COLORS, FIRST_AMOUNT, loudWord, setFinish } from '../master';
import { MASTERS } from '../ready';
import { studio, useStudio } from '../studio';
import { NOTES } from '../tune';
import { Icon } from '../ui/icons';
import { BigKnob } from '../ui/Knob';
import { Tap, Toggle, Txt, u } from '../ui/parts';
import { HelpMark } from '../ui/HelpMark';
import { Ready } from '../ui/Ready';
import { C, colorOfTrack } from '../ui/theme';
import { PanelTop } from './Panels';
import { useScreen } from '../ui/screen';

// Two panels: mastering with one knob, opened from the mixer, and the tuner, opened from the voice panel.

// ---- Mastering ----

const curve = (points: number[]) => points.map((y, i) => `${i ? 'L' : 'M'}${2 + (i * 32) / (points.length - 1)} ${y}`).join('');
const PICTURES: Record<string, string> = { clean: curve([18, 18, 18, 18, 18]), warm: curve([9, 10, 16, 20, 25]), bright: curve([24, 21, 17, 11, 8]), punch: curve([8, 13, 25, 16, 10]) };

export function MasteringPanel() {
  const v = useStudio(), st = studio(), f = v.project.master.finish, on = !!f?.on, color = colorOf(f), empty = !songLength(v.project), [tall, setTall] = useState(0), { wide } = useScreen();
  // A mix that was changed since is listened to again.
  useEffect(() => { if (f?.on) void st.matchMaster(); }, []);
  return (
    <View style={u.grow}>
      <PanelTop icon="wand" title="Mastering" right={<><HelpMark id="master" /><Toggle label="Mastering" value={on} onChange={(x) => { if (empty) st.say('Record or import something first'); else st.mastering({ on: x }); }} /></>} />
      <ScrollView onLayout={(e) => setTall(Math.round(e.nativeEvent.layout.height))} contentContainerStyle={wide ? { flexGrow: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-evenly' } : { flexGrow: 1, justifyContent: 'space-evenly', gap: 18, paddingVertical: 12 }}>
        {tall > 0 && <BigKnob label="Loudness" word={loudWord} rest={FIRST_AMOUNT} size={wide ? Math.max(110, Math.min(200, tall - 70)) : Math.max(140, Math.min(230, tall - 268))} value={f?.amount ?? FIRST_AMOUNT} on={on} onChange={(amount) => { if (on) st.mastering({ amount }, true); }} onDone={(amount) => { if (!empty) st.mastering({ on: true, amount }); }} />}
        <View style={wide ? { gap: 22, flex: 1, maxWidth: 420 } : { flexGrow: 1, justifyContent: 'space-evenly', gap: 18 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-evenly', paddingHorizontal: 8 }}>
          {COLORS.map((x) => { const active = on && !f?.suite && x.id === color.id; return <Tap key={x.id} label={x.name} on={active} disabled={empty} onPress={() => { engine.feel(); st.mastering(active ? { on: false } : { on: true, color: x.id, suite: undefined }); }} style={{ width: 78, alignItems: 'center' }}><View style={[s.disc, active && { backgroundColor: C.brand }]}><Svg width={36} height={36}><Path d={PICTURES[x.id]} stroke={active ? C.ink : C.white} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" fill="none" /></Svg></View><Txt style={[s.name, active && { color: C.white }]}>{x.name}</Txt></Tap>; })}
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 8 }}><Tap label="Open every step" disabled={empty} onPress={() => { engine.feel(); st.set({ tab: 'advanced', page: 'suite', panel: '' }); }} style={[s.every, !!f?.suite && on && { backgroundColor: C.brand }]}><Icon name="fx" size={16} color={f?.suite && on ? C.ink : C.white} /><Txt style={{ fontSize: 13, fontWeight: '700', color: f?.suite && on ? C.ink : C.white }}>{f?.suite && on ? 'Your own steps' : 'Every step'}</Txt></Tap><Ready kind="master" title="Mastering" items={MASTERS} groups={['Release', 'Kind of song', 'Just listening']} now={on && !f?.suite ? MASTERS.find((x) => x.color === color.id && Math.abs(x.amount - (f?.amount ?? 0)) < 0.005)?.id : ''} what="Mastered the song" disabled={empty || v.mode === 'recording'}
          put={(p, x) => setFinish(p, { on: true, color: x.color, amount: x.amount, suite: undefined })} after={() => void st.matchMaster()}
          own={(o) => ({ id: o.id, name: o.name, note: '', group: 'Mine', own: true, ...(o.data as { color: string; amount: number }) })} mine={() => (on ? { color: color.id, amount: f?.amount ?? FIRST_AMOUNT } : null)} /></View>
        <Txt style={s.about}>{empty ? 'Record or import something first' : on ? (f?.suite ? 'Every step is set by you' : color.about) : 'Off. You hear your mix as it is'}</Txt>
        </View>
      </ScrollView>
    </View>
  );
}

// ---- Tuner ----

const HOLD = 900; // ms a note stays after it was sung
export function TunerPanel() {
  const [now, setNow] = useState({ note: '', octave: 0, cents: 0, fresh: false }), cents = useRef({ seen: [] as number[], at: 0 }), key = useStudio().project.key?.cents ?? 0, { wide } = useScreen();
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
      <PanelTop icon="fork" title="Tuner" color={colorOfTrack(studio().track())} />
      <View style={{ flex: 1, justifyContent: 'center', gap: wide ? 10 : 30, paddingHorizontal: 26, paddingBottom: wide ? 10 : 30 }}>
        <View accessible accessibilityLabel={now.note ? `${now.note}${now.octave}, ${now.cents} cents` : 'No note'} style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'flex-end', height: wide ? 96 : 130, opacity: now.fresh || !now.note ? 1 : 0.55 }}>
          <Txt style={{ fontSize: wide ? 78 : 108, lineHeight: wide ? 92 : 124, fontWeight: '800', color }}>{now.note || '-'}</Txt>{now.note ? <Txt style={{ fontSize: 28, fontWeight: '700', color: C.soft, marginBottom: 20, marginLeft: 6 }}>{now.octave}</Txt> : null}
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
  every: { height: 34, borderRadius: 17, paddingHorizontal: 14, flexDirection: 'row', gap: 7, alignItems: 'center', backgroundColor: C.chip },
  disc: { width: 60, height: 60, borderRadius: 30, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center' }, name: { fontSize: 13, fontWeight: '600', color: C.soft, marginTop: 7 }, about: { textAlign: 'center', color: C.soft, fontSize: 14 },
  scale: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }, needle: { position: 'absolute', width: 8, height: 46, borderRadius: 4, marginLeft: -4 },
});
