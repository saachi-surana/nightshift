import type { Ancestor, Body, NightIndex, Phase, ReplayInfo } from './format.ts';
import { speciesHue } from './scene.ts';

const PAD = 9; // half the slider thumb, so the needle and the thumb line up
const UNIT = { walk: 'm, minus effort', hunt: 'fireflies eaten', hide: 'seconds alive + fireflies', race: 'seconds alive + fireflies' } as const;
const NAME = { walk: 'Walk', hunt: 'Hunt', hide: 'Hide', race: 'Arms race' } as const;
export type Kin = 'ancestor' | 'relative' | 'other';
const NS = 'http://www.w3.org/2000/svg';

function el(tag: string, attrs: Record<string, string | number>, parent?: Element, text?: string): SVGElement {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  if (text !== undefined) e.textContent = text;
  parent?.append(e);
  return e;
}

export interface Axis {
  /** generation to 0..1, and back */
  to: (gen: number) => number;
  from: (u: number) => number;
  bands: { stage: Phase; from: number; to: number; a: number; b: number }[];
}

/** Stage widths grow slowly with their length (power 0.3), so a short stage is still readable. */
export function makeAxis(d: NightIndex): Axis {
  const size = d.stages.map((s) => (s.to - s.from + 1) ** 0.3);
  const total = size.reduce((a, b) => a + b, 0);
  let a = 0;
  const bands = d.stages.map((s, i) => {
    const b = a + size[i]! / total;
    const band = { stage: s.phase, from: s.from, to: s.to + 1, a, b };
    a = b;
    return band;
  });
  return {
    bands,
    to: (g) => {
      const b = bands.find((x) => g < x.to) ?? bands.at(-1)!;
      return b.a + (b.b - b.a) * Math.min(1, Math.max(0, (g - b.from) / (b.to - b.from)));
    },
    from: (u) => {
      const b = bands.find((x) => u <= x.b) ?? bands.at(-1)!;
      return b.from + ((u - b.a) / (b.b - b.a)) * (b.to - b.from);
    },
  };
}

export class Timeline {
  readonly axis: Axis;
  private width = 0;
  private readonly d: NightIndex;
  private readonly hues: [number, number][];
  private readonly pickAncestor: (a: Ancestor, kin: Kin) => void;
  constructor(d: NightIndex, pickAncestor: (a: Ancestor, kin: Kin) => void) {
    this.d = d;
    this.axis = makeAxis(d);
    this.pickAncestor = pickAncestor;
    this.hues = d.replays.map((r: ReplayInfo) => [r.gen, r.species]);
  }
  private x = (gen: number): number => PAD + this.axis.to(gen) * (this.width - 2 * PAD);

  render(chart: HTMLElement, tree: HTMLElement): void {
    this.width = chart.clientWidth;
    this.chart(chart);
    this.tree(tree);
  }
  needle(e: HTMLElement, gen: number): void {
    e.style.transform = `translateX(${this.x(gen)}px)`;
  }

  private chart(host: HTMLElement): void {
    const H = 150, top = 52, bottom = H - 6;
    const svg = el('svg', { viewBox: `0 0 ${this.width} ${H}`, height: H, role: 'img', 'aria-label': 'Best and average fitness in each generation, by stage' });
    this.axis.bands.forEach((b, i) => {
      const x0 = PAD + b.a * (this.width - 2 * PAD), x1 = PAD + b.b * (this.width - 2 * PAD);
      if (i) el('line', { x1: x0, x2: x0, y1: 4, y2: H, stroke: '#1d5550' }, svg);
      const lx = x0 + (i ? (x1 - x0 < 60 ? 4 : 8) : 0);
      el('text', { x: lx, y: 18, class: 'stage-name' }, svg, NAME[b.stage]);
      const pts = this.d.chart[i]!.points;
      const hi = Math.max(1, ...pts.map((p) => p[1]));
      if (x1 - x0 > 120) el('text', { x: lx, y: 38 }, svg, x1 - x0 > 230 ? `best ${hi.toFixed(1)} ${UNIT[b.stage]}` : `best ${hi.toFixed(1)}`);
      const y = (v: number): number => bottom - (Math.max(0, v) / hi) * (bottom - top);
      const path = (q: 1 | 2): string => pts.map((p, n) => `${n ? 'L' : 'M'}${this.x(p[0]).toFixed(1)} ${y(p[q]).toFixed(1)}`).join('');
      el('path', { d: path(2), fill: 'none', stroke: '#3f7f77', 'stroke-width': 1.2 }, svg);
      el('path', { d: path(1), fill: 'none', stroke: '#dcebe2', 'stroke-width': 1.6, 'stroke-linejoin': 'round' }, svg);
    });
    host.replaceChildren(svg);
  }

