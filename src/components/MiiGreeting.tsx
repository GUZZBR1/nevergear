import { useEffect, useState } from 'react';

const START_MS = 1100;
const CHAR_MS = 42;
const PAUSE_MS = 350;

type Props = {
  lines: readonly [string, string];
  staged: boolean;
  arrived: boolean;
  onDone: () => void;
};

/** Typewriter welcome. Untyped letters stay in the layout (hidden), so nothing shifts. */
export default function MiiGreeting({ lines, staged, arrived, onDone }: Props) {
  const first = lines[0].length;
  const total = first + lines[1].length;
  const [typed, setTyped] = useState(0);
  const [finished, setFinished] = useState(!staged);
  const count = finished ? total : typed;

  useEffect(() => {
    if (!arrived || finished) return;
    if (typed >= total) {
      setFinished(true);
      onDone();
      return;
    }
    const delay = typed === 0 ? START_MS : typed === first ? PAUSE_MS : CHAR_MS;
    const timer = window.setTimeout(() => setTyped(typed + 1), delay);
    return () => window.clearTimeout(timer);
  }, [arrived, finished, typed, first, total, onDone]);

  const line = (text: string, start: number, last: boolean) => {
    const shown = Math.max(0, Math.min(text.length, count - start));
    const caret = !finished && count > 0 && count >= start && (count < start + text.length || last);
    return (
      <p>
        <span className="visually-hidden">{text}</span>
        <span aria-hidden="true">
          {text.slice(0, shown)}
          {caret && <span className="mii-caret" />}
          <span className="mii-untyped">{text.slice(shown)}</span>
        </span>
      </p>
    );
  };

  return (
    <div className="mii-greeting">
      {line(lines[0], 0, false)}
      {line(lines[1], lines[0].length, true)}
    </div>
  );
}
