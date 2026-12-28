// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, PanResponder, ScrollView, StyleSheet, useWindowDimensions, View, type GestureResponderEvent } from 'react-native';

import { copyRegion, deleteRegion, framesPerBar, framesPerBeat, loopOf, moveRegion, moveRegionTo, regions, setRegion, snapFrame, splitRegion, trimRegion, type Loop, type Region } from '../edit';
import { beatsPerBar, type Project } from '../format';
import { useNav } from '../nav';
import { studio, useStudio, type Clock } from '../studio';
import { Icon } from '../ui/icons';
import { Bare, Menu, Round, Tap, Txt } from '../ui/parts';
import { C } from '../ui/theme';
import { clockText, RATE } from '../ui/time';
import { pullMixer } from '../ui/slide';
import { ClipWave } from '../ui/wave';

// The timeline. The line in the middle stands still and the song moves under
// it. One finger moves through the song, two fingers zoom, press and hold
// lifts a clip: with snap it jumps from beat to beat, without it moves freely.

export const ROW = 62;
const RULER_LEFT = 60;
const EDGE = 22; // how close to the edge of a selected clip a finger trims it
const HOLD = 320; // ms before a clip is lifted

/** The song's movement, driven by the phone's graphics side between two looks at the engine. */
export function useSongMotion(scale: number, width: number) {
  const x = useRef(new Animated.Value(0)).current, [bucket, setBucket] = useState(0), last = useRef(0);
  useEffect(() => studio().onTick((c: Clock) => {
    const to = -c.position * scale;
    // While running, aim a little ahead, so the movement never waits.
    // Going back, as at the end of a loop, is a jump and never a slide.
    if (c.mode === 'stopped' || to > last.current + 1 || Math.abs(to - last.current) > width) { x.stopAnimation(); x.setValue(to); }
    else Animated.timing(x, { toValue: to - 0.08 * RATE * scale, duration: 100, easing: Easing.linear, useNativeDriver: true }).start();
    last.current = to;
    setBucket(Math.floor((c.position * scale) / (width / 2)));
  }), [scale, width, x]);
  // Points from the start of the song that are worth drawing right now.
  return { x, from: bucket * (width / 2) - width, to: bucket * (width / 2) + width * 2 };
}

export function ClockText() {
  const [text, setText] = useState('0:00.0');
  useEffect(() => studio().onTick((c) => setText(c.position < 0 ? '-' + clockText(-c.position) : clockText(c.position))), []);
  return <Txt style={s.clock}>{text}</Txt>;
}

