import { parsePoseRecording } from '@nevergear/spatial-core';
import { describe, expect, it } from 'vitest';
import { PoseRecorder } from '../src/cv/diagnostics/poseRecorder';
import {
  matchesGuidedScript,
  parseRecordingDiagnostics,
  type RecordedPoseFrame,
} from '../src/cv/diagnostics/recordingDiagnostics';
import { BOXING_ARMS_SCRIPT, RECORDING_SCRIPT_IDENTITIES } from '../src/cv/diagnostics/recordingScript';
import { pose } from './fixtures/syntheticPose';

const arm = { raise: 0.4, side: -0.2, extend01: 0.7, confidence01: 0.82 };
const frame = (timestampMs: number): RecordedPoseFrame => ({
  snapshot: pose(timestampMs),
  receivedAtMs: timestampMs + 64,
  avatarPose: { lean: 0.1, drop01: 0, left: { ...arm } },
});

describe('recording diagnostics sidecar', () => {
  it('round trips rolling mode, timing and a frame-aligned avatar sample', () => {
    const text = new PoseRecorder([frame(100), frame(164)], {
      captureMode: 'rolling',
      buildRevision: 'test-build',
    }).serialize('CPU', 'a'.repeat(64));
    const raw = JSON.parse(text) as { diagnostics: unknown; delaysMs: number[] };
    const recording = parsePoseRecording(text);
    const diagnostics = parseRecordingDiagnostics(raw.diagnostics, recording.frames);

    expect(diagnostics.captureMode).toBe('rolling');
    expect(diagnostics.buildRevision).toBe('test-build');
    expect(raw.delaysMs).toEqual([64, 64]);
    expect(diagnostics.avatarSamples).toMatchObject([
      { sequence: 0, captureAtMs: 100, receivedAtMs: 164, avatarPose: { left: { confidence01: 0.82 } } },
      { sequence: 1, captureAtMs: 164, receivedAtMs: 228 },
    ]);
    expect(matchesGuidedScript(diagnostics, 'boxing-arms', 1)).toBe(false);
  });

  it('marks legacy and snapshot-only files as unknown', () => {
    const text = new PoseRecorder([frame(100)], { captureMode: 'unknown' }).serialize('CPU', 'a'.repeat(64));
    const raw = JSON.parse(text) as { diagnostics?: unknown };
    const recording = parsePoseRecording(text);
    expect(raw.diagnostics).toBeUndefined();
    expect(parseRecordingDiagnostics(raw.diagnostics, recording.frames)).toEqual({ captureMode: 'unknown' });
  });

  it('requires an exact guided script identity before scoring', () => {
    const text = new PoseRecorder([frame(100)], {
      captureMode: 'guided',
      scriptIdentity: RECORDING_SCRIPT_IDENTITIES.boxingArms,
      script: BOXING_ARMS_SCRIPT,
    }).serialize('CPU', 'a'.repeat(64));
    const raw = JSON.parse(text) as { diagnostics: unknown };
    const recording = parsePoseRecording(text);
    const diagnostics = parseRecordingDiagnostics(raw.diagnostics, recording.frames);
    expect(matchesGuidedScript(diagnostics, 'boxing-arms', 1)).toBe(true);
    expect(matchesGuidedScript(diagnostics, 'boxing-arms', 2)).toBe(false);
  });

  it('rejects missing guided identity, misaligned times and unsupported schemas', () => {
    expect(() => new PoseRecorder([frame(100)], { captureMode: 'guided' })).toThrow(/script and identity/);
    const text = new PoseRecorder([frame(100)], { captureMode: 'rolling' }).serialize('CPU', 'a'.repeat(64));
    const raw = JSON.parse(text) as {
      diagnostics: Record<string, unknown> & { avatarSamples: Array<{ captureAtMs: number }> };
    };
    const recording = parsePoseRecording(text);
    raw.diagnostics.avatarSamples[0]!.captureAtMs += 1;
    expect(() => parseRecordingDiagnostics(raw.diagnostics, recording.frames)).toThrow(/timestamp/);
    raw.diagnostics.schemaVersion = 99;
    expect(() => parseRecordingDiagnostics(raw.diagnostics, recording.frames)).toThrow(/schema/);
  });

  it('copies pose objects when frames enter the recorder', () => {
    const input = frame(100);
    const recorder = new PoseRecorder([input], { captureMode: 'rolling' });
    input.avatarPose!.left!.raise = -1;
    const raw = JSON.parse(recorder.serialize('CPU', 'a'.repeat(64))) as {
      diagnostics: { avatarSamples: Array<{ avatarPose: { left: { raise: number } } }> };
    };
    expect(raw.diagnostics.avatarSamples[0]!.avatarPose.left.raise).toBe(0.4);
  });
});
