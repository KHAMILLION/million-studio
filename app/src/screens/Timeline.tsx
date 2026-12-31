// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, PanResponder, StyleSheet, useWindowDimensions, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { crossed, findRegion, framesPerBar, framesPerBeat, gridLevels, gridLine, loopOf, moveRegion, moveRegionTo, moveRegions, reachOf, regions, rejoin, snapLine, splitRegion, treatmentOf, trimRegion, type Loop, type Region } from '../edit';
import { fxOn } from '../effects';
import { targetOf } from '../lanes';
import { soundTracks } from '../routes';
import { beatsPerBar, type Project, type Track } from '../format';
import { engine } from '../engine';
import { useNav } from '../nav';
import { Finger } from '../scroll';
import { studio, useStudio } from '../studio';
import { Icon } from '../ui/icons';
import { anchorAt, Bare, Button, Menu, MenuButton, Round, Tap, Txt, u, type MenuItem } from '../ui/parts';
import { TrackIcon } from '../ui/TrackIcon';
import { C, colorOfTrack, tint } from '../ui/theme';
import { CLOCK_NAMES, clockIn, CLOCKS, RATE, type ClockKind } from '../ui/time';
import { pullMixer } from '../ui/slide';
import { ClipWave } from '../ui/wave';
import { gainText } from './ClipTool';
import { Pinch, Playhead, useScrub, useSongMotion } from '../ui/song';
import { kindOf } from '../timefx';
import { DotTools, LaneChip, LaneView, LANE } from './Lines';
import { PartStrip, PartsMenu } from './SongParts';
import { TrackMenu } from './TrackMenu';
import { KeptScroll } from '../ui/keep';

// The timeline. The line in the middle stands still and the song moves under
// it. One finger moves through the song, two fingers zoom, press and hold
// lifts a clip: with snap it jumps from beat to beat, without it moves freely.

export const ROW = 62;
const RULER_LEFT = 78;
const REACH = 30; // how far beside its ends the loop can still be taken hold of
const SIDE = 44; // from here to the left edge, a finger brings in the mixer
const SHORT = 480; // frames, the shortest clip
const EDGE = 22; // how close to the edge of a selected clip a finger trims it
const HOLD = 320; // ms before a clip is lifted

/** A tap counts in another way: time, bars and beats, milliseconds, video frames. Holding it opens the parts of the song. */
function ClockBox({ onHold }: { onHold: (x: number, y: number) => void }) {
  const v = useStudio(), st = studio(), kind: ClockKind = CLOCKS.find((k) => k === v.settings.clock) ?? 'time', beat = framesPerBeat(v.project), perBar = beatsPerBar(v.project), [text, setText] = useState('0:00.0');
  useEffect(() => studio().onTick((c) => setText(clockIn(kind, c.position, beat, perBar))), [kind, beat, perBar]);
  const next = () => { const to = CLOCKS[(CLOCKS.indexOf(kind) + 1) % CLOCKS.length]; engine.feel(); void st.changeSettings({ clock: to }); st.say(CLOCK_NAMES[to]); };
  return <Tap label={`${CLOCK_NAMES[kind]}. Tap for another clock`} onPress={next} onLongPress={v.mode === 'recording' ? undefined : onHold} style={s.clockPill}><Txt lines={1} style={s.clock}>{text}</Txt></Tap>;
}

