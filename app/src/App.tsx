// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import * as DocumentPicker from 'expo-document-picker';
import * as Sharing from 'expo-sharing';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Alert, AppState, Linking, PermissionsAndroid, Pressable, ScrollView, Share, StatusBar, StyleSheet, Switch, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

import { addImport, addTake, nudgeVocal, setTrackGain, setVocalEffect, songLength, vocalIndex } from './edit';
import { engine, LEVELS, suggestedLevel, type Level, type Status } from './engine';
import { createProject, dbToGain, toEngineSong, type AudioClip, type Project } from './format';
import { NOTICES } from './generated/notices';
import { reportText, runSelfTest, type Report } from './selftest';
import { assetUri, beginTake, deleteFile, endTake, exportFile, listProjects, loadSettings, newAudioFile, openProject, saveProject, saveSettings, type PhoneSettings } from './storage';

// A plain test screen, on purpose. The real interface comes after the engine
// has passed on a real phone. Every control here does what it says.

const time = (frames: number) => {
  const s = Math.max(0, frames) / 48000;
  return `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;
};
const EFFECTS = ['EQ', 'Compressor', 'Delay', 'Reverb'];

export default function App() {
  const [project, setProject] = useState<Project>(() => createProject('My song'));
  const [saved, setSaved] = useState<{ id: string; title: string; modifiedAt: string }[]>([]);
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState('Import a beat, or record straight away.');
  const [settings, setSettings] = useState<PhoneSettings>({});
  const [exported, setExported] = useState<{ uri: string; name: string } | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [page, setPage] = useState<'studio' | 'licences'>('studio');
  const [phone] = useState(() => engine.deviceInfo());
  const recording = useRef<{ id: string; file: string } | null>(null);
  const latest = useRef(project);
  latest.current = project;

  const level: Level = settings.level ?? suggestedLevel(phone);
  const active = status?.state === 'playing' || status?.state === 'recording';

  const run = useCallback(async (label: string, work: () => Promise<void>) => {
    setBusy(label);
    try { await work(); }
    catch (e) { const m = e instanceof Error ? e.message : String(e); setNote(m); Alert.alert('That did not work', m); }
    finally { setBusy(''); }
  }, []);

  const keep = useCallback(async (p: Project) => { setProject(p); setExported(null); await saveProject(p); setSaved(await listProjects()); }, []);

  const load = async (p: Project) => {
    await engine.setLevel(level);
    const { song, skipped } = toEngineSong(p, assetUri(p));
    await engine.setSong(song);
    if (skipped.length) setNote(`Not heard yet in this version: ${skipped.join(', ')}. It stays in the project.`);
  };

  const stop = useCallback(async (reason = '') => {
    const take = await engine.stop();
    setStatus(null);
    const file = recording.current;
    recording.current = null;
    if (!file) { if (reason) setNote(reason); return; }
    if (take.frames <= 0) { endTake(latest.current); setNote(reason || 'Nothing was recorded.'); return; }
    const own = await loadSettings(), wired = engine.deviceInfo().headphones !== 'none';
    // The measured delay is the most reliable, but it was taken through the
    // speaker. With earphones the system's own estimate comes first.
    const reported = take.delayMs >= 0 ? take.delayMs : undefined;
    const delay = (wired ? reported ?? own.speakerDelayMs : own.speakerDelayMs ?? reported) ?? 0;
    await keep(addTake(latest.current, { ...file, kind: 'recording', name: `Take ${latest.current.assets.filter((a) => a.kind === 'recording').length + 1}`, channels: 1, frames: take.frames, sampleRate: 48000 }, take.startFrame, delay));
    endTake(latest.current);
    setNote([reason, take.ok ? `Take saved, moved ${delay.toFixed(0)} ms earlier to match the beat.` : take.error,
      take.lostFrames ? `${take.lostFrames} frames were lost.` : ''].filter(Boolean).join(' '));
  }, [keep]);

  useEffect(() => { void (async () => { setSettings(await loadSettings()); setSaved(await listProjects()); })(); }, []);

  // Follow the engine while it runs.
  useEffect(() => {
    if (!active) return;
    let stopping = false;
    const timer = setInterval(() => {
      if (stopping) return;
      const s = engine.status();
      setStatus(s);
      const why = s.state === 'ended' ? ' ' : s.state === 'deviceLost' ? 'The headset or audio device was disconnected.' : s.interrupted ? 'Another app or a call took over the sound.' : s.recordingFailed ? 'Storage is full.' : '';
      if (why) { stopping = true; void stop(why.trim()); }
    }, 120);
    return () => clearInterval(timer);
  }, [active, stop]);

  // Android silences the microphone of an app in the background, so a take is
  // finished and kept instead of filling up with silence.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => { if (s === 'background' && recording.current) void stop('Recording ended because the app was left.'); });
    return () => sub.remove();
  }, [stop]);

  const selfTest = useCallback((seconds: number, chosen?: Level) => run('Testing', async () => {
    if (!(await allowMicrophone())) throw new Error('The test needs the microphone. Please allow it and try again.');
    const r = await runSelfTest({ seconds, level: chosen, onStep: setNote });
    setReport(r);
    setNote(r.passed ? 'All engine tests passed on this phone.' : 'Some engine tests did not pass. Please share the results.');
    console.log(`MILLION_RESULT ${JSON.stringify(r)}`);
  }), [run]);

  // Lets the automatic build test start without a finger on the screen.
  useEffect(() => { void Linking.getInitialURL().then((url) => { if (url?.startsWith('millionstudio-poc://selftest')) void selfTest(10); }); }, [selfTest]);

  const importBeat = () => run('Importing', async () => {
    const picked = await DocumentPicker.getDocumentAsync({ type: ['audio/*', 'video/*'], copyToCacheDirectory: false });
    if (picked.canceled) return;
    const target = newAudioFile(project), name = picked.assets[0].name;
    const r = await engine.importAudio(picked.assets[0].uri, target.uri);
    await keep(addImport(project, { id: target.id, file: target.file, kind: 'import', name, channels: r.channels, frames: r.frames, sampleRate: 48000 }));
    setNote(`"${name}" is in the project (${time(r.frames)}).`);
  });

  const play = () => run('Starting', async () => { await load(project); await engine.play(0); setStatus(engine.status()); });

  const record = () => run('Starting', async () => {
    if (!(await allowMicrophone())) throw new Error('Recording needs the microphone. Please allow it in Android settings.');
    const now = engine.deviceInfo();
    if (now.freeStorageMb < 200) throw new Error('Less than 200 MB of storage is free. Please make room first.');
    if (now.headphones === 'bluetooth') setNote('Bluetooth adds delay. The take may need moving by hand afterwards.');
    else if (now.headphones === 'none') setNote('Without earphones, the beat will also be recorded by the microphone.');
    await load(project);
    const target = newAudioFile(project);
    await beginTake(project, { id: target.id, file: target.file, startFrame: 0 });
    try { await engine.record(target.uri, 0); } catch (e) { endTake(project); throw e; }
    recording.current = { id: target.id, file: target.file };
    setStatus(engine.status());
  });

  const exportSong = (type: 'wav' | 'm4a') => run('Exporting', async () => {
    const wav = exportFile(project);
    const r = await engine.exportWav(toEngineSong(project, assetUri(project)).song, wav.uri, 16);
    let out = wav;
    if (type === 'm4a') { out = exportFile(project, 'm4a'); await engine.encodeM4a(wav.uri, out.uri); deleteFile(wav.uri); }
    setExported(out);
    setNote(`Exported ${time(r.frames)}.${r.clippedSamples ? ' The song is too loud in places. Turn tracks down and export again.' : ''}`);
  });

  const measure = () => run('Listening', async () => {
    if (!(await allowMicrophone())) throw new Error('The delay test needs the microphone.');
    if (engine.deviceInfo().headphones !== 'none') throw new Error('Please unplug or disconnect earphones first. This test uses the speaker.');
    await engine.setLevel(level);
    const r = await engine.measureDelay();
    if (!r.ok) throw new Error(r.error);
    const next = { ...settings, speakerDelayMs: r.ms };
    setSettings(next); await saveSettings(next);
    setNote(`Delay measured: ${r.ms.toFixed(1)} ms, ${r.found} of 5 sounds heard, spread ${r.spreadMs.toFixed(1)} ms.`);
  });

  const vocal = vocalIndex(project), vocalClip = vocal >= 0 ? (project.tracks[vocal].clips[0] as AudioClip | undefined) : undefined;
  const idle = !active && !busy, hasSound = project.tracks.some((t) => t.clips.length);

  return (
    <SafeAreaProvider>
      <SafeAreaView style={s.screen}>
        <StatusBar barStyle="light-content" />
        {page === 'licences' ? (
          <ScrollView contentContainerStyle={s.body}>
            <Button label="Back" onPress={() => setPage('studio')} />
            <Text style={s.small} selectable>{NOTICES}</Text>
          </ScrollView>
        ) : (
          <ScrollView contentContainerStyle={s.body}>
            <Text style={s.title}>Million Studio</Text>
            <Text style={s.dim}>Engine test build. Works without internet.</Text>

            <View style={s.panel}>
              <Text style={s.clock}>{time(status?.position ?? 0)}<Text style={s.dim}>  of {time(songLength(project))}</Text></Text>
              <Meter label="Song" value={status?.outputPeak ?? 0} />
              <Meter label="Microphone" value={status?.inputPeak ?? 0} />
              <Row>
                {active
                  ? <Button label={status?.state === 'recording' ? 'Stop recording' : 'Stop'} kind="main" onPress={() => run('Saving', () => stop())} />
                  : <>
                    <Button label="Play" kind="main" disabled={!idle || !hasSound} onPress={play} />
                    <Button label="Record" kind="record" disabled={!idle} onPress={record} />
                  </>}
              </Row>
              <Text style={s.note} accessibilityLiveRegion="polite">{busy ? `${busy}...` : note}</Text>
            </View>

            <Section title={project.title}>
              {project.tracks.length === 0 && <Text style={s.dim}>No tracks yet.</Text>}
              {project.tracks.map((t, i) => (
                <View key={t.id} style={s.line}>
                  <Text style={s.grow} numberOfLines={1}>{t.name}</Text>
                  <Small label="Quieter" text="−" onPress={() => changeGain(i, -2)} disabled={!!busy || status?.state === 'recording'} />
                  <Text style={s.value}>{t.gainDb} dB</Text>
                  <Small label="Louder" text="+" onPress={() => changeGain(i, 2)} disabled={!!busy || status?.state === 'recording'} />
                </View>
              ))}
              <Button label="Import a beat (audio or video)" disabled={!idle} onPress={importBeat} />
            </Section>

            {vocalClip && (
              <Section title="Vocal effects">
                {EFFECTS.map((name, i) => (
                  <View key={name} style={s.line}>
                    <Text style={s.grow}>{name}</Text>
                    <Switch accessibilityLabel={name} value={project.tracks[vocal].effects[i]?.enabled ?? false} disabled={!!busy || status?.state === 'recording'}
                      onValueChange={(on) => { engine.setEffectEnabled(vocal, i, on); void keep(setVocalEffect(project, i, on)); }} />
                  </View>
                ))}
                <Text style={s.dim}>Timing: {((vocalClip.startFrame - vocalClip.sourceStartFrame) / 48).toFixed(0)} ms</Text>
                <Row>{[-20, -5, 5, 20].map((ms) => <Button key={ms} label={`${ms > 0 ? '+' : '−'}${Math.abs(ms)}`} disabled={!idle} onPress={() => run('Moving', () => keep(nudgeVocal(project, ms)))} />)}</Row>
                <Text style={s.dim}>Minus moves the vocal earlier, plus moves it later.</Text>
              </Section>
            )}

            <Section title="Finish">
              <Row>
                <Button label="Export WAV" disabled={!idle || !hasSound} onPress={() => exportSong('wav')} />
                <Button label="Export M4A" disabled={!idle || !hasSound} onPress={() => exportSong('m4a')} />
              </Row>
              {exported && <Row>
                <Button label="Save to Music folder" disabled={!idle} onPress={() => run('Saving', async () => setNote(`Saved to ${await engine.saveToMusic(exported.uri, exported.name)}`))} />
                <Button label="Share" disabled={!idle} onPress={() => run('Sharing', () => Sharing.shareAsync(exported.uri, { mimeType: exported.name.endsWith('.m4a') ? 'audio/mp4' : 'audio/x-wav' }))} />
              </Row>}
            </Section>

            <Section title="Projects on this phone">
              {saved.map((p) => (
                <Pressable key={p.id} style={s.line} disabled={!idle} accessibilityRole="button" onPress={() => run('Opening', async () => {
                  const r = await openProject(p.id); setProject(r.project); setExported(null); setNote(r.warnings[0] ?? `Opened "${r.project.title}".`);
                })}>
                  <Text style={s.grow}>{p.title}{p.id === project.id ? '  (open)' : ''}</Text>
                  <Text style={s.dim}>{new Date(p.modifiedAt).toLocaleString()}</Text>
                </Pressable>
              ))}
              <Button label="New project" disabled={!idle} onPress={() => { setProject(createProject(`Song ${saved.length + 1}`)); setExported(null); setNote('New project. It is saved once you import or record.'); }} />
            </Section>

            <Section title="This phone">
              <Text style={s.dim}>{phone.maker} {phone.model}, Android {phone.android}, {(phone.memoryMb / 1024).toFixed(1)} GB memory, {phone.cores} cores</Text>
              <Row>{(Object.keys(LEVELS) as Level[]).map((l) => (
                <Button key={l} label={l[0].toUpperCase() + l.slice(1)} kind={l === level ? 'main' : undefined} disabled={!idle}
                  onPress={() => { const next = { ...settings, level: l }; setSettings(next); void saveSettings(next); }} />
              ))}</Row>
              <Text style={s.dim}>{LEVELS[level].about}</Text>
              <Button label={settings.speakerDelayMs === undefined ? 'Measure recording delay' : `Measure delay again (${settings.speakerDelayMs.toFixed(0)} ms)`} disabled={!idle} onPress={measure} />
              <Button label="Run engine test (about 1 minute)" disabled={!idle} onPress={() => selfTest(15, level)} />
              <Button label="Run long test (about 12 minutes)" disabled={!idle} onPress={() => selfTest(600, level)} />
              {status && <Text style={s.small}>{status.api}, burst {status.burst}, buffer {status.buffer}, load {Math.round(status.load95 * 100)}%, missed {status.missedFrames}, dropouts {status.xruns}</Text>}
            </Section>

            {report && <Section title={report.passed ? 'Engine test passed' : 'Engine test not passed'}>
              {report.checks.map((c) => <View key={c.name} style={s.result}><Text style={c.pass ? s.pass : s.fail}>{c.pass ? 'Pass' : 'Fail'}: {c.name}</Text><Text style={s.dim}>{c.detail}</Text></View>)}
              <Button label="Share results" kind="main" onPress={() => void Share.share({ message: reportText(report) })} />
            </Section>}

            <Button label="Open-source licences" onPress={() => setPage('licences')} />
          </ScrollView>
        )}
      </SafeAreaView>
    </SafeAreaProvider>
  );

  function changeGain(index: number, by: number) {
    const t = project.tracks[index], gainDb = Math.max(-60, Math.min(12, t.gainDb + by));
    engine.setTrackGain(index, dbToGain(gainDb));
    void keep(setTrackGain(project, t.id, gainDb));
  }
}

async function allowMicrophone(): Promise<boolean> {
  return (await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO)) === PermissionsAndroid.RESULTS.GRANTED;
}

function Button({ label, onPress, disabled, kind }: { label: string; onPress: () => unknown; disabled?: boolean; kind?: 'main' | 'record' }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled: !!disabled }} disabled={disabled} onPress={() => { onPress(); }}
      style={({ pressed }) => [s.button, kind === 'main' && s.main, kind === 'record' && s.record, (disabled || pressed) && s.faded]}>
      <Text style={[s.buttonText, kind && s.strongText]}>{label}</Text>
    </Pressable>
  );
}
const Small = ({ label, text, onPress, disabled }: { label: string; text: string; onPress: () => void; disabled?: boolean }) => (
  <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={onPress} style={[s.small2, disabled && s.faded]}><Text style={s.buttonText}>{text}</Text></Pressable>
);
const Row = ({ children }: { children: ReactNode }) => <View style={s.row}>{children}</View>;
const Section = ({ title, children }: { title: string; children: ReactNode }) => <View style={s.panel}><Text style={s.heading}>{title}</Text>{children}</View>;
function Meter({ label, value }: { label: string; value: number }) {
  const db = value > 0 ? 20 * Math.log10(value) : -60, width = Math.max(0, Math.min(100, ((db + 60) / 60) * 100));
  return <View style={s.meterRow}><Text style={s.meterLabel}>{label}</Text><View style={s.meter}><View style={[s.fill, { width: `${width}%` }, value >= 1 && s.hot]} /></View></View>;
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#0E1210' }, body: { padding: 16, gap: 12, paddingBottom: 48 },
  title: { color: '#F2F6F3', fontSize: 24, fontWeight: '700' }, heading: { color: '#F2F6F3', fontSize: 17, fontWeight: '600' },
  dim: { color: '#A3B0A8', fontSize: 14, fontWeight: '400' }, note: { color: '#F2F6F3', fontSize: 15, minHeight: 40 }, small: { color: '#A3B0A8', fontSize: 12 },
  panel: { backgroundColor: '#171D1A', borderRadius: 12, padding: 14, gap: 10 }, clock: { color: '#F2F6F3', fontSize: 32, fontVariant: ['tabular-nums'] },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 }, line: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48 },
  grow: { flex: 1, color: '#F2F6F3', fontSize: 16 }, value: { color: '#F2F6F3', width: 62, textAlign: 'center' },
  button: { flexGrow: 1, minHeight: 48, borderRadius: 10, backgroundColor: '#232B27', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14 },
  small2: { width: 48, height: 48, borderRadius: 10, backgroundColor: '#232B27', alignItems: 'center', justifyContent: 'center' },
  main: { backgroundColor: '#A8F0A0' }, record: { backgroundColor: '#FF6464' }, faded: { opacity: 0.45 },
  buttonText: { color: '#F2F6F3', fontSize: 16, fontWeight: '600', textAlign: 'center' }, strongText: { color: '#0E1210' },
  meterRow: { flexDirection: 'row', alignItems: 'center', gap: 8 }, meterLabel: { color: '#A3B0A8', width: 84, fontSize: 13 },
  meter: { flex: 1, height: 8, borderRadius: 4, backgroundColor: '#232B27', overflow: 'hidden' }, fill: { height: 8, backgroundColor: '#A8F0A0' }, hot: { backgroundColor: '#FF6464' },
  result: { gap: 2 }, pass: { color: '#A8F0A0', fontSize: 15 }, fail: { color: '#FF6464', fontSize: 15 },
});
