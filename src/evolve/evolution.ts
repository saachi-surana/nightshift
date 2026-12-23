import { trainingSeeds } from '../eval/seeds.ts';
import { Rng } from '../sim/rng.ts';
import type { Genome, PredatorGenome, Segment, Stage } from '../sim/types.ts';
import { bodyDistance, clamp, cloneGenome, crossover, layout, mutate, randomGenome } from './genome.ts';

export const ELITES = 4;
const TOURNAMENT = 4;
const FLAT_LIMIT = 150;
const BOOST_LENGTH = 20;

export interface Species {
  id: number;
  rep: Segment[];
}

export interface State {
  runSeed: number;
  generation: number;
  stage: Stage;
  stageStart: number;
  /** active seconds spent, so budgets survive a restart */
  elapsed: number;
  stageElapsed: number;
  rng: number;
  nextId: number;
  nextSpecies: number;
  population: Genome[];
  species: Species[];
  threshold: number;
  best: { stageRecord: number; previous: number; blockSum: number; blockBest: number; improvedAt: number };
  /** held-out checks passed in a row */
  passStreak: number;
  boostUntil: number;
  injectAt: number;
  predatorSpeed: number;
  coevolution: null | {
    phase: 'prey' | 'predator';
    left: number;
    generation: number;
    population: PredatorGenome[];
    best: PredatorGenome[];
  };
}

export const freshBest = (gen: number): State['best'] => ({
  stageRecord: -Infinity, previous: -Infinity, blockSum: 0, blockBest: -Infinity, improvedAt: gen,
});

export function initialState(runSeed: number, size: number): State {
  const rng = new Rng(runSeed);
  const population = Array.from({ length: size }, (_, i) => randomGenome(rng, i + 1, 0));
  return {
    runSeed, generation: 0, stage: 'walk', stageStart: 0, elapsed: 0, stageElapsed: 0, rng: rng.state,
    nextId: size + 1, nextSpecies: 1, population, species: [], threshold: 1.2, best: freshBest(0),
    passStreak: 0, boostUntil: -1, injectAt: -1, predatorSpeed: 0, coevolution: null,
  };
}

/** Is v a real improvement on the old best? The first value always is (-Infinity needs its own case: -Inf + Inf is NaN). */
export const improves = (v: number, old: number, margin: number): boolean =>
  !Number.isFinite(old) || v > old + Math.max(0.02 * Math.abs(old), margin);

export const seedsFor = (s: State): number[] => trainingSeeds(s.runSeed, s.generation);

/** Assign every genome to the first species whose representative it resembles. */
export function speciate(s: State): number[] {
  const members = new Map<number, number[]>();
  const of = s.population.map((g, i) => {
    let sp = s.species.find((x) => bodyDistance(g.segments, x.rep) < s.threshold);
    if (!sp) {
      sp = { id: s.nextSpecies++, rep: g.segments.map((q) => ({ ...q })) };
      s.species.push(sp);
    }
    members.set(sp.id, [...(members.get(sp.id) ?? []), i]);
    return sp.id;
  });
  s.species = s.species.filter((x) => members.has(x.id));
  if (s.species.length > 10) s.threshold = Math.min(4, s.threshold * 1.05);
  else if (s.species.length < 5) s.threshold = Math.max(0.3, s.threshold * 0.97);
  return of;
}

/** Children per species, in proportion to average (shared) fitness; no species may take over completely. */
export function quotas(fitness: readonly number[], speciesOf: readonly number[], children: number): Map<number, number> {
  const sorted = [...fitness].sort((a, b) => a - b);
  const floor = sorted[Math.floor(sorted.length * 0.25)]!;
  const span = Math.max(1e-6, sorted.at(-1)! - floor);
  const ids = [...new Set(speciesOf)];
  const share = ids.map((id) => {
    const v = fitness.filter((_, i) => speciesOf[i] === id).map((f) => Math.max(0, (f - floor) / span));
    return v.reduce((a, b) => a + b, 0) / v.length + 0.01;
  });
  const total = share.reduce((a, b) => a + b, 0);
  const cap = ids.length > 1 ? Math.ceil(children * 0.5) : children;
  const out = new Map(ids.map((id, i) => [id, Math.min(cap, Math.floor((children * share[i]!) / total))]));
  const order = ids.map((id, i) => ({ id, s: share[i]! })).sort((a, b) => b.s - a.s);
  let left = children - [...out.values()].reduce((a, b) => a + b, 0);
  for (let i = 0; left > 0; i = (i + 1) % order.length) {
    const id = order[i]!.id;
    if (out.get(id)! >= cap && ids.length > 1 && [...out.values()].some((v) => v < cap)) continue;
    out.set(id, out.get(id)! + 1);
    left--;
  }
  return out;
}

