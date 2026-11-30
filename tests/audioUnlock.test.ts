import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProceduralAudio } from '../src/games/audio';
import { retryAudioUnlockOnGestures } from '../src/games/audioUnlock';

/**
 * Models the browser autoplay policy: resume() only transitions the context to running while
 * a trusted user activation is available. Without activation it either resolves with the state
 * untouched or never settles at all — both happen in the wild, and the unlock must survive each.
 */
class PolicyAudioContext {
  static instances: PolicyAudioContext[] = [];
  static activation = false;
  static hangWithoutActivation = false;

  state = 'suspended';
  resumeCalls = 0;

  constructor() {
    PolicyAudioContext.instances.push(this);
  }

  resume(): Promise<void> {
    this.resumeCalls += 1;
    if (PolicyAudioContext.activation) {
      this.state = 'running';
      return Promise.resolve();
    }
    if (PolicyAudioContext.hangWithoutActivation) return new Promise<void>(() => {});
    return Promise.resolve();
  }

  close(): Promise<void> {
    this.state = 'closed';
    return Promise.resolve();
  }
}

async function flushMicrotasks(): Promise<void> {
  for (let index = 0; index < 10; index += 1) await Promise.resolve();
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  PolicyAudioContext.instances.length = 0;
  PolicyAudioContext.activation = false;
  PolicyAudioContext.hangWithoutActivation = false;
});

describe('retryAudioUnlockOnGestures', () => {
  it.each(['pointerdown', 'keydown', 'touchstart'])(
    'resumes the audio context on the first trusted %s after a gesture-less unlock failed',
    async (type) => {
      vi.stubGlobal('AudioContext', PolicyAudioContext);
      const audio = new ProceduralAudio();
      const unlockSpy = vi.spyOn(audio, 'unlock');

      // The splash opens on a timer: the arena's first unlock runs without user activation
      // and the context stays suspended — the hand-driven player never clicks anything.
      expect(await audio.unlock()).toBe(false);
      const context = PolicyAudioContext.instances[0]!;
      expect(context.state).toBe('suspended');
      expect(context.resumeCalls).toBe(1);

      const target = new EventTarget();
      retryAudioUnlockOnGestures(audio, target);

      // A real click or key press is a trusted activation: the retry resumes the same context.
      PolicyAudioContext.activation = true;
      target.dispatchEvent(new Event(type));
      await flushMicrotasks();

      expect(context.state).toBe('running');
      expect(context.resumeCalls).toBe(2);

      // Once running, the listeners are gone: further gestures never touch the audio again.
      const callsWhenRunning = unlockSpy.mock.calls.length;
      target.dispatchEvent(new Event(type));
      target.dispatchEvent(new Event('pointerdown'));
      await flushMicrotasks();
      expect(unlockSpy.mock.calls.length).toBe(callsWhenRunning);
      audio.dispose();
    },
  );

  it('recovers even when the gesture-less resume() promise never settles', async () => {
    vi.stubGlobal('AudioContext', PolicyAudioContext);
    PolicyAudioContext.hangWithoutActivation = true;
    const audio = new ProceduralAudio();

    // Awaiting this unlock would hang forever, which is exactly what the browser does to the arena.
    void audio.unlock();
    await flushMicrotasks();
    const context = PolicyAudioContext.instances[0]!;
    expect(context.state).toBe('suspended');
    expect(context.resumeCalls).toBe(1);

    const target = new EventTarget();
    retryAudioUnlockOnGestures(audio, target);

    PolicyAudioContext.activation = true;
    target.dispatchEvent(new Event('pointerdown'));
    await flushMicrotasks();

    expect(context.state).toBe('running');
    expect(context.resumeCalls).toBe(2);
    audio.dispose();
  });

  it('creates the context inside the first gesture when no unlock ran before it', async () => {
    vi.stubGlobal('AudioContext', PolicyAudioContext);
    const audio = new ProceduralAudio();
    const target = new EventTarget();
    retryAudioUnlockOnGestures(audio, target);

    PolicyAudioContext.activation = true;
    target.dispatchEvent(new Event('pointerdown'));
    await flushMicrotasks();

    expect(PolicyAudioContext.instances).toHaveLength(1);
    expect(PolicyAudioContext.instances[0]!.state).toBe('running');
    audio.dispose();
  });

  it('keeps retrying while gestures arrive without activation and stops once one succeeds', async () => {
    vi.stubGlobal('AudioContext', PolicyAudioContext);
    const audio = new ProceduralAudio();
    const target = new EventTarget();
    retryAudioUnlockOnGestures(audio, target);

    // Untrusted or activation-less gestures retry but cannot start the context.
    target.dispatchEvent(new Event('pointerdown'));
    await flushMicrotasks();
    const context = PolicyAudioContext.instances[0]!;
    expect(context.state).toBe('suspended');
    expect(context.resumeCalls).toBe(1);

    target.dispatchEvent(new Event('keydown'));
    await flushMicrotasks();
    expect(context.state).toBe('suspended');
    expect(context.resumeCalls).toBe(2);

    PolicyAudioContext.activation = true;
    target.dispatchEvent(new Event('touchstart'));
    await flushMicrotasks();
    expect(context.state).toBe('running');
    expect(context.resumeCalls).toBe(3);
    audio.dispose();
  });

  it('does not unlock after the cleanup runs', async () => {
    vi.stubGlobal('AudioContext', PolicyAudioContext);
    const audio = new ProceduralAudio();
    const unlockSpy = vi.spyOn(audio, 'unlock');
    const target = new EventTarget();
    const detach = retryAudioUnlockOnGestures(audio, target);

    detach();
    PolicyAudioContext.activation = true;
    target.dispatchEvent(new Event('pointerdown'));
    await flushMicrotasks();

    expect(unlockSpy).not.toHaveBeenCalled();
    expect(PolicyAudioContext.instances).toHaveLength(0);
    audio.dispose();
  });
});
