/**
 * The first frame of a camera stream normally arrives within milliseconds of play(), but a
 * stalled stream or a browser that never fires `loadeddata` would otherwise wait forever and
 * the player would be stuck with no error. Ten seconds is far past any healthy start and
 * matches the order of the other camera-path timeouts, which allow 30 for a model download.
 */
export const CAMERA_FIRST_FRAME_TIMEOUT_MS = 10_000;

/**
 * Settles exactly once — on the first frame, on the stream emptying, or on the timeout
 * rejecting — and whichever way it settles, the listeners and the timer go with it, so a
 * stream that recovers late cannot reject a wait that already resolved.
 */
export function waitForFirstFrame(video: HTMLVideoElement, timeoutMs: number): Promise<void> {
  if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    const settle = (finish: () => void) => {
      window.clearTimeout(timer);
      video.removeEventListener('loadeddata', onFirstFrame);
      video.removeEventListener('emptied', onFirstFrame);
      finish();
    };
    const onFirstFrame = () => settle(resolve);
    const timer = window.setTimeout(
      () => settle(() => reject(new Error(`A câmera não respondeu em ${timeoutMs / 1000} segundos.`))),
      timeoutMs,
    );
    video.addEventListener('loadeddata', onFirstFrame, { once: true });
    video.addEventListener('emptied', onFirstFrame, { once: true });
  });
}
