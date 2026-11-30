// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { downloadRecording, PoseRecorder } from '../src/cv/diagnostics/poseRecorder';
import { POSE_MODEL_SHA8 } from '../src/lib/mediapipe';
import { pose } from './fixtures/syntheticPose';

const flushMacrotask = () => new Promise((resolve) => window.setTimeout(resolve, 0));

describe('downloadRecording', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('defers blob URL revocation past the click task so the download is not cancelled', async () => {
    const recorder = new PoseRecorder(
      [{ snapshot: pose(1000), receivedAtMs: 1070, avatarPose: null }],
      { captureMode: 'rolling' },
    );
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve({
          text: () => Promise.resolve(`${'a'.repeat(64)}  pose_landmarker_lite.${POSE_MODEL_SHA8}.task`),
        }),
      ),
    );
    const createdUrls: string[] = [];
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => {
      const url = `blob:mock-${createdUrls.length}`;
      createdUrls.push(url);
      return url;
    });
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const clicks: HTMLAnchorElement[] = [];
    const originalClick = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function click(this: HTMLAnchorElement) {
      clicks.push(this);
    };

    try {
      await downloadRecording(recorder, 'CPU');

      expect(clicks).toHaveLength(1);
      expect(clicks[0]!.download).toMatch(/^running-CPU-\d+\.json$/);
      // Firefox/Safari cancel a download whose blob URL dies in the click task, so the revocation
      // must not have happened yet — it fires one macrotask later, ordered before this flush.
      expect(revoke).not.toHaveBeenCalled();

      await flushMacrotask();
      expect(revoke).toHaveBeenCalledTimes(1);
      expect(revoke).toHaveBeenCalledWith(createdUrls[0]);
      expect(clicks[0]!.isConnected).toBe(false);
    } finally {
      HTMLAnchorElement.prototype.click = originalClick;
    }
  });
});
