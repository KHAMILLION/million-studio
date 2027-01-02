// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { version } from '../package.json';
import { Asset as BundledFile } from 'expo-asset';

import { READY_BLOCKS, putBlocks } from './moves';
import { settleBlocks } from './blocks';
import { addFix, addTrack, moveRegion, setRegion, addImport, addRounds, addTake, regions, silentPart, treatRegion, UNTREATED, songLength, vocalIndex } from './edit';
import { addEffect, applyPreset, freshParams, paramsFor, MOST_UNITS, PRESETS, UNITS } from './effects';
import { BEATS, beatNotes, helpText, KITS, newPart, NO_HELP, noteText, partFrames, patchText, readyIns } from './parts';
import { engine, WARP_KINDS, LEVELS, suggestedLevel, type Level, type Status } from './engine';
import { createProject, engineEffects, FADE_SHAPES, newTrack, toEngineSong, type Project } from './format';
import { MOVES, voiceOf } from './ready';
import { engineLanes, setPoints } from './lanes';
import { player } from './player';
import { addGroup, addShared } from './routes';
import { masterChain, setFinish, suiteFrom, SUITES } from './master';
import { hitsOf, hitText, NEW_KEYS } from './keys';
import { SOUNDS } from './sounds';
import { TIME_KINDS } from './timefx';
import { changeTune, NOTES, notesOf, readNotes, setKey, sungUri, tuneText } from './tune';
import { assetUri, findNotes, beginTake, coverUri, deleteFile, deleteProject, setCover, exportFile, newAudioFile, openProject, saveProject, backupFile, openBackup, packSongs, sizeOf } from './storage';

// The feasibility test. It drives the same code as the buttons on the screen:
// import, play, record, save, reopen, export. Pass marks were fixed before
// testing began; see docs/STATUS.md.

export interface Check { name: string; pass: boolean; detail: string }
export interface Report { app: string; when: string; phone: unknown; level: Level; seconds: number; checks: Check[]; passed: boolean }

const TEST_BEAT_BPM = 120;
const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
const percent = (x: number) => `${Math.round(x * 100)}%`;

/** A song with a made singer in it, for the pictures of the automatic test. */
export async function voiceSong(): Promise<Project> {
  const p = createProject('Test voice'), target = newAudioFile(p), [file] = await BundledFile.loadAsync(require('../assets/test-voice.mp3'));
  const r = await engine.importAudio(file.localUri ?? file.uri, target.uri), song = addImport(p, { id: target.id, file: target.file, kind: 'import', name: 'Test voice', channels: r.channels, frames: r.frames, sampleRate: 48000 }, 'voice');
  await saveProject(song);
  return song;
}

