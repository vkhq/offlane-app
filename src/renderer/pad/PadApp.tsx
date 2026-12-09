// SPDX-License-Identifier: GPL-3.0-or-later
// Pad's window: one page at a time, saved as it is written. Its bar names
// the page and holds Switch Page (⌘P), New Page (⌘N), Pin Page (⇧⌘P) and
// Move to Bin; below it, the editor. A page is made in the core only once
// something is written in it.
import { useEffect, useRef, useState } from 'react';

import type { PadPage, PadSummary } from 'offlane-core/shared/launcher/pad';
import type { PadApi } from '../../shared/pad/api';
import { Saver, type SaveState } from '../../shared/pad/autosave';
import { IconButton } from '../components/IconButton';
import { Pin, Plus, Search, Trash } from '../components/icons';
import { Switcher } from './Switcher';
import { usePadEditor } from './usePadEditor';

/** The page shown, as the bar names it. */
type Shown = { id: string | null; title: string; pinned: boolean };

const NEW_PAGE: Shown = { id: null, title: 'New Page', pinned: false };

/** A note under the editor: something that failed, or a page just put in
 *  the bin, which can be put back. */
type Note =
  | { kind: 'problem'; message: string; retry?: boolean }
  | { kind: 'binned'; id: string };

const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

export function PadApp({ api }: { api: PadApi }) {
  const [shown, setShown] = useState<Shown>(NEW_PAGE);
  const [save, setSave] = useState<SaveState>({ kind: 'saved' });
  const [note, setNote] = useState<Note | null>(null);
  const [switching, setSwitching] = useState(false);
  const saverRef = useRef<Saver | null>(null);
  const shownRef = useRef(shown);
  shownRef.current = shown;
  // Whether a page has been shown yet in this window's life.
  const begun = useRef(false);
  // Counts pages shown, so what comes back for one page never changes the
  // bar of the next.
  const generation = useRef(0);
  // One opening at a time, in the order asked.
  const queue = useRef(Promise.resolve());

  const { mount, editor } = usePadEditor(api, {
    changed: () => saverRef.current?.changed(),
    pageId: async () => {
      const saver = saverRef.current;
      if (!saver) throw new Error('No page is open.');
      return saver.ensurePage();
    },
    failed: (message) => setNote({ kind: 'problem', message }),
  });

  /** Shows `page` (null for a new one), saved from now on as it changes. */
  const begin = (page: PadPage | null) => {
    saverRef.current?.close();
    const gen = ++generation.current;
    const mine = () => gen === generation.current;
    const named = (summary: PadSummary) => {
      if (!mine()) return;
      setShown({
        id: summary.id,
        title: summary.title,
        pinned: summary.pinned,
      });
    };
    begun.current = true;
    editor.load(page?.text ?? '');
    saverRef.current = new Saver(
      {
        create: async (text) => {
          const made = await api.create(text);
          named(made);
          return made;
        },
        update: async (id, text, updated) => {
          const summary = await api.update(id, text, updated);
          named(summary);
          return summary;
        },
        read: () => editor.text(),
        later: (fn, ms) => {
          const timer = setTimeout(fn, ms);
          return () => clearTimeout(timer);
        },
        now: Date.now,
        onState: (state) => {
          if (mine()) setSave(state);
        },
      },
      page
        ? { id: page.id, updated: page.updated, text: page.text }
        : { id: null, updated: 0, text: '' },
    );
    setShown(
      page ? { id: page.id, title: page.title, pinned: page.pinned } : NEW_PAGE,
    );
    setSave({ kind: 'saved' });
    setNote(null);
    setSwitching(false);
    editor.focus();
  };

  /** Saves what is still to be saved before leaving the page; whether it
   *  may be left. */
  const leave = async (): Promise<boolean> => {
    try {
      await saverRef.current?.flush();
      return true;
    } catch {
      // The note under the editor says why.
      return false;
    }
  };

  /** Runs `step` after any opening still under way. */
  const inTurn = (step: () => Promise<void>) => {
    queue.current = queue.current.then(step).catch((error: unknown) => {
      setNote({ kind: 'problem', message: messageOf(error) });
    });
  };

  /** Opens a page by its id; with none, the page last shown, or the first
   *  of the list the first time. */
  const open = (id: string | null) =>
    inTurn(async () => {
      if (id === null && begun.current) {
        editor.focus();
        return;
      }
      if (id !== null && id === shownRef.current.id) {
        setSwitching(false);
        editor.focus();
        return;
      }
      if (!(await leave())) return;
      if (id === null) {
        const { pages } = await api.list({ limit: 1 });
        begin(pages[0] ? await api.get(pages[0].id) : null);
        return;
      }
      begin(await api.get(id));
    });

  const newPage = () =>
    inTurn(async () => {
      if (!(await leave())) return;
      begin(null);
    });

  const togglePin = () =>
    inTurn(async () => {
      const saver = saverRef.current;
      if (!saver) return;
      const id = await saver.ensurePage();
      const summary = await api.pin(id, !shownRef.current.pinned);
      setShown((now) =>
        now.id === summary.id ? { ...now, pinned: summary.pinned } : now,
      );
    });

  const moveToBin = () =>
    inTurn(async () => {
      const saver = saverRef.current;
      const { id } = shownRef.current;
      // A new page with nothing kept is only cleared.
      if (!saver || id === null) {
        begin(null);
        return;
      }
      saver.close();
      await api.remove(id);
      const { pages } = await api.list({ limit: 1 });
      begin(pages[0] ? await api.get(pages[0].id) : null);
      setNote({ kind: 'binned', id });
    });

  const putBack = (id: string) =>
    inTurn(async () => {
      await api.restore(id);
      if (!(await leave())) return;
      begin(await api.get(id));
    });

  const retry = () =>
    inTurn(async () => {
      await saverRef.current?.flush();
      setNote(null);
    });

  /** Shows the page as the core has it, letting go of what wasn't saved. */
  const reopen = () =>
    inTurn(async () => {
      const { id } = shownRef.current;
      saverRef.current?.close();
      begin(id === null ? null : await api.get(id));
    });

  // Pages main asks for: a row of the launcher, or the hotkey.
  useEffect(() => api.onOpen(({ id }) => open(id)), []);

  // The window's keys, ahead of the editor's.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!event.metaKey || event.altKey || event.ctrlKey) return;
      const key = event.key.toLowerCase();
      if (key === 'p' && !event.shiftKey) {
        event.preventDefault();
        setSwitching(true);
      } else if (key === 'p' && event.shiftKey) {
        event.preventDefault();
        togglePin();
      } else if (key === 'n' && !event.shiftKey) {
        event.preventDefault();
        newPage();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  // Whatever is still to be saved is saved as the window goes behind
  // another, or is put away.
  useEffect(() => {
    const flush = () => void saverRef.current?.flush().catch(() => {});
    const onHidden = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('blur', flush);
    document.addEventListener('visibilitychange', onHidden);
    return () => {
      window.removeEventListener('blur', flush);
      document.removeEventListener('visibilitychange', onHidden);
    };
  }, []);

  useEffect(() => {
    document.title = shown.title;
  }, [shown.title]);

  const failed =
    save.kind === 'failed'
      ? { kind: 'problem' as const, message: save.message, retry: true }
      : null;
  const shownNote = failed ?? note;

  return (
    <div className="relative flex h-screen flex-col bg-canvas text-ink">
      <header className="app-drag flex h-11 shrink-0 items-center gap-0.5 border-b border-hairline pr-2 pl-19">
        <h1 className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink-soft">
          {shown.title}
          {save.kind === 'unsaved' || save.kind === 'saving' ? (
            <span className="sr-only">, not yet saved</span>
          ) : null}
        </h1>
        <IconButton
          icon={Search}
          label="Switch Page (⌘P)"
          onClick={() => setSwitching(true)}
        />
        <IconButton icon={Plus} label="New Page (⌘N)" onClick={newPage} />
        <button
          type="button"
          aria-label={shown.pinned ? 'Unpin Page (⇧⌘P)' : 'Pin Page (⇧⌘P)'}
          aria-pressed={shown.pinned}
          title={shown.pinned ? 'Unpin Page (⇧⌘P)' : 'Pin Page (⇧⌘P)'}
          onClick={togglePin}
          className="app-no-drag grid h-8.75 w-9 place-items-center rounded-full text-ink-soft hover:text-ink aria-pressed:text-brand"
        >
          <Pin size={18} filled={shown.pinned} />
        </button>
        <IconButton icon={Trash} label="Move to Bin" onClick={moveToBin} />
      </header>

      <div
        ref={mount}
        className="min-h-0 flex-1 cursor-text overflow-y-auto"
        onMouseDown={(event) => {
          // Below the last line still puts the cursor in the page.
          if (event.target === event.currentTarget) {
            event.preventDefault();
            editor.focus();
          }
        }}
      />

      {shownNote && (
        <div
          role={shownNote.kind === 'problem' ? 'alert' : 'status'}
          className="flex shrink-0 items-center gap-3 border-t border-hairline px-4 py-2 text-[13px]"
        >
          {shownNote.kind === 'problem' ? (
            <>
              <span className="min-w-0 flex-1 text-red-600">
                {shownNote.message}
              </span>
              {shownNote.retry && (
                <>
                  <NoteButton onClick={retry}>Try Again</NoteButton>
                  <NoteButton onClick={reopen}>Open Again</NoteButton>
                </>
              )}
              {!shownNote.retry && (
                <NoteButton onClick={() => setNote(null)}>OK</NoteButton>
              )}
            </>
          ) : (
            <>
              <span className="min-w-0 flex-1 text-ink-soft">
                Moved to the Bin
              </span>
              <NoteButton onClick={() => putBack(shownNote.id)}>
                Put Back
              </NoteButton>
            </>
          )}
        </div>
      )}

      {switching && (
        <Switcher
          api={api}
          current={shown.id}
          onOpen={open}
          onClose={() => {
            setSwitching(false);
            editor.focus();
          }}
        />
      )}
    </div>
  );
}

function NoteButton({
  onClick,
  children,
}: {
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="shrink-0 rounded-lg px-2 py-1 font-medium text-ink hover:bg-field"
    >
      {children}
    </button>
  );
}
