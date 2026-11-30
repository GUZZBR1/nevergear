// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { afterArrival } from '../src/lib/arrival';

const flushMutations = () => new Promise<void>((resolve) => queueMicrotask(resolve));

describe('afterArrival', () => {
  afterEach(() => {
    document.body.className = '';
  });

  it('runs immediately outside the arena return transition', () => {
    const run = vi.fn();
    afterArrival(run);
    expect(run).toHaveBeenCalledOnce();
  });

  it('waits for the arrival class to be removed before running', async () => {
    document.body.classList.add('is-arriving');
    const run = vi.fn();
    afterArrival(run);
    expect(run).not.toHaveBeenCalled();

    document.body.classList.remove('is-arriving');
    await flushMutations();
    await flushMutations();

    expect(run).toHaveBeenCalledOnce();
  });

  it('cancellation prevents the delayed run', async () => {
    document.body.classList.add('is-arriving');
    const run = vi.fn();
    const cancel = afterArrival(run);
    cancel();

    document.body.classList.remove('is-arriving');
    await flushMutations();
    await flushMutations();

    expect(run).not.toHaveBeenCalled();
  });
});
