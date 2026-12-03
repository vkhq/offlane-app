import { useEffect, useRef, useState } from 'react';

import { brand } from '../../shared/brand';
import {
  type EngineSheet,
  ROLE_WORDS,
  downloadName,
  enoughSpace,
  licencesOf,
  memoryNote,
  sheetTitle,
  spaceWords,
} from '../../shared/engineDownloads';
import { engineDefinition, engineSize } from '../../shared/engines';
import { CircleAlert } from '../components/icons';
import { goButton, smallButton } from '../toolkit/styles';
import {
  type SheetTarget,
  startEngineDownload,
  useSheetAsked,
} from './downloads';

// The sheet shown before any engine is downloaded, over a tool's page or
// Settings: every file that would come, what it is, its licence, who made
// it and its size, the total, where it comes from and where it is kept.
// Nothing downloads without its Download.

/** Shows the sheet whenever one is asked for (see openDownloadSheet); kept
 *  once in the window. */
export function DownloadSheetHost() {
  const ask = useSheetAsked();
  if (!ask) return null;
  return (
    <DownloadSheet
      // A new ask starts afresh.
      key={`${ask.area}/${ask.id}`}
      target={ask}
      onClose={ask.done}
    />
  );
}

/** What the sheet is showing: being asked, the answer, or why there is
 *  none. */
type Loaded =
  | { state: 'loading' }
  | { state: 'ready'; sheet: EngineSheet }
  | { state: 'failed'; message: string };

/**
 * The sheet for one engine. Asks main what it would fetch (only what isn't
 * on this Mac yet, as a part another tool uses may be) and whether the disk
 * has room; with nothing left to fetch, or the download already going, it
 * closes at once as if Download had been pressed.
 */
export function DownloadSheet({
  target,
  onClose,
}: {
  target: SheetTarget;
  /** Closes it, saying whether a download started. */
  onClose: (started: boolean) => void;
}) {
  const [loaded, setLoaded] = useState<Loaded>({ state: 'loading' });
  const [pressed, setPressed] = useState(false);
  const [error, setError] = useState('');
  const [licences, setLicences] = useState(false);
  const dialog = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    let live = true;
    window.engineDownloads
      .sheet(target.area, target.id)
      .then((sheet) => {
        if (!live) return;
        if (sheet.parts.length === 0 || sheet.busy) close.current(true);
        else setLoaded({ state: 'ready', sheet });
      })
      .catch((reason: unknown) => {
        if (live) {
          setLoaded({
            state: 'failed',
            message: reason instanceof Error ? reason.message : String(reason),
          });
        }
      });
    return () => {
      live = false;
    };
  }, [target.area, target.id]);

  // The focus goes back where it was once the sheet closes.
  useEffect(() => {
    const before = document.activeElement;
    return () => {
      if (before instanceof HTMLElement && before.isConnected) {
        before.focus({ preventScroll: true });
      }
    };
  }, []);

  // Esc is Cancel, and closes only the sheet, not Settings under it.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopImmediatePropagation();
      event.preventDefault();
      close.current(false);
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, []);

  const sheet = loaded.state === 'ready' ? loaded.sheet : null;
  const room = sheet ? enoughSpace(sheet.space) : true;
  const off = !sheet || !room || pressed;

  // Once its rows are known, the focus starts on Download, or on Cancel
  // when Download is off.
  useEffect(() => {
    if (loaded.state === 'loading') return;
    dialog.current
      ?.querySelector<HTMLButtonElement>(
        room && loaded.state === 'ready' ? '[data-download]' : '[data-cancel]',
      )
      ?.focus();
  }, [loaded.state, room]);

  const download = async () => {
    if (off || !sheet) return;
    setPressed(true);
    setError('');
    const failed = await startEngineDownload(
      sheet.engine.area,
      sheet.engine.id,
    );
    if (failed) {
      setError(failed);
      setPressed(false);
    } else onClose(true);
  };

  // Known before main answers, from the engines the app knows.
  const known = engineDefinition(target.area, target.id);
  const title = known ? sheetTitle(known) : 'Download';
  const memory = memoryNote(target.id);

  return (
    <div
      className="fixed inset-0 z-40 grid place-items-center bg-ink/15 px-8 py-10"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !pressed) onClose(false);
      }}
    >
      <div
        ref={dialog}
        role="dialog"
        aria-modal
        aria-labelledby="download-sheet-title"
        // Tab stays inside the sheet while it shows.
        onKeyDown={(event) => {
          if (event.key !== 'Tab') return;
          const stops = [
            ...event.currentTarget.querySelectorAll<HTMLElement>(
              'button, a[href]',
            ),
          ];
          if (stops.length === 0) return;
          const at = stops.indexOf(document.activeElement as HTMLElement);
          const to = event.shiftKey
            ? at <= 0
              ? stops.length - 1
              : at - 1
            : at === stops.length - 1
              ? 0
              : at + 1;
          event.preventDefault();
          stops[to].focus();
        }}
        className="flex max-h-full w-full max-w-160 flex-col overflow-hidden rounded-2xl bg-canvas/95 shadow-popup backdrop-blur-2xl"
      >
        <div className="flex flex-col gap-3 overflow-y-auto px-7 pt-6 pb-4">
          <h2
            id="download-sheet-title"
            className="text-[16px] leading-snug font-semibold"
          >
            {title}
          </h2>
          {loaded.state === 'loading' && (
            <p role="status" className="text-[13px] text-ink-soft">
              Checking what’s needed…
            </p>
          )}
          {loaded.state === 'failed' && (
            <p role="alert" className="flex gap-1.5 text-[13px] text-ink">
              <CircleAlert size={14} className="mt-0.5 shrink-0 text-brand" />
              {loaded.message}
            </p>
          )}
          {sheet && (
            <>
              <p className="text-[13px] text-ink-soft">
                These files will be downloaded and kept on this Mac:
              </p>
              <PartsTable sheet={sheet} />
              <div className="flex flex-col gap-0.5 text-[12px] text-ink-soft">
                <p>From {sheet.host}, checked before use.</p>
                <p>
                  Kept in {brand.productName}’s folder; remove them any time in
                  Settings › Engines.
                </p>
                <p>
                  Nothing you work on is sent anywhere: these files only come
                  in.
                </p>
                {memory && <p>{memory}</p>}
              </div>
              {licences && <LicenceList sheet={sheet} />}
              {!room && (
                <p
                  role="alert"
                  className="flex gap-1.5 text-[13px] text-ink"
                  data-no-room
                >
                  <CircleAlert
                    size={14}
                    className="mt-0.5 shrink-0 text-brand"
                  />
                  {spaceWords(sheet.space)}
                </p>
              )}
              {error && (
                <p role="alert" className="flex gap-1.5 text-[13px] text-ink">
                  <CircleAlert
                    size={14}
                    className="mt-0.5 shrink-0 text-brand"
                  />
                  {error}
                </p>
              )}
            </>
          )}
        </div>
        <div className="flex items-center gap-2 border-t border-rule px-7 py-3.5">
          <div className="flex-1">
            {sheet && (
              <button
                type="button"
                aria-expanded={licences}
                onClick={() => setLicences(!licences)}
                className={smallButton}
              >
                Licences…
              </button>
            )}
          </div>
          <button
            type="button"
            data-cancel
            onClick={() => {
              if (!pressed) onClose(false);
            }}
            className="h-7.5 shrink-0 cursor-pointer rounded-lg bg-group px-3.5 text-[13px] font-medium hover:bg-field"
          >
            Cancel
          </button>
          {/* Said to be off, never made so, so the focus stays on it. */}
          <button
            type="button"
            data-download
            aria-disabled={off}
            aria-label={sheet ? downloadName(sheet.bytes) : 'Download'}
            onClick={() => void download()}
            className={`${goButton} h-7.5 px-3.5 text-[13px] aria-disabled:cursor-default aria-disabled:opacity-40 aria-disabled:hover:opacity-40`}
          >
            Download
          </button>
        </div>
      </div>
    </div>
  );
}

