import type { Frames } from './scene.ts';
import type { NightIndex, Replay } from './format.ts';

const bytes = (s: string): ArrayBuffer => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)).buffer;

export function decode(r: Replay): Frames {
  const n = r.segments.length;
  const pose = new Int16Array(bytes(r.pose));
  const predator = r.predator ? new Int16Array(bytes(r.predator)) : null;
  const slots = new Map(r.segments.map((s, i) => [s.slot, i]));
  // the camera follows the centre of mass
  const area = r.segments.map((s) => s.hl * s.hh);
  const total = area.reduce((a, b) => a + b, 0);
  const cx = Float32Array.from({ length: r.frames }, (_, f) => area.reduce((s, a, i) => s + (a * pose[(f * n + i) * 3]!) / 200, 0) / total);
  return { r, n, pose, predator, brain: new Int8Array(bytes(r.brain)), slots, cx };
}

const cache = new Map<string, Promise<Frames>>();
export function loadReplay(file: string): Promise<Frames> {
  let p = cache.get(file);
  if (!p) {
    p = fetch(`./data/replays/${file}`).then((x) => {
      if (!x.ok) throw new Error(`recording ${file} is missing`);
      return x.json() as Promise<Replay>;
    }).then(decode);
    p.catch(() => cache.delete(file));
    cache.set(file, p);
    if (cache.size > 90) cache.delete(cache.keys().next().value!);
  }
  return p;
}
export async function loadIndex(): Promise<NightIndex> {
  const x = await fetch('./data/index.json');
  if (!x.ok) throw new Error('index missing');
  return x.json() as Promise<NightIndex>;
}
