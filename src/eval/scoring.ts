import type { TrialResult } from '../sim/trial.ts';
import type { Stage } from '../sim/types.ts';

export const ENERGY_COST = 0.001; // metres per J/kg
export const APPROACH_REWARD = 0.5;
export const DISQUALIFIED = -10;

/** One trial's score. Hiding itself is never rewarded: only staying alive and eating are. */
export function scoreTrial(stage: Stage, r: TrialResult): number {
  if (r.disqualified) return DISQUALIFIED;
  if (stage === 'walk') return r.distance - ENERGY_COST * r.energy;
  if (stage === 'hunt') return r.food + APPROACH_REWARD * r.approach;
  return r.survival + r.food;
}

/** Average over terrains; one disqualification voids the creature. */
export function scoreCreature(stage: Stage, results: readonly TrialResult[]): number {
  if (results.some((r) => r.disqualified)) return DISQUALIFIED;
  return mean(results.map((r) => scoreTrial(stage, r)));
}

export const mean = (v: readonly number[]): number => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0);
export function median(v: readonly number[]): number {
  if (!v.length) return 0;
  const s = [...v].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}
