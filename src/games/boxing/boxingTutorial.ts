import type { Hand, PunchMeasurement, PunchRejectionReason } from '../../cv/protocol';
import { PUNCH_THRESHOLDS } from '../../kinematics/punchDetector';
import type { Lang } from '../../i18n';
/** No progress for this long and the step explains itself; longer still and it moves on. */
export const HINT_AFTER_S = 9;
export const GIVE_UP_AFTER_S = 22;
/** The guard is shown, not depended on: no detector of it is reliable enough to hold anyone back. */
const GUARD_GIVE_UP_S = 8;
/** Time to read the instruction and leave the previous pose before anything is taken. */
export const SETTLE_S = 1.2;
const GUARD_S = 0.8;
export const PUNCHES_NEEDED = 5;
const WRONG_HANDS_ACCEPTED_AT = 3;
export const DODGE_HOLD_S = 0.4;
/** The closing test: warned attacks, each answered by any dodge inside its window. */
export const PROOF_ATTACKS = 3;
export const PROOF_NEEDED = 2;
export const PROOF_WARN_S = 1.6;
export const PROOF_WINDOW_S = 1;
const PROOF_CYCLE_S = PROOF_WARN_S + PROOF_WINDOW_S + 0.6;
/** While teaching, even a compact punch should confirm; the fight goes back to the default. */
export const LEARNING_PUNCH_TRAVEL = 0.15;
const TRAVEL_ADAPTATION_SHARE = 0.75;
const MIN_TRAVEL_SAMPLES_PER_HAND = 2;

export type TutorialPunchResult = 'counted' | 'false-positive' | 'ignored' | 'wrong-hand';
export type TutorialPunchAttemptResult = 'reach' | 'extension' | 'ignored' | 'wrong-hand';

export type BoxingStepKind = 'guard' | 'punch' | 'left' | 'right' | 'duck' | 'proof';

const STEPS: readonly { kind: BoxingStepKind; title: { pt: string; en: string }; hint: { pt: string; en: string } }[] = [
  { kind: 'guard', title: { pt: 'Defesa: punhos no rosto', en: 'Guard: fists by your face' }, hint: { pt: 'Levante os dois punhos até o queixo', en: 'Raise both fists to your chin' } },
  { kind: 'punch', title: { pt: 'Soco: comece com sua mão da frente', en: 'Punch: start with your lead hand' }, hint: { pt: 'Estique o braço na direção da tela; depois alterne', en: 'Extend your arm toward the screen, then alternate' } },
  { kind: 'left', title: { pt: 'Esquiva: incline para a esquerda', en: 'Dodge: lean left' }, hint: { pt: 'Incline o tronco, sem tirar os pés do lugar', en: 'Lean your torso without moving your feet' } },
  { kind: 'right', title: { pt: 'Agora para a direita', en: 'Now to the right' }, hint: { pt: 'Incline o tronco, sem tirar os pés do lugar', en: 'Lean your torso without moving your feet' } },
  { kind: 'duck', title: { pt: 'Agora abaixe', en: 'Now duck' }, hint: { pt: 'Dobre os joelhos e leve a cabeça para baixo', en: 'Bend your knees and lower your head' } },
  { kind: 'proof', title: { pt: 'Prova: desvie dos socos', en: 'Test: dodge the punches' }, hint: { pt: 'Qualquer esquiva vale', en: 'Any dodge counts' } },
];

/** Continuous inputs sampled once per frame while the tutorial runs. */
export interface TutorialFrame {
  readonly dtS: number;
  readonly seen: boolean;
  readonly guard: boolean;
  readonly zone: -1 | 0 | 1;
  readonly ducked: boolean;
}


/**
 * The boxing warm-up: defense, punch and dodge, one at a time, closing with a short test. It only
 * teaches the player; the detectors follow whoever is in front of the camera on their own. Pure.
 */
