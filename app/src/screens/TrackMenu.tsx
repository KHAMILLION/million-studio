// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { copyTrack, removeTrack, setTrack } from '../edit';
import { movedKnobs, pointsOf } from '../lanes';
import { groupsOf, isSound, setOut, sharedOf } from '../routes';
import { engine, type InputKind } from '../engine';
import type { Track } from '../format';
import { studio, useStudio } from '../studio';
import { Icon } from '../ui/icons';
import { AskName, Dialog, Menu, Tap, type MenuItem } from '../ui/parts';
import { C, colorOfTrack, TRACK_COLORS } from '../ui/theme';
import { iconOf } from '../ui/TrackIcon';

const KINDS: { role: Track['role']; name: string; note: string }[] = [{ role: 'voice', name: 'Vocal', note: 'Heard in the acapella' }, { role: 'beat', name: 'Beat', note: 'Heard in the instrumental' }, { role: 'other', name: 'Audio', note: 'Heard in the instrumental' }];
export const kindOf = (t: Pick<Track, 'role'>): string => KINDS.find((x) => x.role === t.role)!.name;
const MICS: { kind: InputKind | ''; name: string; note: string }[] = [{ kind: '', name: 'As in Settings', note: '' }, { kind: 'phone', name: 'Phone', note: '' }, { kind: 'earphones', name: 'Earphones', note: 'Not plugged in' }, { kind: 'usb', name: 'USB', note: 'Not plugged in' }];
type Page = '' | 'out' | 'kind' | 'input' | 'mix' | 'volume' | 'pan';

