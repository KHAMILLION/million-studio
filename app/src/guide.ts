// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

// The writing guide. All of it is our own text and works offline.

export interface Section { kind: string; job: string; tips: string[] }
export const SECTIONS: Section[] = [
  { kind: 'Intro', job: 'Sets the mood before the story starts.', tips: ['Four to eight bars is plenty.', 'Try a hum, an ad-lib or one line from the chorus.', 'Leave space. The beat is speaking here.'] },
  { kind: 'Verse', job: 'Tells the story. Each verse should add something new.', tips: ['Start in the middle of a moment, not with a summary.', 'Use things people can see: a street, a phone, a shirt.', 'Verse 2 should not repeat verse 1 in new words. Move time or place.', 'Keep the melody lower than your chorus, so the chorus can lift.'] },
  { kind: 'Pre-chorus', job: 'Builds pressure so the chorus feels like a release.', tips: ['Two to four lines are enough.', 'Shorten the lines or speed up the words.', 'End on a line that needs an answer.'] },
  { kind: 'Chorus', job: 'Says the main idea in a line people can sing back.', tips: ['If you can only keep one line of the song, it goes here.', 'Repeat your best line. Repeating is not lazy, it is how people learn it.', 'Use open vowels like "ah" and "oh" on the long high notes.', 'Keep it shorter and simpler than the verse.'] },
  { kind: 'Hook', job: 'One short, sticky phrase. It can live inside the chorus or on its own.', tips: ['Say it out loud. If it has rhythm without music, keep it.', 'Three to seven words work best.'] },
  { kind: 'Bridge', job: 'Shows the story from another side, once.', tips: ['Change something big: the melody, the chords or who is speaking.', 'Tell the truth the verses were hiding.', 'Then return to the chorus, and it will mean more.'] },
  { kind: 'Outro', job: 'Lets the song land.', tips: ['Repeat one line and take instruments away.', 'Or stop dead on the last word. That works too.'] },
];
/** Verses are numbered in the order they stand. */
export const nameSections = <T extends { kind: string; name: string }>(list: T[]): T[] => { let n = 0; return list.map((l) => { const name = !l.kind ? '' : l.kind === 'Verse' ? `Verse ${++n}` : l.kind; return name === l.name ? l : { ...l, name }; }); };
export const PROMPTS = [
  'Name one object in the room of this story and give it a line.', 'Write the chorus as a question.', 'Write the line you are scared to sing.', 'Say it to one person. Use their nickname.', 'Start a line with "Nobody told me".',
  'Describe the weather, but mean the feeling.', 'Take your second line and make it the first.', 'Write four bars using no word longer than five letters.', 'What happened five minutes before the song starts?', 'What would the other person sing back?',
  'Swap one English line for the language you think in.', 'Remove every "I" from the verse and see what stays.', 'Pick a sound outside your window and put it in.', 'Write the opposite of your chorus. Is it more honest?', 'End a line one word early.',
  'Use a number: a year, a price, a bus.', 'Write what you would text, not what you would sing.', 'Give the verse a time of day.', 'Repeat one word three times and change what it means.', 'Sing nonsense over the beat, then find words with the same shape.',
];
export const SONG_SHAPES = ['Intro, Verse, Chorus, Verse, Chorus, Bridge, Chorus', 'Hook, Verse, Hook, Verse, Hook', 'Verse, Pre-chorus, Chorus, Verse, Pre-chorus, Chorus, Outro'];

/**
 * For how many beats a line is sung. A singer fits a line into half a bar, a
 * bar or more, so it gets the shortest of these in which its syllables can be
 * said without rushing.
 */
export function beatsOf(count: number, bpm: number, perBar = 4): number {
  if (!count) return 0;
  for (const beats of [perBar / 2, perBar, perBar * 2, perBar * 4]) if (count / ((beats * 60) / bpm) <= 4.4) return beats;
  return perBar * 4;
}
/** How long each line takes, in seconds. An empty one is a short breath. */
export const secondsOf = (line: string, bpm: number, perBar = 4): number => ((beatsOf(syllables(line), bpm, perBar) || 1) * 60) / bpm;

/** Counts syllables well enough to compare two lines. English is guessed from
 * its spelling; other words are counted by their vowels. */
export function syllables(line: string): number {
  let sum = 0;
  for (const raw of line.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z']+/)) {
    const w = raw.replace(/'/g, '');
    if (!w) continue;
    let s = w;
    if (s.length > 2) s = s.replace(/(?:[^lcsxzghaeiouy]es|[^dtaeiouy]ed|[^laeiouy]e)$/, (m) => m[0]);
    sum += Math.max(1, (s.match(/[aeiouy]+/g) ?? []).length + (s.match(/i[ao](?!u)|[^q]ua(?=[tl])/g) ?? []).filter((x) => !/^i[ao]$/.test(x) || !/(?:t|c|s|x|g)i[ao]/.test(s)).length);
  }
  return sum;
}
