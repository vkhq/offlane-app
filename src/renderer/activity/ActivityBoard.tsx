// SPDX-License-Identifier: GPL-3.0-or-later
// The Activity Board's window: a graph for each measure, the apps that used
// the most of the processor, memory and energy, and the battery's health.
// While the window shows it asks main for the latest reading every second,
// which keeps the core reading the Mac every two; out of sight, it says so
// and nothing is read for it. Last 24 Hours draws the core's history, a
// reading a minute, read a page at a time. The core reads and words every
// value; this only lays them out (see shared/launcher/activityBoard.ts).
import { useEffect, useMemo, useState } from 'react';

import type { ActivitySample } from 'offlane-core/shared/system/activity';
import {
  type BoardApp,
  type BoardLive,
  type BoardSpan,
  batteryHealth,
  boardNote,
  GRAPH_HEIGHT,
  GRAPH_WIDTH,
  graphTop,
  keepSamples,
  linePath,
  MEASURE_SPECS,
  MEASURES,
  type MeasureId,
  measureText,
  readHistory,
  SPANS,
  spanMost,
  THERMAL_TEXT,
  topText,
} from '../../shared/launcher/activityBoard';

/** How often the board asks for the latest reading: twice for each the
 *  core makes, so none is drawn late. */
const ASK_EVERY_MS = 1000;
/** How often the day's graphs ask for the history read since. */
const DAY_EVERY_MS = 60_000;

/** The least a graph scaled to its most goes up to: a watt, or 100 KB a
 *  second, so a quiet Mac's noise isn't drawn as a mountain. */
const FLOORS: Partial<Record<MeasureId, number>> = { power: 1 };
const RATE_FLOOR = 100_000;

const SPAN_ORDER: readonly BoardSpan[] = ['live', 'day'];

function useBoard() {
  const api = window.activityBoard;
  const [live, setLive] = useState<BoardLive | null>(null);
  const [liveSamples, setLiveSamples] = useState<ActivitySample[]>([]);
  const [openedAt, setOpenedAt] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    if (!api) return;
    let gone = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    /** Each round of asking, so one left over from before the board went
     *  out of sight doesn't carry on beside the next. */
    let round = 0;
    const ask = (mine: number) => {
      if (gone || mine !== round) return;
      if (document.visibilityState !== 'visible') return;
      api
        .live()
        .then((reading) => {
          if (gone || mine !== round) return;
          setFailed(null);
          setNow(Date.now());
          if (!reading) return;
          setLive(reading);
          setLiveSamples((kept) =>
            keepSamples(
              kept,
              [reading],
              reading.at - SPANS.live.keepMs,
              spanMost('live'),
            ),
          );
        })
        .catch((error: unknown) => {
          if (!gone && mine === round) {
            setFailed(error instanceof Error ? error.message : String(error));
          }
        })
        .finally(() => {
          if (!gone && mine === round) {
            timer = setTimeout(() => ask(mine), ASK_EVERY_MS);
          }
        });
    };
    // Out of sight, the Mac isn't read for the board; back in sight, it
    // starts again, and waits afresh for its first reading.
    const seen = () => {
      round += 1;
      clearTimeout(timer);
      if (document.visibilityState === 'visible') {
        setOpenedAt(Date.now());
        setNow(Date.now());
        setLive(null);
        ask(round);
      } else {
        api.stop().catch(() => {});
      }
    };
    document.addEventListener('visibilitychange', seen);
    ask(round);
    return () => {
      gone = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', seen);
      api.stop().catch(() => {});
    };
  }, [api]);

  return { api, live, liveSamples, openedAt, now, failed };
}

/** The day's history, read while Last 24 Hours shows, and what was read
 *  since added each minute. */