/** Bars and beats above the tracks, and the loop: a bar to tap on or off, move and stretch. */
export function Ruler() {
  const v = useStudio(), { width } = useWindowDimensions(), scale = v.zoom / RATE, m = useSongMotion(scale, width), middle = width / 2, p = v.project;
  const beat = framesPerBeat(p) * scale, bar = beat * beatsPerBar(p), every = bar >= 44 ? 1 : bar >= 22 ? 2 : bar >= 11 ? 4 : bar >= 5.5 ? 8 : 16;
  const [held, setHeld] = useState<Loop | null>(null), loop = held ?? loopOf(p);
  const marks = [], first = loop.start * scale, last = loop.end * scale;
  for (let b = Math.max(0, Math.floor(m.from / bar)); b * bar < m.to; b++) {
    if (b % every) continue;
    marks.push(<View key={b} style={[s.bar, { left: b * bar }]}><Txt style={s.barText}>{b + 1}</Txt></View>);
    if (every === 1) for (let k = 1; k < beatsPerBar(p); k++) { const x = b * bar + k * beat; marks.push(<View key={`${b}.${k}`} style={[s.beat, { left: x }, loop.on && x > first && x < last && { borderColor: 'rgba(4,16,2,0.35)' }]} />); }
  }
  const now = useRef({ p, scale, middle }); now.current = { p, scale, middle };
  const hands = useMemo(() => {
    let mode: '' | 'left' | 'right' | 'move' | 'scrub' = '', from = 0, at = 0, was = loopOf(now.current.p);
    const near = (f: number) => { const { p: q } = now.current; return studio().view.snap ? snapFrame(q, f) : Math.max(0, f); };
    const next = (dx: number): Loop => {
      const by = dx / now.current.scale, least = framesPerBeat(now.current.p);
      if (mode === 'left') return { ...was, start: Math.min(was.end - least, near(was.start + by)) };
      if (mode === 'right') return { ...was, end: Math.max(was.start + least, near(was.end + by)) };
      const start = near(was.start + by); return { ...was, start, end: start + was.end - was.start };
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true, onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        const n = now.current;
        was = loopOf(n.p); mode = ''; from = studio().clock.position; at = from + (e.nativeEvent.locationX + RULER_LEFT - n.middle) / n.scale;
        const edge = Math.min(EDGE / n.scale, (was.end - was.start) / 3);
        if (was.on && studio().view.mode !== 'recording') { if (Math.abs(at - was.start) < edge) mode = 'left'; else if (Math.abs(at - was.end) < edge) mode = 'right'; else if (at > was.start && at < was.end) mode = 'move'; }
        if (!mode) mode = 'scrub';
      },
      onPanResponderMove: (_, g) => {
        if (Math.abs(g.dx) < 5) return;
        if (mode === 'scrub') { if (studio().view.mode === 'stopped') studio().seek(from - g.dx / now.current.scale); } else setHeld(next(g.dx));
      },
      onPanResponderRelease: (_, g) => {
        const st = studio(), q = now.current.p;
        setHeld(null);
        if (Math.abs(g.dx) >= 5) { if (mode === 'scrub') st.seek(from - g.dx / now.current.scale); else st.loop(next(g.dx)); return; }
        if (Math.abs(g.dy) > 14 || st.view.mode === 'recording') return;
        // A tap on the loop switches it. A tap anywhere else puts a loop of the same length there.
        const slack = 8 / now.current.scale, one = framesPerBar(q);
        if (at >= was.start - slack && at <= was.end + slack) st.loop({ ...was, on: !was.on });
        else if (at >= 0) { const start = Math.floor(at / one) * one; st.loop({ on: true, start, end: start + was.end - was.start }); }
      },
      onPanResponderTerminate: () => setHeld(null),
    }).panHandlers;
  }, []);
  return (
    <View style={s.ruler}>
      <View style={s.rulerLane} {...hands} accessible accessibilityRole="button" accessibilityLabel={loop.on ? 'Loop is on' : 'Loop is off'} accessibilityActions={[{ name: 'activate' }]} onAccessibilityAction={() => studio().loop({ ...loopOf(p), on: !loopOf(p).on })}>
        <Animated.View style={{ position: 'absolute', left: middle - RULER_LEFT, top: 0, bottom: 0, transform: [{ translateX: m.x }] }} pointerEvents="none">
          <View style={[s.loop, { left: first, width: Math.max(4, last - first) }, loop.on && s.loopOn]}>
            {last - first > 46 && <View style={s.loopIcon}><Icon name="loop" size={13} color={loop.on ? C.ink : C.soft} /></View>}
            {loop.on && <><View style={[s.grip, { left: 3 }]} /><View style={[s.grip, { right: 3 }]} /></>}
          </View>
          {marks}
        </Animated.View>
      </View>
      <View style={s.clockBox}><ClockText /></View>
      <View style={s.magnet}><Round icon="magnet" label={v.snap ? 'Snap to beat is on' : 'Snap to beat is off'} size={36} color={v.snap ? C.brand : C.soft} onPress={() => { studio().set({ snap: !v.snap }); studio().say(v.snap ? 'Snap off: clips move freely' : 'Snap on: clips jump to the beat'); }} /></View>
    </View>
  );
}
function useScrub(scale: number) {
  const now = useRef(scale); now.current = scale;
  return useMemo(() => {
    let from = 0;
    return PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 6 && Math.abs(g.dx) > Math.abs(g.dy), onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => { from = studio().clock.position; }, onPanResponderMove: (_, g) => { if (studio().view.mode === 'stopped') studio().seek(from - g.dx / now.current); },
      onPanResponderRelease: (_, g) => studio().seek(from - g.dx / now.current),
    }).panHandlers;
  }, []);
}

