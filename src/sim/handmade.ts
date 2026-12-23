import { type Genome, WEIGHTS } from './types.ts';

/** A plain four-legged table: used by the physics tests, never entered into evolution. */
export function handmade(): Genome {
  const leg = (slot: number, attach: number, lean: number) => ({
    slot, parent: 0, hl: 0.25, hh: 0.06, attach, rest: -Math.PI / 2 + lean, lo: -0.8, hi: 0.8, motor: 0.7,
  });
  return {
    id: 0, parents: [], born: 0, clock: 1, sigma: 0.1,
    segments: [
      { slot: 0, parent: -1, hl: 0.5, hh: 0.1, attach: 0, rest: 0, lo: -0.1, hi: 0.1, motor: 0.1 },
      leg(1, -0.9, -0.2), leg(2, -0.8, 0.2), leg(3, 0.8, -0.2), leg(4, 0.9, 0.2),
    ],
    weights: new Array<number>(WEIGHTS).fill(0),
  };
}
