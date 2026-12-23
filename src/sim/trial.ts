import RAPIER from '@dimforge/rapier2d-compat';
import { Brain } from './brain.ts';
import { buildCreature, jointGap, MAX_JOINT_SPEED, type Part, readBack, setMotor, touchesGround, wrap } from './creature.ts';
import { blocked, type Boulder, EYE, Predator, type PredatorMode, REACH, VIEW_RANGE } from './predator.ts';
import { Rng } from './rng.ts';
import { groundAt, HALF_WIDTH, makeTerrain, STEP, type Terrain } from './terrain.ts';
import { DENSITY, type Genome, MAX_JOINTS, type PredatorGenome, SCRIPTED_PREDATOR, type Stage, TRIAL_SECONDS } from './types.ts';

export const DT = 1 / 60;
/** the brain thinks, and frames are recorded, every second physics step (30 Hz) */
export const TICK = 2;
export const MAX_SPEED = 30;
export const MAX_GAP = 0.2;
export const EAT_RADIUS = 0.4;
const FOOD_LIMIT = 40;

let ready: Promise<void> | null = null;
export const initPhysics = (): Promise<void> => (ready ??= RAPIER.init());

export interface TrialOptions {
  stage: Stage;
  seed: number;
  predatorSpeed?: number;
  predator?: PredatorGenome;
  /** experiment: zero the creature's sense of where cover is, leaving the world unchanged */
  muteCover?: boolean;
  onFrame?: (f: Frame) => void;
  /** test hook: replace the brain with fixed joint commands (-1..1) */
  control?: (tick: number, joint: number) => number;
}

export interface Frame {
  t: number;
  parts: readonly Part[];
  food: { x: number; y: number } | null;
  eaten: number;
  predator: { x: number; y: number; mode: PredatorMode } | null;
  hidden: boolean;
  brain: Brain;
}

export type Disqualified = 'nan' | 'speed' | 'joint' | 'bounds';

export interface TrialResult {
  distance: number;
  /** joint work per kg of body, J/kg */
  energy: number;
  food: number;
  /** 0..1: how much of the way to the next food was covered at best */
  approach: number;
  /** seconds alive */
  survival: number;
  caught: boolean;
  /** fraction of its life spent out of the predator's sight because of a boulder */
  hiddenShare: number;
  /** 90th percentile of speed over one-second windows */
  cruise: number;
  maxHeight: number;
  disqualified: Disqualified | null;
}

export interface Scene {
  terrain: Terrain;
  boulders: Boulder[];
  foodRng: Rng;
  predatorX: number;
  predatorDir: number;
}

export function makeScene(stage: Stage, seed: number): Scene {
  const rng = new Rng(seed);
  const terrain = makeTerrain(new Rng(rng.uint()));
  const foodRng = new Rng(rng.uint());
  const boulders: Boulder[] = [];
  const side = rng.sign();
  let predatorX = 0;
  if (stage === 'hide') {
    for (const dir of [side, -side]) {
      let x = dir === side ? rng.range(3, 5.5) : rng.range(6, 10);
      while (x < HALF_WIDTH - 4) {
        const r = rng.range(1.5, 2.1);
        boulders.push({ x: dir * x, y: groundAt(terrain, dir * x) + 0.2, r });
        x += rng.range(8, 13);
      }
    }
    predatorX = rng.sign() * rng.range(6, 8);
  }
  return { terrain, boulders, foodRng, predatorX, predatorDir: -Math.sign(predatorX) };
}

/** A firefly lights up somewhere to the left or right of where the creature is now. */
function nextFood(rng: Rng, terrain: Terrain, from: number): { x: number; y: number; gap: number } {
  const dir = rng.sign(), gap = rng.range(2.5, 6);
  let x = from + dir * gap;
  if (Math.abs(x) > HALF_WIDTH - 8) x = from - dir * gap;
  return { x, y: groundAt(terrain, x) + 0.35, gap };
}

const closeness = (d: number): number => 1 / (1 + Math.abs(d) / 3);

