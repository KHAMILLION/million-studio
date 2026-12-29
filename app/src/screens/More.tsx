// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import * as Sharing from 'expo-sharing';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, ScrollView, Share, StyleSheet, View, type ScrollViewInstance } from 'react-native';

import { onlyTracks, songLength } from '../edit';
import { engine, LEVELS, suggestedLevel, type Level, type Loudness } from '../engine';
import { toEngineSong, type Project } from '../format';
import { NOTICES } from '../generated/notices';
import { PROMPTS, SECTIONS, SONG_SHAPES } from '../guide';
import { useNav } from '../nav';
import { reportText, runSelfTest, type Report } from '../selftest';
import { unfinished } from '../master';
import { findNotes, assetUri, coverUri, deleteFile, exportFile, type ExportType } from '../storage';
import { studio, useStudio } from '../studio';
import { Icon } from '../ui/icons';
import { Button, Card, Heading, Line, Radio, Round, Row, Tap, Txt, u } from '../ui/parts';
import { C } from '../ui/theme';
import { Working } from '../ui/Working';
import { useBelow } from './Bottom';
import { useMicMenu } from './Panels';
import { askDelay } from './Studio';

// Export, the app's own settings, the phone test, the guide and the licences.

export function Top({ title }: { title: string }) {
  const nav = useNav();
  return <View style={s.bar}><Round icon="back" label="Back" onPress={nav.back} /><Txt style={{ fontSize: 19, fontWeight: '700' }}>{title}</Txt></View>;
}

// ---- Export ----

const FORMATS: { type: ExportType; name: string; note: string; mbPerMinute: number }[] = [
  { type: 'wav', name: 'WAV', note: '24-bit, studio', mbPerMinute: 17.3 }, { type: 'mp3', name: 'MP3', note: '320 kbps', mbPerMinute: 2.4 }, { type: 'm4a', name: 'M4A', note: '256 kbps', mbPerMinute: 1.9 }, { type: 'aiff', name: 'AIFF', note: '24-bit, studio', mbPerMinute: 17.3 },
];
const MIME: Record<ExportType, string> = { wav: 'audio/x-wav', mp3: 'audio/mpeg', m4a: 'audio/mp4', aiff: 'audio/x-aiff' };
type Made = { uri: string; name: string; type: ExportType };

