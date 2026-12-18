// The strip along the bottom of a PDF screen: it appears as a run starts,
// with its progress and Cancel, then says what was made, with Show in
// Finder, Open and What's Next?. Several files made are counted, with a
// list of them that opens upward. It takes the place of the results other
// tools show on their canvas; the runs are the queue's as any tool's are,
// so History, the launcher and notifications know them too.

import { useContext, useEffect, useId, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { type Made, stripHeard, stripOf } from '../../../shared/pdf/deskRun';
import { fileKindOf } from 'offlane-core/shared/fileKinds';
import { handBackShown } from 'offlane-core/shared/launcher/window';
import type { SavedFile } from 'offlane-core/shared/types';
import { ProgressBar } from '../../components/ProgressBar';
import {
  ArrowRight,
  Check,
  ChevronDown,
  CircleAlert,
  Info,
  X,
} from '../../components/icons';
import {
  OpenSeededContext,
  TabContext,
  clearTabPage,
  seedTab,
} from '../../tabState';
import { HandBack } from '../../toolkit/HandBack';
import { revealLabel } from '../../toolkit/ResultCard';
import { iconButton, smallButton } from '../../toolkit/styles';
import { useDesk } from './context';
import type { DeskRun } from './useDeskRun';

type MenuLine = { id: string; label: string; enabled?: boolean } | null;

const warn = (what: string) => (error: unknown) =>
  console.warn(`${what}:`, error);

export function Strip({
  run,
  toolId,
}: {
  run: DeskRun;
  /** The tool whose screen it is: What's Next? opens another in a tab. */
  toolId: string;
}) {
  const { nextTools } = useDesk();
  const tabId = useContext(TabContext);
  const openSeeded = useContext(OpenSeededContext);
  const navigate = useNavigate();
  const [listOpen, setListOpen] = useState(false);
  const listId = useId();
  const savedId = useId();
  const wrapper = useRef<HTMLElement>(null);
  const said = stripOf(run.jobs, {
    doing: run.doing,
    done: run.done,
    detail: run.detail,
  });

  // The list of what was made closes on a press outside it, or Escape.
  useEffect(() => {
    if (!listOpen) return;
    const onDown = (event: PointerEvent) => {
      if (!wrapper.current?.contains(event.target as Node)) setListOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      setListOpen(false);
    };
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [listOpen]);

  // What a screen reader is told, in a line that is always there: words
  // put into a live region as it first appears may never be read, so the
  // region waits, empty, for the run to say something.
  // Why what was made isn't beside its original is heard with it (see
  // stripHeard), shown under it, and describes its buttons.
  const showing = run.shown && Boolean(said || run.error);
  const savedWhy =
    !run.error && said && said.state !== 'working' ? (said.saved ?? '') : '';
  const heard = (
    <p role="status" className="sr-only">
      {showing ? stripHeard(said, run.error) : ''}
    </p>
  );
  // Always two children, so the line is the same element when the strip
  // comes.
  if (!showing)
    return (
      <>
        {heard}
        {null}
      </>
    );

  const reveal = (made: Made) =>
    window.tools
      .reveal(made.jobId, made.index)
      .catch(warn('The file could not be shown'));
  const open = (made: Made) =>
    window.tools
      .open(made.jobId, made.index)
      .catch(warn('The file could not be opened'));

  /**
   * What's Next?: the tools that take what was made, in a menu; the one
   * picked opens with it, in this tab's place, or in a new tab when there
   * is work here not yet saved (or it is this tool again).
   */
  const next = (made: readonly Made[]) => {
    const kind = fileKindOf(made[0]?.name ?? '');
    const offered = nextTools(kind);
    const lines: MenuLine[] = offered.map((tool) => ({
      id: tool.id,
      label: tool.name,
    }));
    if (lines.length === 0) return;
    const same = made.filter((each) => fileKindOf(each.name) === kind);
    window.app
      ?.contextMenu(lines)
      .then(async (choice) => {
        if (!choice || !offered.some((tool) => tool.id === choice)) return;
        const items: SavedFile[] = await Promise.all(
          same.map((each) => window.tools.outputFile(each.jobId, each.index)),
        );
        const path = `/${choice}`;
        const values = { items, opened: true };
        if (run.unsaved || choice === toolId) {
          openSeeded(path, values);
          return;
        }
        clearTabPage(tabId, path);
        seedTab(tabId, path, values);
        navigate(path);
      })
      .catch(warn('The next tool could not be opened'));
  };

  const busy = said?.state === 'working';
  const failed =
    run.error !== '' || said?.state === 'failed' || said?.state === 'partly';
  const line = run.error || said?.line || '';
  const made = said && said.state !== 'working' ? said.made : [];
  const note = said && said.state !== 'working' ? said.note : '';
  const settled = said ? said.state !== 'working' : true;
  // Its buttons are described by it too, for whoever moves to them later.
  const describedBy = savedWhy ? savedId : undefined;
  const backShown =
    run.handBack !== undefined &&
    handBackShown(
      run.handBack,
      run.jobs.map((job) => (job.status === 'queued' ? 'running' : job.status)),
    );
  const lastDone = run.jobs.find((job) => job.status === 'done')?.id;

  return (
    <>
      {heard}
      <section
        ref={wrapper}
        aria-label="Result"
        className="relative z-10 flex min-h-14 shrink-0 items-center gap-3 border-t border-line bg-canvas px-4 py-2"
      >
        {busy ? (
          <span aria-hidden className="size-4 shrink-0" />
        ) : failed ? (
          <CircleAlert size={16} className="shrink-0 text-danger" />
        ) : made.length > 0 ? (
          <Check
            size={16}
            strokeWidth={2.5}
            className="shrink-0 text-flow-text"
          />
        ) : (
          <Info size={16} className="shrink-0 text-ink-soft" />
        )}
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <p className="truncate text-[13px] text-ink" title={line}>
            {line}
          </p>
          {busy && (
            <ProgressBar
              value={said?.state === 'working' ? said.progress : null}
              label={line}
            />
          )}
          {!busy && note && (
            <p className="truncate text-[11px] text-ink-soft" title={note}>
              {note}
            </p>
          )}
          {savedWhy && (
            // Wraps rather than being cut short, the strip growing to hold
            // it: the reason is the point of it.
            <p id={savedId} className="text-[12px] text-ink-soft">
              {savedWhy}
            </p>
          )}
        </div>
        {busy && (
          <button type="button" onClick={run.cancel} className={smallButton}>
            Cancel
          </button>
        )}
        {settled && made.length === 1 && (
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              data-result-action
              aria-describedby={describedBy}
              onClick={() => void reveal(made[0])}
              className={smallButton}
            >
              {revealLabel}
            </button>
            <button
              type="button"
              aria-describedby={describedBy}
              onClick={() => void open(made[0])}
              className={smallButton}
            >
              Open
            </button>
          </div>
        )}
        {settled && made.length > 1 && (
          <div className="relative shrink-0">
            <button
              type="button"
              aria-expanded={listOpen}
              aria-controls={listOpen ? listId : undefined}
              aria-describedby={describedBy}
              onClick={() => setListOpen((now) => !now)}
              className={smallButton}
            >
              {`${made.length} Files`}
              <ChevronDown size={12} className="rotate-180" />
            </button>
            {listOpen && (
              <ul
                id={listId}
                aria-label="Files Made"
                className="absolute right-0 bottom-full mb-2 flex max-h-72 w-80 flex-col overflow-y-auto rounded-xl bg-canvas p-1.5 shadow-popup"
              >
                {made.map((each) => (
                  <li
                    key={`${each.jobId}:${each.index}`}
                    className="flex h-9 items-center gap-2 rounded-lg px-2 hover:bg-ink/5"
                  >
                    <span
                      className="min-w-0 flex-1 truncate text-[13px]"
                      title={each.name}
                    >
                      {each.name}
                    </span>
                    <button
                      type="button"
                      onClick={() => void reveal(each)}
                      className={smallButton}
                    >
                      {revealLabel}
                    </button>
                    <button
                      type="button"
                      onClick={() => void open(each)}
                      className={smallButton}
                    >
                      Open
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        {settled && made.length > 0 && (
          <button
            type="button"
            aria-haspopup="menu"
            aria-describedby={describedBy}
            onClick={() => next(made)}
            className="inline-flex h-6.5 shrink-0 items-center gap-1 rounded-md bg-ink px-2.5 text-[12px] font-semibold text-canvas"
          >
            What’s Next?
            <ArrowRight size={12} strokeWidth={2.25} />
          </button>
        )}
        {settled && backShown && (
          <HandBack name={run.handBack ?? ''} jobId={lastDone} />
        )}
        {settled && (
          <button
            type="button"
            title="Dismiss"
            aria-label="Dismiss"
            onClick={run.hide}
            className={iconButton}
          >
            <X size={13} />
          </button>
        )}
      </section>
    </>
  );
}
