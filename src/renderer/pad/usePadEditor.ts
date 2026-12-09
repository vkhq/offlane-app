// SPDX-License-Identifier: GPL-3.0-or-later
// The editor in Pad's window: one ProseMirror view for the window's life,
// given a fresh state (and so a fresh undo history) for each page opened.
// It tells the page when its text changes, takes pictures pasted or dropped
// in, and opens links with ⌘-click.
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { EditorState } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';

import type { PadApi } from '../../shared/pad/api';
import { fromMarkdown, toMarkdown } from './editor/markdown';
import { padSchema } from './editor/schema';
import { padPlugins } from './editor/setup';
import { padNodeViews } from './editor/views';
import { keepPicture, PictureCache } from './pictures';

/** What the page does for the editor. */
export interface EditorHost {
  /** The text changed. */
  changed(): void;
  /** The page's id, made first if it hasn't been: a picture belongs to a
   *  page. */
  pageId(): Promise<string>;
  /** Says what went wrong. */
  failed(message: string): void;
}

export interface PadEditor {
  /** Shows a page's text, with nothing to undo. */
  load(text: string): void;
  /** The page's text as it is now. */
  text(): string;
  focus(): void;
}

/** The image files among what was pasted or dropped, when that was only
 *  pictures: pasted rich text keeps its own pictures as it is. */
function picturesIn(data: DataTransfer | null): File[] {
  if (!data) return [];
  const files = [...data.files].filter((file) =>
    file.type.startsWith('image/'),
  );
  if (files.length === 0) return [];
  const html = data.getData('text/html');
  if (html) {
    const words = new DOMParser()
      .parseFromString(html, 'text/html')
      .body.textContent?.trim();
    if (words) return [];
  }
  return files;
}

export function usePadEditor(
  api: PadApi,
  host: EditorHost,
): {
  mount: (element: HTMLDivElement | null) => void;
  editor: PadEditor;
} {
  const viewRef = useRef<EditorView | null>(null);
  const hostRef = useRef(host);
  hostRef.current = host;
  const picturesRef = useRef<PictureCache | null>(null);
  // Counts pages loaded, so a picture sent for one page never lands in
  // the next.
  const loads = useRef(0);

  const pictures = () => {
    picturesRef.current ??= new PictureCache(
      api,
      (bytes, type) =>
        URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type })),
      (url) => URL.revokeObjectURL(url),
    );
    return picturesRef.current;
  };

  const state = (text: string) =>
    EditorState.create({ doc: fromMarkdown(text), plugins: padPlugins() });

  /** Keeps each picture and puts it in the page, at `pos` or the cursor. */
  const addPictures = async (files: File[], pos?: number) => {
    const load = loads.current;
    try {
      const page = await hostRef.current.pageId();
      for (const file of files) {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const ref = await keepPicture(api, page, bytes);
        const view = viewRef.current;
        if (!view || loads.current !== load) return;
        const image = padSchema.nodes.image.create({ src: ref, alt: null });
        const tr =
          pos === undefined
            ? view.state.tr.replaceSelectionWith(image)
            : view.state.tr.insert(pos, image);
        view.dispatch(tr.scrollIntoView());
      }
    } catch (error) {
      hostRef.current.failed(
        error instanceof Error ? error.message : String(error),
      );
    }
  };

  // Kept the same for the window's life: React would otherwise take a new
  // ref callback as a new element, and the editor would be made again.
  // What it uses it reaches through refs, or is the window's for its life.
  const mount = useCallback((element: HTMLDivElement | null) => {
    if (!element) {
      viewRef.current?.destroy();
      viewRef.current = null;
      return;
    }
    if (viewRef.current) return;
    viewRef.current = new EditorView(element, {
      state: state(''),
      nodeViews: padNodeViews(pictures()),
      attributes: {
        class: 'pad-editor',
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-label': 'Page',
        spellcheck: 'true',
      },
      dispatchTransaction(tr) {
        const view = viewRef.current;
        if (!view) return;
        view.updateState(view.state.apply(tr));
        if (tr.docChanged) hostRef.current.changed();
      },
      handlePaste(_view, event) {
        const files = picturesIn(event.clipboardData);
        if (files.length === 0) return false;
        void addPictures(files);
        return true;
      },
      handleDrop(view, event) {
        const files = picturesIn(event.dataTransfer);
        if (files.length === 0) return false;
        const at = view.posAtCoords({
          left: event.clientX,
          top: event.clientY,
        });
        void addPictures(files, at?.pos);
        return true;
      },
      handleClick(view, pos, event) {
        // ⌘-click opens a link; a plain click only places the cursor.
        if (!event.metaKey) return false;
        const link = view.state.doc
          .resolve(pos)
          .marks()
          .find((mark) => mark.type === padSchema.marks.link);
        if (!link) return false;
        void api.openLink(link.attrs.href).catch((error: unknown) => {
          hostRef.current.failed(
            error instanceof Error ? error.message : String(error),
          );
        });
        return true;
      },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(
    () => () => {
      picturesRef.current?.clear();
    },
    [],
  );

  const editor = useMemo<PadEditor>(
    () => ({
      load(text) {
        loads.current++;
        picturesRef.current?.clear();
        viewRef.current?.updateState(state(text));
      },
      text: () =>
        viewRef.current ? toMarkdown(viewRef.current.state.doc) : '',
      focus: () => viewRef.current?.focus(),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  return { mount, editor };
}