/** One row a file, then the total. */
function PartsTable({ sheet }: { sheet: EngineSheet }) {
  const cell = 'py-1.5 pr-4 align-top last:pr-0';
  return (
    <table className="w-full border-collapse text-left text-[13px]">
      <thead className="sr-only">
        <tr>
          <th scope="col">File</th>
          <th scope="col">What It Is</th>
          <th scope="col">Licence</th>
          <th scope="col">Made By</th>
          <th scope="col">Size</th>
        </tr>
      </thead>
      <tbody className="[&>tr+tr]:border-t [&>tr+tr]:border-rule">
        {sheet.parts.map((part) => (
          <tr key={part.id} data-part={part.id}>
            <td className={`${cell} min-w-36`}>
              <span className="block font-medium text-ink">{part.name}</span>
              <span className="block text-[12px] whitespace-nowrap text-ink-soft">
                {part.version}
              </span>
            </td>
            <td className={`${cell} whitespace-nowrap text-ink-soft`}>
              {ROLE_WORDS[part.role]}
            </td>
            <td className={`${cell} whitespace-nowrap`}>
              <a
                href={part.licence.url}
                target="_blank"
                rel="noreferrer"
                className="text-ink underline decoration-ink-faint underline-offset-2 hover:decoration-ink"
              >
                {part.licence.name}
              </a>
            </td>
            <td className={`${cell} text-ink-soft`}>{part.madeBy}</td>
            <td className={`${cell} text-right whitespace-nowrap tabular-nums`}>
              {engineSize(part.bytes)}
            </td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr className="border-t border-line">
          <td colSpan={4} className="py-1.5 pr-4 text-right text-ink-soft">
            Total
          </td>
          <td className="py-1.5 text-right font-semibold whitespace-nowrap tabular-nums">
            {engineSize(sheet.bytes)}
          </td>
        </tr>
      </tfoot>
    </table>
  );
}

/** Each licence once, linked to its text, with the files under it. */
function LicenceList({ sheet }: { sheet: EngineSheet }) {
  return (
    <ul className="flex flex-col gap-1 rounded-lg bg-group/70 px-3 py-2.5 text-[12px] text-ink-soft">
      {licencesOf(sheet.parts).map((licence) => (
        <li key={`${licence.name} ${licence.url}`}>
          <a
            href={licence.url}
            target="_blank"
            rel="noreferrer"
            className="font-medium text-ink underline decoration-ink-faint underline-offset-2 hover:decoration-ink"
          >
            {licence.name}
          </a>{' '}
          · {licence.parts.join(', ')}
        </li>
      ))}
    </ul>
  );
}
