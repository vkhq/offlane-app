// SPDX-License-Identifier: GPL-3.0-or-later
// Disk Tidy's window: three parts, each scanned when the person asks.
// Clean Up lists caches, logs, build output, old downloads and the Trash;
// Duplicates lists copies and pictures that look alike; Apps lists apps
// not opened for a while, what removed apps left, and login items. Each
// lists its sections with their sizes, a tick on each row that may go,
// and Move to Trash, which asks first. The core finds everything, says why
// it may go and ticks what it is sure of; the window only lays it out and
// keeps the ticks (see shared/launcher/diskTidy.ts). Rows are read a page
// at a time, and named to the core only by the ids its scan gave.
import {
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';

import { sizeText } from 'offlane-core/shared/launcher/held';
import {
  type AppTidyGroup,
  type AppTidyItem,
  type AppTidyReport,
  type AppTidySection,
  appKeptText,
  appMoveRefusal,
  appTidySize,
  DEFAULT_UNUSED_MONTHS,
  UNUSED_MONTHS,
} from 'offlane-core/shared/tidy/apps';
import {
  DUPLICATE_KINDS,
  DUPLICATE_PLACES,
  DUPLICATE_SECTIONS,
  DUPLICATE_SIZES,
  type DuplicateFile,
  type DuplicateGroup,
  type DuplicateKind,
  type DuplicatePlace,
  type DuplicateReport,
  keeperText,
} from 'offlane-core/shared/tidy/duplicates';
import {
  DEFAULT_DOWNLOAD_AGE,
  DOWNLOAD_AGES,
  keptText,
  moveRefusal,
  sureText,
  type TidyGroup,
  type TidyItem,
  type TidyReport,
  type TidyRuleId,
  tidyRule,
  tidySize,
} from 'offlane-core/shared/tidy/rules';
import {
  addPage,
  appsMovable,
  daysText,
  diskMovable,
  type DuplicateChoice,
  duplicateFiles,
  FIRST_DUPLICATE_CHOICE,
  groupRefusals,
  keptTicks,
  monthsText,
  moveQuestion,
  PART_INTROS,
  PART_TITLES,
  ruleTicks,
  scannedText,
  smallestText,
  TIDY_PARTS,
  type TidyPart,
  tickedSum,
  ticksWith,
  withSection,
  withTick,
} from '../../shared/launcher/diskTidy';
import { goButton, softButton } from '../toolkit/styles';

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/** A page of rows as the core gives it. */
interface Paged<I> {
  items: I[];
  next: number | null;
}

/** One unit a tick is on: a row, or a file of a group of copies. */
interface Unit {
  id: string;
  ticked: boolean;
  bytes: number;
}

/**
 * A part's rows, by section, read a page at a time, and the ticks on them.
 * A fresh scan's rows come ticked as the core ticked them; rows read again
 * after a move keep the ticks the person chose, less what went.
 */
function useRows<K extends string, I extends { id: string }>(
  read: (key: K, offset?: number) => Promise<Paged<I>>,
  units: (item: I) => Unit[],
  canGo: (unit: Unit) => boolean,
) {
  const [rows, setRows] = useState<Partial<Record<K, Paged<I>>>>({});
  const [ticked, setTicked] = useState<Set<string>>(() => new Set());
  /** The units the ticks have been decided for, so a row read again isn't
   *  ticked again after the person unticked it. */
  const seen = useRef(new Set<string>());

  const take = useCallback(
    (items: readonly I[], fresh: boolean) => {
      const all = items.flatMap(units);
      const before = fresh ? new Set<string>() : new Set(seen.current);
      if (fresh) seen.current = new Set();
      for (const unit of all) seen.current.add(unit.id);
      setTicked((now) =>
        ticksWith(fresh ? new Set() : now, before, all, canGo),
      );
      return all;
    },
    [units, canGo],
  );

  /** Reads each section's first page afresh: after a scan (`fresh`), or
   *  after a move, when what went is no longer there. */
  const readFirst = useCallback(
    async (keys: readonly K[], fresh: boolean) => {
      const pages = await Promise.all(keys.map((key) => read(key)));
      const all = take(
        pages.flatMap((page) => page.items),
        fresh,
      );
      if (!fresh) setTicked((now) => keptTicks(now, all));
      setRows(
        Object.fromEntries(keys.map((key, at) => [key, pages[at]])) as Partial<
          Record<K, Paged<I>>
        >,
      );
    },
    [read, take],
  );

  /** The next page of one section. */
  const readMore = useCallback(
    async (key: K) => {
      const shown = rows[key];
      if (!shown || shown.next === null) return;
      const page = await read(key, shown.next);
      take(page.items, false);
      setRows((now) => {
        const kept = now[key];
        if (!kept) return now;
        return {
          ...now,
          [key]: {
            items: addPage(kept.items, page.items),
            next: page.next,
          },
        };
      });
    },
    [rows, read, take],
  );

  const all = Object.values<Paged<I> | undefined>(rows).flatMap(
    (page) => page?.items ?? [],
  );
  return {
    rows,
    ticked,
    setTicked,
    readFirst,
    readMore,
    units: all.flatMap(units),
  };
}

export function DiskTidy() {
  const api = window.diskTidy;
  const [part, setPart] = useState<TidyPart>('disk');
  return (
    <div className="flex h-full flex-col bg-canvas text-ink">
      <header className="app-drag flex h-13 shrink-0 items-center gap-3 border-b border-rule pr-4 pl-24">
        <h1 className="text-[13px] font-semibold">Disk Tidy</h1>
        <div
          role="radiogroup"
          aria-label="Part"
          className="app-no-drag ml-auto flex items-center gap-0.5 rounded-lg bg-field p-0.5"
        >
          {TIDY_PARTS.map((one) => (
            <button
              key={one}
              type="button"
              role="radio"
              aria-checked={part === one}
              onClick={() => setPart(one)}
              className={`h-6 cursor-pointer rounded-md px-2.5 text-[12px] font-medium ${
                part === one
                  ? 'bg-canvas text-ink shadow-float'
                  : 'text-ink-soft hover:text-ink'
              }`}
            >
              {PART_TITLES[one]}
            </button>
          ))}
        </div>
      </header>
      {api ? (
        // Each part keeps its scan and ticks while another shows.
        <>
          <DiskPart api={api} shown={part === 'disk'} />
          <DuplicatesPart api={api} shown={part === 'duplicates'} />
          <AppsPart api={api} shown={part === 'apps'} />
        </>
      ) : (
        <p role="status" className="px-5 py-4 text-[13px] text-ink-soft">
          Disk Tidy needs macOS.
        </p>
      )}
    </div>
  );
}

type Api = NonNullable<Window['diskTidy']>;

/** What a part is doing now, for its buttons and its status line. */
type Busy = 'scan' | 'move' | 'empty' | null;

/** A part's shared state: its status line, its error, and whether it is
 *  busy. */
function usePartState() {
  const [busy, setBusy] = useState<Busy>(null);
  const [said, setSaid] = useState('');
  const [error, setError] = useState('');
  /** Runs some work, with the part busy meanwhile. */
  const run = useCallback(async (what: Busy, work: () => Promise<void>) => {
    setBusy(what);
    setError('');
    try {
      await work();
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(null);
    }
  }, []);
  return { busy, said, setSaid, error, run };
}

// ---- Clean Up

const diskUnits = (item: TidyItem): Unit[] => [item];
const diskCanGo = (unit: Unit) => diskMovable(unit as TidyItem);

function DiskPart({ api, shown }: { api: Api; shown: boolean }) {
  const [report, setReport] = useState<TidyReport | null>(null);
  const [age, setAge] = useState(DEFAULT_DOWNLOAD_AGE);
  const state = usePartState();
  const read = useCallback(
    (rule: TidyRuleId, offset?: number) => api.items(rule, offset),
    [api],
  );
  const rows = useRows(read, diskUnits, diskCanGo);
  const { readFirst } = rows;

  const show = useCallback(
    async (fresh: TidyReport | null, isNew: boolean) => {
      setReport(fresh);
      if (!fresh) return;
      setAge(fresh.downloadAge);
      await readFirst(
        fresh.groups.filter((g) => g.count > 0).map((g) => g.rule),
        isNew,
      );
    },
    [readFirst],
  );

  useEffect(() => {
    api.reports().then(
      (last) => void show(last.disk, true).catch(() => {}),
      () => {},
    );
  }, [api, show]);

  const scan = () =>
    state.run('scan', async () => {
      state.setSaid('');
      await show(await api.scan(age), true);
    });
  const sum = tickedSum(rows.units, rows.ticked, diskCanGo);
  const move = () =>
    state.run('move', async () => {
      const moved = await api.trash(sum.ids);
      state.setSaid(moved.text);
      await show((await api.reports()).disk, false);
    });
  const empty = () =>
    state.run('empty', async () => {
      await api.emptyTrash();
      state.setSaid('The Trash was emptied.');
      await show((await api.reports()).disk, false);
    });

  return (
    <PartFrame
      shown={shown}
      part="disk"
      scannedAt={report?.scannedAt ?? null}
      busy={state.busy}
      onScan={scan}
      options={
        <Choice
          label="Downloads Older Than"
          value={age}
          offered={DOWNLOAD_AGES}
          text={daysText}
          onChange={setAge}
        />
      }
      summary={
        report && (
          <>
            {`Found ${sizeText(report.bytes)} in ${countOf(report.count, 'item')}; ${sizeText(report.movableBytes)} of it can go now.`}
            {report.fullDiskAccess && <Notice text={report.fullDiskAccess} />}
          </>
        )
      }
      said={state.said}
      error={state.error}
      move={
        <MoveBar
          count={sum.count}
          bytes={sum.bytes}
          busy={state.busy}
          onMove={move}
        />
      }
    >
      {report?.groups.map((group) => (
        <DiskSection
          key={group.rule}
          group={group}
          page={rows.rows[group.rule]}
          ticked={rows.ticked}
          busy={state.busy}
          onTick={(id, on) => rows.setTicked((now) => withTick(now, id, on))}
          onAll={(items, on) =>
            rows.setTicked((now) => withSection(now, items, diskCanGo, on))
          }
          onMore={() => void rows.readMore(group.rule).catch(() => {})}
          onEmpty={empty}
        />
      ))}
    </PartFrame>
  );
}

function DiskSection({
  group,
  page,
  ticked,
  busy,
  onTick,
  onAll,
  onMore,
  onEmpty,
}: {
  group: TidyGroup;
  page: Paged<TidyItem> | undefined;
  ticked: ReadonlySet<string>;
  busy: Busy;
  onTick: (id: string, on: boolean) => void;
  onAll: (items: readonly TidyItem[], on: boolean) => void;
  onMore: () => void;
  onEmpty: () => void;
}) {
  const rule = tidyRule(group.rule);
  const items = page?.items ?? [];
  const ticks = ruleTicks(group.rule);
  return (
    <SectionFrame
      title={group.title}
      why={group.why}
      sure={sureText(group.sure)}
      size={group.count > 0 ? tidySize(group.bytes, group.whole) : null}
      note={
        group.state === 'blocked'
          ? 'macOS wouldn’t let this be read.'
          : group.count === 0
            ? 'Nothing found.'
            : null
      }
      allTicked={
        ticks && items.some(diskMovable)
          ? items.filter(diskMovable).every((item) => ticked.has(item.id))
          : null
      }
      onAll={(on) => onAll(items, on)}
      action={
        rule.action === 'empty' && group.count > 0 ? (
          <Sure
            action="Empty Trash"
            question="Empty the Trash? What is in it can’t be brought back."
            disabled={busy !== null}
            onYes={onEmpty}
          />
        ) : null
      }
      more={page?.next != null ? onMore : null}
    >
      {items.map((item) => (
        <ItemRow
          key={item.id}
          label={item.label}
          detail={
            keptText(item.kept) ?? (ticks ? null : moveRefusal(rule, item))
          }
          size={tidySize(item.bytes, item.whole)}
          tick={ticks && diskMovable(item) ? ticked.has(item.id) : null}
          onTick={(on) => onTick(item.id, on)}
        />
      ))}
    </SectionFrame>
  );
}

// ---- Duplicates

const groupUnits = (group: DuplicateGroup): Unit[] => group.files;
const anyCanGo = () => true;

function DuplicatesPart({ api, shown }: { api: Api; shown: boolean }) {
  const [report, setReport] = useState<DuplicateReport | null>(null);
  const [choice, setChoice] = useState<DuplicateChoice>(FIRST_DUPLICATE_CHOICE);
  const state = usePartState();
  const read = useCallback(
    (kind: DuplicateKind, offset?: number) =>
      api.duplicatesGroups(kind, offset).then((page) => ({
        items: page.groups,
        next: page.next,
      })),
    [api],
  );
  const rows = useRows(read, groupUnits, anyCanGo);
  const { readFirst } = rows;

  const show = useCallback(
    async (fresh: DuplicateReport | null, isNew: boolean) => {
      setReport(fresh);
      if (!fresh) return;
      setChoice({
        places: fresh.places.map((one) => one.place),
        smallest: fresh.smallest,
        pictures: fresh.pictures,
      });
      await readFirst(
        DUPLICATE_KINDS.filter((kind) => fresh[kind].groups > 0),
        isNew,
      );
    },
    [readFirst],
  );

  useEffect(() => {
    api.reports().then(
      (last) => void show(last.duplicates, true).catch(() => {}),
      () => {},
    );
  }, [api, show]);

  const scan = () =>
    state.run('scan', async () => {
      state.setSaid('');
      await show(await api.duplicatesScan(choice), true);
    });
  const groups = DUPLICATE_KINDS.flatMap(
    (kind) => rows.rows[kind]?.items ?? [],
  );
  const refusals = groupRefusals(groups, rows.ticked);
  const sum = tickedSum(duplicateFiles(groups), rows.ticked, anyCanGo);
  const move = () =>
    state.run('move', async () => {
      const moved = await api.duplicatesTrash(sum.ids);
      state.setSaid(moved.text);
      await show((await api.reports()).duplicates, false);
    });
  const place = (one: DuplicatePlace, on: boolean) =>
    setChoice((now) => ({
      ...now,
      places: DUPLICATE_PLACES.filter((p) =>
        p === one ? on : now.places.includes(p),
      ),
    }));

  return (
    <PartFrame
      shown={shown}
      part="duplicates"
      scannedAt={report?.scannedAt ?? null}
      busy={state.busy}
      scanDisabled={choice.places.length === 0}
      onScan={scan}
      options={
        <>
          <fieldset className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <legend className="sr-only">Look In</legend>
            {DUPLICATE_PLACES.map((one) => (
              <label
                key={one}
                className="flex cursor-pointer items-center gap-1.5 text-[12px]"
              >
                <input
                  type="checkbox"
                  checked={choice.places.includes(one)}
                  onChange={(event) => place(one, event.target.checked)}
                  className="size-3.5 accent-ink"
                />
                {one}
              </label>
            ))}
          </fieldset>
          <Choice
            label="Files From"
            value={choice.smallest}
            offered={DUPLICATE_SIZES}
            text={smallestText}
            onChange={(smallest) => setChoice((now) => ({ ...now, smallest }))}
          />
          <label className="flex cursor-pointer items-center gap-1.5 text-[12px]">
            <input
              type="checkbox"
              checked={choice.pictures}
              onChange={(event) =>
                setChoice((now) => ({ ...now, pictures: event.target.checked }))
              }
              className="size-3.5 accent-ink"
            />
            Similar Pictures
          </label>
        </>
      }
      summary={
        report && (
          <>
            {report.text}
            {report.blocked && <Notice text={report.blocked} />}
          </>
        )
      }
      said={state.said}
      error={state.error}
      move={
        <MoveBar
          count={sum.count}
          bytes={sum.bytes}
          busy={state.busy}
          refused={refusals.size > 0}
          onMove={move}
        />
      }
    >
      {report &&
        DUPLICATE_KINDS.filter(
          (kind) => kind === 'same' || report.pictures,
        ).map((kind) => {
          const page = rows.rows[kind];
          return (
            <SectionFrame
              key={kind}
              title={DUPLICATE_SECTIONS[kind].title}
              why={DUPLICATE_SECTIONS[kind].why}
              sure={null}
              size={
                report[kind].groups > 0
                  ? `${sizeText(report[kind].spareBytes)} spare`
                  : null
              }
              note={report[kind].groups === 0 ? 'Nothing found.' : null}
              allTicked={null}
              onAll={() => {}}
              action={null}
              more={
                page?.next != null
                  ? () => void rows.readMore(kind).catch(() => {})
                  : null
              }
            >
              {(page?.items ?? []).map((group) => (
                <DuplicateRows
                  key={group.id}
                  kind={kind}
                  group={group}
                  ticked={rows.ticked}
                  refusal={refusals.get(group.id) ?? null}
                  onTick={(id, on) =>
                    rows.setTicked((now) => withTick(now, id, on))
                  }
                />
              ))}
            </SectionFrame>
          );
        })}
    </PartFrame>
  );
}

/** One group of copies or similar pictures: its heading, then a row for
 *  each file, the one suggested to keep first. */
function DuplicateRows({
  kind,
  group,
  ticked,
  refusal,
  onTick,
}: {
  kind: DuplicateKind;
  group: DuplicateGroup;
  ticked: ReadonlySet<string>;
  refusal: string | null;
  onTick: (id: string, on: boolean) => void;
}) {
  const detail = (file: DuplicateFile) =>
    [
      file.keep ? keeperText(kind) : null,
      file.width && file.height ? `${file.width} × ${file.height}` : null,
    ]
      .filter(Boolean)
      .join(' ') || null;
  return (
    <li className="flex flex-col py-1">
      <p className="flex items-baseline gap-2 py-1 text-[12px] font-semibold text-ink-soft">
        <span className="min-w-0 flex-1 truncate">{group.title}</span>
        <span className="shrink-0 font-normal tabular-nums">
          {`${sizeText(group.spareBytes)} spare`}
        </span>
      </p>
      <ul>
        {group.files.map((file) => (
          <ItemRow
            key={file.id}
            label={file.label}
            detail={detail(file)}
            size={sizeText(file.bytes)}
            tick={ticked.has(file.id)}
            onTick={(on) => onTick(file.id, on)}
          />
        ))}
      </ul>
      {refusal && <p className="py-1 text-[12px] text-brand">{refusal}</p>}
    </li>
  );
}

// ---- Apps

const appUnits = (item: AppTidyItem): Unit[] => [item];
const appCanGo = (unit: Unit) => appsMovable(unit as AppTidyItem);

function AppsPart({ api, shown }: { api: Api; shown: boolean }) {
  const [report, setReport] = useState<AppTidyReport | null>(null);
  const [months, setMonths] = useState(DEFAULT_UNUSED_MONTHS);
  const state = usePartState();
  const read = useCallback(
    (section: AppTidySection, offset?: number) =>
      api.appsItems(section, offset),
    [api],
  );
  const rows = useRows(read, appUnits, appCanGo);
  const { readFirst } = rows;

  const show = useCallback(
    async (fresh: AppTidyReport | null, isNew: boolean) => {
      setReport(fresh);
      if (!fresh) return;
      setMonths(fresh.months);
      await readFirst(
        fresh.groups.filter((g) => g.count > 0).map((g) => g.section),
        isNew,
      );
    },
    [readFirst],
  );

  useEffect(() => {
    api.reports().then(
      (last) => void show(last.apps, true).catch(() => {}),
      () => {},
    );
  }, [api, show]);

  const scan = () =>
    state.run('scan', async () => {
      state.setSaid('');
      await show(await api.appsScan(months), true);
    });
  const sum = tickedSum(rows.units, rows.ticked, appCanGo);
  const move = () =>
    state.run('move', async () => {
      const moved = await api.appsTrash(sum.ids);
      state.setSaid(moved.text);
      await show((await api.reports()).apps, false);
    });

  return (
    <PartFrame
      shown={shown}
      part="apps"
      scannedAt={report?.scannedAt ?? null}
      busy={state.busy}
      onScan={scan}
      options={
        <Choice
          label="Unused For"
          value={months}
          offered={UNUSED_MONTHS}
          text={monthsText}
          onChange={setMonths}
        />
      }
      summary={
        report &&
        `Found ${sizeText(report.bytes)} in ${countOf(report.count, 'item')}; ${sizeText(report.movableBytes)} of it can go now.`
      }
      said={state.said}
      error={state.error}
      move={
        <MoveBar
          count={sum.count}
          bytes={sum.bytes}
          busy={state.busy}
          onMove={move}
        />
      }
    >
      {report?.groups.map((group) => (
        <AppsSection
          key={group.section}
          group={group}
          page={rows.rows[group.section]}
          ticked={rows.ticked}
          onTick={(id, on) => rows.setTicked((now) => withTick(now, id, on))}
          onAll={(items, on) =>
            rows.setTicked((now) => withSection(now, items, appCanGo, on))
          }
          onMore={() => void rows.readMore(group.section).catch(() => {})}
        />
      ))}
    </PartFrame>
  );
}

function AppsSection({
  group,
  page,
  ticked,
  onTick,
  onAll,
  onMore,
}: {
  group: AppTidyGroup;
  page: Paged<AppTidyItem> | undefined;
  ticked: ReadonlySet<string>;
  onTick: (id: string, on: boolean) => void;
  onAll: (items: readonly AppTidyItem[], on: boolean) => void;
  onMore: () => void;
}) {
  const items = page?.items ?? [];
  const going = items.filter(appsMovable);
  return (
    <SectionFrame
      title={group.title}
      why={group.why}
      sure={sureText(group.sure)}
      size={group.count > 0 ? appTidySize(group.bytes, group.whole) : null}
      note={
        group.note ??
        (group.state === 'blocked'
          ? 'macOS wouldn’t let this be read.'
          : group.count === 0
            ? 'Nothing found.'
            : null)
      }
      allTicked={
        going.length > 0 ? going.every((item) => ticked.has(item.id)) : null
      }
      onAll={(on) => onAll(items, on)}
      action={null}
      more={page?.next != null ? onMore : null}
    >
      {items.map((item) => {
        const canGo = appsMovable(item);
        const why = appKeptText(item.kept) ?? appMoveRefusal(item);
        return (
          <ItemRow
            key={item.id}
            label={item.label}
            detail={
              canGo ? item.detail : [item.detail, why].filter(Boolean).join(' ')
            }
            size={item.bytes > 0 ? appTidySize(item.bytes, item.whole) : null}
            tick={canGo ? ticked.has(item.id) : null}
            onTick={(on) => onTick(item.id, on)}
          />
        );
      })}
    </SectionFrame>
  );
}

// ---- Parts every part is made of

const countOf = (count: number, what: string) =>
  `${count.toLocaleString('en-GB')} ${what}${count === 1 ? '' : 's'}`;

/** A part: its scan bar (what it looks through, its choices and Scan), its
 *  sections, and the bar that moves what is ticked to the Trash. */
function PartFrame({
  shown,
  part,
  scannedAt,
  busy,
  scanDisabled = false,
  onScan,
  options,
  summary,
  said,
  error,
  move,
  children,
}: {
  shown: boolean;
  part: TidyPart;
  scannedAt: number | null;
  busy: Busy;
  scanDisabled?: boolean;
  onScan: () => void;
  options: ReactNode;
  summary: ReactNode;
  said: string;
  error: string;
  move: ReactNode;
  children: ReactNode;
}) {
  const scanned = scannedAt !== null;
  return (
    <div className={`${shown ? 'flex' : 'hidden'} min-h-0 flex-1 flex-col`}>
      <main className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-4">
        <section
          aria-label={`Scan ${PART_TITLES[part]}`}
          className="flex flex-col gap-2 rounded-xl border border-rule bg-card p-3"
        >
          <p className="text-[13px] text-ink-soft">{PART_INTROS[part]}</p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {options}
            <button
              type="button"
              onClick={onScan}
              disabled={busy !== null || scanDisabled}
              className={`${goButton} ml-auto`}
            >
              {busy === 'scan' ? 'Scanning…' : scanned ? 'Scan Again' : 'Scan'}
            </button>
          </div>
        </section>
        <div
          role="status"
          className="flex flex-col gap-1 text-[13px] text-ink-soft"
        >
          {busy === 'scan' && <p>Scanning. This can take a few minutes.</p>}
          {scanned && busy !== 'scan' && (
            <p>
              {scannedText(scannedAt, Date.now())}. {summary}
            </p>
          )}
          {said && <p>{said}</p>}
        </div>
        {error && (
          <p role="alert" className="text-[13px] text-red-600">
            {error}
          </p>
        )}
        {busy !== 'scan' && children}
      </main>
      {scanned && move}
    </div>
  );
}

/** One section: its heading with how sure we are and its size, why its
 *  rows may go, then the rows and Show More. */
function SectionFrame({
  title,
  why,
  sure,
  size,
  note,
  allTicked,
  onAll,
  action,
  more,
  children,
}: {
  title: string;
  why: string;
  sure: string | null;
  size: string | null;
  note: string | null;
  /** Whether every row that may go is ticked; null where none may. */
  allTicked: boolean | null;
  onAll: (on: boolean) => void;
  action: ReactNode;
  more: (() => void) | null;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={title}
      className="flex flex-col rounded-xl border border-rule bg-card px-3 py-2"
    >
      <header className="flex items-center gap-2">
        <h2 className="text-[13px] font-semibold">{title}</h2>
        {sure && <span className="text-[12px] text-ink-faint">{sure}</span>}
        <span className="ml-auto shrink-0 text-[12px] text-ink-soft tabular-nums">
          {size}
        </span>
        {allTicked !== null && (
          <button
            type="button"
            onClick={() => onAll(!allTicked)}
            aria-label={`${allTicked ? 'Untick' : 'Tick'} All in ${title}`}
            className={softButton}
          >
            {allTicked ? 'Untick All' : 'Tick All'}
          </button>
        )}
        {action}
      </header>
      <p className="text-[12px] text-ink-soft">{why}</p>
      {note && <p className="pt-1 text-[12px] text-ink-faint">{note}</p>}
      <ul aria-label={title} className="pt-1">
        {children}
      </ul>
      {more && (
        <button
          type="button"
          onClick={more}
          className={`${softButton} self-start`}
        >
          Show More
        </button>
      )}
    </section>
  );
}

/** One thing found: a tick where it may go, where it is, what it is, and
 *  its size. */
function ItemRow({
  label,
  detail,
  size,
  tick,
  onTick,
}: {
  label: string;
  detail: string | null;
  size: string | null;
  /** Whether it is ticked; null where it can't go. */
  tick: boolean | null;
  onTick: (on: boolean) => void;
}) {
  const input = useId();
  return (
    <li className="flex items-center gap-2 border-t border-rule py-1.5 first:border-t-0">
      {tick !== null ? (
        <input
          id={input}
          type="checkbox"
          checked={tick}
          onChange={(event) => onTick(event.target.checked)}
          className="size-3.5 shrink-0 accent-ink"
        />
      ) : (
        <span aria-hidden className="size-3.5 shrink-0" />
      )}
      <label
        htmlFor={tick !== null ? input : undefined}
        className="min-w-0 flex-1"
      >
        <span className="block truncate text-[12px]">{label}</span>
        {detail && (
          <span className="block truncate text-[12px] text-ink-faint">
            {detail}
          </span>
        )}
      </label>
      {size && (
        <span className="shrink-0 text-[12px] text-ink-soft tabular-nums">
          {size}
        </span>
      )}
    </li>
  );
}

/** A choice of one value from those offered. */
function Choice<T extends number>({
  label,
  value,
  offered,
  text,
  onChange,
}: {
  label: string;
  value: number;
  offered: readonly T[];
  text: (value: T) => string;
  onChange: (value: T) => void;
}) {
  return (
    <label className="flex items-center gap-1.5 text-[12px] text-ink-soft">
      {label}
      <select
        value={value}
        onChange={(event) => onChange(Number(event.target.value) as T)}
        className="h-6.5 cursor-pointer rounded-md bg-field px-1.5 text-[12px] text-ink"
      >
        {offered.map((one) => (
          <option key={one} value={one}>
            {text(one)}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Something macOS kept from the scan, with the way to allow it. */
function Notice({ text }: { text: string }) {
  return (
    <span className="mt-1 flex items-center gap-2">
      <span className="min-w-0 flex-1">{text}</span>
      <button
        type="button"
        onClick={() =>
          void window.downloader?.openPrivacySettings().catch(() => {})
        }
        className={softButton}
      >
        Open System Settings
      </button>
    </span>
  );
}

/** What is ticked and its size, and Move to Trash, which asks first. */
function MoveBar({
  count,
  bytes,
  busy,
  refused = false,
  onMove,
}: {
  count: number;
  bytes: number;
  busy: Busy;
  refused?: boolean;
  onMove: () => void;
}) {
  return (
    <footer className="flex h-12 shrink-0 items-center gap-3 border-t border-rule px-5">
      <p className="min-w-0 flex-1 truncate text-[12px] text-ink-soft tabular-nums">
        {count === 0
          ? 'Nothing ticked'
          : `${countOf(count, 'item')} ticked, ${sizeText(bytes)}`}
      </p>
      <Sure
        action="Move to Trash"
        question={moveQuestion(count, bytes)}
        disabled={count === 0 || refused || busy !== null}
        primary
        onYes={onMove}
      />
    </footer>
  );
}

/** A button that asks before what it does: the question, then the same
 *  word to do it, or Cancel. */
function Sure({
  action,
  question,
  disabled,
  primary = false,
  onYes,
}: {
  action: string;
  question: string;
  disabled: boolean;
  primary?: boolean;
  onYes: () => void;
}) {
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    if (disabled) setAsking(false);
  }, [disabled]);
  if (!asking) {
    return (
      <button
        type="button"
        disabled={disabled}
        onClick={() => setAsking(true)}
        className={primary ? goButton : softButton}
      >
        {`${action}…`}
      </button>
    );
  }
  return (
    <div
      role="group"
      aria-label={question}
      className="flex shrink-0 items-center gap-1"
    >
      <span className="text-[12px] text-ink-soft">{question}</span>
      <button
        type="button"
        autoFocus
        onClick={() => {
          setAsking(false);
          onYes();
        }}
        className={`${softButton} text-red-600`}
      >
        {action}
      </button>
      <button
        type="button"
        onClick={() => setAsking(false)}
        className={softButton}
      >
        Cancel
      </button>
    </div>
  );
}