/** Everything that can be done with one track. The same in the mixer and in the song. */
export function TrackMenu({ trackId, onClose }: { trackId: string; onClose: () => void }) {
  const v = useStudio(), st = studio(), [id, setId] = useState(''), [page, setPage] = useState<Page>(''), [ask, setAsk] = useState<{ what: 'name' | 'gainDb' | 'pan'; text: string } | null>(null), [colors, setColors] = useState(false), p = v.project;
  // The later pages of the menu still belong to the track it was opened for.
  useEffect(() => { if (trackId) setId(trackId); }, [trackId]);
  const t = p.tracks.find((x) => x.id === (trackId || id));
  if (!t) return null;
  const change = (c: Parameters<typeof setTrack>[2], what: string) => st.edit(setTrack(st.view.project, t.id, c), what, { sound: false });
  const sound = isSound(t), line = v.lines[t.id]?.[0] ?? movedKnobs(t)[0] ?? st.touched.get(t.id) ?? 'gainDb', group = p.tracks.find((x) => x.id === t.out);
  const pan = t.pan === 0 ? 'Middle' : `${Math.round(Math.abs(t.pan) * 100)} ${t.pan < 0 ? 'left' : 'right'}`, volume = t.gainDb <= -59.5 ? 'Off' : `${t.gainDb > 0 ? '+' : ''}${t.gainDb.toFixed(1)} dB`;
  const main: MenuItem[] = [
    { label: 'Effects', icon: 'tune', more: true, onPress: () => st.set({ trackId: t.id, panel: 'effects', mixer: false, tab: 'tracks' }) },
    { label: 'Automation', icon: 'curve', more: true, ...(movedKnobs(t).length ? { dotAfter: colorOfTrack(t) } : {}), onPress: () => st.openLine(t.id, line) },
    ...(sound && t.clips.length ? [{ label: 'Movements', icon: 'cWave' as const, more: true, onPress: () => st.openMoves(t.id) }] : []),
    ...(t.role !== 'beat' && t.type === 'audio' ? [{ label: 'Pitch correction', icon: 'transpose' as const, more: true, onPress: () => st.set({ trackId: t.id, panel: 'pitch' as const, mixer: false, tab: 'tracks' as const }) }] : []),
    { label: 'Rename', icon: 'pen', onPress: () => setAsk({ what: 'name', text: t.name }) },
    ...(sound ? [{ label: 'Duplicate', icon: 'dup', onPress: () => { if (st.room()) st.edit(copyTrack(p, t.id), 'Duplicated a track'); } }] : []) as MenuItem[],
    { label: 'Colour', icon: 'color', dotAfter: colorOfTrack(t), onPress: () => setColors(true) },
    ...(sound ? [{ label: 'Goes into', icon: 'route', value: group?.name ?? 'Whole song', more: true, onPress: () => setPage('out') }, { label: 'Track type', icon: iconOf(t), value: kindOf(t), more: true, onPress: () => setPage('kind') },
    { label: 'Input', icon: 'mic', value: MICS.find((x) => x.kind === (t.input ?? ''))?.name, more: true, onPress: () => setPage('input') }] : []) as MenuItem[],
    { label: t.mute ? 'Unmute' : 'Mute', icon: 'gain', on: t.mute, onPress: () => st.mix(t.id, { mute: !t.mute }) },
    { label: 'More', icon: 'mixer', more: true, onPress: () => setPage('mix') },
    { label: sound ? 'Delete track' : t.type === 'group' ? 'Delete group' : 'Delete shared effect', icon: 'trash', danger: true, line: true, onPress: () => st.edit(removeTrack(p, t.id), 'Deleted a track') },
  ];
  const inputs = page === 'input' ? engine.inputs() : [];
  const pages: Record<Exclude<Page, ''>, MenuItem[]> = {
    out: [{ label: 'Whole song', on: !group, onPress: () => st.route(setOut(p, t.id, ''), t.id) }, ...groupsOf(p).map((g) => ({ label: g.name, dot: colorOfTrack(g), on: g.id === t.out, onPress: () => st.route(setOut(p, t.id, g.id), t.id) })), { label: 'New group', icon: 'plus', line: true, onPress: () => st.newGroup(t.id) }, { label: 'Shared effects', icon: 'sine', more: true, value: sharedOf(p).some((x) => t.sends?.some((q) => q.to === x.id)) ? String(t.sends!.length) : undefined, onPress: () => st.set({ tab: 'advanced', page: 'routing', mixer: false, trackId: t.id }) }],
    kind: KINDS.map((x) => ({ label: x.name, note: x.note, icon: iconOf(x), on: t.role === x.role, onPress: () => change({ role: x.role }, 'Changed a track') })),
    input: MICS.filter((x) => x.kind !== 'usb' || t.input === 'usb' || inputs.some((i) => i.kind === 'usb')).map((x) => { const here = !x.kind || x.kind === 'phone' || inputs.some((i) => i.kind === x.kind); return { label: x.name, note: here ? undefined : x.note, on: (t.input ?? '') === x.kind, disabled: !here && t.input !== x.kind, onPress: () => change({ input: x.kind || undefined }, 'Changed a track') }; }),
    mix: [
      { label: 'Volume', icon: 'gain', value: volume, more: true, onPress: () => setPage('volume') }, { label: 'Left and right', icon: 'shift', value: pan, more: true, onPress: () => setPage('pan') },
      { label: 'Freeze', icon: 'cloud', later: true, line: true, onPress: () => st.say('Freeze comes later') }, { label: 'Solo safe', icon: 'safe', on: !!t.safe, note: 'Heard when others play alone', onPress: () => st.mix(t.id, { safe: !t.safe }) },
    ],
    volume: dotItems({ onLine: () => st.openLine(t.id, 'gainDb'), onType: () => setAsk({ what: 'gainDb', text: String(t.gainDb) }), onReset: t.gainDb || pointsOf(t, 'gainDb').length ? () => st.mix(t.id, { gainDb: 0 }) : undefined }),
    pan: dotItems({ onLine: () => st.openLine(t.id, 'pan'), onType: () => setAsk({ what: 'pan', text: String(Math.round(t.pan * 100)) }), onReset: t.pan || pointsOf(t, 'pan').length ? () => st.mix(t.id, { pan: 0 }) : undefined }),
  };
  const done = (text: string) => {
    if (ask!.what === 'name') { change({ name: text }, 'Renamed a track'); return; }
    const n = parseFloat(text.replace(',', '.').replace('−', '-'));
    if (!Number.isFinite(n)) st.say('Please type a number.'); else if (ask!.what === 'gainDb') st.mix(t.id, { gainDb: Math.max(-60, Math.min(12, n)) }); else st.mix(t.id, { pan: Math.max(-100, Math.min(100, n)) / 100 });
  };
  return <>
    <Menu pop title={t.name} onClose={onClose} items={trackId ? main : null} />
    <Menu key={page} pop title={{ '': '', out: 'Goes into', kind: 'Track type', input: 'Input', mix: t.name, volume: 'Volume', pan: 'Left and right' }[page]} onClose={() => setPage('')} items={page ? pages[page] : null} />
    {colors && <Dialog title="Colour" low onClose={() => setColors(false)}><View style={s.colors}>{TRACK_COLORS.map(([name, hex]) => { const on = colorOfTrack(t).toLowerCase() === hex.toLowerCase(); return <Tap key={name} label={name} on={on} onPress={() => { engine.feel(); setColors(false); change({ color: hex === C.brand ? undefined : hex }, 'Coloured a track'); }} style={[s.color, { backgroundColor: hex }]}>{on && <Icon name="check" size={20} color={C.ink} />}</Tap>; })}</View></Dialog>}
    <AskName title={ask?.what === 'name' ? 'Rename track' : ask?.what === 'pan' ? 'Left and right' : 'Volume'} note={ask?.what === 'pan' ? 'From -100 (left) to 100 (right)' : ask?.what === 'gainDb' ? 'In dB, from -60 to 12' : undefined} numeric={ask?.what !== 'name'} action={ask?.what === 'name' ? 'Save' : 'Set'} value={ask?.text ?? null} onClose={() => setAsk(null)} onDone={done} />
  </>;
}
/** What the three dots beside any knob offer. */
export const dotItems = ({ onLine, onType, onReset, noReset }: { onLine?: () => void; onType: () => void; onReset?: () => void; /** Where switching it off does the same. */ noReset?: boolean }): MenuItem[] => [
  ...(onLine ? [{ label: 'Automation', icon: 'curve' as const, more: true, onPress: onLine }] : []),
  { label: 'Type a value', icon: 'pen', onPress: onType },
  ...(noReset ? [] : [{ label: 'Reset', icon: 'undo' as const, disabled: !onReset, onPress: () => { engine.feel(); onReset?.(); } }]),
];
const s = StyleSheet.create({ colors: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, justifyContent: 'center' }, color: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' } });