/** Where the button beside Record goes back to. */
function Mark({ scale }: { scale: number }) {
  const [at, setAt] = useState(studio().clock.mark);
  useEffect(() => studio().onTick((c) => setAt(c.mark)), []);
  return <Svg width={12} height={9} style={{ position: 'absolute', left: at * scale - 6, top: 0 }}><Path d="M1 0.500H11L6 8.500Z" fill={C.brand} /></Svg>;
}
/** The numbers of the bars above the tracks, and the loop: a bar to tap on or off, move and stretch. No lines here, they stand behind the clips. */
export function Ruler() {
  const v = useStudio(), { width } = useWindowDimensions(), scale = v.zoom / RATE, m = useSongMotion(scale, width), middle = width / 2, p = v.project;
  const beat = framesPerBeat(p) * scale, bar = beat * beatsPerBar(p), every = [1, 2, 4, 8, 16, 32, 64].find((n) => n * bar >= 44) ?? 128;
  const [held, setHeld] = useState<Loop | null>(null), fix = v.fix, loop = held ?? (fix ? { on: true, start: fix.start, end: fix.end } : loopOf(p)), [ask, setAsk] = useState<{ fresh?: boolean } | null>(null);
  const marks = [], first = loop.start * scale, last = loop.end * scale, wide = last - first;
  for (let b = Math.max(0, Math.floor(m.from / bar / every) * every); b * bar < m.to; b += every) marks.push(<View key={b} style={[s.bar, { left: b * bar }]}><Txt style={s.barText}>{b + 1}</Txt></View>);
  const now = useRef({ p, scale, middle }); now.current = { p, scale, middle };
  const hands = useMemo(() => {
    let mode: '' | 'left' | 'right' | 'move' | 'scrub' | 'done' = '', from = 0, at = 0, was = loopOf(now.current.p), gliding = false, timer: ReturnType<typeof setTimeout> | null = null;
    // While a line is sung again, the ruler marks that line instead of the loop.
    const marked = (): Loop => { const f = studio().view.fix; return f ? { on: true, start: f.start, end: f.end } : loopOf(now.current.p); }, cancel = () => { if (timer) clearTimeout(timer); timer = null; };
    const finger = new Finger();
    const near = (f: number) => { const { p: q } = now.current; return studio().view.snap && !studio().view.fix ? snapLine(q, f, now.current.scale) : Math.max(0, f); };
    const next = (dx: number): Loop => {
      const by = dx / now.current.scale, least = studio().view.fix ? 9600 : framesPerBeat(now.current.p) / 2;
      // An end that is pulled over the other one goes on there.
      if (mode === 'left') return { ...was, ...crossed(was.end, near(was.start + by), least) };
      if (mode === 'right') return { ...was, ...crossed(was.start, near(was.end + by), least) };
      const start = near(was.start + by); return { ...was, start, end: start + was.end - was.start };
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true, onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        const n = now.current;
        gliding = studio().grab(); finger.reset();
        was = marked(); mode = ''; const { pageX, pageY } = e.nativeEvent; from = studio().clock.position; at = from + (pageX - n.middle) / n.scale;
        const long = was.end - was.start, out = REACH / n.scale, inside = Math.min(EDGE / n.scale, long / 3), mid = (was.start + was.end) / 2;
        if (was.on && studio().view.mode !== 'recording' && at > was.start - out && at < was.end + out) {
          // However small the loop is, there is room beside it to take hold of its ends.
          if (long * n.scale < REACH) mode = at < mid ? 'left' : 'right';
          else mode = at < was.start + inside ? 'left' : at > was.end - inside ? 'right' : 'move';
        }
        if (!mode) mode = 'scrub';
        if (!gliding && studio().view.mode !== 'recording' && !studio().view.fix) timer = setTimeout(() => { mode = 'done'; engine.feel('lift'); studio().letGo(); setHeld(null); anchorAt(pageX, pageY); setAsk({ fresh: true }); }, 420);
      },
      onPanResponderMove: (_, g) => {
        finger.add(g.dx);
        if (Math.abs(g.dx) + Math.abs(g.dy) > 8) cancel();
        if (Math.abs(g.dx) < 5 || mode === 'done') return;
        if (mode === 'scrub') studio().drag(from - g.dx / now.current.scale, finger.speed()); else setHeld(next(g.dx));
      },
      onPanResponderRelease: (_, g) => {
        const st = studio(), q = now.current.p;
        setHeld(null); cancel();
        if (mode === 'done') return;
        if (Math.abs(g.dx) >= 5) { if (mode === 'scrub') st.fling(finger.speed()); else { st.letGo(); const l = next(g.dx); if (st.view.fix) st.setFix(l.start, l.end); else st.loop(l); } return; }
        st.letGo();
        if (gliding) return;
        if (Math.abs(g.dy) > 14 || st.view.mode === 'recording' || st.view.fix) return;
        // A tap on the loop switches it. A tap anywhere else puts a loop of the same length there.
        const slack = 8 / now.current.scale, one = framesPerBar(q);
        if (at >= was.start - slack && at <= was.end + slack) st.loop({ ...was, on: !was.on });
        else if (at >= 0) { const start = Math.floor(at / one) * one; st.loop({ on: true, start, end: start + was.end - was.start }); }
      },
      onPanResponderTerminate: () => { cancel(); studio().letGo(); setHeld(null); },
    }).panHandlers;
  }, []);
  const ink = fix ? '#2B0505' : C.ink;
  return <>
    <View style={s.ruler}>
      <View style={s.rulerLane} {...hands} accessible accessibilityRole="button" accessibilityLabel={fix ? 'The line that is sung again' : loop.on ? 'Loop is on' : 'Loop is off'} accessibilityActions={[{ name: 'activate' }]} onAccessibilityAction={() => studio().loop({ ...loopOf(p), on: !loopOf(p).on })}>
        <Animated.View style={{ position: 'absolute', left: middle - RULER_LEFT, top: 0, bottom: 0, transform: [{ translateX: m.x }] }} pointerEvents="none">
          <View style={[s.loop, { left: first, width: Math.max(4, last - first) }, loop.on && s.loopOn, fix && { backgroundColor: C.bad }]}>
            {/* However short the loop looks, its sign stays: inside when there is room, otherwise right behind it. */}
            <View style={[s.loopIcon, wide <= 46 && { left: wide >= 17 ? (wide - 13) / 2 : wide + 11 }]}><Icon name={fix ? 'mic' : 'loop'} size={13} color={loop.on ? (wide >= 17 ? ink : fix ? C.bad : C.brand) : C.soft} /></View>
            {loop.on && wide > 30 && <><View style={[s.grip, { left: 3 }]} /><View style={[s.grip, { right: 3 }]} /></>}
          </View>
          {loop.on && wide <= 30 && [first - 7, last + 3].map((x, i) => <View key={`g${i}`} style={[s.gripOut, { left: x }, fix && { backgroundColor: C.bad }]} />)}
          {marks}
          <Mark scale={scale} />
        </Animated.View>
      </View>
      <View style={s.clockBox}><ClockBox onHold={(x, y) => { anchorAt(x, y); setAsk({}); }} /></View>
      <View style={s.magnet}><Tap label={v.snap ? 'Snap to beat is on' : 'Snap to beat is off'} on={v.snap} onPress={() => { engine.feel(); studio().set({ snap: !v.snap }); }} style={s.snap}><Icon name="magnet" size={17} color={v.snap ? C.brand : C.soft} /></Tap></View>
    </View>
    {!!p.parts?.length && <PartStrip />}
    <PartsMenu open={!!ask} fresh={ask?.fresh} onClose={() => setAsk(null)} />
  </>;
}
/** What was changed about a clip, as short as possible: "+3, 1.25x". */
function aboutClip(p: Project, r: Region): string {
  const o = p.assets.find((a) => a.id === r.clips[0]?.asset)?.origin, g = r.group.gainDb;
  return [g ? gainText(g) : '', o?.semitones ? `${o.semitones > 0 ? '+' : ''}${o.semitones} st` : '', o && o.speed !== 1 ? `${o.speed.toFixed(2)}x` : '', o?.reverse ? 'Reversed' : '', o?.denoise ? 'Clean' : ''].filter(Boolean).join(', ');
}
const RegionView = memo(function RegionView({ project, region, scale, top, height, on, color, selected, lifted, from, to }: { project: Project; region: Region; scale: number; top: number; height: number; on: boolean; /** The colour of its track, when it has one of its own. */ color?: string; selected: boolean; lifted: boolean; from: number; to: number }) {
  const left = region.start * scale, width = Math.max(4, (region.end - region.start) * scale), a = Math.max(left, from), b = Math.min(left + width, to), off = left - a, tile = (x: number) => Math.floor(x / 240) * 240;
  if (left > to || left + width < from) return null;
  const about = aboutClip(project, region), ink = color ?? C.brand;
  // Only the piece near the screen is there at all. A long song zoomed in would be a view of a hundred thousand points, which phones cannot draw.
  return (
    <View pointerEvents="none" style={[s.clip, { left: a, top, width: b - a, height }, a > left && s.cutLeft, b < left + width - 0.5 && s.cutRight, (on || color) && { backgroundColor: tint(ink, on ? 0.25 : 0.15) }, selected && s.clipChosen, lifted && s.clipLifted]}>
      {region.clips.map((c, i) => <View key={i} style={{ position: 'absolute', left: off + (c.startFrame - region.start) * scale, top: 0 }}><ClipWave project={project} clip={c} scale={scale} height={height - 4} color={on ? ink : color ? `${color}B0` : 'rgba(232,235,230,0.62)'} from={tile(a - c.startFrame * scale)} to={tile(b - c.startFrame * scale) + 240} /></View>)}
      {([['in', region.group.fadeInFrames], ['out', region.group.fadeOutFrames]] as const).map(([side, f]) => { const w = Math.min(width, f * scale); return w < 3 ? null : <Svg key={side} width={w} height={height} style={{ position: 'absolute', top: 0, left: side === 'in' ? off : off + width - w }}><Path d={side === 'in' ? `M0 0H${w}L0 ${height}Z` : `M0 0H${w}V${height}Z`} fill="#000000" fillOpacity={0.6} /><Path d={side === 'in' ? `M0 ${height}L${w} 0` : `M0 0L${w} ${height}`} stroke={C.white} strokeOpacity={0.8} strokeWidth={1.4} /></Svg>; })}
      {width > 60 && (region.takes > 1 || about !== '') && <View style={s.badges}>{region.takes > 1 && <View style={[s.takes, { backgroundColor: ink }]}><Txt style={s.takesText}>{region.takes} takes</Txt></View>}{about !== '' && <View style={[s.takes, { backgroundColor: 'rgba(0,0,0,0.6)' }]}><Txt style={[s.takesText, { color: C.white }]}>{about}</Txt></View>}</View>}
    </View>
  );
});

