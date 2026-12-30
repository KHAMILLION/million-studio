// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

export const RATE = 48000;
/** 0:32.0 */
export const clockText = (frames: number, digits = 1): string => {
  const step = 10 ** digits, t = Math.floor((Math.max(0, frames) / RATE) * step) / step;
  return `${Math.floor(t / 60)}:${(t % 60).toFixed(digits).padStart(digits ? 3 + digits : 2, '0')}`;
};
/** The ways a clock can count, as in other studios. A tap goes to the next one. */
export const CLOCKS = ['time', 'bars', 'exact', 'frames'] as const;
export type ClockKind = (typeof CLOCKS)[number];
export const CLOCK_NAMES: Record<ClockKind, string> = { time: 'Minutes and seconds', bars: 'Bars, beats and sixteenths', exact: 'Milliseconds', frames: 'Video frames, 30 a second' };
/** Where the song is. `beat` in frames, `perBar` beats in a bar. */
export function clockIn(kind: ClockKind, frames: number, beat: number, perBar: number): string {
  if (frames < 0) return `-${clockIn(kind === 'bars' ? 'time' : kind, -frames, beat, perBar)}`;
  if (kind === 'bars') { const n = Math.floor((frames / beat) * 4 + 1e-6), beats = Math.floor(n / 4); return `${Math.floor(beats / perBar) + 1}.${(beats % perBar) + 1}.${(n % 4) + 1}`; }
  if (kind === 'frames') { const n = Math.floor((frames / RATE) * 30 + 1e-6), sec = Math.floor(n / 30); return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}:${String(n % 30).padStart(2, '0')}`; }
  return clockText(frames, kind === 'exact' ? 3 : 1);
}
export const lengthText = (frames: number): string => clockText(Math.round(frames / RATE) * RATE, 0);
export function dayText(iso: string, now = new Date()): string {
  const d = new Date(iso), days = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() - new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) / 86400e3);
  const time = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`, months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  if (days === 0) return `Today, ${time}`;
  if (days === 1) return `Yesterday, ${time}`;
  return `${d.getDate()} ${months[d.getMonth()]}${d.getFullYear() === now.getFullYear() ? '' : ` ${d.getFullYear()}`}`;
}
/** Always with the time, for lists where the day alone is not enough. */
export const momentText = (iso: string): string => {
  const d = new Date(iso), day = dayText(iso);
  return day.includes(',') ? day : `${day}, ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};
