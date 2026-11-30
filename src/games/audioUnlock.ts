import type { ProceduralAudio } from './audio';

const TRUSTED_GESTURE_EVENTS = ['pointerdown', 'keydown', 'touchstart'] as const;

/**
 * Browsers only start or resume an AudioContext during a trusted user gesture, and the arena
 * produces almost none: the splash opens on a timer and every menu is driven by the hand
 * cursor, so the gesture-less unlock at camera start leaves the context suspended forever.
 * Any real click, key or touch is the one chance audio gets — retry the unlock on each until
 * the context runs, then stop listening. When no unlock ran before the first gesture, calling
 * it inside the gesture still creates the context within the activation. Returns the cleanup.
 */
export function retryAudioUnlockOnGestures(audio: ProceduralAudio, target: EventTarget): () => void {
  let attached = true;
  const detach = () => {
    if (!attached) return;
    attached = false;
    for (const type of TRUSTED_GESTURE_EVENTS) target.removeEventListener(type, retry, { capture: true });
  };
  const retry = () => {
    void audio.unlock().then((running) => {
      if (running) detach();
    });
  };
  for (const type of TRUSTED_GESTURE_EVENTS) target.addEventListener(type, retry, { capture: true });
  return detach;
}
