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