export async function runSelfTest(options: { seconds: number; level?: Level; onStep?: (s: string) => void }): Promise<Report> {
  const phone = engine.deviceInfo();
  const level = options.level ?? suggestedLevel(phone);
  const checks: Check[] = [];
  let project: Project = createProject('Self test');

  const check = async (name: string, body: () => Promise<{ pass: boolean; detail: string }>) => {
    options.onStep?.(name);
    // Read by the automatic test when something never comes to an end.
    console.log(`MILLION_CHECK ${name}`);
    const begun = Date.now(), limit = 120000 + options.seconds * 2000;
    try { checks.push({ name, ...(await Promise.race([body(), wait(limit).then(() => { throw new Error('This did not come to an end'); })])) }); }
    catch (e) { checks.push({ name, pass: false, detail: e instanceof Error ? e.message : String(e) }); }
    finally { await engine.stop(); }
    console.log(`MILLION_CHECK done after ${((Date.now() - begun) / 1000).toFixed(1)} s: ${checks[checks.length - 1].pass}, ${checks[checks.length - 1].detail}`);
  };
  const load = (p: Project) => engine.setSong(toEngineSong(p, assetUri(p)).song);
  const playFor = async (seconds: number, during?: () => void): Promise<Status> => {
    const loops = Math.max(1, seconds * 1000);
    await engine.play(0);
    await wait(Math.min(1000, loops / 2));
    during?.();
    const until = Date.now() + loops;
    let s = engine.status(), missed = 0, xruns = 0, worst = s.load95, peak = 0;
    while (Date.now() < until) {
      await wait(200);
      s = engine.status();
      peak = Math.max(peak, s.outputPeak);
      worst = Math.max(worst, s.load95);
      if (s.state === 'ended') { missed += s.missedFrames; xruns += s.xruns; await engine.stop(); await engine.play(0); }
      if (s.state === 'deviceLost') throw new Error('The audio device disappeared');
      if (s.interrupted) throw new Error('Another app or a call took over the sound. Please run the test again.');
    }
    return { ...s, missedFrames: s.missedFrames + missed, xruns: s.xruns + xruns, load95: worst, outputPeak: peak };
  };
  const describe = (s: Status) => `${s.missedFrames} missed frames, ${s.xruns} system dropouts, load ${percent(s.load95)}, ${s.api}, burst ${s.burst}, buffer ${s.buffer}`;

  await player().close();
  await engine.setLevel(level);
  engine.setLoop(0, 0);
  engine.setInputDevice(0);
  engine.exportBegin(); // forgets an export that was cancelled earlier

  const bring = async (module: number) => {
    const [file] = await BundledFile.loadAsync(module);
    const target = newAudioFile(project);
    return { target, r: await engine.importAudio(file.localUri ?? file.uri, target.uri) };
  };
  let beatUri = '';

  // Each file holds the same eight seconds of music, so decoding is judged by
  // content: the sound must match, not just the length.
  await check('Import an MP3 beat', async () => {
    const { target, r } = await bring(require('../assets/test-beat.mp3'));
    beatUri = target.uri;
    project = addImport(project, { id: target.id, file: target.file, kind: 'import', name: 'Test beat', channels: r.channels, frames: r.frames, sampleRate: 48000 });
    const s = r.frames / 48000;
    return { pass: Math.abs(s - 8) < 0.05 && r.decoder === 'mp3', detail: `${s.toFixed(3)} seconds, ${r.channels} channels, our own ${r.decoder} decoder` };
  });
  for (const [name, module] of [['Import an M4A beat', require('../assets/test-beat-aac.m4a')], ['Take the sound out of a video', require('../assets/test-video.mp4')]] as const)
    await check(name, async () => {
      const { target, r } = await bring(module);
      const a = await engine.alignAudio(beatUri, target.uri);
      return { pass: a.match > 0.95 && Math.abs(a.framesA - a.framesB) < 7200, detail: `Same music as the MP3: ${percent(a.match)}, starts ${(a.lagFrames / 48).toFixed(1)} ms later, decoder: ${r.decoder}` };
    });

  const most = LEVELS[level].tracks;
  await check(`Play ${most} tracks at once`, async () => {
    const beat = project.tracks[0];
    await load({ ...project, tracks: Array.from({ length: most }, (_, i) => ({ ...beat, id: `t${i}`, gainDb: -24 })) });
    const s = await playFor(options.seconds);
    return { pass: s.missedFrames === 0 && s.xruns <= 1 && s.outputPeak > 0.01, detail: describe(s) };
  });

  await check('Find the tempo of a beat', async () => {
    const t = await engine.tempo(beatUri);
    return { pass: Math.abs(t.bpm - TEST_BEAT_BPM) < 0.2, detail: `${t.bpm} BPM, expected ${TEST_BEAT_BPM}, clarity ${percent(t.clarity)}` };
  });

  await check('Repeat a part without a gap', async () => {
    await load(project);
    engine.setLoop(48000, 72000);
    await engine.play(0);
    await wait(4000);
    const s = engine.status();
    engine.setLoop(0, 0);
    return { pass: s.state === 'playing' && s.position >= 48000 && s.position < 72000 && s.missedFrames === 0, detail: `Half a second repeated for three seconds, ${s.missedFrames} missed frames` };
  });

  await check('Sound survives a frozen screen', async () => {
    const s = await playFor(3, () => { const end = Date.now() + 2000; while (Date.now() < end); });
    return { pass: s.missedFrames === 0 && s.xruns <= 1, detail: `Screen blocked for 2 seconds: ${describe(s)}` };
  });

  await check('Record while playing', async () => {
    await load(project);
    const target = newAudioFile(project);
    await engine.record(target.uri, 0);
    const seconds = Math.min(6, options.seconds);
    await wait(seconds * 1000);
    const live = engine.status();
    const take = await engine.stop();
    if (!take.ok) throw new Error(take.error);
    const file = await engine.inspectWav(target.uri);
    project = addTake(project, { id: target.id, file: target.file, kind: 'recording', name: 'Take', channels: 1, frames: take.frames, sampleRate: 48000 }, take.startFrame, Math.max(0, take.delayMs));
    return {
      pass: take.lostFrames === 0 && live.missedFrames === 0 && file.frames === take.frames && take.frames > (seconds - 1) * 48000,
      detail: `${(take.frames / 48000).toFixed(2)} seconds, ${file.bits}-bit, ${take.lostFrames} lost frames, system delay estimate ${take.delayMs < 0 ? 'unknown' : `${take.delayMs.toFixed(1)} ms`}`,
    };
  });

  await check('Save, close and reopen the project', async () => {
    await saveProject(project);
    const { project: again, warnings } = await openProject(project.id);
    const same = JSON.stringify({ ...again, modifiedAt: '' }) === JSON.stringify({ ...project, modifiedAt: '' });
    project = again;
    await load(again);
    const s = await playFor(2);
    return { pass: same && !warnings.length && s.outputPeak > 0.01, detail: `${again.tracks.length} tracks, ${again.assets.length} audio files, plays after reopening` };
  });

  await check('Rescue a take after a crash', async () => {
    const lost = newAudioFile(project);
    await load(project);
    await beginTake(project, { id: lost.id, file: lost.file, startFrame: 0 });
    await engine.record(lost.uri, 0);
    await wait(2500);
    await engine.stop(); // the app never hears about the take, as after a crash
    const { project: again, warnings } = await openProject(project.id);
    const back = again.assets.find((a) => a.file === lost.file);
    const { warnings: second } = await openProject(project.id);
    return { pass: !!back && back.frames > 48000 && warnings.length === 1 && second.length === 0, detail: back ? `${(back.frames / 48000).toFixed(1)} seconds put back into the project` : 'The take was not found again' };
  });

  await check('Play with a preset on each of eight voices', async () => {
    const at = vocalIndex(project);
    if (at < 0) throw new Error('There is no recording to test with');
    // Eight tracks, each with a full chain: heavier than a real song.
    const vocal = applyPreset(project, project.tracks[at].id, PRESETS[0]).tracks[at];
    await load({ ...project, tracks: Array.from({ length: 8 }, (_, i) => ({ ...vocal, id: `t${i}` })) });
    const s = await playFor(Math.min(options.seconds, 60));
    return { pass: s.missedFrames === 0 && s.load95 < 0.7, detail: `${8 * vocal.effects.length} effects running: ${describe(s)} (limit 70%)` };
  });

  await check('Lines, groups, a shared echo, and making room for another track', async () => {
    const beat = project.tracks[0].id, line = [{ frame: 0, value: 0, curve: 'hold' as const }, { frame: 48000, value: -60, curve: 'hold' as const }, { frame: 96000, value: 0, curve: 'hold' as const }];
    let p = setPoints(project, beat, 'gainDb', line);
    // The voice stays out of it, so only the line is heard.
    p = { ...p, tracks: p.tracks.map((t, i) => (i ? { ...t, mute: true } : t)) };
    const g = addGroup(p, beat)!; p = g.project;
    p = { ...p, tracks: p.tracks.map((t) => (t.id === g.id ? { ...t, gainDb: -6 } : t)) };
    const out = exportFile(p), song = toEngineSong(p, assetUri(p)).song;
    await engine.exportWav(song, out.uri, 24);
    const peaks = await Promise.all([[4800, 40000], [52000, 40000], [100000, 40000]].map(([from, long]) => engine.peakBetween(out.uri, from, long)));
    deleteFile(out.uri);
    // The same while it plays: other lines, other ways and another ear, all without a stop.
    p = addShared(p, 'echo', beat)!.project; p = addEffect(p, beat, UNITS.find((x) => x.id === 'comp')!)!.project;
    await load(p); await engine.play(0); await wait(700);
    const ok = [engine.setLanes(0, [{ target: 'gain', points: '0,-3,0;' }]), engine.setRoute(0, -1, []), engine.setKey(0, p.tracks[0].effects.length - 1, 1), engine.holdKnob(0, 'gain'), engine.setTrackGain(0, 0.5), engine.holdKnob(0, ''),
      // Lines of the whole song, a share before the volume, and a way that leads nowhere.
      engine.setLanes(-1, [{ target: 'gain', points: '0,-3,0;' }]), engine.holdKnob(-1, 'gain'), engine.holdKnob(-1, ''), engine.setRoute(0, -2, [{ to: p.tracks.length - 1, gain: 0.5, before: true }]), engine.setRoute(0, -1, []), engine.setLanes(-1, [])];
    await wait(900);
    const s = engine.status(); await engine.stop();
    return { pass: peaks[0] > 0.02 && peaks[1] < 0.0005 && peaks[2] > 0.02 && ok.every(Boolean) && s.missedFrames === 0 && s.state === 'playing', detail: `Loud, silent, loud: ${peaks.map((x) => x.toFixed(4)).join(', ')}. Changed live: ${ok.filter(Boolean).length} of ${ok.length}, ${s.missedFrames} missed frames` };
  });

  await check('Sing one line again', async () => {
    const at = vocalIndex(project), t = project.tracks[at], c = t.clips.find((x) => x.type === 'audio')!, from = c.type === 'audio' ? c.startFrame + 48000 : 0, part = { start: from, end: from + 48000 }, target = newAudioFile(project);
    await load(silentPart(project, t.id, part.start, part.end));
    await engine.record(target.uri, 0);
    await wait(3400);
    const take = await engine.stop(), again = addFix(project, { id: target.id, file: target.file, kind: 'recording', name: 'Line', channels: 1, frames: take.frames, sampleRate: 48000 }, take.startFrame, part, Math.max(0, take.delayMs), t.id);
    const mine = again.tracks[at].clips.filter((x) => x.type === 'audio' && x.asset === target.id);
    await load(again); await engine.play(0); await wait(500); const s = engine.status(); await engine.stop();
    const one = mine[0]?.type === 'audio' ? mine[0] : null;
    return { pass: mine.length === 1 && !!one && Math.abs(one.startFrame - part.start) <= 240 && Math.abs(one.startFrame + one.lengthFrames - part.end) <= 240 && s.state === 'playing', detail: one ? `New from ${(one.startFrame / 48000).toFixed(3)} to ${((one.startFrame + one.lengthFrames) / 48000).toFixed(3)} seconds, the rest is as it was` : 'The line was not found' };
  });

  await check('Google Drive: ready to be asked', async () => {
    const files = await engine.filesIn(assetUri(project)(project.assets[0]).split('/audio/')[0]), net = engine.network();
    // Nobody is signed in here, so the answer has to be a clear no and never a hanging app.
    const said = await Promise.race([engine.cloudCall('nobody@example.com', 'GET', '/drive/v3/files').then(() => 'It answered', (e) => String(e instanceof Error ? e.message : e)), wait(15000).then(() => 'No answer in 15 seconds')]);
    return { pass: Object.keys(files).length >= project.assets.length && said !== 'No answer in 15 seconds' && said !== 'It answered', detail: `${Object.keys(files).length} files of this song, network: ${net}. Without an account: ${said.slice(0, 160)}` };
  });

  await check('Every Milli effect, and another preset without a gap', async () => {
    const id = project.tracks[0].id; let full = addTrack(project, newTrack('More', 'audio'));
    // A track holds twelve, so the others go onto the next ones.
    UNITS.forEach((x, i) => { full = addEffect(full, [id, full.tracks[1].id, full.tracks[full.tracks.length - 1].id][Math.floor(i / MOST_UNITS)], x)!.project; });
    await load(full);
    await engine.play(0); await wait(900);
    const comp = UNITS.findIndex((x) => x.id === 'comp');
    engine.watchEffect(0, comp); await wait(300);
    const seen = engine.seen(), ok: boolean[] = [];
    for (const x of PRESETS) { ok.push(await engine.setEffects(0, engineEffects(applyPreset(project, id, x).tracks[0]), [])); await wait(120); }
    await wait(300);
    const s = engine.status(), cost = await Promise.all(UNITS.map(async (x) => [x.name, await engine.effectCost(x.type)] as const)), top = [...cost].sort((a, b) => b[1] - a[1])[0];
    engine.watchEffect(-2, -1); await engine.stop();
    return { pass: ok.every(Boolean) && s.missedFrames === 0 && s.state === 'playing' && seen.peak > 0.001 && cost.every(([, x]) => x > 0 && x < 0.5), detail: `${UNITS.length} effects on three tracks, then ${PRESETS.length} presets one after the other, ${s.missedFrames} missed frames. The heaviest is ${top[0]} with ${(top[1] * 100).toFixed(1)}% of one core` };
  });

  await check('Follow a finger while playing, and measure the level', async () => {
    await load(project);
    engine.setMeter(-1);
    await engine.play(0);
    await wait(1200);
    const l = engine.levels(), from = engine.status().position;
    await engine.scrubReady(from); await engine.scrubStart(from);
    // Twice as fast as the song for a second and a half, then back again.
    const begun = Date.now();
    for (let ms = 0; ms < 1500; ms = Date.now() - begun) { engine.scrubTo(from + ms * 96); await wait(16); }
    const far = engine.status().position, turned = Date.now();
    for (let ms = 0; ms < 1000; ms = Date.now() - turned) { engine.scrubTo(from + 144000 - ms * 96); await wait(16); }
    await wait(150);
    const back = engine.status().position;
    await engine.play(back);
    await wait(700);
    const on = engine.status();
    await engine.stop();
    return { pass: Math.max(l.left, l.right) > 0.01 && l.loudness > -60 && far - from > 72000 && far - back > 36000 && on.state === 'playing' && on.position > back, detail: `Level ${(20 * Math.log10(Math.max(l.left, l.right, 1e-6))).toFixed(1)} dB, ${l.loudness.toFixed(1)} LUFS. Followed ${((far - from) / 48000).toFixed(1)} seconds forwards and ${((far - back) / 48000).toFixed(1)} back` };
  });

  await check('Export the song as WAV', async () => {
    const out = exportFile(project), begin = Date.now();
    const r = await engine.exportWav(toEngineSong(project, assetUri(project)).song, out.uri, 16);
    const file = await engine.inspectWav(out.uri), seconds = (Date.now() - begin) / 1000;
    return {
      pass: file.frames >= songLength(project) && file.channels === 2 && file.bits === 16 && r.peak > 0.01,
      detail: `${(file.frames / 48000).toFixed(1)} seconds exported in ${seconds.toFixed(1)} seconds`,
    };
  });

  await check('Export the song as M4A and read it back', async () => {
    const song = toEngineSong(project, assetUri(project)).song, wav = exportFile(project), m4a = exportFile(project, 'm4a');
    await engine.exportWav(song, wav.uri, 16);
    const e = await engine.encodeM4a(wav.uri, m4a.uri);
    const back = newAudioFile(project);
    await engine.importAudio(m4a.uri, back.uri);
    const a = await engine.alignAudio(wav.uri, back.uri);
    deleteFile(m4a.uri);
    return { pass: a.match > 0.95 && Math.abs(a.framesA - a.framesB) < 7200, detail: `Same music as the WAV: ${percent(a.match)}, starts ${(a.lagFrames / 48).toFixed(1)} ms later, ${Math.round(e.bytes / 1024)} KB, encoder: ${e.encoder}` };
  });

  await check('Export the song as MP3 and read it back', async () => {
    const wav = exportFile(project), mp3 = exportFile(project, 'mp3'), begin = Date.now();
    await engine.exportWav(toEngineSong(project, assetUri(project)).song, wav.uri, 24);
    const e = await engine.encodeMp3(wav.uri, mp3.uri, 320, project.title), seconds = (Date.now() - begin) / 1000, back = newAudioFile(project);
    const r = await engine.importAudio(mp3.uri, back.uri), a = await engine.alignAudio(wav.uri, back.uri), l = await engine.loudness(wav.uri);
    deleteFile(mp3.uri);
    return { pass: a.match > 0.99 && Math.abs(a.lagFrames) < 50 && r.decoder === 'mp3' && l.lufs > -60, detail: `Same music as the WAV: ${percent(a.match)}, ${Math.round(e.bytes / 1024)} KB in ${seconds.toFixed(1)} seconds, encoder: ${e.encoder}, loudness ${l.lufs.toFixed(1)} LUFS` };
  });

  await check('Export a part in 44.1 kHz, mono and normalised', async () => {
    const wav = exportFile(project), out = exportFile(project, 'wav', 'part'), mp3 = exportFile(project, 'mp3', 'part');
    await engine.exportWav(toEngineSong(project, assetUri(project)).song, wav.uri, 32);
    const r = await engine.finishWav(wav.uri, out.uri, { rate: 44100, channels: 1, bits: 16, from: 48000, to: 144000, normalise: true }), file = await engine.inspectWav(out.uri), peak = await engine.peakBetween(out.uri, 0, file.frames);
    const m = await engine.encodeMp3(out.uri, mp3.uri, 128, 'Part');
    [wav, out, mp3].forEach((f) => deleteFile(f.uri));
    return { pass: r.ok && file.sampleRate === 44100 && file.channels === 1 && file.bits === 16 && Math.abs(file.frames - 88200) < 3 && Math.abs(20 * Math.log10(peak) + 1) < 0.3 && m.bytes > 25000, detail: `${(file.frames / 44100).toFixed(2)} seconds, ${file.bits}-bit, turned ${r.gainDb.toFixed(1)} dB, highest peak ${(20 * Math.log10(peak)).toFixed(1)} dB` };
  });

  await check('Change a clip: pitch, speed, reverse and noise', async () => {
    const base = addImport(createProject('Changes'), { ...project.assets[0] }), id = regions(base, base.tracks[0])[0].id, uri = assetUri(project), made: string[] = [], begin = Date.now();
    const make = async (change: Partial<typeof UNTREATED>) => {
      const file = newAudioFile(project), r = treatRegion(base, id, { ...UNTREATED, ...change }, () => file.file)!, o = r.renders[0];
      const done = await engine.treat(uri(o.source), file.uri, { ...o.asset.origin!, voice: false });
      made.push(file.uri);
      return { uri: file.uri, frames: done.frames, origin: o.asset.origin! };
    };
    const [slow, high, back, clean] = [await make({ speed: 0.8 }), await make({ semitones: 3 }), await make({ reverse: true }), await make({ denoise: 0.6 })], seconds = (Date.now() - begin) / 1000;
    const tempo = (await engine.tempo(slow.uri)).bpm, again = newAudioFile(project);
    made.push(again.uri);
    await engine.treat(back.uri, again.uri, { from: 0, length: back.frames, ...UNTREATED, reverse: true, voice: false });
    const same = await engine.alignAudio(beatUri, again.uri), near = await engine.alignAudio(beatUri, clean.uri), peak = await engine.peakBetween(high.uri, 0, high.frames), heard = made.length * 8;
    made.forEach(deleteFile);
    return { pass: Math.abs(tempo - TEST_BEAT_BPM * 0.8) < 0.3 && high.frames === project.assets[0].frames && peak > 0.05 && same.match > 0.999 && same.lagFrames === 0 && near.match > 0.8 && near.lagFrames === 0, detail: `At 0.8 speed the beat is ${tempo} BPM, reversed twice it is the same (${percent(same.match)}), ${heard - 8} seconds of sound made in ${seconds.toFixed(1)} seconds` };
  });

  await check('Tune a voice: find the notes, follow the key, sing in harmony', async () => {
    const { target, r } = await bring(require('../assets/test-voice.mp3')), seconds = r.frames / 48000;
    const asset = { id: target.id, file: target.file, kind: 'import' as const, name: 'Test voice', channels: r.channels, frames: r.frames, sampleRate: 48000 };
    let song = addImport({ ...project, tracks: [] }, asset, 'voice');
    const id = song.tracks[0].id;
    song = changeTune({ ...song, key: { root: 0, scale: 'major' } }, id, { level: 1 });
    const begin = Date.now(), sungFile = sungUri(asset, assetUri(song)(asset));
    await findNotes(song);
    const listened = (Date.now() - begin) / 1000, long = <T extends { from: number; to: number }>(list: T[]) => list.filter((n) => n.to - n.from > 9600);
    const goal = async (p: Project) => long(readNotes(await engine.notes(sungFile, tuneText(p, p.tracks[0]), '')).notes).map((n) => n.note).join(' ');
    const major = await goal(song), inMinor = setKey(song, { root: 0, scale: 'minor' }), minor = await goal(inMinor), heardKey = await engine.findSungKey(sungFile), fits = notesOf({ root: heardKey.root, scale: heardKey.minor ? 'minor' : 'major' });
    // What comes out of the engine is listened to again, as if somebody had sung it.
    const out = newAudioFile(project), begun = Date.now(), heard = `${out.uri}.pitch`;
    await engine.exportWav(toEngineSong(inMinor, assetUri(song)).song, out.uri, 24);
    const made = (Date.now() - begun) / 1000;
    await engine.findPitch(out.uri, heard);
    const again = long(readNotes(await engine.notes(heard, 'amount=0;', '')).notes).map((n) => n.sung), off = Math.max(...again.map((n) => Math.abs(n - Math.round(n)))) * 100;
    // And while it plays: harmonies and another key, without a gap.
    await load(song); await engine.play(0); await wait(700);
    const busy = toEngineSong(changeTune(inMinor, id, { style: 'choir' }), assetUri(song)).song.tracks[0];
    await engine.setTune(0, busy.tune, busy.clips.map((c) => c.edits)); await wait(1200);
    const s = engine.status();
    await engine.stop();
    for (const uri of [target.uri, sungFile, out.uri, heard]) deleteFile(uri);
    return { pass: heardKey.clarity > 0 && [0, 2, 4, 7, 9].every((n) => fits.includes(n)) && major === '60 62 64 67 69 67 64 60' && minor === '60 62 63 67 68 67 63 60' && again.map(Math.round).join(' ') === minor && off < 12 && s.missedFrames === 0, detail: `${seconds.toFixed(0)} seconds of voice listened to in ${listened.toFixed(1)}, tuned in ${made.toFixed(1)}. It hears ${NOTES[heardKey.root]} ${heardKey.minor ? 'minor' : 'major'}. In C major ${major}, in C minor ${minor}, at most ${off.toFixed(0)} cents off, ${s.missedFrames} missed frames` };
  });

  await check('Put a double onto the lead', async () => {
    // The same singer a little faster and later: every note stands somewhere else. The first one begins with the clip, before which there is nothing.
    const { target, r } = await bring(require('../assets/test-voice.mp3')), double = newAudioFile(project), put = newAudioFile(project), begin = Date.now();
    const made = await engine.treat(target.uri, double.uri, { from: 0, length: r.frames, ...UNTREATED, speed: 1.05, voice: true });
    const notes = async (uri: string) => { await engine.findPitch(uri, `${uri}.pitch`); const list = readNotes(await engine.notes(`${uri}.pitch`, 'amount=0;', '')).notes.filter((n) => n.to - n.from > 9600); deleteFile(`${uri}.pitch`); return list.map((n) => n.from); };
    const done = await engine.alignVoice({ guide: [{ uri: target.uri, start: 0, source: 0, length: r.frames, gain: 1 }], voice: double.uri, start: 2400, source: 0, length: made.frames, timing: 1, pitch: 0.4, loudness: 0.6 }, put.uri), took = (Date.now() - begin) / 1000;
    // Where a note begins is only known to about 30 ms when it slides in, so most of them count, and the worst with room.
    // The new sound may begin earlier than the old one, so it says where it stands.
    const lead = await notes(target.uri), before = (await notes(double.uri)).map((x) => x + 2400), after = (await notes(put.uri)).map((x) => x + 2400 - done.before), away = (list: number[]) => lead.slice(1).map((x, i) => Math.abs((list[i + 1] ?? 1e6) - x) / 48).sort((x, y) => x - y), off = (list: number[]) => Math.max(...away(list)), usual = away(after)[Math.floor((lead.length - 1) / 2)];
    for (const f of [target, double, put]) deleteFile(f.uri);
    return { pass: done.found && lead.length === 8 && usual < 15 && off(after) < 45 && off(before) > 100, detail: `A note is usually ${usual.toFixed(0)} ms from the lead. The furthest note was ${off(before).toFixed(0)} ms away and is ${off(after).toFixed(0)} ms away now. ${(r.frames / 48000).toFixed(0)} seconds of voice in ${took.toFixed(1)}` };
  });

  await check('The new delays, ready moves and the shapes of a fade', async () => {
    const at = vocalIndex(project);
    await load(project); await engine.play(0); await wait(400);
    // Every ready setting of everything that repeats, one after the other while it plays.
    const delays = UNITS.filter((x) => x.group === 'Delay'), ok: boolean[] = [];
    for (const x of delays) for (const s of x.settings) { ok.push(await engine.setEffects(at, [{ type: x.type, enabled: true, params: { ...freshParams(x), ...paramsFor(s, TEST_BEAT_BPM) } }], [])); await wait(40); }
    await wait(200); const s = engine.status(); await engine.stop();
    // Every ready move, on lines that are found in the voice.
    const shapes = new Map<string, number[]>();
    for (const a of project.assets) { const text = await engine.peaks(assetUri(project)(a), 480); shapes.set(a.id, Array.from({ length: text.length >> 1 }, (_, i) => parseInt(text.slice(2 * i, 2 * i + 2), 16))); }
    const voice = voiceOf(project, project.tracks[at], shapes, 480); let made = 0, points = 0;
    for (const x of MOVES) { const r = x.make({ p: project, t: project.tracks[at], at: 48000, voice }); if (typeof r === 'string') continue; made++; points += engineLanes(r, r.tracks[at]).reduce((n, l) => n + l.points.split(';').length, 0); await load(r); }
    // The same fade in four shapes: how loud it is over its first half says which one it is.
    const out = newAudioFile(project), heard: number[] = [], alone = (p: Project) => ({ ...p, tracks: [{ ...p.tracks[0], effects: [], automation: [], mute: false, solo: false }] }), beat = regions(project, project.tracks[0])[0];
    for (const shape of FADE_SHAPES) { await engine.exportWav(toEngineSong(alone(setRegion(project, beat.id, { fadeInFrames: 96000, fadeInShape: shape })), assetUri(project)).song, out.uri, 24); heard.push(await engine.peakBetween(out.uri, beat.start, 30000)); }
    deleteFile(out.uri);
    const [straight, soft, slow, smooth] = heard;
    return { pass: ok.every(Boolean) && s.missedFrames === 0 && s.state === 'playing' && made >= 12 && points > 20 && soft > straight && straight > smooth && smooth > slow && slow > 0, detail: `${ok.length} settings of ${delays.length} delays while playing, ${s.missedFrames} missed frames. ${voice.lines.length} lines found, ${made} moves with ${points} points. Fades: ${heard.map((x) => x.toFixed(3)).join(', ')}` };
  });

  await check('Another song while one plays, and the song while an instrument is open', async () => {
    const states: string[] = [], now = () => states.push(engine.status().state), errors: string[] = [], calm = (x: Promise<unknown>) => x.catch((e) => { errors.push(String(e).slice(0, 60)); });
    await load(project); await engine.play(0); await wait(500);
    // The song is changed under the finger, and played again at once.
    await load(project); await engine.play(48000); await wait(400); now();
    // Orders that are given without waiting for the last one still come in their order.
    for (let i = 0; i < 12; i++) { void calm(engine.stop()); void calm(load(project)); void calm(engine.play(i * 24000)); await wait(i % 3 ? 15 : 120); }
    await engine.play(0); await wait(400); now(); await engine.stop(); await wait(200); now();
    const open = await engine.holdInstrument(patchText(readyIns('keys-grand'), () => undefined), '', -1).then(() => true, () => false); engine.press(60, 0.8); await wait(300);
    await calm(load(project)); await calm(engine.playOn(0, 0)); await wait(500); now(); await engine.stop(); await engine.dropInstrument(); await wait(200); now();
    return { pass: open && !errors.length && states.join() === 'playing,playing,stopped,playing,stopped', detail: `${states.join(', ')}${errors.length ? `. ${errors.slice(0, 3).join('; ')}` : ''}` };
  });

  await check('Automation that lies on its clip, and every movement', async () => {
    const at = vocalIndex(project), t = project.tracks[at], own = regions(project, t)[0], out = newAudioFile(project), beat = regions(project, project.tracks[0])[0], alone = (p: Project): Project => ({ ...p, tracks: [{ ...p.tracks[0], effects: [], automation: [], mute: false, solo: false }] });
    // A fade over the clip, heard at its beginning and near its end, and the same after the clip was moved.
    const fade = putBlocks(alone(project), project.tracks[0].id, [beat.id], READY_BLOCKS.find((x) => x.name === 'Fades over the clip')!); if (typeof fade === 'string') return { pass: false, detail: fade };
    const moved = settleBlocks(fade.project, moveRegion(fade.project, beat.id, beat.start + 96000)), long = beat.end - beat.start, heard: number[] = [];
    for (const [p, by] of [[fade.project, 0], [moved, 96000]] as const) { await engine.exportWav(toEngineSong(p, assetUri(project)).song, out.uri, 24); heard.push(await engine.peakBetween(out.uri, beat.start + by, Math.round(long * 0.15)), await engine.peakBetween(out.uri, beat.start + by + Math.round(long * 0.85), Math.round(long * 0.1))); }
    deleteFile(out.uri);
    await load(project); await engine.play(0); await wait(300); let made = 0, points = 0; const ok: boolean[] = [];
    for (const x of READY_BLOCKS) { const r = putBlocks(project, t.id, [own.id], x); if (typeof r === 'string') continue; made++; const lanes = engineLanes(r.project, r.project.tracks[at]); points += lanes.reduce((n, l) => n + l.points.split(';').length, 0); ok.push(await engine.setEffects(at, engineEffects(r.project.tracks[at], r.project), lanes)); await wait(60); }
    await wait(200); const s = engine.status(); await engine.stop();
    return { pass: made === READY_BLOCKS.length && ok.every(Boolean) && s.missedFrames === 0 && s.state === 'playing' && heard[1] < heard[0] * 0.5 && Math.abs(heard[0] - heard[2]) < 0.02 && Math.abs(heard[1] - heard[3]) < 0.02, detail: `${made} movements with ${points} points while playing, ${s.missedFrames} missed frames. The fade: ${heard.map((x) => x.toFixed(3)).join(', ')}` };
  });

  await check('Our own sounds, and one of them played on keys', async () => {
    const begin = Date.now(), files = SOUNDS.map(() => newAudioFile(project)), made: { frames: number }[] = [];
    for (const [i, x] of SOUNDS.entries()) made.push(await engine.makeSound(x.id, files[i].uri, 100, 4, 9));
    const seconds = (Date.now() - begin) / 1000, peaks = await Promise.all(SOUNDS.map((_, i) => engine.peakBetween(files[i].uri, 0, made[i].frames)));
    // A plucked string on C, played as C, E and G of half a second. What comes out is listened to again.
    const own = newAudioFile(project), out = newAudioFile(project), string = await engine.makeSound('pluck', own.uri, 120, 4, 60), { hits, frames } = hitsOf({ ...NEW_KEYS, pattern: 'up', step: 2, length: 2 }, 60, string.frames, 24000, 4);
    const r = await engine.playPhrase(own.uri, out.uri, { from: 0, length: string.frames, voice: false, frames, hits: hitText(hits) });
    await engine.findPitch(out.uri, `${out.uri}.pitch`);
    const heard = readNotes(await engine.notes(`${out.uri}.pitch`, 'amount=0;', '')).notes.filter((n) => n.to - n.from > 7200).map((n) => Math.round(n.sung)).join(' ');
    for (const f of [...files, own, out]) deleteFile(f.uri); deleteFile(`${out.uri}.pitch`);
    return { pass: peaks.every((x) => x > 0.3 && x < 0.9) && r.frames === 96000 && heard === '60 64 67 60', detail: `${SOUNDS.length} sounds made in ${seconds.toFixed(1)} seconds. A string plays ${heard}` };
  });

  await check('Time effects, the metronome and the loudness of every second', async () => {
    await load(project); await engine.play(0); await wait(500);
    const from = engine.status().position, kinds = TIME_KINDS.map((_, i) => engine.setTimes(0, `${Math.round(from + 9600)},96000,${i},12000,0.2,1;`));
    await wait(1200); const s = engine.status(); await engine.stop();
    const clicks: boolean[] = []; for (let i = 0; i < 4; i++) { engine.setClickSound(i); clicks.push(await engine.hearClick(0.5, 200, 4).then(() => true, () => false)); await wait(350); } await engine.stop(); engine.setClickSound(0);
    const l = await engine.measureLevels(toEngineSong(project, assetUri(project)).song), loud = l.seconds.filter((x) => x.lufs > -60).length;
    return { pass: kinds.every(Boolean) && s.missedFrames === 0 && s.state === 'playing' && clicks.every(Boolean) && l.seconds.length > 3 && loud > 2, detail: `${kinds.length} kinds while playing, ${s.missedFrames} missed frames. ${clicks.length} sounds. ${l.seconds.length} seconds measured, the song has ${l.lufs.toFixed(1)} LUFS` };
  });

  await check('Master the song, and hear a turned knob while it plays', async () => {
    const plain = toEngineSong({ ...project, tracks: project.tracks.slice(0, 1) }, assetUri(project)).song, begin = Date.now(), before = await engine.measureMix(plain), took = (Date.now() - begin) / 1000;
    const loud = toEngineSong(setFinish({ ...project, tracks: project.tracks.slice(0, 1) }, { lufs: before.lufs, amount: 0.7, color: 'warm', mix: 'test' }), assetUri(project)).song, out = newAudioFile(project);
    await engine.exportWav(loud, out.uri, 24);
    const after = await engine.loudness(out.uri);
    deleteFile(out.uri);
    await engine.stop(); await engine.setSong(loud); await engine.play(0); await wait(600);
    const turned = masterChain({ on: true, color: 'bright', amount: 0.2, lufs: before.lufs, mix: '' }).map((e, i) => engine.setEffectParams(-1, i, e.params)); await wait(900);
    const s = engine.status();
    await engine.stop();
    // The tuner opens the microphone and gives it back. What it hears here does not matter.
    await engine.listenStart(); await wait(500); const ear = engine.listen(), open = engine.status().state; await engine.stop();
    return { pass: Math.abs(after.lufs - -11.7) < 2 && after.peakDb <= -0.99 && turned.every(Boolean) && s.missedFrames === 0 && open === 'measuring' && ear.level >= 0 && engine.status().state === 'stopped', detail: `The mix has ${before.lufs.toFixed(1)} LUFS, found in ${took.toFixed(1)} seconds. Mastered ${after.lufs.toFixed(1)} LUFS with peaks at ${after.peakDb.toFixed(1)} dB, ${s.missedFrames} missed frames, load ${percent(s.load95)}` };
  });

  await check('Slices, Time Warp, chords and what a mix is made of', async () => {
    const t = project.tracks[0], c = t.clips.find((x) => x.type === 'audio')!, a = project.assets.find((x) => c.type === 'audio' && x.id === c.asset)!, uri = assetUri(project)(a), long = Math.min(a.frames, 48000 * 8), begin = Date.now();
    const hits = await engine.hits(uri, 0, long), cut = newAudioFile(project), bent = newAudioFile(project), half = Math.round(long / 2);
    const s = await engine.playSlices(uri, cut.uri, 96000, false, `0,24000,0,24000,0,1,0,48,240,0,0;${half},24000,48000,24000,5,0.8,-0.5,48,240,-0.4,1;`), kinds: number[] = [];
    for (const [i, k] of WARP_KINDS.entries()) { const f = newAudioFile(project), r = await engine.warp(uri, f.uri, 0, 48000 * 3, k, `0,0;48000,${52000 + i * 1000};144000,144000;`).catch(() => null); deleteFile(f.uri); kinds.push(r?.frames ?? 0); }
    const chords = await engine.chords(uri, 0, 24000, 16, 4), tone = await engine.measureTone(toEngineSong(project, assetUri(project)).song), suite = setFinish(project, { on: true, lufs: -18, suite: suiteFrom(SUITES[0]) }), whole = await engine.measureTone(toEngineSong(suite, assetUri(suite)).song, true), wav = await engine.inspectWav(cut.uri);
    [cut, bent].forEach((f) => deleteFile(f.uri));
    return { pass: hits.length > 1 && s.frames === 96000 && wav.channels === 2 && kinds.every((x) => x === 144000) && chords.reduce((n, x) => n + x.beats, 0) === 16 && tone.lufs > -60 && whole.ok, detail: `${hits.length} hits, warped ${kinds.join(', ')}, ${chords.length} chords, low ${tone.low.toFixed(1)} and air ${tone.air.toFixed(1)} dB, in ${((Date.now() - begin) / 1000).toFixed(1)} seconds` };
  });

  await check('Instruments: a kit, a piano and a synth, in files and under the fingers', async () => {
    const all = [readyIns('keys-grand'), readyIns('synth-super'), readyIns('bass-808'), KITS[0].ins], times: number[] = [], levels: number[] = [], none = () => undefined;
    for (const ins of all) { const f = newAudioFile(project), begin = Date.now(), part = { ...newPart(project, ins, ins.kind === 'drums' ? beatNotes(BEATS[0], 2, 4) : [0, 1, 2, 3, 4, 5, 6, 7].flatMap((i) => [0, 4, 7].map((n) => ({ at: i, beats: 0.9, note: 48 + n, vel: 0.8 }))), 2), bpm: 120, beats: 4 }, r = await engine.renderNotes(f.uri, patchText(ins, none), '', noteText(part), partFrames(part)); times.push((Date.now() - begin) / 1000); levels.push(await engine.peakBetween(f.uri, 0, r.frames)); deleteFile(f.uri); }
    await engine.stop(); await load(project);
    const held = await engine.holdInstrument(patchText(all[0], none), helpText({ ...NO_HELP, chord: 'seven' }, project.key, 120), -1).then(() => true, () => false);
    for (const n of [48, 52, 55, 60, 64, 67, 72, 76]) engine.press(n, 0.9); await wait(1500); const busy = engine.status(); engine.levels(); await wait(300); const loud = engine.levels(); engine.liftAll();
    await engine.holdInstrument(patchText(all[3], none), '', -1); engine.loopNotes(noteText({ ...newPart(project, all[3], beatNotes(BEATS[0], 1, 4), 1), bpm: 120, beats: 4 }), 96000, 0); await wait(1200); const round = engine.loopAt(); engine.loopStop();
    await engine.playOn(0, 0); engine.writeDown(true); await wait(600); engine.press(60, 0.7); await wait(300); engine.press(60, 0); await wait(200); const wrote = engine.playedNotes(); engine.writeDown(false); await engine.dropInstrument(); await engine.stop();
    return { pass: held && levels.every((x) => x > 0.05 && x <= 1) && loud.left > 0.01 && busy.missedFrames === 0 && round > 0 && wrote.length === 2 && wrote[0].on && wrote[0].frame > 4800, detail: `Four seconds of each made in ${times.map((x) => x.toFixed(1)).join(', ')} seconds. Eight keys with sevenths need ${Math.round(busy.load95 * 100)}% of the time there is. Written down at ${(wrote[0]?.frame / 48).toFixed(0)} ms` };
  });

  await check('Make a cover and put it inside an MP3', async () => {
    const [picture] = await BundledFile.loadAsync(require('../assets/icon-foreground.png')), at = picture.localUri ?? picture.uri;
    // In a finished app, bundled pictures are Android resources and have only a name.
    const withCover = await setCover(project, at.includes(':') ? at : `android.resource://studio.million.poc/drawable/${at}`);
    project = withCover;
    const wav = exportFile(project), plain = exportFile(project, 'mp3', 'plain'), full = exportFile(project, 'mp3', 'cover');
    await engine.exportWav(toEngineSong(project, assetUri(project)).song, wav.uri, 16);
    const a = await engine.encodeMp3(wav.uri, plain.uri, 320, project.title), b = await engine.encodeMp3(wav.uri, full.uri, 320, project.title, coverUri(project));
    [wav, plain, full].forEach((f) => deleteFile(f.uri));
    return { pass: b.bytes - a.bytes > 2000, detail: `The picture takes ${Math.round((b.bytes - a.bytes) / 1024)} KB in the file` };
  });

  await check('Count in, then record on the beat', async () => {
    const empty = createProject('Count'), target = newAudioFile(project);
    await load(empty);
    await engine.record(target.uri, 48000, 1); // one bar at 120 BPM: two seconds
    const early = engine.status().position;
    await wait(3500);
    const take = await engine.stop();
    return { pass: early < 48000 && take.startFrame === 48000 && take.frames > 24000 && take.frames < 48000 * 2.2, detail: `${(take.frames / 48000).toFixed(2)} seconds recorded after a two second count-in` };
  });

  await check('Takes in rounds, and how loud each track is', async () => {
    await load({ ...project, tracks: [project.tracks[0], { ...project.tracks[0], id: 'quiet', mute: true }] });
    const target = newAudioFile(project);
    engine.setLoop(48000, 96000);
    await engine.record(target.uri, 48000, 0, true);
    await wait(3400);
    const s = engine.status(), peaks = engine.trackPeaks(), take = await engine.stop();
    engine.setLoop(0, 0);
    const song = addRounds(createProject('Rounds'), { id: target.id, file: target.file, kind: 'recording', name: '', channels: 1, frames: take.frames, sampleRate: 48000 }, { start: take.startFrame, length: 48000 }, 0, 1), takes = regions(song, song.tracks[0])[0].takes;
    deleteFile(target.uri);
    return { pass: s.state === 'recording' && s.position >= 48000 && s.position < 96000 && take.lostFrames === 0 && takes >= 3 && peaks.length === 4 && peaks.slice(0, 2) !== '00' && peaks.slice(2) === '00', detail: `${(take.frames / 48000).toFixed(1)} seconds over one second of song gave ${takes} takes` };
  });

  await check('Put a song into one file and bring it back', async () => {
    await saveProject(project);
    const file = backupFile('Self test'), id = project.id, begin = Date.now(), before = project.assets.map((a) => a.frames).join();
    await packSongs([id], file.uri, []);
    const same = await openBackup(file.uri);
    deleteProject(id);
    const r = await openBackup(file.uri), { project: again, warnings } = await openProject(id), wav = await engine.inspectWav(assetUri(again)(again.assets[0])), size = sizeOf(id);
    // Changed since: it comes in beside the one that is here.
    await saveProject({ ...again, title: 'Changed' });
    const second = await openBackup(file.uri), beside = (await openProject(second.first)).project.title;
    deleteProject(second.first); deleteFile(file.uri);
    return { pass: same.same === 1 && same.added === 0 && r.added === 1 && r.first === id && !warnings.length && again.assets.map((a) => a.frames).join() === before && wav.frames === again.assets[0].frames && second.added === 1 && beside === `${project.title} (copy)`, detail: `${(size / 1e6).toFixed(1)} MB there and back in ${((Date.now() - begin) / 1000).toFixed(1)} seconds` };
  });

  deleteProject(project.id);
  return {
    app: version, when: new Date().toISOString(), phone, level, seconds: options.seconds,
    checks, passed: checks.every((c) => c.pass),
  };
}

export const reportText = (r: Report) => [
  `Million Studio engine test: ${r.passed ? 'PASSED' : 'NOT PASSED'}`,
  ...r.checks.map((c) => `${c.pass ? 'PASS' : 'FAIL'}  ${c.name}\n      ${c.detail}`),
  '', JSON.stringify({ ...r, performance: LEVELS[r.level], checks: undefined }),
].join('\n');
