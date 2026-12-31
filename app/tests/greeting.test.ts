// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { easter, fits, greeting, ofTheDay, sign } from '../src/greeting.ts';
import { GROUPS } from '../src/lines.ts';

const dice = (seed: number) => () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; }, all = GROUPS.flatMap((g) => g.lines), of = (line: string) => GROUPS.find((g) => g.lines.includes(line));
test('more than a thousand lines, all different, short enough and in plain signs', () => {
  assert.ok(all.length > 1000, String(all.length)); assert.equal(new Set(all.map((l) => l.toLowerCase())).size, all.length); assert.equal(new Set(all.map(sign)).size, all.length);
  for (const l of all) assert.ok(l.length > 9 && l.length <= 66 && /^[\x20-\x7e]+$/.test(l) && /[.?!]$/.test(l), l);
  for (const h of GROUPS.flatMap((g) => g.hellos)) assert.ok(h.length <= 28 && !/[.,?!]$/.test(h), h);
});
test('no line comes again before every one that fits was seen', () => {
  const now = new Date(2027, 7, 18, 14), roll = dice(7), seen: string[] = []; let kept = '';
  const ever = GROUPS.filter((g) => !g.when).flatMap((g) => g.lines).length;
  for (let i = 0; i < ever; i++) { const h = greeting({ now, dice: roll, seen: kept }); kept = h.seen; seen.push(h.line); assert.ok(of(h.line)!.hellos.includes(h.hello)); }
  assert.equal(new Set(seen).size, seen.length);
  // After all of them it begins again, and never stops.
  for (let i = 0; i < 900; i++) kept = greeting({ now, dice: roll, seen: kept }).seen;
  assert.ok(kept.length <= all.length * 5);
});
test('the words fit the day and the hour', () => {
  const said = (now: Date, nigeria = false) => { const roll = dice(3); let kept = ''; return Array.from({ length: 300 }, () => { const h = greeting({ now, dice: roll, seen: kept }); kept = h.seen; return of(h.line)!; }); };
  const share = (list: ReturnType<typeof said>, f: (w: string) => boolean) => list.filter((g) => f(g.when)).length;
  const night = said(new Date(2027, 7, 18, 23)); assert.equal(share(night, (w) => w === 'h4-12'), 0); assert.ok(share(night, (w) => w === 'h22-4') > 20); assert.equal(share(night, (w) => w === 'd5' || w.startsWith('D')), 0);
  const first = (now: Date, nigeria = false) => GROUPS.filter((g) => fits(g, now, nigeria) === 'day').map((g) => g.hellos[0]);
  assert.deepEqual(first(new Date(2026, 11, 31, 20)), ["It is New Year's Eve"]); assert.deepEqual(first(new Date(2027, 0, 1)), ['Happy New Year']); assert.deepEqual(first(new Date(2027, 9, 1)), []); assert.deepEqual(first(new Date(2027, 9, 1), true), ['Happy Independence Day']);
  assert.deepEqual([easter(2027), easter(2028), easter(2030)], [[3, 28], [4, 16], [4, 21]]); assert.ok(first(new Date(2027, 2, 28)).includes('Happy Easter')); assert.ok(first(new Date(2027, 2, 10)).includes('Eid Mubarak'));
  // On New Year most of what is said is about it, for as long as there is something new to say.
  const roll = dice(11); let hits = 0; for (let i = 0; i < 40; i++) if (of(greeting({ now: new Date(2027, 0, 1, 9), dice: roll, seen: '' }).line)!.when.includes('01-01')) hits++; assert.ok(hits > 20, String(hits));
});
test('the last song is spoken of now and then', () => {
  const roll = dice(5), lines = Array.from({ length: 200 }, () => greeting({ now: new Date(2027, 7, 18, 14), dice: roll, seen: '', song: 'Rain', days: 9 }).line).filter((l) => l.includes('"Rain"')); assert.ok(lines.length > 4 && lines.length < 40, String(lines.length)); assert.ok(lines.every((l) => /waiting|misses/.test(l)));
});
test('the idea of the day is the same all day', () => { const list = ['a', 'b', 'c']; assert.equal(ofTheDay(list, new Date(2027, 1, 3, 1)), ofTheDay(list, new Date(2027, 1, 3, 23))); assert.notEqual(ofTheDay(list, new Date(2027, 1, 3, 12)), ofTheDay(list, new Date(2027, 1, 4, 12))); });
