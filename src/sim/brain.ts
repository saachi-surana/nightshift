import { HIDDEN, INPUTS, OUTPUTS, WEIGHTS } from './types.ts';

/** Feed-forward net, one tanh hidden layer. Weight layout: per hidden unit [inputs, bias], then per output [hidden, bias]. */
export class Brain {
  readonly input = new Float64Array(INPUTS);
  readonly hidden = new Float64Array(HIDDEN);
  readonly output = new Float64Array(OUTPUTS);
  private readonly w: Float64Array;
  constructor(weights: ArrayLike<number>) {
    if (weights.length !== WEIGHTS) throw new Error(`expected ${WEIGHTS} weights, got ${weights.length}`);
    this.w = Float64Array.from(weights);
  }
  run(): void {
    const { w, input, hidden, output } = this;
    let k = 0;
    for (let h = 0; h < HIDDEN; h++) {
      let s = 0;
      for (let i = 0; i < INPUTS; i++) s += w[k++]! * input[i]!;
      hidden[h] = Math.tanh(s + w[k++]!);
    }
    for (let o = 0; o < OUTPUTS; o++) {
      let s = 0;
      for (let h = 0; h < HIDDEN; h++) s += w[k++]! * hidden[h]!;
      output[o] = Math.tanh(s + w[k++]!);
    }
  }
}
export const inputWeight = (h: number, i: number): number => h * (INPUTS + 1) + i;
export const outputWeight = (o: number, h: number): number => HIDDEN * (INPUTS + 1) + o * (HIDDEN + 1) + h;