function partsOf(p: Project): { key: string; title: string; note: string; files: { part: string; song: Project }[] }[] {
  const has = p.tracks.filter((t) => t.clips.length && !t.mute), voices = has.filter((t) => t.role === 'voice'), rest = has.filter((t) => t.role !== 'voice'), used = new Map<string, number>();
  return [
    { key: 'full', title: 'Full song', note: 'The finished mix', files: [{ part: '', song: p }] },
    { key: 'inst', title: 'Instrumental', note: rest.length ? 'Everything except the vocals' : 'There is no beat in this song', files: rest.length ? [{ part: 'Instrumental', song: onlyTracks(p, (t) => t.role !== 'voice') }] : [] },
    { key: 'aca', title: 'Acapella', note: voices.length ? 'Only the vocals' : 'There is no vocal in this song', files: voices.length ? [{ part: 'Acapella', song: onlyTracks(unfinished(p), (t) => t.role === 'voice') }] : [] },
    { key: 'stems', title: 'Stems', note: has.length === 1 ? 'The one track of this song as its own file' : `One file for each of ${has.length} tracks, all lined up`, files: has.map((t) => { const n = (used.get(t.name) ?? 0) + 1; used.set(t.name, n); return { part: n > 1 ? `${t.name} ${n}` : t.name, song: onlyTracks(unfinished(p), (x) => x.id === t.id) }; }) },
  ];
}
export function Export({ parts: asked = ['full'] }: { parts?: string[] }) {
  const v = useStudio(), st = studio(), p = v.project, parts = partsOf(p), [on, setOn] = useState<Record<string, boolean>>(Object.fromEntries(asked.map((x) => [x, true]))), [format, setFormat] = useState<ExportType>('wav'), [made, setMade] = useState<Made[]>([]), [step, setStep] = useState(''), [share, setShare] = useState(0), [check, setCheck] = useState<Loudness | null>(null), [placed, setPlaced] = useState('');
  const list = useRef<ScrollViewInstance>(null);
  const files = parts.filter((x) => on[x.key]).flatMap((x) => x.files), minutes = songLength(p) / 48000 / 60, about = FORMATS.find((f) => f.type === format)!, size = Math.max(1, Math.round(minutes * about.mbPerMinute * files.length));
  // One export is a row of steps (mixing, then encoding, for each file). The bar shows all of them together.
  const work = useRef({ step: 0, steps: 1, stopped: false });
  useEffect(() => { if (!step) return; const t = setInterval(() => { const w = work.current; setShare((old) => Math.max(old, Math.min(1, (w.step + engine.exportProgress()) / w.steps))); }, 200); return () => clearInterval(t); }, [step]);
  const cancel = useCallback(() => { work.current.stopped = true; engine.exportCancel(); }, []);
  const next = () => { if (work.current.stopped) throw new Error('Export cancelled'); work.current.step++; engine.exportBegin(); };
  const mix = async (song: Project, uri: string) => { next(); await findNotes(song); return engine.exportWav(toEngineSong(song, assetUri(p)).song, uri, 24); };
  /** Shows the export screen while `job` runs. Cancelling is not an error. */
  const busy = (steps: number, job: () => Promise<void>) => st.run('', async () => {
    work.current = { step: -1, steps, stopped: false }; setShare(0);
    const seen = new Promise((r) => setTimeout(r, 1200)); // never just a flash
    try { await job(); setShare(1); await seen; await new Promise((r) => setTimeout(r, 300)); } catch (e) { if (!work.current.stopped) throw e; st.say('Export cancelled.'); } finally { setStep(''); }
  });
  const listen = () => busy(1, async () => { setStep('Checking the loudness'); const q = await st.matchMaster(), t = exportFile(p, 'wav', 'check'); try { await mix(q, t.uri); setCheck(await engine.loudness(t.uri)); } finally { deleteFile(t.uri); } });
  const go = () => busy(files.length * (format === 'wav' ? 1 : 2), async () => {
    const need = Math.max(size, minutes * 17.3) + 50, free = engine.deviceInfo().freeStorageMb, done: Made[] = [];
    if (free < need) throw new Error(`This needs about ${Math.round(need)} MB, and only ${free} MB is free.`);
    setMade([]); setPlaced('');
    try {
      setStep('Full song');
      // Mastering fits the mix as it is now.
      const list = partsOf(await st.matchMaster()).filter((x) => on[x.key]).flatMap((x) => x.files);
      for (let i = 0; i < list.length; i++) {
        const { part, song } = list[i];
        setStep([files.length > 1 ? `File ${i + 1} of ${files.length}` : '', part || 'Full song'].filter(Boolean).join(': '));
        const wav = exportFile(p, 'wav', part);
        await mix(song, wav.uri);
        if (!part) setCheck(await engine.loudness(wav.uri));
        let out = wav;
        if (format !== 'wav') {
          out = exportFile(p, format, part);
          try { next(); if (format === 'mp3') await engine.encodeMp3(wav.uri, out.uri, 320, part ? `${p.title} (${part})` : p.title, coverUri(p)); else if (format === 'aiff') await engine.encodeAiff(wav.uri, out.uri, 24); else await engine.encodeM4a(wav.uri, out.uri, 256000); } finally { deleteFile(wav.uri); }
        }
        done.push({ ...out, type: format });
      }
    } finally { setMade(done); list.current?.scrollTo({ y: 0 }); }
  });
  const place = () => st.run('Saving', async () => { let where = ''; for (const f of made) where = await engine.saveToMusic(f.uri, f.name); setPlaced(where.includes('Music/Million Studio') ? 'Saved in your Music folder, under Million Studio.' : `Saved in ${where}`); });
  const verdict = !check ? '' : check.lufs <= -60 ? 'Silent' : check.peakDb > -1 ? 'Too loud' : check.lufs < -17 ? 'Quiet' : 'Ready';
  const advice = !check ? 'Measures how loud streaming services will hear your song.' : verdict === 'Silent' ? 'Nothing can be heard in this mix.' : verdict === 'Too loud' ? `The peaks may distort online. Mastering, under Tools, keeps them safe.` : verdict === 'Quiet' ? 'Quieter than most songs. Mastering, under Tools, brings it up.' : 'Loudness and peaks are fine for streaming.';
  return (
    <View style={u.grow}>
      <Top title="Export" />
      <ScrollView ref={list} contentContainerStyle={{ padding: 14, paddingBottom: 20 }}>
        {made.length > 0 && <><View style={s.in}><Heading>{made.length === 1 ? 'Your file' : `Your ${made.length} files`}</Heading></View>
          <Card>{made.map((f, i) => <View key={f.uri}>{i > 0 && <Line />}<View style={[u.row, { paddingRight: 8 }]}><Txt lines={2} style={[u.grow, { fontWeight: '600', fontSize: 14 }]}>{f.name}</Txt><Round icon="share" label={`Share ${f.name}`} onPress={() => { void Sharing.shareAsync(f.uri, { mimeType: MIME[f.type] }); }} /></View></View>)}</Card>
          <Button label={made.length === 1 ? 'Save to Music folder' : 'Save all to Music folder'} icon="down" kind="white" style={{ marginTop: 10 }} onPress={place} />{placed ? <Txt style={{ color: C.brand, textAlign: 'center', marginTop: 10 }}>{placed}</Txt> : null}<View style={s.gap} /></>}
        <View style={s.in}><Heading>What to export</Heading></View>
        <Card style={{ paddingVertical: 6 }}>{parts.map((x) => <Tap key={x.key} label={`${x.title}. ${x.note}`} on={!!on[x.key]} disabled={!x.files.length || !!v.busy} onPress={() => { setOn({ ...on, [x.key]: !on[x.key] }); setMade([]); }} style={s.pick}><View style={u.grow}><Txt style={{ fontSize: 16, fontWeight: '600' }}>{x.title}</Txt><Txt style={u.note}>{x.note}</Txt></View><View style={[s.tick, on[x.key] && x.files.length ? { backgroundColor: C.brand, borderColor: C.brand } : null]}>{on[x.key] && x.files.length ? <Icon name="check" size={17} color={C.ink} /> : null}</View></Tap>)}</Card>
        <View style={[s.in, s.gap]}><Heading>Format</Heading></View>
        <View style={s.formats}>{FORMATS.map((f) => <Tap key={f.type} label={`${f.name}, ${f.note}`} on={format === f.type} disabled={!!v.busy} onPress={() => { setFormat(f.type); setMade([]); }} style={[s.format, format === f.type && { borderColor: C.brand, backgroundColor: '#0B2605' }]}><Txt style={{ fontSize: 16, fontWeight: '700', color: format === f.type ? C.brand : C.white }}>{f.name}</Txt><Txt style={{ fontSize: 12, marginTop: 1 }}>{f.note}</Txt></Tap>)}</View>
        <View style={[s.in, s.gap, { flexDirection: 'row' }]}><View style={u.grow}><Heading>Release check</Heading></View><Txt style={{ fontWeight: '700', color: verdict === 'Ready' ? C.brand : '#FFC24A' }}>{verdict}</Txt></View>
        <View style={s.in}>{check && <View style={s.pair}><View style={u.grow}><Txt style={u.note}>Loudness</Txt><Txt style={s.number}>{check.lufs.toFixed(1)} LUFS</Txt></View><View style={u.grow}><Txt style={u.note}>Highest peak</Txt><Txt style={s.number}>{check.peakDb.toFixed(1)} dB</Txt></View></View>}<Txt style={{ color: C.soft, lineHeight: 21 }}>{advice}</Txt>{!check && <Button label="Check loudness" disabled={!!v.busy || !minutes} style={{ alignSelf: 'flex-start', marginTop: 12 }} onPress={listen} />}</View>
      </ScrollView>
      <View style={{ padding: 14, paddingTop: 6 }}>
        <Txt style={{ textAlign: 'center', fontSize: 14, color: C.soft, marginBottom: 10 }}>{!minutes ? 'Record or import something first' : files.length ? `About ${size} MB` : 'Pick at least one'}</Txt>
        <Button label={files.length > 1 ? `Export ${files.length} files` : 'Export'} kind="main" disabled={!files.length || !minutes || !!v.busy} style={{ minHeight: 56, borderRadius: 28 }} onPress={go} />
      </View>
      {step ? <Working title={step === 'Checking the loudness' ? step : 'Exporting your song'} note={step === 'Checking the loudness' ? '' : step} share={share} onCancel={cancel} /> : null}
    </View>
  );
}

