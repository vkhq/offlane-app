import { type CSSProperties, useEffect, useRef, useState } from 'react';

import type { SessionSummary } from 'offlane-core/shared/types';
import { useDownloads } from '../downloads';
import { clearActivities } from '../history';
import {
  type SessionState,
  statusOf,
  useOpenSession,
  useSessions,
} from '../sessions';
import { useTabScroll } from '../tabState';
import { useAllJobs } from '../toolkit/jobs';
import { tools } from '../tools';
import { playlistSize, statusLabel } from './historyWords';
import { Clock, ListVideo, Save, X } from './icons';
import { ActionsFor } from './ActionsFor';
import { CLEAR_HISTORY_ASK } from './askWords';
import { AskOver } from './StopRunsDialog';
import type { Draft } from '../../shared/recipes/draft';
import { draftOfSession, SessionRecipeSheet } from '../recipes/SaveAsRecipe';

/**
 * Every tool session as a timeline, grouped by the day it was last worked
 * on (11 Nov; 7 Oct 2025), newest first: a row each, with its
 * tool's icon on the line, what happened as its title, a small picture of
 * what it worked on, and its details (see SessionRow). The list fades out
 * at the foot of the page as it scrolls under.
 */
export function HistoryPage() {
  const sessions = useSessions();
  const openSession = useOpenSession();
  const scroller = useRef<HTMLDivElement>(null);
  useTabScroll(scroller);
  const progress = useProgress();
  const shapes = useShapes();
  const groups = byDay(sessions);
  // Save as Recipe, for an entry that finished: its sheet, once its
  // session has been read.
  const [draft, setDraft] = useState<Draft | null>(null);
  // Clear History asks first: what it forgets can't be brought back.
  const [asking, setAsking] = useState(false);
  const clear = () => {
    setAsking(false);
    clearActivities();
    window.sessions
      .clear()
      .catch((error: unknown) =>
        console.warn('History couldn’t be cleared:', error),
      );
  };
  // Where the focus goes once a row removed takes its button, and so the
  // focus, away: the next row's Remove, else the one before's, else Clear
  // History, else the words an empty History has.
  const page = useRef<HTMLElement>(null);
  const removing = useRef<{ id: string; order: string[] } | null>(null);
  const removeButtons = () => [
    ...(page.current?.querySelectorAll<HTMLElement>('[data-remove]') ?? []),
  ];
  const remove = (id: string) => {
    const order = removeButtons().map((button) => button.dataset.remove ?? '');
    removing.current = { id, order };
    window.sessions.remove(id).catch((error: unknown) => {
      if (removing.current?.id === id) removing.current = null;
      console.warn('That session couldn’t be removed:', error);
    });
  };
  useEffect(() => {
    const was = removing.current;
    if (!was || sessions.some(({ id }) => id === was.id)) return;
    removing.current = null;
    // Never away from where someone has put it since.
    const focused = document.activeElement;
    if (focused && focused !== document.body) return;
    const buttons = removeButtons();
    const at = was.order.indexOf(was.id);
    const near = [
      ...was.order.slice(at + 1),
      ...was.order.slice(0, at).reverse(),
    ].flatMap(
      (id) => buttons.find((button) => button.dataset.remove === id) ?? [],
    );
    const next =
      near[0] ??
      page.current?.querySelector<HTMLElement>('[data-after-remove]');
    next?.focus();
  }, [sessions]);
  const saveRecipe = (id: string) => {
    draftOfSession(id)
      .then((made) => {
        if (made) setDraft(made);
      })
      .catch((error: unknown) =>
        console.warn('A recipe couldn’t be made of that session:', error),
      );
  };

  return (
    <main ref={page} className="relative flex min-w-0 flex-1 flex-col">
      <div
        ref={scroller}
        className="relative flex-1 overflow-y-auto mask-[linear-gradient(to_bottom,#000_calc(100%-8rem),transparent)]"
      >
        <div className="mx-auto w-[calc(80%+30.4px)] max-w-[977.6px] px-10 pt-16 pb-40">
          <div className="flex items-end justify-between gap-4 pb-4">
            <div>
              <h1 className="font-serif text-[36px] leading-tight font-semibold tracking-[-0.02em]">
                History
              </h1>
              <p className="pt-2 text-[14px] text-ink/70">
                Pick up any session where you left off.
              </p>
            </div>
            {sessions.length > 0 && (
              <button
                type="button"
                data-after-remove
                onClick={() => setAsking(true)}
                className="h-7.5 shrink-0 rounded-lg bg-group px-3 text-[13px] font-medium"
              >
                Clear History…
              </button>
            )}
          </div>

          {sessions.length === 0 ? (
            <div className="flex flex-col items-center gap-1 pt-16 text-center">
              <span className="grid size-10 place-items-center rounded-full bg-canvas text-ink-soft ring-1 ring-feed-ring">
                <Clock size={18} />
              </span>
              <p
                data-after-remove
                tabIndex={-1}
                className="pt-3 text-[14px] font-medium outline-none"
              >
                Nothing here yet
              </p>
              <p className="text-ink-soft">
                Run any tool and it will show up here.
              </p>
            </div>
          ) : (
            <div className="font-feed">
              {groups.map(({ key, label, sessions: group }) => (
                <section key={key} className="pt-8 first:pt-2">
                  <h2 className="pb-5 text-[13px] leading-5 font-medium text-feed-heading uppercase">
                    {label}
                  </h2>
                  <ol className="-mx-2 flex flex-col gap-2">
                    {group.map((session, at) => (
                      <SessionRow
                        key={session.id}
                        session={session}
                        progress={progress}
                        shape={shapeFromRuns(session, shapes)}
                        last={at === group.length - 1}
                        onOpen={() => openSession(session.id)}
                        onSaveRecipe={() => saveRecipe(session.id)}
                        onRemove={() => remove(session.id)}
                      />
                    ))}
                  </ol>
                </section>
              ))}
            </div>
          )}
        </div>
      </div>
      <ActionsFor />
      {asking && (
        <AskOver
          {...CLEAR_HISTORY_ASK}
          onConfirm={clear}
          onCancel={() => setAsking(false)}
        />
      )}
      {draft && (
        <SessionRecipeSheet draft={draft} onClose={() => setDraft(null)} />
      )}
    </main>
  );
}

