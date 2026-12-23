import { availableParallelism } from 'node:os';
import { Worker } from 'node:worker_threads';
import type { Job } from '../eval/heldout.ts';
import type { TrialResult } from '../sim/trial.ts';

const CHUNK = 4;

/** Hands out small batches as workers free up. Results come back in job order whoever ran them. */
export class Pool {
  private readonly workers: Worker[];
  constructor(size = Math.max(1, availableParallelism() - 1)) {
    this.workers = Array.from({ length: size }, () => {
      const w = new Worker(new URL('./worker.ts', import.meta.url));
      w.setMaxListeners(20);
      return w;
    });
  }
  run = (jobs: Job[]): Promise<TrialResult[]> =>
    new Promise((resolve, reject) => {
      const out = new Array<TrialResult>(jobs.length);
      let next = 0, open = 0;
      const cleanup: (() => void)[] = [];
      const finish = (err?: Error): void => {
        cleanup.forEach((f) => f());
        if (err) reject(err);
        else resolve(out);
      };
      if (!jobs.length) return resolve(out);
      for (const w of this.workers) {
        const give = (): void => {
          if (next >= jobs.length) {
            if (open === 0) finish();
            return;
          }
          w.postMessage({ id: next, jobs: jobs.slice(next, next + CHUNK) });
          next += CHUNK;
          open++;
        };
        const got = (m: { id: number; results: TrialResult[] }): void => {
          m.results.forEach((r, i) => { out[m.id + i] = r; });
          open--;
          give();
        };
        w.on('message', got);
        w.on('error', finish);
        cleanup.push(() => { w.off('message', got); w.off('error', finish); });
        if (next < jobs.length) give();
      }
    });
  close = async (): Promise<void> => {
    await Promise.all(this.workers.map((w) => w.terminate()));
  };
}
