// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import { fadeAt } from '../format';
import { useEffect, useRef } from 'react';
import { View } from 'react-native';

import type { SongCanvasProps } from './SongCanvas';

// The same picture in a browser. Follows SongPainter.java and SongClock.java
// step by step, so both look alike. Used to look at the app on a computer.

const RATE = 48, WAIT = 1500, JUMP = 12000;
/** Where the song is, and how far it is zoomed in. */
class SongClock {
  a = 0; speed = 0; error = 0; from = 0; to = 0; k = 1; since = 0; begun = 0; ms = 0; z = 48; running = false; g = 0; way = 1; glowAt = 0; touched = 0;
  at(place: number, runs: boolean, busy: boolean, now = performance.now()): void { const next = runs && !this.ms ? this.place(now) - place : 0; this.error = Math.abs(next) < JUMP ? next : 0; if (!runs && place !== this.a) this.way = place > this.a ? 1 : -1; if (runs) this.way = 1; if (busy) this.touched = now; this.a = place; this.since = now; this.running = runs; this.speed = runs ? RATE : 0; this.ms = 0; }
  glide(a: number, b: number, ms: number, k: number, now = performance.now()): void { Object.assign(this, { from: a, to: b, ms: Math.max(1, ms), k, begun: now, running: false, error: 0, way: b >= a ? 1 : -1, touched: now }); }
  place(now: number): number { if (this.ms > 0) { const x = (now - this.begun) / this.ms; return x >= 1 ? this.to : this.from + ((this.to - this.from) * (1 - Math.exp(-this.k * x))) / (1 - Math.exp(-this.k)); } const t = Math.max(0, Math.min(WAIT, now - this.since)); return this.a + this.speed * t + this.error * Math.exp(-t / 110); }
  moving(now: number): boolean { return this.ms > 0 ? now - this.begun < this.ms : this.running && now - this.since < WAIT; }
  glow(now: number): number { const want = this.running && now - this.since < WAIT ? 1 : this.ms > 0 && now - this.begun < this.ms * 0.5 ? 0.7 : 0; this.g += (want - this.g) * (1 - Math.exp(-Math.min(100, Math.max(0, now - this.glowAt)) / 90)); this.glowAt = now; if (!want && this.g < 0.01) this.g = 0; return this.g; }
}
const clock = new SongClock(), live: [number, number][] = [], shapes = new Map<string, Uint8Array[] | null>(), web = globalThis as unknown as { songView?: object; shapeText?: (file: string) => string | null };
web.songView = { at: (f: number, r: boolean, b: boolean) => clock.at(f, r, b), glide: (a: number, b: number, ms: number, k: number) => clock.glide(a, b, ms, k), zoom: (z: number) => { clock.z = z; }, sung: (f: number, h: number) => { if (h < 0) live.length = 0; else live.push([f, h]); }, clock };
const HEIGHT = Array.from({ length: 256 }, (_, i) => Math.pow(i / 255, 1.45));
function shapeOf(file: string): Uint8Array[] | null {
  const known = shapes.get(file);
  if (known !== undefined) return known;
  const text = web.shapeText?.(file);
  if (!text) return null;
  let now: Uint8Array = Uint8Array.from({ length: text.length >> 1 }, (_, i) => parseInt(text.slice(2 * i, 2 * i + 2), 16));
  const all = [now];
  while (now.length > 1) { const half = new Uint8Array((now.length + 1) >> 1); now.forEach((v, i) => { if (v > half[i >> 1]) half[i >> 1] = v; }); all.push(half); now = half; }
  shapes.set(file, all);
  return all;
}
const FONT = (size: number) => `700 ${size}px Inter, Roboto, sans-serif`;

