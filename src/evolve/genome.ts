import { inputWeight, outputWeight } from '../sim/brain.ts';
import { segmentMass } from '../sim/creature.ts';
import type { Rng } from '../sim/rng.ts';
import {
  type Genome, HIDDEN, INPUTS, LIMITS, MAX_JOINTS, MAX_MASS, MAX_SEGMENTS, MIN_SEGMENTS, type Segment, WEIGHTS,
} from '../sim/types.ts';

type Range = readonly [number, number];
export const clamp = (v: number, [lo, hi]: Range): number => Math.min(hi, Math.max(lo, v));
const GENES = ['hl', 'hh', 'attach', 'rest', 'lo', 'hi', 'motor'] as const;
const BRAIN_SCALE = 0.7;

function randomSegment(rng: Rng, slot: number, parent: number): Segment {
  const s = { slot, parent } as Segment;
  for (const k of GENES) s[k] = rng.range(LIMITS[k][0], LIMITS[k][1]);
  return s;
}

export function randomGenome(rng: Rng, id: number, born: number): Genome {
  const n = MIN_SEGMENTS + rng.int(MAX_SEGMENTS - MIN_SEGMENTS + 1);
  const segments = [randomSegment(rng, 0, -1)];
  for (let i = 1; i < n; i++) segments.push(randomSegment(rng, i, rng.int(i)));
  capMass(segments);
  const weights = Array.from({ length: WEIGHTS }, () => rng.gauss() * BRAIN_SCALE);
  return { id, parents: [], born, segments, weights, clock: rng.range(0.5, 2), sigma: 0.2 };
}

/** Shrink the whole body evenly until it is under the mass cap. */
export function capMass(segments: Segment[]): void {
  for (let i = 0; i < 20; i++) {
    const mass = segments.reduce((m, s) => m + segmentMass(s), 0);
    if (mass <= MAX_MASS) return;
    const k = Math.sqrt(MAX_MASS / mass) * 0.999;
    for (const s of segments) {
      s.hl = clamp(s.hl * k, LIMITS.hl);
      s.hh = clamp(s.hh * k, LIMITS.hh);
    }
  }
}

/** Two bodies share a layout when the same slots hang off the same parents. */
export const layout = (g: Genome): string => g.segments.map((s) => `${s.slot}<${s.parent}`).sort().join(' ');
export const cloneGenome = (g: Genome): Genome => ({
  ...g, parents: [...g.parents], segments: g.segments.map((s) => ({ ...s })), weights: g.weights.slice(),
});

/** Changes g in place. Returns true when the body changed. */
export function mutate(g: Genome, rng: Rng, boost = 1): boolean {
  g.sigma = clamp(g.sigma * Math.exp(0.2 * rng.gauss()), [0.02, 0.5]);
  const sigma = Math.min(1, g.sigma * boost);
  const rate = rng.chance(0.15) ? 0.4 : 0.08;
  for (let i = 0; i < g.weights.length; i++) {
    if (rng.chance(rate)) g.weights[i] = clamp(g.weights[i]! + rng.gauss() * sigma, LIMITS.weight);
  }
  if (rng.chance(0.15)) g.clock = clamp(g.clock * Math.exp(0.15 * rng.gauss()), LIMITS.clock);
  let changed = false;
  if (rng.chance(0.2 * boost)) {
    const s = g.segments[rng.int(g.segments.length)]!;
    for (const k of GENES) {
      if (rng.chance(0.4)) s[k] = clamp(s[k] + rng.gauss() * 0.1 * (LIMITS[k][1] - LIMITS[k][0]), LIMITS[k]);
    }
    changed = true;
  }
  if (rng.chance(0.025 * boost) && g.segments.length < MAX_SEGMENTS) {
    addSegment(g, rng);
    changed = true;
  } else if (rng.chance(0.025 * boost) && g.segments.length > MIN_SEGMENTS) {
    removeSegment(g, rng);
    changed = true;
  }
  if (changed) capMass(g.segments);
  return changed;
}

function addSegment(g: Genome, rng: Rng): void {
  let slot = 1;
  while (g.segments.some((s) => s.slot === slot)) slot++;
  g.segments.push(randomSegment(rng, slot, g.segments[rng.int(g.segments.length)]!.slot));
  // a new limb starts nearly unwired, so it disturbs the existing gait as little as possible
  for (let h = 0; h < HIDDEN; h++) {
    for (const i of [slot - 1, MAX_JOINTS + slot - 1, MAX_JOINTS * 2 + slot]) g.weights[inputWeight(h, i)] = rng.gauss() * 0.1;
    g.weights[outputWeight(slot - 1, h)] = rng.gauss() * 0.3;
  }
  g.weights[outputWeight(slot - 1, HIDDEN)] = 0;
}

function removeSegment(g: Genome, rng: Rng): void {
  const leaves = g.segments.filter((s) => s.slot !== 0 && !g.segments.some((c) => c.parent === s.slot));
  const gone = leaves[rng.int(leaves.length)]!;
  g.segments = g.segments.filter((s) => s !== gone);
}

/** Only for parents with the same layout. Whole neurons and whole segments are inherited together. */
export function crossover(a: Genome, b: Genome, rng: Rng): Genome {
  if (layout(a) !== layout(b)) throw new Error('crossover needs matching bodies');
  const child = cloneGenome(a);
  const size = INPUTS + 1;
  for (let h = 0; h < HIDDEN; h++) {
    if (rng.chance(0.3)) for (let i = 0; i < size; i++) child.weights[h * size + i] = b.weights[h * size + i]!;
  }
  for (let o = 0; o < MAX_JOINTS; o++) {
    if (rng.chance(0.3)) for (let h = 0; h <= HIDDEN; h++) child.weights[outputWeight(o, h)] = b.weights[outputWeight(o, h)]!;
  }
  child.segments = child.segments.map((s) => (rng.chance(0.3) ? { ...b.segments.find((t) => t.slot === s.slot)! } : s));
  if (rng.chance(0.3)) child.clock = b.clock;
  capMass(child.segments);
  return child;
}

export function bodyDistance(a: readonly Segment[], b: readonly Segment[]): number {
  let shared = 0, topo = 0, shape = 0;
  for (const s of a) {
    const t = b.find((u) => u.slot === s.slot);
    if (!t) continue;
    shared++;
    if (t.parent !== s.parent) topo++;
    shape += Math.abs(s.hl - t.hl) / 0.37 + (s.slot ? Math.abs(s.rest - t.rest) / 2.4 + Math.abs(s.attach - t.attach) / 2 : 0);
  }
  return (a.length + b.length - 2 * shared) * 0.5 + topo * 0.5 + shape / shared;
}
