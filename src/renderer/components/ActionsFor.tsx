import { useContext, useEffect, useRef, useState } from 'react';

import { splitByKind } from '../../shared/acceptFiles';
import {
  heldSections,
  type HeldState,
} from 'offlane-core/shared/launcher/held';
import type { LauncherItem } from 'offlane-core/shared/launcher/types';
import {
  rowFiles,
  type WindowActions,
  type WindowRow,
  windowStep,
} from 'offlane-core/shared/launcher/window';
import { leftOutNote } from 'offlane-core/shared/pageInput';
import { basename } from '../app/basename';
import { OpenSeededContext } from '../tabState';
import type { Item } from '../toolkit/DropZone';
import { dropAction, pasteIsPage } from '../toolkit/pageDrops';
import { OVERLAYS } from '../toolkit/runKeys';
import { gather, isTextField } from '../toolkit/usePageInput';
import { tools } from '../tools';
import { toolOpened } from '../usage/track';
import { dialogKey, dropToolOf, moveSelection } from './dropActions';
import { Search } from './icons';

/** The files given, as the page has them: real Files or saved files. */
type Given = Exclude<Item, string>;

const toolIds = new Set(tools.map((tool) => tool.id));

const nameOf = (item: Given) => item.name;

/** What a tool is also found by, as the launcher finds it. */
const wordsOf = (toolId: string) => {
  const tool = tools.find(({ id }) => id === toolId);
  return tool && { keywords: tool.keywords, description: tool.description };
};

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/** Whether something other than this dialog is over the page: a menu, a
 *  modal, Quick Search. */
const otherOverlay = (own: Element | null) =>
  [...document.querySelectorAll(OVERLAYS)].some(
    (found) => !own?.contains(found),
  );

/**
 * Files dropped anywhere on Home or History, or pasted outside a field,
 * show what can be done with them: the rows the launcher offers for the
 * same files, worked out in main. Every row opens its tool with the files,
 * and the values a run of it would use, in a tab; nothing runs here
 * unseen. A drop on a tool's card or its link in the sidebar opens that
 * tool with them. Another drop while the list is open replaces what it is
 * for; Esc, ⌘W or a click outside closes it and changes nothing.
 */