function draw(c: CanvasRenderingContext2D, W: number, H: number, scene: string, curves: Map<string, number[]>, light: { v: number; at: number }): void {
  const now = performance.now(), place = clock.place(now), s = clock.z / 48000, middle = W / 2, X = (f: number) => Math.max(-4000, Math.min(W + 4000, middle + (f - place) * s)), frameAt = (x: number) => place + (x - middle) / s;
  const round = (a: number, y: number, b: number, z: number, r: number | number[]) => { c.beginPath(); c.roundRect(a, y, Math.max(0, b - a), Math.max(0, z - y), r); };
  const words = (t: string, x: number, mid: number, size: number, color: string, room: number): number => { if (!t || room < 6) return x; c.font = FONT(size); while (t && c.measureText(t).width > room) t = t.slice(0, -1); c.fillStyle = color; c.fillText(t, x, mid + size * 0.355); return x + c.measureText(t).width; };
  const faded = (hex: string, share: number) => `${hex.slice(0, 7)}${Math.round((hex.length > 8 ? parseInt(hex.slice(7, 9), 16) : 255) * Math.max(0, Math.min(1, share))).toString(16).padStart(2, '0')}`;
  c.clearRect(0, 0, W, H);
  c.lineJoin = 'round'; c.lineCap = 'round';
  for (const row of scene ? scene.split('\n') : []) {
    const q = row.split('\t'), n = (i: number) => Number(q[i] || 0), on = (i: number) => q[i] === '1';
    if (q[0] === 'grid') {
      const y = n(1), h = n(2), levels = q[3].split(',').map(Number), bar = n(4), first = Math.max(0, X(0));
      if (first >= W) continue;
      c.fillStyle = q[5]; c.fillRect(first, y, W - first, h);
      let fine = 0; for (let i = levels.length - 1; i >= 0; i--) if (levels[i] * s >= 9) { fine = i; break; }
      const least = levels[fine], four = Math.max(bar * 4, least * 2), from = Math.max(0, frameAt(0)), to = frameAt(W), barAt = levels.findIndex((x) => Math.abs(x - bar) < 1e-2);
      c.fillStyle = q[6]; for (let i = Math.floor(from / four); i * four < to; i++) if (i & 1) { const a = Math.max(first, X(i * four)); c.fillRect(a, y, Math.min(W, X((i + 1) * four)) - a, h); }
      for (let i = Math.floor(from / least); i * least < to; i++) { const f = i * least; let k = fine; for (let j = 0; j <= fine; j++) { const z = f / levels[j]; if (Math.abs(z - Math.round(z)) < 1e-4) { k = j; break; } } const strong = [0.95, 0.72, 0.58, 0.42, 0.3][Math.min(4, Math.max(0, k - barAt))]; c.fillStyle = `rgba(0,0,0,${strong * (k === fine ? Math.min(1, 0.45 + (least * s - 9) / 16) : 1)})`; c.fillRect(X(f), y, 1, h); }
    } else if (q[0] === 'rect') {
      const a = X(n(1)), b = Math.max(X(n(2)) - 1, a + 3), y = n(3), h = n(4), r = n(5), wide = b - a;
      if (b < 0 || a > W) continue;
      round(a, y, b, y + h, r); c.fillStyle = q[6]; c.fill();
      if (q[9] && wide > n(12)) { const from = Math.max(a + n(11), 6); words(q[9], from, y + h / 2, h < 16 ? 9 : 11.5, q[10], b - n(11) * 0.6 - from); }
      if (n(8)) { const i = n(8) / 2; round(a + i, y + i, b - i, y + h - i, r); c.strokeStyle = q[7]; c.lineWidth = n(8); c.stroke(); }
      if (q[13] && wide > 26) { const e = Math.min(5, h * 0.2); c.fillStyle = q[13]; round(a + 3, y + e, a + 5.5, y + h - e, 1); c.fill(); round(b - 5.5, y + e, b - 3, y + h - e, 1); c.fill(); }
    } else if (q[0] === 'clip') {
      const a = X(n(1)), b = Math.max(X(n(2)), a + 4), y = n(3), z = y + n(4), bar = n(5), r = Math.min(7, (b - a) / 2), L = Math.max(a, -20), R = Math.min(b, W + 20), some = on(11) ? 0.85 : 1;
      if (b < 0 || a > W) continue;
      round(L, y + bar, R, z, [0, 0, r, r]); c.fillStyle = faded(q[6], some); c.fill();
      c.fillStyle = q[9];
      for (let i = 19; i + 4 < q.length; i += 5) {
        const shape = shapeOf(q[i]), src = n(i + 1), at = n(i + 2), gain = Math.pow(n(i + 4), 0.725), first = Math.max(at, frameAt(Math.max(a, 0))), last = Math.min(at + n(i + 3), frameAt(Math.min(b, W)));
        if (!shape || last <= first) continue;
        const wide = 1 / s, mid = (y + bar + z) / 2, room = (z - y - bar - 4) / 2, l0 = shape[0], up = (k: number) => HEIGHT[l0[Math.max(0, Math.min(l0.length - 1, k))] ?? 0];
        for (let k = Math.floor(first / wide); k < last / wide; k++) {
          const f = k * wide + src - at; let v = 0;
          if (wide < 288) { const t = (f + wide / 2) / 240 - 0.5, j = Math.floor(t), e = (1 - Math.cos(Math.PI * (t - j))) / 2; v = t < -0.5 || t > l0.length - 0.5 ? 0 : up(j) * (1 - e) + up(j + 1) * e; }
          else { const i0 = Math.max(0, Math.floor(f / 240)), i1 = Math.max(i0, Math.ceil((f + wide) / 240) - 1), d = Math.min(shape.length - 1, 31 - Math.clz32(i1 - i0 + 1)), l = shape[d]; let top = 0; for (let j = i0 >> d; j <= Math.min(l.length - 1, i1 >> d); j++) top = Math.max(top, l[j]); v = HEIGHT[top]; }
          const h = Math.max(0.5, Math.min(1, v * gain) * room); c.fillRect(middle + (k * wide - place) * s, mid - h, 1.05, 2 * h);
        }
      }
      for (const [from, to, into] of [[a, X(n(1) + n(15)), true], [X(n(2) - n(16)), b, false]] as const) if (to - from >= 3) { const kind = Number(q[18].split(',')[into ? 0 : 1]), quiet = into ? from : to, loud = into ? to : from, run = () => { for (let i = 0; i <= 16; i++) c.lineTo(quiet + ((loud - quiet) * i) / 16, z - (z - y - bar) * fadeAt(i / 16, kind)); }; c.beginPath(); c.moveTo(quiet, y + bar); run(); c.closePath(); c.fillStyle = 'rgba(0,0,0,0.6)'; c.fill(); c.beginPath(); run(); c.strokeStyle = 'rgba(255,255,255,0.8)'; c.lineWidth = 1.4; c.stroke(); }
      round(L, y, R, y + bar, [r, r, 0, 0]); c.fillStyle = faded(q[7], some); c.fill();
      const mid = y + bar / 2, size = bar > 17 ? 12.5 : 10.5, end = Math.min(b, W) - 5; let at = Math.max(a + 5, n(17));
      if (q[12] && end - at > 24) { c.font = FONT(size - 1); const wide = c.measureText(q[12]).width + 9; if (at + wide < end + 3) { round(at - 2, y + 1.5, at - 2 + wide, y + bar - 1.5, bar / 2); c.fillStyle = q[8]; c.fill(); words(q[12], at + 2.5, mid, size - 1, q[7], wide); at += wide + 2; } }
      at = words(q[13], at, mid, size, q[8], end - at);
      if (q[14] && end - at > 30) words(q[14], at + 7, mid, size - 1, faded(q[8], 0.72), end - at - 7);
      if (on(10)) { round(L + 1, y + 1, R - 1, z - 1, r); c.strokeStyle = '#FFFFFF'; c.lineWidth = 2; c.stroke(); }
    } else if (q[0] === 'line') {
      const p = q[1].split(',').map(Number), start = Math.max(0, X(0)), m = p.length / 3; if (!q[1]) continue;
      c.save(); c.beginPath(); c.rect(start, 0, W, H); c.clip(); c.beginPath(); c.moveTo(on(4) ? X(p[0]) : Math.min(start, X(p[0])), p[1]);
      for (let i = 0; i < m; i++) { if (i && p[3 * i - 1] === 1) c.lineTo(X(p[3 * i]), p[3 * i - 2]); c.lineTo(X(p[3 * i]), p[3 * i + 1]); }
      if (!on(4)) c.lineTo(Math.max(W, X(p[3 * m - 3])), p[3 * m - 2]); c.strokeStyle = q[2]; c.lineWidth = n(3); c.stroke(); c.restore();
    } else if (q[0] === 'dot') { c.beginPath(); c.arc(X(n(1)), n(2), n(3), 0, 7); if (q[4]) { c.fillStyle = q[4]; c.fill(); } if (n(6)) { c.strokeStyle = q[5]; c.lineWidth = n(6); c.stroke(); }
    } else if (q[0] === 'tag') { const x = X(n(1)), w = n(3); round(x - w / 2, n(2), x + w / 2, n(2) + n(4), n(4) / 2); c.fillStyle = '#FFFFFF'; c.fill(); c.font = FONT(12.5); words(q[5], x - Math.min(w, c.measureText(q[5]).width) / 2, n(2) + n(4) / 2, 12.5, '#000000', w);
    } else if (q[0] === 'bars') { const bar = n(1); let every = 1; while (every < 128 && every * bar * s < 44) every *= 2; for (let b = Math.max(0, Math.floor(frameAt(-50) / bar / every) * every); b * bar < frameAt(W); b += every) words(String(b + 1), X(b * bar), 8, 11, q[2], 50);
    } else if (q[0] === 'mark') { const x = X(n(1)); c.beginPath(); c.moveTo(x - 5, 0.5); c.lineTo(x + 5, 0.5); c.lineTo(x, 8.5); c.fillStyle = q[2]; c.fill();
    } else if (q[0] === 'loop') {
      const a = X(n(1)), b = Math.max(X(n(2)), a + 4), y = n(3), z = y + n(4), wide = b - a, k = 13 / 20, x = wide > 46 ? Math.max(a + 11, 2) : wide >= 17 ? a + (wide - 13) / 2 : a + wide + 11;
      round(Math.max(a, -20), y, Math.min(b, W + 20), z, 5); c.fillStyle = q[7]; c.fill();
      c.save(); c.translate(x, y + 2); c.scale(k, k); c.strokeStyle = wide >= 17 ? q[8] : q[9]; c.lineWidth = 1.25 / k; c.stroke(new Path2D(on(6) ? 'M10 2.5h0a2.8 2.8 0 0 1 2.8 2.8v3.4a2.8 2.8 0 0 1 -2.8 2.8h-0a2.8 2.8 0 0 1 -2.8 -2.8v-3.4a2.8 2.8 0 0 1 2.8 -2.8zM4 9.5a6 6 0 0 0 12 0M10 15.5v2' : 'M4 9a4 4 0 0 1 4-4h7M12.5 2.5 15 5l-2.5 2.5M16 11a4 4 0 0 1-4 4H5M7.5 12.5 5 15l2.5 2.5')); c.restore();
      if (on(5)) { const all = wide > 30 ? [a + 3, b - 6] : [a - 7, b + 3]; c.fillStyle = wide > 30 ? faded(q[8], 0.55) : q[9]; for (const e of all) { round(e, y + 3, e + (wide > 30 ? 3 : 4), z - 3, 1.5); c.fill(); } }
    } else if (q[0] === 'head') { const x = X(0) - middle + n(8), room = middle - 46, mid = n(1) + n(2) / 2; words(q[3], x, mid - 11, 13, q[4], room); c.font = FONT(11); const wide = c.measureText(q[5]).width + 16; round(x, mid + 1, x + wide, mid + 20, 9.5); c.fillStyle = q[6]; c.fill(); words(q[5], x + 8, mid + 10.5, 11, q[7], wide);
    } else if (q[0] === 'tune') {
      const v = curves.get(q[1]); if (!v) continue;
      const by = n(2), a = Math.max(n(3), frameAt(0)), b = Math.min(n(4), frameAt(W)), step = Math.max(1, Math.floor(1.6 / (480 * s))); let pen = false; c.beginPath();
      for (let i = Math.max(0, Math.floor(Math.floor((a - by) / 480) / step) * step); i < v.length && i * 480 + by < b; i += step) { if (!v[i]) { pen = false; continue; } const x = X(i * 480 + 240 + by), y = (n(5) + 0.5 - v[i] / 100) * n(6); if (pen) c.lineTo(x, y); else c.moveTo(x, y); pen = true; }
      c.strokeStyle = q[7]; c.lineWidth = n(8); c.stroke();
    } else if (q[0] === 'live' && live.length) {
      const y = n(1), h = n(2), mid = y + h / 2, room = h / 2 - 8, from = Math.max(0, X(live[0][0])); round(from, y, middle, y + h, 7); c.fillStyle = q[3]; c.fill();
      c.beginPath(); for (const [f, v] of live) c.lineTo(Math.min(middle, X(f)), mid - Math.max(0.6, v * room)); for (const [f, v] of [...live].reverse()) c.lineTo(Math.min(middle, X(f)), mid + Math.max(0.6, v * room)); c.fillStyle = q[4]; c.fill();
    } else if (q[0] === 'glow') { const g = clock.glow(now); if (g > 0) { const far = Math.max(18, Math.min(120, clock.z * 0.5)) * (clock.way > 0 ? -1 : 1), l = c.createLinearGradient(middle, 0, middle + far, 0); l.addColorStop(0, faded(q[1], 0.62 * g)); l.addColorStop(0.4, faded(q[1], 0.26 * g)); l.addColorStop(1, faded(q[1], 0)); c.fillStyle = l; c.fillRect(Math.min(middle, middle + far), 0, Math.abs(far), H); }
    } else if (q[0] === 'now') { const need = on(3) || clock.moving(now) || now - clock.touched < 2000; light.v += ((need ? 1 : 0.6) - light.v) * (1 - Math.exp(-Math.min(100, now - light.at) / (need ? 40 : 220))); light.at = now; c.fillStyle = faded(q[1], light.v); c.fillRect(middle - 1, 0, 2, H); if (on(2)) { c.beginPath(); c.arc(middle, 5, 5, 0, 7); c.fill(); } }
  }
}