export interface Summary {
  order: number[];
  speciesOf: number[];
  best: number;
  mean: number;
  boosted: boolean;
  injected: number;
}

/** One generation of selection and breeding. Mutates the state; every random draw comes from state.rng. */
export function breed(s: State, fitness: readonly number[]): Summary {
  const rng = new Rng(s.rng);
  const size = s.population.length;
  const speciesOf = speciate(s);
  const order = fitness.map((_, i) => i).sort((a, b) => fitness[b]! - fitness[a]! || a - b);
  const best = fitness[order[0]!]!;

  // progress is judged on 10-generation averages, because each block of 10 has its own terrain
  s.best.blockSum += best;
  if (s.generation % 10 === 9) {
    const avg = s.best.blockSum / 10;
    s.best.blockSum = 0;
    if (improves(avg, s.best.blockBest, 1e-3)) {
      s.best.blockBest = avg;
      s.best.improvedAt = s.generation;
    }
  }
  s.best.previous = best;
  let injected = 0;
  if (s.generation - s.best.improvedAt >= FLAT_LIMIT) {
    s.boostUntil = s.generation + BOOST_LENGTH;
    s.injectAt = s.boostUntil;
    s.best.improvedAt = s.generation + BOOST_LENGTH;
  }
  const boosted = s.generation < s.boostUntil;
  if (s.generation === s.injectAt) injected = Math.floor(size * 0.25);

  const next: Genome[] = order.slice(0, ELITES).map((i) => s.population[i]!);
  const share = quotas(fitness, speciesOf, size - ELITES - injected);
  for (const [id, count] of share) {
    const pool = order.filter((i) => speciesOf[i] === id);
    const pick = (): Genome => {
      let r = pool.length;
      for (let k = 0; k < TOURNAMENT; k++) r = Math.min(r, rng.int(pool.length));
      return s.population[pool[r]!]!;
    };
    for (let c = 0; c < count; c++) {
      const a = pick();
      let child: Genome, parents = [a.id];
      const b = rng.chance(0.3) ? pick() : a;
      if (b !== a && layout(a) === layout(b)) {
        child = crossover(a, b, rng);
        parents = [a.id, b.id];
      } else child = cloneGenome(a);
      mutate(child, rng, boosted ? 2.5 : 1);
      child.id = s.nextId++;
      child.parents = parents;
      child.born = s.generation + 1;
      next.push(child);
    }
  }
  for (let i = 0; i < injected; i++) next.push(randomGenome(rng, s.nextId++, s.generation + 1));
  for (const sp of s.species) {
    const top = order.find((i) => speciesOf[i] === sp.id)!;
    sp.rep = s.population[top]!.segments.map((q) => ({ ...q }));
  }
  const mean = fitness.reduce((a, b) => a + b, 0) / size;
  s.population = next;
  s.generation++;
  s.rng = rng.state;
  return { order, speciesOf, best, mean, boosted, injected };
}

export const PREDATOR_LIMITS: Record<keyof PredatorGenome, readonly [number, number]> = {
  patrolSpeed: [0.1, 1], patrolLeg: [1, 15], lead: [-0.5, 1.5], overshoot: [-3, 6], lurk: [0, 4],
};
const PREDATOR_KEYS = Object.keys(PREDATOR_LIMITS) as (keyof PredatorGenome)[];

export function mutatePredator(p: PredatorGenome, rng: Rng): PredatorGenome {
  const q = { ...p };
  for (const k of PREDATOR_KEYS) {
    const [lo, hi] = PREDATOR_LIMITS[k];
    if (rng.chance(0.5)) q[k] = clamp(q[k] + rng.gauss() * 0.15 * (hi - lo), [lo, hi]);
  }
  return q;
}

export function breedPredators(s: State, fitness: readonly number[]): void {
  const c = s.coevolution!;
  const rng = new Rng(s.rng);
  const order = fitness.map((_, i) => i).sort((a, b) => fitness[b]! - fitness[a]! || a - b);
  c.best = order.slice(0, 2).map((i) => c.population[i]!);
  c.population = [
    ...c.best,
    ...Array.from({ length: c.population.length - 2 }, () => {
      const r = Math.min(rng.int(order.length), rng.int(order.length), rng.int(order.length));
      return mutatePredator(c.population[order[r]!]!, rng);
    }),
  ];
  c.generation++;
  s.rng = rng.state;
}
