// A row of a few choices, one of them chosen, as a Mac's segmented control:
// for the panel's settings, where every choice is worth seeing at once.
// To a screen reader it is a group of radio buttons: Tab comes to the one
// chosen, and the arrows choose the one beside it.

import { useRef } from 'react';

export function Choice<T extends string>({
  label,
  value,
  choices,
  disabled = false,
  onChange,
}: {
  /** What is chosen, as a screen reader says it: "Page Size". */
  label: string;
  value: T;
  choices: readonly T[];
  disabled?: boolean;
  onChange: (value: T) => void;
}) {
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const at = Math.max(0, choices.indexOf(value));

  const onKeyDown = (event: React.KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[
      event.key
    ];
    if (step === undefined) return;
    event.preventDefault();
    const next = (at + step + choices.length) % choices.length;
    onChange(choices[next]);
    buttons.current[next]?.focus();
  };

  return (
    <div
      role="radiogroup"
      aria-label={label}
      aria-disabled={disabled || undefined}
      onKeyDown={disabled ? undefined : onKeyDown}
      className={`flex h-7.5 rounded-lg bg-group p-0.5 ${disabled ? 'opacity-50' : ''}`}
    >
      {choices.map((choice, index) => {
        const chosen = index === at;
        return (
          <button
            key={choice}
            ref={(button) => {
              buttons.current[index] = button;
            }}
            type="button"
            role="radio"
            aria-checked={chosen}
            tabIndex={chosen ? 0 : -1}
            disabled={disabled}
            onClick={() => onChange(choice)}
            className={`min-w-0 flex-1 cursor-pointer truncate rounded-md px-1.5 text-[12px] outline-none focus-visible:ring-3 focus-visible:ring-accent/50 disabled:cursor-default ${
              chosen
                ? 'bg-canvas font-semibold text-ink shadow-float'
                : 'text-ink-soft hover:text-ink'
            }`}
          >
            {choice}
          </button>
        );
      })}
    </div>
  );
}
