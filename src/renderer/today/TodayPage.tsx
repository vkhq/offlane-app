// SPDX-License-Identifier: GPL-3.0-or-later
import { useCallback, useEffect, useMemo, useState } from 'react';

import type {
  ActionId,
  LauncherItem,
} from 'offlane-core/shared/launcher/types';
import {
  rowButtons,
  rowOf,
  type TodayDay,
  todayPageSections,
} from '../../shared/today';
import { Calendar } from '../components/icons';
import { rowAction } from '../recipes/RecipeList';
import { quietButton } from '../recipes/SaveRecipeSheet';

/** What went wrong, in the words it came with. */
const wordsOf = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/** How often the page is read again while it is open: countdowns and the
 *  free time left move with the clock. */
const AGAIN_MS = 60_000;

/** Where the Mac is, for what today is and the times rows say. */
const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** What the last thing done came to, and the reminder Undo brings back. */
type Note = { text: string; undo?: { id: string; title: string } };

/**
 * The Today page: the day's events with Join and Record This Meeting, the
 * reminders due or late with Tick Off and Move to Tomorrow, the free time
 * left with Focus on This, and in the evening what got done. The same rows
 * as the launcher's Today, from the core, which reads Calendar and
 * Reminders. Where either isn't allowed, its row says so and the other half
 * still shows. Opening the page never asks macOS for anything.
 */
