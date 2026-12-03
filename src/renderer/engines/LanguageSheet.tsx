import { useEffect, useRef, useState } from 'react';

import type { EngineLanguages } from 'offlane-core/shared/engineDownloads';
import {
  languageRows,
  languagesIntro,
  languagesTitle,
} from 'offlane-core/shared/engineLanguages';
import { engineDefinition, engineSize } from 'offlane-core/shared/engines';
import { Check, CircleAlert, Search } from '../components/icons';
import {
  type LanguageTarget,
  closeLanguageSheet,
  openDownloadSheet,
  useLanguagesAsked,
} from './downloads';
import { Sheet, cancelButton } from './Sheet';

// The languages a downloaded engine offers, for one that takes them one
// by one (Tesseract, Mozilla's translation engine): the person's own
// languages first, then the rest by name, each with its size and a tick
// for those already on this Mac, with a field to search them. Choosing one
// opens the download sheet for it; nothing downloads from here.

/** Shows the language sheet whenever one is asked for (see
 *  openLanguageSheet); kept once in the window. */
export function LanguageSheetHost() {
  const ask = useLanguagesAsked();
  if (!ask) return null;
  return (
    <LanguageSheet
      // A new ask starts afresh.
      key={`${ask.area}/${ask.id}`}
      target={ask}
      onClose={closeLanguageSheet}
    />
  );
}

/** What the sheet is showing: being asked, the answer, or why there is
 *  none. */
type Loaded =
  | { state: 'loading' }
  | { state: 'ready'; list: EngineLanguages }
  | { state: 'failed'; message: string };

export function LanguageSheet({
  target,
  onClose,
}: {
  target: LanguageTarget;
  onClose: () => void;
}) {
  const [loaded, setLoaded] = useState<Loaded>({ state: 'loading' });
  const [search, setSearch] = useState('');
  /** The language whose download sheet is showing over this one, which
   *  steps aside meanwhile. */
  const [picked, setPicked] = useState<string | null>(null);
  /** The language to put the focus back on once its sheet is closed. */
  const [back, setBack] = useState<string | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  // Asked again each time this shows, so a language just downloaded has
  // its tick.
  useEffect(() => {
    if (picked !== null) return;
    let live = true;
    window.engineDownloads
      .languages(target.area, target.id)
      .then((list) => live && setLoaded({ state: 'ready', list }))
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
  }, [target.area, target.id, picked]);

  // The focus starts in the search field, and comes back to the language
  // chosen when its download sheet is closed with Cancel.
  useEffect(() => {
    if (picked !== null) return;
    const row =
      back !== null
        ? panel.current?.querySelector<HTMLButtonElement>(
            `[data-language="${CSS.escape(back)}"]`,
          )
        : null;
    (row ?? field.current)?.focus();
  }, [picked, back, loaded.state]);

  const choose = (code: string) => {
    if (picked !== null) return;
    setPicked(code);
    openDownloadSheet({ ...target, language: code })
      .then((started) => {
        if (started) onClose();
        else {
          setBack(code);
          setPicked(null);
        }
      })
      .catch((error: unknown) => {
        console.warn('The download sheet failed:', error);
        setPicked(null);
      });
  };

  // Steps aside while a language's download sheet shows.
  if (picked !== null) return null;

  const known = engineDefinition(target.area, target.id);
  const rows =
    loaded.state === 'ready'
      ? languageRows(loaded.list.languages, navigator.languages, search)
      : [];

  return (
    <Sheet
      titleId="language-sheet-title"
      title={known ? languagesTitle(known) : 'Add a Language'}
      onClose={onClose}
      panel={panel}
      footer={
        <>
          <p className="min-w-0 flex-1 text-[12px] text-ink-soft">
            Choose one to see what it downloads.
          </p>
          <button type="button" onClick={onClose} className={cancelButton}>
            Cancel
          </button>
        </>
      }
    >
      <p className="text-[13px] text-ink-soft">{languagesIntro(target.id)}</p>
      <label className="flex h-8 shrink-0 items-center gap-2 rounded-lg border border-rule bg-canvas/60 px-2.5 text-[13px] text-ink-soft focus-within:border-ink-faint">
        <Search size={14} className="shrink-0" />
        <input
          ref={field}
          type="search"
          value={search}
          maxLength={60}
          placeholder="Search Languages"
          aria-label="Search languages"
          aria-controls="language-sheet-list"
          onChange={(event) => setSearch(event.target.value)}
          onKeyDown={(event) => {
            // ↵ chooses the language when the search leaves just one.
            const only = rows.filter((one) => !one.downloaded);
            if (event.key === 'Enter' && only.length === 1) {
              event.preventDefault();
              choose(only[0].code);
            }
          }}
          className="min-w-0 flex-1 bg-transparent text-ink caret-accent outline-none select-text placeholder:text-ink-faint [&::-webkit-search-cancel-button]:hidden"
        />
      </label>
      {loaded.state === 'loading' && (
        <p role="status" className="text-[13px] text-ink-soft">
          Checking what’s offered…
        </p>
      )}
      {loaded.state === 'failed' && (
        <p role="alert" className="flex gap-1.5 text-[13px] text-ink">
          <CircleAlert size={14} className="mt-0.5 shrink-0 text-brand" />
          {loaded.message}
        </p>
      )}
      {loaded.state === 'ready' && (
        <ul
          id="language-sheet-list"
          aria-label="Languages"
          className="-mx-2 flex max-h-80 flex-col overflow-y-auto"
        >
          {rows.length === 0 && (
            <li role="status" className="px-2 py-1.5 text-[13px] text-ink-soft">
              No language matches “{search.trim()}”.
            </li>
          )}
          {rows.map((row) => (
            <li key={row.code}>
              <button
                type="button"
                data-language={row.code}
                aria-disabled={row.downloaded}
                aria-label={
                  row.downloaded
                    ? `${row.name}, on this Mac`
                    : `${row.name}, ${engineSize(row.bytes)}`
                }
                onClick={() => {
                  if (!row.downloaded) choose(row.code);
                }}
                className="flex h-8 w-full cursor-pointer items-center gap-3 rounded-md px-2 text-left text-[13px] hover:bg-ink/5 focus-visible:bg-ink/5 aria-disabled:cursor-default aria-disabled:hover:bg-transparent"
              >
                <span className="min-w-0 flex-1 truncate text-ink">
                  {row.name}
                </span>
                {row.downloaded ? (
                  <span className="flex shrink-0 items-center gap-1 text-[12px] text-ink-soft">
                    <Check size={13} className="text-brand" />
                    On this Mac
                  </span>
                ) : (
                  <span className="shrink-0 text-[12px] text-ink-soft tabular-nums">
                    {engineSize(row.bytes)}
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  );
}
