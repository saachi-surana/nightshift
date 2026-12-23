import { beforeAll, describe, expect, it } from 'vitest';
import { jointGap, touchesGround } from '../src/sim/creature.ts';
import { handmade } from '../src/sim/handmade.ts';
import { blocked } from '../src/sim/predator.ts';
import { type Frame, initPhysics, inspect, makeScene, MAX_GAP, runTrial } from '../src/sim/trial.ts';

beforeAll(initPhysics);

const watch = (control: (t: number, j: number) => number, stage: 'walk' | 'hunt' | 'hide' = 'walk', body = handmade()) => {
  const rows: { t: number; pose: number[]; gap: number; touching: number }[] = [];
  const terrain = makeScene(stage, 7).terrain;
  const result = runTrial(body, {
    stage, seed: 7, control,
    onFrame: (f: Frame) => rows.push({
      t: f.t,
      pose: f.parts.flatMap((p) => [p.x, p.y, p.a]),
      gap: Math.max(...f.parts.slice(1).map((p) => jointGap([...f.parts], p))),
      touching: f.parts.filter((p) => touchesGround(p, terrain)).length,
    }),
  });
  return { rows, result };
};

describe('physics', () => {
  it('a creature stands on its legs when its motors hold still', () => {
    const { rows, result } = watch(() => 0);
    const last = rows.at(-1)!;
    expect(result.disqualified).toBeNull();
    expect(last.pose[1]).toBeGreaterThan(0.35);
    expect(Math.abs(last.pose[2]!)).toBeLessThan(0.2);
    expect(Math.abs(result.distance)).toBeLessThan(0.1);
  });
  it('falls when the front legs are missing', () => {
    const body = handmade();
    body.segments = body.segments.slice(0, 3);
    const { rows } = watch(() => 0, 'walk', body);
    expect(rows.at(-1)!.pose[1]).toBeLessThan(0.35);
    expect(rows.at(-1)!.pose[2]).toBeLessThan(-0.3);
  });
  it('moves its joints on command', () => {
    const { rows } = watch(() => 1);
    expect(Math.abs(rows.at(-1)!.pose[5]! - rows[0]!.pose[5]!)).toBeGreaterThan(0.3);
  });
  it('gives the same result twice for the same seed, in every stage', () => {
    for (const stage of ['walk', 'hunt', 'hide'] as const) {
      const wave = (t: number, j: number): number => Math.sin(t * 0.3 + j);
      const a = watch(wave, stage), b = watch(wave, stage);
      expect(a.rows).toEqual(b.rows);
      expect(a.result).toEqual(b.result);
    }
  });
  it('joints hold under violent motion', () => {
    const { rows, result } = watch((t) => (t % 8 < 4 ? 1 : -1));
    expect(result.disqualified).toBeNull();
    expect(Math.max(...rows.map((r) => r.gap))).toBeLessThan(MAX_GAP / 2);
  });
  it('catches NaN, excess speed, separation and leaving the world', () => {
    let parts: Frame['parts'] = [];
    runTrial(handmade(), { stage: 'walk', seed: 1, control: () => 0, onFrame: (f) => { parts = f.parts; } });
    const tweak = (o: object) => inspect(parts.map((p, i) => (i === 1 ? { ...p, ...o } : p)));
    expect(tweak({})).toBeNull();
    expect(tweak({ a: NaN })).toBe('nan');
    expect(tweak({ vx: 99 })).toBe('speed');
    expect(tweak({ y: parts[1]!.y + 1 })).toBe('joint');
    expect(tweak({ x: 500 })).toBe('bounds');
  });
  it('NaN from the brain is disqualified, not scored', () => {
    expect(runTrial(handmade(), { stage: 'walk', seed: 1, control: () => NaN }).disqualified).toBe('nan');
  });
  it('boulders block sight', () => {
    const rock = [{ x: 5, y: 0, r: 1 }];
    expect(blocked(0, 0.5, 10, 0.5, rock)).toBe(true);
    expect(blocked(0, 0.5, 5, 0.5, rock)).toBe(true);
    expect(blocked(0, 0.5, 3, 0.5, rock)).toBe(false);
    expect(blocked(0, 5, 10, 5, rock)).toBe(false);
  });
});
