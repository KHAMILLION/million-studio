// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import type { Form } from './engine';
import type { ExportType } from './storage';

// What a song is exported as. Kept apart from the screen so it can be tested.

export interface Choices { type: ExportType; bits: 16 | 24 | 32; rate: 44100 | 48000; mono: boolean; kbps: number; part: boolean; normalise: boolean; /** The silence that clips were pulled out to is left away. */ cut?: boolean }
export const START: Choices = { type: 'wav', bits: 24, rate: 48000, mono: false, kbps: 320, part: false, normalise: false };
export const lossless = (t: ExportType): boolean => t === 'wav' || t === 'aiff';
export const KBPS: Record<'mp3' | 'm4a', number[]> = { mp3: [128, 192, 256, 320], m4a: [96, 128, 192, 256] };
/** Another format keeps what it can of the choices, and starts with its own best quality. */
export function withType(c: Choices, type: ExportType): Choices {
  const kbps = type === 'mp3' || type === 'm4a' ? (type === c.type ? c.kbps : KBPS[type][3]) : c.kbps;
  return { ...c, type, kbps, bits: type === 'aiff' && c.bits === 32 ? 24 : c.bits };
}
/** "24-bit, 48 kHz, stereo" */
export const inWords = (c: Choices): string => [lossless(c.type) ? (c.bits === 32 ? '32-bit float' : `${c.bits}-bit`) : `${c.kbps} kbps`, c.rate === 48000 ? '48 kHz' : '44.1 kHz', c.mono ? 'mono' : 'stereo', c.part ? 'part' : '', c.cut ? 'remainder cut' : '', c.normalise ? 'normalised' : ''].filter(Boolean).join(', ');
export const mbPerMinute = (c: Choices): number => (lossless(c.type) ? (c.rate * (c.bits / 8) * (c.mono ? 1 : 2) * 60) / 1e6 : (c.kbps * 60) / 8000);
/** The last step after the mix, or nothing when the mix is already right. The encoders of MP3 and M4A get 24 bits, or float when it still has to be turned up. */
export function formOf(c: Choices, part: { from: number; to: number }): Form | null {
  if (c.rate === 48000 && !c.mono && !c.part && !c.normalise) return null;
  return { rate: c.rate, channels: c.mono ? 1 : 2, bits: lossless(c.type) && c.type === 'wav' ? c.bits : 24, from: c.part ? part.from : 0, to: c.part ? part.to : 0, normalise: c.normalise };
}
/** How many steps one file takes: the mix, what is changed about it, and the encoder. */
export const stepsOf = (c: Choices): number => 1 + (formOf(c, { from: 0, to: 0 }) ? 1 : 0) + (c.type === 'wav' ? 0 : 1);
/** "About 40 seconds left", once there is something to go by. */
export function timeLeft(share: number, ms: number): string {
  if (share < 0.04 || ms < 1500) return '';
  const s = ((ms / share) * (1 - share)) / 1000;
  return s < 5 ? 'Almost done' : s < 60 ? `About ${Math.ceil(s / 5) * 5} seconds left` : `About ${Math.round(s / 60)} ${Math.round(s / 60) === 1 ? 'minute' : 'minutes'} left`;
}
