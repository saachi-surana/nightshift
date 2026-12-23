import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Replay } from '../viewer/format.ts';
import type { State } from './evolution.ts';
import { parse, readLines } from './lines.ts';

const KEEP = 5;
const REPLAY_BUDGET = 95e6;

/** Everything a run writes to disk. Files are written whole then renamed, so a kill never leaves half a checkpoint. */
export class Store {
  readonly dir: string;
  private replayBytes: number;
  private buffer = { metrics: '', lineage: '' };
  constructor(dir: string) {
    this.dir = dir;
    for (const d of ['checkpoints', 'replays', 'champions']) mkdirSync(join(dir, d), { recursive: true });
    this.replayBytes = readdirSync(join(dir, 'replays')).reduce((n, f) => n + statSync(join(dir, 'replays', f)).size, 0);
  }
  writeJson(path: string, value: unknown): void {
    const full = join(this.dir, path);
    writeFileSync(full + '.tmp', JSON.stringify(value));
    renameSync(full + '.tmp', full);
  }
  readJson<T>(path: string): T | null {
    const full = join(this.dir, path);
    return existsSync(full) ? (JSON.parse(readFileSync(full, 'utf8')) as T) : null;
  }
  checkpoints(): string[] {
    return readdirSync(join(this.dir, 'checkpoints')).filter((f) => /^gen-\d+\.json$/.test(f)).sort();
  }
  save(s: State): void {
    this.flush();
    this.writeJson(`checkpoints/gen-${String(s.generation).padStart(6, '0')}.json`, s);
    const all = this.checkpoints();
    for (const f of all.slice(0, -KEEP)) {
      if (Number(f.slice(4, 10)) % 500 !== 0) rmSync(join(this.dir, 'checkpoints', f));
    }
  }
  load(): State | null {
    const last = this.checkpoints().at(-1);
    if (!last) return null;
    const s = this.readJson<State>(`checkpoints/${last}`)!;
    // JSON has no -Infinity
    for (const k of ['stageRecord', 'previous', 'blockBest'] as const) s.best[k] ??= -Infinity;
    this.trim('metrics', (r) => (r as { gen: number }).gen < s.generation);
    this.trim('lineage', (r) => (r as { gen: number }).gen <= s.generation);
    for (const f of readdirSync(join(this.dir, 'replays'))) {
      if (Number(f.slice(0, 6)) >= s.generation && s.generation > 0) rmSync(join(this.dir, 'replays', f));
    }
    return s;
  }
  /** Drop rows written after the checkpoint we are resuming from. */
  private trim(name: 'metrics' | 'lineage', keep: (row: unknown) => boolean): void {
    const path = join(this.dir, `${name}.jsonl`);
    if (!existsSync(path)) return;
    writeFileSync(path + '.tmp', '');
    let out = '';
    for (const l of readLines(path)) {
      const row = parse(l);
      if (row === null || !keep(row)) continue;
      out += l + '\n';
      if (out.length > 1 << 22) {
        appendFileSync(path + '.tmp', out);
        out = '';
      }
    }
    appendFileSync(path + '.tmp', out);
    renameSync(path + '.tmp', path);
  }
  append(name: 'metrics' | 'lineage', row: object): void {
    this.buffer[name] += JSON.stringify(row) + '\n';
  }
  flush(): void {
    for (const k of ['metrics', 'lineage'] as const) {
      if (this.buffer[k]) appendFileSync(join(this.dir, `${k}.jsonl`), this.buffer[k]);
      this.buffer[k] = '';
    }
  }
  event(gen: number, kind: string, detail: object = {}): void {
    const row = { time: new Date().toISOString(), gen, kind, ...detail };
    appendFileSync(join(this.dir, 'events.jsonl'), JSON.stringify(row) + '\n');
    console.log(`** gen ${gen} ${kind} ${JSON.stringify(detail)}`);
  }
  replay(r: Replay, required: boolean): void {
    const text = JSON.stringify(r);
    if (this.replayBytes + text.length > (required ? REPLAY_BUDGET : REPLAY_BUDGET * 0.7)) return;
    this.replayBytes += text.length;
    writeFileSync(join(this.dir, 'replays', `${String(r.gen).padStart(6, '0')}-${r.stage}-${r.tags[0]}.json`), text);
  }
}
