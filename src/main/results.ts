// Gets what runs and downloads made out of the app: copies it, drags it to
// another app, or moves it to the Trash. Which files a result has, and
// moving them to the Trash, are methods (see the core's methods/results.ts), which find
// them in our own records, never from the page; asking the person first,
// the clipboard and the drag are the window's, so they are done here.
import path from 'node:path';

import { app, type BrowserWindow, dialog } from 'electron';

import { RESULTS_IPC, trashQuestion } from 'offlane-core/shared/results';
import { copyFiles } from './clipboardFiles';
import { electronFiles } from './electronClipboard';
import { launcherNative } from './launcher/native';

/** The page an invoke came from, by its window's number. */
type Page = { id: number };

export interface ResultsDeps {
  window: () => BrowserWindow | null;
  /** Calls a method as the app for the page that asked; throws its error. */
  call: (page: Page, method: string, params: unknown) => Promise<unknown>;
}

type HandleFrom = (
  channel: string,
  fn: (page: Page, given: unknown) => unknown,
) => void;

export function registerResults(handle: HandleFrom, deps: ResultsDeps): void {
  /** A result's files, all of them still there; the method checks `given`. */
  const filesOf = async (page: Page, given: unknown) =>
    (await deps.call(page, 'results.files', given)) as string[];

  /** Says why something couldn't be done, over the window. */
  const told =
    <R>(does: (page: Page, given: unknown) => Promise<R>) =>
    async (page: Page, given: unknown): Promise<R> => {
      try {
        return await does(page, given);
      } catch (error) {
        const window = deps.window();
        const message = error instanceof Error ? error.message : String(error);
        if (window) {
          void dialog.showMessageBox(window, { type: 'warning', message });
        }
        throw error;
      }
    };

  handle(
    RESULTS_IPC.copy,
    told(async (page, given) =>
      copyFiles(await filesOf(page, given), electronFiles),
    ),
  );

  handle(
    RESULTS_IPC.drag,
    told(async (page, given) => {
      const files = await filesOf(page, given);
      const icon = await app.getFileIcon(files[0], { size: 'normal' });
      // Let go of before it could begin.
      const buttons = launcherNative()?.dragState().buttons ?? 1;
      if (!(buttons & 1)) return;
      deps.window()?.webContents.startDrag({ file: files[0], files, icon });
    }),
  );

  handle(
    RESULTS_IPC.trash,
    told(async (page, given) => {
      const files = await filesOf(page, given);
      const window = deps.window();
      const question = {
        type: 'question' as const,
        message: trashQuestion(files.map((file) => path.basename(file))),
        buttons: ['Move to Trash', 'Cancel'],
        defaultId: 0,
        cancelId: 1,
      };
      const { response } = window
        ? await dialog.showMessageBox(window, question)
        : await dialog.showMessageBox(question);
      if (response !== 0) return false;
      // Found again by the method, so only what our records name goes.
      return (await deps.call(page, 'results.trash', given)) as boolean;
    }),
  );
}
