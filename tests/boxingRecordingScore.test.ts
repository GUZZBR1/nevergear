import { describe, expect, it } from 'vitest';
import { scorePunchCueClassification, scorePunchSequence } from '../src/kinematics/boxingRecordingScore';

describe('guided boxing punch scoring', () => {
  it('scores one-two punches by their unrounded peak time, not callback order', () => {
    const result = scorePunchSequence(
      ['left', 'right'],
      2,
      [
        { hand: 'right' as const, timestampMs: 370, peakTimestampMs: 300.4 },
        { hand: 'left' as const, timestampMs: 400, peakTimestampMs: 100.2 },
      ],
    );

    expect(result.punches.map(({ hand, sequenceResult }) => [hand, sequenceResult])).toEqual([
      ['left', 'expected'],
      ['right', 'expected'],
    ]);
    expect(result.nextExpectedHandIndex).toBe(2);
    expect(result.expectedSequenceConfirmations).toBe(2);
    expect(result.correctHandConfirmations).toBe(2);
  });

  it('counts a repeated requested hand as extra and a different hand as wrong', () => {
    const result = scorePunchSequence(
      ['left'],
      1,
      [
        { hand: 'left' as const, timestampMs: 100 },
        { hand: 'left' as const, timestampMs: 200 },
        { hand: 'right' as const, timestampMs: 300 },
      ],
    );

    expect(
      result.punches.map(({ sequenceResult, matchesExpectedHand }) => [sequenceResult, matchesExpectedHand]),
    ).toEqual([
      ['expected', true],
      ['extra', true],
      ['wrong-hand', false],
    ]);
    expect(result.nextExpectedHandIndex).toBe(1);
  });

  it('keeps an out-of-order one-two incomplete until the requested next hand arrives', () => {
    const result = scorePunchSequence(
      ['left', 'right'],
      2,
      [
        { hand: 'right' as const, timestampMs: 100 },
        { hand: 'left' as const, timestampMs: 300 },
      ],
    );

    expect(result.punches.map(({ sequenceResult }) => sequenceResult)).toEqual(['wrong-hand', 'expected']);
    expect(result.nextExpectedHandIndex).toBe(1);
  });

  it('counts confirmations beyond the requested reps when the cue allows either hand', () => {
    const result = scorePunchSequence(
      [],
      1,
      [
        { hand: 'left' as const, timestampMs: 100 },
        { hand: 'right' as const, timestampMs: 200 },
      ],
    );

    expect(result.punches.map(({ sequenceResult, matchesExpectedHand }) => [sequenceResult, matchesExpectedHand])).toEqual([
      ['expected', true],
      ['extra', true],
    ]);
    expect(result.expectedSequenceConfirmations).toBe(1);
    expect(result.correctHandConfirmations).toBe(0);
  });

  it('marks confirmations in a no-punch window as false positives', () => {
    const result = scorePunchSequence(
      [],
      0,
      [{ hand: 'left' as const, timestampMs: 100 }],
    );

    expect(result.punches.map(({ sequenceResult, matchesExpectedHand }) => [sequenceResult, matchesExpectedHand])).toEqual([
      ['false-positive', false],
    ]);
    expect(result.expectedSequenceConfirmations).toBe(0);
    expect(result.correctHandConfirmations).toBe(0);
  });

  it('separates hook sequence credit from uppercut classification', () => {
    const sequence = scorePunchSequence(
      [],
      1,
      [{ hand: 'left' as const, timestampMs: 100, kind: 'uppercut' as const, target: 'head' as const }],
    );

    expect(sequence.expectedSequenceConfirmations).toBe(1);
    expect(scorePunchCueClassification('hook', sequence.punches)).toEqual({
      criterion: 'punch-kind',
      expected: 'hook',
      matchingConfirmations: 0,
      mismatchedConfirmations: 1,
    });
  });

  it.each([
    ['jab', 'straight'],
    ['cross', 'straight'],
    ['hook', 'hook'],
    ['uppercut', 'uppercut'],
  ] as const)('checks the %s cue against detected %s punches', (cue, kind) => {
    expect(scorePunchCueClassification(cue, [{ kind, target: 'head' }])).toMatchObject({
      criterion: 'punch-kind',
      expected: kind,
      matchingConfirmations: 1,
      mismatchedConfirmations: 0,
    });
  });

  it('checks body-shot cues against target zone, not punch shape', () => {
    expect(scorePunchCueClassification('bodyshot', [
      { kind: 'straight', target: 'body' },
      { kind: 'hook', target: 'head' },
    ])).toEqual({
      criterion: 'target-zone',
      expected: 'body',
      matchingConfirmations: 1,
      mismatchedConfirmations: 1,
    });
  });
});
