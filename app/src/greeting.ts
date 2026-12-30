// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

// The words Home says hello with. Another line every time the app opens, that
// fits the time of day and what was worked on. Only text, so it can be tested.

export interface Moment { now: Date; name: string; /** Another number, another line. */ turn: number; song?: string; /** Days since that song was worked on. */ days?: number }
const EVER = [
  'Are we making a banger today?', 'What are we cooking today?', 'The beat is waiting for you.', 'One take can change everything.', 'Say it how you feel it.', 'Your next hook is one hum away.', 'Let the melody lead today.', 'Press record before you overthink it.',
  'Somebody needs this song.', 'Rough ideas become big records.', 'Which story are we telling?', 'Bring that melody from your head.', 'Turn the feeling into a verse.', 'A small idea is enough to begin.', 'Ready when you are.', 'Today sounds like a good day to record.',
];
const TIMES: { from: number; hello: string; lines: string[] }[] = [
  { from: 4, hello: 'Good morning', lines: ['Fresh voice, fresh verse.', 'The day is new. So is your next song.', 'Coffee first, or chorus first?'] },
  { from: 12, hello: 'Good afternoon', lines: ['Got a hook stuck in your head?', 'A quick verse before the day goes?', 'Half the day left. Plenty for a chorus.'] },
  { from: 17, hello: 'Good evening', lines: ['Studio time.', 'Leave the day outside. Bring the voice.', 'Tonight we finish something.'] },
  { from: 22, hello: 'Good evening', lines: ['Late nights make the best records.', 'The city is quiet. Your turn.', 'Night session?'] },
];
export function greeting(m: Moment): { hello: string; line: string } {
  const hour = m.now.getHours(), t = [...TIMES].reverse().find((x) => hour >= x.from) ?? TIMES[3], day = m.now.getDay();
  const own = m.song ? [`"${m.song}" is waiting for you.`, ...(m.days !== undefined && m.days >= 5 ? [`"${m.song}" misses you.`] : [`Shall we finish "${m.song}"?`])] : ['Your first song starts here.', 'Let us make your first one.'];
  const lines = [...EVER, ...t.lines, ...t.lines, ...own, ...own, ...(day === 5 && hour >= 12 ? ['It is Friday. Make some noise.', 'It is Friday. Make some noise.'] : day === 0 ? ['Slow Sunday, soft song?'] : [])];
  return { hello: t.hello, line: lines[Math.abs(Math.floor(m.turn)) % lines.length] };
}
/** The same idea all day long, another one tomorrow. */
export const ofTheDay = <T>(list: T[], now: Date): T => list[Math.floor((now.getTime() - now.getTimezoneOffset() * 60000) / 86400e3) % list.length];
