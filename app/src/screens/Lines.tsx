// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, ScrollView, StyleSheet, View } from 'react-native';

import { CURVES, curveKey, setCurve, spread, TIMES } from '../curves';
import { snapLine } from '../edit';
import { engine } from '../engine';
import type { AutomationPoint, Track } from '../format';
import { addPoint, drawnOn, drawOver, holderOf, lineFor, movePoint, moveSpan, pointsOf, shapeSpan, targetOf, targetsOf, thin, WHOLE, wholeOf, type Span, type Target } from '../lanes';
import { Finger } from '../scroll';
import { keepMoves, MOVE_GROUPS, MOVES, putMoves, type OwnMove, type Voice } from '../ready';
import { studio, useStudio } from '../studio';
import { HelpMark } from '../ui/HelpMark';
import { Ready } from '../ui/Ready';
import { Sideways } from '../ui/swipe';
import { Icon, type IconName } from '../ui/icons';
import { AskName, Bare, Menu, MenuButton, Slider, Tap, Txt, u, type MenuItem } from '../ui/parts';
import { Frost, Under } from '../ui/frost';
import * as sc from '../ui/scene';
import { Playhead } from '../ui/song';
import { SongCanvas } from '../ui/SongCanvas';
import { C, colorOfTrack, tint } from '../ui/theme';
import { RATE } from '../ui/time';
import { placeName } from '../trail';
import { KeptScroll } from '../ui/keep';
import { fingerX, useScreen } from '../ui/screen';

// Automation: a line under a track that moves one of its knobs. A tap puts a
// point, a finger moves it, a tap on a point opens its tools, and two taps take
// it away. Anywhere else a finger moves through the song, as everywhere. With
// the pen a finger draws the line, and the third way chooses a piece of it to
// move, copy or shape. Two fingers always move through the song.

export const LANE = 72;
const PAD = 12, REACH = 24;

