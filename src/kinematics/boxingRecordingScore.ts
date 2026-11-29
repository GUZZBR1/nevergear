import type { Hand } from '@nevergear/spatial-core';

export type PunchSequenceResult = 'expected' | 'wrong-hand' | 'extra';

export interface PunchConfirmationTime {
  hand: Hand;
  timestampMs: number;
  peakTimestampMs?: number;
}

export type ScoredPunch<T extends PunchConfirmationTime> = T & {
  matchesExpectedHand: boolean;
  sequenceResult: PunchSequenceResult;
};

/** Matches a cue against physical punch order, which can differ from callback confirmation order. */
export function scorePunchSequence<T extends PunchConfirmationTime>(
  expectedHands: readonly Hand[],
  confirmations: readonly T[],
): { punches: ScoredPunch<T>[]; nextExpectedHandIndex: number } {
  const ordered = confirmations
    .map((confirmation, index) => ({ confirmation, index }))
    .sort((a, b) => {
      const aAt = a.confirmation.peakTimestampMs ?? a.confirmation.timestampMs;
      const bAt = b.confirmation.peakTimestampMs ?? b.confirmation.timestampMs;
      return aAt - bAt || a.index - b.index;
    });

  let nextExpectedHandIndex = 0;
  const punches = ordered.map(({ confirmation }) => {
    if (expectedHands.length === 0) {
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

  return { punches, nextExpectedHandIndex };
}