  private hueAt(gen: number): number {
    let best = this.hues[0]!;
    for (const h of this.hues) if (Math.abs(h[0] - gen) < Math.abs(best[0] - gen)) best = h;
    return speciesHue(best[1]);
  }

  private tree(host: HTMLElement): void {
    const H = 210, mid = 104, { line: own, others, branches } = this.d.tree;
    const families: { kin: Kin; line: Ancestor[] }[] = [...others.map((o) => ({ kin: o.same ? 'relative' as const : 'other' as const, line: o.line })), { kin: 'ancestor', line: own }];
    const nodes = families.flatMap((f) => f.line.map((a) => ({ a, kin: f.kin }))).sort((p, q) => p.a.gen - q.a.gen);
    const line = nodes.map((n) => n.a);
    const svg = el('svg', { viewBox: `0 0 ${this.width} ${H}`, height: H });
    // side families that split off and later married back in
    const lanes: number[] = [];
    for (const b of [...branches].sort((p, q) => p.from - q.from)) {
      const x0 = this.x(b.from), x1 = this.x(b.to);
      if (x1 - x0 < 5) continue;
      let lane = lanes.findIndex((end) => end < x0);
      if (lane < 0) lane = lanes.length;
      if (lane > 7) continue;
      lanes[lane] = x1 + 3;
      const y = mid + (lane % 2 ? 1 : -1) * (15 + Math.floor(lane / 2) * 10);
      const c = Math.min(16, (x1 - x0) / 2);
      el('path', {
        d: b.rooted ? `M${x0} ${mid}Q${x0} ${y} ${x0 + c} ${y}H${x1 - c}Q${x1} ${y} ${x1} ${mid}` : `M${x0} ${y}H${x1 - c}Q${x1} ${y} ${x1} ${mid}`,
        fill: 'none', stroke: '#2f6d68', 'stroke-width': 1.3,
      }, svg);
    }
    for (const f of families) {
      const first = f.line[0]!, x0 = this.x(first.gen), x1 = this.x(f.line.at(-1)!.gen), mine = f.kin === 'ancestor';
      el('line', { x1: x0, x2: x1, y1: mid, y2: mid, stroke: mine ? '#ffd98a' : '#5d8a82', 'stroke-width': mine ? 4 : 2 }, svg);
      // a bar where a family begins as a random newcomer
      if (first.gen > 0 && f.kin !== 'relative') el('line', { x1: x0, x2: x0, y1: mid - 9, y2: mid + 9, stroke: mine ? '#ffd98a' : '#5d8a82', 'stroke-width': 2 }, svg);
    }
    let lastX = -99;
    for (const n of line) {
      const x = this.x(n.gen);
      if (x - lastX < 7) continue;
      lastX = x;
      el('circle', { cx: x, cy: mid, r: 2.2, fill: '#dcebe2' }, svg);
    }
    // portraits: the first and last ancestor, then wherever the body plan changed, as far as there is room
    const shape = (b: Body): string => b.map((s) => `${s[0]}<${s[1]}`).sort().join();
    const gap = this.width < 600 ? 62 : 92;
    const chosen = [line.indexOf(own.at(-1)!)];
    const ends = [line.indexOf(own[0]!), 0, line.length - 1];
    const fits = (i: number): boolean => chosen.every((c) => Math.abs(this.x(line[c]!.gen) - this.x(line[i]!.gen)) >= gap);
    const changed = line.flatMap((n, i) => (i && shape(n.body) !== shape(line[i - 1]!.body) ? [i] : []));
    for (const i of [...ends, ...changed.reverse(), ...line.keys()]) if (fits(i)) chosen.push(i);
    chosen.sort((a, b) => a - b).forEach((i, n) => {
      const { a, kin } = nodes[i]!, up = n % 2 === 0, cy = up ? 34 : 172;
      const x = Math.min(this.width - 26, Math.max(26, this.x(a.gen)));
      const g = el('g', { role: 'button', tabindex: 0, 'aria-label': `${a === own.at(-1) ? 'The featured creature,' : { ancestor: 'Ancestor', relative: 'Later relative', other: 'Member of another family' }[kin]} born in generation ${a.gen}` }, svg);
      el('rect', { x: x - 28, y: cy - 32, width: 56, height: 62, fill: 'transparent' }, g);
      el('line', { x1: this.x(a.gen), x2: x, y1: mid, y2: up ? cy + 26 : cy - 26, stroke: '#2f6d68' }, g);
      portrait(g, a.body, x, cy, this.hueAt(a.gen));
      const open = (e: Event): void => {
        e.stopPropagation();
        this.pickAncestor(a, kin);
      };
      g.addEventListener('click', open);
      g.addEventListener('keydown', (e) => {
        if ((e as KeyboardEvent).key === 'Enter' || (e as KeyboardEvent).key === ' ') {
          e.preventDefault();
          open(e);
        }
      });
    });
    svg.addEventListener('click', (e) => {
      const px = (e as MouseEvent).clientX - svg.getBoundingClientRect().left;
      let best = 0;
      line.forEach((n, i) => { if (Math.abs(this.x(n.gen) - px) < Math.abs(this.x(line[best]!.gen) - px)) best = i; });
      this.pickAncestor(nodes[best]!.a, nodes[best]!.kin);
    });
    host.replaceChildren(svg);
  }
}