// ---- Settings of this phone ----

export function Settings() {
  const nav = useNav(), v = useStudio(), st = studio(), level = st.level(), d = st.phone, mic = useMicMenu(), below = useBelow();
  return (
    <View style={u.grow}>
      <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: below }}>
        <Txt style={s.title}>Settings</Txt>
        <View style={s.in}><Heading>Audio performance</Heading></View>
        <Card>{(Object.keys(LEVELS) as Level[]).map((l, i) => <View key={l}>{i > 0 && <Line />}<Radio title={{ basic: 'High stability', standard: 'Balanced', fast: 'Low latency' }[l]} note={`${LEVELS[l].about}${l === suggestedLevel(d) ? '. Recommended' : ''}`} on={l === level} onPress={() => st.changeSettings({ level: l })} /></View>)}</Card>
        <Txt style={s.hint}>If playback crackles, choose High stability. Low latency reacts faster, but a slower phone may drop sound.</Txt>
        <View style={[s.in, s.gap]}><Heading>Recording</Heading></View>
        <Card><Row title="Microphone" note={mic.missing ? 'Not plugged in. Another one is used' : undefined} value={mic.name} onPress={mic.show} /><Line /><Row title="Delay fix" note={v.settings.speakerDelayMs === undefined ? 'Lines your voice up with the beat' : 'Measured. Tap to measure again'} value={v.settings.speakerDelayMs === undefined ? undefined : `${v.settings.speakerDelayMs.toFixed(0)} ms`} onPress={askDelay} /></Card>
        <View style={[s.in, s.gap]}><Heading>About</Heading></View>
        <Card><Row title="Test the engine" note="Shows whether everything works on this phone" onPress={() => nav.go({ name: 'phoneTest' })} /><Line /><Row title="Open-source licences" onPress={() => nav.go({ name: 'licences' })} /><Line /><Row title="This phone" note={`${d.maker} ${d.model}, Android ${d.android}, ${(d.memoryMb / 1024).toFixed(1)} GB memory`} /><Line /><Row title="Million Studio" note="Test version 0.8.0. Works without internet, adverts or an account." /></Card>
      </ScrollView>
      {mic.menu}
    </View>
  );
}

