// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import type { ImageSourcePropType } from 'react-native';

import type { UnitId } from '../effects';
import spots from '../generated/spots.json';

// The pictures of the units and presets. All of them are our own: art/ holds
// the programs that make them. A plate is a unit without what moves on it, and
// SPOTS says where those things go, as shares of the width of the picture.

export const FACE: Record<UnitId | 'tune', ImageSourcePropType> = {
  eq: require('../../assets/units/f_eq.webp'), comp: require('../../assets/units/f_comp.webp'), deess: require('../../assets/units/f_deess.webp'), gate: require('../../assets/units/f_gate.webp'), limit: require('../../assets/units/f_limit.webp'), space: require('../../assets/units/f_space.webp'), echo: require('../../assets/units/f_echo.webp'), motion: require('../../assets/units/f_motion.webp'), dirt: require('../../assets/units/f_dirt.webp'), heat: require('../../assets/units/f_heat.webp'), wide: require('../../assets/units/f_wide.webp'), tune: require('../../assets/units/f_tune.webp'),
  voice: require('../../assets/units/f_voice.webp'), muffle: require('../../assets/units/f_muffle.webp'), smash: require('../../assets/units/f_smash.webp'), shimmer: require('../../assets/units/f_shimmer.webp'), stack: require('../../assets/units/f_stack.webp'), rattle: require('../../assets/units/f_rattle.webp'), chop: require('../../assets/units/f_chop.webp'), backwards: require('../../assets/units/f_backwards.webp'), lofi: require('../../assets/units/f_lofi.webp'),
  pingpong: require('../../assets/units/f_pingpong.webp'), tape: require('../../assets/units/f_tape.webp'), slap: require('../../assets/units/f_slap.webp'), twin: require('../../assets/units/f_twin.webp'), taps: require('../../assets/units/f_taps.webp'), drift: require('../../assets/units/f_drift.webp'),
  room: require('../../assets/units/f_room.webp'), plate: require('../../assets/units/f_plate.webp'), hall: require('../../assets/units/f_hall.webp'), spring: require('../../assets/units/f_spring.webp'), crush: require('../../assets/units/f_crush.webp'), rotary: require('../../assets/units/f_rotary.webp'), ring: require('../../assets/units/f_ring.webp'), punch: require('../../assets/units/f_punch.webp'), bands: require('../../assets/units/f_bands.webp'),
};
export const PLATE: Record<UnitId, ImageSourcePropType> = {
  eq: require('../../assets/units/p_eq.webp'), comp: require('../../assets/units/p_comp.webp'), deess: require('../../assets/units/p_deess.webp'), gate: require('../../assets/units/p_gate.webp'), limit: require('../../assets/units/p_limit.webp'), space: require('../../assets/units/p_space.webp'), echo: require('../../assets/units/p_echo.webp'), motion: require('../../assets/units/p_motion.webp'), dirt: require('../../assets/units/p_dirt.webp'), heat: require('../../assets/units/p_heat.webp'), wide: require('../../assets/units/p_wide.webp'),
  voice: require('../../assets/units/p_voice.webp'), muffle: require('../../assets/units/p_muffle.webp'), smash: require('../../assets/units/p_smash.webp'), shimmer: require('../../assets/units/p_shimmer.webp'), stack: require('../../assets/units/p_stack.webp'), rattle: require('../../assets/units/p_rattle.webp'), chop: require('../../assets/units/p_chop.webp'), backwards: require('../../assets/units/p_backwards.webp'), lofi: require('../../assets/units/p_lofi.webp'),
  pingpong: require('../../assets/units/p_pingpong.webp'), tape: require('../../assets/units/p_tape.webp'), slap: require('../../assets/units/p_slap.webp'), twin: require('../../assets/units/p_twin.webp'), taps: require('../../assets/units/p_taps.webp'), drift: require('../../assets/units/p_drift.webp'),
  room: require('../../assets/units/p_room.webp'), plate: require('../../assets/units/p_plate.webp'), hall: require('../../assets/units/p_hall.webp'), spring: require('../../assets/units/p_spring.webp'), crush: require('../../assets/units/p_crush.webp'), rotary: require('../../assets/units/p_rotary.webp'), ring: require('../../assets/units/p_ring.webp'), punch: require('../../assets/units/p_punch.webp'), bands: require('../../assets/units/p_bands.webp'),
};
export const GLOW: Partial<Record<UnitId, ImageSourcePropType>> = { heat: require('../../assets/units/g_heat.webp'), space: require('../../assets/units/g_space.webp') };
export const REEL: ImageSourcePropType = require('../../assets/units/s_reel.webp');
export const HORN: ImageSourcePropType = require('../../assets/units/s_horn.webp');
export const DRUM: ImageSourcePropType = require('../../assets/units/s_drum.webp');
export const HUB: ImageSourcePropType = require('../../assets/units/s_hub.webp');
export const FADER: ImageSourcePropType = require('../../assets/units/s_fader.webp');
const COVERS: Record<string, ImageSourcePropType> = {
  lead: require('../../assets/units/c_lead.webp'), warm: require('../../assets/units/c_warm.webp'), radio: require('../../assets/units/c_radio.webp'), hook: require('../../assets/units/c_hook.webp'), dark: require('../../assets/units/c_dark.webp'), adlib: require('../../assets/units/c_adlib.webp'), afro: require('../../assets/units/c_afro.webp'), rap: require('../../assets/units/c_rap.webp'),
  choir: require('../../assets/units/c_choir.webp'), airy: require('../../assets/units/c_airy.webp'), phone: require('../../assets/units/c_phone.webp'), stadium: require('../../assets/units/c_stadium.webp'), tape: require('../../assets/units/c_tape.webp'), under: require('../../assets/units/c_under.webp'), mega: require('../../assets/units/c_mega.webp'), night: require('../../assets/units/c_night.webp'),
  blown: require('../../assets/units/c_blown.webp'), whisper: require('../../assets/units/c_whisper.webp'), robot: require('../../assets/units/c_robot.webp'), muffled: require('../../assets/units/c_muffled.webp'), tent: require('../../assets/units/c_tent.webp'), aurora: require('../../assets/units/c_aurora.webp'), clock: require('../../assets/units/c_clock.webp'), dice: require('../../assets/units/c_dice.webp'), desert: require('../../assets/units/c_desert.webp'), balloon: require('../../assets/units/c_balloon.webp'),
  trophy: require('../../assets/units/c_trophy.webp'), mug: require('../../assets/units/c_mug.webp'), lantern: require('../../assets/units/c_lantern.webp'), bulb: require('../../assets/units/c_bulb.webp'), bell: require('../../assets/units/c_bell.webp'), oranges: require('../../assets/units/c_oranges.webp'),
  plates: require('../../assets/units/c_plates.webp'), organ: require('../../assets/units/c_organ.webp'), springs: require('../../assets/units/c_springs.webp'), kettle: require('../../assets/units/c_kettle.webp'), joystick: require('../../assets/units/c_joystick.webp'), top: require('../../assets/units/c_top.webp'),
  bongos: require('../../assets/units/c_bongos.webp'), bulbs: require('../../assets/units/c_bulbs.webp'), cactus: require('../../assets/units/c_cactus.webp'), chess: require('../../assets/units/c_chess.webp'), neon: require('../../assets/units/c_neon.webp'), hoop: require('../../assets/units/c_hoop.webp'),
  cans: require('../../assets/units/c_cans.webp'), vases: require('../../assets/units/c_vases.webp'), lava: require('../../assets/units/c_lava.webp'), vinyl: require('../../assets/units/c_vinyl.webp'), bubbles: require('../../assets/units/c_bubbles.webp'), rocket: require('../../assets/units/c_rocket.webp'),
  cherries: require('../../assets/units/c_cherries.webp'), disco: require('../../assets/units/c_disco.webp'), stairs: require('../../assets/units/c_stairs.webp'), mushrooms: require('../../assets/units/c_mushrooms.webp'), columns: require('../../assets/units/c_columns.webp'), stones: require('../../assets/units/c_stones.webp'),
  pins: require('../../assets/units/c_pins.webp'), pingball: require('../../assets/units/c_pingball.webp'), plane: require('../../assets/units/c_plane.webp'), lighthouse: require('../../assets/units/c_lighthouse.webp'), cups: require('../../assets/units/c_cups.webp'), ripple: require('../../assets/units/c_ripple.webp'),
  dominoes: require('../../assets/units/c_dominoes.webp'), hourglass: require('../../assets/units/c_hourglass.webp'), planet: require('../../assets/units/c_planet.webp'), crystals: require('../../assets/units/c_crystals.webp'), monster: require('../../assets/units/c_monster.webp'), cubes: require('../../assets/units/c_cubes.webp'),
};
export const coverOf = (name: string): ImageSourcePropType => COVERS[name] ?? COVERS.lead;

type At = [number, number];
export interface Spots {
  tall: number;
  knob?: { at: At; r: number; a: number; b: number; w: number; color: string }[];
  ring?: { at: At; r: number; l: number; n: number; color: string }[];
  lamp?: { at: At; r: number; color: string }[];
  bar?: { at: At; w: number; h: number; color: string }[];
  fader?: { at: At; h: number }[];
  reel?: { at: At; r: number }[];
  needle?: { at: At; r: number; a: number }[];
  screen?: { at: At; w: number; h: number }[];
  scope?: { at: At; r: number }[];
  ball?: { at: At; w: number; r: number }[];
}
export const SPOTS = spots as unknown as Record<UnitId, Spots>;
export const TALL = 0.8058;
