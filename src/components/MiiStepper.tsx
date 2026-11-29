import type { KeyboardEvent } from 'react';

type Props = {
  label: string;
  options: readonly string[];
  value: number;
  onChange: (index: number) => void;
  language: 'pt' | 'en';
};

/** Compact, circular option control for the Mii editor. */
export default function MiiStepper({ label, options, value, onChange, language }: Props) {
  if (options.length === 0) return null;

  const selectPrevious = () => onChange((value + options.length - 1) % options.length);
  const selectNext = () => onChange((value + 1) % options.length);
  const handleKeyDown = (event: KeyboardEvent<HTMLFieldSetElement>) => {
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      selectPrevious();
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      selectNext();
    }
  };

  return (
    <fieldset className="mii-stepper" onKeyDown={handleKeyDown}>
      <legend className="visually-hidden">{label}</legend>
      <button
        type="button"
        aria-label={language === 'pt' ? `Opção anterior de ${label}` : `Previous ${label} option`}
        onClick={selectPrevious}
      >
        <span aria-hidden="true">‹</span>
      </button>
      <span className="mii-stepper-current">
        <span className="mii-stepper-value" aria-live="polite" aria-atomic="true">
          {options[value]}
        </span>
      </span>
      <button
        type="button"
        aria-label={language === 'pt' ? `Próxima opção de ${label}` : `Next ${label} option`}
        onClick={selectNext}
      >
        <span aria-hidden="true">›</span>
      </button>
    </fieldset>
  );
}
