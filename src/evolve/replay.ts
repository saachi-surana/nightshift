import { type Frame, makeScene, runTrial } from '../sim/trial.ts';
import { type Genome, HIDDEN, INPUTS, OUTPUTS, type PredatorGenome, type Stage } from '../sim/types.ts';
import type { Replay, SceneData } from '../viewer/format.ts';

/** Fixed worlds used only for filming, so generations can be compared side by side. */
export const FILM_SEEDS: Record<Stage, number> = { walk: 0xc0000001, hunt: 0xc0000002, hide: 0xc0000003 };
const BRAIN_EVERY = 3;
const b64 = (a: Int16Array | Int8Array): string => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString('base64');
const round = (v: number, k: number): number => Math.round(v * k) / k;
const wrap = (a: number): number => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
const i16 = (v: number): number => Math.max(-32767, Math.min(32767, Math.round(v)));

export function filmScene(stage: Stage, seed = FILM_SEEDS[stage]): SceneData {
  const s = makeScene(stage, seed);
  return { heights: s.terrain.heights.map((h) => round(h, 1000)), boulders: s.boulders.map((b) => ({ x: round(b.x, 100), y: round(b.y, 100), r: round(b.r, 100) })) };
}

/** Runs one trial and records where every segment actually was, 30 times a second. */
export function film(
  genome: Genome, stage: Stage, meta: Pick<Replay, 'gen' | 'species' | 'fitness' | 'tags'>,
  extra: { predatorSpeed?: number; predator?: PredatorGenome; seed?: number } = {},
): Replay {
  const pose: number[] = [], brain: number[] = [], predator: number[] = [];
  const food: Replay['food'] = [];
  let modes = '', hidden = '', frames = 0;
  let last: object | null = null;
  const result = runTrial(genome, {
    stage, seed: FILM_SEEDS[stage], ...extra,
    onFrame: (f: Frame) => {
      for (const p of f.parts) pose.push(i16(p.x * 200), i16(p.y * 200), i16(wrap(p.a) * 5000));
      if (f.food && f.food !== last) food.push([frames, round(f.food.x, 100), round(f.food.y, 100)]);
      last = f.food;
      if (f.predator) {
        predator.push(i16(f.predator.x * 200), i16(f.predator.y * 200));
        modes += f.predator.mode[0];
        hidden += f.hidden ? '1' : '0';
      }
      if (frames % BRAIN_EVERY === 0) {
        for (const v of [...f.brain.input, ...f.brain.hidden, ...f.brain.output]) brain.push(Math.round(Math.max(-1, Math.min(1, v)) * 127));
      }
      frames++;
    },
  });
  return {
    ...meta, id: genome.id, stage, frames, fitness: round(meta.fitness, 1000),
    segments: genome.segments.map((s) => ({ slot: s.slot, parent: s.parent, hl: round(s.hl, 1000), hh: round(s.hh, 1000) })),
    pose: b64(Int16Array.from(pose)), food,
    predator: predator.length ? b64(Int16Array.from(predator)) : null, modes, hidden,
    brain: b64(Int8Array.from(brain)), brainEvery: BRAIN_EVERY, brainSize: [INPUTS, HIDDEN, OUTPUTS],
    weights: genome.weights.map((w) => round(w, 100)),
    result: { distance: round(result.distance, 100), food: result.food, survival: round(result.survival, 100), caught: result.caught, disqualified: result.disqualified },
  };
}
