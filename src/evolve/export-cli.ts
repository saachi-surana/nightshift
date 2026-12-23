import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { STAGES, type Stage } from '../sim/types.ts';
import type { Body, NightIndex, Phase, Replay, ReplayInfo } from '../viewer/format.ts';
import { parse, readLines } from './lines.ts';
import type { Champion } from './runner.ts';

/** Copies a run's recordings into public/data and writes the index the viewer reads. Changes no numbers. */
const { values } = parseArgs({ options: { run: { type: 'string', default: 'main' } } });
const dir = `runs/${values.run}`, out = 'public/data';
const lines = <T>(f: string): T[] => [...readLines(join(dir, f))].flatMap((l) => parse<T>(l) ?? []);
const json = <T>(f: string): T | null => (existsSync(join(dir, f)) ? (JSON.parse(readFileSync(join(dir, f), 'utf8')) as T) : null);

interface Metric { gen: number; stage: Stage; best: number; mean: number; id: number; species: number; coevolving: boolean }
interface Birth { gen: number; id: number; p: number[] }
interface Event { kind: string; gen: number; [k: string]: unknown }
const metrics = lines<Metric>('metrics.jsonl');
const events = lines<Event>('events.jsonl');
const births = new Map<number, Birth>();
for (const l of readLines(join(dir, 'lineage.jsonl'))) {
  const b = parse<Birth & { b: Body }>(l);
  if (b) births.set(b.id, { gen: b.gen, id: b.id, p: b.p }); // bodies come in a second pass, only for ancestors
}

rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, 'replays'), { recursive: true });
const replays: ReplayInfo[] = [];
let bytes = 0;
for (const f of readdirSync(join(dir, 'replays')).filter((x) => x.endsWith('.json')).sort()) {
  const text = readFileSync(join(dir, 'replays', f), 'utf8');
  const r = JSON.parse(text) as Replay;
  bytes += text.length;
  copyFileSync(join(dir, 'replays', f), join(out, 'replays', f));
  replays.push({ file: f, gen: r.gen, id: r.id, stage: r.stage, species: r.species, fitness: r.fitness, tags: r.tags, result: r.result });
}

const phaseOf = (m: Metric): Phase => (m.coevolving ? 'race' : m.stage);
const stages = ([...STAGES, 'race'] as const).flatMap((phase) => {
  const own = metrics.filter((m) => phaseOf(m) === phase);
  const stage: Stage = phase === 'race' ? 'hide' : phase;
  if (!own.length) return [];
  const end = events.find((e) => e.kind === 'stage-end' && e.stage === phase);
  return [{ stage, phase, from: own[0]!.gen, to: own.at(-1)!.gen, reason: (end?.reason as string | undefined) ?? null, endGen: end?.gen ?? null }];
});

// chart: at most ~400 points per stage; each keeps the true maximum of its bucket
const chart = stages.map(({ phase }) => {
  const own = metrics.filter((m) => phaseOf(m) === phase);
  const size = Math.max(1, Math.ceil(own.length / 400));
  const pts: [number, number, number][] = [];
  for (let i = 0; i < own.length; i += size) {
    const b = own.slice(i, i + size);
    const top = b.reduce((a, c) => (c.best > a.best ? c : a));
    pts.push([top.gen, +top.best.toFixed(2), +(b.reduce((s, c) => s + c.mean, 0) / b.length).toFixed(2)]);
  }
  return { points: pts };
});

const final = json<Champion>('champions/final.json');
const rootId = final?.genome.id ?? metrics.at(-1)!.id;
const line: Birth[] = [];
for (let b = births.get(rootId); b; b = births.get(b.p[0] ?? -1)) line.push(b);
line.reverse();
const onLine = new Map(line.map((b) => [b.id, b]));
const bodies = new Map<number, Body>();
for (const l of readLines(join(dir, 'lineage.jsonl'))) {
  const b = parse<Birth & { b: Body }>(l);
  if (b && onLine.has(b.id)) bodies.set(b.id, b.b);
}
const branches: NightIndex['tree']['branches'] = [];
for (const b of line) {
  const mate = b.p[1];
  if (mate === undefined || onLine.has(mate)) continue;
  let from = births.get(mate);
  const chain: Birth[] = [];
  while (from && !onLine.has(from.id)) {
    chain.push(from);
    from = births.get(from.p[0] ?? -1);
  }
  const first = chain.at(-1);
  if (first) branches.push({ id: mate, born: births.get(mate)!.gen, from: from ? from.gen : first.gen, rooted: !!from, to: b.gen, length: chain.length });
}
branches.sort((a, b) => b.to - b.from - (a.to - a.from));
const champ = (n: string): Champion | null => json(`champions/${n}.json`);
const index: NightIndex = {
  run: values.run!, generations: metrics.length, finished: !!final,
  seconds: Math.round((events.find((e) => e.kind === 'finished')?.seconds as number | undefined) ?? 0),
  stages, chart, replays, scenes: json('scenes.json')!,
  tree: {
    championId: rootId, isFinal: !!final, crossings: branches.length,
    line: line.map((b) => ({ id: b.id, gen: b.gen, body: bodies.get(b.id)! })), branches: branches.slice(0, 30),
  },
  predatorSpeed: champ('final')?.predatorSpeed ?? 0,
  evaluation: json('evaluation.json'),
};
writeFileSync(join(out, 'index.json'), JSON.stringify(index));
console.log(`exported ${replays.length} replays, ${(bytes / 1e6).toFixed(1)} MB, ${metrics.length} generations, ${line.length} ancestors`);
if (bytes > 100e6) throw new Error('replay data is over 100 MB');
