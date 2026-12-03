import { useEffect, useRef } from 'react';

import {
  leftOutNote,
  MAX_PAGE_FILES,
  type PageFiles,
} from 'offlane-core/shared/pageInput';
import type { Item } from './DropZone';
import { toLink } from './links';
import { dropAction, pasteIsPage } from './pageDrops';
import { OVERLAYS } from './runKeys';

/** What a page does with what it is given anywhere on it. */
export type PageInputHandlers = {
  /** It takes files: a drop, or files or a picture pasted. */
  files: boolean;
  /** A folder dropped is taken as itself, not as the files in it. */
  folders?: boolean;
  /** It takes a pasted link. */
  links: boolean;
  /** Files given, with what to say of anything left out ('' for none). */
  onItems: (items: Item[], note: string) => void;
  onLink: (url: string) => void;
  /** Something to say with nothing added: a paste that couldn't be read. */
  onNotice: (note: string) => void;
  /** Whether something is over the page, so nothing is added: a dialog, a
   *  menu, a list open. A page whose own work is a list (a PDF's pages)
   *  says what counts. Any of OVERLAYS by default. */
  overlay?: () => boolean;
};

/** A field that pastes text of its own. */
export function isTextField(target: EventTarget | null) {
  if (target instanceof HTMLTextAreaElement) return true;
  if (target instanceof HTMLElement && target.isContentEditable) return true;
  return (
    target instanceof HTMLInputElement &&
    ![
      'button',
      'checkbox',
      'color',
      'file',
      'hidden',
      'image',
      'radio',
      'range',
      'reset',
      'submit',
    ].includes(target.type)
  );
}

const anyOverlay = () => document.querySelector(OVERLAYS) !== null;

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/** A drop's files, each folder as the files directly inside it (main reads
 *  them), or as itself where `keepFolders`, in the order dropped. */
export async function gather(
  given: { file: File; folder: boolean }[],
  keepFolders = false,
): Promise<{ items: Item[]; note: string }> {
  const read = await Promise.all(
    given.map(({ file, folder }) =>
      folder && !keepFolders
        ? window.pageInput.folder(file)
        : Promise.resolve<PageFiles | File>(file),
    ),
  );
  const items: Item[] = [];
  let left = 0;
  for (const found of read) {
    if (found instanceof File) items.push(found);
    else {
      items.push(...found.files);
      left += found.left;
    }
  }
  // Several folders together are held to the same limit as one.
  left += Math.max(0, items.length - MAX_PAGE_FILES);
  return {
    items: items.slice(0, MAX_PAGE_FILES),
    note: leftOutNote({ left }),
  };
}

/**
 * A drop anywhere on the page, or ⌘V outside a field, gives the page files
 * (or a link), as its drop zone does. Only the page in front has these
 * listeners, as only its tab's page is mounted.
 *
 * A file drop never makes the window open the file, even where the page
 * doesn't take it. What keeps its own drops and pastes keeps them: a row
 * put in order stops its drop going further, fields paste text, and while
 * a dialog, a menu or the player is open nothing is added. Text and links
 * dragged are left alone. Pasted files and pictures are read by main, only
 * when ⌘V is pressed, and come back as saved files, never paths.
 */
export function usePageInput(handlers: PageInputHandlers) {
  const latest = useRef(handlers);
  latest.current = handlers;
  const overlay = () => (latest.current.overlay ?? anyOverlay)();

  useEffect(() => {
    const onDragOver = (event: DragEvent) => {
      const data = event.dataTransfer;
      if (!data) return;
      const action = dropAction({ types: [...data.types], overlay: overlay() });
      if (action === 'leave') return;
      event.preventDefault();
      data.dropEffect =
        action === 'take' && latest.current.files ? 'copy' : 'none';
    };
    const onDrop = (event: DragEvent) => {
      const data = event.dataTransfer;
      if (!data) return;
      const action = dropAction({ types: [...data.types], overlay: overlay() });
      if (action === 'leave') return;
      event.preventDefault();
      if (action !== 'take' || !latest.current.files) return;
      // Read now: a drop's items are gone once it has been handled.
      const given = [...data.items].flatMap((item) => {
        const file = item.kind === 'file' ? item.getAsFile() : null;
        if (!file) return [];
        return [{ file, folder: !!item.webkitGetAsEntry()?.isDirectory }];
      });
      if (given.length === 0) return;
      gather(given, latest.current.folders)
        .then(({ items, note }) => latest.current.onItems(items, note))
        .catch((error: unknown) => latest.current.onNotice(errorText(error)));
    };
    const onPaste = (event: ClipboardEvent) => {
      if (
        !pasteIsPage({
          textField: isTextField(event.target),
          overlay: overlay(),
          defaultPrevented: event.defaultPrevented,
        })
      ) {
        return;
      }
      const { files, links } = latest.current;
      if (!files && !links) return;
      event.preventDefault();
      const text = event.clipboardData?.getData('text/plain').trim() ?? '';
      const url = links && /^https?:\/\/\S+$/i.test(text) ? toLink(text) : null;
      if (url) return latest.current.onLink(url);
      if (!files) return;
      window.pageInput
        .paste()
        .then((found) => {
          if (found.concealed) {
            latest.current.onNotice(
              'What was copied is marked private, so it isn’t read.',
            );
          } else if (found.files.length > 0) {
            latest.current.onItems(found.files, leftOutNote(found));
          } else if (found.tooBig || found.left > 0) {
            latest.current.onNotice(leftOutNote(found));
          }
        })
        .catch((error: unknown) => latest.current.onNotice(errorText(error)));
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
}
