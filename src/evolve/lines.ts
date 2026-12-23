import { closeSync, existsSync, openSync, readSync } from 'node:fs';

/** Yields complete lines without loading the file: a night's lineage log is larger than Node's longest string. */
export function* readLines(path: string, chunk = 1 << 22): Generator<string> {
  if (!existsSync(path)) return;
  const fd = openSync(path, 'r');
  const decoder = new TextDecoder();
  const buf = Buffer.alloc(chunk);
  let rest = '';
  try {
    for (let n = readSync(fd, buf); n > 0; n = readSync(fd, buf)) {
      const parts = (rest + decoder.decode(buf.subarray(0, n), { stream: true })).split('\n');
      rest = parts.pop()!;
      yield* parts;
    }
    if (rest) yield rest;
  } finally {
    closeSync(fd);
  }
}

export function parse<T>(line: string): T | null {
  try {
    return JSON.parse(line) as T;
  } catch {
    return null; // a line cut short by a kill
  }
}
