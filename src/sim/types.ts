export type Stage = 'walk' | 'hunt' | 'hide';
export const STAGES: readonly Stage[] = ['walk', 'hunt', 'hide'];
export const TRIAL_SECONDS: Record<Stage, number> = { walk: 10, hunt: 20, hide: 20 };

export const MAX_SEGMENTS = 8;
export const MIN_SEGMENTS = 3;
export const MAX_JOINTS = MAX_SEGMENTS - 1;
export const HIDDEN = 12;
/** angles, speeds, contacts, tilt sin/cos, vel x/y, spin, clock sin/cos, food 2, predator 2, cover 2 */
export const INPUTS = MAX_JOINTS * 2 + MAX_SEGMENTS + 5 + 2 + 6;
export const OUTPUTS = MAX_JOINTS;
export const WEIGHTS = HIDDEN * (INPUTS + 1) + OUTPUTS * (HIDDEN + 1);

export const DENSITY = 10;
export const MAX_MASS = 12;
export const LIMITS = {
  hl: [0.13, 0.5],
  hh: [0.05, 0.15],
  attach: [-1, 1],
  rest: [-2.4, 2.4],
  lo: [-1.3, -0.1],
  hi: [0.1, 1.3],
  motor: [0.1, 1],
  clock: [0.3, 3],
  weight: [-8, 8],
} as const;

/** One box. Slot 0 is the root; slot s > 0 is driven by joint / brain channel s - 1. */
export interface Segment {
  slot: number;
  parent: number;
  hl: number;
  hh: number;
  /** where on the parent's long axis the hinge sits, -1..1 */
  attach: number;
  /** angle relative to the parent at rest, and hinge limits around it */
  rest: number;
  lo: number;
  hi: number;
  motor: number;
}

export interface Genome {
  id: number;
  parents: number[];
  born: number;
  segments: Segment[];
  weights: number[];
  clock: number;
  sigma: number;
}

/** Parameters of the predator's behaviour. The scripted chaser is one fixed setting of these. */
export interface PredatorGenome {
  patrolSpeed: number;
  patrolLeg: number;
  lead: number;
  overshoot: number;
  lurk: number;
}
export const SCRIPTED_PREDATOR: PredatorGenome = { patrolSpeed: 0.5, patrolLeg: 6, lead: 0, overshoot: 0, lurk: 0 };
