import type { PredatorGenome } from './types.ts';

export interface Boulder { x: number; y: number; r: number }
export const VIEW_RANGE = 14;
export const REACH = 0.8;
export const EYE = 0.6;
const FORGET = 2;
const ACCEL = 8;

/** True when the straight line a→b passes through (or starts/ends in) a boulder. */
export function blocked(ax: number, ay: number, bx: number, by: number, boulders: readonly Boulder[]): boolean {
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy || 1e-9;
  for (const b of boulders) {
    const t = Math.min(1, Math.max(0, ((b.x - ax) * dx + (b.y - ay) * dy) / len2));
    const ex = ax + t * dx - b.x, ey = ay + t * dy - b.y;
    if (ex * ex + ey * ey < b.r * b.r) return true;
  }
  return false;
}

export type PredatorMode = 'patrol' | 'chase' | 'search';

/** A ground-gliding chaser: chase what it sees, search where it last saw it, then patrol there. */
export class Predator {
  vx = 0;
  mode: PredatorMode = 'patrol';
  private home: number;
  private dir: number;
  private lastSeen = 0;
  private lastDir = 0;
  private lost = Infinity;
  private pause = 0;
  x: number;
  readonly maxSpeed: number;
  readonly genes: PredatorGenome;
  constructor(x: number, dir: number, maxSpeed: number, genes: PredatorGenome) {
    this.x = x;
    this.home = x;
    this.dir = dir;
    this.maxSpeed = maxSpeed;
    this.genes = genes;
  }
  /** `seen` is the position and velocity of visible prey, or null. */
  step(dt: number, seen: { x: number; vx: number } | null): void {
    const g = this.genes;
    let want: number;
    if (seen) {
      this.mode = 'chase';
      this.lost = 0;
      this.pause = 0;
      this.lastSeen = seen.x;
      this.lastDir = Math.sign(seen.vx) || 1;
      want = seen.x + seen.vx * g.lead - this.x;
      want = Math.max(-1, Math.min(1, want * 2)) * this.maxSpeed;
    } else {
      this.lost += dt;
      if (this.lost < FORGET) {
        this.mode = 'search';
        const d = this.lastSeen + this.lastDir * g.overshoot - this.x;
        want = Math.max(-1, Math.min(1, d * 2)) * this.maxSpeed;
      } else {
        if (this.mode !== 'patrol') {
          this.mode = 'patrol';
          this.home = this.x;
        }
        if ((this.x - this.home) * this.dir > g.patrolLeg) {
          this.dir = -this.dir;
          this.pause = g.lurk;
        }
        this.pause -= dt;
        want = this.pause > 0 ? 0 : this.dir * g.patrolSpeed * this.maxSpeed;
      }
    }
    const dv = Math.max(-ACCEL * dt, Math.min(ACCEL * dt, want - this.vx));
    this.vx = Math.max(-this.maxSpeed, Math.min(this.maxSpeed, this.vx + dv));
    this.x += this.vx * dt;
  }
}
