// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { useState } from 'react';

import { copyTrack, removeTrack, setTrack } from '../edit';
import { studio, useStudio } from '../studio';
import { AskName, Menu } from '../ui/parts';

/** Everything that can be done with one track. The same in the mixer and in the song. */
export function TrackMenu({ trackId, onClose }: { trackId: string; onClose: () => void }) {
  const v = useStudio(), st = studio(), [rename, setRename] = useState<{ id: string; name: string } | null>(null), t = v.project.tracks.find((x) => x.id === trackId), p = v.project;
  return <>
    <Menu pop title={t?.name} onClose={onClose} items={t ? [
      { label: 'Effects', icon: 'tune', more: true, onPress: () => st.set({ trackId: t.id, panel: 'effects', mixer: false, tab: 'tracks' }) },
      ...(t.role !== 'beat' && t.type === 'audio' ? [{ label: 'Pitch correction', icon: 'transpose' as const, more: true, onPress: () => st.set({ trackId: t.id, panel: 'pitch' as const, mixer: false, tab: 'tracks' as const }) }] : []),
      { label: 'Rename', icon: 'pen', onPress: () => setRename({ id: t.id, name: t.name }) },
      { label: 'Copy track', icon: 'dup', onPress: () => st.edit(copyTrack(p, t.id), 'Copied a track') },
      { label: t.mute ? 'Unmute' : 'Mute', icon: 'gain', on: t.mute, onPress: () => st.mix(t.id, { mute: !t.mute }) },
      { label: t.role === 'voice' ? 'This is part of the beat' : 'This is a voice', icon: t.role === 'voice' ? 'note' : 'mic', note: 'For instrumental and acapella', onPress: () => st.edit(setTrack(p, t.id, { role: t.role === 'voice' ? 'beat' : 'voice' }), 'Changed a track', { sound: false }) },
      { label: 'Delete track', icon: 'trash', danger: true, line: true, onPress: () => st.edit(removeTrack(p, t.id), 'Deleted a track') },
    ] : null} />
    <AskName title="Rename track" action="Save" value={rename?.name ?? null} onClose={() => setRename(null)} onDone={(name) => st.edit(setTrack(p, rename!.id, { name }), 'Renamed a track', { sound: false })} />
  </>;
}
