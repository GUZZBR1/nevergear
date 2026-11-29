import type { AvatarPose, PoseSnapshot } from '../protocol';

export const RECORDING_DIAGNOSTICS_VERSION = 1 as const;

export type RecordingCaptureMode = 'guided' | 'rolling';

export interface RecordingScriptIdentity {
  id: string;
  version: number;
}

export interface RecordedPoseFrame {
  snapshot: PoseSnapshot;
  /** Monotonic time when the pose callback began. Null is used for non-diagnostic snapshots. */
  receivedAtMs: number | null;
  /** Exact, unpredicted avatar pose derived from this snapshot. */
  avatarPose: AvatarPose | null;
}

export interface RecordedAvatarSample {
  sequence: number;
  captureAtMs: number;
  receivedAtMs: number | null;
  avatarPose: AvatarPose | null;
}

export interface RecordingDiagnostics {
  schemaVersion: typeof RECORDING_DIAGNOSTICS_VERSION;
  captureMode: RecordingCaptureMode;
  script?: RecordingScriptIdentity;
  buildRevision: string | null;
  avatarSamples?: readonly RecordedAvatarSample[];
}

export interface UnknownRecordingDiagnostics {
  captureMode: 'unknown';
  script?: undefined;
  buildRevision?: undefined;
  avatarSamples?: undefined;
}

export type ParsedRecordingDiagnostics = RecordingDiagnostics | UnknownRecordingDiagnostics;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function assertFinite(value: unknown, label: string): asserts value is number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new TypeError(`${label} must be finite.`);
}

function parseArmPose(value: unknown, label: string): NonNullable<AvatarPose['left']> {
  if (!isRecord(value)) throw new TypeError(`${label} must be an object.`);
  for (const key of ['raise', 'side', 'extend01'] as const) assertFinite(value[key], `${label}.${key}`);
  if (value.confidence01 !== undefined) {
    assertFinite(value.confidence01, `${label}.confidence01`);
    if (value.confidence01 < 0 || value.confidence01 > 1)
      throw new RangeError(`${label}.confidence01 must be between 0 and 1.`);
  }
  return {
    raise: value.raise as number,
    side: value.side as number,
    extend01: value.extend01 as number,
    ...(value.confidence01 === undefined ? {} : { confidence01: value.confidence01 as number }),
  };
}

function parseAvatarPose(value: unknown, label: string): AvatarPose | null {
  if (value === null) return null;
  if (!isRecord(value)) throw new TypeError(`${label} must be an object or null.`);
  assertFinite(value.lean, `${label}.lean`);
  assertFinite(value.drop01, `${label}.drop01`);
  return {
    lean: value.lean,
    drop01: value.drop01,
    ...(value.left === undefined ? {} : { left: parseArmPose(value.left, `${label}.left`) }),
    ...(value.right === undefined ? {} : { right: parseArmPose(value.right, `${label}.right`) }),
  };
}

/** Copies the camera result and its derived pose so buffers cannot alias mutable worker data. */
export function copyRecordedPoseFrame(frame: RecordedPoseFrame): RecordedPoseFrame {
  if (frame.receivedAtMs !== null) assertFinite(frame.receivedAtMs, 'receivedAtMs');
  return {
    snapshot: {
      ...frame.snapshot,
      landmarks: frame.snapshot.landmarks.map((point) => ({ ...point })),
      worldLandmarks: frame.snapshot.worldLandmarks.map((point) => ({ ...point })),
    },
    receivedAtMs: frame.receivedAtMs,
    avatarPose: parseAvatarPose(frame.avatarPose, 'avatarPose'),
  };
}

/** Legacy recordings intentionally resolve to unknown instead of inferring from the file name. */
export function parseRecordingDiagnostics(
  value: unknown,
  frames: readonly { snapshot: PoseSnapshot }[],
): ParsedRecordingDiagnostics {
  if (value === undefined) return { captureMode: 'unknown' };
  if (!isRecord(value)) throw new TypeError('Recording diagnostics must be an object.');
  if (value.schemaVersion !== RECORDING_DIAGNOSTICS_VERSION) {
    throw new RangeError(`Unsupported recording diagnostics schema: ${String(value.schemaVersion)}.`);
  }
  if (value.captureMode !== 'guided' && value.captureMode !== 'rolling') {
    throw new TypeError('Recording diagnostics captureMode must be guided or rolling.');
  }

  let script: RecordingScriptIdentity | undefined;
  if (value.script !== undefined) {
    if (!isRecord(value.script) || typeof value.script.id !== 'string' || !value.script.id) {
      throw new TypeError('Recording diagnostics script identity is invalid.');
    }
    if (!Number.isInteger(value.script.version) || (value.script.version as number) < 1) {
      throw new RangeError('Recording diagnostics script version must be a positive integer.');
    }
    script = { id: value.script.id, version: value.script.version as number };
  }
  if (value.captureMode === 'guided' && !script) throw new TypeError('Guided recordings require a script identity.');
  const buildRevision = value.buildRevision;
  if (buildRevision !== null && typeof buildRevision !== 'string') {
    throw new TypeError('Recording diagnostics buildRevision must be a string or null.');
  }

  let avatarSamples: RecordedAvatarSample[] | undefined;
  if (value.avatarSamples !== undefined) {
    if (!Array.isArray(value.avatarSamples) || value.avatarSamples.length !== frames.length) {
      throw new RangeError('Recording diagnostics avatarSamples must align with every pose frame.');
    }
    avatarSamples = value.avatarSamples.map((sample, index) => {
      if (!isRecord(sample) || sample.sequence !== index) {
        throw new RangeError(`Avatar sample ${index} must have sequence ${index}.`);
      }
      assertFinite(sample.captureAtMs, `avatarSamples[${index}].captureAtMs`);
      if (sample.captureAtMs !== frames[index]!.snapshot.timestampMs) {
        throw new RangeError(`Avatar sample ${index} does not match its pose timestamp.`);
      }
      if (sample.receivedAtMs !== null) assertFinite(sample.receivedAtMs, `avatarSamples[${index}].receivedAtMs`);
      return {
        sequence: index,
        captureAtMs: sample.captureAtMs,
        receivedAtMs: sample.receivedAtMs as number | null,
        avatarPose: parseAvatarPose(sample.avatarPose, `avatarSamples[${index}].avatarPose`),
      };
    });
  }
  return {
    schemaVersion: RECORDING_DIAGNOSTICS_VERSION,
    captureMode: value.captureMode,
    ...(script ? { script } : {}),
    buildRevision,
    ...(avatarSamples ? { avatarSamples } : {}),
  };
}

export function matchesGuidedScript(diagnostics: ParsedRecordingDiagnostics, id: string, version: number): boolean {
  return (
    diagnostics.captureMode === 'guided' && diagnostics.script?.id === id && diagnostics.script.version === version
  );
}
