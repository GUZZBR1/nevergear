import type { TutorialCueKind } from '../games/core/hud';

/** A boxing glove seen from the front, centred on (0, 0). */
const glove = <>
  <path className="cue-skin" d="M-15 -4C-16 -18 -4 -21 5 -19C15 -17 18 -8 15 2C13 10 8 13 8 13H-9C-9 13 -15 7 -15 -4Z" />
  <path className="cue-skin" d="M-15 -3C-23 -4 -21 11 -9 9" />
  <path className="cue-cuff" d="M-10 13H9V23H-10Z" />
</>;
/** An open hand, palm forward. */
const palm = <>
  <path className="cue-skin" d="M-11 22V5L-18 -4C-20 -9 -14 -12 -11 -7L-9 -4V-18C-9 -23 -3 -23 -3 -18V-7V-22C-3 -27 3 -27 3 -22V-7V-19C3 -24 9 -24 9 -19V-5V-13C9 -18 15 -18 15 -13V8C15 16 11 22 7 22Z" />
  <path className="cue-cuff" d="M-12 22H8V30H-12Z" />
</>;
/** A racket held by a fist; the grip is at (0, 0) and the head points up. */
const racket = <>
  <ellipse className="cue-strings" cx="0" cy="-34" rx="15" ry="19" />
  <path d="M-9 -34H9M0 -48V-20" className="cue-thin" />
  <path className="cue-cuff" d="M-3 -16H3V8H-3Z" />
  <rect className="cue-skin" x="-10" y="-5" width="20" height="17" rx="7" />
</>;
const place = (x: number, y: number, shape: React.ReactNode, extra = '') => <g transform={`translate(${x} ${y})${extra}`}>{shape}</g>;
const ball = (x: number, y: number) => <circle className="cue-ball" cx={x} cy={y} r="9" />;
const head = (y: number) => <circle className="cue-skin" cx="48" cy={y} r="13" />;
const arrow = (turn: number) => <path className="cue-accent" d="M-14 0H12M2 -10L13 0L2 10" transform={`rotate(${turn})`} />;

const swing = <>
  <path className="cue-accent cue-trail" d="M10 70C12 34 44 10 82 18" />
  <g className="cue-sweep">{place(48, 72, racket, ' rotate(28)')}</g>
</>;
const lean = (turn: number) => <>
  {head(24)}
  {place(28, 62, glove, ' scale(.8)')}
  {place(68, 62, glove, ' scale(-.8 .8)')}
  {place(48, 86, arrow(turn))}
</>;

const PICTOGRAMS: Record<TutorialCueKind, React.ReactNode> = {
  guard: <>
    {head(30)}
    <g className="cue-raise">{place(28, 62, glove)}{place(68, 62, glove, ' scale(-1 1)')}</g>
  </>,
  punch: <>
    <path className="cue-accent" d="M12 22L24 32M10 48H22M12 76L24 66M84 22L72 32M86 48H74M84 76L72 66" />
    <g className="cue-jab">{place(48, 46, glove, ' scale(1.5)')}</g>
  </>,
  left: <g className="cue-left">{lean(180)}</g>,
  right: <g className="cue-right">{lean(0)}</g>,
  duck: <>
    <g className="cue-down">{head(30)}{place(28, 56, glove, ' scale(.8)')}{place(68, 56, glove, ' scale(-.8 .8)')}</g>
    {place(48, 80, arrow(90))}
  </>,
  proof: <>
    <circle className="cue-accent cue-target" cx="48" cy="48" r="40" />
    <g className="cue-jab">{place(48, 46, glove, ' scale(1.2)')}</g>
  </>,
  'swing-forehand': swing,
  'swing-backhand': <g transform="translate(96 0) scale(-1 1)">{swing}</g>,
  toss: <>
    <path className="cue-accent cue-trail" d="M48 50V8" />
    <g className="cue-rise">{ball(48, 22)}{place(48, 64, palm)}</g>
  </>,
  serve: <>
    <g className="cue-rise">{ball(30, 16)}</g>
    {place(24, 62, palm, ' scale(.8)')}
    <g className="cue-sweep">{place(66, 74, racket, ' rotate(-22)')}</g>
  </>,
  run: <>
    <g className="cue-arm-a">{place(28, 50, glove)}</g>
    <g className="cue-arm-b">{place(68, 50, glove, ' scale(-1 1)')}</g>
  </>,
};

/** Animated hand showing the movement a warm-up step asks for. Decorative: the banner says it in words. */
export function TutorialCue({ cue }: { cue: TutorialCueKind }) {
  return <svg className={`tutorial-cue ${cue}`} viewBox="0 0 96 96" aria-hidden="true">{PICTOGRAMS[cue]}</svg>;
}
