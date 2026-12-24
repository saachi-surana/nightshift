import type { Segment, Stage } from '../sim/types.ts';

export interface SceneData {
  heights: number[];
  boulders: { x: number; y: number; r: number }[];
}
/** One recorded trial. Poses are base64 Int16 triples (x*200, y*200, angle*5000) per segment per frame. */
export interface Replay {
  gen: number;
  id: number;
  stage: Stage;
  species: number;
  fitness: number;
  tags: string[];
  frames: number;
  segments: Pick<Segment, 'slot' | 'parent' | 'hl' | 'hh'>[];
  pose: string;
  /** [first frame, x, y] each time a new firefly lights up */
  food: [number, number, number][];
  predator: string | null;
  modes: string;
  hidden: string;
  brain: string;
  brainEvery: number;
  brainSize: [number, number, number];
  weights: number[];
  result: { distance: number; food: number; survival: number; caught: boolean; disqualified: string | null };
}

export type ReplayInfo = Pick<Replay, 'gen' | 'id' | 'stage' | 'species' | 'fitness' | 'tags' | 'result'> & { file: string };
/** [slot, parent, half length, half height, attach, rest angle] per segment */
export type Body = [number, number, number, number, number, number][];
/** the arms race is the hide world again, with evolving and faster predators */
export type Phase = Stage | 'race';
export interface Ancestor { id: number; gen: number; body: Body }
export interface NightIndex {
  run: string;
  generations: number;
  finished: boolean;
  seconds: number;
  stages: { stage: Stage; phase: Phase; from: number; to: number; reason: string | null; endGen: number | null }[];
  /** [generation, best, mean] */
  chart: { points: [number, number, number][] }[];
  replays: ReplayInfo[];
  scenes: Record<Stage, SceneData>;
  tree: {
    championId: number;
    /** generations of the parentless creatures at the root of the whole ancestry, through both parents */
    founders: number[];
    crossings: number;
    line: Ancestor[];
    /** lines that led at other times, oldest first; `same`: later relatives from the creature's own family */
    others: { same: boolean; line: Ancestor[] }[];
    branches: { id: number; born: number; from: number; rooted: boolean; to: number; length: number }[];
  };
  predatorSpeed: number;
  /** the featured creature's clips, each in its own scoring world, and its result in the usual filming world */
  featured: null | {
    clips: { kind: 'caught' | 'survived'; file: string; ghost: string; count: number; trials: number; world: number; scene: SceneData }[];
    usual: Replay['result'];
  };
  /** written by `npm run pick` */
  pick: null | {
    predatorSpeed: number; trials: number; winner: { name: string; gen: number; id: number };
    selection: { name: string; gen: number; id: number; mean: number; low: number; high: number }[];
    /** median survival of the winner's caught runs, in seconds */
    medianCaught: number;
    scores: Record<string, { mean: number; low: number; high: number; caught: number; trials: number }>;
  };
  evaluation: null | Partial<Record<Stage, {
    champion: string; baseline: string; passed: boolean;
    reports: Record<string, { medianDistance: number; meanFood: number; meanSurvival: number; caught: number; trials: number }>;
  }> & { race: { speed: number; ruleSpeed: number; rows: Record<string, { medianDistance: number; meanFood: number; meanSurvival: number; caught: number; trials: number; meanHiddenShare: number }> } }>;
}
