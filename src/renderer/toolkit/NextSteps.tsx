import {
  type RefObject,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';

import { matches, named } from 'offlane-core/shared/launcher/rank';
import { startingValues } from 'offlane-core/shared/toolSettings';
import { ArrowRight } from '../components/icons';
import { rememberedFor } from '../rememberedSettings';
import { OpenSeededContext } from '../tabState';
import { type Tool, configOf, toolGroups, tools } from '../tools';
import { canvasMoveEvent } from './Canvas';
import { NextRow } from './NextRow';
import {
  menuKey,
  menuRows,
  type NextRun,
  nextRuns,
  nextTools,
  oneSubtitleFile,
  spaceOpens,
  SUBTITLES_INTO,
  subtitleSeed,
  tabSeed,
} from './nextRuns';
import { readyOnly } from './readiness';
import { useReadyIds } from './ready';
import { StageContext, type StepInput, useSteps } from './steps';

/** The black What's Next? button under a single result: a step of the
 *  flow in its own right. */
const nextButton =
  'inline-flex h-9 items-center gap-1.5 rounded-full bg-linear-to-b from-neutral-600 to-neutral-950 px-4 text-[13px] font-medium text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.2),0_6px_16px_rgb(0_0_0/0.22)] ring-4 ring-ink/8 transition-[scale] active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-100';
/** Under each of several results: a plain chip, quiet in its row. */
const chip =
  'inline-flex h-7 shrink-0 items-center gap-1 rounded-full px-2.5 text-[12px] font-medium text-ink-soft ring-1 ring-black/10 ring-inset aria-expanded:bg-ink/5 aria-expanded:text-ink';

/** Marks a What's Next? list, wherever it is drawn. */
const menuAttribute = 'data-next-menu';

/**
 * Whether a What's Next? menu is open, the element its button lives in, and
 * the button: a press outside both, or Escape, closes it. It also closes
 * when the page scrolls or the canvas moves, as it would no longer sit by
 * its button. Closed while it has the keys, it gives them back to the
 * button (see NextToolsMenu).
 */
function useMenu() {
  const [open, setOpen] = useState(false);
  const wrapper = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const inside = (target: EventTarget | null) =>
      target instanceof Node &&
      (wrapper.current?.contains(target) ||
        (target instanceof Element
          ? target.closest(`[${menuAttribute}]`)
          : target.parentElement?.closest(`[${menuAttribute}]`)));
    const onDown = (event: PointerEvent) => {
      if (!inside(event.target)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    const onMove = (event: Event) => {
      if (!inside(event.target)) setOpen(false);
    };
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);
    const onCanvas = () => setOpen(false);
    window.addEventListener('scroll', onMove, true);
    window.addEventListener('resize', onMove);
    window.addEventListener(canvasMoveEvent, onCanvas);
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onMove, true);
      window.removeEventListener('resize', onMove);
      window.removeEventListener(canvasMoveEvent, onCanvas);
    };
  }, [open]);
  return { open, setOpen, wrapper, button };
}

const warn = (what: string) => (error: unknown) =>
  console.warn(`${what}:`, error);

/**
 * Opens a tool that can't be a step (a PDF tool's Desk) in a new tab, with
 * `inputs` as its files and a run's values, if one was picked. The page
 * is given each file as main registers it, by a token, never its path.
 * Only a tool's results are files main can give again; a download is not
 * one a tool with a Desk takes.
 */
export function useOpenInTab() {
  const openSeeded = useContext(OpenSeededContext);
  return (tool: Tool, inputs: readonly StepInput[], run?: NextRun) =>
    Promise.all(
      inputs
        .filter((input) => input.source === 'tool')
        .map((input) => window.tools.outputFile(input.jobId, input.index)),
    )
      .then((files) => {
        const seed = tabSeed(files, tool.oneFile, run);
        if (seed) openSeeded(`/${tool.id}`, seed);
      })
      .catch(warn(`${tool.name} could not be opened`));
}

/**
 * Opens the tool that burns subtitles into a video (SUBTITLES_INTO) in a
 * new tab, with a run's subtitle file chosen, and the video its times are
 * from as its file when main knows it (a transcript's own video, or the
 * one under a translated transcript); without one, it waits for a video to
 * be dropped. It starts from the person's own last choices. Both files are
 * given as main registers them, by a token, never a path.
 */