/** The value of a knob where the song is. */
function ValueNow({ points, g }: { points: AutomationPoint[]; g: Target }) {
  const [at, setAt] = useState(studio().clock.position);
  useEffect(() => (points.length ? studio().onTick((c) => setAt(c.position)) : undefined), [points.length]);
  return <Txt lines={1} style={{ fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums'] }}>{g.show(points.length ? drawnOn(points, at, g) : g.now)}</Txt>;
}

export const LaneView = memo(function LaneView({ track, target, scale, top = 0, onBusy }: { track: Track; target: string; scale: number; top?: number; /** A finger holds a point, so the list has to stand still. */ onBusy: (on: boolean) => void }) {
  const v = useStudio(), st = studio(), { width } = useScreen(), middle = width / 2, [live, setLive] = useState<{ points: AutomationPoint[]; at: number; span?: Span } | null>(null), g = targetOf(v.project, track, target);
  const points = live?.points ?? pointsOf(track, target), chosen = v.dot && v.dot.trackId === track.id && v.dot.target === target && !live ? v.dot.at : -1, act = useRef({ track, target, g, points, scale, middle, v }); act.current = { track, target, g, points: pointsOf(track, target), scale, middle, v };
  const hands = useMemo(() => {
    let mode: '' | 'point' | 'scrub' | 'draw' | 'span' | 'carry' | 'done' = '', drawn: { frame: number; value: number }[] = [], first = 0, span: Span | null = null, picked = -1, x0 = 0, y0 = 0, from = 0, begin = 0, gliding = false, tapped = 0, tappedAt = -1, last = 0, now: AutomationPoint[] = [], moved: AutomationPoint[] | null = null, sent = 0;
    const finger = new Finger(), high = LANE - 2 * PAD;
    const snap = (f: number) => { const { v: n, scale: k } = act.current, to = n.snap ? snapLine(n.project, f, k) : Math.max(0, f); if (n.snap && to !== last) { if (last) engine.feel(); last = to; } return to; };
    const xOf = (f: number) => (f - from) * act.current.scale + act.current.middle, yOf = (q: AutomationPoint) => PAD + (1 - act.current.g!.place(q.value)) * high;
    const put = (list: AutomationPoint[], what: string) => st.line(act.current.track.id, act.current.target, list, what);
    const over = () => { onBusy(false); setLive(null); mode = 'done'; drawn = []; };
    const frameOf = (x: number) => Math.max(0, from + (x - act.current.middle) / act.current.scale);
    /** One more piece of the drawing. A quick finger skips places, so the way between two looks is filled. */
    const draw = (x: number, y: number) => {
      const a = act.current, f = Math.round(frameOf(x)), v1 = a.g!.value(a.g!.step && !a.g!.steps ? (y < LANE / 2 ? 1 : 0) : 1 - (y - PAD) / high), last1 = drawn[drawn.length - 1];
      if (last1 && !a.g!.step) { const lo = Math.min(last1.frame, f), hi = Math.max(last1.frame, f), near = drawn.filter((d) => d.frame <= lo || d.frame >= hi); drawn = near; }
      drawn.push({ frame: f, value: v1 });
      const next = drawOver(now, drawn, a.g!);
      moved = next; setLive({ points: next, at: -1 });
      if (Date.now() - sent > 60) { sent = Date.now(); st.line(a.track.id, a.target, next, '', true); }
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => !!act.current.g, onShouldBlockNativeResponder: () => false, onPanResponderTerminationRequest: () => mode === '' && picked < 0,
      onPanResponderGrant: (e) => {
        gliding = st.grab(); finger.reset(); last = 0; mode = ''; x0 = fingerX(e); y0 = e.nativeEvent.locationY; from = st.clock.position; now = act.current.points; picked = -1;
        let near = REACH;
        const pen = act.current.v.mode === 'recording' ? '' : act.current.v.pen, s0 = act.current.v.span;
        drawn = []; span = s0 && s0.trackId === act.current.track.id && s0.target === act.current.target ? { from: s0.from, to: s0.to } : null;
        if (act.current.v.mode !== 'recording' && !gliding && !pen) now.forEach((q, i) => { const d = Math.hypot(xOf(q.frame) - x0, (yOf(q) - y0) * 0.8); if (d < near) { near = d; picked = i; } });
        // A point, the pen and a piece are worked on by ear, so the song goes on under them.
        if (picked >= 0 || pen) st.keepPlaying();
        if (picked >= 0) onBusy(true);
        if (st.view.trackId !== act.current.track.id && act.current.track.id !== WHOLE) st.set({ trackId: act.current.track.id, regionId: '', dot: null });
      },
      onPanResponderMove: (_, e) => {
        const a = act.current, pen = a.v.mode === 'recording' ? '' : a.v.pen;
        if (pen && e.numberActiveTouches > 1 && mode !== 'scrub') { mode = 'scrub'; begin = e.dx; moved = null; setLive(null); onBusy(true); st.line(a.track.id, a.target, now, '', true); }
        if (pen && mode === '' && Math.hypot(e.dx, e.dy) > 4 && a.g) {
          onBusy(true);
          if (pen === 'draw') { mode = 'draw'; engine.feel('lift'); draw(x0, y0); }
          else { const f = frameOf(x0); mode = span && f >= span.from - 8 / a.scale && f <= span.to + 8 / a.scale ? 'carry' : 'span'; first = snap(f); engine.feel('lift'); }
        }
        if (mode === 'draw') { draw(x0 + e.dx, Math.max(0, Math.min(LANE, y0 + e.dy))); return; }
        if (mode === 'span') { const f = snap(frameOf(x0 + e.dx)), next = { from: Math.min(first, f), to: Math.max(first, f) }; span = next; setLive({ points: now, at: -1, span: next }); return; }
        if (mode === 'carry' && span && a.g) {
          const by = Math.abs(e.dx) < 6 ? 0 : snap(span.from + e.dx / a.scale) - span.from, next = moveSpan(now, span, by, Math.abs(e.dy) < 6 ? 0 : -e.dy / high, a.g), to = Math.max(-span.from, by);
          moved = next; setLive({ points: next, at: -1, span: { from: span.from + to, to: span.to + to } });
          if (Date.now() - sent > 60) { sent = Date.now(); st.line(a.track.id, a.target, next, '', true); }
          return;
        }
        if (mode === '' && picked >= 0 && Math.hypot(e.dx, e.dy) > 4) { mode = 'point'; engine.feel('lift'); }
        else if (mode === '' && picked < 0 && Math.abs(e.dx) > 5 && Math.abs(e.dx) > Math.abs(e.dy)) { mode = 'scrub'; begin = e.dx; onBusy(true); }
        if (mode === 'scrub') { finger.add(e.dx); st.drag(from - (e.dx - begin) / a.scale, finger.speed()); return; }
        if (mode !== 'point' || !a.g) return;
        const q = now[picked], place = a.g.place(q.value) - e.dy / high, next = movePoint(now, picked, Math.abs(e.dx) < 6 ? q.frame : snap(q.frame + e.dx / a.scale), a.g.step ? (y0 + e.dy < LANE / 2 ? 1 : 0) : a.g.value(place));
        setLive({ points: next, at: picked });
        if (Date.now() - sent > 50) { sent = Date.now(); st.line(a.track.id, a.target, next, '', true); }
        moved = next;
      },
      onPanResponderRelease: (_, e) => {
        const a = act.current, was = mode, time = Date.now();
        if (was === 'scrub') { over(); st.fling(finger.speed()); return; }
        st.letGo();
        if (was === 'draw' && moved) put(moved, 'Drew a line');
        else if (was === 'span') { if (span && span.to - span.from > 480) st.set({ span: { trackId: a.track.id, target: a.target, ...span }, dot: null }); else st.set({ span: null }); }
        else if (was === 'carry' && moved && span) { const s1 = span, by = Math.abs(e.dx) < 6 ? 0 : Math.max(-s1.from, snap(s1.from + e.dx / a.scale) - s1.from); put(moved, 'Moved a piece of a line'); st.set({ span: { trackId: a.track.id, target: a.target, from: s1.from + by, to: s1.to + by } }); }
        // A tap with the pen is one point of it; beside a chosen piece it lets go of it.
        else if (was === '' && a.v.pen === 'choose' && a.v.mode !== 'recording') { if (a.v.span) { engine.feel(); st.set({ span: null }); } }
        else if (was === 'point' && moved) put(moved, 'Moved a point');
        else if (was === '' && !gliding && a.g && a.v.mode !== 'recording' && Math.hypot(e.dx, e.dy) < 10) {
          const twice = picked >= 0 && time - tapped < 380 && tappedAt === picked;
          tapped = time;
          if (twice) { engine.feel('press'); st.set({ dot: null }); put(now.filter((_x, i) => i !== picked), 'Removed a point'); tapped = 0; }
          // A tap on a point opens its tools under the line, and one more closes them.
          else if (picked >= 0) { tappedAt = picked; engine.feel(); const d = a.v.dot, same = d?.trackId === a.track.id && d.target === a.target && d.at === picked; st.set({ dot: same ? null : { trackId: a.track.id, target: a.target, at: picked }, regionId: '', many: [] }); }
          else {
            const at = from + (x0 - a.middle) / a.scale;
            if (at >= -8 / a.scale) { const n = addPoint(now, a.v.snap ? snapLine(a.v.project, at, a.scale) : at, a.g.value(1 - (y0 - PAD) / high), a.g.step); engine.feel('press'); st.set({ dot: null }); put(n.points, 'Added a point'); tappedAt = n.at; }
          }
        }
        moved = null; over();
      },
      onPanResponderTerminate: () => { st.letGo(); if (moved) st.line(act.current.track.id, act.current.target, now, '', true); moved = null; over(); },
    }).panHandlers;
  }, []);
  if (!g) return null;
  const piece = live?.span ?? (!live && v.span && v.span.trackId === track.id && v.span.target === target ? v.span : null);
  const color = colorOfTrack(track), high = LANE - 2 * PAD, y = (value: number) => PAD + (1 - g.place(value)) * high, still = tint(color, 0.5);
  const look = sc.scene(
    sc.piece({ from: 0, to: 48000 * 3600 * 6, y: 0, h: LANE - 1, round: 0, color: tint(color, 0.09) }),
    piece && sc.piece({ from: piece.from, to: piece.to, y: 0, h: LANE - 1, round: 6, color: tint(color, 0.34) }),
    points.length ? sc.line(spread(points, g).map((q) => [q.frame, y(q.value), q.curve === 'hold' ? 1 : 0]), color, 2) : sc.line([[0, y(g.now), 0]], still, 1.6),
    points.map((q, i) => sc.dot(q.frame, y(q.value), (live && live.at === i) || chosen === i ? 8 : 5, chosen === i ? C.white : color, color, chosen === i ? 2.5 : 0)),
    live && live.at >= 0 && sc.tag(points[live.at].frame, y(points[live.at].value) > 34 ? y(points[live.at].value) - 32 : y(points[live.at].value) + 12, 72, 22, g.show(points[live.at].value)),
  );
  return (
    <View {...hands} accessible accessibilityLabel={`Line of ${g.name}, ${track.name}. ${points.length} points`} style={[s.lane, { top }]}>
      <SongCanvas style={StyleSheet.absoluteFill} scene={look} />
    </View>
  );
});

/** What the line under a track moves, and its value. Stands at the left and stays there. */
export function LaneChip({ track, target, top = 0 }: { track: Track; target: string; top?: number }) {
  const v = useStudio(), [open, setOpen] = useState(false), g = targetOf(v.project, track, target);
  if (!g) return null;
  return <View style={[s.chip, { top: top + 5 }]}><MenuButton label={`${g.group ? `${g.group}, ` : ''}${g.name}. Choose another knob`} onPress={() => setOpen(true)} style={s.chipIn}><View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}><Txt lines={1} style={{ fontSize: 11, fontWeight: '600', color: C.soft, maxWidth: 74 }}>{g.short}</Txt><Icon name="chev" size={10} color={C.soft} /></View><ValueNow points={pointsOf(track, target)} g={g} /></MenuButton>
    <TargetMenu open={open} track={track} target={target} onClose={() => setOpen(false)} onHide={() => studio().hideLine(track.id, target)} /></View>;
}
/** Every knob of a track that can have a line. The ones that have one carry a dot. */
export function TargetMenu({ open, track, target, onClose, onHide, onPick }: { open: boolean; track: Track; target: string; onClose: () => void; onHide?: () => void; onPick?: (id: string) => void }) {
  const v = useStudio(), st = studio(), [group, setGroup] = useState(''), color = colorOfTrack(track), all = open || group ? targetsOf(v.project, track) : [], has = (g: Target) => pointsOf(track, g.id).length > 0, pick = onPick ?? ((id: string) => st.showLine(track.id, id, target));
  const item = (g: Target): MenuItem => ({ label: g.name, on: g.id === target, ...(has(g) ? { dotAfter: color } : {}), onPress: () => { setGroup(''); pick(g.id); } });
  const names = [...new Set(all.map((g) => g.group).filter(Boolean))], lines = pointsOf(track, target).length > 0;
  const first: MenuItem[] = [...all.filter((g) => !g.group).map(item), ...names.map((n, i): MenuItem => ({ label: n, more: true, line: i === 0, ...(all.some((g) => g.group === n && has(g)) ? { dotAfter: color } : {}), onPress: () => setGroup(n) })),
    ...(onHide && v.page !== 'automation' ? [{ label: 'Draw with a finger', icon: 'pen' as const, line: true, on: v.pen === 'draw', onPress: () => st.setPen('draw') }, { label: 'Choose a piece', icon: 'choose' as const, on: v.pen === 'choose', onPress: () => st.setPen('choose') }] : []),
    ...(onHide && st.pieceCopied ? [{ label: 'Paste the piece here', icon: 'put' as const, line: true, onPress: () => st.pasteSpan(track.id, target) }] : []),
    ...(onHide ? [{ label: 'Shape this line', icon: 'cSmooth' as const, disabled: pointsOf(track, target).length < 1, onPress: () => st.set({ shape: { trackId: track.id, target }, span: null }) }] : []),
    ...(onHide && st.lineCopied ? [{ label: 'Paste the line', icon: 'put' as const, line: true, onPress: () => pasteLine(track, target) }] : []),
    ...(onHide ? [{ label: 'Clear this line', icon: 'trash' as const, danger: true, line: true, disabled: !lines, onPress: () => st.line(track.id, target, [], 'Cleared a line') }, { label: 'Hide', icon: 'up' as const, onPress: onHide }] : [])];
  return <><Menu pop title={track.name} onClose={onClose} items={open ? first : null} /><Menu key={group} pop title={group} onClose={() => setGroup('')} items={group ? all.filter((g) => g.group === group).map(item) : null} /></>;
}

