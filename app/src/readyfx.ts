// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

// The ready settings of every effect, grouped by what they are for. All are
// our own, set from what these sounds need and not taken from anyone. A row
// has the values in the order that stands on top of its table.

export const USES = ['Lead', 'Rap', 'Backing', 'Ad-lib', 'Beat', '808', 'Ideas'] as const;
export type Use = (typeof USES)[number];
/** `beats`: its time follows the tempo, `beats2` the second one. */
export interface Setting { name: string; params: Record<string, number>; use: Use; beats?: number; beats2?: number }
type Row = [use: Use, name: string, values: number[], beats?: number, beats2?: number];
const table = (keys: string, rows: Row[]): Setting[] => rows.map(([use, name, values, beats, beats2]) => ({ use, name, params: Object.fromEntries(keys.split(' ').map((k, i) => [k, values[i]])), ...(beats ? { beats } : {}), ...(beats2 ? { beats2 } : {}) }));

export const READY = {
  eq: table('lowCutHz lowGainDb midHz midGainDb midQ highGainDb', [
    ['Ideas', 'Flat', [20, 0, 2500, 0, 1, 0]],
    ['Lead', 'Vocal air', [96, -3, 3200, 3, 0.9, 4]], ['Lead', 'Less mud', [110, -4, 350, -4, 1.2, 1]], ['Lead', 'Full voice', [70, 3, 2200, 1.5, 0.8, -1]], ['Lead', 'Less nose', [90, -1, 1000, -3.5, 1.6, 1.5]], ['Lead', 'Softer top', [80, 0, 4200, -2.5, 0.9, -2.5]],
    ['Rap', 'Close and clear', [95, -2, 3000, 4, 0.8, 2]], ['Rap', 'Deep chest', [65, 3.5, 2600, 2.5, 0.9, 0]], ['Rap', 'Bite', [110, -2.5, 4000, 5, 1, 1]],
    ['Backing', 'Out of the way', [180, -6, 2500, -2.5, 0.7, 2.5]], ['Backing', 'Only air', [320, -12, 1200, -4, 0.6, 6]], ['Backing', 'Warm bed', [140, 1, 3000, -3, 0.7, -2]],
    ['Ad-lib', 'Small speaker', [400, -12, 1700, 8, 0.8, -12]], ['Ad-lib', 'Thin and far', [300, -10, 2400, 4, 0.9, -4]],
    ['Beat', 'Room for the voice', [20, 0, 2800, -3, 0.7, 0]], ['Beat', 'Fuller beat', [25, 2, 400, -2, 0.9, 1.5]], ['Beat', 'Brighter beat', [25, 0, 350, -1.5, 1, 3.5]],
    ['808', 'More weight', [25, 4, 300, -3, 1, -3]], ['808', 'Heard on a phone', [30, 1, 800, 5, 0.8, 0]], ['808', 'Less boom', [45, -4, 200, -3, 1.2, 0]],
  ]),
  comp: table('thresholdDb ratio attackMs releaseMs makeupDb kneeDb mix', [
    ['Lead', 'Smooth vocal', [-20, 3, 8, 120, 4, 6, 1]], ['Lead', 'Up front', [-26, 5, 3, 80, 7, 4, 1]], ['Lead', 'Gentle', [-18, 2, 20, 200, 2, 12, 1]], ['Lead', 'Every word', [-30, 4, 5, 140, 9, 8, 1]], ['Lead', 'Side by side', [-38, 8, 1, 90, 14, 6, 0.4]],
    ['Rap', 'Tight rap', [-24, 6, 2, 60, 7, 3, 1]], ['Rap', 'Punchy rap', [-22, 4, 18, 70, 5, 4, 1]], ['Rap', 'In your face', [-34, 10, 0.5, 50, 13, 2, 0.8]],
    ['Backing', 'Flat as a wall', [-32, 8, 2, 180, 10, 6, 1]], ['Backing', 'Soft glue', [-22, 2.5, 25, 250, 3, 12, 1]],
    ['Ad-lib', 'Squeezed', [-36, 12, 0.5, 60, 14, 2, 1]], ['Ad-lib', 'Lively', [-20, 3, 30, 90, 3, 6, 1]],
    ['Beat', 'Glue the beat', [-16, 2, 30, 150, 2, 8, 1]], ['Beat', 'More punch', [-18, 4, 35, 70, 4, 3, 1]], ['Beat', 'Pumping', [-28, 8, 1, 220, 7, 2, 0.9]],
    ['808', 'Steady 808', [-18, 5, 12, 160, 4, 4, 1]], ['808', 'Long tail', [-28, 6, 25, 400, 8, 6, 1]],
  ]),
  deess: table('amount freqHz rangeDb', [
    ['Lead', 'Soft S', [0.5, 6500, 8]], ['Lead', 'Strong', [0.75, 6000, 14]], ['Lead', 'Bright voice', [0.6, 8000, 10]], ['Lead', 'Deep voice', [0.55, 5000, 8]], ['Lead', 'High voice', [0.55, 8500, 9]], ['Lead', 'Only the worst', [0.35, 7000, 12]],
    ['Rap', 'Close microphone', [0.65, 6200, 12]], ['Rap', 'Keep the edge', [0.4, 7200, 6]], ['Rap', 'Earphone microphone', [0.7, 5500, 12]],
    ['Backing', 'Almost no S', [0.9, 5800, 20]], ['Backing', 'Whispers', [0.8, 7000, 16]], ['Ad-lib', 'Before an echo', [0.85, 6000, 18]],
  ]),
  gate: table('thresholdDb holdMs releaseMs rangeDb', [
    ['Lead', 'Quiet room', [-48, 150, 250, 24]], ['Lead', 'Noisy room', [-38, 120, 160, 40]], ['Lead', 'Only breaths', [-44, 90, 180, 10]], ['Lead', 'Long notes', [-50, 300, 600, 30]], ['Lead', 'Fan running', [-42, 200, 300, 18]], ['Lead', 'Street outside', [-36, 180, 220, 30]],
    ['Rap', 'Tight', [-34, 40, 60, 70]], ['Rap', 'Between the bars', [-40, 100, 120, 50]], ['Backing', 'All start together', [-38, 80, 90, 60]], ['Backing', 'Cut the tails', [-32, 60, 100, 50]],
    ['Ad-lib', 'Hard cut', [-30, 20, 20, 80]], ['Beat', 'Short drums', [-28, 30, 50, 60]], ['Beat', 'Dry the room', [-30, 60, 140, 20]], ['808', 'Short 808', [-24, 60, 120, 60]],
  ]),
  limit: table('gainDb ceilingDb releaseMs', [
    ['Lead', 'Safety', [0, -1, 150]], ['Lead', 'Louder', [5, -1, 120]], ['Rap', 'Always in front', [7, -2, 80]], ['Backing', 'Held back', [3, -6, 200]], ['Beat', 'Dense', [10, -1, 60]], ['Beat', 'Loud beat', [4, -0.5, 90]], ['808', 'Solid 808', [6, -3, 220]], ['Ideas', 'Crushed', [14, -6, 20]],
  ]),
  space: table('decaySec damping mix', [
    ['Lead', 'Small room', [0.6, 0.5, 0.16]], ['Lead', 'Vocal plate', [1.8, 0.25, 0.2]], ['Lead', 'Soft ballad', [2.6, 0.5, 0.24]], ['Lead', 'Just a touch', [1.0, 0.4, 0.08]],
    ['Rap', 'Booth', [0.35, 0.6, 0.12]], ['Rap', 'Short and dark', [0.8, 0.75, 0.14]], ['Rap', 'Concrete stairs', [1.3, 0.2, 0.16]],
    ['Backing', 'Behind the lead', [2.2, 0.6, 0.38]], ['Backing', 'Choir loft', [3.8, 0.35, 0.42]], ['Ad-lib', 'Far away', [2.8, 0.55, 0.65]], ['Ad-lib', 'Dark hall', [3.4, 0.75, 0.3]],
    ['Beat', 'Drum room', [0.5, 0.35, 0.18]], ['Beat', 'Big clap', [1.4, 0.3, 0.25]], ['808', 'Little air', [0.4, 0.9, 0.06]], ['Ideas', 'Cathedral', [6.5, 0.4, 0.36]], ['Ideas', 'Ocean', [8, 0.8, 0.6]],
  ]),
  echo: table('timeMs feedback mix duck send', [
    ['Lead', 'Quarter note', [500, 0.35, 0.24, 0, 1], 1], ['Lead', 'Eighth note', [250, 0.35, 0.22, 0, 1], 0.5], ['Lead', 'Dotted eighth', [375, 0.4, 0.24, 0, 1], 0.75], ['Lead', 'Waits for the voice', [500, 0.45, 0.34, 0.9, 1], 1], ['Lead', 'Polite eighths', [250, 0.5, 0.3, 0.85, 1], 0.5],
    ['Rap', 'Slap', [110, 0.05, 0.3, 0, 1]], ['Rap', 'End of the bar', [500, 0.3, 0.3, 1, 1], 1], ['Rap', 'Short and dry', [125, 0.15, 0.2, 0.3, 1], 0.25], ['Backing', 'Half note', [1000, 0.3, 0.24, 0, 1], 2], ['Backing', 'Soft bed', [500, 0.55, 0.2, 0.5, 1], 1],
    ['Ad-lib', 'Throw', [500, 0.6, 0.55, 0.7, 1], 1], ['Ad-lib', 'Long trail', [375, 0.78, 0.45, 0.6, 1], 0.75], ['Ad-lib', 'Triplets', [333, 0.5, 0.4, 0.4, 1], 1 / 3], ['Beat', 'Snare echo', [250, 0.3, 0.2, 0, 1], 0.5], ['Ideas', 'Almost endless', [500, 0.9, 0.4, 0.8, 1], 1], ['Ideas', 'Metal pipe', [24, 0.85, 0.4, 0, 1]],
  ]),
  pingpong: table('timeMs feedback width mix duck send', [
    ['Lead', 'Left and right', [250, 0.45, 1, 0.26, 0.5, 1], 0.5], ['Lead', 'Slow bounce', [500, 0.4, 0.9, 0.26, 0.6, 1], 1], ['Lead', 'Close sides', [250, 0.35, 0.4, 0.24, 0.3, 1], 0.5],
    ['Rap', 'Dotted bounce', [375, 0.4, 1, 0.28, 0.8, 1], 0.75], ['Backing', 'Wide bed', [500, 0.6, 1, 0.2, 0.3, 1], 1], ['Ad-lib', 'All around', [250, 0.7, 1, 0.5, 0.5, 1], 0.5], ['Ad-lib', 'Tennis', [125, 0.75, 1, 0.5, 0, 1], 0.25], ['Ideas', 'Triplet game', [333, 0.65, 1, 0.45, 0.4, 1], 1 / 3],
  ]),
  tape: table('timeMs feedback wobble warmth mix duck send', [
    ['Lead', 'Old friend', [375, 0.4, 0.3, 0.5, 0.26, 0.4, 1], 0.75], ['Lead', 'Warm quarter', [500, 0.4, 0.2, 0.6, 0.26, 0.5, 1], 1], ['Rap', 'Radio slap', [130, 0.15, 0.15, 0.7, 0.32, 0, 1]], ['Backing', 'Faded', [500, 0.6, 0.5, 0.9, 0.24, 0.3, 1], 1],
    ['Ad-lib', 'Dub', [375, 0.82, 0.35, 0.75, 0.5, 0.5, 1], 0.75], ['Ad-lib', 'Worn out', [250, 0.6, 0.9, 0.85, 0.45, 0.2, 1], 0.5], ['Beat', 'Dusty drums', [250, 0.35, 0.3, 0.8, 0.22, 0, 1], 0.5], ['Ideas', 'Seasick', [500, 0.7, 1, 0.5, 0.6, 0, 1], 1],
  ]),
  slap: table('timeMs thick tone mix duck send', [
    ['Lead', 'Rock and roll', [115, 0.3, 0.6, 0.35, 0, 1]], ['Lead', 'Thicker voice', [45, 0.6, 0.7, 0.35, 0, 1]], ['Lead', 'Barely there', [85, 0.2, 0.4, 0.18, 0, 1]], ['Rap', 'Street corner', [95, 0.5, 0.5, 0.34, 0, 1]], ['Rap', 'Tight double', [32, 0.4, 0.9, 0.45, 0, 1]],
    ['Backing', 'Crowd', [70, 1, 0.5, 0.6, 0, 1]], ['Ad-lib', 'Tunnel', [160, 0.9, 0.25, 0.6, 0, 1]], ['Beat', 'Snappy clap', [60, 0.5, 0.8, 0.3, 0, 1]], ['Ideas', 'Empty hall', [240, 0.7, 0.35, 0.5, 0, 1]],
  ]),
  twin: table('timeMs time2Ms feedback mix duck send', [
    ['Lead', 'Eighth and quarter', [250, 500, 0.3, 0.24, 0.5, 1], 0.5, 1], ['Lead', 'Quarter and dotted', [500, 375, 0.35, 0.24, 0.5, 1], 1, 0.75], ['Lead', 'Wider voice', [28, 41, 0, 0.3, 0, 1]], ['Rap', 'Two slaps', [90, 130, 0.1, 0.3, 0, 1]],
    ['Backing', 'Half and quarter', [1000, 500, 0.4, 0.26, 0.3, 1], 2, 1], ['Ad-lib', 'Three against two', [500, 333, 0.6, 0.45, 0.4, 1], 1, 2 / 3], ['Ad-lib', 'Running', [125, 250, 0.7, 0.45, 0.3, 1], 0.25, 0.5], ['Ideas', 'Falling apart', [375, 500, 0.85, 0.5, 0, 1], 0.75, 1],
  ]),
  taps: table('timeMs tap1 tap2 tap3 tap4 tap5 tap6 tap7 tap8 feedback width mix duck send', [
    ['Lead', 'Three, three, two', [125, 0, 0, 0.9, 0, 0, 0.6, 0, 0.4, 0, 0.6, 0.4, 0.4, 1], 0.25], ['Lead', 'Walking away', [250, 0.8, 0.62, 0.48, 0.36, 0.27, 0.2, 0.14, 0.09, 0, 0.8, 0.34, 0.5, 1], 0.5], ['Rap', 'Two quick ones', [125, 0, 0.8, 0.5, 0, 0, 0, 0, 0, 0, 0.5, 0.4, 0.6, 1], 0.25], ['Rap', 'Off the beat', [125, 0, 0.9, 0, 0, 0, 0.55, 0, 0, 0, 0.9, 0.4, 0.5, 1], 0.25],
    ['Backing', 'Rain', [125, 0.5, 0, 0.35, 0.5, 0, 0.3, 0.4, 0.2, 0.3, 1, 0.34, 0.3, 1], 0.25], ['Ad-lib', 'Coming closer', [250, 0.12, 0.2, 0.3, 0.42, 0.56, 0.7, 0.85, 1, 0, 0.7, 0.5, 0, 1], 0.5], ['Ad-lib', 'Clave', [125, 0, 0, 0.9, 0, 0, 0.9, 0, 0, 0.45, 0.8, 0.45, 0.3, 1], 0.25], ['Ideas', 'Marching', [125, 0.9, 0, 0.9, 0, 0.9, 0.7, 0.9, 0, 0.5, 0.5, 0.5, 0, 1], 0.25],
  ]),
  drift: table('timeMs feedback rateHz depth mix duck send', [
    ['Lead', 'Slow tide', [500, 0.5, 0.15, 0.6, 0.28, 0.5, 1], 1], ['Lead', 'Soft sweep', [375, 0.45, 0.3, 0.4, 0.26, 0.5, 1], 0.75], ['Backing', 'Night sea', [500, 0.7, 0.1, 0.8, 0.34, 0.2, 1], 1], ['Ad-lib', 'Going under', [250, 0.75, 0.25, 1, 0.5, 0.3, 1], 0.5],
    ['Ad-lib', 'Wobbling echo', [375, 0.65, 2, 0.7, 0.45, 0.2, 1], 0.75], ['Beat', 'Moving hats', [125, 0.5, 0.5, 0.7, 0.25, 0, 1], 0.25], ['Ideas', 'Space radio', [250, 0.9, 3.5, 0.9, 0.5, 0, 1], 0.5],
  ]),
  backwards: table('timeMs repeat mix', [
    ['Lead', 'Half note', [1000, 0.2, 0.45], 2], ['Lead', 'Quarter note', [500, 0.2, 0.5], 1], ['Lead', 'Little shadow', [500, 0, 0.2], 1], ['Backing', 'Dream', [1000, 0.6, 0.7], 2], ['Ad-lib', 'Only backwards', [300, 0, 1]], ['Ad-lib', 'Stumble', [125, 0.5, 0.6], 0.25], ['Ideas', 'Time machine', [2000, 0.8, 0.8], 2],
  ]),
  shimmer: table('decaySec shine mix freeze', [
    ['Lead', 'Soft halo', [4, 0.45, 0.3, 0]], ['Lead', 'First light', [3, 0.3, 0.18, 0]], ['Backing', 'Northern lights', [8, 0.8, 0.5, 0]], ['Backing', 'No shine', [5, 0, 0.35, 0]], ['Ad-lib', 'Gone to heaven', [6, 0.7, 0.7, 0]], ['Ideas', 'Endless', [12, 0.6, 0.7, 0]],
  ]),
  motion: table('kind rateHz depth mix', [
    ['Lead', 'Soft chorus', [0, 0.6, 0.4, 0.35]], ['Lead', 'Thin silk', [0, 0.35, 0.25, 0.22]], ['Backing', 'Wide chorus', [0, 0.9, 0.8, 0.6]], ['Backing', 'Slow swirl', [2, 0.12, 0.6, 0.45]], ['Ad-lib', 'Jet', [1, 0.2, 0.8, 0.6]], ['Ad-lib', 'Slow phaser', [2, 0.3, 0.8, 0.8]], ['Beat', 'Moving keys', [2, 0.5, 0.5, 0.4]], ['Ideas', 'Underwater', [0, 3, 1, 0.9]], ['Ideas', 'Metal wings', [1, 0.08, 1, 0.8]],
  ]),
  dirt: table('drive tone levelDb mix', [
    ['Rap', 'Crunch', [0.25, 0.6, 0, 0.6]], ['Lead', 'A little edge', [0.15, 0.6, 0, 0.3]], ['Rap', 'Angry', [0.5, 0.65, -2, 0.7]], ['Ad-lib', 'Scream', [0.75, 0.7, -5, 1]], ['Ad-lib', 'Broken speaker', [1, 0.2, -3, 1]], ['Beat', 'Rough drums', [0.35, 0.6, -1, 0.35]], ['808', 'Growling 808', [0.4, 0.35, -2, 0.5]], ['808', 'Torn 808', [0.8, 0.45, -4, 0.7]],
  ]),
  heat: table('drive tone mix', [
    ['Lead', 'Tube glow', [0.45, -0.1, 0.6]], ['Lead', 'Barely warm', [0.2, 0, 0.4]], ['Rap', 'Forward', [0.5, 0.35, 0.5]], ['Backing', 'Old tape', [0.55, -0.6, 0.9]], ['Ad-lib', 'Hot', [0.9, 0.1, 0.8]], ['Beat', 'Beat glue', [0.3, -0.05, 0.5]], ['808', 'Rounder 808', [0.6, -0.3, 0.7]],
  ]),
  wide: table('width bassHz', [
    ['Backing', 'Wide', [1.4, 150]], ['Lead', 'Middle', [0, 20]], ['Backing', 'Very wide', [1.9, 180]], ['Ad-lib', 'Both edges', [2, 350]], ['Beat', 'Open beat', [1.25, 140]], ['Beat', 'Room in the middle', [1.5, 250]], ['808', 'Keep it in the middle', [0, 400]],
  ]),
  voice: table('mode pitch formant drive mix', [
    ['Ideas', 'Untouched', [0, 0, 0, 0, 1]], ['Ad-lib', 'Small voice', [0, 5, 5, 0, 1]], ['Ad-lib', 'Deep voice', [0, -5, -4, 0.1, 1]], ['Rap', 'Octave below', [0, -12, -2, 0.15, 0.45]], ['Rap', 'A little bigger', [0, 0, -2, 0, 1]], ['Backing', 'Octave above', [0, 12, 2, 0, 0.35]], ['Backing', 'Fifth above', [1, 7, 0, 0, 0.4]], ['Backing', 'Third above', [1, 4, 0, 0, 0.4]],
    ['Ideas', 'Robot', [2, 0, 0, 0.25, 1]], ['Backing', 'Other singer', [0, 0, 3.5, 0, 1]], ['Ideas', 'Giant', [0, -9, -9, 0.3, 1]], ['Ideas', 'Alien', [2, 7, 6, 0.4, 0.8]], ['Lead', 'Younger', [0, 0, 1.8, 0, 1]],
  ]),
  stack: table('voices loose width mix', [
    ['Backing', 'Small group', [6, 0.4, 0.9, 0.6]], ['Lead', 'Tight double', [2, 0.15, 1, 0.5]], ['Lead', 'Just thicker', [2, 0.1, 0.5, 0.3]], ['Backing', 'Choir', [16, 0.7, 1, 0.9]], ['Backing', 'Whisper bed', [12, 0.5, 1, 1]], ['Rap', 'Two of you', [2, 0.3, 1, 0.55]], ['Ad-lib', 'Gang', [9, 0.85, 1, 0.9]], ['Ideas', 'Stadium', [16, 1, 1, 1]],
  ]),
  muffle: table('sweep edge mix', [
    ['Ideas', 'Next door', [-0.65, 0.1, 1]], ['Ideas', 'Under a blanket', [-0.5, 0, 1]], ['Ad-lib', 'Tiny speaker', [0.65, 0.3, 1]], ['Ad-lib', 'Half closed', [-0.35, 0.2, 1]], ['Beat', 'Before the drop', [-0.75, 0.35, 1]], ['Beat', 'No bass', [0.4, 0.1, 1]], ['808', 'Only the bottom', [-0.8, 0, 1]], ['Lead', 'Open', [0, 0.15, 1]],
  ]),
  smash: table('push fuzz tone levelDb mix', [
    ['Ad-lib', 'Blown out', [0.6, 0.6, 0.55, -5, 1]], ['Rap', 'Hot line', [0.3, 0.35, 0.6, -2, 0.5]], ['Beat', 'Crushed drums', [0.45, 0.2, 0.75, 0, 0.6]], ['Beat', 'Party next door', [0.7, 0.3, 0.2, -4, 1]], ['808', 'Bass drop', [0.8, 0.35, 0.25, -3, 0.85]], ['808', 'Floor shaker', [0.55, 0.5, 0.35, -2, 0.7]], ['Ideas', 'In the red', [1, 1, 0.7, -7, 1]],
  ]),
  lofi: table('age wobble dust mix', [
    ['Ad-lib', 'Phone memo', [0.6, 0, 0.12, 1]], ['Lead', 'Worn tape', [0.45, 0.5, 0.15, 1]], ['Beat', 'Old record', [0.55, 0.2, 0.7, 1]], ['Beat', 'Dusty loop', [0.35, 0.3, 0.4, 0.8]], ['Lead', 'A little age', [0.25, 0.15, 0.05, 0.8]], ['Ideas', 'Found in the attic', [0.9, 0.8, 0.9, 1]], ['Backing', 'Summer film', [0.4, 0.7, 0.1, 0.9]],
  ]),
  chop: table('timeMs wild jump length mix', [
    ['Ideas', 'Sixteenths', [125, 0.5, 0.35, 0.55, 1], 0.25], ['Ideas', 'Eighths', [250, 0.6, 0.2, 0.7, 1], 0.5], ['Lead', 'In the back', [250, 0.5, 0.3, 0.6, 0.35], 0.5], ['Ad-lib', 'Flute run', [125, 0.85, 0.7, 0.35, 1], 0.25], ['Ad-lib', 'Machine gun', [50, 0.2, 0, 0.6, 1]], ['Beat', 'Broken loop', [250, 0.8, 0, 0.9, 1], 0.5],
  ]),
  rattle: table('rateHz hard depth width', [
    ['Ideas', 'Rattlesnake', [18, 0.9, 1, 0]], ['Beat', 'Sixteenths', [8, 0.8, 1, 0], 0.25], ['Beat', 'Eighths', [4, 0.7, 0.9, 0], 0.5], ['Lead', 'Soft breathing', [2.5, 0, 0.6, 0]], ['Backing', 'Side to side', [2, 0.1, 0.9, 1], 1], ['Backing', 'Long waves', [0.5, 0, 0.5, 0.6], 2], ['Ad-lib', 'Growl', [44, 0.6, 0.9, 0]],
  ]),
  room: table('size decaySec close damping mix preMs lowCutHz duck', [
    ['Lead', 'Living room', [0.4, 0.6, 0.5, 0.45, 0.25, 0, 120, 0]], ['Lead', 'Close walls', [0.15, 0.3, 0.8, 0.5, 0.25, 0, 160, 0]], ['Lead', 'Wooden studio', [0.55, 0.9, 0.4, 0.6, 0.2, 8, 140, 0]], ['Rap', 'Booth with glass', [0.1, 0.25, 0.9, 0.3, 0.22, 0, 200, 0]], ['Rap', 'Empty kitchen', [0.3, 0.7, 0.6, 0.1, 0.24, 0, 180, 0]],
    ['Backing', 'Same room, further back', [0.5, 0.8, 0.3, 0.55, 0.45, 15, 160, 0]], ['Ad-lib', 'Next to the door', [0.7, 1.2, 0.2, 0.7, 0.6, 0, 250, 0.3]], ['Beat', 'Live drums', [0.6, 0.8, 0.7, 0.35, 0.22, 0, 90, 0]], ['Beat', 'Garage', [0.8, 1.4, 0.5, 0.15, 0.25, 0, 120, 0]], ['808', 'A little wood', [0.3, 0.4, 0.7, 0.8, 0.1, 0, 200, 0]], ['Ideas', 'Bathroom', [0.25, 1.6, 0.6, 0, 0.45, 0, 200, 0]],
  ]),
  plate: table('decaySec damping width mix preMs lowCutHz duck', [
    ['Lead', 'Classic plate', [1.8, 0.25, 1, 0.22, 15, 200, 0]], ['Lead', 'Waits for the voice', [2.2, 0.25, 1, 0.34, 25, 220, 0.8]], ['Lead', 'Bright and short', [1.0, 0.05, 1, 0.2, 10, 300, 0]], ['Lead', 'Soft ballad', [3, 0.4, 1, 0.24, 40, 180, 0.3]], ['Rap', 'Short plate', [0.7, 0.3, 0.8, 0.16, 20, 300, 0]], ['Rap', 'Only behind the line', [1.5, 0.35, 1, 0.3, 60, 300, 1]],
    ['Backing', 'Big bed', [2.6, 0.35, 1, 0.42, 20, 250, 0]], ['Ad-lib', 'Shiny tail', [3.5, 0, 1, 0.55, 30, 350, 0.5]], ['Beat', 'Snare plate', [1.1, 0.15, 1, 0.22, 0, 250, 0]], ['Beat', 'Dark plate', [1.4, 0.7, 0.9, 0.24, 0, 180, 0]], ['Ideas', 'Steel sky', [8, 0.1, 1, 0.6, 50, 400, 0]],
  ]),
  hall: table('size decaySec move damping mix preMs lowCutHz duck', [
    ['Lead', 'Concert hall', [0.6, 2.6, 0.3, 0.5, 0.18, 30, 160, 0]], ['Lead', 'Makes room for words', [0.7, 3, 0.35, 0.45, 0.32, 40, 200, 0.8]], ['Lead', 'Theatre', [0.3, 1.6, 0.2, 0.55, 0.2, 20, 160, 0]], ['Rap', 'Big but far', [0.5, 1.8, 0.2, 0.6, 0.14, 60, 250, 0.6]], ['Backing', 'Gospel church', [0.8, 4, 0.5, 0.35, 0.4, 25, 180, 0]], ['Backing', 'Warm cloud', [0.9, 5, 0.8, 0.75, 0.4, 10, 160, 0]],
    ['Ad-lib', 'Empty arena', [1, 5.5, 0.3, 0.4, 0.6, 70, 250, 0.4]], ['Beat', 'Behind the drums', [0.5, 1.8, 0.2, 0.5, 0.16, 0, 200, 0]], ['Ideas', 'Cathedral at night', [1, 9, 0.5, 0.5, 0.45, 50, 150, 0]], ['Ideas', 'Never comes back', [1, 15, 1, 0.3, 0.6, 0, 200, 0]],
  ]),
  spring: table('decaySec bounce damping mix preMs lowCutHz duck', [
    ['Lead', 'Old amplifier', [2.2, 0.6, 0.4, 0.3, 0, 150, 0]], ['Lead', 'Soul singer', [1.6, 0.4, 0.5, 0.22, 10, 200, 0]], ['Rap', 'Short boing', [0.9, 0.8, 0.3, 0.25, 0, 250, 0]], ['Backing', 'Surf', [3, 0.7, 0.2, 0.45, 0, 200, 0]], ['Ad-lib', 'Dub splash', [3.5, 1, 0.3, 0.65, 0, 250, 0.4]], ['Ad-lib', 'Dropped the box', [5, 0.95, 0, 0.6, 0, 120, 0]],
    ['Beat', 'Reggae snare', [1.8, 0.8, 0.35, 0.28, 0, 250, 0]], ['Beat', 'Dusty spring', [1.2, 0.5, 0.8, 0.25, 0, 150, 0]], ['Ideas', 'Long wire', [6, 0.9, 0.5, 0.6, 30, 200, 0]],
  ]),
  crush: table('bits rateHz tone mix smooth', [
    ['Ideas', 'First sampler', [12, 26000, 1, 1, 0]], ['Ad-lib', 'Game machine', [4, 8000, 1, 1, 0]], ['Ad-lib', 'Robot phone', [6, 5000, 0.8, 1, 1]], ['Rap', 'Gritty edge', [8, 16000, 0.9, 0.35, 0]], ['Lead', 'Just a texture', [10, 20000, 0.8, 0.3, 1]], ['Backing', 'Digital choir', [7, 11000, 0.8, 0.5, 1]],
    ['Beat', 'Old drum computer', [8, 22000, 1, 1, 0]], ['Beat', 'Crunchy hats', [12, 9000, 1, 0.6, 0]], ['808', 'Square bass', [3, 24000, 0.5, 0.6, 1]], ['Ideas', 'Falling apart', [3, 2500, 1, 1, 0]],
  ]),
  rotary: table('depth drive horn mix speed', [
    ['Lead', 'Slow church organ', [0.6, 0.25, 0.5, 1, 0]], ['Lead', 'A hint of it', [0.5, 0.1, 0.6, 0.4, 0]], ['Backing', 'Spinning choir', [0.8, 0.2, 0.5, 1, 1]], ['Ad-lib', 'Underwater', [1, 0.4, 0.2, 1, 1]], ['Ad-lib', 'Hot horn', [0.8, 0.8, 0.8, 1, 1]], ['Beat', 'Turning keys', [0.7, 0.3, 0.5, 0.8, 0]], ['Ideas', 'Parked', [0.6, 0.6, 0.5, 1, 2]],
  ]),
  ring: table('freqHz move spread mix moveHz kind', [
    ['Ideas', 'Old film robot', [30, 0, 0, 1, 0.5, 0]], ['Ideas', 'Broken bell', [440, 0.05, 0.3, 0.6, 0.4, 0]], ['Ad-lib', 'Alien speech', [180, 0.3, 0.2, 0.8, 0.7, 0]], ['Lead', 'Slow swirl', [1.2, 0, 0.6, 0.5, 0.5, 1]], ['Lead', 'Metal shadow', [620, 0.02, 0.4, 0.14, 0.2, 0]], ['Backing', 'Wide and strange', [6, 0, 1, 0.5, 0.5, 2]],
    ['Beat', 'Metal hats', [1800, 0.1, 0.5, 0.35, 0.3, 0]], ['Beat', 'Detuned loop', [45, 0, 0.3, 0.6, 0.5, 1]], ['808', 'Growl', [55, 0.1, 0, 0.35, 2, 0]], ['Ideas', 'Falling down the stairs', [300, 0.9, 0.5, 0.9, 0.25, 2]],
  ]),
  punch: table('attackDb bodyDb levelDb mix', [
    ['Ideas', 'At rest', [0, 0, 0, 1]], ['Beat', 'Drums jump out', [7, -2, -2, 1]], ['Beat', 'Tight and dry', [3, -12, 0, 1]], ['Beat', 'More room', [-2, 9, -2, 1]], ['Beat', 'Softer hits', [-8, 2, 1, 1]], ['808', 'Click first', [8, 0, -2, 1]], ['808', 'Long tail', [0, 8, -2, 1]], ['808', 'Short boom', [4, -14, 0, 1]],
    ['Rap', 'Hard consonants', [5, -3, -1, 1]], ['Lead', 'Less room around it', [0, -7, 1, 1]], ['Backing', 'No hard starts', [-7, 0, 0, 1]], ['Ad-lib', 'Spit it out', [10, -8, -1, 1]],
  ]),
  bands: table('lowAmt midAmt highAmt lift lowDb midDb highDb speed lowHz highHz mix', [
    ['Lead', 'Even voice', [0.3, 0.45, 0.35, 0.15, -1, -2, -1, 0.5, 200, 4000, 1]], ['Lead', 'Close and bright', [0.4, 0.5, 0.5, 0.4, -2, -3, 0, 0.5, 220, 3500, 1]], ['Lead', 'Only the boom', [0.7, 0, 0, 0, -4, 0, 0, 0.4, 250, 5000, 1]], ['Lead', 'Only the sharp part', [0, 0, 0.7, 0, 0, 0, -4, 0.8, 200, 4500, 1]],
    ['Rap', 'Radio', [0.6, 0.7, 0.6, 0.4, -2, -4, -2, 0.6, 180, 3500, 1]], ['Backing', 'Solid wall', [0.5, 0.8, 0.5, 0.3, -5, -5, -2, 0.4, 250, 4000, 1]], ['Ad-lib', 'Over the top', [1, 1, 1, 1, -7, -7, -5, 0.9, 160, 3000, 1]],
    ['Beat', 'Glue', [0.35, 0.25, 0.25, 0.05, -2, -1, -1, 0.35, 140, 3500, 1]], ['Beat', 'Loud and dense', [0.6, 0.5, 0.5, 0.5, -3, -3, -2, 0.6, 130, 3500, 1]], ['Beat', 'Half and half', [1, 1, 1, 0.9, -7, -7, -5, 0.8, 120, 2800, 0.35]], ['808', 'Steady bottom', [0.8, 0.2, 0, 0, -5, 0, 0, 0.3, 120, 3000, 1]],
  ]),
} satisfies Record<string, Setting[]>;
