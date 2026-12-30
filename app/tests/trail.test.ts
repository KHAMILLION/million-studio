// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Screen } from '../src/nav.ts';
import { forget, goTo, keep, placeName, recall, ROOT, step, type Place } from '../src/trail.ts';

const at = (x: Partial<Place>): Place => ({ ...ROOT, ...x });
const TRACKS = at({}), LYRICS = at({ tab: 'lyrics' }), HOME = at({ tab: 'advanced' }), PLUGINS = at({ tab: 'advanced', page: 'routing' }), EFFECTS = at({ panel: 'effects' }), CHAIN = at({ panel: 'effects', rack: 'chain', unit: 'a' }), ADD = at({ panel: 'effects', rack: 'add' }), MIXER = at({ mixer: true });
const walk = (...way: Place[]) => { let trail: Place[] = []; for (let i = 1; i < way.length; i++) trail = step(trail, way[i - 1], way[i]).trail; return trail; };

test('back from an effect that was opened in Advanced goes to the list it was opened from, and then on', () => {
  assert.deepEqual(walk(TRACKS, HOME, PLUGINS, CHAIN), [TRACKS, HOME, PLUGINS]);
  assert.deepEqual(walk(TRACKS, EFFECTS, CHAIN), [TRACKS, EFFECTS]); assert.deepEqual(walk(TRACKS, MIXER, EFFECTS), [TRACKS, MIXER]); assert.deepEqual(walk(TRACKS, LYRICS, HOME), [TRACKS, LYRICS]);
});
test('going to a place that is on the way back shortens it, and the tracks are where it ends', () => {
  assert.deepEqual(walk(TRACKS, HOME, PLUGINS, HOME), [TRACKS]); assert.deepEqual(walk(TRACKS, HOME, PLUGINS, CHAIN, TRACKS), []); assert.deepEqual(walk(TRACKS, LYRICS, HOME, LYRICS), [TRACKS]);
});
test('a list something was picked from, and an emptied chain, are not come back to', () => {
  assert.deepEqual(walk(TRACKS, EFFECTS, ADD, CHAIN), [TRACKS, EFFECTS]); assert.deepEqual(walk(TRACKS, EFFECTS, CHAIN, ADD, CHAIN), [TRACKS, EFFECTS]); assert.deepEqual(walk(TRACKS, HOME, PLUGINS, CHAIN, EFFECTS), [TRACKS, HOME, PLUGINS]);
});
test('the pages of Settings are one place, and so are the effects of a chain', () => {
  const song = at({ tab: 'settings' }), engine = at({ tab: 'settings', page: 'engine' }); assert.deepEqual(walk(TRACKS, song, engine), [TRACKS]);
  assert.deepEqual(walk(TRACKS, song, engine, CHAIN), [TRACKS, engine]); assert.deepEqual(walk(TRACKS, EFFECTS, CHAIN, { ...CHAIN, unit: 'b' }), [TRACKS, EFFECTS]);
});
test('outside the studio every screen goes back to the one before, without circles', () => {
  const walkOut = (...way: Screen[]) => way.reduce<Screen[]>(goTo, []).map((x) => x.name).join(' '), song: Screen = { name: 'song', id: 'a' };
  assert.equal(walkOut({ name: 'create' }, { name: 'songs' }, song, { name: 'studio' }), 'create songs song studio'); assert.equal(walkOut({ name: 'create' }, { name: 'songs' }, { name: 'create' }, { name: 'songs' }), 'create songs');
  assert.equal(walkOut({ name: 'songs' }, song, { name: 'studio' }, song, { name: 'studio' }), 'songs song studio'); assert.equal(walkOut({ name: 'create' }, { name: 'create' }), 'create');
});
test('what a screen looked like is kept until it is entered anew', () => {
  const name = placeName(PLUGINS); keep(`${name}group`, 'EQ'); keep(`${placeName(HOME)}find`, 'echo'); assert.equal(recall(`${name}group`), 'EQ');
  assert.equal(step([], HOME, PLUGINS).fresh, true); assert.equal(step([TRACKS, HOME, PLUGINS], CHAIN, PLUGINS).fresh, false); forget(name); assert.equal(recall(`${name}group`), undefined); assert.equal(recall(`${placeName(HOME)}find`), 'echo');
});