type Held = { id: string; start: number; end: number; row: number; /** Several clips go together: this far, and this many tracks down. */ all?: { by: number; rows: number } };
/** The frame that is pulled over the song to choose several clips: frames across, points down. */
type Box = { from: number; to: number; top: number; bottom: number };

const GROUND = '#212121', SHADE = '#1A1A1A'; // the floor of the song, and every other four bars
/** The lines behind the clips. Dark on grey: a bar almost black, and every finer line lighter. A finer one comes up softly as the song is zoomed in, long before it is wide enough to be busy. */
const Grid = memo(function Grid({ project, scale, from, to, height }: { project: Project; scale: number; from: number; to: number; height: number }) {
  const all = gridLevels(project), bar = framesPerBar(project), least = gridLine(project, scale), first = Math.max(0, from), out = [], four = Math.max(bar * 4, least * 2) * scale;
  out.push(<View key="ground" style={{ position: 'absolute', left: first, top: 0, width: Math.max(0, to - first), height, backgroundColor: GROUND }} />);
  for (let i = Math.max(0, Math.floor(from / four)); i * four < to; i++) if (i % 2) out.push(<View key={`f${i}`} style={{ position: 'absolute', left: i * four, top: 0, width: four, height, backgroundColor: SHADE }} />);
  // Each line belongs to the coarsest level it lies on.
  const shown = all.filter((n) => n >= least - 1), step = least * scale;
  for (let i = Math.max(0, Math.floor(from / step)); i * step < to; i++) {
    const f = i * least, k = shown.findIndex((n) => Math.abs(f / n - Math.round(f / n)) < 1e-6), n = shown[k], depth = Math.max(0, all.indexOf(n) - all.indexOf(bar));
    const strong = [0.95, 0.72, 0.58, 0.42, 0.3][Math.min(4, depth)], come = n === least ? Math.min(1, 0.45 + (n * scale - 9) / 16) : 1;
    out.push(<View key={i} style={{ position: 'absolute', left: i * step, top: 0, width: 1, height, backgroundColor: `rgba(0,0,0,${(strong * come).toFixed(2)})` }} />);
  }
  return <>{out}</>;
});
/** Is a tap this far from the left end of a clip on its "3 takes" label? */
const onPill = (x: number, takes: number): boolean => x > 0 && x < 72 + String(takes).length * 7;

