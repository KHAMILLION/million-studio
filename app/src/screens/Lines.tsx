// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, StyleSheet, View } from 'react-native';

import { blockAt, blockPoints, blockSpan, blocksOf, clipAt, findBlock, moveBlock, pullBlock, putInBlock } from '../blocks';
import { CURVES, curveKey, setCurve, spread, TIMES } from '../curves';
import { snapLine } from '../edit';
import { engine } from '../engine';
import { tempoOf, type AutomationPoint, type Project, type Track } from '../format';
import { addPoint, drawnOn, drawOver, heardLine, holderOf, lineFor, movePoint, moveSpan, movedKnobs, pointsOf, setPoints, shapeSpan, targetOf, targetsOf, thin, WHOLE, wholeOf, type Span, type Target } from '../lanes';
import { Finger } from '../scroll';
import { toPoints } from '../moves';
import { studio, useStudio } from '../studio';
import { HelpMark } from '../ui/HelpMark';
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
import { blockName, BlockTools, clearBlocks, laneItems } from './Moves';
import { fingerX, useScreen } from '../ui/screen';

// Automation: a line under a track that moves one of its knobs. A tap puts a
// point, a finger moves it, a tap on a point opens its tools, and two taps take
// it away. Anywhere else a finger moves through the song, as everywhere. With
// the pen a finger draws the line, and the third way chooses a piece of it to
// move, copy or shape. Two fingers always move through the song.
// Under a clip the points lie in a block, which behaves like a clip: a tap
// chooses it, a held finger lifts it, and its ends are pulled.

export const LANE = 72;
const TOP = 19, LOW = 9, HIGH = LANE - TOP - LOW, BAR = 14, REACH = 24, GRIP = 20, HOLD = 320;