/** The ancestor's own body genome, in its rest pose. */
function portrait(parent: Element, body: Body, cx: number, cy: number, hue: number): void {
  const at = new Map<number, { x: number; y: number; a: number; hl: number }>();
  const bones = body.map(([slot, up, hl, hh, attach, rest]) => {
    const p = at.get(up);
    const a = p ? p.a + rest : 0;
    const x = p ? p.x + Math.cos(p.a) * attach * p.hl + Math.cos(a) * hl : 0;
    const y = p ? p.y + Math.sin(p.a) * attach * p.hl + Math.sin(a) * hl : 0;
    at.set(slot, { x, y, a, hl });
    return { x1: x - Math.cos(a) * hl, y1: y - Math.sin(a) * hl, x2: x + Math.cos(a) * hl, y2: y + Math.sin(a) * hl, hh };
  });
  const xs = bones.flatMap((b) => [b.x1, b.x2]), ys = bones.flatMap((b) => [b.y1, b.y2]);
  const mx = (Math.min(...xs) + Math.max(...xs)) / 2, my = (Math.min(...ys) + Math.max(...ys)) / 2;
  const k = Math.min(26, 46 / Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)));
  for (const b of bones) {
    el('line', {
      x1: cx + (b.x1 - mx) * k, y1: cy - (b.y1 - my) * k, x2: cx + (b.x2 - mx) * k, y2: cy - (b.y2 - my) * k,
      stroke: `hsl(${hue},55%,62%)`, 'stroke-width': Math.max(2, b.hh * 2 * k), 'stroke-linecap': 'round',
    }, parent);
  }
}
