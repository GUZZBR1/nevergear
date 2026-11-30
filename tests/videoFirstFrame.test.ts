// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { waitForFirstFrame } from '../src/ui/videoFirstFrame';

function videoWith(readyState: number): HTMLVideoElement {
  const video = document.createElement('video');
  Object.defineProperty(video, 'readyState', { configurable: true, value: readyState });
  return video;
}

let originalHaveCurrentData: PropertyDescriptor | undefined;

beforeEach(() => {
  vi.useFakeTimers();
  // happy-dom does not implement the HTMLMediaElement readiness constants.
  originalHaveCurrentData = Object.getOwnPropertyDescriptor(HTMLMediaElement, 'HAVE_CURRENT_DATA');
  Object.defineProperty(HTMLMediaElement, 'HAVE_CURRENT_DATA', { configurable: true, value: 2 });
});

afterEach(() => {
  vi.useRealTimers();
  if (originalHaveCurrentData) Object.defineProperty(HTMLMediaElement, 'HAVE_CURRENT_DATA', originalHaveCurrentData);
  else Reflect.deleteProperty(HTMLMediaElement, 'HAVE_CURRENT_DATA');
  originalHaveCurrentData = undefined;
});

describe('waitForFirstFrame', () => {
  it('resolves immediately when the video already has data, without arming a timer', async () => {
    const video = videoWith(2);
    await expect(waitForFirstFrame(video, 10_000)).resolves.toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not settle before the timeout elapses, then rejects', async () => {
    const video = videoWith(0);
    const wait = waitForFirstFrame(video, 10_000);
    const assertion = expect(wait).rejects.toThrow('A câmera não respondeu em 10 segundos.');
    let settled = false;
    void wait.then(
      () => {
        settled = true;
      },
      () => {
        settled = true;
      },
    );

    await vi.advanceTimersByTimeAsync(9_999);
    expect(settled).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    expect(settled).toBe(true);
    await assertion;
    expect(vi.getTimerCount()).toBe(0);
  });

  it('resolves on loadeddata before the timeout and cleans up the timer', async () => {
    const video = videoWith(0);
    const wait = waitForFirstFrame(video, 10_000);
    expect(vi.getTimerCount()).toBe(1);

    await vi.advanceTimersByTimeAsync(5_000);
    video.dispatchEvent(new Event('loadeddata'));
    await expect(wait).resolves.toBeUndefined();

    // The timeout is gone: advancing past it cannot reject the settled wait.
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(10_000);
    await expect(wait).resolves.toBeUndefined();
  });

  it('resolves on emptied, as a stream that lost its frames is done waiting', async () => {
    const video = videoWith(0);
    const wait = waitForFirstFrame(video, 10_000);
    video.dispatchEvent(new Event('emptied'));
    await expect(wait).resolves.toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not reject a second time when the stream recovers after the timeout', async () => {
    const video = videoWith(0);
    const wait = waitForFirstFrame(video, 10_000);
    const assertion = expect(wait).rejects.toThrow('A câmera não respondeu em 10 segundos.');
    await vi.advanceTimersByTimeAsync(10_000);
    await assertion;

    // The listeners went with the timeout: a late loadeddata is nobody's business anymore.
    video.dispatchEvent(new Event('loadeddata'));
    await vi.advanceTimersByTimeAsync(1_000);
    expect(vi.getTimerCount()).toBe(0);
  });
});