/** The value of a knob where the song is. */
function ValueNow({ track, g }: { track: Track; g: Target }) {
  const points = heardLine(useStudio().project, track, g);
  const [at, setAt] = useState(studio().clock.position);
  useEffect(() => (points.length ? studio().onTick((c) => setAt(c.position)) : undefined), [points.length]);
  return <Txt lines={1} style={{ fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums'] }}>{g.show(points.length ? drawnOn(points, at, g) : g.now)}</Txt>;
}

/** A line between two places, as it is drawn. */
function between(points: AutomationPoint[], from: number, to: number, g: Target, y: (v: number) => number): [number, number, number][] {
  if (!points.length) return [];
  const inner = points.filter((q) => q.frame > from && q.frame < to), at = (f: number) => y(drawnOn(points, f, g, points)), first = [...points].reverse().find((q) => q.frame <= from);
  return [[from, at(from), first?.curve === 'hold' ? 1 : 0], ...inner.map((q): [number, number, number] => [q.frame, y(q.value), q.curve === 'hold' ? 1 : 0]), [to, at(to - 1), 0]];
}
interface Live { points?: AutomationPoint[]; at?: number; span?: Span; /** The song as it is while a block is held. */ song?: Project }

export const LaneView = memo(function LaneView({ track, target, scale, top = 0, onBusy }: { track: Track; target: string; scale: number; top?: number; /** A finger holds a point, so the list has to stand still. */ onBusy: (on: boolean) => void }) {
  const v = useStudio(), st = studio(), { width } = useScreen(), middle = width / 2, [live, setLive] = useState<Live | null>(null), g = targetOf(v.project, track, target);
  const own = st.pointsIn(track, target), points = live?.points ?? own, chosen = v.dot && v.dot.trackId === track.id && v.dot.target === target && !live ? v.dot.at : -1, mine = v.block ? track.blocks?.find((b) => b.id === v.block && b.target === target) : undefined;
  const act = useRef({ track, target, g, points: own, scale, middle, v, mine }); act.current = { track, target, g, points: own, scale, middle, v, mine };
  const hands = useMemo(() => {
    let mode: '' | 'point' | 'scrub' | 'draw' | 'span' | 'carry' | 'lift' | 'left' | 'right' | 'bend' | 'done' = '', drawn: { frame: number; value: number }[] = [], first = 0, span: Span | null = null, picked = -1, bends = -1, x0 = 0, y0 = 0, from = 0, begin = 0, gliding = false, tapped = 0, tappedAt = -1, last = 0, now: AutomationPoint[] = [], moved: AutomationPoint[] | null = null, sent = 0;
    let hit = '', grip: '' | 'left' | 'right' = '', ready = false, held: Span | null = null, next1: Project | null = null, limit: Span | null = null, timer: ReturnType<typeof setTimeout> | null = null;
    const finger = new Finger(), cancel = () => { if (timer) clearTimeout(timer); timer = null; };
    const snap = (f: number) => { const { v: n, scale: k } = act.current, to = n.snap ? snapLine(n.project, f, k) : Math.max(0, f); if (n.snap && to !== last) { if (last) engine.feel(); last = to; } return to; };
    const xOf = (f: number) => (f - from) * act.current.scale + act.current.middle, yOf = (q: AutomationPoint) => TOP + (1 - act.current.g!.place(q.value)) * HIGH;
    const put = (list: AutomationPoint[], what: string) => st.line(act.current.track.id, act.current.target, list, what);
    const over = () => { cancel(); onBusy(false); setLive(null); mode = 'done'; drawn = []; held = null; next1 = null; };
    const frameOf = (x: number) => Math.max(0, from + (x - act.current.middle) / act.current.scale);
    const hear = (list: AutomationPoint[]) => { if (Date.now() - sent > 60) { sent = Date.now(); st.line(act.current.track.id, act.current.target, list, '', true); } };
    const spanOf = (id: string): Span | null => { const f = findBlock(st.view.project, id); return f && blockSpan(f.track, f.block); };
    /** Takes a block in hand. */
    const lift = () => { const id = hit, s1 = spanOf(id); if (!s1) return; mode = 'lift'; held = s1; engine.feel('lift'); onBusy(true); if (st.view.block !== id) st.set({ block: id, dot: null, span: null }); setLive({ song: st.view.project }); };
    /** The pen works on what lies under it: on a block, on the line of the track, or on a new block. A movement is opened as points. */
    const aimPen = (f: number): boolean => {
      const a = act.current, what = st.aim(a.track.id, a.target, f); limit = null;
      if (what === '') { st.say('Draw under a clip'); return false; }
      if (what === 'block') { const b = blockAt(a.track, a.target, f)!; if (b.move) st.blocks(toPoints(st.view.project, b.id), 'Opened a movement as points'); st.set({ block: b.id, dot: null, span: null }); const t = holderOf(st.view.project, a.track.id); now = st.pointsIn(t, a.target); limit = spanOf(b.id); }
      else { if (st.view.block) st.set({ block: '' }); now = what === 'new' ? [] : pointsOf(a.track, a.target); if (what === 'new') { const c = clipAt(a.track, f); limit = c ? { from: c.from, to: c.to } : null; } }
      return true;
    };
    /** One more piece of the drawing. A quick finger skips places, so the way between two looks is filled. */
    const draw = (x: number, y: number) => {
      const a = act.current, f = Math.round(Math.max(limit?.from ?? 0, Math.min(limit?.to ?? Infinity, frameOf(x)))), v1 = a.g!.value(a.g!.step && !a.g!.steps ? (y < LANE / 2 ? 1 : 0) : 1 - (y - TOP) / HIGH), last1 = drawn[drawn.length - 1];
      if (last1 && !a.g!.step) { const lo = Math.min(last1.frame, f), hi = Math.max(last1.frame, f), near = drawn.filter((d) => d.frame <= lo || d.frame >= hi); drawn = near; }
      drawn.push({ frame: f, value: v1 });
      const next = drawOver(now, drawn, a.g!);
      moved = next; setLive({ points: next, at: -1 }); hear(next);
    };
    /** The line between two points goes through the finger. Flat ones go up and down together. */
    const bend = (dy: number): AutomationPoint[] => {
      const a = now[bends], b = now[bends + 1], G = act.current.g!, A = G.place(a.value), B = G.place(b.value), want = Math.max(0, Math.min(1, 1 - (y0 + dy - TOP) / HIGH)), x = Math.max(0.05, Math.min(0.95, (frameOf(x0) - a.frame) / Math.max(1, b.frame - a.frame)));
      if (Math.abs(A - B) < 0.03) return now.map((q, i) => (i === bends || i === bends + 1 ? { ...q, value: G.value(Math.max(0, Math.min(1, G.place(q.value) - dy / HIGH))) } : q));
      const share = Math.max(0.01, Math.min(0.99, (want - A) / (B - A))), amount = Math.max(-1, Math.min(1, Math.log(Math.log(share) / Math.log(x)) / Math.log(6)));
      return setCurve(now, bends, Math.abs(amount) < 0.06 ? 'linear' : 'bend', Math.abs(amount) < 0.06 ? undefined : amount);
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => !!act.current.g, onShouldBlockNativeResponder: () => false, onPanResponderTerminationRequest: () => mode === '' && picked < 0 && !ready && !grip,
      onPanResponderGrant: (e) => {
        gliding = st.grab(); finger.reset(); last = 0; mode = ''; x0 = fingerX(e); y0 = e.nativeEvent.locationY; from = st.clock.position; picked = -1; bends = -1; hit = ''; grip = ''; ready = false; held = null; next1 = null; limit = null; moved = null; cancel();
        const a = act.current, free = a.v.mode !== 'recording' && !gliding, pen = a.v.mode === 'recording' ? '' : a.v.pen, s0 = a.v.span, f0 = from + (x0 - a.middle) / a.scale, mine1 = a.mine, s1 = mine1 ? spanOf(mine1.id) : null, out = GRIP / a.scale, on = !!s1 && f0 > s1.from - out && f0 < s1.to + out, under = f0 >= 0 ? blockAt(a.track, a.target, f0) : undefined;
        now = a.points; drawn = []; span = s0 && s0.trackId === a.track.id && s0.target === a.target ? { from: s0.from, to: s0.to } : null;
        hit = on ? mine1!.id : under?.id ?? '';
        // Points can be held where they are worked on: in the chosen block, or on the line of the track where no block lies over it.
        const open = on ? !mine1!.move : !mine1 && !under;
        if (free && !pen) {
          const inner = s1 ? Math.min(GRIP, ((s1.to - s1.from) * a.scale) / 3.5) : 0, bar = y0 < TOP - 1;
          const ends = (): '' | 'left' | 'right' => (!on || !s1 ? '' : x0 < xOf(s1.from) + inner ? 'left' : x0 > xOf(s1.to) - inner ? 'right' : '');
          if (bar) grip = ends();
          let near = REACH;
          if (open && !(bar && on)) now.forEach((q, i) => { const d = Math.hypot(xOf(q.frame) - x0, (yOf(q) - y0) * 0.8); if (d < near) { near = d; picked = i; } });
          if (picked < 0 && !grip) grip = ends();
          if (open && picked < 0 && !grip && a.g && !a.g.step) { const i = now.findIndex((q, k) => q.frame < f0 && (now[k + 1]?.frame ?? -1) > f0); if (i >= 0 && ['linear', 'bend', 'smooth'].includes(now[i].curve)) { const line = spread([now[i], now[i + 1]], a.g), y = TOP + (1 - a.g.place(drawnOn(line, f0, a.g, line))) * HIGH; if (Math.abs(y - y0) < 15) bends = i; } }
          // One that is as long as its clip has nowhere to go at once, so there the song moves. Held, it goes to another clip.
          ready = on && picked < 0 && !grip && mine1!.length !== undefined;
          if (hit && !ready && picked < 0 && !grip) timer = setTimeout(() => { if (mode === '') lift(); }, HOLD);
        }
        // A point, the pen and a piece are worked on by ear, so the song goes on under them.
        if (picked >= 0 || pen || grip || ready) st.keepPlaying();
        if (picked >= 0 || grip || ready || bends >= 0) onBusy(true);
        if (st.view.trackId !== a.track.id && a.track.id !== WHOLE) st.set({ trackId: a.track.id, regionId: '', dot: null });
      },
      onPanResponderMove: (_, e) => {
        const a = act.current, pen = a.v.mode === 'recording' ? '' : a.v.pen;
        if (Math.hypot(e.dx, e.dy) > (bends >= 0 ? 3 : 7)) cancel();
        if (pen && e.numberActiveTouches > 1 && mode !== 'scrub') { mode = 'scrub'; begin = e.dx; if (moved) st.line(a.track.id, a.target, now, '', true); moved = null; setLive(null); onBusy(true); }
        if (pen && mode === '' && Math.hypot(e.dx, e.dy) > 4 && a.g) {
          onBusy(true);
          const f = frameOf(x0), carry = pen !== 'draw' && !!span && f >= span.from - 8 / a.scale && f <= span.to + 8 / a.scale;
          if (!carry && !aimPen(f)) { mode = 'done'; return; }
          if (pen === 'draw') { mode = 'draw'; engine.feel('lift'); draw(x0, y0); } else { mode = carry ? 'carry' : 'span'; first = snap(f); engine.feel('lift'); }
        }
        if (mode === 'draw') { draw(x0 + e.dx, Math.max(0, Math.min(LANE, y0 + e.dy))); return; }
        if (mode === 'span') { const f = Math.max(limit?.from ?? 0, Math.min(limit?.to ?? Infinity, snap(frameOf(x0 + e.dx)))), next = { from: Math.min(first, f), to: Math.max(first, f) }; span = next; setLive({ points: now, at: -1, span: next }); return; }
        if (mode === 'carry' && span && a.g) {
          const by = Math.abs(e.dx) < 6 ? 0 : snap(span.from + e.dx / a.scale) - span.from, next = moveSpan(now, span, by, Math.abs(e.dy) < 6 ? 0 : -e.dy / HIGH, a.g), to = Math.max(-span.from, by);
          moved = next; setLive({ points: next, at: -1, span: { from: span.from + to, to: span.to + to } }); hear(next);
          return;
        }
        if (mode === '' && picked >= 0 && Math.hypot(e.dx, e.dy) > 4) { mode = 'point'; engine.feel('lift'); }
        else if (mode === '' && grip && Math.abs(e.dx) > 4) { held = spanOf(hit); mode = held ? grip : 'done'; engine.feel('lift'); }
        else if (mode === '' && bends >= 0 && Math.abs(e.dy) > 3 && Math.abs(e.dy) > Math.abs(e.dx)) { mode = 'bend'; engine.feel('lift'); }
        // A chosen block goes with the finger at once, like a chosen clip.
        else if (mode === '' && ready && Math.abs(e.dx) > 5) lift();
        else if (mode === '' && picked < 0 && !ready && Math.abs(e.dx) > 5 && Math.abs(e.dx) > Math.abs(e.dy)) { mode = 'scrub'; begin = e.dx; onBusy(true); }
        if (mode === 'scrub') { finger.add(e.dx); st.drag(from - (e.dx - begin) / a.scale, finger.speed()); return; }
        if ((mode === 'lift' || mode === 'left' || mode === 'right') && held) {
          const by = e.dx / a.scale, p = st.view.project;
          next1 = mode === 'lift' ? moveBlock(p, hit, snap(held.from + by)) : mode === 'left' ? pullBlock(p, hit, Math.min(held.to - 480, snap(held.from + by)), held.to) : pullBlock(p, hit, held.from, Math.max(held.from + 480, snap(held.to + by)), true);
          setLive({ song: next1 });
          if (Date.now() - sent > 90) { sent = Date.now(); st.blocks(next1, '', true); }
          return;
        }
        if (mode === 'bend' && a.g) { const next = bend(e.dy); moved = next; setLive({ points: next, at: -1 }); hear(next); return; }
        if (mode !== 'point' || !a.g) return;
        const q = now[picked], place = a.g.place(q.value) - e.dy / HIGH, next = movePoint(now, picked, Math.abs(e.dx) < 6 ? q.frame : snap(q.frame + e.dx / a.scale), a.g.step ? (y0 + e.dy < LANE / 2 ? 1 : 0) : a.g.value(place));
        setLive({ points: next, at: picked }); hear(next);
        moved = next;
      },
      onPanResponderRelease: (_, e) => {
        const a = act.current, was = mode, time = Date.now();
        cancel();
        if (was === 'scrub') { over(); st.fling(finger.speed()); return; }
        st.letGo();
        if (was === 'draw' && moved) put(moved, 'Drew a line');
        else if (was === 'span') { if (span && span.to - span.from > 480) st.set({ span: { trackId: a.track.id, target: a.target, ...span }, dot: null }); else st.set({ span: null }); }
        else if (was === 'carry' && moved && span) { const s1 = span, by = Math.abs(e.dx) < 6 ? 0 : Math.max(-s1.from, snap(s1.from + e.dx / a.scale) - s1.from); put(moved, 'Moved a piece of a line'); st.set({ span: { trackId: a.track.id, target: a.target, from: s1.from + by, to: s1.to + by } }); }
        else if (was === 'lift' || was === 'left' || was === 'right') { if (next1) st.blocks(next1, was === 'lift' ? 'Moved automation' : 'Pulled automation'); }
        // A tap with the pen is one point of it; beside a chosen piece it lets go of it.
        else if (was === '' && a.v.pen === 'choose' && a.v.mode !== 'recording') { if (a.v.span) { engine.feel(); st.set({ span: null }); } }
        else if (was === 'bend' && moved) put(moved, 'Bent a line');
        else if (was === 'point' && moved) put(moved, 'Moved a point');
        else if (was === '' && !gliding && a.g && a.v.mode !== 'recording' && Math.hypot(e.dx, e.dy) < 10) {
          const twice = picked >= 0 && time - tapped < 380 && tappedAt === picked;
          tapped = time;
          if (twice) { engine.feel('press'); st.set({ dot: null }); put(now.filter((_x, i) => i !== picked), 'Removed a point'); tapped = 0; }
          // A tap on a point opens its tools under the line, and one more closes them.
          else if (picked >= 0) { tappedAt = picked; engine.feel(); const d = a.v.dot, same = d?.trackId === a.track.id && d.target === a.target && d.at === picked; st.set({ dot: same ? null : { trackId: a.track.id, target: a.target, at: picked }, regionId: '', many: [] }); }
          // A tap on a block chooses it. One more on a movement opens what turns it, and on its name lets go of it.
          else if (hit && hit !== a.mine?.id) { engine.feel(); st.set({ block: hit, dot: null, span: null }); }
          else if (hit && y0 < TOP - 1) { engine.feel(); st.set({ block: '', dot: null }); }
          else if (hit && a.mine?.move) { engine.feel(); st.set({ turning: a.mine.id }); }
          else if (!hit && a.mine) { engine.feel(); st.set({ block: '', dot: null }); }
          else {
            const at = from + (x0 - a.middle) / a.scale, where = at >= -8 / a.scale ? (hit ? 'block' : st.aim(a.track.id, a.target, Math.max(0, at))) : 'none';
            if (where === '') st.say('Tap under a clip');
            else if (where !== 'none') { const n = addPoint(now, a.v.snap ? snapLine(a.v.project, at, a.scale) : at, a.g.value(1 - (y0 - TOP) / HIGH), a.g.step); engine.feel('press'); st.set({ dot: null }); put(n.points, 'Added a point'); tappedAt = n.at; }
          }
        }
        moved = null; over();
      },
      onPanResponderTerminate: () => { st.letGo(); if (moved) st.line(act.current.track.id, act.current.target, now, '', true); if (next1) st.blocks(st.view.project, '', true); moved = null; over(); },
    }).panHandlers;
  }, []);
  // While a finger is on them, the blocks are drawn as they will be.
  const p = live?.song ?? (live?.points && mine && !mine.move ? putInBlock(v.project, mine.id, live.points) : v.project), t = holderOf(p, track.id) ?? track, bpm = tempoOf(p), color = colorOfTrack(track), y = (value: number) => TOP + (1 - g!.place(value)) * HIGH;
  const pieces = useMemo(() => !g ? [] : blocksOf(t, target).flatMap((b) => {
    const s1 = blockSpan(t, b), on = b.id === v.block, lit = b.off ? '#8A8F89' : color;
    if (!s1) return [];
    const line1 = between(spread(blockPoints(t, b, g, bpm), g), s1.from, s1.to, g, y), name = `${blockName(b)}${b.link ? ' \u221E' : ''}`.trim(), back = on ? lit : tint(lit, 0.55);
    return [sc.piece({ from: s1.from, to: s1.to, y: 1, h: LANE - 3, round: 8, color: tint(lit, on ? 0.3 : 0.2) }), sc.piece({ from: s1.from, to: s1.to, y: 1, h: BAR, round: 5, color: back, name, ink: sc.inkOn(back), pad: 7, room: 30 }), line1.length ? sc.line(line1, b.off ? lit : color, 2, true) : '', on && sc.dot(s1.from, TOP + HIGH / 2, 6, C.white), on && sc.dot(s1.to, TOP + HIGH / 2, 6, C.white)];
  }), [t, target, v.block, color, bpm, g?.now]);
  if (!g) return null;
  const piece = live?.span ?? (!live && v.span && v.span.trackId === track.id && v.span.target === target ? v.span : null);
  const still = tint(color, 0.5), base = mine ? pointsOf(track, target) : points, shown = mine?.move ? [] : points;
  const look = sc.scene(
    sc.piece({ from: 0, to: 48000 * 3600 * 6, y: 0, h: LANE - 1, round: 0, color: tint(color, 0.09) }),
    base.length ? sc.line(spread(base, g).map((q) => [q.frame, y(q.value), q.curve === 'hold' ? 1 : 0]), pieces.length ? tint(color, 0.7) : color, 2) : sc.line([[0, y(g.now), 0]], still, 1.6),
    !mine && base.map((q, i) => sc.dot(q.frame, y(q.value), (live && live.at === i) || chosen === i ? 8 : 5, chosen === i ? C.white : color, color, chosen === i ? 2.5 : 0)),
    pieces,
    piece && sc.piece({ from: piece.from, to: piece.to, y: 0, h: LANE - 1, round: 6, color: sc.clear(color, 0.26) }),
    !!mine && shown.map((q, i) => sc.dot(q.frame, y(q.value), (live && live.at === i) || chosen === i ? 8 : 5, chosen === i ? C.white : color, color, chosen === i ? 2.5 : 0)),
    live?.points && live.at !== undefined && live.at >= 0 && sc.tag(live.points[live.at].frame, y(live.points[live.at].value) > 34 ? y(live.points[live.at].value) - 32 : y(live.points[live.at].value) + 12, 72, 22, g.show(live.points[live.at].value)),
  );
  return (
    <View {...hands} accessible accessibilityLabel={`Line of ${g.name}, ${track.name}. ${points.length} points${blocksOf(track, target).length ? `, ${blocksOf(track, target).length} block${blocksOf(track, target).length > 1 ? 's' : ''}` : ''}`} style={[s.lane, { top }]}>
      <SongCanvas style={StyleSheet.absoluteFill} scene={look} />
    </View>
  );
});

/** What the line under a track moves, and its value. Stands at the left and stays there. */
export function LaneChip({ track, target, top = 0 }: { track: Track; target: string; top?: number }) {
  const v = useStudio(), [open, setOpen] = useState(false), g = targetOf(v.project, track, target);
  if (!g) return null;
  return <View style={[s.chip, { top: top + 5 }]}><MenuButton label={`${g.group ? `${g.group}, ` : ''}${g.name}. Choose another knob`} onPress={() => setOpen(true)} style={s.chipIn}><View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}><Txt lines={1} style={{ fontSize: 11, fontWeight: '600', color: C.soft, maxWidth: 74 }}>{g.short}</Txt><Icon name="chev" size={10} color={C.soft} /></View><ValueNow track={track} g={g} /></MenuButton>
    <TargetMenu open={open} track={track} target={target} onClose={() => setOpen(false)} onHide={() => studio().hideLine(track.id, target)} /></View>;
}
/** Every knob of a track that can have a line. The ones that have one carry a dot. */
export function TargetMenu({ open, track, target, onClose, onHide, onPick }: { open: boolean; track: Track; target: string; onClose: () => void; onHide?: () => void; onPick?: (id: string) => void }) {
  const v = useStudio(), st = studio(), [group, setGroup] = useState(''), color = colorOfTrack(track), moved = new Set(movedKnobs(track)), all = open || group ? targetsOf(v.project, track) : [], has = (g: Target) => moved.has(g.id), pick = onPick ?? ((id: string) => st.showLine(track.id, id, target));
  const item = (g: Target): MenuItem => ({ label: g.name, on: g.id === target, ...(has(g) ? { dotAfter: color } : {}), onPress: () => { setGroup(''); pick(g.id); } });
  const names = [...new Set(all.map((g) => g.group).filter(Boolean))], lines = moved.has(target);
  const last = all.find((g) => g.id === st.touched.get(track.id) && g.id !== target);
  const first: MenuItem[] = [...(last ? [{ ...item(last), label: last.group ? `${last.group}, ${last.name}` : last.name, icon: 'tune' as const, note: 'Turned last' }] : []), ...all.filter((g) => !g.group && g !== last).map((g, i) => ({ ...item(g), ...(last && !i ? { line: true } : {}) })), ...names.map((n, i): MenuItem => ({ label: n, more: true, line: i === 0, ...(all.some((g) => g.group === n && has(g)) ? { dotAfter: color } : {}), onPress: () => setGroup(n) })),
    ...(onHide ? laneItems(track, target) : []),
    ...(onHide && v.page !== 'automation' ? [{ label: 'Draw with a finger', icon: 'pen' as const, line: true, on: v.pen === 'draw', onPress: () => st.setPen('draw') }, { label: 'Choose a piece', icon: 'choose' as const, on: v.pen === 'choose', onPress: () => st.setPen('choose') }] : []),
    ...(onHide && st.pieceCopied ? [{ label: 'Paste the piece here', icon: 'put' as const, line: true, onPress: () => st.pasteSpan(track.id, target) }] : []),
    ...(onHide ? [{ label: 'Shape this line', icon: 'cSmooth' as const, disabled: st.pointsIn(track, target).length < 1, onPress: () => st.set({ shape: { trackId: track.id, target }, span: null }) }] : []),
    ...(onHide && st.lineCopied ? [{ label: 'Paste the line', icon: 'put' as const, line: true, onPress: () => pasteLine(track, target) }] : []),
    ...(onHide ? [{ label: 'Clear this line', icon: 'trash' as const, danger: true, line: true, disabled: !lines, onPress: () => { st.set({ block: '', turning: '' }); if (track.blocks) st.blocks(clearBlocks(setPoints(st.view.project, track.id, target, []), track, target), 'Cleared a line'); else st.line(track.id, target, [], 'Cleared a line'); } }, { label: 'Hide', icon: 'up' as const, onPress: onHide }] : [])];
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
  const track = dot ? holderOf(v.project, dot.trackId) : undefined, g = dot ? targetOf(v.project, track, dot.target) : undefined, points = dot ? st.pointsIn(track, dot.target) : [], q = dot ? points[dot.at] : undefined, y = dot ? top(dot.trackId, dot.target) : null;
  if (v.span || v.shape) return <SpanTools top={top} />;
  if (v.block && (!dot || !q)) return <BlockTools top={top} />;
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
  const st = studio(), { wide } = useScreen(), base = useRef(st.pointsIn(track, g.id)).current, [up, setUp] = useState(0), [strong, setStrong] = useState(1), color = colorOfTrack(track);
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
  const v = useStudio(), st = studio(), scale = v.zoom / RATE, [busy, setBusy] = useState(false), [adding, setAdding] = useState(false), [on, setOn] = useState(''), [knobs, setKnobs] = useState(false), [scroll, setScroll] = useState(0), [tall, setTall] = useState(400), p = v.project, forTrack = holderOf(p, v.trackId) ?? p.tracks[0];
  const whole = wholeOf(p), rows = [...p.tracks, whole].flatMap((t) => { const ids = new Set([...movedKnobs(t), ...(v.lines[t.id] ?? [])]); return targetsOf(p, t).filter((g) => ids.has(g.id)).map((g) => ({ t, g })); }), chosen = on ? holderOf(p, on) : undefined, [how, setHow] = useState(false);
  const under = (id: string, target: string) => { const i = rows.findIndex((r) => r.t.id === id && r.g.id === target); if (i < 0) return null; const y = i * (HEAD + LANE + GAP) + HEAD - scroll; return y + LANE + 48 < tall ? y + LANE + 3 : y - 47; };
  // Sideways the height belongs to the lines, so everything else goes into one row.
  const { wide: flat, width } = useScreen(), recorder = <View style={[s.bottom, flat && { marginHorizontal: 0, marginTop: 0, marginBottom: 0 }]}><Tap label={v.writing ? 'Stop writing my moves' : 'Record my moves'} on={v.writing} disabled={v.mode === 'recording'} onPress={st.toggleWriting} style={[s.write, flat ? s.writeFlat : u.grow, v.writing && { backgroundColor: C.brand }]}><View style={{ width: 12, height: 12, borderRadius: v.writing ? 3 : 6, backgroundColor: v.writing ? C.ink : C.brand }} /><Txt style={{ fontWeight: '700', color: v.writing ? C.ink : C.white }}>{flat ? (v.writing ? 'Recording' : 'My moves') : v.writing ? 'Recording my moves' : 'Record my moves'}</Txt></Tap>
        <MenuButton label={`When I let go: ${v.settings.latch ? 'it stays there' : 'the old line comes back'}. Choose`} disabled={v.writing || v.mode === 'recording'} onPress={() => setHow(true)} style={[s.how, flat && { height: 36, width: 50 }]}><Icon name={v.settings.latch ? 'cHold' : 'cSmooth'} size={17} /><Icon name="chev" size={11} color={C.soft} /></MenuButton></View>;
  return (
    <View style={u.grow}>
      <View style={s.top}><Bare icon="back" label="Back" onPress={st.back} />{(!flat || width > 760) && <Txt lines={1} style={[!flat && u.grow, { fontSize: width < 400 ? 16 : 19, fontWeight: '700' }]}>Automation</Txt>}{flat && <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 12 }}><View style={{ flex: 1, maxWidth: 300 }}><Pens /></View><View style={u.grow} />{recorder}</View>}<HelpMark id="automation" />
        {forTrack && <Tap label="Movements" disabled={v.mode === 'recording'} onPress={() => { engine.feel(); st.set({ moving: forTrack.id }); }} style={s.presets}><Icon name="cWave" size={16} />{width > 345 && <Txt style={{ fontSize: 13, fontWeight: '700' }}>Movements</Txt>}</Tap>}
        <MenuButton label="Add a line" onPress={() => setAdding(true)} style={u.bare}><Icon name="plus" /></MenuButton></View>
      {!flat && <Pens />}
      <View style={u.grow} onLayout={(e) => setTall(e.nativeEvent.layout.height - (flat ? 0 : 62))}>
        <Under id="lines" style={u.grow}><KeptScroll id={placeName(v)} scrollEnabled={!busy} onScroll={(e) => setScroll(e.nativeEvent.contentOffset.y)} scrollEventThrottle={32} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: flat ? 60 : 124 }}>
          {rows.map(({ t, g }) => <View key={`${t.id}/${g.id}`} style={{ marginBottom: GAP }}>
            <View style={s.head}><View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colorOfTrack(t) }} /><Txt lines={1} style={{ fontSize: 13, fontWeight: '600' }}>{t.name}</Txt><Txt lines={1} style={{ fontSize: 13, color: C.soft, flexShrink: 1 }}>{g.group}</Txt></View>
            <View style={{ height: LANE }}><LaneView track={t} target={g.id} scale={scale} onBusy={setBusy} /><LaneChip track={t} target={g.id} /></View>
          </View>)}
          {!rows.length && <Txt style={s.none}>No lines yet</Txt>}
        </KeptScroll>
        {rows.length > 0 && <Playhead needed={false} />}</Under>
        <DotTools top={under} />
        {!flat && <View style={{ position: 'absolute', left: 6, right: 6, bottom: 2, borderRadius: 30 }}><Frost of="lines" corner={30} />{recorder}</View>}
      </View>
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
  presets: { height: 34, borderRadius: 17, paddingHorizontal: 11, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: C.chip }, lane: { position: 'absolute', left: 0, right: 0, height: LANE - 1, overflow: 'hidden' }, chip: { position: 'absolute', left: 4 }, chipIn: { minWidth: 60, height: 38, borderRadius: 10, paddingHorizontal: 8, justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.78)' },
  top: { height: 48, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center' }, head: { height: HEAD, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 8 }, none: { color: C.faint, textAlign: 'center', marginTop: 60 },
  tools: { position: 'absolute', right: 10, flexDirection: 'row', borderRadius: 22, paddingHorizontal: 4, height: 44, alignItems: 'center' }, value: { height: 32, minWidth: 54, borderRadius: 16, paddingHorizontal: 11, marginHorizontal: 3, alignItems: 'center', justifyContent: 'center', backgroundColor: C.chip },
  word: { width: 54, fontSize: 12, fontWeight: '600', color: C.soft }, shaper: { position: 'absolute', left: 10, right: 10, borderRadius: 20, paddingLeft: 14, paddingRight: 4, paddingVertical: 4, flexDirection: 'row', alignItems: 'center', gap: 4 },
  pens: { flexDirection: 'row', gap: 6, paddingHorizontal: 14, paddingBottom: 8 }, penIn: { flex: 1, height: 36, borderRadius: 18, flexDirection: 'row', gap: 7, alignItems: 'center', justifyContent: 'center', backgroundColor: C.chip },
  writeFlat: { height: 36, borderRadius: 18, paddingHorizontal: 14 }, bottom: { flexDirection: 'row', gap: 8, margin: 8 }, how: { width: 58, height: 44, borderRadius: 22, flexDirection: 'row', gap: 4, alignItems: 'center', justifyContent: 'center', backgroundColor: C.pale },
  write: { height: 44, borderRadius: 22, flexDirection: 'row', gap: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: C.pale },
});
