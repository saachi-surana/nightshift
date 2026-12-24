import { parseArgs } from 'node:util';
import { type Job } from '../eval/heldout.ts';
import type { TrialResult } from '../sim/trial.ts';
import { type Genome, SCRIPTED_PREDATOR } from '../sim/types.ts';
import type { State } from './evolution.ts';
import { Pool } from './pool.ts';
import type { Champion } from './runner.ts';
import { Store } from './store.ts';

/**
 * Picks the best saved champion of the arms race on one set of seeds, then measures only that winner,
 * the walk champion and the hunt champion on another set. Nothing is evolved.
 * The rule was committed in DECISIONS.md before the first run.
 */
const { values } = parseArgs({ options: { run: { type: 'string', default: 'main' } } });
const store = new Store(`runs/${values.run}`);
const N = 200;
const seeds = (base: number): number[] => Array.from({ length: N }, (_, i) => (base + i * 7919) >>> 0);
const PICK_SEEDS = seeds(0xa0000000), SCORE_SEEDS = seeds(0xb0000000);
const champion = (n: string): Champion => store.readJson<Champion>(`champions/${n}.json`)!;
const final = champion('final');
const predatorSpeed = final.predatorSpeed;

/** `gen` is the generation the creature was champion of. A checkpoint at N holds the best of N - 1 first. */
interface Candidate { name: string; gen: number; genome: Genome }
const candidates: Candidate[] = store.checkpoints().map((f) => Number(f.slice(4, -5))).filter((n) => n > 579 && n % 500 === 0)
  .map((n) => ({ name: `checkpoint ${n}`, gen: n - 1, genome: store.readJson<State>(`checkpoints/gen-${String(n).padStart(6, '0')}.json`)!.population[0]! }));
candidates.push({ name: 'gen 10050', gen: 10050, genome: store.readJson<Genome>('champions/recovered-10050.json')! });
candidates.push({ name: 'final', gen: final.gen, genome: final.genome });

const pool = new Pool();
const trials = (genome: Genome, on: number[], muteCover = false): (Job & { muteCover: boolean })[] =>
  on.map((seed) => ({ genome, stage: 'hide', seed, predatorSpeed, predator: SCRIPTED_PREDATOR, muteCover }));
/** as in src/eval, a disqualified trial counts as no survival */
const survival = (r: TrialResult): number => (r.disqualified ? 0 : r.survival);
const mean = (v: number[]): number => v.reduce((a, b) => a + b, 0) / v.length;
/** mean and 95% confidence interval, Student t with 199 degrees of freedom */
function interval(v: number[]): { mean: number; low: number; high: number } {
  const m = mean(v), half = 1.972 * Math.sqrt(v.reduce((s, x) => s + (x - m) ** 2, 0) / (v.length - 1) / v.length);
  return { mean: m, low: m - half, high: m + half };
}

const all = await pool.run(candidates.flatMap((c) => trials(c.genome, PICK_SEEDS)));
const selection = candidates.map((c, i) => ({ name: c.name, gen: c.gen, id: c.genome.id, ...interval(all.slice(i * N, i * N + N).map(survival)) }));
let best = 0;
selection.forEach((s, i) => { if (s.mean > selection[best]!.mean) best = i; }); // a tie keeps the earlier entry
const winner = candidates[best]!;

const rows = [
  { name: 'winner', genome: winner.genome, mute: false },
  { name: 'winner, cover sense off', genome: winner.genome, mute: true },
  { name: 'walk', genome: champion('walk').genome, mute: false },
  { name: 'hunt', genome: champion('hunt').genome, mute: false },
];
const res = await pool.run(rows.flatMap((r) => trials(r.genome, SCORE_SEEDS, r.mute)));
await pool.close();
const by = rows.map((_, i) => res.slice(i * N, i * N + N));
const scores = Object.fromEntries(rows.map((r, i) => [r.name, {
  ...interval(by[i]!.map(survival)), caught: by[i]!.filter((t) => t.caught).length,
  disqualified: by[i]!.filter((t) => t.disqualified).length, food: mean(by[i]!.map((t) => t.food)), trials: N,
}]));
/** same worlds, so the difference is taken world by world */
const gap = (i: number): ReturnType<typeof interval> => interval(by[0]!.map((t, k) => survival(t) - survival(by[i]![k]!)));
const differences = { 'winner - cover sense off': gap(1), 'winner - walk': gap(2), 'winner - hunt': gap(3) };

// Two clips for the viewer, chosen by rule: the caught run whose survival is closest to the median of the caught
// runs (a tie goes to the earlier seed), and the first world in seed order that the winner survives to the end.
const own = by[0]!;
const middle = (v: number[]): number => {
  const s = [...v].sort((a, b) => a - b), h = s.length >> 1;
  return s.length % 2 ? s[h]! : (s[h - 1]! + s[h]!) / 2;
};
const caught = own.flatMap((t, i) => (t.caught ? [i] : [])), survived = own.flatMap((t, i) => (!t.caught && !t.disqualified ? [i] : []));
if (!caught.length || !survived.length) throw new Error('the winner needs at least one caught and one survived run');
const medianCaught = middle(caught.map((i) => own[i]!.survival));
const off = (i: number): number => Math.abs(own[i]!.survival - medianCaught);
const typical = caught.reduce((a, b) => (off(b) < off(a) - 1e-9 ? b : a));
const clip = (kind: 'caught' | 'survived', i: number, count: number): object => ({ kind, seed: SCORE_SEEDS[i]!, world: i + 1, survival: own[i]!.survival, count, trials: N });
const clips = [clip('caught', typical, caught.length), clip('survived', survived[0]!, survived.length)];

store.writeJson('pick.json', { predatorSpeed, trials: N, winner: { name: winner.name, gen: winner.gen, id: winner.genome.id }, selection, scores, differences, medianCaught });
store.writeJson('champions/featured.json', { gen: winner.gen, genome: winner.genome, predatorSpeed, clips });
const show = (r: { mean: number; low: number; high: number }): string => `${r.mean.toFixed(2)} s  [${r.low.toFixed(2)}, ${r.high.toFixed(2)}]`;
console.log(`selection, ${N} worlds, predators at ${predatorSpeed.toFixed(2)} m/s`);
for (const s of [...selection].sort((a, b) => b.mean - a.mean)) console.log(`  ${s.name.padEnd(18)} id ${String(s.id).padEnd(8)} ${show(s)}`);
console.log(`\nwinner: ${winner.name}. Scores on ${N} other worlds, mean survival and 95% interval`);
for (const [n, r] of Object.entries(scores)) console.log(`  ${n.padEnd(24)} ${show(r)}, caught ${r.caught}/${N}, food ${r.food.toFixed(2)}, disqualified ${r.disqualified}`);
for (const [n, r] of Object.entries(differences)) console.log(`  ${n.padEnd(24)} ${show(r)}`);
console.log(`  median survival of the winner's ${caught.length} caught runs: ${medianCaught.toFixed(3)} s`);
for (const c of clips) console.log(`  clip ${JSON.stringify(c)}`);
