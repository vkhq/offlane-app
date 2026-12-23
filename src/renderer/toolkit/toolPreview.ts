import { useEffect, useMemo, useState } from 'react';

import type { SettingValue, ToolPreview } from 'offlane-core/shared/tools';
import type { MediaRef, SavedFile } from 'offlane-core/shared/types';
import { savedFileOf } from '../sessions';
import { mediaKeyOf } from './editorVideo';
import { firstThatFits, type SmallerTry } from './previewTries';

/** A file chosen for a file option, told apart from another without its
 *  bytes: a saved one by its token, a picked one by what it says of itself. */
const fileKey = (file: File | SavedFile) =>
  file instanceof File ? [file.name, file.size, file.lastModified] : file.token;

/** How long the options must rest before a preview is made, in ms: a
 *  handle being dragged makes one only once it stops. */
const settle = 500;

export type ToolPreviewState = {
  /** The latest preview made; kept on show while the next is made. */
  preview: ToolPreview | null;
  /** How that differs from what will be saved, where it had to be made
   *  smaller; '' where it is just that. */
  said: string;
  /** A newer one is being made. */
  busy: boolean;
  /** How far that has got, 0–100, or null while it can't tell. */
  percent: number | null;
  /** Why the latest couldn't be made. */
  error: string;
};

/**
 * A tool's preview of what it will make from `media` with `values` (see
 * ToolsApi.makePreview), and the file chosen for each file option in
 * `attachments`, made again once they rest after a change, the one being
 * made stopped. Stopped too when the page goes. Where it is too large to
 * send, each of `smaller` is tried in turn.
 */
export function useToolPreview(
  toolId: string,
  media: MediaRef | null,
  values: Record<string, SettingValue>,
  attachments: Record<string, File | SavedFile> = {},
  smaller: readonly SmallerTry[] = [],
): ToolPreviewState {
  const id = useMemo(() => crypto.randomUUID(), []);
  const [state, setState] = useState<ToolPreviewState>({
    preview: null,
    said: '',
    busy: false,
    percent: null,
    error: '',
  });
  const key = JSON.stringify([
    toolId,
    mediaKeyOf(media),
    values,
    Object.entries(attachments).map(([name, file]) => [name, fileKey(file)]),
  ]);

  useEffect(() => {
    if (!media) return;
    let live = true;
    setState((current) => ({ ...current, busy: true, percent: null }));
    const timer = window.setTimeout(() => {
      // Each chosen file goes by the token it is saved with, never a path.
      Promise.all(
        Object.entries(attachments).map(async ([name, file]) => [
          name,
          (await savedFileOf(file)).token,
        ]),
      )
        .then((tokens) =>
          firstThatFits(values, smaller, (tried) => {
            // Gone or changed while the files were saved, or since the one
            // before was too large: never started.
            if (!live) throw new Error('Cancelled');
            setState((current) => ({ ...current, percent: null }));
            return window.tools.makePreview(
              id,
              toolId,
              media,
              tried,
              Object.fromEntries(tokens),
            );
          }),
        )
        .then(
          ({ made: preview, said }) => {
            if (live)
              setState({
                preview,
                said,
                busy: false,
                percent: null,
                error: '',
              });
          },
          (error: unknown) => {
            const message =
              error instanceof Error ? error.message : String(error);
            // Stopped for a newer one, which will answer instead.
            if (!live || message === 'Cancelled') return;
            setState((current) => ({
              ...current,
              busy: false,
              percent: null,
              error: message,
            }));
          },
        );
    }, settle);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
    // Again only when what it is made from changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useEffect(
    () =>
      window.tools.onPreviewProgress((progress) => {
        if (progress.id !== id) return;
        setState((current) =>
          current.busy ? { ...current, percent: progress.percent } : current,
        );
      }),
    [id],
  );

  // Gone from the page: stop any preview still being made.
  useEffect(
    () => () => void window.tools.cancelPreview(id).catch(() => {}),
    [id],
  );

  return state;
}