/** How far along each run under way is, by id, 0–100 or null. */
function useProgress() {
  const downloads = useDownloads();
  const jobs = useAllJobs();
  const progress = new Map<string, number | null>();
  for (const job of downloads) {
    progress.set(job.id, job.progress?.percent ?? null);
  }
  for (const job of jobs) progress.set(job.id, job.progress);
  return progress;
}

/** The shape of each finished download, by id, read from its file. */
function useShapes() {
  const shapes = new Map<string, number>();
  for (const job of useDownloads()) {
    if (job.aspect) shapes.set(job.id, job.aspect);
  }
  return shapes;
}

/** The shape of what a session's runs made, if any of them knows it. */
function shapeFromRuns(session: SessionSummary, shapes: Map<string, number>) {
  for (const id of Object.keys(session.meta.jobs ?? {})) {
    const shape = shapes.get(id);
    if (shape) return shape;
  }
  return undefined;
}

/**
 * How a session stands, as a dot and a word, in the colours of the tool
 * page's own step pills: grey to start or when stopped, purple while under
 * way (the dot pulsing), green once done, red if it failed.
 */
const statusLooks: Record<SessionState, { dot: string; text: string }> = {
  draft: { dot: 'bg-ink-faint', text: 'text-feed-meta' },
  running: { dot: 'bg-flow animate-pulse', text: 'text-flow-text' },
  paused: { dot: 'bg-ink-faint', text: 'text-feed-meta' },
  done: { dot: 'bg-green-600', text: 'text-success' },
  partial: { dot: 'bg-amber-500', text: 'text-warning' },
  failed: { dot: 'bg-brand', text: 'text-brand-text' },
  cancelled: { dot: 'bg-ink-faint', text: 'text-feed-meta' },
};

