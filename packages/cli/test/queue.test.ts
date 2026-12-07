import { describe, expect, it } from 'vitest';
import { createRunQueue } from '../src/queue.js';

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

describe('createRunQueue', () => {
  it('never overlaps runs and collapses queued requests into the latest one', async () => {
    const gates = [deferred(), deferred(), deferred()];
    const started: string[] = [];
    let active = 0;
    let maxActive = 0;
    const enqueue = createRunQueue(async (name: string) => {
      active++;
      maxActive = Math.max(maxActive, active);
      started.push(name);
      await gates[started.length - 1]!.promise;
      active--;
    });

    const all = [enqueue('a'), enqueue('b'), enqueue('c'), enqueue('d')];
    await Promise.resolve();
    expect(started).toEqual(['a']);

    gates[0]!.resolve();
    await new Promise<void>((r) => {
      setTimeout(r, 0);
    });
    expect(started).toEqual(['a', 'd']); // b and c were superseded by d

    gates[1]!.resolve();
    await Promise.all(all);
    expect(started).toEqual(['a', 'd']);
    expect(maxActive).toBe(1);
  });

  it('keeps going after a failed run and accepts new work afterward', async () => {
    const seen: string[] = [];
    const enqueue = createRunQueue((name: string) => {
      seen.push(name);
      return name === 'boom' ? Promise.reject(new Error('boom')) : Promise.resolve();
    });
    await enqueue('boom');
    await enqueue('ok');
    expect(seen).toEqual(['boom', 'ok']);
  });
});
