import type { Hand } from '@nevergear/spatial-core';

export type PunchSequenceResult = 'expected' | 'wrong-hand' | 'extra' | 'false-positive';

export interface PunchConfirmationTime {
  hand: Hand;
  timestampMs: number;
  peakTimestampMs?: number;
}

export type ScoredPunch<T extends PunchConfirmationTime> = T & {
  matchesExpectedHand: boolean;
  sequenceResult: PunchSequenceResult;
};

export interface PunchSequenceScore<T extends PunchConfirmationTime> {
  punches: ScoredPunch<T>[];
  nextExpectedHandIndex: number;
  /** Confirmations credited toward the cue, including cues that allow either hand. */
  expectedSequenceConfirmations: number;
  /** Hand matches only; cues without an expected hand contribute zero. */
  correctHandConfirmations: number;
}

/** Scores physical peak order against the expected hand sequence or repetition count. */
export function scorePunchSequence<T extends PunchConfirmationTime>(
  expectedHands: readonly Hand[],
  expectedReps: number,
  confirmations: readonly T[],
): PunchSequenceScore<T> {
  const ordered = confirmations
    .map((confirmation, index) => ({ confirmation, index }))
    .sort((a, b) => {
      const aAt = a.confirmation.peakTimestampMs ?? a.confirmation.timestampMs;
      const bAt = b.confirmation.peakTimestampMs ?? b.confirmation.timestampMs;
      return aAt - bAt || a.index - b.index;
    });

  let nextExpectedHandIndex = 0;
  let expectedUnspecifiedHandReps = 0;
  const punches = ordered.map(({ confirmation }) => {
    if (expectedHands.length === 0) {
      if (expectedReps === 0) {
        return { ...confirmation, matchesExpectedHand: false, sequenceResult: 'false-positive' as const };
      }
      if (expectedUnspecifiedHandReps >= expectedReps) {
        return { ...confirmation, matchesExpectedHand: true, sequenceResult: 'extra' as const };
      }
      expectedUnspecifiedHandReps += 1;
      return { ...confirmation, matchesExpectedHand: true, sequenceResult: 'expected' as const };
    }

    const expectedHand = expectedHands[nextExpectedHandIndex];
    if (expectedHand === confirmation.hand) {
      nextExpectedHandIndex += 1;
      return { ...confirmation, matchesExpectedHand: true, sequenceResult: 'expected' as const };
    }

    if (expectedHand === undefined && expectedHands.includes(confirmation.hand)) {
      return { ...confirmation, matchesExpectedHand: true, sequenceResult: 'extra' as const };
    }

    return { ...confirmation, matchesExpectedHand: false, sequenceResult: 'wrong-hand' as const };
  });

  const expectedSequenceConfirmations = punches.filter(({ sequenceResult }) => sequenceResult === 'expected').length;
  return {
    punches,
    nextExpectedHandIndex,
    expectedSequenceConfirmations,
    correctHandConfirmations: expectedHands.length > 0 ? expectedSequenceConfirmations : 0,
  };
}
