// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import type { Asset, AudioClip, Effect, Project, Track } from './format.ts';
import { newId, newTrack } from './format.ts';

// Editing steps, kept apart from the screen so they can be tested alone.
// Each returns a new project and leaves the old one untouched, which is what
// will make undo cheap later.

export const VOCAL_TRACK = 'Vocal';

/** A starting chain with ordinary, gentle settings. */
export function vocalEffects(): Effect[] {
  const fx = (type: string, params: Record<string, number>): Effect => ({ id: newId('fx'), type, version: 1, enabled: false, params });
  return [
    fx('million.eq', { lowCutHz: 90, lowGainDb: -1, midHz: 3000, midGainDb: 3, midQ: 0.9, highGainDb: 2 }),
    fx('million.compressor', { thresholdDb: -20, ratio: 3, attackMs: 8, releaseMs: 120, makeupDb: 4 }),
    fx('million.delay', { timeMs: 320, feedback: 0.25, mix: 0.18 }),
    fx('million.reverb', { decaySec: 1.6, damping: 0.4, mix: 0.22 }),
  ];
}

export function addImport(p: Project, asset: Asset): Project {
  const track = newTrack(asset.name.replace(/\.[^.]+$/, '') || 'Beat');
  track.clips.push(clip(asset, 0, 0, asset.frames));
  return { ...p, assets: [...p.assets, asset], tracks: [...p.tracks, track] };
}

/**
 * Places a take so it lines up with what the singer heard. The microphone
 * signal arrives `delayMs` late, so that much is skipped at its start.
 */
export function addTake(p: Project, asset: Asset, startFrame: number, delayMs: number): Project {
  const skip = Math.min(Math.max(0, Math.round((delayMs * p.sampleRate) / 1000)), asset.frames);
  const existing = p.tracks.find((t) => t.name === VOCAL_TRACK && t.type === 'audio');
  const track: Track = existing ?? { ...newTrack(VOCAL_TRACK), effects: vocalEffects() };
  // Earlier takes stay in the project's audio folder; the newest one plays.
  const next = { ...track, clips: [clip(asset, startFrame, skip, asset.frames - skip)] };
  return {
    ...p, assets: [...p.assets, asset],
    tracks: existing ? p.tracks.map((t) => (t === existing ? next : t)) : [...p.tracks, next],
  };
}

/** Moves the vocal by a few milliseconds. Positive means later. */
export function nudgeVocal(p: Project, ms: number): Project {
  const shift = Math.round((ms * p.sampleRate) / 1000);
  return mapVocal(p, (t) => ({
    ...t,
    clips: t.clips.map((c) => {
      if (c.type !== 'audio') return c;
      const asset = p.assets.find((a) => a.id === c.asset)!;
      const end = c.sourceStartFrame + c.lengthFrames;
      // Later: use less of the skipped start. When none is left, move the clip.
      const source = Math.min(Math.max(0, c.sourceStartFrame - shift), asset.frames);
      const start = c.startFrame + (shift - (c.sourceStartFrame - source));
      return { ...c, startFrame: Math.max(0, start), sourceStartFrame: source, lengthFrames: Math.max(0, end - source) };
    }),
  }));
}

export function setVocalEffect(p: Project, index: number, enabled: boolean): Project {
  return mapVocal(p, (t) => ({ ...t, effects: t.effects.map((e, i) => (i === index ? { ...e, enabled } : e)) }));
}

export const setTrackGain = (p: Project, id: string, gainDb: number): Project => ({
  ...p, tracks: p.tracks.map((t) => (t.id === id ? { ...t, gainDb } : t)),
});

export const vocalIndex = (p: Project) => p.tracks.findIndex((t) => t.name === VOCAL_TRACK && t.type === 'audio');

const mapVocal = (p: Project, f: (t: Track) => Track): Project => ({
  ...p, tracks: p.tracks.map((t, i) => (i === vocalIndex(p) ? f(t) : t)),
});

function clip(asset: Asset, startFrame: number, sourceStartFrame: number, lengthFrames: number): AudioClip {
  return { id: newId('c'), type: 'audio', asset: asset.id, startFrame, sourceStartFrame, lengthFrames, gainDb: 0, fadeInFrames: 0, fadeOutFrames: 0 };
}

export function songLength(p: Project): number {
  return Math.max(0, ...p.tracks.flatMap((t) => t.clips.map((c) => (c.type === 'audio' ? c.startFrame + c.lengthFrames : 0))));
}