function useOpenWithSubtitles() {
  const openSeeded = useContext(OpenSeededContext);
  return (tool: Tool, output: StepInput) => {
    // Only a tool's results are files main can give again.
    if (output.source !== 'tool') return Promise.resolve();
    return Promise.all([
      window.tools.outputFile(output.jobId, output.index),
      window.tools.subtitledVideo(output.jobId, output.index).catch(() => null),
      configOf(tool),
    ])
      .then(([subtitles, video, form]) => {
        const values = form
          ? startingValues(form.options, undefined, rememberedFor(tool.id))
          : {};
        openSeeded(`/${tool.id}`, subtitleSeed(subtitles, video, values));
      })
      .catch(warn(`${tool.name} could not be opened`));
  };
}

/**
 * The tools a run's outputs can go on to: picking one adds a step as a
 * branch below the stage they came from, with these outputs as its input
 * (it runs once per output, as for several dropped files). A tool that
 * can't be a step (a PDF tool's Desk) opens in a new tab with them instead,
 * never as a step that can't be used; so does Burn In Subtitles for one
 * subtitle file, as its input is the video. In the order nextTools gives:
 * where the tool that made them leads first. Outputs of mixed kinds offer
 * what takes the first one's kind, for those of that kind.
 */
function useNext(all: StepInput[], from?: Tool) {
  const steps = useSteps();
  const stage = useContext(StageContext);
  const ready = useReadyIds();
  const openInTab = useOpenInTab();
  const openWithSubtitles = useOpenWithSubtitles();
  const kind = all[0]?.kind;
  const outputs = all.filter((output) => output.kind === kind);
  if (!steps || !kind) return null;

  // Tools that can't run yet are left out, once that is known.
  const next = nextTools(readyOnly(tools, ready), outputs, from, ready);
  if (next.length === 0) return null;
  /** Tools that open in a tab of their own here, whatever their page. */
  const tabbed: ReadonlySet<string> = new Set(
    oneSubtitleFile(outputs) ? [SUBTITLES_INTO.toolId] : [],
  );

  /** Adds its step, with a run's values; `run` starts it at once. A tool
   *  that can't be a step opens in a tab, where nothing runs unseen. Its
   *  page is loaded already (the list asked), so this is at once. */
  const start = (tool: Tool, chosen?: NextRun, run = false) => {
    if (tabbed.has(tool.id)) return openWithSubtitles(tool, outputs[0]);
    return configOf(tool)
      .then((form) => {
        if (!form) return openInTab(tool, outputs, chosen);
        steps.add(tool.id, outputs, stage, {
          ...(chosen?.values && { values: chosen.values }),
          ...(run && { run: true }),
        });
      })
      .catch(warn(`${tool.name} could not be added`));
  };
  return { next, start, outputs, tabbed };
}

/** The tools marked New Tab: those whose page can't be a step, once that
 *  is known, and those that open in a tab here whatever their page. */
const inTabs = (known: Set<string> | null, tabbed: ReadonlySet<string>) =>
  known === null && tabbed.size === 0
    ? null
    : new Set([...(known ?? []), ...tabbed]);

/** The ids of those of `offered` that open in a tab of their own, as
 *  they can't be a step. One whose page won't load is listed as before:
 *  picking it says why in the console, as nothing else can be done. */
const tabTools = (offered: readonly Tool[]) =>
  Promise.all(
    offered.map((tool) =>
      configOf(tool).then(
        (form) => (form ? null : tool.id),
        () => null,
      ),
    ),
  ).then((ids) => new Set(ids.filter((id) => id !== null)));

/**
 * What can be run at once on the outputs, as the launcher would offer it
 * for the same files, asked of main when it is first wanted (the pointer
 * coming near, or the list opening) and kept while the list is there; and
 * which of the tools offered open in a tab of their own, which can't run
 * from here. Null until it is known; no runs where main can't say (not on
 * a Mac).
 */
