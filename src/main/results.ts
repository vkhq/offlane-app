// Gets what runs and downloads made out of the app: copies it, drags it to
// another app, or moves it to the Trash. Which files a result has comes from
// main's own records, never from the page.
import { existsSync } from 'node:fs';
import path from 'node:path';

import { app, type BrowserWindow, dialog, shell } from 'electron';

import {
  checkResult,
  resultFiles,
  RESULTS_IPC,
  trashQuestion,
} from '../shared/results';
import { copyFiles } from './clipboardFiles';
import { electronFiles } from './electronClipboard';
import { launcherNative } from './launcher/native';

export interface ResultsDeps {
  window: () => BrowserWindow | null;
  /** The files a tool's run made, or a download saved. */
  toolFiles: (id: string) => readonly string[];
  downloadFile: (id: string) => string | undefined;
  /** Takes it off its list: nothing of it is left. */
  forget: (source: 'tool' | 'download', id: string) => void;
}

type Handle = (channel: string, fn: (given: unknown) => unknown) => void;

const gone = () => new Error('The file is no longer where it was saved.');

export function registerResults(handle: Handle, deps: ResultsDeps): void {
  /** A result's files, all of them still there. */
  const filesOf = (given: unknown) => {
    const { source, id, index } = checkResult(given);
    const saved =
      source === 'tool'
        ? deps.toolFiles(id)
        : [deps.downloadFile(id)].filter((file) => file !== undefined);
    const files = resultFiles(saved, index);
    if (files.length === 0 || !files.every((file) => existsSync(file))) {
      throw gone();
    }
    return { source, id, saved, files };
  };

  /** Says why something couldn't be done, over the window. */
  const told =
    <R>(does: (given: unknown) => Promise<R>) =>
    async (given: unknown): Promise<R> => {
      try {
        return await does(given);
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
    told(async (given) => copyFiles(filesOf(given).files, electronFiles)),
  );

  handle(
    RESULTS_IPC.drag,
    told(async (given) => {
      const { files } = filesOf(given);
      const icon = await app.getFileIcon(files[0], { size: 'normal' });
      // Let go of before it could begin.
      const buttons = launcherNative()?.dragState().buttons ?? 1;
      if (!(buttons & 1)) return;
      deps.window()?.webContents.startDrag({ file: files[0], files, icon });
    }),
  );

  handle(
    RESULTS_IPC.trash,
    told(async (given) => {
      const { source, id, saved, files } = filesOf(given);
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
      for (const file of files) await shell.trashItem(file);
      if (!saved.some((file) => existsSync(file))) deps.forget(source, id);
      return true;
    }),
  );
}