export function Tracks() {
  const v = useStudio(), nav = useNav(), { width } = useWindowDimensions(), scale = v.zoom / RATE, m = useSongMotion(scale, width), middle = width / 2;
  const [held, setHeld] = useState<Held | null>(null), [box, setBox] = useState<Box | null>(null), [scroll, setScroll] = useState(0), [tall, setTall] = useState(400), [across, setAcross] = useState(false), [trackMenu, setTrackMenu] = useState('');
  // Groups and shared effects have no sound of their own, so they stand in the mixer and not here. They come last in the song, so a row is also the place of its track.
  const list = useMemo(() => soundTracks(v.project), [v.project]), rows = useMemo(() => list.map((t) => regions(v.project, t)), [v.project, list]);
  // The lines of a track stand right under it and move the next ones down.
  const linesOf = (t: Track): string[] => (v.lines[t.id] ?? []).filter((x) => targetOf(v.project, t, x)), tops: number[] = [];
  let bottom = 0;
  for (const t of list) { tops.push(bottom); bottom += ROW + linesOf(t).length * LANE; }
  const act = useRef({ v, rows, scale, held, middle, tops, list }); act.current = { v, rows, scale, held, middle, tops, list };

  const hands = useMemo(() => {
    let mode: '' | 'scrub' | 'drag' | 'left' | 'right' | 'pinch' | 'mixer' | 'box' | 'done' = '', roll: ReturnType<typeof setInterval> | null = null, corner = 0, inBox: Box | null = null, timer: ReturnType<typeof setTimeout> | null = null, x0 = 0, y0 = 0, from = 0, begin = 0, last = 0, gliding = false, ready = false, region: Region | null = null, row = 0;
    const finger = new Finger(), pinch = new Pinch();
    const cancel = () => { if (timer) clearTimeout(timer); timer = null; };
    /** Which clips the frame touches. */
    const caught = (b: Box): string[] => { const { rows: r, tops: t } = act.current, [a, z] = [Math.min(b.from, b.to), Math.max(b.from, b.to)], [up, low] = [Math.min(b.top, b.bottom), Math.max(b.top, b.bottom)]; return r.flatMap((row, i) => (low < t[i] + 4 || up > t[i] + ROW - 5 ? [] : row.filter((x) => x.start < z && x.end > a).map((x) => x.id))); };
    const pull = (x: number, y: number) => {
      const { scale: k, middle: m0 } = act.current, to = studio().clock.position + (x - m0) / k, before = inBox ? caught(inBox).length : 0;
      inBox = { from: corner, to, top: y0, bottom: y };
      const ids = caught(inBox);
      if (ids.length !== before) engine.feel();
      setBox(inBox);
      studio().set({ many: ids, regionId: '' });
    };
    const snap = (f: number) => { const { v: n, scale: k } = act.current, to = n.snap ? snapLine(n.project, f, k) : Math.max(0, f); if (n.snap && to !== last) { if (last) engine.feel(); last = to; } return to; };
    const end = (dx: number, dy: number, cancelled: boolean, vx = 0) => {
      cancel(); setAcross(false);
      if (roll) clearInterval(roll); roll = null;
      if (mode === 'pinch') pinch.end();
      if (mode === 'box') { mode = 'done'; studio().letGo(); setBox(null); studio().choose(inBox ? caught(inBox) : []); inBox = null; return; }
      if (mode === 'mixer') { pullMixer.end(cancelled ? 0 : dx, vx, act.current.middle * 2); mode = 'done'; return; }
      const { v: now, held: h, scale: k, tops: at, list: all } = act.current, st = studio();
      if (mode === 'scrub') { st.fling(finger.speed()); mode = 'done'; return; }
      st.letGo();
      if (mode === 'drag' && h?.all && !cancelled) st.edit(moveRegions(now.project, now.many, h.all.by, h.all.rows), 'Moved clips');
      else if (mode === 'drag' && h && !cancelled) { const t = all[h.row]; st.edit(t ? moveRegionTo(now.project, h.id, t.id, h.start) : moveRegion(now.project, h.id, h.start), 'Moved a clip'); }
      else if ((mode === 'left' || mode === 'right') && h && !cancelled) st.edit(trimRegion(now.project, h.id, h.start, h.end), 'Trimmed a clip');
      else if (mode === '' && !cancelled && !gliding && Math.abs(dx) + Math.abs(dy) < 12) {
        const track = all[row], inRow = y0 - at[row];
        if (now.tool) st.closeTool();
        // While several are chosen, a tap adds one or takes it out again. A tap beside them ends it.
        if (now.many.length) { const { many } = now; st.choose(!region ? [] : many.includes(region.id) ? many.filter((x) => x !== region!.id) : [...many, region.id]); }
        else if (!track) st.set({ regionId: '' });
        else if (region && region.takes > 1 && !now.tool && inRow > ROW - 30 && onPill(x0 - (act.current.middle + (region.start - st.clock.position) * k), region.takes)) st.set({ trackId: track.id, regionId: region.id, panel: 'takes' });
        else if (region) st.set({ trackId: track.id, regionId: now.regionId === region.id && !now.tool ? '' : region.id });
        else {
          // Only the label under the name opens the effects. The room around it chooses the track.
          const place = st.clock.position + (x0 - act.current.middle) / k, label = x0 - (40 - st.clock.position * k);
          st.set({ trackId: track.id, regionId: '', spot: place >= 0, ...(place < 0 && inRow > ROW / 2 - 3 && label > -8 && label < 58 && track.role !== 'other' ? { panel: 'effects' as const } : {}) });
        }
      }
      mode = 'done';
      setHeld(null);
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      // The list may still scroll up and down, unless the finger is doing something else.
      onShouldBlockNativeResponder: () => false,
      onPanResponderTerminationRequest: () => mode === '' || mode === 'done',
      onPanResponderGrant: (e) => {
        const now = act.current;
        gliding = studio().grab(); finger.reset(); last = 0; ready = false;
        mode = ''; x0 = e.nativeEvent.pageX; y0 = e.nativeEvent.locationY; from = studio().clock.position; row = now.tops.findIndex((y, i) => y0 >= y && y0 < (now.tops[i + 1] ?? Infinity) && y0 < y + ROW); if (row < 0) row = now.list.length;
        const at = from + (x0 - now.middle) / now.scale, near = EDGE / now.scale, { pageX, pageY } = e.nativeEvent;
        region = [...(now.rows[row] ?? [])].reverse().find((r) => at >= r.start && at <= r.end) ?? null;
        // While a clip tool is open, a finger only moves the song.
        if (now.v.mode === 'recording' || now.v.tool || gliding) return;
        const chosen = (now.rows[row] ?? []).find((r) => r.id === now.v.regionId);
        // Its edges are pulled in or out, everything between them moves it. However short it is, there is room for both.
        const inner = chosen ? Math.min(near, (chosen.end - chosen.start) / 3.5) : 0;
        if (x0 < SIDE) { /* the mixer waits here */ } else if (chosen && at > chosen.start - near && at < chosen.start + inner) { mode = 'left'; region = chosen; } else if (chosen && at > chosen.end - inner && at < chosen.end + near) { mode = 'right'; region = chosen; }
        ready = !mode && !!region && (region.id === chosen?.id || now.v.many.includes(region.id)) && x0 >= SIDE;
        // From here on the list stands still, or it would take the finger away.
        if (mode || ready) setAcross(true);
        if (mode && region) { setHeld({ id: region.id, start: region.start, end: region.end, row }); return; }
        const track = now.list[row];
        if (region && x0 > 34) { const r = region; timer = setTimeout(() => { if (mode === '') { mode = 'drag'; engine.feel('lift'); if (!now.v.many.includes(r.id)) studio().set({ trackId: track.id, regionId: r.id }); setHeld({ id: r.id, start: r.start, end: r.end, row, ...(now.v.many.includes(r.id) ? { all: { by: 0, rows: 0 } } : {}) }); } }, HOLD); }
        // The head of a track opens its menu when it is held. An empty place in the song begins a frame.
        else if (at >= 0 && x0 > 34) timer = setTimeout(() => { if (mode === '') { mode = 'box'; engine.feel('lift'); studio().closeTool(); setAcross(true); corner = at; inBox = null; pull(x0 + 1, y0 + 1); } }, HOLD);
        else if (track) timer = setTimeout(() => { if (mode === '') { mode = 'done'; engine.feel('lift'); anchorAt(pageX, pageY); studio().letGo(); studio().set({ trackId: track.id, regionId: '' }); setTrackMenu(track.id); } }, HOLD + 60);
      },
      onPanResponderMove: (e, g) => {
        const now = act.current, gap = Pinch.gap(e);
        if (gap && (mode === '' || mode === 'scrub')) { cancel(); mode = 'pinch'; setAcross(true); pinch.start(gap); return; }
        if (mode === 'pinch') { pinch.move(gap); return; }
        // A chosen clip goes with the finger at once, in every direction.
        if (mode === '' && ready && region && Math.hypot(g.dx, g.dy) > 5) { cancel(); mode = 'drag'; engine.feel('lift'); setHeld({ id: region.id, start: region.start, end: region.end, row, ...(now.v.many.length ? { all: { by: 0, rows: 0 } } : {}) }); }
        if (mode === 'box') {
          const x = x0 + g.dx, y = y0 + g.dy, wide = now.middle * 2, way = x < 44 ? x - 44 : x > wide - 30 ? x - wide + 30 : 0;
          pull(x, y);
          // At the edge of the screen the song goes on under the frame.
          if (roll) clearInterval(roll); roll = null;
          if (way) roll = setInterval(() => { studio().drag(Math.max(0, studio().clock.position + (way * 0.22) / act.current.scale)); pull(x, y); }, 16);
          return;
        }
        if (mode === '' && !ready && Math.abs(g.dx) > 5 && Math.abs(g.dx) > Math.abs(g.dy)) {
          cancel();
          // To the right from the left side, or at the very start of the song where there is nothing to go back to, brings in the mixer.
          mode = g.dx > 0 && now.v.mode !== 'recording' && !now.v.tool && (x0 < SIDE || (from <= 0 && !now.v.regionId && !now.v.many.length)) ? 'mixer' : 'scrub';
          begin = g.dx; setAcross(true);
          // The song is let go, so it runs on behind the mixer.
          if (mode === 'mixer') { studio().letGo(); pullMixer.start(now.middle * 2); }
        }
        if (mode === 'mixer') { pullMixer.move(g.dx, now.middle * 2); return; }
        if (mode === '' && Math.abs(g.dy) > 8) cancel();
        if (mode === 'scrub') { finger.add(g.dx); studio().drag(from - (g.dx - begin) / now.scale, finger.speed()); return; }
        if (!region) return;
        const by = g.dx / now.scale;
        if (mode === 'drag') { const start = Math.round(snap(region.start + by)), y = now.tops[row] + ROW / 2 + g.dy, to = Math.max(0, now.tops.findLastIndex((x) => x <= y));
          if (now.v.many.length) {
            // They stop together at the first beat and at the first and the last track.
            const all = now.rows.flatMap((r, i) => r.filter((x) => now.v.many.includes(x.id)).map((x) => ({ x, i }))), least = Math.min(...all.map((q) => q.x.start)), shift = Math.max(-least, start - region.start), up = Math.min(...all.map((q) => q.i)), low = Math.max(...all.map((q) => q.i));
            setHeld({ id: region.id, start: region.start + shift, end: region.end + shift, row, all: { by: shift, rows: Math.max(-up, Math.min(now.list.length - 1 - low, to - row)) } });
          } else setHeld({ id: region.id, start, end: start + region.end - region.start, row: to });
        }
        if (mode === 'left' || mode === 'right') { const left = mode === 'left', { low, last: far } = reachOf(now.v.project, region); setHeld({ id: region.id, ...crossed(left ? region.end : region.start, snap((left ? region.start : region.end) + by), SHORT, low, far), row }); }
      },
      onPanResponderRelease: (_, g) => end(g.dx, g.dy, false, g.vx),
      onPanResponderTerminate: (_, g) => end(g.dx, g.dy, true),
    }).panHandlers;
  }, []);

  const p = v.project, chosenRow = rows.findIndex((r) => r.some((x) => x.id === v.regionId)), chosen = chosenRow >= 0 ? rows[chosenRow].find((x) => x.id === v.regionId)! : null, many = new Set(v.many), lowest = rows.findLastIndex((r) => r.some((x) => many.has(x.id)));
  const st = studio(), need = bottom + 130, high = Math.max(tall, need), empty = rows.every((r) => !r.length) && v.mode === 'stopped';
  // The tools stand under the chosen clip, or under the empty place where a copied clip can go.
  const toolRow = chosen ? chosenRow : many.size ? lowest : v.spot && v.copied && v.mode !== 'recording' ? list.findIndex((t) => t.id === v.trackId) : -1;
  let toolsTop = (tops[toolRow] ?? 0) + ROW - scroll + 6;
  if (toolsTop > tall - 50) toolsTop = (tops[toolRow] ?? 0) - scroll - 48;
  return (
    <View style={s.area} onLayout={(e) => setTall(e.nativeEvent.layout.height)}>
      <KeptScroll id={`song/${v.project.id}/tracks/`} scrollEnabled={!held && !across && need > tall} onScroll={(e) => setScroll(e.nativeEvent.contentOffset.y)} scrollEventThrottle={32} showsVerticalScrollIndicator={false} contentContainerStyle={{ height: high }}>
        <View style={{ height: high }} {...hands} accessible accessibilityLabel={`Timeline with ${list.length} tracks`}>
          {list.map((t, i) => <View key={t.id} pointerEvents="none" style={[s.row, { top: tops[i] }, t.id === v.trackId && { backgroundColor: tint(colorOfTrack(t), 0.13) }]} />)}
          <Animated.View pointerEvents="none" style={{ position: 'absolute', left: middle, top: 0, transform: [{ translateX: m.x }] }}>
            <Grid project={v.project} scale={scale} from={m.from} to={m.to} height={high} />
            {m.from < 0 && list.map((t, i) => (
              <View key={t.id} style={[s.name, { top: tops[i], left: 40 - middle, width: middle - 46 }]}>
                <Txt lines={1} style={[s.nameText, t.id === v.trackId && { color: colorOfTrack(t) }]}>{t.name}</Txt>
                <View style={[s.fx, t.id === v.trackId && fxOn(t) && { backgroundColor: colorOfTrack(t) }]}><Txt style={[s.fxText, t.id === v.trackId && fxOn(t) && { color: C.ink }]}>{t.mute ? 'Muted' : fxOn(t) ? 'FX on' : t.effectsOff ? 'FX off' : '+ FX'}</Txt></View>
              </View>
            ))}
            {rows.map((row, i) => row.map((r) => {
              const all = held?.all && many.has(r.id) ? held.all : null, h = all ? { id: r.id, start: r.start + all.by, end: r.end + all.by, row: i + all.rows } : held?.id === r.id ? held : null, shown = h ? moved(r, h) : r;
              return <RegionView key={r.id} project={p} region={shown} scale={scale} top={tops[h?.row ?? i] + 4} height={ROW - 9} on={list[i].id === v.trackId} color={list[h?.row ?? i]?.color} selected={r.id === v.regionId || many.has(r.id)} lifted={!!h} from={m.from} to={m.to} />;
            }))}
            {(p.timeFx ?? []).flatMap((x) => list.map((t, i) => { const left = Math.max(m.from, x.startFrame * scale), right = Math.min(m.to, (x.startFrame + x.lengthFrames) * scale); return (x.track && x.track !== t.id) || right <= left || !rows[i].length ? null : <View key={`${x.id}/${t.id}`} style={[s.time, { left, width: right - left - 1, top: tops[i] + 4, backgroundColor: colorOfTrack(t) }]}>{right - left > 26 && <Txt lines={1} style={s.timeText}>{kindOf(x.kind)?.name ?? x.kind}</Txt>}</View>; }))}
            {box && <View style={[s.box, { left: Math.min(box.from, box.to) * scale, width: Math.abs(box.to - box.from) * scale, top: Math.min(box.top, box.bottom), height: Math.abs(box.bottom - box.top) }]} />}
            {chosen && !held && !v.tool && [chosen.start, chosen.end].map((f, k) => <View key={k} style={[s.handle, { left: f * scale - 7, top: tops[chosenRow] + ROW / 2 - 8 }]} />)}
            {v.fix && list.map((t, i) => t.id === v.fix!.trackId && <View key="fix" style={{ position: 'absolute', left: v.fix!.start * scale, width: Math.max(2, (v.fix!.end - v.fix!.start) * scale), top: tops[i], height: ROW - 1, backgroundColor: 'rgba(255,90,90,0.3)' }} />)}
          </Animated.View>
          {list.map((t, i) => linesOf(t).map((target, k) => <View key={`${t.id}/${target}`} style={[s.line, { top: tops[i] + ROW + k * LANE }]}><LaneView track={t} target={target} m={m} scale={scale} onBusy={setAcross} /><LaneChip track={t} target={target} /></View>))}
          {list.map((t, i) => <View key={t.id} pointerEvents="none" style={[s.icon, { top: tops[i] }, t.id === v.trackId && { backgroundColor: tint(colorOfTrack(t), 0.13) }]}><TrackIcon track={t} index={i} on={t.id === v.trackId} playing={v.mode !== 'stopped'} />{fxOn(t) && <Txt style={[s.iconFx, t.id === v.trackId && { color: colorOfTrack(t) }]}>FX</Txt>}</View>)}
          <View style={[s.add, { top: bottom + 7 }]}><Tap label="Add track" onPress={() => nav.go({ name: 'newTrack' })} style={s.addButton}><Icon name="plus" size={21} /></Tap></View>
        </View>
      </KeptScroll>
      <Playhead left={middle} needed={!!chosen || !!v.tool || toolRow >= 0} />
      {empty && <View pointerEvents="box-none" style={[s.empty, { top: Math.min(tall - 170, bottom + 90) }]}><View style={u.pair}><Button label="Import a beat" icon="note" onPress={() => st.importFile()} /><Button label="Record" icon="mic" onPress={() => { if (!p.tracks.some((t) => t.role === 'voice')) st.addVoice(); st.set({ panel: 'voice' }); }} /></View></View>}
      {(chosen || many.size > 0) && !held && !box && !v.tool && (
        <View style={[s.tools, { top: Math.max(4, toolsTop) }]}>
          <ClipButtons chosen={chosen} />
        </View>
      )}
      <DotTools top={(id, target) => { const i = list.findIndex((t) => t.id === id), k = i < 0 ? -1 : linesOf(list[i]).indexOf(target), y = (tops[i] ?? 0) + ROW + k * LANE - scroll; return k < 0 ? null : y + LANE + 50 < tall ? y + LANE + 4 : y - 48; }} />
      {!chosen && !many.size && toolRow >= 0 && !held && !v.tool && <View style={[s.tools, { top: Math.max(4, toolsTop) }]}><Tap label="Paste at the line" onPress={st.paste} style={s.paste}><Icon name="put" color={C.brand} /><Txt style={{ fontWeight: '600', fontSize: 14 }}>Paste</Txt></Tap></View>}
      {!empty && !v.tool && <View style={s.bring}><Round icon="note" label="Import a sound" size={46} onPress={() => st.importFile()} /></View>}
      <TrackMenu trackId={trackMenu} onClose={() => setTrackMenu('')} />
    </View>
  );
}
/** What can be done with the chosen clip or clips: the same beside the song and in the voice panel. */
export function ClipButtons({ chosen }: { chosen: Region | null }) {
  const v = useStudio(), st = studio(), p = v.project, many = v.many.length, [more, setMore] = useState(false);
  return <>
    {chosen && <Bare icon="split" label="Split at the line" onPress={() => { const r = splitRegion(p, chosen.id, st.clock.position); if (r) { st.edit(r.project, 'Split a clip'); st.set({ regionId: r.right }); } else st.say('The line is not on this clip'); }} />}
    {many > 0 && <Txt style={{ fontWeight: '700', color: C.brand, paddingHorizontal: 10 }}>{many}</Txt>}
    <Bare icon="trash" label={chosen ? 'Delete clip' : 'Delete clips'} onPress={st.deleteClips} />
    {v.copied?.ids.join() !== st.chosen().join() && <Bare icon="copy" label={chosen ? 'Copy clip' : 'Copy clips'} onPress={st.copyClip} />}
    {v.copied && <Bare icon="put" label="Paste at the line" color={C.brand} onPress={st.paste} />}
    <Bare icon="dup" label={chosen ? 'Duplicate clip' : 'Duplicate clips'} onPress={st.duplicateClip} />
    <MenuButton label={chosen ? 'More for this clip' : 'More for these clips'} onPress={() => setMore(true)} style={[u.bare, { backgroundColor: C.chip, width: 38, height: 38, marginHorizontal: 2 }]}><Icon name="chev" /></MenuButton>
    <Menu pop onClose={() => setMore(false)} items={more && chosen ? clipMenu(p, chosen) : more && many ? manyMenu() : null} />
  </>;
}
const manyMenu = (): MenuItem[] => {
  const st = studio(), v = st.view, whole = rejoin(v.project, v.many);
  return [...(whole ? [{ label: 'Rejoin', icon: 'join' as const, note: 'The whole recording again', onPress: () => st.rejoin(v.many) }] : []), { label: 'Merge', icon: 'merge', onPress: () => void st.merge() }, { label: 'Copy', icon: 'copy', line: true, onPress: st.copyClip }, { label: 'Duplicate', icon: 'dup', onPress: st.duplicateClip }, { label: 'Delete', icon: 'trash', danger: true, line: true, onPress: st.deleteClips }];
};
function clipMenu(p: Project, r: Region): MenuItem[] {
  const st = studio(), next = studio().nextClip(r.id), t = treatmentOf(p, r.id), g = r.group, fades = [g.fadeInFrames > 480 ? 'in' : '', g.fadeOutFrames > 480 ? 'out' : ''].filter(Boolean).join(', ');
  return [
    ...(r.takes > 1 ? [{ label: `${r.takes} takes`, icon: 'mic' as const, more: true, onPress: () => st.set({ panel: 'takes' }) }] : []),
    ...(findRegion(p, r.id)?.track.role === 'voice' ? [{ label: 'Sing one line again', icon: 'mic' as const, onPress: () => void st.openFix(r.id) }] : []),
    { label: 'Duplicate', icon: 'dup', onPress: st.duplicateClip },
    ...(next && rejoin(p, [r.id, next]) ? [{ label: 'Rejoin with the next clip', icon: 'join' as const, onPress: () => st.rejoin([r.id, next]) }] : []),
    ...(next ? [{ label: 'Merge with the next clip', icon: 'merge' as const, onPress: () => void st.merge([r.id, next]) }] : []),
    { label: 'Effects for this clip', icon: 'tune', more: true, onPress: st.clipEffects },
    { label: 'Gain', icon: 'gain', line: true, more: true, value: g.gainDb ? gainText(g.gainDb) : undefined, onPress: () => st.openTool('gain') },
    { label: 'Normalize', icon: 'normal', onPress: st.normalize },
    { label: 'Transpose', icon: 'transpose', more: true, value: t.semitones ? `${t.semitones > 0 ? '+' : ''}${t.semitones}` : undefined, onPress: () => st.openTool('transpose') },
    { label: 'Time-stretch', icon: 'stretch', more: true, value: t.speed !== 1 ? `${t.speed.toFixed(2)}x` : undefined, onPress: () => st.openTool('stretch') },
    { label: 'Shift', icon: 'shift', more: true, onPress: () => st.openTool('shift') },
    { label: 'Fade', icon: 'fade', more: true, value: fades || undefined, onPress: () => st.openTool('fade') },
    { label: 'Denoise', icon: 'wand', more: true, line: true, value: t.denoise ? `${Math.round(t.denoise * 100)}%` : undefined, onPress: () => st.openTool('denoise') },
    { label: 'Reverse', icon: 'reverse', on: t.reverse, onPress: st.reverse },
    { label: 'Play on Keys', icon: 'keys', more: true, line: true, onPress: () => st.set({ tab: 'advanced', page: 'keys' }) },
    { label: 'Slice', icon: 'pads', later: true, onPress: () => st.set({ tab: 'advanced', page: 'slicer', regionId: '' }) },
    { label: 'Warp', icon: 'curve', later: true, onPress: () => st.set({ tab: 'advanced', page: 'warp', regionId: '' }) },
  ];
}
/** How a clip looks while a finger holds it. The song changes only at the end. */
function moved(r: Region, h: Held): Region {
  if (h.end - h.start === r.end - r.start) { const by = h.start - r.start; return { ...r, start: h.start, end: h.end, clips: r.clips.map((c) => ({ ...c, startFrame: c.startFrame + by })) }; }
  return { ...r, start: h.start, end: h.end };
}

