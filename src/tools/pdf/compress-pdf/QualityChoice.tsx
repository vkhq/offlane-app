// SPDX-License-Identifier: GPL-3.0-or-later
// One of Compress PDF's quality choices: a radio button with its title,
// its resolution and, under them, its likely size. It imports nothing of
// the page's, so the tests draw it.

import { choiceName, dpiWords } from './choiceWords';

export function QualityChoice({
  group,
  title,
  dpi,
  line,
  on,
  aiming,
  onChoose,
}: {
  /** The name the choices share, which makes them one group. */
  group: string;
  title: string;
  dpi: number;
  /** What is said under the title (see `choiceLine`). */
  line: string;
  on: boolean;
  /** Whether a size is aimed at instead, which sets the choices aside. */
  aiming: boolean;
  onChoose: () => void;
}) {
  return (
    <label
      className={`flex gap-2.5 rounded-lg px-2.5 py-2 ${
        on && !aiming ? 'bg-brand-soft ring-2 ring-brand' : ''
      } ${aiming ? 'opacity-50' : ''}`}
    >
      <input
        type="radio"
        name={group}
        checked={on}
        disabled={aiming}
        // Named outright, from the line the screen shows: a name taken
        // from the label's words ran them together and went stale.
        aria-label={choiceName(title, dpi, line)}
        onChange={onChoose}
        className="mt-0.5 accent-brand"
      />
      <span className="flex min-w-0 flex-col">
        <span className="text-[13px] font-medium">
          {title}
          <span className="pl-1.5 text-[12px] font-normal text-ink-soft">
            {dpiWords(dpi)}
          </span>
        </span>
        <span className="text-[12px] text-ink-soft tabular-nums">{line}</span>
      </span>
    </label>
  );
}
