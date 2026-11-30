import { describe, expect, it } from 'vitest';
import { PoseRecorder, rememberFrame } from '../src/cv/diagnostics/poseRecorder';
import type { RecordedPoseFrame } from '../src/cv/diagnostics/recordingDiagnostics';
import {
  ATHLETICS_RECORDING_SCRIPT,
  RECORDING_SCRIPT_IDENTITIES,
  segmentAt,
} from '../src/cv/diagnostics/recordingScript';
import { pose } from './fixtures/syntheticPose';

const SCRIPT_MS = ATHLETICS_RECORDING_SCRIPT.reduce((total, segment) => total + segment.seconds * 1000, 0);

const frame = (timestampMs: number): RecordedPoseFrame => ({
  snapshot: pose(timestampMs),
  receivedAtMs: timestampMs + 60,
  avatarPose: null,
});

describe('PoseRecorder', () => {
  it('records every guided frame, then reports the end of the athletics script', () => {
    const recorder = new PoseRecorder([], {
      captureMode: 'guided',
      script: ATHLETICS_RECORDING_SCRIPT,
      scriptIdentity: RECORDING_SCRIPT_IDENTITIES.athletics,
    });

    for (let time = 5000; time < 5000 + SCRIPT_MS; time += 100) {
      expect(recorder.push(frame(time))).toBeDefined();
    }

    expect(recorder.push(frame(5000 + SCRIPT_MS))).toBeUndefined();
    expect(recorder.frameCount).toBe(SCRIPT_MS / 100);
    expect(segmentAt(0, ATHLETICS_RECORDING_SCRIPT)?.segment.kind).toBe('warmup');
  });

  it('remembers only the last twenty seconds for a mistake clip', () => {
    const recent: RecordedPoseFrame[] = [];
    for (let time = 0; time <= 60_000; time += 500) rememberFrame(recent, frame(time));

    expect(recent[0]!.snapshot.timestampMs).toBe(40_000);
    expect(recent.at(-1)!.snapshot.timestampMs).toBe(60_000);
  });
});
