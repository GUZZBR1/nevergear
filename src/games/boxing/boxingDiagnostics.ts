import type { Hand, PunchRejectionReason } from '../../cv/protocol';
import type { BoxingOpening } from './boxingRules';

export type BoxingPunchSource = 'camera' | 'keyboard';

interface BoxingPunchDiagnosticBase {
  /** Monotonic time at which this game decision was observed. */
  observedAtMs: number;
  actionId: number | null;
  hand: Hand;
  source: BoxingPunchSource;
  /** Pose capture time, or key press time for keyboard punches. */
  captureAtMs: number;
  onsetCaptureAtMs?: number;
  peakCaptureAtMs?: number;
}

export type BoxingDiagnosticEvent =
  | (BoxingPunchDiagnosticBase & {
      type: 'start';
      accepted: boolean;
      reason?: 'before-start' | 'stale' | 'duplicate' | 'inactive';
    })
  | (BoxingPunchDiagnosticBase & {
      type: 'rejection';
      accepted: boolean;
      reason: PunchRejectionReason;
    })
  | (BoxingPunchDiagnosticBase & {
      type: 'queued';
      queue: 'opponent-impact' | 'round-bell';
    })
  | (BoxingPunchDiagnosticBase & {
      type: 'ignored';
      reason: 'before-start' | 'stale' | 'inactive' | 'match-over';
    })
  | (BoxingPunchDiagnosticBase & {
      type: 'verdict';
      outcome: 'hit' | 'blocked' | 'evaded' | 'out-of-range' | 'ignored';
      reason?: 'opponent-guard' | 'opponent-footwork' | 'outside-range' | 'match-over';
      fightAtMs: number;
      power01: number;
      damage: number;
      opening?: BoxingOpening;
      opponentPhase?: 'guard' | 'windup' | 'recover';
      counter: boolean;
    })
  | (BoxingPunchDiagnosticBase & {
      type: 'impact';
      outcome: 'hit' | 'blocked';
      fightAtMs: number;
    });
