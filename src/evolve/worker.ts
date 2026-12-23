import { parentPort } from 'node:worker_threads';
import type { Job } from '../eval/heldout.ts';
import { initPhysics, runTrial } from '../sim/trial.ts';

await initPhysics();
parentPort!.on('message', (m: { id: number; jobs: Job[] }) => {
  parentPort!.postMessage({ id: m.id, results: m.jobs.map((j) => runTrial(j.genome, j)) });
});