function useDay(on: boolean) {
  const api = window.activityBoard;
  const [samples, setSamples] = useState<ActivitySample[]>([]);
  const [read, setRead] = useState(false);
  useEffect(() => {
    if (!api || !on) return;
    let gone = false;
    let last: number | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const readMore = () => {
      const from = last;
      readHistory((after) => api.history(after), from)
        .then((more) => {
          if (gone) return;
          if (more.length > 0) last = more[more.length - 1].at;
          // Read from the start, the history is drawn as it now is: what
          // was kept from before may have been let go of meanwhile.
          setSamples((kept) =>
            keepSamples(
              from === null ? [] : kept,
              more,
              Date.now() - SPANS.day.keepMs,
              spanMost('day'),
            ),
          );
          setRead(true);
        })
        .catch(() => {})
        .finally(() => {
          if (!gone) timer = setTimeout(readMore, DAY_EVERY_MS);
        });
    };
    readMore();
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [api, on]);
  return { samples, read };
}

export function ActivityBoard() {
  const { api, live, liveSamples, openedAt, now, failed } = useBoard();
  const [span, setSpan] = useState<BoardSpan>('live');
  const day = useDay(span === 'day');
  const samples = span === 'live' ? liveSamples : day.samples;
  const to = span === 'live' ? (live?.at ?? now) : now;
  const from = to - SPANS[span].keepMs;
  const note = api
    ? (failed ?? boardNote(live, openedAt, now))
    : 'The Activity Board needs macOS.';
  const dayNote =
    span === 'day' && day.read && day.samples.length === 0
      ? 'No history yet. A reading is kept each minute while the launcher is on and Keep a Day of History is on in Settings › Launcher.'
      : null;
  const shown = MEASURES.filter(
    (id) => id !== 'battery' || live === null || live.battery !== null,
  );

  return (
    <div className="flex h-full flex-col bg-canvas text-ink">
      <header className="app-drag flex h-13 shrink-0 items-center gap-3 border-b border-rule pr-4 pl-24">
        <h1 className="text-[13px] font-semibold">Activity Board</h1>
        {live?.thermal && (
          <p className="truncate text-[12px] text-ink-soft">
            Heat: {THERMAL_TEXT[live.thermal]}
          </p>
        )}
        <div
          role="radiogroup"
          aria-label="Graphs Over"
          className="app-no-drag ml-auto flex items-center gap-0.5 rounded-lg bg-field p-0.5"
        >
          {SPAN_ORDER.map((one) => (
            <button
              key={one}
              type="button"
              role="radio"
              aria-checked={span === one}
              onClick={() => setSpan(one)}
              className={`h-6 rounded-md px-2.5 text-[12px] font-medium ${
                span === one
                  ? 'bg-canvas text-ink shadow-float'
                  : 'text-ink-soft'
              }`}
            >
              {SPANS[one].title}
            </button>
          ))}
        </div>
      </header>
      <main className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-5 py-4">
        {(note || dayNote) && (
          <div
            role="status"
            className="flex flex-col gap-1 text-[13px] text-ink-soft"
          >
            {note && <p>{note}</p>}
            {dayNote && <p>{dayNote}</p>}
          </div>
        )}
        <section
          aria-label="Graphs"
          className="grid grid-cols-[repeat(auto-fill,minmax(250px,1fr))] gap-3"
        >
          {shown.map((id) => (
            <MeasureCard
              key={id}
              id={id}
              live={live}
              samples={samples}
              from={from}
              to={to}
              everyMs={SPANS[span].everyMs}
            />
          ))}
        </section>
        <TopApps live={live} />
        {live?.battery && <BatteryHealth live={live} />}
      </main>
    </div>
  );
}

/** One measure: its name, what it says now, and its graph. */
function MeasureCard({
  id,
  live,
  samples,
  from,
  to,
  everyMs,
}: {
  id: MeasureId;
  live: BoardLive | null;
  samples: readonly ActivitySample[];
  from: number;
  to: number;
  everyMs: number;
}) {
  const spec = MEASURE_SPECS[id];
  const text = measureText(id, live);
  const top = useMemo(() => {
    if (spec.scale === 'share') return 1;
    if (spec.scale === 'charge') return 100;
    const values = samples.flatMap((sample) =>
      spec.lines
        .map((line) => line.read(sample))
        .filter((value): value is number => value !== null),
    );
    return graphTop(values, FLOORS[id] ?? RATE_FLOOR);
  }, [id, spec, samples]);
  const paths = spec.lines.map((line) =>
    linePath(samples, line.read, { from, to, top, everyMs }),
  );
  const labelled = spec.lines.length > 1;
  return (
    <article
      aria-label={spec.title}
      className="flex flex-col gap-2 rounded-xl border border-rule bg-card p-3"
    >
      <header className="flex items-baseline gap-2">
        <h2 className="text-[12px] font-semibold text-ink-soft">
          {spec.title}
        </h2>
        <p className="ml-auto truncate text-[13px] font-semibold tabular-nums">
          {text.value}
        </p>
      </header>
      <p className="-mt-1.5 truncate text-[12px] text-ink-faint tabular-nums">
        {text.detail}
      </p>
      <div className="relative">
        <svg
          viewBox={`0 0 ${GRAPH_WIDTH} ${GRAPH_HEIGHT}`}
          preserveAspectRatio="none"
          role="img"
          aria-label={`${spec.title} graph, now ${text.value}`}
          className="h-20 w-full rounded-md bg-well"
        >
          {paths.map((d, at) =>
            d ? (
              <path
                key={spec.lines[at].name}
                d={d}
                fill="none"
                strokeWidth={at === 0 ? 1.5 : 1}
                vectorEffect="non-scaling-stroke"
                className={at === 0 ? 'stroke-accent' : 'stroke-flow'}
              />
            ) : null,
          )}
        </svg>
        {spec.scale === 'most' && (
          <p className="absolute top-1 right-1.5 text-[10px] text-ink-faint tabular-nums">
            {topText(id, top)}
          </p>
        )}
      </div>
      {labelled && (
        <ul className="flex gap-3 text-[11px] text-ink-soft">
          {spec.lines.map((line, at) => (
            <li key={line.name} className="flex items-center gap-1">
              <span
                aria-hidden
                className={`size-2 rounded-full ${at === 0 ? 'bg-accent' : 'bg-flow'}`}
              />
              {line.name}
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}

const APP_LISTS: readonly { key: keyof BoardLive['apps']; title: string }[] = [
  { key: 'cpu', title: 'CPU' },
  { key: 'memory', title: 'Memory' },
  { key: 'energy', title: 'Energy' },
];

/** The apps that used the most of each measure, as the latest reading
 *  says. */
function TopApps({ live }: { live: BoardLive | null }) {
  return (
    <section aria-labelledby="top-apps" className="flex flex-col gap-2">
      <h2 id="top-apps" className="text-[12px] font-semibold text-ink-soft">
        Using the Most
      </h2>
      <div className="grid grid-cols-3 gap-3">
        {APP_LISTS.map(({ key, title }) => (
          <AppList key={key} title={title} apps={live?.apps[key] ?? []} />
        ))}
      </div>
    </section>
  );
}

function AppList({
  title,
  apps,
}: {
  title: string;
  apps: readonly BoardApp[];
}) {
  return (
    <div className="flex min-w-0 flex-col rounded-xl border border-rule bg-card px-3 py-2">
      <h3 className="pb-1 text-[12px] font-semibold text-ink-soft">{title}</h3>
      {apps.length === 0 ? (
        <p className="py-1 text-[12px] text-ink-faint">Nothing measured yet</p>
      ) : (
        <ol aria-label={`Using the Most ${title}`}>
          {apps.map((app, at) => (
            <li
              key={`${app.name} ${at}`}
              className="flex h-7 items-center gap-2 border-t border-rule first:border-t-0"
            >
              <span className="min-w-0 flex-1 truncate text-[12px]">
                {app.name}
              </span>
              <span className="shrink-0 text-[12px] text-ink-soft tabular-nums">
                {app.text}
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/** The battery's health, as its controller says it. */
function BatteryHealth({ live }: { live: BoardLive }) {
  if (!live.battery) return null;
  return (
    <section aria-labelledby="battery-health" className="flex flex-col gap-2">
      <h2
        id="battery-health"
        className="text-[12px] font-semibold text-ink-soft"
      >
        Battery Health
      </h2>
      <dl className="grid grid-cols-[max-content_1fr] gap-x-6 rounded-xl border border-rule bg-card px-3 py-2 text-[12px]">
        {batteryHealth(live.battery).map(({ label, value }) => (
          <div key={label} className="contents">
            <dt className="py-1 text-ink-soft">{label}</dt>
            <dd
              className={`py-1 tabular-nums ${
                label === 'Condition' && live.battery?.worn
                  ? 'text-brand-text'
                  : ''
              }`}
            >
              {value}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
