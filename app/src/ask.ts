// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

// Questions and notices in the app's own look. Shown by ui/Asking.tsx.

export interface Question { title: string; text: string; yes: string; no?: string; danger?: boolean; /** Three ways or more stand one under the other. */ ways?: { label: string; danger?: boolean }[]; answer: (yes: boolean, way?: number) => void }
let current: Question | null = null;
const watchers = new Set<() => void>();
const put = (q: Question | null) => { current = q; watchers.forEach((f) => f()); };
export const question = { get: () => current, watch: (f: () => void) => { watchers.add(f); return () => { watchers.delete(f); }; } };

export function ask(q: Omit<Question, 'answer'>): Promise<boolean> {
  current?.answer(false);
  return new Promise((done) => { put({ ...q, answer: (yes) => { put(null); done(yes); } }); });
}
/** Which of several ways, or -1 when the question was closed. The first one is the best one. */
export function choose(title: string, text: string, ways: { label: string; danger?: boolean }[]): Promise<number> {
  current?.answer(false);
  return new Promise((done) => { put({ title, text, yes: '', ways, answer: (_, way = -1) => { put(null); done(way); } }); });
}
/** Something the user should read, with one button. */
export const tell = (title: string, text: string): Promise<boolean> => ask({ title, text, yes: 'OK' });