// ---- What can be done with one point ----

const CURVE_ICON: Record<string, IconName> = { linear: 'cLinear', slow: 'cSlow', fast: 'cFast', smooth: 'cSmooth', hold: 'cHold', stairs: 'cStairs', pulse: 'cPulse', wave: 'cWave' };
function pasteLine(track: Track, target: string): void {
  const st = studio(), c = st.lineCopied, g = targetOf(st.view.project, holderOf(st.view.project, track.id), target);
  if (c && g) { engine.feel('press'); st.line(track.id, target, lineFor(c.points, c.from, g), 'Pasted a line'); }
}
/** The tools of the chosen point, small and beside it, like those of a clip: how the line goes on from it, its value, and the rest behind one more button. */
export function DotTools({ top }: { top: (trackId: string, target: string) => number | null }) {
  const v = useStudio(), st = studio(), [curves, setCurves] = useState(false), [more, setMore] = useState(false), [typing, setTyping] = useState(false), dot = v.dot;
  const track = dot ? holderOf(v.project, dot.trackId) : undefined, g = dot ? targetOf(v.project, track, dot.target) : undefined, points = dot ? pointsOf(track, dot.target) : [], q = dot ? points[dot.at] : undefined, y = dot ? top(dot.trackId, dot.target) : null;
  if (v.span || v.shape) return <SpanTools top={top} />;
  if (!dot || !track || !g || !q || y === null) return null;
  const color = colorOfTrack(track), put = (list: AutomationPoint[], what: string) => st.line(track.id, dot.target, list, what), key = curveKey(q), kind = CURVES.find((c) => c.key === key), last = dot.at === points.length - 1, before = points[dot.at - 1];
  const set = (value: number, what = 'Moved a point') => put(movePoint(points, dot.at, q.frame, value), what);
  const amount = q.amount ?? kind?.amount ?? 0, turn = (way: number) => {
    engine.feel();
    if (kind?.ask === 'times') { const i = TIMES.findIndex((n) => n >= amount), n = TIMES[Math.max(0, Math.min(TIMES.length - 1, (i < 0 ? TIMES.length - 1 : i) + way))]; put(setCurve(points, dot.at, q.curve, n), 'Changed a curve'); }
    // Past the straight line a bend turns over to the other side.
    else { const next = Math.round(Math.max(-1, Math.min(1, amount + way * 0.2)) * 10) / 10; put(setCurve(points, dot.at, 'bend', next === 0 ? way * 0.2 : next), 'Changed a curve'); }
  };
  const step = kind?.ask && !last;
  return <>
    <View style={[s.tools, { top: y }]}><Frost of={st.view.page ? 'lines' : 'tracks'} corner={22} />
      {!g.step && !last && <MenuButton label={`Curve: ${kind?.name ?? 'Straight'}`} onPress={() => setCurves(true)} style={u.bare}><Icon name={CURVE_ICON[key] ?? 'cLinear'} color={color} /></MenuButton>}
      {step && <><Bare icon="minus" label={kind.ask === 'bend' ? 'Bend the other way' : 'Fewer times'} size={16} onPress={() => turn(-1)} /><Txt style={{ minWidth: 26, textAlign: 'center', fontSize: 13, fontWeight: '700' }}>{kind.ask === 'bend' ? `${Math.round(Math.abs(amount) * 100)}` : `${amount}x`}</Txt><Bare icon="plus" label={kind.ask === 'bend' ? 'Bend more' : 'More times'} size={16} onPress={() => turn(1)} /></>}
      <Tap label={`Value: ${g.show(q.value)}. Type another`} onPress={() => { if (g.step) set((Math.round(q.value) + 1) % (g.steps ?? 2)); else setTyping(true); }} style={s.value}><Txt lines={1} style={{ fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'] }}>{g.show(q.value)}</Txt></Tap>
      <Bare icon="trash" label="Delete this point" onPress={() => { engine.feel('press'); st.set({ dot: null }); put(points.filter((_x, i) => i !== dot.at), 'Removed a point'); }} />
      <MenuButton label="More for this point" onPress={() => setMore(true)} style={[u.bare, { backgroundColor: C.chip, width: 38, height: 38, marginHorizontal: 2 }]}><Icon name="chev" /></MenuButton>
    </View>
    <Menu pop color={color} title="From here to the next point" onClose={() => setCurves(false)} items={curves ? CURVES.map((c) => ({ label: c.name, icon: CURVE_ICON[c.key], on: c.key === key, onPress: () => {
      engine.feel(); put(setCurve(points, dot.at, c.id, c.amount), 'Changed a curve');
      // Between two points of the same height every curve is a flat line.
      if (!['linear', 'hold'].includes(c.id) && Math.abs(g.place(points[dot.at + 1].value) - g.place(q.value)) < 0.02) st.say('Now move the next point up or down');
    } })) : null} />
    <Menu pop color={color} title={g.name} onClose={() => setMore(false)} items={more ? [
      { label: 'Copy the value', icon: 'copy', onPress: () => { st.heightCopied = g.place(q.value); st.say('Copied'); } },
      ...(st.heightCopied !== null ? [{ label: 'Paste the value', icon: 'put' as const, onPress: () => set(g.value(st.heightCopied!), 'Pasted a value') }] : []),
      ...(before ? [{ label: 'Level with the one before', icon: 'cHold' as const, onPress: () => set(before.value) }] : []),
      { label: 'Back to the knob', icon: 'reverse', onPress: () => set(g.now) },
      { label: 'Go to this point', icon: 'spot', onPress: () => st.seek(q.frame) },
      { label: 'Copy the line', icon: 'layers', line: true, onPress: () => { st.lineCopied = { points, from: g }; st.say('Copied. Paste it from the name of any line'); } },
      { label: 'Fewer points', icon: 'curve', disabled: points.length < 3, onPress: () => { const less = thin(points, g, 0.02); st.set({ dot: null }); if (less.length < points.length) { put(less, 'Thinned a line'); st.say(`${points.length - less.length} points fewer`); } else st.say('Every point is needed'); } },
      { label: 'Clear this line', icon: 'trash', danger: true, line: true, onPress: () => { st.set({ dot: null }); put([], 'Cleared a line'); } },
    ] : null} />
    <AskName title={g.name} numeric action="Set" value={typing ? g.text(q.value) : null} onClose={() => setTyping(false)} onDone={(x) => { const n = parseFloat(x.replace(',', '.').replace('\u2212', '-')); if (Number.isFinite(n)) set(g.read(n)); else st.say('Please type a number.'); }} />
  </>;
}

/** What can be done with a chosen piece of a line, and the two sliders that shape it or the whole line. */
function SpanTools({ top }: { top: (trackId: string, target: string) => number | null }) {
  const v = useStudio(), st = studio(), at = v.shape ?? v.span!, track = holderOf(v.project, at.trackId), g = targetOf(v.project, track, at.target), y = top(at.trackId, at.target), [shaping, setShaping] = useState(!!v.shape);
  useEffect(() => { if (v.shape) setShaping(true); }, [v.shape]);
  if (!track || !g || y === null) return null;
  const span = v.span && v.span.trackId === at.trackId && v.span.target === at.target ? { from: v.span.from, to: v.span.to } : null;
  if (shaping) return <Shaper key={`${at.trackId}/${at.target}/${span?.from}/${span?.to}`} y={y} track={track} g={g} span={span} onClose={() => { setShaping(false); if (v.shape) st.set({ shape: null }); }} />;
  return <View style={[s.tools, { top: y }]}><Frost of={v.page ? 'lines' : 'tracks'} corner={22} />
    <Bare icon="copy" label="Copy this piece" onPress={st.copySpan} />{st.pieceCopied && <Bare icon="put" label="Paste at the line of the song" onPress={() => st.pasteSpan()} />}
    <Bare icon="loop" label="Repeat to the end of the song" onPress={st.repeatSpan} />{!g.step && <Bare icon="cSmooth" label="Higher, lower, stronger, weaker" onPress={() => { engine.feel(); setShaping(true); }} />}
    <Bare icon="trash" label="Delete this piece" onPress={st.clearSpan} /><Bare icon="x" label="Let go of it" onPress={() => { engine.feel(); st.set({ span: null }); }} />
  </View>;
}
function Shaper({ y, track, g, span, onClose }: { y: number; track: Track; g: Target; span: Span | null; onClose: () => void }) {
  const st = studio(), { wide } = useScreen(), base = useRef(pointsOf(track, g.id)).current, [up, setUp] = useState(0), [strong, setStrong] = useState(1), color = colorOfTrack(track);
  const put = (a: number, b: number, done: boolean) => { const next = a === 0 && b === 1 ? base : shapeSpan(base, span, a, b, g); st.line(track.id, g.id, next, 'Shaped a line', !done); };
  const row = (low: string, high: string, name: string, value: number, text: string, rest: number, on: (x: number, done: boolean) => void) => <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, height: 38 }}><Txt style={s.word}>{low}</Txt><View style={u.grow}><Slider calm label={name} color={color} value={value} rest={rest} from={rest} text={text} onChange={(x) => on(x, false)} onDone={(x) => on(x, true)} /></View><Txt style={[s.word, { textAlign: 'right' }]}>{high}</Txt></View>;
  return <View style={[s.shaper, { top: Math.max(4, y - 30) }, wide && { left: 'auto', width: 400 }]}><Frost of={st.view.page ? 'lines' : 'tracks'} corner={20} />
    <View style={u.grow}>{row('Lower', 'Higher', 'Lower or higher', up + 0.5, `${up > 0 ? '+' : ''}${Math.round(up * 100)}%`, 0.5, (x, done) => { const n = Math.abs(x - 0.5) < 0.02 ? 0 : x - 0.5; setUp(n); put(n, strong, done); })}
      {row('Weaker', 'Stronger', 'Weaker or stronger', strong / 2, `${Math.round(strong * 100)}%`, 0.5, (x, done) => { const n = Math.abs(x - 0.5) < 0.02 ? 1 : x * 2; setStrong(n); put(up, n, done); })}</View>
    <Bare icon="check" label="Done" onPress={() => { engine.feel(); onClose(); }} />
  </View>;
}
/** What a finger does on the lines. */
function Pens() {
  const v = useStudio(), st = studio();
  const { wide: flat, width } = useScreen();
  return <View style={[s.pens, flat && { paddingHorizontal: 0, paddingBottom: 0 }]}>{([['', 'curve', 'Points', 'Set and move points'], ['draw', 'pen', 'Draw', 'Draw the line with a finger'], ['choose', 'choose', 'Choose', 'Choose a piece of a line']] as const).map(([id, icon, name, long]) => { const on = v.pen === id; return <Tap key={id} label={long} on={on} disabled={v.mode === 'recording'} onPress={() => { if (on) return; engine.feel(); st.set({ pen: id, dot: null, span: null, shape: null }); }} style={[s.penIn, on && { backgroundColor: C.white }]}><Icon name={icon} size={16} color={on ? C.black : C.white} />{(!flat || width > 860) && <Txt lines={1} style={{ fontSize: 13, fontWeight: '600', color: on ? C.black : C.white }}>{name}</Txt>}</Tap>; })}</View>;
}