export class BoxingTutorial {
  private language: Lang;
  private index = 0;
  private stepS = 0;
  private heldS = 0;
  private punches = 0;
  private wrongHands = 0;
  private leadHand: Hand | undefined;
  private proofDodged = 0;
  private proofJudged = 0;
  private dodgedThisAttack = false;
  private retried = false;
  private readonly travelSamples: Record<Hand, number[]> = { left: [], right: [] };
  private readonly shortReachSamples: Record<Hand, number[]> = { left: [], right: [] };
  private readonly falsePunches: Record<Hand, number> = { left: 0, right: 0 };
  /** Steps completed by doing them, not by giving up. */
  learned = 0;

  constructor(language: Lang = 'pt', initialLeadHand?: Hand) {
    this.language = language;
    this.leadHand = initialLeadHand;
  }

  setLanguage(language: Lang): void { this.language = language; }

  get learnedLeadHand(): Hand | undefined { return this.leadHand; }

  get done(): boolean { return this.index >= STEPS.length; }
  get step(): BoxingStepKind | undefined { return STEPS[this.index]?.kind; }
  get stepCount(): number { return STEPS.length; }
  get stepIndex(): number { return Math.min(this.index, STEPS.length - 1); }
  /** Seconds until the test punch lands; undefined when none is on its way. */
  get attackInS(): number | undefined {
    if (this.step !== 'proof' || this.stepS < SETTLE_S) return undefined;
    const left = PROOF_WARN_S - ((this.stepS - SETTLE_S) % PROOF_CYCLE_S);
    return left > -PROOF_WINDOW_S ? Math.max(0, left) : undefined;
  }

  get progress01(): number {
    const step = this.step;
    if (step === undefined) return 1;
    if (step === 'guard') return Math.min(1, this.heldS / GUARD_S);
    if (step === 'punch') return this.punches / PUNCHES_NEEDED;
    if (step === 'proof') return this.proofDodged / PROOF_NEEDED;
    return Math.min(1, this.heldS / DODGE_HOLD_S);
  }

  get text(): { title: string; detail: string } {
    const step = STEPS[this.index];
    if (!step) return this.language === 'en'
      ? { title: 'Ready!', detail: 'Hook: duck. Straight and uppercut: slip aside' }
      : { title: 'Pronto!', detail: 'Gancho: abaixe. Direto e uppercut: saia de lado' };
    const title = step.title[this.language];
    const hint = step.hint[this.language];
    let detail = this.language === 'en' ? 'Raise both hands to skip' : 'Levante as duas mãos para pular';
    if (step.kind === 'punch') {
      const en = this.language === 'en';
      const count = `${this.punches} ${en ? 'of' : 'de'} ${PUNCHES_NEEDED}`;
      if (this.punches === 0 && this.leadHand === undefined) detail = `${count} · ${en ? 'start with your lead hand' : 'comece com a mão da frente'}`;
      else if (this.nextPunchHand === 'left') detail = `${count} · ${en ? 'now: left arm' : 'agora: braço esquerdo'}`;
      else detail = `${count} · ${en ? 'now: right arm' : 'agora: braço direito'}`;
    }
    else if (step.kind === 'proof') detail = this.attackInS !== undefined
      ? (this.language === 'en' ? 'DODGE!' : 'ESQUIVE!')
      : `${this.proofDodged} ${this.language === 'en' ? 'of' : 'de'} ${PROOF_NEEDED}`;
    return { title, detail: this.stepS >= HINT_AFTER_S ? hint : detail };
  }

  /** Frame inputs only count while the camera can see the player. */
  tick(frame: TutorialFrame): void {
    if (this.done || !frame.seen) return;
    const step = this.step;
    this.stepS += frame.dtS;
    if (this.stepS < SETTLE_S) return;
    if (step === 'proof') {
      this.tickProof(frame);
      return;
    }
    const doing = (step === 'guard' && frame.guard) || (step === 'left' && frame.zone === -1)
      || (step === 'right' && frame.zone === 1) || (step === 'duck' && frame.ducked);
    if (doing) {
      this.heldS += frame.dtS;
      if (this.heldS >= (step === 'guard' ? GUARD_S : DODGE_HOLD_S)) {
        this.advance(true);
        return;
      }
    }
    if (this.stepS >= (step === 'guard' ? GUARD_GIVE_UP_S : GIVE_UP_AFTER_S)) this.advance(false);
  }

