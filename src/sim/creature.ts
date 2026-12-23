import RAPIER from '@dimforge/rapier2d-compat';
import { groundAt, type Terrain } from './terrain.ts';
import { DENSITY, type Genome } from './types.ts';

export const MAX_JOINT_SPEED = 9;
/** N·m per kg of driven segment per metre of its length, at motor gene 1 */
export const TORQUE_SCALE = 110;
export const CREATURE_GROUPS = (0x0002 << 16) | 0x0001;

export interface Part {
  slot: number;
  parent: number; // index into parts, -1 for the root
  hl: number;
  hh: number;
  body: RAPIER.RigidBody;
  attachX: number;
  maxTorque: number;
  rest: number;
  joint: RAPIER.RevoluteImpulseJoint | null;
  // state read back from the engine once per brain tick
  x: number;
  y: number;
  a: number;
  vx: number;
  vy: number;
  va: number;
}

export const segmentMass = (s: { hl: number; hh: number }): number => 4 * s.hl * s.hh * DENSITY;
export const maxTorque = (s: { hl: number; hh: number; motor: number }): number =>
  s.motor * TORQUE_SCALE * segmentMass(s) * 2 * s.hl;

export function buildCreature(world: RAPIER.World, terrain: Terrain, g: Genome): Part[] {
  const index = new Map<number, number>();
  const pose: { x: number; y: number; a: number }[] = [];
  g.segments.forEach((s, i) => {
    if (i === 0) {
      pose.push({ x: 0, y: 0, a: 0 });
    } else {
      const pi = index.get(s.parent);
      if (pi === undefined) throw new Error('segment listed before its parent');
      const p = pose[pi]!;
      const ax = s.attach * g.segments[pi]!.hl;
      const a = p.a + s.rest;
      pose.push({
        x: p.x + Math.cos(p.a) * ax + Math.cos(a) * s.hl,
        y: p.y + Math.sin(p.a) * ax + Math.sin(a) * s.hl,
        a,
      });
    }
    index.set(s.slot, i);
  });
  // lift the whole body so its lowest corner just clears the ground
  let lift = -Infinity;
  g.segments.forEach((s, i) => {
    const p = pose[i]!;
    for (const [x, y] of corners(p.x, p.y, p.a, s.hl, s.hh)) lift = Math.max(lift, groundAt(terrain, x) - y);
  });
  return g.segments.map((s, i) => {
    const p = pose[i]!;
    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(p.x, p.y + lift + 0.03)
        .setRotation(p.a)
        .setCanSleep(false),
    );
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(s.hl, s.hh).setDensity(DENSITY).setFriction(0.9).setRestitution(0).setCollisionGroups(CREATURE_GROUPS),
      body,
    );
    const part: Part = {
      slot: s.slot, parent: -1, hl: s.hl, hh: s.hh, body, attachX: 0, maxTorque: 0, rest: s.rest, joint: null,
      x: p.x, y: p.y + lift + 0.03, a: p.a, vx: 0, vy: 0, va: 0,
    };
    if (i > 0) {
      part.parent = index.get(s.parent)!;
      part.attachX = s.attach * g.segments[part.parent]!.hl;
      part.maxTorque = maxTorque(s);
    }
    return part;
  }).map((part, i, parts) => {
    if (i > 0) {
      const s = g.segments[i]!;
      const joint = world.createImpulseJoint(
        RAPIER.JointData.revolute({ x: part.attachX, y: 0 }, { x: -part.hl, y: 0 }),
        parts[part.parent]!.body, part.body, true,
      ) as RAPIER.RevoluteImpulseJoint;
      joint.setContactsEnabled(false);
      joint.setLimits(Math.max(-2.9, s.rest + s.lo), Math.min(2.9, s.rest + s.hi));
      joint.configureMotorModel(RAPIER.MotorModel.ForceBased);
      joint.setMotorMaxForce(part.maxTorque);
      part.joint = joint;
    }
    return part;
  });
}

export function setMotor(part: Part, speed: number): void {
  // the gain is high enough to reach the target quickly; the force cap does the real limiting
  part.joint!.configureMotorVelocity(speed, part.maxTorque * 0.5);
}

export function corners(x: number, y: number, a: number, hl: number, hh: number): [number, number][] {
  const c = Math.cos(a), s = Math.sin(a);
  return [[hl, hh], [hl, -hh], [-hl, hh], [-hl, -hh]].map(([u, v]) => [x + c * u! - s * v!, y + s * u! + c * v!]);
}

export function readBack(parts: Part[]): void {
  for (const p of parts) {
    const t = p.body.translation(), v = p.body.linvel();
    p.x = t.x; p.y = t.y; p.a = p.body.rotation();
    p.vx = v.x; p.vy = v.y; p.va = p.body.angvel();
  }
}

/** Does any corner of the box touch the ground? */
export function touchesGround(p: Part, terrain: Terrain): boolean {
  const c = Math.cos(p.a), s = Math.sin(p.a);
  for (let i = 0; i < 4; i++) {
    const u = i & 1 ? p.hl : -p.hl, v = i & 2 ? p.hh : -p.hh;
    if (p.y + s * u + c * v < groundAt(terrain, p.x + c * u - s * v) + 0.03) return true;
  }
  return false;
}

export function jointGap(parts: Part[], p: Part): number {
  const q = parts[p.parent]!;
  const dx = q.x + Math.cos(q.a) * p.attachX - (p.x - Math.cos(p.a) * p.hl);
  const dy = q.y + Math.sin(q.a) * p.attachX - (p.y - Math.sin(p.a) * p.hl);
  return Math.hypot(dx, dy);
}

export const wrap = (a: number): number => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
