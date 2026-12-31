// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

// What a file from another app is, by its name and by what Android says of it.

const SOUND = /\.(mp3|wav|wave|m4a|aac|flac|ogg|oga|opus|amr|3gp|3gpp|mp4|m4v|mov|mkv|webm|aif|aiff|wma|mid|midi)$/i;
export interface File { name: string; type: string }
/** A song of ours. Many apps send it without saying what it is, so everything that is no sound and no video is tried as one. */
export const isProjectFile = (f: File): boolean => /\.million(\.zip)?$/i.test(f.name) || (!/^(audio|video)\//i.test(f.type) && f.type !== 'application/ogg' && !SOUND.test(f.name));
/** "afro_beat-140bpm (1).mp3" becomes "afro beat 140bpm". Names that only a phone understands become nothing. */
export function songName(file: string): string {
  const name = file.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[_]+/g, ' ').replace(/\s*\(\d+\)$/, '').replace(/\s+/g, ' ').trim();
  return /^[\d\s:.-]*$/.test(name) || /^(msf|document|audio|video|content)[\s:%-]*\w*$/i.test(name) ? '' : name.slice(0, 60);
}
