// A date put on a PDF's pages: today, written as the Mac writes dates (its
// region's own order and month names, which the page's language may not
// share). It is text like any other, in the size and colour chosen, and
// can be typed in; while it is chosen, the panel changes its day and how
// it is written, and writes it again.

import { useEffect, useState } from 'react';

import type { Carried, TextWrite } from 'offlane-core/shared/pdf/place';
import {
  DATE_STYLES,
  DEFAULT_DATE_STYLE,
  type DateStyle,
  LINE_HEIGHT,
  type TextChoice,
  dayOf,
  formatDay,
  isDay,
  textWidth,
  usableLocale,
} from 'offlane-core/shared/pdf/typing';
import { SelectMenu } from '../../toolkit/SelectMenu';
import { smallButton } from '../../toolkit/styles';
import { type TextOnPage, measureText } from './TextThing';

/** The Mac's locale, asked of main once for every screen: undefined until
 *  it comes, or if it can't be had (the page's own is used then). */
let asked: Promise<string | undefined> | null = null;

function askLocale(): Promise<string | undefined> {
  if (!asked) {
    const api = typeof window === 'undefined' ? undefined : window.pdf;
    asked =
      typeof api?.locale === 'function'
        ? api
            .locale()
            .then((raw) => usableLocale(raw) ?? undefined)
            .catch(() => undefined)
        : Promise.resolve(undefined);
  }
  return asked;
}

/** How the Mac writes dates, once known. */
export function useMacLocale(): string | undefined {
  const [locale, setLocale] = useState<string | undefined>(undefined);
  useEffect(() => {
    let live = true;
    askLocale()
      .then((found) => {
        if (live) setLocale(found);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  return locale;
}

/** Today's date picked up to be placed, in the size and colour chosen. */
export function dateCarried(
  choice: TextChoice,
  locale: string | undefined,
  today = new Date(),
): Carried {
  const day = dayOf(today);
  const text = formatDay(day, DEFAULT_DATE_STYLE, locale);
  return {
    kind: 'text',
    name: 'Date',
    text,
    size: choice.size,
    ...(choice.colour !== 'black' && { colour: choice.colour }),
    date: { day, style: DEFAULT_DATE_STYLE },
    width: textWidth(measureText(text, choice.size), text, choice.size),
    height: LINE_HEIGHT * choice.size,
  };
}

/** What a style is called in the menu. */
const STYLE_NAMES: Record<DateStyle, string> = {
  short: 'Short',
  medium: 'Medium',
  long: 'Long',
  iso: 'Year-Month-Day',
};

/**
 * What the panel's part for text has for a chosen date: its day, and how
 * it is written, each style shown as it would write this day. Either
 * writes the date again, over anything typed in it.
 */
export function DateSettings({
  thing,
  locale,
  onWrite,
}: {
  thing: TextOnPage & { date: NonNullable<TextOnPage['date']> };
  locale: string | undefined;
  onWrite: (change: Omit<TextWrite, 'width'>) => void;
}) {
  const { day, style } = thing.date;
  const write = (nextDay: string, nextStyle: DateStyle) =>
    onWrite({
      date: { day: nextDay, style: nextStyle },
      text: formatDay(nextDay, nextStyle, locale),
    });
  const today = dayOf(new Date());

  return (
    <>
      <div className="flex items-center gap-2">
        <input
          aria-label="Day"
          type="date"
          value={day}
          min="0001-01-01"
          max="9999-12-31"
          onChange={(event) => {
            // A day half typed, or cleared, isn't one: nothing changes.
            if (isDay(event.target.value)) write(event.target.value, style);
          }}
          className="h-7 min-w-0 flex-1 rounded-md bg-field px-2 text-[13px] tabular-nums outline-none select-text focus:ring-2 focus:ring-accent"
        />
        <button
          type="button"
          disabled={day === today}
          onClick={() => write(today, style)}
          className={`${smallButton} disabled:cursor-default disabled:text-ink-faint disabled:hover:bg-transparent`}
        >
          Today
        </button>
      </div>
      <SelectMenu
        label="Date Style"
        hint={`Date Style: ${STYLE_NAMES[style]}`}
        value={style}
        choices={DATE_STYLES.map((one) => [
          one,
          STYLE_NAMES[one],
          formatDay(day, one, locale),
        ])}
        onChange={(chosen) => {
          const next = DATE_STYLES.find((one) => one === chosen);
          if (next) write(day, next);
        }}
        className="h-6.5 w-full cursor-pointer truncate rounded-md px-2 text-left text-[12px] font-medium text-ink ring-1 ring-ink/10 hover:bg-ink/5"
      >
        {formatDay(day, style, locale)}
      </SelectMenu>
    </>
  );
}