export function TodayPage() {
  const api = window.today;
  const [day, setDay] = useState<TodayDay | null>(null);
  const [now, setNow] = useState(() => Date.now());
  /** Reminders ticked off here, left out until Undo or the next read. */
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [note, setNote] = useState<Note | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const failed = (failure: unknown) => setError(wordsOf(failure));

  const load = useCallback(
    (gone: () => boolean = () => false) => {
      if (!api) return Promise.resolve();
      return api.day().then(
        (fresh) => {
          if (gone()) return;
          setDay(fresh);
          setNow(Date.now());
          setTicked(new Set());
        },
        (failure: unknown) => {
          if (!gone()) setError(wordsOf(failure));
        },
      );
    },
    [api],
  );

  useEffect(() => {
    let gone = false;
    const again = () => void load(() => gone);
    again();
    // Back from Calendar, Reminders or System Settings, the day may have
    // changed.
    window.addEventListener('focus', again);
    const timer = setInterval(again, AGAIN_MS);
    return () => {
      gone = true;
      window.removeEventListener('focus', again);
      clearInterval(timer);
    };
  }, [load]);

  const sections = useMemo(
    () =>
      day
        ? todayPageSections(day, now, timeZone(), navigator.language, ticked)
        : [],
    [day, now, ticked],
  );

  if (!api) {
    return (
      <main className="flex min-w-0 flex-1 items-center justify-center p-10 text-[13px] text-ink-soft">
        Today is on macOS only.
      </main>
    );
  }

  /** Does one thing, then reads the day again. */
  const act = (work: () => Promise<Note | null>) => {
    setError('');
    setBusy(true);
    work()
      .then((done) => {
        if (done) setNote(done);
        return load();
      })
      .catch(failed)
      .finally(() => setBusy(false));
  };

  const tick = (id: string, title: string) => {
    setError('');
    setTicked((before) => new Set(before).add(id));
    api.tick(id, true).then(
      () => setNote({ text: `Ticked off “${title}”.`, undo: { id, title } }),
      (failure: unknown) => {
        setTicked((before) => {
          const after = new Set(before);
          after.delete(id);
          return after;
        });
        failed(failure);
      },
    );
  };

  const undo = ({ id, title }: { id: string; title: string }) =>
    act(async () => {
      await api.tick(id, false);
      return { text: `“${title}” is back.` };
    });

  const allow = (which: 'calendar' | 'reminders') =>
    act(async () => {
      if (!day) return null;
      const refused =
        which === 'calendar'
          ? day.calendar === 'denied'
          : day.reminders === 'denied';
      if (refused) {
        await window.agenda?.openSettings(
          which === 'calendar' ? 'calendars' : 'reminders',
        );
        return null;
      }
      if (which === 'calendar') await window.agenda?.allow();
      else await api.allowReminders();
      return null;
    });

  const run = (item: LauncherItem, action: ActionId) => {
    const row = rowOf(item.id);
    switch (action) {
      case 'tick-off':
        if (row.kind === 'reminder') tick(row.id, item.title);
        return;
      case 'move-to-tomorrow':
        if (row.kind === 'reminder') {
          const { id } = row;
          act(async () => {
            const { moved } = await api.move(id);
            return {
              text: moved
                ? `Moved “${item.title}” to tomorrow.`
                : `“${item.title}” wasn’t moved.`,
            };
          });
        }
        return;
      case 'focus-on-this': {
        const on =
          row.kind === 'reminder'
            ? { reminder: row.id }
            : row.kind === 'gap'
              ? { gapStart: row.start }
              : null;
        if (on) {
          act(async () => ({ text: (await api.focus(on)).started }));
        }
        return;
      }
      case 'join-call':
        if (row.kind === 'event') {
          const { id } = row;
          act(async () => {
            await api.join(id);
            return null;
          });
        }
        return;
      case 'record-meeting':
        act(async () => {
          await api.record();
          return null;
        });
        return;
      case 'allow-calendar':
        allow('calendar');
        return;
      case 'allow-reminders':
        allow('reminders');
        return;
      default:
    }
  };

  /** The day as a title: "Sunday 13 December". */
  const heading = new Intl.DateTimeFormat(navigator.language, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(now);

  return (
    <main className="relative flex min-w-0 flex-1 flex-col">
      <div className="relative flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-180 px-10 pt-16 pb-40">
          <div className="pb-4">
            <h1 className="font-serif text-[36px] leading-tight font-semibold tracking-[-0.02em]">
              Today
            </h1>
            <p className="pt-2 text-[14px] text-ink/70">{heading}</p>
          </div>
          <div aria-live="polite">
            {note && (
              <p
                role="status"
                className="flex items-center gap-2 pb-2 text-[13px] text-ink-soft"
              >
                {note.text}
                {note.undo && (
                  <button
                    type="button"
                    onClick={() => {
                      const { undo: back } = note;
                      setNote(null);
                      if (back) undo(back);
                    }}
                    className={rowAction}
                  >
                    Undo
                  </button>
                )}
              </p>
            )}
          </div>
          {error && (
            <p role="alert" className="pb-2 text-[13px] text-red-600">
              {error}
            </p>
          )}
          {day?.truncated && (
            <p className="pb-2 text-[13px] text-ink-soft">
              There were too many to list them all.
            </p>
          )}
          {day === null && !error && (
            <div className="flex flex-col items-center gap-1 pt-10 text-center">
              <span className="grid size-10 place-items-center rounded-full bg-canvas text-ink-soft ring-1 ring-feed-ring">
                <Calendar size={18} />
              </span>
            </div>
          )}
          {sections.map((section, at) => (
            <section
              key={section.title ?? `part-${String(at)}`}
              aria-label={section.title ?? 'Today'}
            >
              {section.title && (
                <h2 className="pt-6 pb-2 text-[13px] leading-5 font-medium text-feed-heading uppercase">
                  {section.title}
                </h2>
              )}
              <ul className="-mx-2 flex flex-col gap-1">
                {section.items.map((item) => (
                  <TodayRowView
                    key={item.id}
                    item={item}
                    buttons={day ? rowButtons(item, day) : []}
                    busy={busy}
                    onAction={(action) => run(item, action)}
                  />
                ))}
              </ul>
            </section>
          ))}
          {day && (
            <div className="pt-8">
              <button
                type="button"
                disabled={busy}
                onClick={() => act(async () => null)}
                className={quietButton}
              >
                Read Again
              </button>
            </div>
          )}
        </div>
      </div>
    </main>
  );
}

/** One row: its title, what the core says of it, and its buttons. */
function TodayRowView({
  item,
  buttons,
  busy,
  onAction,
}: {
  item: LauncherItem;
  buttons: { action: ActionId; title: string }[];
  busy: boolean;
  onAction: (action: ActionId) => void;
}) {
  return (
    <li className="group flex items-center gap-2 rounded-[18px] p-3 pr-2 hover:bg-ink/[0.035] focus-within:bg-ink/[0.035]">
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className="truncate text-[15px] font-medium tracking-[-0.01em] text-feed-ink">
            {item.title}
          </span>
          {item.label && (
            <span className="shrink-0 text-[12px] font-medium text-brand">
              {item.label}
            </span>
          )}
        </span>
        {item.subtitle && (
          <span className="block truncate pt-0.5 text-[13px] text-feed-meta">
            {item.subtitle}
          </span>
        )}
      </span>
      {buttons.map(({ action, title }) => (
        <button
          key={action}
          type="button"
          disabled={busy}
          aria-label={`${title}: ${item.title}`}
          onClick={() => onAction(action)}
          className={`${rowAction} disabled:opacity-50`}
        >
          {title}
        </button>
      ))}
    </li>
  );
}
