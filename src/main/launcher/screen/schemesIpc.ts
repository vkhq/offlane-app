// Colour schemes, for the app's two pages. Settings, in the main window,
// lists them, changes them, and takes them out to a file or a link and in
// from a file; the launcher's page only asks what it is drawn by. The core
// keeps the schemes and makes each change; main passes them on (see
// ../schemes.ts).
//
// A page names a scheme by its id and never a file: main shows the dialogs
// and reads and writes what they name. Electron values are passed in, so
// tests load this without it.
import type { IpcMain } from 'electron';

import {
  MAX_SCHEME_TEXT,
  schemeFileName,
  schemeFileText,
  schemeFromLink,
  schemeLink,
} from 'offlane-core/shared/launcher/scheme';
import { SCHEMES_IPC } from '../../../shared/launcher/schemeList';
import { screenHandlers } from '../../ipc/adapter';
import type { Schemes } from '../schemes';

export type SchemesIpcDeps = {
  ipcMain: Pick<IpcMain, 'handle'>;
  /** What every URL of the main window's page starts with, and of the
   *  launcher's. */
  appOrigin: string;
  launcherOrigin: string;
  schemes: Schemes;
  /** Asks where to save a file offered under `name`; null if cancelled. */
  chooseSave: (name: string) => Promise<string | null>;
  /** Asks for a scheme's file; null if cancelled. */
  chooseOpen: () => Promise<string | null>;
  /** The text of a file, refused if it is longer than `most` bytes. */
  readText: (file: string, most: number) => string | Promise<string>;
  writeText: (file: string, text: string) => void | Promise<void>;
  /** Puts text on the clipboard. */
  copy: (text: string) => void;
  /** Sends a message to every window showing one of the two pages. */
  tell: (page: 'main' | 'launcher', channel: string, data: unknown) => void;
};

/** Registers the pages' messages, and keeps both told of changes. Returns
 *  a function that stops telling them. */
export function registerSchemesIpc(deps: SchemesIpcDeps): () => void {
  const { schemes } = deps;
  const settings = screenHandlers({
    ipcMain: deps.ipcMain,
    appOrigin: deps.appOrigin,
  });
  const launcher = screenHandlers({
    ipcMain: deps.ipcMain,
    appOrigin: deps.launcherOrigin,
  });

  // Asked afresh each time Settings shows it: the native launcher reaches
  // the same schemes.
  settings.handle(SCHEMES_IPC.view, () => schemes.list());
  settings.handle(SCHEMES_IPC.choose, (id: unknown) => schemes.choose(id));
  settings.handle(SCHEMES_IPC.appearance, (appearance: unknown) =>
    schemes.setAppearance(appearance),
  );
  settings.handle(SCHEMES_IPC.add, (scheme: unknown) => schemes.add(scheme));
  settings.handle(SCHEMES_IPC.change, (id: unknown, scheme: unknown) =>
    schemes.changeScheme(id, scheme),
  );
  settings.handle(SCHEMES_IPC.remove, (id: unknown) => schemes.remove(id));
  settings.handle(SCHEMES_IPC.exportFile, async (id: unknown) => {
    const scheme = schemes.scheme(id);
    const file = await deps.chooseSave(schemeFileName(scheme.name));
    if (file === null) return false;
    await deps.writeText(file, schemeFileText(scheme));
    return true;
  });
  settings.handle(SCHEMES_IPC.importFile, async () => {
    const file = await deps.chooseOpen();
    if (file === null) return null;
    let text: string;
    try {
      text = await deps.readText(file, MAX_SCHEME_TEXT);
    } catch {
      // Not the reason, which would name where the file is.
      throw new Error('This file couldn’t be read as a colour scheme.');
    }
    return schemes.importText(text);
  });
  settings.handle(SCHEMES_IPC.copyLink, (id: unknown) => {
    deps.copy(schemeLink(schemes.scheme(id)));
  });

  launcher.handle(SCHEMES_IPC.inUse, () => schemes.inUse());

  return schemes.onChange(() => {
    deps.tell('main', SCHEMES_IPC.changed, schemes.view());
    deps.tell('launcher', SCHEMES_IPC.inUseChanged, schemes.inUse());
  });
}

/**
 * Adds the scheme a link holds, once the person has said so: anything can
 * make a link, so nothing is kept on its word alone, and the scheme is not
 * put in use. The link is read here only to name the scheme in the
 * question; the core reads it again as it adds it. Answers the new
 * scheme's id; null for a link that holds no readable scheme, or one the
 * person turned down.
 */
export async function addSchemeFromLink(
  raw: string,
  deps: {
    schemes: Pick<Schemes, 'importLink'>;
    /** Asks whether to add a scheme of this name. */
    confirm: (name: string) => Promise<boolean>;
    /** Says why a link's scheme wasn't added. */
    say: (message: string) => void | Promise<void>;
  },
): Promise<string | null> {
  let body;
  try {
    body = schemeFromLink(raw);
  } catch (error) {
    await deps.say(error instanceof Error ? error.message : String(error));
    return null;
  }
  if (!(await deps.confirm(body.name))) return null;
  try {
    return (await deps.schemes.importLink(raw)).id;
  } catch (error) {
    await deps.say(error instanceof Error ? error.message : String(error));
    return null;
  }
}