const RegionView = memo(function RegionView({ project, region, scale, top, height, on, selected, lifted, from, to }: { project: Project; region: Region; scale: number; top: number; height: number; on: boolean; selected: boolean; lifted: boolean; from: number; to: number }) {
  const left = region.start * scale, width = Math.max(4, (region.end - region.start) * scale), badge = left < from ? Math.min(from - left + 8, width - 70) : 8;
  if (left > to || left + width < from) return null;
  return (
    <View pointerEvents="none" style={[s.clip, { left, top, width, height }, on && s.clipOn, selected && s.clipChosen, lifted && s.clipLifted]}>
      {region.clips.map((c, i) => <View key={i} style={{ position: 'absolute', left: (c.startFrame - region.start) * scale, top: 0 }}><ClipWave project={project} clip={c} scale={scale} height={height - 4} color={on ? C.brand : 'rgba(232,235,230,0.62)'} from={Math.floor((from - left) / 240) * 240} to={Math.ceil((to - left) / 240) * 240} /></View>)}
      {region.takes > 1 && width > 60 && <View style={[s.takes, { left: badge }]}><Txt style={s.takesText}>{region.takes} takes</Txt></View>}
    </View>
  );
});

type Held = { id: string; start: number; end: number; row: number };

export function Tracks() {
  const v = useStudio(), nav = useNav(), { width } = useWindowDimensions(), scale = v.zoom / RATE, m = useSongMotion(scale, width), middle = width / 2;
  const [held, setHeld] = useState<Held | null>(null), [more, setMore] = useState(false), [scroll, setScroll] = useState(0), [tall, setTall] = useState(400);
  const rows = useMemo(() => v.project.tracks.map((t) => regions(v.project, t)), [v.project]);
  const act = useRef({ v, rows, scale, held, middle }); act.current = { v, rows, scale, held, middle };

  const hands = useMemo(() => {
    let mode: '' | 'scrub' | 'drag' | 'left' | 'right' | 'pinch' | 'mixer' | 'done' = '', timer: ReturnType<typeof setTimeout> | null = null, x0 = 0, y0 = 0, from = 0, spread = 0, zoom0 = 0, region: Region | null = null, row = 0;
    const cancel = () => { if (timer) clearTimeout(timer); timer = null; };
    const fingers = (e: GestureResponderEvent) => { const t = e.nativeEvent.touches; return t.length > 1 ? Math.hypot(t[0].pageX - t[1].pageX, t[0].pageY - t[1].pageY) : 0; };
    const snap = (f: number) => (act.current.v.snap ? snapFrame(act.current.v.project, f, act.current.scale * framesPerBeat(act.current.v.project) > 90 ? 4 : 1) : Math.max(0, f));
    const end = (dx: number, dy: number, cancelled: boolean, vx = 0) => {
      cancel();
      if (mode === 'mixer') { pullMixer.end(cancelled ? 0 : dx, vx, act.current.middle * 2); mode = 'done'; return; }
      const { v: now, held: h, scale: k } = act.current, st = studio();
      if (mode === 'drag' && h && !cancelled) { const t = now.project.tracks[h.row]; st.edit(t ? moveRegionTo(now.project, h.id, t.id, h.start) : moveRegion(now.project, h.id, h.start), 'Moved a clip'); }
      else if ((mode === 'left' || mode === 'right') && h && !cancelled) st.edit(trimRegion(now.project, h.id, h.start, h.end), 'Trimmed a clip');
      else if (mode === 'scrub') st.seek(from - dx / k);
      else if (mode === '' && !cancelled && Math.abs(dx) + Math.abs(dy) < 12) {
        const track = now.project.tracks[row];
        if (!track) st.set({ regionId: '' });
        else if (region && region.takes > 1 && y0 - row * ROW > ROW - 26 && now.regionId === region.id) st.set({ trackId: track.id, regionId: region.id, panel: 'takes' });
        else if (region) st.set({ trackId: track.id, regionId: now.regionId === region.id ? '' : region.id });
        else {
          // The label under the name opens the effects, as its look promises.
          const at = st.clock.position + (x0 - act.current.middle) / k, name = 40 - st.clock.position * k;
          st.set({ trackId: track.id, regionId: '', ...(at < 0 && y0 - row * ROW > ROW / 2 && x0 > name && track.role !== 'other' ? { panel: 'effects' as const } : {}) });
        }
      }
      mode = 'done';
      setHeld(null);
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      // The list may still scroll up and down, unless a clip is being held.
      onShouldBlockNativeResponder: () => false,
      onPanResponderTerminationRequest: () => mode !== 'drag' && mode !== 'left' && mode !== 'right' && mode !== 'pinch' && mode !== 'mixer',
      onPanResponderGrant: (e) => {
        const now = act.current;
        mode = ''; x0 = e.nativeEvent.locationX; y0 = e.nativeEvent.locationY; from = studio().clock.position; row = Math.floor(y0 / ROW);
        const at = from + (x0 - now.middle) / now.scale, near = EDGE / now.scale;
        region = [...(now.rows[row] ?? [])].reverse().find((r) => at >= r.start && at <= r.end) ?? null;
        if (now.v.mode === 'recording') return;
        const chosen = (now.rows[row] ?? []).find((r) => r.id === now.v.regionId);
        if (chosen && Math.abs(at - chosen.start) < near) { mode = 'left'; region = chosen; } else if (chosen && Math.abs(at - chosen.end) < near) { mode = 'right'; region = chosen; }
        if (mode && region) { setHeld({ id: region.id, start: region.start, end: region.end, row }); return; }
        if (region) { const r = region; timer = setTimeout(() => { if (mode === '') { mode = 'drag'; studio().set({ trackId: act.current.v.project.tracks[row].id, regionId: r.id }); setHeld({ id: r.id, start: r.start, end: r.end, row }); } }, HOLD); }
      },
      onPanResponderMove: (e, g) => {
        const now = act.current, gap = fingers(e);
        if (gap && (mode === '' || mode === 'scrub')) { cancel(); mode = 'pinch'; spread = gap; zoom0 = now.v.zoom; return; }
        if (mode === 'pinch') { if (gap) studio().set({ zoom: Math.max(6, Math.min(400, (zoom0 * gap) / spread)) }); return; }
        if (mode === '' && Math.abs(g.dx) > 6 && Math.abs(g.dx) > Math.abs(g.dy)) {
          cancel();
          // To the right from the left side, or at the very start of the song where there is nothing to go back to, brings in the mixer.
          mode = g.dx > 0 && now.v.mode !== 'recording' && (x0 < 48 || from <= 0) ? 'mixer' : 'scrub';
          if (mode === 'mixer') pullMixer.start(now.middle * 2);
        }
        if (mode === 'mixer') { pullMixer.move(g.dx, now.middle * 2); return; }
        if (mode === '' && Math.abs(g.dy) > 8) cancel();
        if (mode === 'scrub' && now.v.mode === 'stopped') studio().seek(from - g.dx / now.scale);
        if (!region) return;
        const by = g.dx / now.scale;
        if (mode === 'drag') { const start = Math.round(snap(region.start + by)), to = Math.max(0, Math.min(now.v.project.tracks.length - 1, row + Math.round(g.dy / ROW))); setHeld({ id: region.id, start, end: start + region.end - region.start, row: to }); }
        if (mode === 'left') setHeld({ id: region.id, start: Math.min(region.end - 480, snap(region.start + by)), end: region.end, row });
        if (mode === 'right') setHeld({ id: region.id, start: region.start, end: Math.max(region.start + 480, snap(region.end + by)), row });
      },
      onPanResponderRelease: (_, g) => end(g.dx, g.dy, false, g.vx),
      onPanResponderTerminate: (_, g) => end(g.dx, g.dy, true),
    }).panHandlers;
  }, []);

  const p = v.project, chosenRow = rows.findIndex((r) => r.some((x) => x.id === v.regionId)), chosen = chosenRow >= 0 ? rows[chosenRow].find((x) => x.id === v.regionId)! : null;
  const st = studio(), high = Math.max(tall, p.tracks.length * ROW + 130);
  let toolsTop = (chosenRow + 1) * ROW - scroll + 6;
  if (toolsTop > tall - 50) toolsTop = chosenRow * ROW - scroll - 46;
  return (
    <View style={s.area} onLayout={(e) => setTall(e.nativeEvent.layout.height)}>
      <ScrollView scrollEnabled={!held} onScroll={(e) => setScroll(e.nativeEvent.contentOffset.y)} scrollEventThrottle={32} showsVerticalScrollIndicator={false} contentContainerStyle={{ height: high }}>
        <View style={{ height: high }} {...hands} accessible accessibilityLabel={`Timeline with ${p.tracks.length} tracks`}>
          {p.tracks.map((t, i) => <View key={t.id} pointerEvents="none" style={[s.row, { top: i * ROW }, t.id === v.trackId && s.rowOn]} />)}
          <Animated.View pointerEvents="none" style={{ position: 'absolute', left: middle, top: 0, transform: [{ translateX: m.x }] }}>
            {m.from < 0 && p.tracks.map((t, i) => (
              <View key={t.id} style={[s.name, { top: i * ROW, left: 40 - middle, width: middle - 46 }]}>
                <Txt lines={1} style={[s.nameText, t.id === v.trackId && { color: C.brand }]}>{t.name}</Txt>
                <View style={[s.fx, t.id === v.trackId && t.effects.some((e) => e.enabled) && { backgroundColor: C.brand }]}><Txt style={[s.fxText, t.id === v.trackId && t.effects.some((e) => e.enabled) && { color: C.ink }]}>{t.mute ? 'Muted' : t.effects.some((e) => e.enabled) ? 'FX on' : '+ FX'}</Txt></View>
              </View>
            ))}
            {rows.map((list, i) => list.map((r) => {
              const h = held?.id === r.id ? held : null, shown = h ? moved(r, h) : r;
              return <RegionView key={r.id} project={p} region={shown} scale={scale} top={(h?.row ?? i) * ROW + 4} height={ROW - 9} on={p.tracks[i].id === v.trackId} selected={r.id === v.regionId} lifted={!!h} from={m.from} to={m.to} />;
            }))}
            {chosen && !held && [chosen.start, chosen.end].map((f, k) => <View key={k} style={[s.handle, { left: f * scale - 7, top: chosenRow * ROW + ROW / 2 - 8 }]} />)}
          </Animated.View>
          {p.tracks.map((t, i) => <View key={t.id} pointerEvents="none" style={[s.icon, { top: i * ROW }, t.id === v.trackId && { backgroundColor: C.brandRow }]}><Icon name={t.role === 'voice' ? 'mic' : 'note'} size={18} color={t.id === v.trackId ? C.brand : t.mute ? C.faint : C.white} />{t.effects.some((e) => e.enabled) && <Txt style={[s.iconFx, t.id === v.trackId && { color: C.brand }]}>FX</Txt>}</View>)}
          <View style={[s.add, { top: p.tracks.length * ROW + 7 }]}><Tap label="Add track" onPress={() => nav.go({ name: 'newTrack' })} style={s.addButton}><Icon name="plus" size={21} /></Tap></View>
        </View>
      </ScrollView>
      <View pointerEvents="none" style={[s.playhead, { left: middle - 1 }]}><View style={s.dot} /></View>
      {chosen && !held && (
        <View style={[s.tools, { top: Math.max(4, toolsTop) }]}>
          <Bare icon="split" label="Split at the line" onPress={() => { const r = splitRegion(p, chosen.id, st.clock.position); if (r) { st.edit(r.project, 'Split a clip'); st.set({ regionId: r.right }); } else st.say('Move the song until the line is where you want to cut.'); }} />
          <Bare icon="trash" label="Delete clip" onPress={() => st.edit(deleteRegion(p, chosen.id), 'Deleted a clip')} />
          <Bare icon="dup" label="Copy clip" onPress={() => { const r = copyRegion(p, chosen.id); if (r) { st.edit(r.project, 'Copied a clip'); st.set({ regionId: r.copy }); } }} />
          <Bare icon="loop" label="Loop this clip" onPress={() => st.loop({ on: true, start: chosen.start, end: chosen.end })} />
          <Bare icon="more" label="More for this clip" onPress={() => setMore(true)} />
        </View>
      )}
      <View style={s.bring}><Round icon="note" label="Import a sound" size={46} onPress={() => st.importFile()} /></View>
      <Menu title={chosen ? `${chosen.name}, volume ${chosen.group.gainDb > 0 ? '+' : ''}${chosen.group.gainDb} dB` : ''} onClose={() => setMore(false)} items={more && chosen ? [
        ...(chosen.takes > 1 ? [{ label: `Show ${chosen.takes} takes`, icon: 'mic' as const, onPress: () => st.set({ panel: 'takes' }) }] : []),
        { label: 'Louder', note: '2 dB up', onPress: () => st.edit(setRegion(p, chosen.id, { gainDb: Math.min(24, chosen.group.gainDb + 2) }), 'Changed a clip') },
        { label: 'Quieter', note: '2 dB down', onPress: () => st.edit(setRegion(p, chosen.id, { gainDb: Math.max(-60, chosen.group.gainDb - 2) }), 'Changed a clip') },
        { label: chosen.group.fadeInFrames ? 'Remove fade in' : 'Fade in', note: 'One beat long', onPress: () => st.edit(setRegion(p, chosen.id, { fadeInFrames: chosen.group.fadeInFrames ? 0 : Math.round(framesPerBeat(p)) }), 'Changed a clip') },
        { label: chosen.group.fadeOutFrames ? 'Remove fade out' : 'Fade out', note: 'One beat long', onPress: () => st.edit(setRegion(p, chosen.id, { fadeOutFrames: chosen.group.fadeOutFrames ? 0 : Math.round(framesPerBeat(p)) }), 'Changed a clip') },
        { label: 'A touch earlier', note: '5 thousandths of a second', onPress: () => st.edit(moveRegion(p, chosen.id, chosen.start - 240), 'Moved a clip') },
        { label: 'A touch later', note: '5 thousandths of a second', onPress: () => st.edit(moveRegion(p, chosen.id, chosen.start + 240), 'Moved a clip') },
      ] : null} />
    </View>
  );
}
/** How a clip looks while a finger holds it. The song changes only at the end. */
function moved(r: Region, h: Held): Region {
  if (h.end - h.start === r.end - r.start) { const by = h.start - r.start; return { ...r, start: h.start, end: h.end, clips: r.clips.map((c) => ({ ...c, startFrame: c.startFrame + by })) }; }
  return { ...r, start: h.start, end: h.end };
}

