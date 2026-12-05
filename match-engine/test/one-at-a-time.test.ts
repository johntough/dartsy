import { describe, expect, it } from 'vitest';
import { oneAtATime } from '../local/one-at-a-time';

describe('oneAtATime', () => {
  it('never runs two tasks at once, and runs them in call order', async () => {
    const run = oneAtATime();
    let running = 0;
    let maxRunning = 0;
    const order: number[] = [];
    const task = (n: number, ms: number) => async () => {
      running++;
      maxRunning = Math.max(maxRunning, running);
      await new Promise((resolve) => setTimeout(resolve, ms));
      order.push(n);
      running--;
      return n;
    };

    const results = await Promise.all([run(task(1, 20)), run(task(2, 1)), run(task(3, 5))]);

    expect(results).toEqual([1, 2, 3]);
    expect(order).toEqual([1, 2, 3]);
    expect(maxRunning).toBe(1);
  });

  it('keeps going after a task fails, and passes the failure to its caller', async () => {
    const run = oneAtATime();

    const failed = run(async () => {
      throw new Error('boom');
    });
    const next = run(async () => 'ok');

    await expect(failed).rejects.toThrow('boom');
    await expect(next).resolves.toBe('ok');
  });
});
