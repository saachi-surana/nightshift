import type { TrialResult } from '../sim/trial.ts';
import type { Genome, PredatorGenome, Stage } from '../sim/types.ts';
import { mean, median, scoreCreature } from './scoring.ts';
import { HELD_OUT_SEEDS } from './seeds.ts';

export interface Job {
  genome: Genome;
  stage: Stage;
  seed: number;
  predatorSpeed?: number;
  predator?: PredatorGenome;
}
export type RunJobs = (jobs: Job[]) => Promise<TrialResult[]>;

export interface Report {
  medianDistance: number;
  meanFood: number;
  meanSurvival: number;
  caught: number;
  meanHiddenShare: number;
  fitness: number;
  disqualified: number;
  trials: number;
}

export function summarize(stage: Stage, results: readonly TrialResult[]): Report {
  // a disqualified trial counts as nothing achieved
  const ok = results.map((r) => (r.disqualified ? { ...r, distance: 0, food: 0, survival: 0 } : r));
  return {
    medianDistance: median(ok.map((r) => r.distance)),
    meanFood: mean(ok.map((r) => r.food)),
    meanSurvival: mean(ok.map((r) => r.survival)),
    caught: ok.filter((r) => r.caught).length,
    meanHiddenShare: mean(ok.map((r) => r.hiddenShare)),
    fitness: scoreCreature(stage, results),
    disqualified: results.filter((r) => r.disqualified).length,
    trials: results.length,
  };
}

export async function heldOut(run: RunJobs, genome: Genome, stage: Stage, extra: Pick<Job, 'predatorSpeed' | 'predator'> = {}): Promise<Report> {
  return summarize(stage, await run(HELD_OUT_SEEDS.map((seed) => ({ genome, stage, seed, ...extra }))));
}

/** Pass rules from the spec, always (champion, baseline) on the same held-out worlds. */
export function passes(stage: Stage, champion: Report, baseline: Report): boolean {
  if (stage === 'walk') return champion.medianDistance >= 5 * Math.max(baseline.medianDistance, 0.5);
  if (stage === 'hunt') return champion.meanFood >= 3 * Math.max(baseline.meanFood, 0.2);
  return champion.meanSurvival >= 2 * baseline.meanSurvival;
}