/** A row's small buttons at its end. They are see-through until they are
 *  wanted, never hidden: Tab passes over what is hidden, so a hidden one
 *  could never be reached to be shown. */
const rowButton =
  'absolute top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-full text-feed-meta opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 hover:bg-ink/5 hover:text-feed-ink';

/**
 * One session on the timeline, a single line across: the time it was last
 * worked on (24-hour), joined to the next row's by the line; a picture of
 * what it worked on in a 16:9 slot (an upright one at its own shape in its
 * middle; when there is none, a sound mark for a sound, else the tool's icon); then what it
 * worked on, and under that the tool and how it stands. Every row is the
 * same height, so the times, frames and titles line up. Pressing it opens
 * the session again; the ✕ that shows on hover, or once the keys are in the
 * row, forgets it. The row and its buttons have the same focus ring, the
 * browser's own.
 */
function SessionRow({
  session,
  progress,
  shape,
  last,
  onOpen,
  onSaveRecipe,
  onRemove,
}: {
  session: SessionSummary;
  progress: Map<string, number | null>;
  /** The shape of what its runs made, when known: it outranks the rest. */
  shape: number | undefined;
  /** The day's last row: the line stops at its time. */
  last: boolean;
  onOpen: () => void;
  /** Save as Recipe, offered once it has finished. */
  onSaveRecipe: () => void;
  onRemove: () => void;
}) {
  // An older session has no shape saved; its picture's own is read once
  // it loads.
  const [loaded, setLoaded] = useState<number>();
  const tool = tools.find((candidate) => candidate.id === session.toolId);
  if (!tool) return null;
  const Icon = tool.icon;
  const { thumbnail } = session.meta;
  // A playlist's videos: those queued (a removed one no longer counts),
  // else all of them.
  const size = playlistSize(session);
  const playlist = size
    ? Object.keys(session.meta.jobs ?? {}).length || size
    : undefined;
  const status = statusOf(session.meta.jobs);
  const look = statusLooks[status];
  const aspect = shape ?? session.meta.aspect ?? loaded;
  // Upright, or near square: the picture stands at its own shape.
  const whole = aspect !== undefined && aspect < 1.2;

  return (
    <li className="group relative">
      {/* The line, from under this time to under the next: every row is
          the same height, so it is one row's height long. */}
      {!last && (
        <span
          aria-hidden
          className="absolute top-[calc(50%+14px)] left-[29.5px] h-[calc(100%-20px)] w-px bg-feed-line"
        />
      )}
      <button
        type="button"
        onClick={onOpen}
        className="flex w-full items-center gap-4 rounded-[22px] p-2 pr-20 text-left transition-colors duration-150 group-hover:bg-ink/[0.035] focus-visible:bg-ink/[0.035]"
      >
        <time
          dateTime={new Date(session.updatedAt).toISOString()}
          className="w-11 shrink-0 text-center text-[13px] text-feed-meta tabular-nums"
        >
          {timeOf(session.updatedAt)}
        </time>
        {/* A 16:9 slot, so every row's text starts at the same place. A
            wide picture fills it; an upright one stands at its own shape in
            the middle of it, with nothing around it. Either way the picture
            itself has the rounded corners. */}
        <span className="grid aspect-video h-18 shrink-0 place-items-center">
          {thumbnail ? (
            <span
              style={{ '--ratio': whole ? aspect : 16 / 9 } as CSSProperties}
              className="relative aspect-(--ratio) h-full overflow-hidden rounded-[14px] bg-group ring-1 ring-ink/5"
            >
              <img
                src={thumbnail}
                alt=""
                draggable={false}
                onLoad={(event) => {
                  const image = event.currentTarget;
                  if (image.naturalHeight) {
                    setLoaded(image.naturalWidth / image.naturalHeight);
                  }
                }}
                className="absolute inset-0 size-full object-cover"
              />
              {playlist ? <PlaylistBadge count={playlist} /> : null}
            </span>
          ) : (
            // No picture: a sound shows the sound mark; anything else (a
            // PDF, text) its tool's icon. Ink on the usual grey.
            <span className="relative grid size-full place-items-center rounded-2xl bg-group text-ink ring-1 ring-ink/5">
              {tool.group === 'audio' ? <SoundMark /> : <Icon size={22} />}
              {playlist ? <PlaylistBadge count={playlist} /> : null}
            </span>
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 text-[15px] leading-snug font-medium tracking-[-0.01em] text-feed-ink">
            {session.title || tool.name}
          </span>
          <span className="flex items-center gap-2 pt-1 text-[13px] text-feed-meta">
            <span className="truncate">
              {tool.name}
              {playlist ? ' · Playlist' : ''}
            </span>
            <span
              aria-hidden
              className="size-0.75 shrink-0 rounded-full bg-feed-ring"
            />
            <span className={`flex shrink-0 items-center gap-1.5 ${look.text}`}>
              <span
                aria-hidden
                className={`size-1.5 rounded-full ${look.dot}`}
              />
              {statusLabel(session, status, progress)}
            </span>
          </span>
        </span>
      </button>
      {(status === 'done' || status === 'partial') && (
        <button
          type="button"
          aria-label={`Save ${session.title || tool.name} as a Recipe`}
          title="Save as Recipe"
          onClick={onSaveRecipe}
          className={`${rowButton} right-11`}
        >
          <Save size={13} />
        </button>
      )}
      <button
        type="button"
        aria-label={`Remove ${session.title} from History`}
        title="Remove from History"
        data-remove={session.id}
        onClick={onRemove}
        className={`${rowButton} right-3`}
      >
        <X size={13} />
      </button>
    </li>
  );
}

/** The sound mark's bars, as shares of its height: short at the ends,
 *  two tall ones either side of the middle. */
const soundBars = [16, 44, 100, 44, 24, 60, 100, 44, 16];

/** A sound's stand-in picture: a few thick rounded bars, as a waveform icon
 *  draws them. The same for every sound; not its real loudness. */
function SoundMark() {
  return (
    <span aria-hidden className="flex h-8 items-center gap-0.75">
      {soundBars.map((height, index) => (
        <span
          key={index}
          className="w-0.75 rounded-full bg-current"
          style={{ height: `${height}%` }}
        />
      ))}
    </span>
  );
}

/** A playlist's mark on its picture: the list icon and how many videos. */
function PlaylistBadge({ count }: { count: number }) {
  return (
    <span className="absolute right-1 bottom-1 flex items-center gap-1 rounded-md bg-black/60 px-1.5 py-0.5 text-[11px] leading-tight font-semibold text-white tabular-nums backdrop-blur-sm">
      <ListVideo size={11} />
      {count}
    </span>
  );
}

/**
 * Sessions by the day they were last worked on, newest day first and
 * newest first within it (as they come), each by its short date: 11 Nov,
 * with the year only when it isn't this one (7 Oct 2025). A
 * session whose tool is no longer in the app is left out.
 */
function byDay(sessions: SessionSummary[]) {
  const groups = new Map<
    string,
    { key: string; label: string; sessions: SessionSummary[] }
  >();
  const now = new Date();
  for (const session of sessions) {
    if (!tools.some((tool) => tool.id === session.toolId)) continue;
    const date = new Date(session.updatedAt);
    const key = dayKey(date);
    let group = groups.get(key);
    if (!group) {
      const label = date.toLocaleDateString(undefined, {
        day: 'numeric',
        month: 'short',
        ...(date.getFullYear() !== now.getFullYear() && { year: 'numeric' }),
      });
      group = { key, label, sessions: [] };
      groups.set(key, group);
    }
    group.sessions.push(session);
  }
  return [...groups.values()];
}

/** A local calendar day, as 2026-11-09. */
function dayKey(date: Date) {
  const pad = (part: number) => String(part).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** The time of day, 24-hour: 09:42, 15:42. */
function timeOf(at: number) {
  return new Date(at).toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
}