export function SongCanvas({ scene, curves = '', style }: SongCanvasProps) {
  const box = useRef<HTMLCanvasElement>(null), act = useRef({ scene, curves: new Map<string, number[]>(), text: '' }), light = useRef({ v: 1, at: 0 });
  act.current.scene = scene;
  if (act.current.text !== curves) { act.current.text = curves; act.current.curves = new Map(curves ? curves.split('\n').map((l) => { const i = l.indexOf('\t'); return [l.slice(0, i), l.slice(i + 1).split(',').map(Number)] as const; }) : []); }
  useEffect(() => {
    let frame = 0;
    const step = () => {
      const c = box.current;
      if (c) { const d = window.devicePixelRatio || 1, W = c.clientWidth, H = c.clientHeight; if (c.width !== Math.round(W * d) || c.height !== Math.round(H * d)) { c.width = Math.round(W * d); c.height = Math.round(H * d); } const g = c.getContext('2d'); if (g && W && H) { g.setTransform(d, 0, 0, d, 0, 0); draw(g, W, H, act.current.scene, act.current.curves, light.current); } }
      frame = requestAnimationFrame(step);
    };
    step();
    return () => cancelAnimationFrame(frame);
  }, []);
  return <View pointerEvents="none" style={style}><canvas ref={box} data-scene={scene} style={{ width: '100%', height: '100%', display: 'block' }} /></View>;
}
