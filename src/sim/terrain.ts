import { Rng } from './rng.ts';

export const HALF_WIDTH = 80;
export const STEP = 2;

export interface Terrain {
  heights: number[];
}

/** Gentle rolling ground: three seeded sines, flattened near the start so every spawn is fair. */
export function makeTerrain(rng: Rng): Terrain {
  const waves = [
    { a: rng.range(0.25, 0.6), k: rng.range(0.1, 0.2), p: rng.range(0, 6.283) },
    { a: rng.range(0.08, 0.2), k: rng.range(0.3, 0.5), p: rng.range(0, 6.283) },
    { a: rng.range(0.02, 0.06), k: rng.range(0.8, 1.4), p: rng.range(0, 6.283) },
  ];
  const heights: number[] = [];
  for (let i = 0; i <= (2 * HALF_WIDTH) / STEP; i++) {
    const x = -HALF_WIDTH + i * STEP;
    const ramp = Math.min(1, Math.max(0, (Math.abs(x) - 2) / 6));
    let h = 0;
    for (const w of waves) h += w.a * Math.sin(w.k * x + w.p);
    heights.push(Math.fround(h * ramp));
  }
  return { heights };
}

export function groundAt(t: Terrain, x: number): number {
  const f = Math.min(t.heights.length - 1.0001, Math.max(0, (x + HALF_WIDTH) / STEP));
  const i = Math.floor(f);
  const a = t.heights[i]!;
  return a + (t.heights[i + 1]! - a) * (f - i);
}
