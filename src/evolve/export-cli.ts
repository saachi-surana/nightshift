import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { STAGES, type Stage } from '../sim/types.ts';
import { initPhysics } from '../sim/trial.ts';
import { type Genome, SCRIPTED_PREDATOR } from '../sim/types.ts';
import type { Ancestor, Body, NightIndex, Phase, Replay, ReplayInfo } from '../viewer/format.ts';
import { parse, readLines } from './lines.ts';
import { film, filmScene } from './replay.ts';
import type { Champion } from './runner.ts';

/**
 * Copies a run's recordings into public/data and writes the index the viewer reads. Changes no numbers.
 * The creature chosen by `npm run pick`, if any, is filmed in the
 * two scoring worlds chosen there; how it does in the usual filming world is recorded too.
 */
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

const final = json<Champion>('champions/final.json');
const featured = json<{ gen: number; genome: Genome; predatorSpeed: number; clips: { kind: 'caught' | 'survived'; seed: number; world: number; survival: number; count: number; trials: number }[] }>('champions/featured.json');
let star: NightIndex['featured'] = null;
if (featured) {
  await initPhysics();
  const m = metrics.find((x) => x.gen === featured.gen)!;
  if (m.id !== featured.genome.id) throw new Error('the featured creature was not the champion of its generation');
  const zero = json<Champion>('champions/gen0.json')!;
  const threat = { predatorSpeed: featured.predatorSpeed, predator: SCRIPTED_PREDATOR };
  const save = (file: string, r: Replay): string => {
    const text = JSON.stringify(r);
    bytes += text.length;
    writeFileSync(join(out, 'replays', file), text);
    replays.push({ file, gen: r.gen, id: r.id, stage: r.stage, species: r.species, fitness: r.fitness, tags: r.tags, result: r.result });
    return file;
  };
  const meta = (kind: string): Pick<Replay, 'gen' | 'species' | 'fitness' | 'tags'> => ({ gen: m.gen, species: m.species, fitness: m.best, tags: ['featured', kind] });
  star = {
    clips: featured.clips.map((c) => {
      const there = { ...threat, seed: c.seed };
      const r = film(featured.genome, 'hide', meta(c.kind), there);
      if (r.result.caught !== (c.kind === 'caught') || Math.abs(r.result.survival - c.survival) > 0.006) throw new Error(`the ${c.kind} clip does not match its scored run`);
      return {
        kind: c.kind, count: c.count, trials: c.trials, world: c.world, scene: filmScene('hide', c.seed),
        file: save(`${String(m.gen).padStart(6, '0')}-hide-featured-${c.kind}.json`, r),
        ghost: save(`000000-hide-featured-${c.kind}-ghost.json`, film(zero.genome, 'hide', { gen: 0, species: zero.species, fitness: 0, tags: ['ghost', 'featured'] }, there)),
      };
    }),
    usual: film(featured.genome, 'hide', meta('usual'), threat).result,
  };
  replays.sort((a, b) => (a.file < b.file ? -1 : 1));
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

const lineOf = (id: number): Birth[] => {
  const chain: Birth[] = [];
  for (let b = births.get(id); b; b = births.get(b.p[0] ?? -1)) chain.push(b);
  return chain.reverse();
};
const lastId = final?.genome.id ?? metrics.at(-1)!.id;
const rootId = featured?.genome.id ?? lastId;
const line = lineOf(rootId);
const onLine = new Map(line.map((b) => [b.id, b]));

// The families that led at other times of the night, from the final champion back to generation 0. Each is drawn
// as the ancestry (first parent) of its last member to hold the best score. Parents always have smaller ids.
const founder = new Map<number, number>();
for (const id of [...births.keys()].sort((a, b) => a - b)) founder.set(id, founder.get(births.get(id)!.p[0] ?? -1) ?? id);
const leaders: Birth[][] = [lineOf(lastId)];
for (let first = leaders[0]![0]!; first.gen > 0;) {
  const last = metrics.findLast((m) => {
    const f = founder.get(m.id);
    return f !== undefined && births.get(f)!.gen < first.gen;
  });
  if (!last) break;
  leaders.unshift(lineOf(last.id));
  first = leaders[0]![0]!;
}
// the drawn creature's own family appears only where it outlived the creature itself
const others = leaders.map((l) => {
  const same = l[0]!.id === line[0]!.id;
  return { same, line: same ? l.filter((b) => b.gen > line.at(-1)!.gen) : l };
}).filter((o) => o.line.length);
const wanted = new Set([line, ...others.map((o) => o.line)].flat().map((b) => b.id));
const bodies = new Map<number, Body>();
for (const l of readLines(join(dir, 'lineage.jsonl'))) {
  const b = parse<Birth & { b: Body }>(l);
  if (b && wanted.has(b.id)) bodies.set(b.id, b.b);
}
// every ancestor through both parents, to find where the family really began
const seen = new Set([rootId]), founders: number[] = [];
for (const id of seen) {
  const b = births.get(id)!;
  if (!b.p.length) founders.push(b.gen);
  for (const p of b.p) seen.add(p);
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
const ancestor = (b: Birth): Ancestor => ({ id: b.id, gen: b.gen, body: bodies.get(b.id)! });
const champ = (n: string): Champion | null => json(`champions/${n}.json`);
const index: NightIndex = {
  run: values.run!, generations: metrics.length, finished: !!final,
  seconds: Math.round((events.find((e) => e.kind === 'finished')?.seconds as number | undefined) ?? 0),
  stages, chart, replays, scenes: json('scenes.json')!,
  tree: {
    championId: rootId, founders: founders.sort((a, b) => a - b), crossings: branches.length,
    line: line.map(ancestor), others: others.map((o) => ({ same: o.same, line: o.line.map(ancestor) })), branches: branches.slice(0, 30),
  },
  predatorSpeed: champ('final')?.predatorSpeed ?? 0,
  evaluation: json('evaluation.json'),
  featured: star,
  pick: featured ? json('pick.json') : null,
};
writeFileSync(join(out, 'index.json'), JSON.stringify(index));
console.log(`exported ${replays.length} replays, ${(bytes / 1e6).toFixed(1)} MB, ${metrics.length} generations, ${line.length} ancestors in the main line and ${seen.size - 1} in all, founders in generation ${founders.join(', ')}, from generation ${line[0]!.gen} to ${line.at(-1)!.gen}; leading families: ${leaders.map((l) => `${l[0]!.gen}-${l.at(-1)!.gen}`).join(', ')}`);
if (bytes > 100e6) throw new Error('replay data is over 100 MB');