export function PhoneTest() {
  const st = studio(), v = useStudio(), [report, setReport] = useState<Report | null>(null), [step, setStep] = useState('');
  const test = (seconds: number) => st.run('Testing', async () => { try { setReport(await runSelfTest({ seconds, level: st.level(), onStep: setStep })); } finally { setStep(''); } });
  return (
    <View style={u.grow}><Top title="Engine test" />
      <ScrollView contentContainerStyle={{ padding: 20, gap: 14 }}>
        <Txt style={{ color: C.soft, lineHeight: 21 }}>Plays, records, saves and exports by itself, then says what worked. Leave the phone alone while it runs. You will hear music.</Txt>
        <Button label={step || 'Run engine test, about 1 minute'} kind="main" disabled={!!v.busy} onPress={() => test(15)} /><Button label="Run long test, about 12 minutes" disabled={!!v.busy} onPress={() => test(600)} />
        {report && <><Txt style={{ fontSize: 20, fontWeight: '700', color: report.passed ? C.brand : '#FFC24A' }}>{report.passed ? 'Everything passed' : 'Some checks did not pass'}</Txt><Button label="Share results" icon="share" kind="white" onPress={() => Share.share({ message: reportText(report) })} />{report.checks.map((c) => <View key={c.name}><Txt style={{ fontWeight: '600', color: c.pass ? C.white : '#FF5A5A' }}>{c.pass ? 'Passed' : 'Failed'}: {c.name}</Txt><Txt style={u.note}>{c.detail}</Txt></View>)}</>}
      </ScrollView></View>
  );
}

export function Guide({ kind }: { kind: string }) {
  const g = kind === 'Ideas' ? { title: 'Ideas', job: 'Stuck? Try one of these.', tips: PROMPTS } : kind === 'Shapes' ? { title: 'Song shapes', job: 'Shapes that work.', tips: [...SONG_SHAPES, 'The number beside each line of your lyrics is about how many syllables it has. Lines that match are easier to sing.'] }
    : { title: `How to write a ${kind.toLowerCase()}`, ...(SECTIONS.find((x) => x.kind === kind) ?? SECTIONS[0]) };
  return <View style={u.grow}><Top title={g.title} /><ScrollView contentContainerStyle={{ padding: 20, gap: 16 }}><Txt style={{ fontSize: 24, fontWeight: '700', lineHeight: 31 }}>{g.job}</Txt>{g.tips.map((t) => <Txt key={t} style={{ fontSize: 17, lineHeight: 26 }}>{t}</Txt>)}</ScrollView></View>;
}

const PIECES = NOTICES.split(/\n(?==)/);
export function Licences() {
  return <View style={u.grow}><Top title="Open-source licences" /><FlatList data={PIECES} keyExtractor={(_, i) => String(i)} initialNumToRender={3} windowSize={5} contentContainerStyle={{ padding: 16 }} renderItem={({ item }) => <Txt style={{ fontSize: 12, color: C.soft }}>{item}</Txt>} /></View>;
}

const s = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, height: 56 }, in: { paddingHorizontal: 6 }, gap: { marginTop: 24 }, title: { fontSize: 30, fontWeight: '800', letterSpacing: -0.6, paddingHorizontal: 6, marginBottom: 18 }, pick: { minHeight: 60, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 12 },
  tick: { width: 26, height: 26, borderRadius: 13, borderWidth: 2, borderColor: C.faint, alignItems: 'center', justifyContent: 'center' }, formats: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 }, format: { flexBasis: '48%', flexGrow: 1, height: 58, borderRadius: 16, borderWidth: 2, borderColor: C.card, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center' },
  pair: { flexDirection: 'row', marginBottom: 10 }, number: { fontSize: 18, fontWeight: '600', marginTop: 2 }, hint: { color: C.soft, fontSize: 13, lineHeight: 19, paddingHorizontal: 6, marginTop: 10 },
});
