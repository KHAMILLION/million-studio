// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { GROUPS, type Group } from './lines.ts';

// Which words Home says hello with. They fit the day, the hour and what was
// worked on, and none comes again before all the others that fit were seen.

export interface Moment { now: Date; /** 0 to 1, one after another. */ dice: () => number; /** Signs of the lines that were seen, in one text. */ seen: string; song?: string; /** Days since that song was worked on. */ days?: number; /** Is this phone in Nigeria? */ nigeria?: boolean }
export interface Hello { hello: string; line: string; /** What was seen, with this one. */ seen: string }

/** Easter Sunday of a year, as month and day. */
export function easter(year: number): [number, number] {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100, d = b >> 2, e = b % 4, g = Math.floor((8 * b + 13) / 25), h = (19 * a + b - d - g + 15) % 30, i = c >> 2, k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451), n = h + l - 7 * m + 114;
  return [Math.floor(n / 31), (n % 31) + 1];
}
// Both feasts of Eid, as they are expected. The moon can move them by a day.
const EID = ['2027-03-10', '2027-05-17', '2028-02-27', '2028-05-05', '2029-02-15', '2029-04-24', '2030-02-05', '2030-04-13', '2031-01-25', '2031-04-02'];
const two = (n: number) => String(n).padStart(2, '0'), day = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
/** Is it the turn of a group? Also says how special that is. */
export function fits(g: Group, now: Date, nigeria: boolean): 'day' | 'hour' | 'week' | 'back' | 'ever' | '' {
  const w = g.when, h = now.getHours();
  if (!w) return 'ever';
  if (w === 'back') return 'back';
  if (/^d\d$/.test(w)) return now.getDay() === Number(w[1]) ? 'week' : '';
  if (w[0] === 'h') { const [a, b] = w.slice(1).split('-').map(Number); return (a < b ? h >= a && h < b : h >= a || h < b) ? 'hour' : ''; }
  const days = w.split(' ').slice(1);
  if (days.includes('ng') && !nigeria) return '';
  if (days.includes('easter')) { const [m, d] = easter(now.getFullYear()), from = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() - new Date(now.getFullYear(), m - 1, d).getTime()) / 86400e3); return from === 0 || from === 1 ? 'day' : ''; }
  if (days.includes('eid')) return EID.includes(day(now)) || EID.includes(day(new Date(now.getTime() - 86400e3))) ? 'day' : '';
  return days.includes(`${two(now.getMonth() + 1)}-${two(now.getDate())}`) ? 'day' : '';
}
/** Five letters that stand for a line, whatever its place in the list. */
export function sign(line: string): string { let n = 5381; for (let i = 0; i < line.length; i++) n = (n * 31 + line.charCodeAt(i)) % 60466176; return n.toString(36).padStart(5, '0'); }

// How often each kind gets its turn on a common day.
const SHARE = { day: 0, back: 0.12, hour: 0.2, week: 0.08, ever: 0.6 };
export function greeting(m: Moment): Hello {
  const seen = new Set(m.seen.match(/.{5}/g) ?? []), pick = <T>(list: T[]): T => list[Math.min(list.length - 1, Math.floor(m.dice() * list.length))], kinds = { day: [] as Group[], hour: [] as Group[], week: [] as Group[], back: [] as Group[], ever: [] as Group[] };
  for (const g of GROUPS) { const k = fits(g, m.now, !!m.nigeria); if (k) kinds[k].push(g); }
  // The song that was worked on last says something too, now and then.
  if (m.song && m.dice() < 0.08) return { hello: pick(['Hey', 'Welcome back', 'Yo']), line: pick([`"${m.song}" is waiting for you.`, m.days !== undefined && m.days >= 5 ? `"${m.song}" misses you.` : `Shall we finish "${m.song}"?`]), seen: m.seen };
  let at = m.dice(), kind: keyof typeof kinds = 'ever';
  // A day that comes once a year is spoken of most of the time.
  if (kinds.day.length && at < 0.75) kind = 'day';
  else { at = m.dice(); for (const k of ['back', 'hour', 'week', 'ever'] as const) { if (at < SHARE[k]) { kind = k; break; } at -= SHARE[k]; } }
  const fresh = (groups: Group[]) => groups.flatMap((g) => g.lines.filter((l) => !seen.has(sign(l))).map((line) => ({ g, line })));
  let list = fresh(kinds[kind]);
  if (!list.length) list = fresh(kinds.ever);
  if (!list.length) { for (const g of GROUPS) for (const l of g.lines) seen.delete(sign(l)); list = fresh(kinds.ever); }
  const { g, line } = pick(list);
  seen.add(sign(line));
  return { hello: pick(g.hellos), line, seen: [...seen].join('') };
}
/** The same idea all day long, another one tomorrow. */
export const ofTheDay = <T>(list: T[], now: Date): T => list[Math.floor((now.getTime() - now.getTimezoneOffset() * 60000) / 86400e3) % list.length];