  /** A confirmed punch trains the reach on its own hand; one seen during a defense step is a negative sample. */
  punch(hand?: Hand, measurement?: PunchMeasurement): TutorialPunchResult {
    if (this.step === 'punch') {
      // An arm the camera reads badly must not hold the player here: insistence has a limit.
      if (hand && this.leadHand && hand !== this.nextPunchHand && ++this.wrongHands < WRONG_HANDS_ACCEPTED_AT) return 'wrong-hand';
      this.wrongHands = 0;
      if (hand && this.punches === 0) this.leadHand = hand;
      this.punches += 1;
      const travel = measurement?.forwardTravel;
      if (hand && travel !== undefined && Number.isFinite(travel) && travel > 0) this.travelSamples[hand].push(travel);
      if (this.punches >= PUNCHES_NEEDED) this.advance(true);
      return 'counted';
    }
    if (hand && this.step !== undefined) {
      this.falsePunches[hand] += 1;
      return 'false-positive';
    }
    return 'ignored';
  }

  /** Rejected punch-like attempts give the player a specific correction and can teach compact reach. */
  punchAttempt(hand: Hand, reason: PunchRejectionReason, measurement: PunchMeasurement): TutorialPunchAttemptResult {
    if (this.step !== 'punch') return 'ignored';
    if (this.leadHand && hand !== this.nextPunchHand) return 'wrong-hand';
    if (reason === 'reach') {
      const peakConfidence = measurement.motionPeak?.confidence ?? measurement.contact.confidence;
      if (peakConfidence >= 0.55 && measurement.forwardTravel > 0.02) {
        this.shortReachSamples[hand].push(measurement.forwardTravel);
      }
      return 'reach';
    }
    return 'extension';
  }

  private get nextPunchHand(): Hand {
    if (!this.leadHand) return this.punches % 2 === 0 ? 'left' : 'right';
    if (this.punches % 2 === 0) return this.leadHand;
    return this.leadHand === 'left' ? 'right' : 'left';
  }

  /** Per-hand travel floor learned from confirmed examples, guarded by the tutorial's negative samples. */
  punchTravel(hand: Hand): number {
    const samples = [...this.travelSamples[hand], ...this.shortReachSamples[hand]];
    if (this.falsePunches[hand] > 0 || samples.length < MIN_TRAVEL_SAMPLES_PER_HAND) return PUNCH_THRESHOLDS.confirmForwardTravel;
    const sorted = [...samples].sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    const median = sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
    return Math.max(LEARNING_PUNCH_TRAVEL, Math.min(PUNCH_THRESHOLDS.confirmForwardTravel, median * TRAVEL_ADAPTATION_SHARE));
  }

  skip(): void { this.index = STEPS.length; }

  private tickProof(frame: TutorialFrame): void {
    const into = (this.stepS - SETTLE_S) % PROOF_CYCLE_S;
    const inWindow = into >= PROOF_WARN_S - 0.4 && into <= PROOF_WARN_S + PROOF_WINDOW_S;
    if (inWindow && (frame.zone !== 0 || frame.ducked)) this.dodgedThisAttack = true;
    const judged = Math.floor((this.stepS - SETTLE_S + PROOF_CYCLE_S - PROOF_WARN_S - PROOF_WINDOW_S) / PROOF_CYCLE_S);
    if (judged <= this.proofJudged) return;
    this.proofJudged = judged;
    if (this.dodgedThisAttack) this.proofDodged += 1;
    this.dodgedThisAttack = false;
    if (this.proofDodged >= PROOF_NEEDED) this.advance(true);
    else if (this.proofJudged >= PROOF_ATTACKS) {
      if (this.retried) this.advance(false);
      else {
        // The dodges did not carry over: practise them once more.
        this.retried = true;
        this.index = STEPS.findIndex(({ kind }) => kind === 'left');
        this.resetStep();
      }
    }
  }

  private advance(learned: boolean): void {
    if (learned) this.learned += 1;
    this.index += 1;
    this.resetStep();
  }

  private resetStep(): void {
    this.stepS = this.heldS = 0;
    this.proofDodged = this.proofJudged = this.punches = this.wrongHands = 0;
    this.dodgedThisAttack = false;
  }
}