/** One track on its own, moving under the line like the song. For tools that show a part of it. */
export function SongLane({ track, height, dim, touch = true }: { track: Track; height: number; dim?: boolean; /** False: something else handles the finger. */ touch?: boolean }) {
  const v = useStudio(), { width } = useWindowDimensions(), scale = v.zoom / RATE, m = useSongMotion(scale, width), drag = useScrub(scale), list = useMemo(() => regions(v.project, track), [v.project, track]);
  return (
    <View style={{ height, overflow: 'hidden' }} {...(touch ? drag : {})}>
      <Animated.View pointerEvents="none" style={{ position: 'absolute', left: width / 2, top: 0, opacity: dim ? 0.4 : 1, transform: [{ translateX: m.x }] }}>{list.map((r) => <RegionView key={r.id} project={v.project} region={r} scale={scale} top={2} height={height - 4} on color={colorOfTrack(track)} selected={false} lifted={false} from={m.from} to={m.to} />)}</Animated.View>
    </View>
  );
}
/** What can be done with the clip that is chosen in the voice panel, or with an empty place there. */
export function LaneTools() {
  const v = useStudio(), chosen = findRegion(v.project, v.regionId), mine = chosen && chosen.track.id === v.trackId ? chosen.region : null;
  if (v.mode === 'recording' || v.tool) return null;
  if (mine) return <View style={[s.tools, s.toolsHere]}><ClipButtons chosen={mine} /></View>;
  return v.spot && v.copied ? <View style={[s.tools, s.toolsHere]}><Tap label="Paste at the line" onPress={studio().paste} style={s.paste}><Icon name="put" color={C.brand} /><Txt style={{ fontWeight: '600', fontSize: 14 }}>Paste</Txt></Tap></View> : null;
}
/**
 * The voice panel's big picture of the selected track. It is handled like the
 * song itself: two fingers zoom, a tap chooses a clip, and a chosen one goes
 * with the finger and has ends to pull.
 */