// ---- All lines of the song, in Advanced ----

const HEAD = 26, GAP = 10;
export function AutomationPage() {
  const v = useStudio(), st = studio(), scale = v.zoom / RATE, [busy, setBusy] = useState(false), [adding, setAdding] = useState(false), [on, setOn] = useState(''), [knobs, setKnobs] = useState(false), [scroll, setScroll] = useState(0), [tall, setTall] = useState(400), p = v.project, [forId, setFor] = useState(v.trackId), forTrack = (forId ? holderOf(p, forId) : undefined) ?? p.tracks[0], sung = useRef(new Map<string, Voice>());
  // Where somebody sings is looked for before a move asks for it.
  useEffect(() => { if (forTrack && forTrack.id !== WHOLE) void st.voice(forTrack.id).then((x) => sung.current.set(forTrack.id, x)); }, [forTrack?.id, forTrack?.clips]);
  const whole = wholeOf(p), rows = [...p.tracks, whole].flatMap((t) => { const ids = new Set([...t.automation.filter((l) => l.points.length).map((l) => l.target), ...(v.lines[t.id] ?? [])]); return targetsOf(p, t).filter((g) => ids.has(g.id)).map((g) => ({ t, g })); }), chosen = on ? holderOf(p, on) : undefined, [how, setHow] = useState(false);
  const under = (id: string, target: string) => { const i = rows.findIndex((r) => r.t.id === id && r.g.id === target); if (i < 0) return null; const y = i * (HEAD + LANE + GAP) + HEAD - scroll; return y + LANE + 48 < tall ? y + LANE + 3 : y - 47; };
  // Sideways the height belongs to the lines, so everything else goes into one row.
  const { wide: flat, width } = useScreen(), recorder = <View style={[s.bottom, flat && { marginHorizontal: 0, marginTop: 0, marginBottom: 0 }]}><Tap label={v.writing ? 'Stop writing my moves' : 'Record my moves'} on={v.writing} disabled={v.mode === 'recording'} onPress={st.toggleWriting} style={[s.write, flat && s.writeFlat, v.writing && { backgroundColor: C.brand }]}><View style={{ width: 12, height: 12, borderRadius: v.writing ? 3 : 6, backgroundColor: v.writing ? C.ink : C.brand }} /><Txt style={{ fontWeight: '700', color: v.writing ? C.ink : C.white }}>{flat ? (v.writing ? 'Recording' : 'My moves') : v.writing ? 'Recording my moves' : 'Record my moves'}</Txt></Tap>
        <MenuButton label={`When I let go: ${v.settings.latch ? 'it stays there' : 'the old line comes back'}. Choose`} disabled={v.writing || v.mode === 'recording'} onPress={() => setHow(true)} style={[s.how, flat && { height: 36, width: 50 }]}><Icon name={v.settings.latch ? 'cHold' : 'cSmooth'} size={17} /><Icon name="chev" size={11} color={C.soft} /></MenuButton></View>;
  return (
    <View style={u.grow}>
      <View style={s.top}><Bare icon="back" label="Back" onPress={st.back} />{(!flat || width > 760) && <Txt lines={1} style={[!flat && u.grow, { fontSize: 19, fontWeight: '700' }]}>Automation</Txt>}{flat && <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 12 }}><View style={{ flex: 1, maxWidth: 300 }}><Pens /></View><View style={u.grow} />{recorder}</View>}<HelpMark id="automation" />
        {forTrack && <Ready kind="moves" title={`Moves for ${forTrack.name}`} color={colorOfTrack(forTrack)} items={forTrack.id === WHOLE ? MOVES.filter((m) => m.group === 'Volume') : MOVES} groups={MOVE_GROUPS} what="Chose a move" disabled={v.mode === 'recording'}
          above={<Sideways><ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 7, paddingHorizontal: 12, paddingBottom: 10 }}>{[...p.tracks, whole].map((t) => { const lit = t.id === forTrack.id; return <Tap key={t.id} label={`Moves for ${t.name}`} on={lit} onPress={() => { engine.feel(); setFor(t.id); }} style={[s.pill, lit && { backgroundColor: colorOfTrack(t) }]}><Txt lines={1} style={{ fontSize: 13, fontWeight: '600', color: lit ? C.ink : C.white }}>{t.name}</Txt></Tap>; })}</ScrollView></Sideways>}
          put={(q, x) => { const t = holderOf(q, forTrack.id); if (!t) return q; if (x.data) return putMoves(q, t.id, x.data); return x.make({ p: q, t, at: st.clock.position, voice: sung.current.get(t.id) ?? { lines: [] } }); }}
          own={(o) => ({ ...MOVES[0], id: o.id, name: o.name, note: '', group: 'Mine', own: true, data: o.data as OwnMove })} mine={() => keepMoves(st.view.project, holderOf(st.view.project, forTrack.id)!)} />}
        <MenuButton label="Add a line" onPress={() => setAdding(true)} style={u.bare}><Icon name="plus" /></MenuButton></View>
      {!flat && <Pens />}
      <View style={u.grow} onLayout={(e) => setTall(e.nativeEvent.layout.height)}>
        <Under id="lines" style={u.grow}><KeptScroll id={placeName(v)} scrollEnabled={!busy} onScroll={(e) => setScroll(e.nativeEvent.contentOffset.y)} scrollEventThrottle={32} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 60 }}>
          {rows.map(({ t, g }) => <View key={`${t.id}/${g.id}`} style={{ marginBottom: GAP }}>
            <View style={s.head}><View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colorOfTrack(t) }} /><Txt lines={1} style={{ fontSize: 13, fontWeight: '600' }}>{t.name}</Txt><Txt lines={1} style={{ fontSize: 13, color: C.soft, flexShrink: 1 }}>{g.group}</Txt></View>
            <View style={{ height: LANE }}><LaneView track={t} target={g.id} scale={scale} onBusy={setBusy} /><LaneChip track={t} target={g.id} /></View>
          </View>)}
          {!rows.length && <Txt style={s.none}>No lines yet</Txt>}
        </KeptScroll>
        {rows.length > 0 && <Playhead needed={false} />}</Under>
        <DotTools top={under} />
      </View>
      {!flat && recorder}
      <Menu pop title="When the finger lets go" onClose={() => setHow(false)} items={how ? [
        { label: 'The old line comes back', note: 'Written only while I touch', icon: 'cSmooth', on: !v.settings.latch, onPress: () => void st.changeSettings({ latch: false }) },
        { label: 'It stays where I left it', note: 'Until the song stops', icon: 'cHold', on: !!v.settings.latch, onPress: () => void st.changeSettings({ latch: true }) },
      ] : null} />
      <Menu pop title="Which track?" onClose={() => setAdding(false)} items={adding ? [...p.tracks.map((t) => ({ label: t.name, more: true, dot: colorOfTrack(t), onPress: () => { setOn(t.id); setKnobs(true); } })), { label: whole.name, more: true, line: true, dot: colorOfTrack(whole), onPress: () => { setOn(WHOLE); setKnobs(true); } }] : null} />
      {chosen && <TargetMenu key={chosen.id} open={knobs} track={chosen} target="" onClose={() => setKnobs(false)} onPick={(id) => st.showLine(chosen.id, id)} />}
    </View>
  );
}

