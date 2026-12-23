import { hashSeed } from '../sim/rng.ts';

/**
 * Seed families are disjoint by construction, so held-out worlds can never leak into selection:
 *   training    0x00000000 - 0x7fffffff
 *   validation  0x80000000 - 0xbfffffff   picks one stage champion out of the final elites
 *   held-out    0xf0000000 +              only measures; decides when a stage is passed, never who breeds
 */
export const HELD_OUT_SEEDS: readonly number[] = Array.from({ length: 20 }, (_, i) => (0xf0000000 + i * 7919) >>> 0);
export const VALIDATION_SEEDS: readonly number[] = Array.from({ length: 20 }, (_, i) => (0x80000000 + i * 104729) >>> 0);

export const TERRAINS_PER_SCORE = 3;
export const SEED_LIFETIME = 10;

export function trainingSeeds(runSeed: number, generation: number): number[] {
  const block = Math.floor(generation / SEED_LIFETIME);
  return Array.from({ length: TERRAINS_PER_SCORE }, (_, i) => hashSeed(runSeed, block * TERRAINS_PER_SCORE + i) >>> 1);
}