export function runTrial(g: Genome, opt: TrialOptions): TrialResult {
  const { stage } = opt;
  const scene = makeScene(stage, opt.seed);
  const { terrain, boulders } = scene;
  const world = new RAPIER.World({ x: 0, y: -9.81 });
  try {
    world.timestep = DT;
    world.numSolverIterations = 4;
    const ground = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    for (let i = 0; i < terrain.heights.length - 1; i++) {
      const x = -HALF_WIDTH + i * STEP;
      const a = terrain.heights[i]!, b = terrain.heights[i + 1]!;
      const hull = RAPIER.ColliderDesc.convexHull(new Float32Array([x, a, x + STEP, b, x + STEP, -4, x, -4]));
      if (!hull) throw new Error('bad terrain');
      world.createCollider(hull.setFriction(0.9).setRestitution(0).setCollisionGroups((0x0001 << 16) | 0x0002), ground);
    }
    const parts = buildCreature(world, terrain, g);
    const brain = new Brain(g.weights);
    const input = brain.input;
    let mass = 0;
    for (const p of parts) mass += 4 * p.hl * p.hh * DENSITY;
    const weight = parts.map((p) => (4 * p.hl * p.hh * DENSITY) / mass);
    const com = (): number => parts.reduce((s, p, i) => s + p.x * weight[i]!, 0);

    let cx = com();
    const start = cx;
    let food = stage === 'walk' ? null : nextFood(scene.foodRng, terrain, cx);
    let bestApproach = 0, eaten = 0, energy = 0, hiddenTicks = 0, ticks = 0, maxHeight = 0;
    const predator = stage === 'hide'
      ? new Predator(scene.predatorX, scene.predatorDir, opt.predatorSpeed ?? 2, opt.predator ?? SCRIPTED_PREDATOR)
      : null;
    let disqualified: Disqualified | null = null;
    let caught = false;
    const xs: number[] = [];
    const steps = Math.round(TRIAL_SECONDS[stage] / DT);
    let survival = TRIAL_SECONDS[stage];

    for (let step = 0; step < steps; step += TICK) {
      const t = step * DT;
      ticks++;
      // --- predator and sight ---
      let visible = false;
      if (predator) {
        const py = groundAt(terrain, predator.x) + EYE;
        let near = Infinity;
        for (const p of parts) {
          const d = Math.hypot(p.x - predator.x, p.y - py);
          if (d > VIEW_RANGE || blocked(predator.x, py, p.x, p.y, boulders)) continue;
          visible = true;
          near = Math.min(near, d);
        }
        if (!visible && Math.abs(cx - predator.x) < VIEW_RANGE) hiddenTicks++;
        if (near < REACH) {
          caught = true;
          survival = t;
        }
      }
      // --- senses ---
      input.fill(0);
      let vx = 0, vy = 0;
      parts.forEach((p, i) => {
        vx += p.vx * weight[i]!;
        vy += p.vy * weight[i]!;
        if (i > 0) {
          const q = parts[p.parent]!;
          input[p.slot - 1] = wrap(p.a - q.a - p.rest);
          input[MAX_JOINTS + p.slot - 1] = (p.va - q.va) * 0.1;
        }
        input[MAX_JOINTS * 2 + p.slot] = touchesGround(p, terrain) ? 1 : 0;
        maxHeight = Math.max(maxHeight, p.y - groundAt(terrain, p.x));
      });
      const root = parts[0]!;
      let k = MAX_JOINTS * 2 + 8;
      input[k++] = Math.sin(root.a);
      input[k++] = Math.cos(root.a);
      input[k++] = vx * 0.25;
      input[k++] = vy * 0.25;
      input[k++] = root.va * 0.1;
      const phase = 2 * Math.PI * g.clock * t;
      input[k++] = Math.sin(phase);
      input[k++] = Math.cos(phase);
      if (food) {
        input[k] = closeness(food.x - cx);
        input[k + 1] = Math.tanh(food.x - cx);
      }
      k += 2;
      if (predator && visible) {
        input[k] = closeness(predator.x - cx);
        input[k + 1] = Math.tanh(predator.x - cx);
      }
      k += 2;
      if (boulders.length && !opt.muteCover) {
        let best = Infinity;
        for (const b of boulders) if (Math.abs(b.x - cx) < Math.abs(best)) best = b.x - cx;
        input[k] = closeness(best);
        input[k + 1] = Math.tanh(best);
      }
      brain.run();
      opt.onFrame?.({
        t, parts, food, eaten, brain, hidden: !!predator && !visible,
        predator: predator && { x: predator.x, y: groundAt(terrain, predator.x) + EYE, mode: predator.mode },
      });
      if (caught) break;
      // --- act ---
      for (let i = 1; i < parts.length; i++) {
        const p = parts[i]!;
        const u = opt.control ? opt.control(ticks - 1, p.slot - 1) : brain.output[p.slot - 1]!;
        if (!Number.isFinite(u)) disqualified = 'nan'; // the engine would silently clamp it
        else setMotor(p, u * MAX_JOINT_SPEED);
      }
      if (disqualified) {
        survival = t;
        break;
      }
      for (let s = 0; s < TICK; s++) {
        world.step();
        predator?.step(DT, visible ? { x: cx, vx } : null);
      }
      readBack(parts);
      cx = com();
      disqualified = inspect(parts);
      if (disqualified) {
        survival = t;
        break;
      }
      for (let i = 1; i < parts.length; i++) {
        const p = parts[i]!, q = parts[p.parent]!;
        energy += (Math.abs(p.va - q.va) * p.maxTorque * DT * TICK) / mass;
      }
      xs.push(cx);
      // --- eat ---
      if (food) {
        bestApproach = Math.max(bestApproach, 1 - Math.abs(food.x - cx) / food.gap);
        for (const p of parts) {
          if (Math.hypot(p.x - food.x, p.y - food.y) < EAT_RADIUS + p.hl * 0.5) {
            eaten++;
            bestApproach = 0;
            food = eaten >= FOOD_LIMIT ? null : nextFood(scene.foodRng, terrain, cx);
            break;
          }
        }
      }
    }
    const speeds: number[] = [];
    for (let i = 30; i < xs.length; i += 5) speeds.push(Math.abs(xs[i]! - xs[i - 30]!));
    speeds.sort((a, b) => a - b);
    return {
      distance: disqualified === 'nan' ? 0 : cx - start,
      energy: disqualified === 'nan' ? 0 : energy,
      food: eaten,
      approach: Math.min(1, Math.max(0, bestApproach)),
      survival, caught,
      hiddenShare: hiddenTicks / ticks,
      cruise: speeds[Math.floor(speeds.length * 0.9)] ?? 0,
      maxHeight, disqualified,
    };
  } finally {
    world.free();
  }
}

/** The physics police: any of these voids the creature's whole score. */
export function inspect(parts: Part[]): Disqualified | null {
  for (const p of parts) {
    if (!Number.isFinite(p.x + p.y + p.a + p.vx + p.vy + p.va)) return 'nan';
    if (Math.hypot(p.vx, p.vy) > MAX_SPEED) return 'speed';
    if (Math.abs(p.x) > HALF_WIDTH - 1 || p.y < -4 || p.y > 20) return 'bounds';
    if (p.parent >= 0 && jointGap(parts, p) > MAX_GAP) return 'joint';
  }
  return null;
}
