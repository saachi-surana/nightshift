import { parseArgs } from 'node:util';
import { initPhysics } from '../sim/trial.ts';
import { Pool } from './pool.ts';
import { Runner } from './runner.ts';
import { Store } from './store.ts';

const { values } = parseArgs({
  options: {
    run: { type: 'string', default: 'main' },
    hours: { type: 'string', default: '6.5' },
    generations: { type: 'string', default: '1000000' },
    population: { type: 'string', default: '128' },
    seed: { type: 'string', default: '20261223' },
    workers: { type: 'string' },
  },
});
await initPhysics();
const store = new Store(`runs/${values.run}`);
const seconds = Number(values.hours) * 3600;
if (store.readJson('champions/final.json') && (store.load()?.elapsed ?? 0) >= seconds) {
  console.log(`runs/${values.run} is already complete. Use --run <name> for a new run, or a larger --hours to extend it.`);
  process.exit(0);
}
const pool = new Pool(values.workers ? Number(values.workers) : undefined);
const runner = new Runner(store, pool.run, {
  runSeed: Number(values.seed), size: Number(values.population), seconds,
  maxGenerations: Number(values.generations), checkpointEvery: 10,
});
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => runner.stop());
const complete = await runner.loop();
if (complete) await runner.finish();
await pool.close();
console.log(complete ? 'run complete' : 'stopped; run the same command to resume');
if (!complete) process.exitCode = 3;