/** The voice panel's big picture of the selected track. */
export function BigLane({ height }: { height: number }) {
  const v = useStudio(), { width } = useWindowDimensions(), scale = v.zoom / RATE, m = useSongMotion(scale, width), track = v.project.tracks.find((t) => t.id === v.trackId), drag = useScrub(scale);
  const list = useMemo(() => (track ? regions(v.project, track) : []), [v.project, track]);
  return (
    <View style={{ height, overflow: 'hidden' }} {...drag}>
      <View style={[s.base, { top: height / 2 }]} />
      <Animated.View pointerEvents="none" style={{ position: 'absolute', left: width / 2, top: 0, transform: [{ translateX: m.x }] }}>
        {v.mode !== 'recording' && list.map((r) => <RegionView key={r.id} project={v.project} region={r} scale={scale} top={10} height={height - 20} on selected={r.id === v.lastTake} lifted={false} from={m.from} to={m.to} />)}
      </Animated.View>
      <View pointerEvents="none" style={[s.playhead, { left: width / 2 - 1 }]}><View style={s.dot} /></View>
    </View>
  );
}

const s = StyleSheet.create({
  area: { flex: 1, overflow: 'hidden' }, clock: { fontSize: 13, fontWeight: '500', fontVariant: ['tabular-nums'] }, clockBox: { position: 'absolute', left: 0, top: 0, bottom: 0, paddingLeft: 14, paddingRight: 8, justifyContent: 'center', backgroundColor: C.black },
  ruler: { height: 36 }, rulerLane: { position: 'absolute', left: RULER_LEFT, right: 50, top: 0, bottom: 0, overflow: 'hidden' }, loop: { position: 'absolute', top: 17, height: 18, borderRadius: 5, backgroundColor: '#1A2A15', borderWidth: 1, borderColor: '#2D4425' }, loopOn: { backgroundColor: C.brand, borderColor: C.brand }, loopIcon: { position: 'absolute', left: 11, top: 1 }, grip: { position: 'absolute', top: 3, bottom: 3, width: 3, borderRadius: 2, backgroundColor: 'rgba(4,16,2,0.55)' }, magnet: { position: 'absolute', right: 12, top: 0 },
  bar: { position: 'absolute', top: 0, bottom: 0, borderLeftWidth: 1, borderColor: 'rgba(255,255,255,0.45)', paddingLeft: 5, width: 50 }, barText: { fontSize: 11, color: 'rgba(255,255,255,0.78)' }, beat: { position: 'absolute', bottom: 0, height: 10, borderLeftWidth: 1, borderColor: 'rgba(255,255,255,0.25)' },
  row: { position: 'absolute', left: 0, right: 0, height: ROW - 1 }, rowOn: { backgroundColor: C.brandRow }, icon: { position: 'absolute', left: 0, width: 34, height: ROW - 1, alignItems: 'center', justifyContent: 'center', gap: 3, backgroundColor: C.black }, iconFx: { fontSize: 9, fontWeight: '800', color: C.soft },
  name: { position: 'absolute', height: ROW - 1, justifyContent: 'center', alignItems: 'flex-start', gap: 4 }, nameText: { fontSize: 13, fontWeight: '600' }, fx: { borderRadius: 9, paddingHorizontal: 8, paddingVertical: 2, backgroundColor: C.chip }, fxText: { fontSize: 11, fontWeight: '700' },
  clip: { position: 'absolute', borderRadius: 9, overflow: 'hidden', backgroundColor: C.clip, borderWidth: 1, borderColor: '#343834' }, clipOn: { backgroundColor: C.brandDark, borderColor: C.brandLine }, clipChosen: { borderWidth: 2, borderColor: C.white }, clipLifted: { opacity: 0.85, borderColor: C.white },
  takes: { position: 'absolute', bottom: 3, borderRadius: 8, paddingHorizontal: 7, paddingVertical: 1, backgroundColor: C.brand }, takesText: { color: C.ink, fontSize: 11, fontWeight: '700' }, handle: { position: 'absolute', width: 15, height: 15, borderRadius: 8, backgroundColor: C.white },
  add: { position: 'absolute', left: 12 }, addButton: { width: 48, height: 48, borderRadius: 14, backgroundColor: C.card, borderWidth: 1, borderColor: C.cardLine, alignItems: 'center', justifyContent: 'center' },
  playhead: { position: 'absolute', top: 0, bottom: 0, width: 2, backgroundColor: C.white }, dot: { position: 'absolute', left: -4, top: 0, width: 10, height: 10, borderRadius: 5, backgroundColor: C.white }, base: { position: 'absolute', left: 0, right: 0, height: 1, backgroundColor: C.brand, opacity: 0.45 },
  tools: { position: 'absolute', right: 10, flexDirection: 'row', borderRadius: 22, backgroundColor: C.glass, borderWidth: 1, borderColor: C.glassLine, paddingHorizontal: 4, height: 42, alignItems: 'center' }, bring: { position: 'absolute', right: 14, bottom: 12 },
});
