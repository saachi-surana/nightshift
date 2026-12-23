import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Job } from '../src/eval/heldout.ts';
import { DISQUALIFIED, scoreCreature } from '../src/eval/scoring.ts';
import { HELD_OUT_SEEDS, trainingSeeds, VALIDATION_SEEDS } from '../src/eval/seeds.ts';
import { breed, ELITES, initialState, speciate } from '../src/evolve/evolution.ts';
import { crossover, layout, mutate, randomGenome } from '../src/evolve/genome.ts';
import { film } from '../src/evolve/replay.ts';
import { Runner } from '../src/evolve/runner.ts';
import { Store } from '../src/evolve/store.ts';
import { segmentMass } from '../src/sim/creature.ts';
import { Rng } from '../src/sim/rng.ts';
import { initPhysics, runTrial, type TrialResult } from '../src/sim/trial.ts';
import { LIMITS, MAX_MASS, WEIGHTS } from '../src/sim/types.ts';

beforeAll(initPhysics);
const run = (jobs: Job[]): Promise<TrialResult[]> => Promise.resolve(jobs.map((j) => runTrial(j.genome, j)));
const options = { runSeed: 5, size: 8, seconds: 1e9, checkpointEvery: 2 };
const temp = (): string => mkdtempSync(join(tmpdir(), 'nightshift-'));

describe('evolution', () => {
  it('a killed and resumed run matches an uninterrupted one exactly', async () => {
    const a = temp(), b = temp();
    const straight = new Runner(new Store(a), run, { ...options, maxGenerations: 6 });
    await straight.loop();
    // "killed" at generation 3: one generation past the last checkpoint, which must be thrown away and redone
    const first = new Runner(new Store(b), run, { ...options, maxGenerations: 99 });
    for (let i = 0; i < 2; i++) await first.generation();
    new Store(b).save(first.state);
    await first.generation();
    const second = new Runner(new Store(b), run, { ...options, maxGenerations: 6 });
    expect(second.state.generation).toBe(2);
    await second.loop();
    const plain = (r: Runner): object => ({ ...r.state, elapsed: 0, stageElapsed: 0 });
    expect(plain(second)).toEqual(plain(straight));
    const gens = (d: string): number[] => readFileSync(join(d, 'metrics.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l).gen);
    expect(gens(a)).toEqual([0, 1, 2, 3, 4, 5]);
  });
  it('keeps the elites unchanged', () => {
    const s = initialState(3, 40);
    const before = structuredClone(s.population);
    const fitness = before.map((_, i) => (i * 7) % 40);
    const { order } = breed(s, fitness);
    expect(s.population).toHaveLength(40);
    for (let e = 0; e < ELITES; e++) expect(s.population[e]).toEqual(before[order[e]!]);
  });
  it('only shakes the population up when fitness really is flat', () => {
    const injections = (score: (gen: number) => number): number => {
      const s = initialState(3, 8);
      let n = 0;
      for (let g = 0; g < 200; g++) n += breed(s, s.population.map((_, i) => score(g) - i)).injected;
      return n;
    };
    expect(injections((g) => 5 + g)).toBe(0);
    expect(injections(() => 5)).toBe(2);
  });
  it('mutation respects every limit, however often it is applied', () => {
    const rng = new Rng(1);
    for (let k = 0; k < 10; k++) {
      const g = randomGenome(rng, 1, 0);
      for (let i = 0; i < 300; i++) {
        mutate(g, rng, 2.5);
        expect(g.segments.length).toBeGreaterThanOrEqual(3);
        expect(g.segments.length).toBeLessThanOrEqual(8);
        expect(g.segments.reduce((m, s) => m + segmentMass(s), 0)).toBeLessThanOrEqual(MAX_MASS + 1e-9);
        const seen = new Set<number>();
        for (const s of g.segments) {
          for (const key of ['hl', 'hh', 'attach', 'rest', 'lo', 'hi', 'motor'] as const) {
            expect(s[key]).toBeGreaterThanOrEqual(LIMITS[key][0]);
            expect(s[key]).toBeLessThanOrEqual(LIMITS[key][1]);
          }
          expect(s.slot === 0 || seen.has(s.parent)).toBe(true);
          expect(seen.has(s.slot)).toBe(false);
          seen.add(s.slot);
        }
      }
      expect(g.weights).toHaveLength(WEIGHTS);
      expect(Math.max(...g.weights.map(Math.abs))).toBeLessThanOrEqual(8);
    }
  });
  it('refuses to cross different body layouts', () => {
    const rng = new Rng(4);
    const a = randomGenome(rng, 1, 0);
    let b = randomGenome(rng, 2, 0);
    while (layout(a) === layout(b)) b = randomGenome(rng, 3, 0);
    expect(() => crossover(a, b, rng)).toThrow();
    expect(layout(crossover(a, a, rng))).toBe(layout(a));
  });
  it('puts every creature in a species', () => {
    const s = initialState(9, 30);
    const of = speciate(s);
    expect(of).toHaveLength(30);
    expect(new Set(of).size).toBe(s.species.length);
  });
  it('training seeds never touch held-out or validation seeds, and change every 10 generations', () => {
    expect(HELD_OUT_SEEDS).toHaveLength(20);
    const train = new Set<number>();
    for (let g = 0; g < 20000; g++) trainingSeeds(20261223, g).forEach((x) => train.add(x));
    for (const x of [...HELD_OUT_SEEDS, ...VALIDATION_SEEDS]) expect(train.has(x)).toBe(false);
    expect(trainingSeeds(1, 0)).toEqual(trainingSeeds(1, 9));
    expect(trainingSeeds(1, 9)).not.toEqual(trainingSeeds(1, 10));
  });
  it('one disqualified trial voids the score', () => {
    const ok = runTrial(randomGenome(new Rng(2), 1, 0), { stage: 'walk', seed: 1 });
    expect(scoreCreature('walk', [ok, ok, { ...ok, disqualified: 'joint' }])).toBe(DISQUALIFIED);
  });
  it('a filmed replay is the same trial that gets scored', () => {
    const g = randomGenome(new Rng(8), 1, 0);
    const r = film(g, 'hunt', { gen: 0, species: 1, fitness: 0, tags: ['x'] });
    const pose = new Int16Array(new Uint8Array(Buffer.from(r.pose, 'base64')).buffer);
    expect(pose).toHaveLength(r.frames * g.segments.length * 3);
    expect(r.frames).toBe(600);
  });
});
