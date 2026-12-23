import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

it('src/eval is exactly what was locked after milestone 2', () => {
  const h = createHash('sha256');
  for (const f of readdirSync('src/eval').sort()) h.update(f).update(readFileSync(`src/eval/${f}`));
  expect(readFileSync('DECISIONS.md', 'utf8')).toContain(h.digest('hex'));
});