function useNextRuns(outputs: StepInput[], offered: readonly Tool[]) {
  const [found, setFound] = useState<{
    runs: NextRun[];
    tabs: Set<string>;
  } | null>(null);
  const asked = useRef<string | null>(null);
  const key = outputs
    .map(({ source, jobId, index }) => `${source}:${jobId}:${index}`)
    .join();
  const load = () => {
    if (asked.current === key) return;
    asked.current = key;
    const api = window.windowActions;
    const rows =
      api && outputs.length > 0
        ? api
            .actionsForOutputs(
              outputs.map(({ source, jobId, index }) => ({
                source,
                jobId,
                index,
              })),
            )
            .then((answer) => answer.rows)
            .catch(() => [])
        : Promise.resolve([]);
    Promise.all([rows, tabTools(offered)])
      .then(([launcher, tabs]) => {
        if (asked.current !== key) return;
        setFound({ runs: nextRuns(launcher, (id) => !tabs.has(id)), tabs });
      })
      .catch(() => {
        if (asked.current === key) setFound({ runs: [], tabs: new Set() });
      });
  };
  const known = asked.current === key ? found : null;
  return { runs: known?.runs ?? null, tabs: known?.tabs ?? null, load };
}

/**
 * Under one of several results: a What's Next? chip, which opens the same
 * list as the button under a single result does, floating over the page so
 * the results stay as they are. Picking a tool adds its step below,
 * working on this result's outputs.
 */
export function NextSteps({
  outputs,
  from,
}: {
  outputs: StepInput[];
  /** The tool that made them, whose group comes first. */
  from?: Tool;
}) {
  const next = useNext(outputs, from);
  const { runs, tabs, load } = useNextRuns(
    next?.outputs ?? [],
    next?.next ?? [],
  );
  const { open, setOpen, wrapper, button } = useMenu();
  if (!next) return null;
  return (
    <div ref={wrapper} className="pt-2">
      <button
        ref={button}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onPointerEnter={load}
        onFocus={load}
        onClick={() => {
          load();
          setOpen((shown) => !shown);
        }}
        onKeyDown={(event) => {
          if (!spaceOpens(event)) return;
          // Kept from the press it would make as it comes up.
          event.preventDefault();
          load();
          setOpen((shown) => !shown);
        }}
        className={chip}
      >
        What’s next?
        <ArrowRight size={12} strokeWidth={2.25} />
      </button>
      {open && (
        <NextToolsMenu
          anchor={button}
          tools={next.next}
          runs={runs}
          tabs={inTabs(tabs, next.tabbed)}
          onClose={() => setOpen(false)}
          onPick={(tool, run, now) => {
            setOpen(false);
            next.start(tool, run, now);
          }}
        />
      )}
    </div>
  );
}

/**
 * The next tools as a workflow step of their own, under a stage's results:
 * the flow runs on to a black What's Next? button, which opens a list of
 * the tools that take these outputs as their input: a search field, and the
 * tools by group. Picking one adds its step as a branch below, starting
 * with these outputs. It stays once there are branches, to add another:
 * they fork from it.
 */
export function NextStepNode({
  outputs,
  from,
}: {
  outputs: StepInput[];
  from?: Tool;
}) {
  const next = useNext(outputs, from);
  const { runs, tabs, load } = useNextRuns(
    next?.outputs ?? [],
    next?.next ?? [],
  );
  const { open, setOpen, wrapper, button } = useMenu();

  if (!next) return null;
  return (
    <div className="flex flex-col items-center pt-1.5">
      <span className="flow-joint" />
      <span className="flow-line h-6 animate-grow-down motion-reduce:animate-none" />
      <div ref={wrapper} className="flex flex-col items-center">
        <button
          ref={button}
          type="button"
          aria-haspopup="listbox"
          aria-expanded={open}
          onPointerEnter={load}
          onFocus={load}
          onClick={() => {
            load();
            setOpen((shown) => !shown);
          }}
          onKeyDown={(event) => {
            if (!spaceOpens(event)) return;
            // Kept from the press it would make as it comes up.
            event.preventDefault();
            load();
            setOpen((shown) => !shown);
          }}
          className={nextButton}
        >
          What’s next?
          <ArrowRight size={14} strokeWidth={2.25} />
        </button>
        {open && (
          <NextToolsMenu
            anchor={button}
            tools={next.next}
            runs={runs}
            tabs={inTabs(tabs, next.tabbed)}
            onClose={() => setOpen(false)}
            onPick={(tool, run, now) => {
              setOpen(false);
              next.start(tool, run, now);
            }}
          />
        )}
      </div>
    </div>
  );
}

