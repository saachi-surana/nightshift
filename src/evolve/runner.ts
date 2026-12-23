import { heldOut, type Job, passes, type Report, type RunJobs, summarize } from '../eval/heldout.ts';
import { mean, scoreCreature } from '../eval/scoring.ts';
import { TERRAINS_PER_SCORE, trainingSeeds, VALIDATION_SEEDS } from '../eval/seeds.ts';
import { Rng } from '../sim/rng.ts';
import { type Genome, type PredatorGenome, SCRIPTED_PREDATOR, STAGES, type Stage } from '../sim/types.ts';
import { breed, breedPredators, ELITES, freshBest, improves, initialState, mutatePredator, seedsFor, type State } from './evolution.ts';
import { film, filmScene } from './replay.ts';
import type { Store } from './store.ts';

export const BUDGET: Record<Stage, number> = { walk: 0.3, hunt: 0.3, hide: 0.4 };
const CHECK_EVERY = 10;
/** a single lucky check must not end a stage: the rule has to hold for 100 generations */
const STREAK = 10;
const PREDATORS = 24;
const TURN = 25;
/** predators stay this much faster than the prey's own cruising speed */
const EDGE = 1.25;
const PREDATOR_TOP_SPEED = 7;

export interface Champion {
  genome: Genome;
  gen: number;
  species: number;
  stage: Stage;
  /** why the stage ended */
  reason: string;
  heldOut: Report;
  baseline: Report;
  baselineName: string;
  passed: boolean;
  predatorSpeed: number;
  predator?: PredatorGenome;
}

export interface Options {
  runSeed: number;
  size: number;
  /** total evolution time; stage budgets are shares of it */
  seconds: number;
  maxGenerations: number;
  checkpointEvery: number;
}

const isMilestone = (g: number): boolean => [0, 1, 2, 5, 10, 25].includes(g) || g % 50 === 0;

export class Runner {
  state: State;
  private stopping = false;
  private readonly store: Store;
  private readonly run: RunJobs;
  private readonly opt: Options;
  private lastSpecies = new Map<number, number>();
  constructor(store: Store, run: RunJobs, opt: Options) {
    this.store = store;
    this.run = run;
    this.opt = opt;
    const saved = store.load();
    this.state = saved ?? initialState(opt.runSeed, opt.size);
    if (saved) store.event(saved.generation, 'resume', { stage: saved.stage });
    else {
      store.event(0, 'start', { ...opt });
      for (const g of this.state.population) this.logBirth(g, 0);
      store.writeJson('scenes.json', Object.fromEntries(STAGES.map((s) => [s, filmScene(s)])));
      store.save(this.state);
    }
  }
  stop(): void {
    this.stopping = true;
  }

  private logBirth(g: Genome, gen: number): void {
    this.store.append('lineage', { gen, id: g.id, p: g.parents, b: g.segments.map((s) => [s.slot, s.parent, s.hl, s.hh, s.attach, s.rest].map((v) => Math.round(v * 100) / 100)) });
  }
  private threat(i: number): Pick<Job, 'predatorSpeed' | 'predator'> {
    const s = this.state;
    if (s.stage !== 'hide') return {};
    // during co-evolution one trial keeps the scripted chaser, the others use the best evolved ones
    const evolved = s.coevolution && i > 0 ? s.coevolution.best[i - 1] : undefined;
    return { predatorSpeed: s.predatorSpeed, predator: evolved ?? SCRIPTED_PREDATOR };
  }
  private async score(genomes: Genome[], seeds: readonly number[]): Promise<{ fitness: number[]; jobs: number }> {
    const { stage } = this.state;
    const jobs = genomes.flatMap((genome) => seeds.map((seed, i) => ({ genome, stage, seed, ...this.threat(i % TERRAINS_PER_SCORE) })));
    const res = await this.run(jobs);
    const n = seeds.length;
    return { fitness: genomes.map((_, i) => scoreCreature(stage, res.slice(i * n, i * n + n))), jobs: jobs.length };
  }

  /** Runs until time, the generation limit, or stop(). Returns true when the run is complete. */
  async loop(): Promise<boolean> {
    const s = this.state;
    while (!this.stopping && s.elapsed < this.opt.seconds && s.generation < this.opt.maxGenerations) {
      const t0 = performance.now();
      if (s.coevolution?.phase === 'predator') await this.predatorGeneration();
      else await this.generation();
      const dt = (performance.now() - t0) / 1000;
      s.elapsed += dt;
      s.stageElapsed += dt;
      if (s.stageElapsed > this.opt.seconds * BUDGET[s.stage] && s.stage !== 'hide') await this.advance('time budget ran out', false);
      if (s.generation % this.opt.checkpointEvery === 0) this.store.save(s);
    }
    this.store.save(s);
    if (this.stopping) {
      this.store.event(s.generation, 'stopped');
      return false;
    }
    return true;
  }

