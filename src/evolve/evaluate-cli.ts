import { parseArgs } from 'node:util';
import { heldOut, passes, type Report } from '../eval/heldout.ts';
import { SCRIPTED_PREDATOR, STAGES, type Stage } from '../sim/types.ts';
import { Pool } from './pool.ts';
import type { Champion } from './runner.ts';
import { Store } from './store.ts';

/** Measures every saved champion, and generation 0, on the same 20 held-out worlds of each stage. */
const { values } = parseArgs({ options: { run: { type: 'string', default: 'main' } } });
const store = new Store(`runs/${values.run}`);
const names = ['gen0', 'walk', 'hunt', 'hide', 'final'] as const;
const champions = new Map(names.flatMap((n) => {
  const c = store.readJson<Champion>(`champions/${n}.json`);
  return c ? [[n, c] as const] : [];
}));
if (!champions.has('gen0')) throw new Error(`no champions in runs/${values.run}; run "npm run evolve" first`);

const pool = new Pool();
const baselineOf: Record<Stage, (typeof names)[number]> = { walk: 'gen0', hunt: 'walk', hide: 'hunt' };
const unit: Record<Stage, (r: Report) => string> = {
  walk: (r) => `${r.medianDistance.toFixed(2)} m median distance`,
  hunt: (r) => `${r.meanFood.toFixed(2)} food eaten on average`,
  hide: (r) => `${r.meanSurvival.toFixed(2)} s survived, ${r.meanFood.toFixed(2)} food, caught ${r.caught}/${r.trials}`,
};
const out: Partial<Record<Stage, { reports: Record<string, Report>; champion: string; baseline: string; passed: boolean }>> = {};
const speed = (champions.get('hide') ?? champions.get('final'))?.predatorSpeed ?? 0;
for (const stage of STAGES) {
  const base = baselineOf[stage];
  if (!champions.has(base) || !(champions.has(stage) || champions.get('final')?.stage === stage)) {
    console.log(`\n${stage}: not reached in this run`);
    continue;
  }
  const extra = stage === 'hide' ? { predatorSpeed: speed, predator: SCRIPTED_PREDATOR } : {};
  const reports: Record<string, Report> = {};
  for (const [n, c] of champions) reports[n] = await heldOut(pool.run, c.genome, stage, extra);
  const champion = champions.has(stage) ? stage : 'final';
  const passed = passes(stage, reports[champion]!, reports[base]!);
  out[stage] = { reports, champion, baseline: base, passed };
  console.log(`\n${stage}, 20 held-out worlds. Rule against ${base}: ${passed ? 'PASSED' : 'NOT PASSED'}`);
  for (const [n, r] of Object.entries(reports)) {
    console.log(`  ${n.padEnd(6)} gen ${String(champions.get(n as 'gen0')!.gen).padStart(5)}  ${unit[stage](r)}${r.disqualified ? `, ${r.disqualified} disqualified` : ''}`);
  }
}

// Beyond the pass rule: the faster predators of the arms race, and whether sensing cover really matters.
const final = champions.get('final');
let race: object | undefined;
if (final?.stage === 'hide' && champions.has('hide')) {
  const at = (genome: Champion['genome'], predatorSpeed: number, muteCover: boolean): Promise<Report> =>
    heldOut((jobs) => pool.run(jobs.map((j) => ({ ...j, muteCover }))), genome, 'hide', { predatorSpeed, predator: SCRIPTED_PREDATOR });
  const rows: Record<string, Report> = {};
  console.log(`\narms race: the same worlds with predators at ${final.predatorSpeed.toFixed(2)} m/s instead of ${speed.toFixed(2)} m/s`);
  for (const n of ['hunt', 'hide', 'final'] as const) {
    const g = champions.get(n)!.genome;
    rows[n] = await at(g, final.predatorSpeed, false);
    rows[`${n}, cover sense off`] = await at(g, final.predatorSpeed, true);
  }
  for (const [n, r] of Object.entries(rows)) console.log(`  ${n.padEnd(24)} ${unit.hide(r)}, moved ${r.medianDistance.toFixed(1)} m, unseen ${(100 * r.meanHiddenShare).toFixed(0)}%`);
  race = { speed: final.predatorSpeed, ruleSpeed: speed, rows };
}
store.writeJson('evaluation.json', { ...out, ...(race ? { race } : {}) });
await pool.close();
