import { inputWeight, outputWeight } from '../sim/brain.ts';
import { MAX_JOINTS, MAX_SEGMENTS } from '../sim/types.ts';
import type { Replay, SceneData } from './format.ts';

export interface Frames {
  r: Replay;
  n: number;
  pose: Int16Array;
  predator: Int16Array | null;
  brain: Int8Array;
  slots: Map<number, number>;
  cx: Float32Array;
}

/** Each species gets its own hue; the violet range is skipped. */
export function speciesHue(id: number): number {
  const h = (id * 137.508 + 100) % 265;
  return h < 235 ? h : h + 95;
}

const HALF_WIDTH = 80;
const GROUND_LINE = 0.6;
type Pt = [number, number];

export class SceneView {
  showBrain = true;
  still = false;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly canvas: HTMLCanvasElement;
  private w = 0;
  private h = 0;
  private ppm = 80;
  private camX = 0;
  private camY = 0;
  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
  }
  resize(): void {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.w = this.canvas.clientWidth;
    this.h = this.canvas.clientHeight;
    this.canvas.width = Math.round(this.w * dpr);
    this.canvas.height = Math.round(this.h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.ppm = Math.max(48, Math.min(105, this.w / 12));
  }
  /** Jump the camera instead of gliding: used when a new replay loads. */
  cut(f: Frames, frame: number): void {
    this.camX = f.cx[Math.min(f.r.frames - 1, Math.floor(frame))]!;
    this.camY = NaN;
  }
  private X = (x: number): number => this.w / 2 + (x - this.camX) * this.ppm;
  private Y = (y: number): number => this.h * GROUND_LINE - (y - this.camY) * this.ppm;

  draw(f: Frames, frame: number, scene: SceneData, ghost: Frames | null, time: number, dt: number): void {
    const { ctx, w, h } = this;
    const last = f.r.frames - 1;
    const i = Math.min(last, Math.floor(frame)), j = Math.min(last, i + 1), k = Math.min(1, frame - i);
    const target = f.cx[i]! + (f.cx[j]! - f.cx[i]!) * k;
    const ease = this.still ? 1 : 1 - Math.exp(-dt * 5);
    this.camX += (target - this.camX) * ease;
    const g = ground(scene, this.camX);
    this.camY = Number.isNaN(this.camY) ? g : this.camY + (g - this.camY) * (this.still ? 1 : 1 - Math.exp(-dt * 2));

    this.sky();
    this.markers(scene, f.r.stage === 'walk');
    if (ghost && ghost.r.id !== f.r.id) this.creature(ghost, Math.min(ghost.r.frames - 1, frame), null);
    if (f.predator) this.predator(f, i, j, k);
    this.creature(f, frame, speciesHue(f.r.species));
    this.boulders(scene);
    this.food(f, i, time);
    this.ground(scene);
    if (this.showBrain) this.roots(f, i);
    // darken the edges like a night lens
    const v = ctx.createRadialGradient(w / 2, h * 0.5, Math.min(w, h) * 0.45, w / 2, h * 0.5, Math.max(w, h) * 0.75);
    v.addColorStop(0, 'rgba(2,14,16,0)');
    v.addColorStop(1, 'rgba(2,14,16,0.75)');
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, w, h);
  }

  private sky(): void {
    const { ctx, w, h } = this;
    const s = ctx.createLinearGradient(0, 0, 0, h * 0.7);
    s.addColorStop(0, '#052023');
    s.addColorStop(1, '#12494a');
    ctx.fillStyle = s;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#cfe9dd';
    for (let i = 0; i < 70; i++) {
      const u = frac(Math.sin(i * 91.7) * 4371.3), v = frac(Math.sin(i * 47.1) * 9173.7);
      const x = (((u * w * 1.1 - this.camX * 2) % (w * 1.1)) + w * 1.1) % (w * 1.1);
      ctx.globalAlpha = 0.12 + 0.35 * frac(u * 13);
      ctx.fillRect(x, v * h * 0.42, 1.5, 1.5);
    }
    ctx.globalAlpha = 1;
    // distant forest ridges, moving slower than the ground
    for (const [depth, base, color] of [[0.12, 0.2, '#0e4042'], [0.28, 0.1, '#0a3235']] as const) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let x = 0; x <= w + 6; x += 6) {
        const u = x / 105 + this.camX * depth + depth * 90;
        const tree = Math.abs(((u * (3 - depth * 4)) % 1) - 0.5) * 22;
        ctx.lineTo(x, h * (GROUND_LINE - base) - Math.sin(u * 0.7) * 20 - Math.sin(u * 0.27) * 26 + tree);
      }
      ctx.lineTo(w, h);
      ctx.fill();
    }
  }

  private ground(scene: SceneData): void {
    const { ctx, w, h } = this;
    const span = w / this.ppm;
    const line: Pt[] = [[-10, this.Y(ground(scene, this.camX - span / 2 - 10 / this.ppm))]];
    for (let x = Math.ceil((this.camX - span / 2) / 2) * 2; x < this.camX + span / 2; x += 2) line.push([this.X(x), this.Y(ground(scene, x))]);
    line.push([w + 10, this.Y(ground(scene, this.camX + span / 2 + 10 / this.ppm))]);
    ctx.beginPath();
    line.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.strokeStyle = 'rgba(147,184,174,0.55)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.lineTo(w + 10, h + 10);
    ctx.lineTo(-10, h + 10);
    const g = ctx.createLinearGradient(0, h * 0.55, 0, h);
    g.addColorStop(0, '#062426');
    g.addColorStop(1, '#031416');
    ctx.fillStyle = g;
    ctx.fill();
  }

  private markers(scene: SceneData, show: boolean): void {
    if (!show) return;
    const { ctx, w } = this;
    ctx.font = "15px 'Alegreya Sans', sans-serif";
    ctx.textAlign = 'center';
    const from = Math.ceil((this.camX - w / this.ppm / 2) / 5) * 5;
    for (let x = from; this.X(x) < w; x += 5) {
      const y = this.Y(ground(scene, x));
      ctx.strokeStyle = 'rgba(147,184,174,0.3)';
      ctx.beginPath();
      ctx.moveTo(this.X(x), y);
      ctx.lineTo(this.X(x), y - 26);
      ctx.stroke();
      ctx.fillStyle = 'rgba(180,210,200,0.75)';
      ctx.fillText(x === 0 ? 'start' : `${x} m`, this.X(x), y - 32);
    }
  }

  private boulders(scene: SceneData): void {
    const { ctx } = this;
    for (const b of scene.boulders) {
      const x = this.X(b.x), y = this.Y(b.y), r = b.r * this.ppm;
      if (x < -r || x > this.w + r) continue;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(7,38,41,0.72)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(147,184,174,0.45)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x - r * 0.1, y - r * 0.02, r * 0.78, Math.PI * 1.12, Math.PI * 1.5);
      ctx.strokeStyle = 'rgba(147,184,174,0.18)';
      ctx.stroke();
    }
  }

  private creature(f: Frames, frame: number, hue: number | null): void {
    const { ctx, ppm } = this;
    const i = Math.floor(frame), j = Math.min(f.r.frames - 1, i + 1), k = frame - i;
    const bones = f.r.segments.map((s, q) => {
      const a = (i * f.n + q) * 3, b = (j * f.n + q) * 3;
      const at = (o: number): number => f.pose[a + o]! + (f.pose[b + o]! - f.pose[a + o]!) * k;
      const a0 = f.pose[a + 2]! / 5000, turn = f.pose[b + 2]! / 5000 - a0;
      const ang = a0 + (turn - 2 * Math.PI * Math.round(turn / (2 * Math.PI))) * k;
      const x = at(0) / 200, y = at(1) / 200, reach = Math.max(0.01, s.hl - s.hh);
      const dx = Math.cos(ang) * reach, dy = Math.sin(ang) * reach;
      return { x1: this.X(x - dx), y1: this.Y(y - dy), x2: this.X(x + dx), y2: this.Y(y + dy), w: s.hh * 2 * ppm };
    });
    const stroke = (extra: number, style: string): void => {
      ctx.strokeStyle = style;
      for (const b of bones) {
        ctx.lineWidth = b.w + extra;
        ctx.beginPath();
        ctx.moveTo(b.x1, b.y1);
        ctx.lineTo(b.x2, b.y2);
        ctx.stroke();
      }
    };
    ctx.save();
    ctx.lineCap = 'round';
    if (hue === null) {
      stroke(0, 'rgba(190,215,208,0.2)');
    } else {
      ctx.globalCompositeOperation = 'lighter';
      stroke(34, `hsla(${hue},70%,45%,0.035)`);
      stroke(20, `hsla(${hue},70%,45%,0.06)`);
      stroke(8, `hsla(${hue},70%,50%,0.12)`);
      ctx.globalCompositeOperation = 'source-over';
      stroke(0, `hsl(${hue},48%,42%)`);
      stroke(-5, `hsl(${hue},62%,66%)`);
      const root = bones[0]!;
      ctx.fillStyle = '#f4fff6';
      ctx.beginPath();
      ctx.arc(root.x2, root.y2, Math.max(2, root.w * 0.16), 0, 7);
      ctx.fill();
    }
    ctx.restore();
  }

  private predator(f: Frames, i: number, j: number, k: number): void {
    const { ctx, ppm } = this, p = f.predator!;
    const wx = (p[i * 2]! + (p[j * 2]! - p[i * 2]!) * k) / 200, wy = (p[i * 2 + 1]! + (p[j * 2 + 1]! - p[i * 2 + 1]!) * k) / 200;
    const x = this.X(wx), y = this.Y(wy), prev = p[Math.max(0, i - 3) * 2]! / 200;
    const mode = f.r.modes[i];
    const dir = Math.sign(wx - prev || f.cx[i]! - wx) || 1;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(dir * ppm, ppm);
    ctx.fillStyle = '#020b0c';
    ctx.strokeStyle = mode === 'c' ? 'rgba(255,122,82,0.8)' : 'rgba(255,122,82,0.35)';
    ctx.lineWidth = 0.02;
    // reach is 0.8 m, so the drawn body is about that size
    ctx.beginPath();
    ctx.moveTo(0.75, 0);
    ctx.quadraticCurveTo(0.6, -0.3, 0.25, -0.28);
    ctx.quadraticCurveTo(-0.1, -0.5, -0.5, -0.2);
    ctx.lineTo(-1.05, -0.32);
    ctx.lineTo(-0.7, 0.05);
    ctx.lineTo(-0.62, 0.6);
    ctx.lineTo(-0.45, 0.6);
    ctx.lineTo(-0.35, 0.2);
    ctx.lineTo(0.2, 0.2);
    ctx.lineTo(0.28, 0.6);
    ctx.lineTo(0.45, 0.6);
    ctx.lineTo(0.42, 0.12);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = mode === 'c' ? '#ff7a52' : '#b8604a';
    ctx.beginPath();
    ctx.arc(0.5, -0.12, 0.045, 0, 7);
    ctx.fill();
    ctx.restore();
    if (mode === 'c') {
      ctx.strokeStyle = 'rgba(255,122,82,0.28)';
      ctx.setLineDash([3, 7]);
      ctx.beginPath();
      ctx.moveTo(x + dir * 0.5 * ppm, y - 0.12 * ppm);
      ctx.lineTo(this.X(f.cx[i]!), this.Y(f.pose[i * f.n * 3 + 1]! / 200));
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  private food(f: Frames, i: number, time: number): void {
    const { ctx } = this;
    let at = -1;
    while (at + 1 < f.r.food.length && f.r.food[at + 1]![0] <= i) at++;
    if (at < 0) return;
    const [since, x, y] = f.r.food[at]!;
    const pulse = this.still ? 1 : 0.85 + 0.15 * Math.sin(time * 5);
    const px = this.X(x), py = this.Y(y);
    const halo = ctx.createRadialGradient(px, py, 0, px, py, 34 * pulse);
    halo.addColorStop(0, 'rgba(255,217,138,0.65)');
    halo.addColorStop(1, 'rgba(255,217,138,0)');
    ctx.fillStyle = halo;
    ctx.fillRect(px - 40, py - 40, 80, 80);
    ctx.fillStyle = '#fff3cf';
    ctx.beginPath();
    ctx.arc(px, py, 3.5, 0, 7);
    ctx.fill();
    const age = (i - since) / 15;
    if (at > 0 && age < 1) {
      const [, ox, oy] = f.r.food[at - 1]!;
      ctx.strokeStyle = `rgba(255,217,138,${0.8 * (1 - age)})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(this.X(ox), this.Y(oy), 8 + age * 40, 0, 7);
      ctx.stroke();
    }
  }

  /** The recorded brain, drawn as roots under the creature: senses at the surface, muscles at the bottom. */
  private roots(f: Frames, frame: number): void {
    const { ctx, w, h } = this;
    const [ni, nh, no] = f.r.brainSize;
    const size = ni + nh + no;
    const row = Math.min(Math.floor(f.brain.length / size) - 1, Math.floor(frame / f.r.brainEvery)) * size;
    const act = (q: number): number => f.brain[row + q]! / 127;
    const joints = f.r.segments.filter((s) => s.slot > 0).map((s) => s.slot - 1);
    const base = MAX_JOINTS * 2 + MAX_SEGMENTS;
    const groups: [string, number[]][] = [
      ['angles', joints], ['speeds', joints.map((j) => j + MAX_JOINTS)], ['touch', f.r.segments.map((s) => MAX_JOINTS * 2 + s.slot)],
      ['balance', [0, 1, 2, 3, 4].map((q) => base + q)], ['clock', [base + 5, base + 6]],
    ];
    if (f.r.stage !== 'walk') groups.push(['food', [base + 7, base + 8]]);
    if (f.r.stage === 'hide') groups.push(['predator', [base + 9, base + 10]], ['cover', [base + 11, base + 12]]);
    const width = Math.min(w - 40, 860), left = (w - width) / 2;
    const top = h * GROUND_LINE + Math.min(74, h * 0.13), bottom = h - 34;
    const place = new Map<number, Pt>();
    const cells = groups.reduce((n, [, v]) => n + Math.max(v.length, 2.4) + 1, -1);
    let u = 0;
    ctx.font = `${w < 600 ? 12 : 14}px 'Alegreya Sans', sans-serif`;
    ctx.textAlign = 'center';
    const stagger = w < 600 && groups.length > 5; // neighbouring labels would touch on a phone
    groups.forEach(([name, list], at) => {
      const span = Math.max(list.length, 2.4);
      list.forEach((q, n) => place.set(q, [left + ((u + (span - list.length) / 2 + n + 0.5) / cells) * width, top]));
      ctx.fillStyle = 'rgba(170,200,190,0.8)';
      ctx.fillText(name, left + ((u + span / 2) / cells) * width, top - 11 - (stagger && at % 2 ? 13 : 0));
      u += span + 1;
    });
    const hid = (q: number): Pt => [left + width * (0.12 + (0.76 * (q + 0.5)) / nh), (top + bottom) / 2 + (q % 2 ? 9 : -9)];
    const out = (q: number): Pt => [w / 2 + (joints.indexOf(q) - (joints.length - 1) / 2) * Math.min(60, (width * 0.6) / joints.length), bottom];
    const link = (a: Pt, b: Pt, v: number): void => {
      const m = Math.min(1, Math.abs(v) * 0.9);
      if (m < 0.12) return;
      ctx.strokeStyle = v > 0 ? `rgba(255,217,138,${m * 0.55})` : `rgba(94,190,190,${m * 0.55})`;
      ctx.lineWidth = 0.5 + m * 1.3;
      ctx.beginPath();
      ctx.moveTo(a[0], a[1]);
      ctx.bezierCurveTo(a[0], a[1] + (b[1] - a[1]) * 0.6, b[0], b[1] - (b[1] - a[1]) * 0.5, b[0], b[1]);
      ctx.stroke();
    };
    for (let q = 0; q < nh; q++) {
      const at = hid(q);
      for (const [i, p] of place) link(p, at, f.r.weights[inputWeight(q, i)]! * act(i));
      for (const o of joints) link(at, out(o), f.r.weights[outputWeight(o, q)]! * act(ni + q));
    }
    const dot = (p: Pt, v: number, r: number): void => {
      ctx.fillStyle = '#0c3335';
      ctx.beginPath();
      ctx.arc(p[0], p[1], r, 0, 7);
      ctx.fill();
      ctx.fillStyle = v > 0 ? `rgba(255,217,138,${Math.abs(v)})` : `rgba(94,200,200,${Math.abs(v)})`;
      ctx.fill();
    };
    for (const [i, p] of place) dot(p, act(i), 3);
    for (let q = 0; q < nh; q++) dot(hid(q), act(ni + q), 4.5);
    for (const o of joints) dot(out(o), act(ni + nh + o), 4.5);
    ctx.fillStyle = 'rgba(170,200,190,0.8)';
    ctx.fillText('muscles', w / 2, bottom + 21);
  }
}

const frac = (v: number): number => v - Math.floor(v);
function ground(s: SceneData, x: number): number {
  const step = (2 * HALF_WIDTH) / (s.heights.length - 1);
  const f = Math.min(s.heights.length - 1.001, Math.max(0, (x + HALF_WIDTH) / step)), i = Math.floor(f);
  return s.heights[i]! + (s.heights[i + 1]! - s.heights[i]!) * (f - i);
}