export function ActionsFor() {
  const openSeeded = useContext(OpenSeededContext);
  const [given, setGiven] = useState<Given[] | null>(null);
  const [answer, setAnswer] = useState<WindowActions | null>(null);
  const [note, setNote] = useState('');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(0);
  const dialog = useRef<HTMLDivElement>(null);
  // Which files the answer being waited for is for: a later drop's wins.
  const turn = useRef(0);
  /** A row was picked, or it was closed: a second ↵ or click before it is
   *  gone does nothing. */
  const closed = useRef(true);

  const close = () => {
    closed.current = true;
    turn.current += 1;
    setGiven(null);
    setAnswer(null);
    setNote('');
    setQuery('');
  };

  /** Shows what can be done with these files, in place of any before. */
  const show = (items: Given[], said = '') => {
    closed.current = false;
    const mine = ++turn.current;
    setGiven(items);
    setAnswer(null);
    setQuery('');
    setSelected(0);
    setNote(said);
    // Only something to say: nothing was added.
    if (items.length === 0) return;
    const api = window.windowActions;
    if (!api) return setNote('This needs the launcher, which is macOS only.');
    api
      .actionsFor(items)
      .then((found) => {
        if (turn.current !== mine) return;
        setAnswer(found);
        if (found.note) setNote(found.note);
      })
      .catch((error: unknown) => {
        if (turn.current === mine) setNote(errorText(error));
      });
  };

  // The latest handlers, so the window's listeners are added once.
  const latest = useRef({ show, openSeeded });
  latest.current = { show, openSeeded };

  useEffect(() => {
    const onDragOver = (event: DragEvent) => {
      const data = event.dataTransfer;
      if (!data) return;
      const action = dropAction({
        types: [...data.types],
        overlay: otherOverlay(dialog.current),
      });
      if (action === 'leave') return;
      // Never opened by the window, even where it isn't taken.
      event.preventDefault();
      data.dropEffect = action === 'take' ? 'copy' : 'none';
    };
    const onDrop = (event: DragEvent) => {
      const data = event.dataTransfer;
      if (!data) return;
      const action = dropAction({
        types: [...data.types],
        overlay: otherOverlay(dialog.current),
      });
      if (action === 'leave') return;
      event.preventDefault();
      if (action !== 'take') return;
      // Read now: a drop's items are gone once it has been handled.
      const files = [...data.items].flatMap((item) => {
        const file = item.kind === 'file' ? item.getAsFile() : null;
        if (!file) return [];
        return [{ file, folder: !!item.webkitGetAsEntry()?.isDirectory }];
      });
      if (files.length === 0) return;
      const href = (event.target as Element | null)
        ?.closest?.('a[href]')
        ?.getAttribute('href');
      const toolId = dropToolOf(href, basename, toolIds);
      gather(files)
        .then(({ items, note: said }) => {
          const kept = items.filter(
            (item): item is Given => typeof item !== 'string',
          );
          if (kept.length === 0) return;
          const tool = toolId
            ? tools.find(({ id }) => id === toolId)
            : undefined;
          // On a tool: that tool, with those it takes, if it takes any.
          const taken = tool?.accepts
            ? splitByKind(kept, nameOf, tool.accepts, tool.extensions).accepted
            : [];
          if (tool && taken.length > 0) {
            toolOpened(`/${tool.id}`, 'drop');
            latest.current.openSeeded(`/${tool.id}`, {
              items: tool.oneFile ? taken.slice(0, 1) : taken,
              opened: true,
            });
          } else latest.current.show(kept, said);
        })
        .catch((error: unknown) => latest.current.show([], errorText(error)));
    };
    const onPaste = (event: ClipboardEvent) => {
      if (
        !pasteIsPage({
          textField: isTextField(event.target),
          overlay: otherOverlay(dialog.current),
          defaultPrevented: event.defaultPrevented,
        })
      ) {
        return;
      }
      event.preventDefault();
      window.pageInput
        .paste()
        .then((found) => {
          if (found.concealed) {
            latest.current.show(
              [],
              'What was copied is marked private, so it isn’t read.',
            );
          } else if (found.files.length > 0) {
            latest.current.show(found.files, leftOutNote(found));
          } else if (found.tooBig || found.left > 0) {
            latest.current.show([], leftOutNote(found));
          }
        })
        .catch((error: unknown) => latest.current.show([], errorText(error)));
    };
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('drop', onDrop);
    window.addEventListener('paste', onPaste);
    return () => {
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('drop', onDrop);
      window.removeEventListener('paste', onPaste);
    };
  }, []);

  const open = given !== null;
  const state: HeldState | null = answer && {
    id: 'window',
    what: 'files',
    origin: 'drop',
    label: answer.label,
    kind: answer.kind,
    count: answer.count,
    rows: answer.rows,
  };
  const sections = state
    ? heldSections(state, query, wordsOf).filter(
        ({ items }) => items.length > 0,
      )
    : [];
  const items = sections.flatMap((section) => section.items);
  const rowOf = (item: LauncherItem) =>
    answer?.rows.find(({ id }) => id === item.id);

  const pick = (item: LauncherItem | undefined) => {
    const row = item && rowOf(item);
    if (!row?.toolId || !given || closed.current) return;
    const step = windowStep(row);
    if (step.step === 'say') return setNote(step.note);
    const files = rowFiles<Given>(row as WindowRow, given, nameOf);
    close();
    toolOpened(`/${row.toolId}`, 'drop');
    openSeeded(`/${row.toolId}`, {
      items: files,
      opened: true,
      ...(row.values && { values: row.values }),
    });
  };

  const keyRef = useRef({ close, pick, items, selected });
  keyRef.current = { close, pick, items, selected };
  // Ahead of the window's own shortcuts, while the dialog is open: ⌘W and
  // Esc close it and nothing else.
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const what = dialogKey(event);
      if (what === null) return;
      const { items: rows, selected: at } = keyRef.current;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (what === 'close') keyRef.current.close();
      // Held down, ↵ repeats: not a second pick.
      else if (what === 'pick' && !event.repeat) keyRef.current.pick(rows[at]);
      else
        setSelected(moveSelection(at, what === 'down' ? 1 : -1, rows.length));
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open]);

  if (!open) return null;

  let index = -1;
  return (
    <div
      onMouseDown={close}
      className="fixed inset-0 z-20 flex items-start justify-center pt-28"
    >
      <div
        ref={dialog}
        role="dialog"
        aria-label={answer ? `What to do with ${answer.label}` : 'What to do'}
        onMouseDown={(event) => event.stopPropagation()}
        className="flex h-100 w-150 flex-col rounded-2xl bg-popup/65 shadow-popup backdrop-blur-2xl backdrop-saturate-150"
      >
        <label className="flex h-14 shrink-0 items-center gap-3 pr-5 pl-5.5 border-b border-ink/10">
          <Search size={19} className="shrink-0 text-ink-soft" />
          <input
            autoFocus
            role="combobox"
            aria-expanded
            aria-controls="actions-for-results"
            aria-activedescendant={
              items[selected] ? `actions-for-${selected}` : undefined
            }
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setSelected(0);
            }}
            placeholder={
              answer ? `What to do with ${answer.label}?` : 'Looking…'
            }
            className="min-w-0 flex-1 bg-transparent text-[17px] caret-accent outline-none select-text placeholder:text-ink-faint"
          />
        </label>
        <div
          id="actions-for-results"
          role="listbox"
          className="no-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto px-2.5"
        >
          {sections.map((section) => (
            <div
              key={section.heading}
              role="group"
              aria-label={section.heading}
            >
              <p className="px-2.5 pt-1.5 pb-1 text-xs font-semibold text-ink-faint">
                {section.heading}
              </p>
              {section.items.map((item) => {
                index += 1;
                const position = index;
                const active = position === selected;
                const tool = tools.find(({ id }) => id === rowOf(item)?.toolId);
                const Icon = tool?.icon ?? Search;
                return (
                  <div
                    key={item.id}
                    id={`actions-for-${position}`}
                    role="option"
                    aria-selected={active}
                    aria-disabled={item.dimmed ? true : undefined}
                    ref={
                      active
                        ? (row) => row?.scrollIntoView({ block: 'nearest' })
                        : undefined
                    }
                    onMouseMove={() => setSelected(position)}
                    onClick={() => pick(item)}
                    className={`flex h-9.25 items-center gap-2.5 rounded-lg px-2.5 text-[15px] ${
                      active ? 'bg-ink/8' : ''
                    } ${item.dimmed ? 'text-ink/60' : ''}`}
                  >
                    <Icon size={17} className="shrink-0 text-ink-soft" />
                    <span className="flex-1 overflow-hidden whitespace-nowrap">
                      {item.title}
                    </span>
                    {(item.dimmed ?? item.subtitle) && (
                      <span className="shrink-0 text-[13px] text-ink-faint">
                        {item.dimmed ?? item.subtitle}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
          {answer && items.length === 0 && !note && (
            <p className="py-6 text-center text-[15px] text-ink-soft">
              No Results
            </p>
          )}
        </div>
        {note && (
          <p
            role="status"
            className="shrink-0 border-t border-ink/10 px-5 py-2.5 text-[13px] text-ink-soft"
          >
            {note}
          </p>
        )}
      </div>
    </div>
  );
}