const s = StyleSheet.create({
  pill: { height: 32, maxWidth: 150, borderRadius: 16, paddingHorizontal: 13, justifyContent: 'center', backgroundColor: C.chip }, lane: { position: 'absolute', left: 0, right: 0, height: LANE - 1, overflow: 'hidden' }, chip: { position: 'absolute', left: 4 }, chipIn: { minWidth: 60, height: 38, borderRadius: 10, paddingHorizontal: 8, justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.78)' },
  top: { height: 48, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center' }, head: { height: HEAD, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 8 }, none: { color: C.faint, textAlign: 'center', marginTop: 60 },
  tools: { position: 'absolute', right: 10, flexDirection: 'row', borderRadius: 22, paddingHorizontal: 4, height: 44, alignItems: 'center' }, value: { height: 32, minWidth: 54, borderRadius: 16, paddingHorizontal: 11, marginHorizontal: 3, alignItems: 'center', justifyContent: 'center', backgroundColor: C.chip },
  word: { width: 54, fontSize: 12, fontWeight: '600', color: C.soft }, shaper: { position: 'absolute', left: 10, right: 10, borderRadius: 20, paddingLeft: 14, paddingRight: 4, paddingVertical: 4, flexDirection: 'row', alignItems: 'center', gap: 4 },
  pens: { flexDirection: 'row', gap: 6, paddingHorizontal: 14, paddingBottom: 8 }, penIn: { flex: 1, height: 36, borderRadius: 18, flexDirection: 'row', gap: 7, alignItems: 'center', justifyContent: 'center', backgroundColor: C.chip },
  writeFlat: { height: 36, borderRadius: 18, flexGrow: 0, flexShrink: 0, flexBasis: 'auto', paddingHorizontal: 14 }, bottom: { flexDirection: 'row', gap: 8, marginHorizontal: 14, marginTop: 6, marginBottom: 8 }, how: { width: 58, height: 44, borderRadius: 22, flexDirection: 'row', gap: 4, alignItems: 'center', justifyContent: 'center', backgroundColor: C.glass },
  write: { flex: 1, height: 44, borderRadius: 22, flexDirection: 'row', gap: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: C.glass },
});