  async generation(): Promise<void> {
    const s = this.state, { stage, generation: gen } = s;
    const t0 = performance.now();
    const population = s.population;
    const { fitness } = await this.score(population, seedsFor(s));
    const previous = s.best.previous;
    const sum = breed(s, fitness);
    for (const g of s.population) if (g.born === gen + 1) this.logBirth(g, gen + 1);
    const top = population[sum.order[0]!]!;
    const species = sum.speciesOf[sum.order[0]!]!;
    this.lastSpecies = new Map(population.map((g, i) => [g.id, sum.speciesOf[i]!]));
    const record = improves(sum.best, s.best.stageRecord, 0.05);
    if (record) s.best.stageRecord = sum.best;
    const tags = [...(isMilestone(gen) ? ['milestone'] : []), ...(record ? ['record'] : []), ...(gen === s.stageStart ? ['stage-start'] : [])];
    if (gen === 0) await this.saveGenerationZero(top, species);
    const jump = Number.isFinite(previous) && sum.best > 3 * Math.max(previous, 1) && gen > s.stageStart;
    if (jump) {
      this.store.event(gen, 'jump', { stage, from: previous, to: sum.best, id: top.id });
      tags.unshift('jump');
      this.store.writeJson(`champions/jump-${gen}.json`, top);
    }
    if (tags.length) {
      this.store.replay(film(top, stage, { gen, species, fitness: sum.best, tags }, this.threat(0)), !tags.every((t) => t === 'record'));
    }
    const counts: Record<string, number> = {};
    for (const id of sum.speciesOf) counts[id] = (counts[id] ?? 0) + 1;
    const ms = Math.round(performance.now() - t0);
    this.store.append('metrics', {
      gen, stage, best: sum.best, mean: sum.mean, id: top.id, species, segments: top.segments.length,
      speciesCounts: counts, dq: fitness.filter((f) => f === -10).length, ms, boosted: sum.boosted, injected: sum.injected, coevolving: !!s.coevolution,
    });
    if (gen % 10 === 0) console.log(`gen ${gen} ${stage} best ${sum.best.toFixed(2)} mean ${sum.mean.toFixed(2)} species ${Object.keys(counts).length} segs ${top.segments.length} ${ms}ms`);
    if (sum.injected) this.store.event(gen, 'fresh-genomes', { count: sum.injected });

    if (s.coevolution && --s.coevolution.left <= 0) {
      s.coevolution.phase = 'predator';
      s.coevolution.left = TURN;
    }
    if (!s.coevolution && gen % CHECK_EVERY === CHECK_EVERY - 1) {
      const report = await heldOut(this.run, top, stage, this.scripted());
      s.passStreak = passes(stage, report, await this.baseline()) ? s.passStreak + 1 : 0;
      if (s.passStreak === 1) this.store.event(gen, 'rule-first-met', { stage, heldOut: report });
      if (s.passStreak >= STREAK) await this.advance('pass rule met', true);
    }
  }

  private scripted(): Pick<Job, 'predatorSpeed' | 'predator'> {
    return this.state.stage === 'hide' ? { predatorSpeed: this.state.predatorSpeed, predator: SCRIPTED_PREDATOR } : {};
  }
  private baselineName(): string {
    return { walk: 'gen0', hunt: 'walk', hide: 'hunt' }[this.state.stage];
  }
  private baselineCache: { stage: Stage; report: Report } | null = null;
  private async baseline(): Promise<Report> {
    const { stage } = this.state;
    if (this.baselineCache?.stage !== stage) {
      const c = this.store.readJson<Champion>(`champions/${this.baselineName()}.json`)!;
      this.baselineCache = { stage, report: await heldOut(this.run, c.genome, stage, this.scripted()) };
    }
    return this.baselineCache.report;
  }

  private async saveGenerationZero(genome: Genome, species: number): Promise<void> {
    const report = await heldOut(this.run, genome, 'walk');
    this.store.writeJson('champions/gen0.json', {
      genome, gen: 0, species, stage: 'walk', reason: 'best of generation 0', heldOut: report, baseline: report,
      baselineName: 'gen0', passed: false, predatorSpeed: 0,
    } satisfies Champion);
  }