/**
 * The list a What's Next? button opens, as a dark popover: a plain search
 * line over a rule, then every tool that takes these outputs in one list,
 * under quiet labels for their categories (Video, Audio…), each its icon
 * and name. The search field has the keys as it opens, as the Format
 * list's does (see menuKey): typing narrows the list, the arrows move the
 * lit row, Return picks it, and Escape or Tab close it. The row under the
 * pointer is lit too.
 */
function NextToolsMenu({
  tools: offered,
  runs,
  tabs,
  onPick,
  onClose,
  anchor,
}: {
  tools: Tool[];
  /** What can be run at once, by tool: null until it is known. */
  runs: NextRun[] | null;
  /** The tools that open in a new tab rather than as a step: null until
   *  it is known. */
  tabs: Set<string> | null;
  /** Adds the tool's step, with a run's values; `now` starts it too. */
  onPick: (tool: Tool, run?: NextRun, now?: boolean) => void;
  /** Closes it, which gives the keys back to its button. */
  onClose: () => void;
  /** The button it opens from: it floats beside it, over the page. */
  anchor: RefObject<HTMLElement | null>;
}) {
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  // What can be run, as known when it opened. Known later, it is shown only
  // while nothing has been moved to or typed, so no line moves under the
  // selection: runs of a tool come after it, and the first line is a tool.
  const [shownRuns, setShownRuns] = useState(runs);
  useEffect(() => {
    if (runs !== shownRuns && active === 0 && query === '') setShownRuns(runs);
  }, [runs, shownRuns, active, query]);

  // It opens to the right of its button, so it's clear which
  // one opened it: its top level with the button's, moved up only as far
  // as it must to stay in the window, and shorter (its list scrolling) if
  // the window is shorter than it.
  const [place, setPlace] = useState<{
    left: number;
    top: number;
    maxHeight: number;
  } | null>(null);
  useLayoutEffect(() => {
    const button = anchor.current;
    if (!button || !panel.current) return;
    // At least this far from every edge of the window.
    const margin = 36;
    const gap = 8;
    const at = button.getBoundingClientRect();
    const { offsetWidth: width, offsetHeight: height } = panel.current;
    // Its own cap (max-h-[26rem]) still holds: measured under it, it must
    // not then grow past it.
    const cap = Number.parseFloat(getComputedStyle(panel.current).maxHeight);
    const maxHeight = Math.min(
      Number.isFinite(cap) ? cap : height,
      window.innerHeight - margin * 2,
    );
    const shown = Math.min(height, maxHeight);
    setPlace({
      // In a window too narrow for it beside the button, as far right as
      // it can go.
      left: Math.max(
        margin,
        Math.min(at.right + gap, window.innerWidth - width - margin),
      ),
      top: Math.max(
        margin,
        Math.min(at.top, window.innerHeight - shown - margin),
      ),
      maxHeight,
    });
  }, [anchor]);

  // The search field takes the keys once the list is placed: hidden until
  // then, it can't take them, which left them with the button.
  const placed = place !== null;
  useLayoutEffect(() => {
    if (placed) search.current?.focus({ preventScroll: true });
  }, [placed]);
  // Closed while it has the keys, however it closes (Escape, a pick, the
  // page scrolling), it gives them back to its button rather than lose
  // them to the page. Run before it is taken away, while they are still in
  // it; a press elsewhere then takes them on as it would.
  useLayoutEffect(() => {
    const box = panel.current;
    return () => {
      if (box?.contains(document.activeElement)) {
        anchor.current?.focus({ preventScroll: true });
      }
    };
  }, [anchor]);

  const needle = query.trim().toLowerCase();
  const available = shownRuns ?? [];
  /** A run found by what is typed, by its own title ("mp3"). */
  const found = (run: NextRun) =>
    !!needle && matches(needle, named({ name: run.title }));
  // As the launcher matches; in the order offered, ready tools first. A
  // tool whose run is found is found with it.
  const matching = offered.filter(
    (tool) =>
      !needle ||
      matches(needle, named(tool)) ||
      available.some((run) => run.toolId === tool.id && found(run)),
  );
  // Under their categories (Video, Audio…), the likeliest first, as they
  // are offered; each tool's choices that run under it.
  const sections = [...new Set(matching.map((tool) => tool.group))].map(
    (id) => ({
      id,
      name: toolGroups.find((group) => group.id === id)?.name ?? id,
      rows: menuRows(
        matching.filter((tool) => tool.group === id),
        available,
        found,
      ),
    }),
  );
  const rows = sections.flatMap((section) => section.rows);
  const lit = Math.min(active, rows.length - 1);

  // The lit row stays in view as the arrow keys move it: the list scrolls,
  // never the page.
  useEffect(() => {
    const box = list.current;
    const row = box?.querySelector<HTMLElement>('[data-lit="true"]');
    if (!box || !row) return;
    if (row.offsetTop < box.scrollTop) box.scrollTop = row.offsetTop;
    else if (
      row.offsetTop + row.offsetHeight >
      box.scrollTop + box.clientHeight
    ) {
      box.scrollTop = row.offsetTop + row.offsetHeight - box.clientHeight;
    }
  }, [lit]);

  /** How the search field names the row at `at`, which it lights. */
  const rowId = (at: number) => `${id}-${at}`;
  const menu = (
    <div
      ref={panel}
      {...{ [menuAttribute]: '' }}
      // A press anywhere in it but the field leaves the keys in the field.
      onMouseDown={(event) => {
        if (event.target !== search.current) event.preventDefault();
      }}
      // Hidden until it has been placed.
      style={
        place
          ? { left: place.left, top: place.top, maxHeight: place.maxHeight }
          : { left: 0, top: 0, visibility: 'hidden' }
      }
      className="fixed z-50 flex max-h-[26rem] w-72 origin-left animate-pop-in flex-col motion-reduce:animate-none overflow-hidden rounded-[22px] bg-neutral-800 text-left text-white shadow-popup"
    >
      <div className="shrink-0 px-5 pt-4">
        <input
          ref={search}
          role="combobox"
          aria-expanded
          aria-controls={id}
          // The lit row, heard as the arrows move it, while the field keeps
          // the keys.
          aria-activedescendant={rows[lit] ? rowId(lit) : undefined}
          aria-autocomplete="list"
          autoComplete="off"
          spellCheck={false}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
          }}
          onKeyDown={(event) => {
            const composing = event.nativeEvent.isComposing;
            const does = menuKey(
              {
                key: event.key,
                repeat: event.repeat,
                metaKey: event.metaKey,
                isComposing: composing,
              },
              lit,
              rows,
            );
            // ⌘↵ on a row that can't run is kept from the page too, which
            // would otherwise take it as its own run's key; Return ending a
            // word being composed is the input method's.
            if (does || (event.key === 'Enter' && !composing)) {
              event.preventDefault();
            }
            if (!does) return;
            // The page's own keys (the canvas's, a run's ⌘↵) stay out.
            event.stopPropagation();
            if ('close' in does) onClose();
            else if ('move' in does) setActive(does.move);
            else onPick(rows[does.pick].tool, rows[does.pick].run, does.now);
          }}
          placeholder="Search tools…"
          aria-label="Search tools"
          // The field's focus is its underline drawn in the accent, as a
          // whole ring would crowd the menu's edge.
          className="h-11 w-full border-b-2 border-white/10 bg-transparent pb-2 text-[14px] text-white outline-none placeholder:text-white/45 focus-visible:border-accent"
        />
      </div>
      <div
        ref={list}
        id={id}
        role="listbox"
        aria-label="Tools to use next"
        className="relative min-h-0 flex-1 overflow-y-auto px-2 py-2"
      >
        {rows.length === 0 ? (
          <p className="px-3 py-6 text-center text-[13px] text-white/60">
            No tools match “{query.trim()}”.
          </p>
        ) : (
          sections.map((section) => (
            <section
              key={section.id}
              role="group"
              aria-label={section.name}
              className="pb-1"
            >
              <p
                aria-hidden
                className="px-3 pt-1.5 pb-1.5 text-[12px] text-white/60"
              >
                {section.name}
              </p>
              {section.rows.map((line) => {
                const at = rows.indexOf(line);
                return (
                  <NextRow
                    key={`${line.tool.id}:${line.run?.choice ?? ''}`}
                    id={rowId(at)}
                    line={line}
                    lit={at === lit}
                    inTab={!!tabs?.has(line.tool.id)}
                    onLight={() => setActive(at)}
                    onPick={(now) => onPick(line.tool, line.run, now)}
                  />
                );
              })}
            </section>
          ))
        )}
      </div>
    </div>
  );
  // Drawn over everything, so nothing on the page clips or scales it.
  return createPortal(menu, document.body);
}
