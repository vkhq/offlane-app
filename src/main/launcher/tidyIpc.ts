// SPDX-License-Identifier: GPL-3.0-or-later
// Disk Tidy's messages to main. Its window is the main window's page on a
// route of its own, so only that page may send them, checked by its URL.
// Each reaches one of the core's Disk Tidy methods, which need the scope
// only Offlane's own app holds. What the page sends is checked here before
// the core sees it, and again by the core: a page names what it moves only
// by the ids a scan gave, never by a path. Emptying the Trash is asked
// about on the page first. No Electron value is imported, so unit tests
// drive this with fakes.
import type { TidyMethodName } from 'offlane-core/shared/tidy/api';
import {
  appsItemsRequest,
  appsScanRequest,
  duplicatesScanRequest,
  groupsRequest,
  idsRequest,
  itemsRequest,
  scanRequest,
  TIDY_IPC,
} from '../../shared/launcher/diskTidy';
import { ipcAdapter, type MethodTable } from '../ipc/adapter';
import { type ChannelIpc, fromOrigin } from './ipc';

/** Disk Tidy's messages that reach a method, each by the one it calls. */
export const TIDY_METHODS = {
  [TIDY_IPC.reports]: 'tidy.reports',
  [TIDY_IPC.scan]: 'tidy.scan',
  [TIDY_IPC.items]: 'tidy.items',
  [TIDY_IPC.trash]: 'tidy.trash',
  [TIDY_IPC.emptyTrash]: 'tidy.emptyTrash',
  [TIDY_IPC.duplicatesScan]: 'tidy.duplicates.scan',
  [TIDY_IPC.duplicatesGroups]: 'tidy.duplicates.groups',
  [TIDY_IPC.duplicatesTrash]: 'tidy.duplicates.trash',
  [TIDY_IPC.appsScan]: 'tidy.apps.scan',
  [TIDY_IPC.appsItems]: 'tidy.apps.items',
  [TIDY_IPC.appsTrash]: 'tidy.apps.trash',
} as const satisfies Record<
  Exclude<(typeof TIDY_IPC)[keyof typeof TIDY_IPC], typeof TIDY_IPC.open>,
  TidyMethodName
>;

export interface TidyIpcDeps {
  ipcMain: ChannelIpc;
  /** The methods, Disk Tidy's among them, which every request calls. */
  registry: MethodTable;
  /** What every URL of the main window's page starts with. */
  appOrigin: string;
  /** Opens Disk Tidy's window, or brings it forward. */
  open: () => void;
}

export function registerTidyIpc(deps: TidyIpcDeps): void {
  const ipcHandle = ipcAdapter({
    ipcMain: deps.ipcMain,
    registry: deps.registry,
    appOrigin: deps.appOrigin,
  });
  const { handle } = fromOrigin(deps.appOrigin, deps.ipcMain);
  const methods = TIDY_METHODS;

  // Each part's last answer, as the window opens again.
  ipcHandle(TIDY_IPC.reports, methods[TIDY_IPC.reports]);
  // Clean up: a scan, a page of one rule's rows, and what is ticked moved
  // to the Trash; the Trash emptied.
  ipcHandle(TIDY_IPC.scan, methods[TIDY_IPC.scan], scanRequest);
  ipcHandle(TIDY_IPC.items, methods[TIDY_IPC.items], itemsRequest);
  ipcHandle(TIDY_IPC.trash, methods[TIDY_IPC.trash], idsRequest);
  ipcHandle(TIDY_IPC.emptyTrash, methods[TIDY_IPC.emptyTrash]);
  // Duplicates: a scan of the places chosen, a page of one kind's groups,
  // and the copies ticked moved to the Trash.
  ipcHandle(
    TIDY_IPC.duplicatesScan,
    methods[TIDY_IPC.duplicatesScan],
    duplicatesScanRequest,
  );
  ipcHandle(
    TIDY_IPC.duplicatesGroups,
    methods[TIDY_IPC.duplicatesGroups],
    groupsRequest,
  );
  ipcHandle(
    TIDY_IPC.duplicatesTrash,
    methods[TIDY_IPC.duplicatesTrash],
    idsRequest,
  );
  // Apps: unused apps, leftovers and login items, a page of one section's
  // rows, and what is ticked moved to the Trash.
  ipcHandle(TIDY_IPC.appsScan, methods[TIDY_IPC.appsScan], appsScanRequest);
  ipcHandle(TIDY_IPC.appsItems, methods[TIDY_IPC.appsItems], appsItemsRequest);
  ipcHandle(TIDY_IPC.appsTrash, methods[TIDY_IPC.appsTrash], idsRequest);
  handle(TIDY_IPC.open, () => deps.open());
}