  /** Choose the stage champion among the elites on validation worlds, which are neither training nor held-out. */
  async pickChampion(name: string, reason: string): Promise<Champion> {
    const s = this.state;
    const pool = s.population.slice(0, ELITES * 2);
    const { fitness } = await this.score(pool, VALIDATION_SEEDS);
    const at = fitness.indexOf(Math.max(...fitness));
    const genome = pool[at]!;
    const report = await heldOut(this.run, genome, s.stage, this.scripted());
    const baseline = await this.baseline();
    const champion: Champion = {
      genome, gen: s.generation - 1, species: this.lastSpecies.get(genome.id) ?? this.lastSpecies.get(genome.parents[0] ?? 0) ?? 0,
      stage: s.stage, reason, heldOut: report, baseline, baselineName: this.baselineName(),
      passed: passes(s.stage, report, baseline), predatorSpeed: s.predatorSpeed,
    };
    this.store.writeJson(`champions/${name}.json`, champion);
    this.store.replay(film(genome, s.stage, { gen: s.generation - 1, species: champion.species, fitness: fitness[at]!, tags: ['champion', name] }, this.scripted()), true);
    return champion;
  }

  private async advance(reason: string, viaCheck: boolean): Promise<void> {
    const s = this.state;
    const from = s.stage;
    const c = await this.pickChampion(from, reason);
    this.store.event(s.generation - 1, 'stage-end', { stage: from, reason, champion: c.genome.id, heldOut: c.heldOut, baseline: c.baseline, championPasses: c.passed, viaCheck });
    if (from === 'hide') {
      const rng = new Rng(s.rng);
      const population = [SCRIPTED_PREDATOR, ...Array.from({ length: PREDATORS - 1 }, () => mutatePredator(SCRIPTED_PREDATOR, rng))];
      s.rng = rng.state;
      s.coevolution = { phase: 'predator', left: TURN, generation: 0, population, best: [SCRIPTED_PREDATOR, SCRIPTED_PREDATOR] };
      return;
    }
    if (from === 'hunt') {
      // a little above the hunt champion's own cruising speed, so running alone is not enough
      const runs = await this.run(VALIDATION_SEEDS.map((seed) => ({ genome: c.genome, stage: 'hunt' as const, seed })));
      s.predatorSpeed = Math.max(1.2, EDGE * mean(runs.map((r) => r.cruise)));
      this.store.event(s.generation, 'predator-speed', { speed: s.predatorSpeed });
    }
    s.stage = STAGES[STAGES.indexOf(from) + 1]!;
    s.stageStart = s.generation;
    s.stageElapsed = 0;
    s.passStreak = 0;
    s.best = freshBest(s.generation);
    s.boostUntil = s.injectAt = -1;
    // the generation-0 creature in this world, for the viewer's ghost
    const zero = this.store.readJson<Champion>('champions/gen0.json')!;
    this.store.replay({ ...film(zero.genome, s.stage, { gen: 0, species: zero.species, fitness: 0, tags: ['ghost'] }, this.scripted()) }, true);
  }

  private async predatorGeneration(): Promise<void> {
    const s = this.state, c = s.coevolution!;
    const seeds = trainingSeeds(s.runSeed ^ 0x5bd1e995, c.generation);
    const prey = s.population.slice(0, 2);
    const jobs = c.population.flatMap((predator) => prey.flatMap((genome) => seeds.map((seed): Job => ({ genome, stage: 'hide', seed, predatorSpeed: s.predatorSpeed, predator }))));
    const res = await this.run(jobs);
    const n = prey.length * seeds.length;
    breedPredators(s, c.population.map((_, i) => -summarize('hide', res.slice(i * n, i * n + n)).meanSurvival));
    if (--c.left <= 0) {
      c.phase = 'prey';
      c.left = TURN;
      await this.keepPace();
      this.store.event(s.generation, 'predators-evolved', { predatorGenerations: c.generation, best: c.best[0] });
    }
  }

  /** If the prey have learned to outrun the predators, the predators get faster: running alone must not be enough. */
  private async keepPace(): Promise<void> {
    const s = this.state;
    const jobs = s.population.slice(0, ELITES).flatMap((genome) => trainingSeeds(s.runSeed, s.generation).map((seed, i): Job => ({ genome, stage: 'hide', seed, ...this.threat(i) })));
    const cruise = mean((await this.run(jobs)).map((r) => r.cruise));
    const speed = Math.min(PREDATOR_TOP_SPEED, EDGE * cruise);
    if (speed <= s.predatorSpeed * 1.02) return;
    this.store.event(s.generation, 'predator-speed', { from: s.predatorSpeed, speed, preyCruise: cruise });
    s.predatorSpeed = speed;
    s.best = freshBest(s.generation); // scores before and after are not comparable
    this.baselineCache = null;
  }

  async finish(): Promise<Champion> {
    const s = this.state;
    const c = await this.pickChampion('final', s.elapsed >= this.opt.seconds ? 'time budget ran out' : 'generation limit');
    this.store.event(s.generation - 1, 'finished', { generations: s.generation, seconds: Math.round(s.elapsed), heldOut: c.heldOut, baseline: c.baseline, passed: c.passed });
    if (s.stage === 'hide' && !this.store.readJson('champions/hide.json')) this.store.writeJson('champions/hide.json', c);
    this.store.flush();
    return c;
  }
}