export function BigLane({ height }: { height: number }) {
  const v = useStudio(), { width } = useWindowDimensions(), scale = v.zoom / RATE, m = useSongMotion(scale, width), middle = width / 2, track = v.project.tracks.find((t) => t.id === v.trackId), [held, setHeld] = useState<Held | null>(null);
  const list = useMemo(() => (track ? regions(v.project, track) : []), [v.project, track]), chosen = v.mode === 'recording' ? null : list.find((r) => r.id === v.regionId) ?? null, act = useRef({ v, list, scale, middle, chosen, height }); act.current = { v, list, scale, middle, chosen, height };
  const hands = useMemo(() => {
    let mode: '' | 'scrub' | 'pinch' | 'move' | 'left' | 'right' = '', from = 0, begin = 0, at = 0, y = 0, last = 0, gliding = false, region: Region | null = null, want: '' | 'move' | 'left' | 'right' = '', now: Held | null = null;
    const finger = new Finger(), pinch = new Pinch(), snap = (f: number) => { const { v: n, scale: k } = act.current, to = n.snap ? snapLine(n.project, f, k) : Math.max(0, f); if (n.snap && to !== last) { if (last) engine.feel(); last = to; } return to; };
    const stop = () => { if (mode === 'pinch') pinch.end(); setHeld(null); };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true, onPanResponderTerminationRequest: () => mode === '',
      onPanResponderGrant: (e) => {
        const a = act.current; mode = ''; want = ''; last = 0; now = null; gliding = studio().grab(); finger.reset(); from = studio().clock.position; at = from + (e.nativeEvent.pageX - a.middle) / a.scale; y = e.nativeEvent.locationY;
        const c = a.chosen, near = EDGE / a.scale, inner = c ? Math.min(near, (c.end - c.start) / 3.5) : 0; region = c;
        if (c && !a.v.tool && a.v.mode !== 'recording' && !gliding) want = at > c.start - near && at < c.start + inner ? 'left' : at > c.end - inner && at < c.end + near ? 'right' : at >= c.start && at <= c.end ? 'move' : '';
      },
      onPanResponderMove: (e, g) => {
        const a = act.current, gap = Pinch.gap(e), by = g.dx / a.scale;
        if (gap && (mode === '' || mode === 'scrub')) { mode = 'pinch'; pinch.start(gap); return; }
        if (mode === 'pinch') { pinch.move(gap); return; }
        if (mode === '' && Math.abs(g.dx) > 5) { if (want) { mode = want; engine.feel('lift'); } else { mode = 'scrub'; begin = g.dx; } }
        if (mode === 'scrub') { finger.add(g.dx); studio().drag(from - (g.dx - begin) / a.scale, finger.speed()); return; }
        if (!region || !mode) return;
        if (mode === 'move') { const start = Math.round(snap(region.start + by)); now = { id: region.id, start, end: start + region.end - region.start, row: 0 }; }
        else { const left = mode === 'left', { low, last: far } = reachOf(a.v.project, region); now = { id: region.id, ...crossed(left ? region.end : region.start, snap((left ? region.start : region.end) + by), SHORT, low, far), row: 0 }; }
        setHeld(now);
      },
      onPanResponderRelease: (_, g) => {
        const st = studio(), a = act.current;
        if (mode === 'scrub') { st.fling(finger.speed()); return; }
        stop(); st.letGo();
        if (mode === 'move' && now) st.edit(moveRegion(a.v.project, now.id, now.start), 'Moved a clip');
        else if ((mode === 'left' || mode === 'right') && now) st.edit(trimRegion(a.v.project, now.id, now.start, now.end), 'Trimmed a clip');
        else if (mode === '' && !gliding && Math.hypot(g.dx, g.dy) < 12 && a.v.mode !== 'recording' && !a.v.tool) {
          const r = [...a.list].reverse().find((x) => at >= x.start && at <= x.end);
          if (r && r.takes > 1 && y > a.height - 44 && onPill((at - r.start) * a.scale, r.takes)) { engine.feel(); st.set({ regionId: r.id, panel: 'takes' }); return; }
          st.set({ regionId: r && r.id !== a.v.regionId ? r.id : '', many: [], ...(r ? {} : { spot: at >= 0 }) });
        }
      },
      onPanResponderTerminate: () => { stop(); studio().letGo(); },
    }).panHandlers;
  }, []);
  return (
    <View style={{ height }}>
      <View style={{ height, overflow: 'hidden' }} {...hands} accessible accessibilityLabel={`${track?.name ?? 'Voice'}, ${list.length} ${list.length === 1 ? 'clip' : 'clips'}`}>
        <View pointerEvents="none" style={[s.base, { top: height / 2 }, { backgroundColor: colorOfTrack(track) }]} />
        <Animated.View pointerEvents="none" style={{ position: 'absolute', left: middle, top: 0, transform: [{ translateX: m.x }] }}>
          <Grid project={v.project} scale={scale} from={m.from} to={m.to} height={height} />
          {v.mode !== 'recording' && list.map((r) => { const h = held?.id === r.id ? held : null; return <RegionView key={r.id} project={v.project} region={h ? moved(r, h) : r} scale={scale} top={10} height={height - 20} on color={track?.color} selected={r.id === v.regionId} lifted={!!h} from={m.from} to={m.to} />; })}
          {chosen && !held && !v.tool && [chosen.start, chosen.end].map((f, k) => <View key={k} style={[s.handle, { left: f * scale - 7, top: height / 2 - 8 }]} />)}
        </Animated.View>
        <Playhead left={middle} needed={!!chosen} />
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  area: { flex: 1, overflow: 'hidden' }, clock: { fontSize: 12.5, fontWeight: '600', fontVariant: ['tabular-nums'] }, clockBox: { position: 'absolute', left: 0, width: RULER_LEFT, top: 0, bottom: 0, paddingLeft: 14, justifyContent: 'center', backgroundColor: C.black }, clockPill: { width: 60, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: '#0C0E0C' }, snap: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: '#161916' },
  ruler: { height: 36 }, rulerLane: { position: 'absolute', left: RULER_LEFT, right: 0, top: 0, bottom: 0, overflow: 'hidden' }, loop: { position: 'absolute', top: 17, height: 18, borderRadius: 5, backgroundColor: '#1D3017' }, loopOn: { backgroundColor: C.brand }, loopIcon: { position: 'absolute', left: 11, top: 1 }, grip: { position: 'absolute', top: 3, bottom: 3, width: 3, borderRadius: 2, backgroundColor: 'rgba(4,16,2,0.55)' }, gripOut: { position: 'absolute', top: 19, width: 4, height: 14, borderRadius: 2, backgroundColor: C.brand }, magnet: { position: 'absolute', right: 8, top: 4 },
  bar: { position: 'absolute', top: 0, width: 50 }, barText: { fontSize: 11, color: 'rgba(255,255,255,0.78)' },
  line: { position: 'absolute', left: 0, right: 0, height: LANE },
  row: { position: 'absolute', left: 0, right: 0, height: ROW - 1 }, icon: { position: 'absolute', left: 0, width: 34, height: ROW - 1, alignItems: 'center', justifyContent: 'center', gap: 3, backgroundColor: C.black }, iconFx: { fontSize: 9, fontWeight: '800', color: C.soft },
  name: { position: 'absolute', height: ROW - 1, justifyContent: 'center', alignItems: 'flex-start', gap: 4 }, nameText: { fontSize: 13, fontWeight: '600' }, fx: { borderRadius: 9, paddingHorizontal: 8, paddingVertical: 2, backgroundColor: C.chip }, fxText: { fontSize: 11, fontWeight: '700' },
  clip: { position: 'absolute', borderRadius: 9, overflow: 'hidden', backgroundColor: '#262A26' }, clipChosen: { borderWidth: 2, borderColor: C.white }, clipLifted: { opacity: 0.85, borderColor: C.white },
  cutLeft: { borderTopLeftRadius: 0, borderBottomLeftRadius: 0 }, cutRight: { borderTopRightRadius: 0, borderBottomRightRadius: 0 },
  badges: { position: 'absolute', left: 8, bottom: 3, flexDirection: 'row', gap: 4 }, takes: { borderRadius: 8, paddingHorizontal: 7, paddingVertical: 1 }, takesText: { color: C.ink, fontSize: 11, fontWeight: '700' }, handle: { position: 'absolute', width: 15, height: 15, borderRadius: 8, backgroundColor: C.white },
  time: { position: 'absolute', height: 13, borderTopLeftRadius: 9, borderTopRightRadius: 9, overflow: 'hidden', justifyContent: 'center' }, timeText: { fontSize: 9, lineHeight: 12, fontWeight: '800', color: C.ink, paddingHorizontal: 8 },
  box: { position: 'absolute', borderRadius: 6, borderWidth: 1.5, borderColor: C.brand, backgroundColor: 'rgba(102,255,0,0.14)' },
  add: { position: 'absolute', left: 12 }, addButton: { width: 48, height: 48, borderRadius: 14, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center' },
  base: { position: 'absolute', left: 0, right: 0, height: 1, backgroundColor: C.brand, opacity: 0.45 },
  tools: { position: 'absolute', right: 10, flexDirection: 'row', borderRadius: 22, backgroundColor: C.glass, paddingHorizontal: 4, height: 44, alignItems: 'center' }, toolsHere: { position: 'relative', left: 0, right: 0, top: 0, alignSelf: 'center' }, paste: { height: 44, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 8 }, empty: { position: 'absolute', left: 0, right: 0, alignItems: 'center', gap: 14 }, bring: { position: 'absolute', right: 14, bottom: 12 },
});
